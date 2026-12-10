/**
 * Frontend Service: autocobroMercadoPagoService.ts
 * Canal EXCLUSIVO de cobro Mercado Pago Point para Caja Rápida / Autocobro (Terminal N950 SN: NCD600532942).
 * Completamente aislado de las terminales de mostrador de El Refugio y Zakia.
 * Las credenciales privadas viven únicamente en el servidor (/api/autocobro-mp/*).
 */

import { setPaymentTrafficPriority } from './cloudSyncService';

const LAST_AUTOCOBRO_INTENT_KEY = 'bakery_autocobro_mp_last_intent_id';

export interface AutocobroMpStatus {
  configured: boolean;
  tokenTruncated?: boolean;
  provider: 'mercadopago';
  model: string;
  serial: string;
  deviceId: string;
  missingEnvVars: string[];
}

export interface AutocobroCreateIntentResponse {
  configured: boolean;
  mode?: 'pending_credentials';
  tokenTruncated?: boolean;
  success: boolean;
  intentId?: string;
  deviceId?: string;
  serverCreatedAt?: number;
  errorCode?: string;
  message?: string;
}

export interface AutocobroCheckIntentResponse {
  status: 'pending' | 'processing' | 'approved' | 'declined' | 'cancelled' | 'error';
  authCode?: string;
  cardLast4?: string;
  reference?: string;
  message?: string;
}

function getLastAutocobroIntentId(): string {
  try {
    return (localStorage.getItem(LAST_AUTOCOBRO_INTENT_KEY) || '').trim();
  } catch {
    return '';
  }
}

function setLastAutocobroIntentId(intentId: string): void {
  try {
    if (intentId) {
      localStorage.setItem(LAST_AUTOCOBRO_INTENT_KEY, intentId);
    } else {
      localStorage.removeItem(LAST_AUTOCOBRO_INTENT_KEY);
    }
  } catch {}
}

async function fetchWithHighPriorityTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      priority: 'high',
      signal: controller.signal,
    } as RequestInit);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAutocobroMercadoPagoStatus(): Promise<AutocobroMpStatus> {
  try {
    const res = await fetch('/api/autocobro-mp/status', { cache: 'no-store' });
    if (!res.ok) throw new Error('status_error');
    return await res.json();
  } catch {
    return {
      configured: false,
      provider: 'mercadopago',
      model: 'Newland N950',
      serial: 'NCD600532942',
      deviceId: 'NEWLAND_N950__N950NCD600532942',
      missingEnvVars: ['MP_AUTOCOBRO_ACCESS_TOKEN'],
    };
  }
}

export async function createAutocobroPointIntent(params: {
  amount: number;
  reference: string;
}): Promise<AutocobroCreateIntentResponse> {
  setPaymentTrafficPriority(true);
  const previousIntentId = getLastAutocobroIntentId();

  try {
    const res = await fetchWithHighPriorityTimeout(
      '/api/autocobro-mp/payment-intent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: params.amount,
          reference: params.reference,
          previous_intent_id: previousIntentId || undefined,
          print_on_terminal: true,
        }),
      },
      9500
    );

    const data = await res.json().catch(() => ({}));

    if (data.configured === false || data.mode === 'pending_credentials') {
      return {
        configured: false,
        mode: 'pending_credentials',
        tokenTruncated: Boolean(data.tokenTruncated),
        success: false,
        deviceId: data.deviceId,
        message: data.message,
      };
    }

    if (!res.ok || data.status === 'ERROR') {
      return {
        configured: true,
        success: false,
        errorCode: data.error_code || `HTTP_${res.status}`,
        message:
          data.error_message ||
          data.message ||
          `Error HTTP ${res.status} al conectar con la terminal Mercado Pago.`,
      };
    }

    const intentId = String(data.intent?.id || data.id || '').trim();
    if (intentId) {
      setLastAutocobroIntentId(intentId);
    }

    return {
      configured: true,
      success: Boolean(intentId),
      intentId,
      deviceId: data.device_id,
      serverCreatedAt: data.server_created_at,
      message: intentId ? undefined : 'No se recibió identificador de cobro de Mercado Pago.',
    };
  } catch (err: any) {
    return {
      configured: true,
      success: false,
      errorCode: 'NETWORK_ERROR',
      message:
        err?.name === 'AbortError'
          ? 'La terminal tardó demasiado en responder. Verifica su Wi-Fi y reintenta.'
          : err?.message || 'Error de red al conectar con la terminal Mercado Pago.',
    };
  } finally {
    setPaymentTrafficPriority(false);
  }
}

