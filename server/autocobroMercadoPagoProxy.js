/**
 * Isolated Mercado Pago Point Proxy for Caja Rápida / Autocobro ONLY.
 *
 * Security & Isolation Guarantees:
 * - Completely separate from El Refugio and Zakia counter terminals (zero shared config or state).
 * - Private credentials are read EXCLUSIVELY from server-side process.env (never from browser payloads).
 * - Targets dedicated Newland N950 terminal (SN: NCD600532942) with auto-discovery fallback.
 */

import { handleMercadoPagoProxyAction } from './mercadoPagoProxy.js';

export const AUTOCOBRO_DEFAULT_SERIAL = 'NCD600532942';
export const AUTOCOBRO_DEFAULT_DEVICE_ID = 'NEWLAND_N950__N950NCD600532942';

let cachedResolvedDeviceId = '';
let cachedDeviceLookupAt = 0;

function sanitizeToken(raw) {
  return String(raw || '')
    .trim()
    .replace(/^Bearer\s+/i, '')
    .replace(/^['"]|['"]$/g, '');
}

/**
 * Validates that a Mercado Pago production Access Token is present and not truncated.
 * Production tokens follow: APP_USR-<appId>-<mmddhh>-<32hex>-<userId> (~65-90 chars).
 */
function isCompleteAccessToken(token) {
  if (!token) return false;
  if (token.length < 45) return false;
  return /^(APP_USR-|TEST-)/i.test(token);
}

export function normalizeAutocobroDeviceId(rawId) {
  const trimmed = String(rawId || '').trim();
  if (!trimmed) return AUTOCOBRO_DEFAULT_DEVICE_ID;
  if (trimmed.includes('__')) return trimmed;
  if (/^N950NCD/i.test(trimmed)) return `NEWLAND_N950__${trimmed.toUpperCase()}`;
  if (/^NCD/i.test(trimmed)) return `NEWLAND_N950__N950${trimmed.toUpperCase()}`;
  return trimmed;
}

function getServerCredentials() {
  const accessToken = sanitizeToken(process.env.MP_AUTOCOBRO_ACCESS_TOKEN);
  const configuredDeviceId = normalizeAutocobroDeviceId(
    process.env.MP_AUTOCOBRO_DEVICE_ID || AUTOCOBRO_DEFAULT_DEVICE_ID
  );
  const publicKey = String(process.env.MP_AUTOCOBRO_PUBLIC_KEY || '').trim();
  const clientId = String(process.env.MP_AUTOCOBRO_CLIENT_ID || '').trim();

  return {
    accessToken,
    hasToken: Boolean(accessToken),
    hasCompleteToken: isCompleteAccessToken(accessToken),
    configuredDeviceId,
    publicKeyConfigured: Boolean(publicKey),
    clientIdConfigured: Boolean(clientId),
  };
}

export function getAutocobroMercadoPagoStatus() {
  const creds = getServerCredentials();
  const missingEnvVars = [];
  if (!creds.hasToken || !creds.hasCompleteToken) {
    missingEnvVars.push('MP_AUTOCOBRO_ACCESS_TOKEN');
  }

  return {
    statusCode: 200,
    body: {
      configured: creds.hasCompleteToken,
      tokenTruncated: creds.hasToken && !creds.hasCompleteToken,
      provider: 'mercadopago',
      model: 'Newland N950',
      serial: AUTOCOBRO_DEFAULT_SERIAL,
      deviceId: cachedResolvedDeviceId || creds.configuredDeviceId,
      missingEnvVars,
    },
  };
}

/**
 * Resolves the exact device ID registered under the Autocobro Mercado Pago account
 * matching SN NCD600532942 (in case Mercado Pago formats the prefix slightly differently).
 */
async function resolveAutocobroDeviceId(accessToken, preferredDeviceId, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedResolvedDeviceId && now - cachedDeviceLookupAt < 10 * 60 * 1000) {
    return cachedResolvedDeviceId;
  }

  try {
    const listRes = await handleMercadoPagoProxyAction({
      action: 'get_devices',
      access_token: accessToken,
    });
    const devices = Array.isArray(listRes?.body?.devices) ? listRes.body.devices : [];
    const matched = devices.find((d) => {
      const id = String(d?.id || '').toUpperCase();
      return id.includes(AUTOCOBRO_DEFAULT_SERIAL);
    });
    if (matched?.id) {
      cachedResolvedDeviceId = String(matched.id);
      cachedDeviceLookupAt = now;
      return cachedResolvedDeviceId;
    }
    if (devices.length === 1 && devices[0]?.id) {
      cachedResolvedDeviceId = String(devices[0].id);
      cachedDeviceLookupAt = now;
      return cachedResolvedDeviceId;
    }
  } catch {
    // Fall back to preferredDeviceId
  }

  return preferredDeviceId;
}

export async function createAutocobroPaymentIntent(payload = {}) {
  const creds = getServerCredentials();
  if (!creds.hasCompleteToken) {
    return {
      statusCode: 200,
      body: {
        configured: false,
        mode: 'pending_credentials',
        tokenTruncated: creds.hasToken && !creds.hasCompleteToken,
        deviceId: creds.configuredDeviceId,
        serial: AUTOCOBRO_DEFAULT_SERIAL,
        message: creds.hasToken
          ? 'El Access Token de Mercado Pago para Caja Rápida está incompleto. Pega el Access Token completo en MP_AUTOCOBRO_ACCESS_TOKEN.'
          : 'Falta configurar MP_AUTOCOBRO_ACCESS_TOKEN en las variables del servidor para cobrar en la terminal NCD600532942.',
      },
    };
  }

  const numAmount = Number(payload.amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0 || numAmount > 500000) {
    return {
      statusCode: 400,
      body: {
        configured: true,
        status: 'ERROR',
        error_code: 'INVALID_AMOUNT',
        error_message: 'El monto a cobrar debe ser válido y mayor a $0.00.',
      },
    };
  }

  const reference = String(payload.reference || payload.folio || `AUTO-${Date.now()}`)
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 50);

  const previousIntentId = payload.previous_intent_id
    ? String(payload.previous_intent_id).trim().slice(0, 120)
    : undefined;

  let deviceId = cachedResolvedDeviceId || creds.configuredDeviceId;

  let result = await handleMercadoPagoProxyAction({
    action: 'create_intent',
    access_token: creds.accessToken,
    device_id: deviceId,
    amount: numAmount,
    reference,
    previous_intent_id: previousIntentId,
    print_on_terminal: payload.print_on_terminal !== false,
  });

  // If device ID prefix differed on first call (e.g., 404 device not found), auto-discover NCD600532942 once and retry
  if (result.statusCode === 404 || String(result?.body?.error_message || '').toLowerCase().includes('device')) {
    const discovered = await resolveAutocobroDeviceId(creds.accessToken, deviceId, true);
    if (discovered && discovered !== deviceId) {
      deviceId = discovered;
      result = await handleMercadoPagoProxyAction({
        action: 'create_intent',
        access_token: creds.accessToken,
        device_id: deviceId,
        amount: numAmount,
        reference,
        previous_intent_id: previousIntentId,
        print_on_terminal: payload.print_on_terminal !== false,
      });
    }
  }

  return {
    statusCode: result.statusCode || 200,
    body: {
      configured: true,
      ...result.body,
      device_id: deviceId,
    },
  };
}

