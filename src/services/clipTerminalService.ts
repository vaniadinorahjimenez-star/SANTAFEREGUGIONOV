import { BranchId } from '../types';

export interface ClipTerminalStatus {
  provider: 'clip';
  branch: BranchId;
  configured: boolean;
  hasCredentials: boolean;
  hasTerminalSerial: boolean;
  serialMasked: string | null;
  mode: 'live' | 'pending_credentials';
}

export interface ClipPaymentIntentResponse {
  provider: 'clip';
  branch: BranchId;
  configured: boolean;
  mode: 'live' | 'pending_credentials';
  paymentRequestId?: string;
  reference?: string;
  amount?: number;
  status?: 'pending' | 'approved' | 'rejected' | 'cancelled';
  rawStatus?: string;
  error?: string;
  message?: string;
}

export interface ClipPaymentStatusResponse {
  provider: 'clip';
  branch: BranchId;
  configured: boolean;
  mode: 'live' | 'pending_credentials';
  paymentRequestId: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  rawStatus?: string;
  authCode?: string;
  cardLast4?: string;
  error?: string;
  message?: string;
}

export async function fetchClipTerminalStatus(branch: BranchId): Promise<ClipTerminalStatus> {
  try {
    const res = await fetch(`/api/clip/status?branch=${encodeURIComponent(branch)}`);
    if (!res.ok) {
      throw new Error('status_error');
    }
    return await res.json();
  } catch {
    return {
      provider: 'clip',
      branch,
      configured: false,
      hasCredentials: false,
      hasTerminalSerial: false,
      serialMasked: null,
      mode: 'pending_credentials',
    };
  }
}

export async function createClipPaymentIntent(params: {
  amount: number;
  reference: string;
  branch: BranchId;
  description?: string;
}): Promise<ClipPaymentIntentResponse> {
  const res = await fetch('/api/clip/payment-intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data?.mode) {
    throw new Error(data?.message || 'No se pudo iniciar el cobro en la terminal Clip.');
  }
  return data;
}

export async function fetchClipPaymentStatus(
  paymentRequestId: string,
  branch: BranchId
): Promise<ClipPaymentStatusResponse> {
  const res = await fetch(
    `/api/clip/payment-intent/${encodeURIComponent(paymentRequestId)}?branch=${encodeURIComponent(branch)}`
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data?.status) {
    throw new Error(data?.message || 'Error consultando el estado del cobro en Clip.');
  }
  return data;
}

export async function cancelClipPaymentIntent(
  paymentRequestId: string,
  branch: BranchId
): Promise<boolean> {
  try {
    const res = await fetch(
      `/api/clip/payment-intent/${encodeURIComponent(paymentRequestId)}?branch=${encodeURIComponent(branch)}`,
      { method: 'DELETE' }
    );
    const data = await res.json().catch(() => ({}));
    return Boolean(res.ok && data?.cancelled !== false);
  } catch {
    return false;
  }
}
