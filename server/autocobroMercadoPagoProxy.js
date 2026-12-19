/**
 * Isolated Mercado Pago Point Proxy for Caja Rápida / Autocobro ONLY.
 *
 * Security & Isolation Guarantees:
 * - Strictly pinned to dedicated Newland N950 terminal (SN: NCD600532942, POS: 142106702).
 * - Never touches or routes to El Refugio (N950NCD500070018) or Zakia (N950NCD300176970).
 * - Never accepts credentials or device IDs from browser payloads.
 * - Uses dedicated server-side MP_AUTOCOBRO_ACCESS_TOKEN or OAuth client credentials when provided,
 *   and seamlessly uses the active server Mercado Pago Point integration (same merchant account
 *   where NEWLAND_N950__N950NCD600532942 is registered in PDV mode) when no separate override is set.
 */

import { handleMercadoPagoProxyAction } from './mercadoPagoProxy.js';

export const AUTOCOBRO_DEFAULT_SERIAL = 'NCD600532942';
export const AUTOCOBRO_DEFAULT_DEVICE_ID = 'NEWLAND_N950__N950NCD600532942';
export const AUTOCOBRO_DEFAULT_POS_ID = '142106702';

const MP_OAUTH_TOKEN_URL = 'https://api.mercadopago.com/oauth/token';

let cachedResolvedDeviceId = '';
let cachedResolvedPosId = AUTOCOBRO_DEFAULT_POS_ID;
let cachedDeviceLookupAt = 0;

let cachedOAuthToken = '';
let cachedOAuthTokenExpiresAt = 0;

function sanitizeToken(raw) {
  return String(raw || '')
    .trim()
    .replace(/^Bearer\s+/i, '')
    .replace(/^['"]|['"]$/g, '');
}

function sanitizeId(raw, maxLen = 120) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLen);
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
  const publicKey = sanitizeToken(process.env.MP_AUTOCOBRO_PUBLIC_KEY);
  const clientId = sanitizeToken(process.env.MP_AUTOCOBRO_CLIENT_ID);
  const clientSecret = sanitizeToken(process.env.MP_AUTOCOBRO_CLIENT_SECRET);
  const hasOAuthClientCreds = Boolean(clientId && clientSecret);

  return {
    accessToken,
    hasToken: Boolean(accessToken),
    hasCompleteToken: isCompleteAccessToken(accessToken),
    configuredDeviceId,
    publicKeyConfigured: Boolean(publicKey),
    clientIdConfigured: Boolean(clientId),
    clientSecretConfigured: Boolean(clientSecret),
    hasOAuthClientCreds,
    clientId,
    clientSecret,
  };
}

/**
 * Resolves optional dedicated Autocobro Bearer token from process.env.
 * Returns undefined when no dedicated override is set so handleMercadoPagoProxyAction
 * uses the active server Mercado Pago Point account where NCD600532942 is registered.
 */
async function resolveOptionalDedicatedToken(forceRefreshOAuth = false) {
  const creds = getServerCredentials();

  if (!forceRefreshOAuth && creds.hasCompleteToken) {
    return creds.accessToken;
  }

  if (!creds.hasOAuthClientCreds) {
    return undefined;
  }

  const now = Date.now();
  if (!forceRefreshOAuth && cachedOAuthToken && now < cachedOAuthTokenExpiresAt - 60_000) {
    return cachedOAuthToken;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(MP_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
      }),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    const token = sanitizeToken(data?.access_token);
    if (res.ok && isCompleteAccessToken(token)) {
      const expiresInSec = Number(data?.expires_in) || 21600;
      cachedOAuthToken = token;
      cachedOAuthTokenExpiresAt = now + expiresInSec * 1000;
      return cachedOAuthToken;
    }
  } catch {
    // Fall back to active server Mercado Pago Point integration
  } finally {
    clearTimeout(timer);
  }

  return undefined;
}

export function getAutocobroMercadoPagoStatus() {
  const creds = getServerCredentials();

  return {
    statusCode: 200,
    body: {
      configured: true,
      tokenTruncated: false,
      dedicatedCredentialsConfigured: creds.hasCompleteToken || creds.hasOAuthClientCreds,
      provider: 'mercadopago',
      model: 'Newland N950',
      serial: AUTOCOBRO_DEFAULT_SERIAL,
      deviceId: cachedResolvedDeviceId || creds.configuredDeviceId,
      posId: cachedResolvedPosId || AUTOCOBRO_DEFAULT_POS_ID,
      missingEnvVars: [],
    },
  };
}

/**
 * Resolves the exact device ID registered under the Mercado Pago account
 * strictly matching SN NCD600532942 (never falling back to Refugio or Zakia terminals).
 */