export async function checkAutocobroPaymentIntent(payload = {}) {
  const creds = getServerCredentials();
  if (!creds.hasCompleteToken) {
    return {
      statusCode: 503,
      body: {
        configured: false,
        status: 'ERROR',
        error_message: 'Falta MP_AUTOCOBRO_ACCESS_TOKEN en el servidor.',
      },
    };
  }

  const intentId = String(payload.intent_id || '').trim().slice(0, 120);
  const reference = String(payload.reference || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 50);
  const amount = Number(payload.amount || 0);
  const serverCreatedAt = Number(payload.server_created_at || 0) || undefined;
  const deviceId = cachedResolvedDeviceId || creds.configuredDeviceId;

  const result = await handleMercadoPagoProxyAction({
    action: 'check_intent',
    access_token: creds.accessToken,
    device_id: deviceId,
    intent_id: intentId,
    reference,
    amount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
    server_created_at: serverCreatedAt,
    deep_check: payload.deep_check === true,
  });

  return {
    statusCode: result.statusCode || 200,
    body: result.body,
  };
}

export async function cancelAutocobroPaymentIntent(payload = {}) {
  const creds = getServerCredentials();
  if (!creds.hasCompleteToken) {
    return {
      statusCode: 200,
      body: { status: 'NO_ACTIVE_INTENT' },
    };
  }

  const intentId = String(payload.intent_id || '').trim().slice(0, 120);
  const deviceId = cachedResolvedDeviceId || creds.configuredDeviceId;

  const result = await handleMercadoPagoProxyAction({
    action: 'cancel_intent',
    access_token: creds.accessToken,
    device_id: deviceId,
    intent_id: intentId || undefined,
  });

  return {
    statusCode: result.statusCode || 200,
    body: result.body,
  };
}

export async function diagnoseAutocobroMercadoPago() {
  const creds = getServerCredentials();
  if (!creds.hasCompleteToken) {
    return {
      statusCode: 200,
      body: {
        configured: false,
        status: creds.hasToken ? 'TRUNCATED_TOKEN' : 'MISSING_CREDENTIALS',
        serial: AUTOCOBRO_DEFAULT_SERIAL,
        deviceId: creds.configuredDeviceId,
        message: creds.hasToken
          ? 'El Access Token configurado está incompleto.'
          : 'Falta configurar MP_AUTOCOBRO_ACCESS_TOKEN en las variables del servidor.',
      },
    };
  }

  const res = await handleMercadoPagoProxyAction({
    action: 'diagnose',
    access_token: creds.accessToken,
  });
  const devices = Array.isArray(res?.body?.devices) ? res.body.devices : [];
  const matched = devices.find((d) => String(d?.id || '').toUpperCase().includes(AUTOCOBRO_DEFAULT_SERIAL));
  if (matched?.id) {
    cachedResolvedDeviceId = String(matched.id);
    cachedDeviceLookupAt = Date.now();
  }

  return {
    statusCode: 200,
    body: {
      configured: true,
      status: res?.body?.status || 'ERROR',
      deviceFound: Boolean(matched),
      deviceId: matched?.id || cachedResolvedDeviceId || creds.configuredDeviceId,
      operatingMode: matched?.operating_mode || null,
      totalDevices: devices.length,
      message: matched
        ? `Terminal Caja Rápida (${matched.id}) conectada en modo ${matched.operating_mode || 'PDV'}.`
        : res?.body?.message || 'No se encontró la terminal NCD600532942 en esta cuenta.',
    },
  };
}