export async function checkAutocobroPointIntent(params: {
  intentId: string;
  reference: string;
  amount: number;
  serverCreatedAt?: number;
  deepCheck?: boolean;
}): Promise<AutocobroCheckIntentResponse> {
  try {
    const res = await fetchWithHighPriorityTimeout(
      '/api/autocobro-mp/check-intent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent_id: params.intentId,
          reference: params.reference,
          amount: params.amount,
          server_created_at: params.serverCreatedAt,
          deep_check: params.deepCheck === true,
        }),
      },
      6000
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        status: 'error',
        message: data.error_message || data.message || `Error HTTP ${res.status}`,
      };
    }

    const rawState = String(
      data.state || data.status || data.intent?.state || data.intent?.status || ''
    ).toUpperCase();

    const payment =
      data.payment || data.intent?.payment || (data.payment_id ? { id: data.payment_id } : null);

    const isDeclined =
      payment?.status === 'rejected' ||
      payment?.status === 'refunded' ||
      payment?.status === 'charged_back' ||
      rawState === 'REJECTED' ||
      data.failure_kind === 'DECLINED' ||
      Boolean(payment?.status_detail && String(payment.status_detail).startsWith('cc_rejected_'));

    const isCancelled =
      payment?.status === 'cancelled' ||
      rawState === 'CANCELED' ||
      rawState === 'CANCELLED' ||
      rawState === 'CLOSED' ||
      rawState === 'ABANDONED' ||
      rawState === 'ERROR' ||
      data.failure_kind === 'CANCELED';

    if (isDeclined) {
      if (getLastAutocobroIntentId() === params.intentId) {
        setLastAutocobroIntentId('');
      }
      return {
        status: 'declined',
        message: data.error_message || 'Tarjeta declinada por el banco. Intenta con otra tarjeta.',
      };
    }

    if (isCancelled) {
      if (getLastAutocobroIntentId() === params.intentId) {
        setLastAutocobroIntentId('');
      }
      return {
        status: 'cancelled',
        message:
          rawState === 'ABANDONED'
            ? 'El tiempo en la terminal expiró sin leer tarjeta. Puedes reintentar.'
            : data.error_message || 'Pago cancelado en la terminal.',
      };
    }

    const isApproved =
      payment?.status === 'approved' ||
      payment?.status_detail === 'accredited' ||
      ((rawState === 'FINISHED' || rawState === 'PROCESSED' || rawState === 'APPROVED') &&
        Boolean(payment?.id) &&
        payment?.status !== 'rejected' &&
        payment?.status !== 'cancelled' &&
        payment?.status !== 'in_process' &&
        payment?.status !== 'pending');

    if (isApproved) {
      if (getLastAutocobroIntentId() === params.intentId) {
        setLastAutocobroIntentId('');
      }
      const authCode =
        payment?.authorization_code ||
        payment?.card?.authorization_code ||
        (payment?.id ? `MP-${payment.id}` : `MP-${Date.now().toString().slice(-6)}`);

      const cardLast4 =
        payment?.card?.last_four_digits ||
        payment?.last_four_digits ||
        payment?.card?.last4 ||
        undefined;

      return {
        status: 'approved',
        authCode: String(authCode),
        cardLast4: cardLast4 ? String(cardLast4) : undefined,
        reference:
          data.additional_info?.external_reference || data.external_reference || params.reference,
      };
    }

    return {
      status: rawState === 'PROCESSING' ? 'processing' : 'pending',
    };
  } catch (err: any) {
    return {
      status: 'error',
      message:
        err?.name === 'AbortError'
          ? 'Tiempo de espera agotado al consultar estado'
          : err?.message || 'Error al consultar la terminal',
    };
  }
}

export async function cancelAutocobroPointIntent(intentId?: string): Promise<void> {
  const resolvedId = (intentId || getLastAutocobroIntentId() || '').trim();
  setPaymentTrafficPriority(true);
  try {
    await fetchWithHighPriorityTimeout(
      '/api/autocobro-mp/cancel-intent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intent_id: resolvedId || undefined }),
      },
      5500
    );
    if (!intentId || getLastAutocobroIntentId() === intentId) {
      setLastAutocobroIntentId('');
    }
  } catch {
    // Silencioso en cancelación
  } finally {
    setPaymentTrafficPriority(false);
  }
}