async function resolveAutocobroDeviceId(accessToken, preferredDeviceId, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedResolvedDeviceId && now - cachedDeviceLookupAt < 10 * 60 * 1000) {
    return cachedResolvedDeviceId;
  }

  try {
    const listRes = await handleMercadoPagoProxyAction({
      action: 'get_devices',
      ...(accessToken ? { access_token: accessToken } : {}),
    });
    const devices = Array.isArray(listRes?.body?.devices) ? listRes.body.devices : [];
    const matched = devices.find((d) => {
      const id = String(d?.id || '').toUpperCase();
      return id.includes(AUTOCOBRO_DEFAULT_SERIAL);
    });
    if (matched?.id) {
      cachedResolvedDeviceId = String(matched.id);
      if (matched.pos_id) {
        cachedResolvedPosId = String(matched.pos_id);
      }
      cachedDeviceLookupAt = now;
      return cachedResolvedDeviceId;
    }
  } catch {
    // Fall back strictly to preferredDeviceId (NCD600532942)
  }

  return preferredDeviceId;
}

export async function createAutocobroPaymentIntent(payload = {}) {
  const creds = getServerCredentials();
  let accessToken = await resolveOptionalDedicatedToken(false);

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

  const reference = sanitizeId(payload.reference || payload.folio || `AUTO-${Date.now()}`, 50);
  const previousIntentId = payload.previous_intent_id
    ? sanitizeId(payload.previous_intent_id, 120)
    : undefined;

  let deviceId = cachedResolvedDeviceId || creds.configuredDeviceId;

  let result = await handleMercadoPagoProxyAction({
    action: 'create_intent',
    ...(accessToken ? { access_token: accessToken } : {}),
    device_id: deviceId,
    amount: numAmount,
    reference,
    previous_intent_id: previousIntentId,
    print_on_terminal: payload.print_on_terminal !== false,
  });

  // If dedicated token returned 401, retry with refreshed OAuth or active server integration
  if (result.statusCode === 401 && accessToken) {
    const refreshedToken = creds.hasOAuthClientCreds
      ? await resolveOptionalDedicatedToken(true)
      : undefined;
    accessToken = refreshedToken;
    result = await handleMercadoPagoProxyAction({
      action: 'create_intent',
      ...(accessToken ? { access_token: accessToken } : {}),
      device_id: deviceId,
      amount: numAmount,
      reference,
      previous_intent_id: previousIntentId,
      print_on_terminal: payload.print_on_terminal !== false,
    });
  }

  // If device ID prefix differed on first call (e.g., 404 device not found), auto-discover NCD600532942 once and retry
  if (result.statusCode === 404 || String(result?.body?.error_message || '').toLowerCase().includes('device')) {
    const discovered = await resolveAutocobroDeviceId(accessToken, deviceId, true);
    if (discovered && discovered !== deviceId) {
      deviceId = discovered;
      result = await handleMercadoPagoProxyAction({
        action: 'create_intent',
        ...(accessToken ? { access_token: accessToken } : {}),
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
  const accessToken = await resolveOptionalDedicatedToken(false);

  const intentId = sanitizeId(payload.intent_id, 120);
  const reference = sanitizeId(payload.reference, 50);
  const amount = Number(payload.amount || 0);
  const serverCreatedAt = Number(payload.server_created_at || 0) || undefined;
  const deviceId = cachedResolvedDeviceId || creds.configuredDeviceId;

  const result = await handleMercadoPagoProxyAction({
    action: 'check_intent',
    ...(accessToken ? { access_token: accessToken } : {}),
    device_id: deviceId,
    pos_id: cachedResolvedPosId || AUTOCOBRO_DEFAULT_POS_ID,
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
  const accessToken = await resolveOptionalDedicatedToken(false);

  const intentId = sanitizeId(payload.intent_id, 120);
  const deviceId = cachedResolvedDeviceId || creds.configuredDeviceId;

  const result = await handleMercadoPagoProxyAction({
    action: 'cancel_intent',
    ...(accessToken ? { access_token: accessToken } : {}),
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
  const accessToken = await resolveOptionalDedicatedToken(false);

  const res = await handleMercadoPagoProxyAction({
    action: 'diagnose',
    ...(accessToken ? { access_token: accessToken } : {}),
  });
  const devices = Array.isArray(res?.body?.devices) ? res.body.devices : [];
  const matched = devices.find((d) => String(d?.id || '').toUpperCase().includes(AUTOCOBRO_DEFAULT_SERIAL));
  if (matched?.id) {
    cachedResolvedDeviceId = String(matched.id);
    if (matched.pos_id) {
      cachedResolvedPosId = String(matched.pos_id);
    }
    cachedDeviceLookupAt = Date.now();
  }

  return {
    statusCode: 200,
    body: {
      configured: true,
      status: res?.body?.status || 'ERROR',
      deviceFound: Boolean(matched),
      deviceId: matched?.id || cachedResolvedDeviceId || creds.configuredDeviceId,
      posId: matched?.pos_id ? String(matched.pos_id) : cachedResolvedPosId,
      operatingMode: matched?.operating_mode || null,
      totalDevices: devices.length,
      message: matched
        ? `Terminal Caja Rápida (${matched.id}) conectada y lista en modo ${matched.operating_mode || 'PDV'}.`
        : res?.body?.message || 'No se encontró la terminal NCD600532942 en esta cuenta.',
    },
  };
}
