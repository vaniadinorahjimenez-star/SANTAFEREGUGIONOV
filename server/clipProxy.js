/**
 * Shared Clip Terminal Proxy Handler (ESM — Server Only)
 * Used by both Express production server (server.js) and Vite dev middleware (vite.config.ts).
 *
 * Security guarantees:
 * - Credentials (CLIP_API_KEY, CLIP_API_SECRET, CLIP_TERMINAL_SERIAL_*) live exclusively in server process.env.
 * - Never exposes raw API keys or secrets in any HTTP response.
 * - Strictly validates branch, amount, reference, and paymentRequestId before making any outbound request.
 * - Hard 6s timeout on upstream Clip API calls so the kiosk never hangs.
 */

const DEFAULT_CLIP_BASE_URL = 'https://api-gw.payclip.com';
const CLIP_TIMEOUT_MS = 6000;
const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{4,80}$/;

function normalizeBranch(branch) {
  return String(branch || '').toLowerCase() === 'zakia' ? 'zakia' : 'refugio';
}

function getClipBaseUrl() {
  const custom = (process.env.CLIP_API_BASE_URL || '').trim();
  if (!custom) return DEFAULT_CLIP_BASE_URL;
  try {
    const parsed = new URL(custom);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('payclip.com')) {
      return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    }
  } catch {}
  return DEFAULT_CLIP_BASE_URL;
}

function getClipCredentials(branch = 'refugio') {
  const normalizedBranch = normalizeBranch(branch);
  const apiKey = (process.env.CLIP_API_KEY || '').trim();
  const apiSecret = (process.env.CLIP_API_SECRET || '').trim();
  const branchSerial =
    normalizedBranch === 'zakia'
      ? (process.env.CLIP_TERMINAL_SERIAL_ZAKIA || process.env.CLIP_TERMINAL_SERIAL || '').trim()
      : (process.env.CLIP_TERMINAL_SERIAL_REFUGIO || process.env.CLIP_TERMINAL_SERIAL || '').trim();

  const hasCredentials = Boolean(apiKey && apiSecret);
  const hasTerminalSerial = Boolean(branchSerial);
  const configured = hasCredentials && hasTerminalSerial;

  const serialMasked = branchSerial
    ? branchSerial.length > 4
      ? `${'*'.repeat(Math.max(4, branchSerial.length - 4))}${branchSerial.slice(-4)}`
      : '****'
    : null;

  return {
    branch: normalizedBranch,
    apiKey,
    apiSecret,
    serial: branchSerial,
    serialMasked,
    hasCredentials,
    hasTerminalSerial,
    configured,
  };
}

function buildBasicAuthHeader(apiKey, apiSecret) {
  const token = Buffer.from(`${apiKey}:${apiSecret}`, 'utf8').toString('base64');
  return {
    Authorization: `Basic ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = CLIP_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function mapClipStatus(rawStatus) {
  const normalized = String(rawStatus || '').trim().toUpperCase();
  if (['PAID', 'APPROVED', 'COMPLETED', 'SUCCESS', 'SETTLED'].includes(normalized)) {
    return 'approved';
  }
  if (['CANCELLED', 'CANCELED', 'EXPIRED', 'VOIDED'].includes(normalized)) {
    return 'cancelled';
  }
  if (['DECLINED', 'REJECTED', 'FAILED', 'ERROR'].includes(normalized)) {
    return 'rejected';
  }
  return 'pending';
}

export function getClipTerminalStatus(branch = 'refugio') {
  const creds = getClipCredentials(branch);
  return {
    statusCode: 200,
    body: {
      provider: 'clip',
      branch: creds.branch,
      configured: creds.configured,
      hasCredentials: creds.hasCredentials,
      hasTerminalSerial: creds.hasTerminalSerial,
      serialMasked: creds.serialMasked,
      mode: creds.configured ? 'live' : 'pending_credentials',
    },
  };
}

export async function createClipPaymentIntent(payload = {}) {
  const branch = normalizeBranch(payload.branch);
  const creds = getClipCredentials(branch);

  const rawAmount = Number(payload.amount);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 50000) {
    return {
      statusCode: 400,
      body: {
        error: 'INVALID_AMOUNT',
        message: 'El monto debe ser un número válido mayor a $0 y menor o igual a $50,000.',
      },
    };
  }

  const amount = Math.round(rawAmount * 100) / 100;
  const rawRef = typeof payload.reference === 'string' ? payload.reference.trim() : '';
  const safeRef = rawRef.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || `AC-${Date.now()}`;
  const rawDesc = typeof payload.description === 'string' ? payload.description.trim() : '';
  const description = rawDesc.slice(0, 120) || `Autocobro Santa Fe (${branch === 'zakia' ? 'Zakia' : 'El Refugio'})`;

  if (!creds.configured) {
    return {
      statusCode: 200,
      body: {
        provider: 'clip',
        branch,
        configured: false,
        mode: 'pending_credentials',
        reference: safeRef,
        amount,
        message: 'Terminal Clip lista para activar en cuanto se agreguen las credenciales en Secrets.',
      },
    };
  }

  try {
    const baseUrl = getClipBaseUrl();
    const res = await fetchWithTimeout(`${baseUrl}/paymentrequest`, {
      method: 'POST',
      headers: buildBasicAuthHeader(creds.apiKey, creds.apiSecret),
      body: JSON.stringify({
        amount,
        assigned_user: process.env.CLIP_ASSIGNED_USER || undefined,
        serial_number_pos: creds.serial,
        reference: safeRef,
        message: description,
        tip_enabled: false,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        statusCode: res.status >= 400 && res.status < 600 ? res.status : 502,
        body: {
          error: 'CLIP_UPSTREAM_ERROR',
          configured: true,
          mode: 'live',
          message:
            (typeof data?.message === 'string' && data.message) ||
            (typeof data?.error_description === 'string' && data.error_description) ||
            'No se pudo enviar el cobro a la terminal Clip.',
        },
      };
    }

    const paymentRequestId =
      data?.payment_request_id || data?.id || data?.pinpad_request_id || safeRef;

    return {
      statusCode: 200,
      body: {
        provider: 'clip',
        branch,
        configured: true,
        mode: 'live',
        paymentRequestId: String(paymentRequestId),
        reference: safeRef,
        amount,
        status: mapClipStatus(data?.status || 'PENDING'),
        rawStatus: data?.status || 'PENDING',
      },
    };
  } catch (err) {
    return {
      statusCode: 504,
      body: {
        error: 'CLIP_TIMEOUT_OR_NETWORK',
        configured: true,
        mode: 'live',
        message:
          err?.name === 'AbortError'
            ? 'La terminal Clip tardó demasiado en responder. Intenta de nuevo.'
            : 'Error de conexión al comunicarse con Clip.',
      },
    };
  }
}

export async function getClipPaymentStatus(paymentRequestId, branch = 'refugio') {
  const id = String(paymentRequestId || '').trim();
  if (!SAFE_ID_REGEX.test(id)) {
    return {
      statusCode: 400,
      body: { error: 'INVALID_PAYMENT_ID', message: 'Identificador de cobro inválido.' },
    };
  }

  const creds = getClipCredentials(branch);
  if (!creds.configured) {
    return {
      statusCode: 200,
      body: {
        provider: 'clip',
        branch: creds.branch,
        configured: false,
        mode: 'pending_credentials',
        paymentRequestId: id,
        status: 'pending',
      },
    };
  }

  try {
    const baseUrl = getClipBaseUrl();
    const res = await fetchWithTimeout(
      `${baseUrl}/paymentrequest/${encodeURIComponent(id)}`,
      {
        method: 'GET',
        headers: buildBasicAuthHeader(creds.apiKey, creds.apiSecret),
      }
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        statusCode: res.status >= 400 && res.status < 600 ? res.status : 502,
        body: {
          error: 'CLIP_STATUS_ERROR',
          configured: true,
          mode: 'live',
          message:
            (typeof data?.message === 'string' && data.message) ||
            'No se pudo consultar el estado del cobro en Clip.',
        },
      };
    }

    return {
      statusCode: 200,
      body: {
        provider: 'clip',
        branch: creds.branch,
        configured: true,
        mode: 'live',
        paymentRequestId: id,
        status: mapClipStatus(data?.status),
        rawStatus: data?.status || 'PENDING',
        authCode: data?.receipt_no || data?.authorization_code || data?.approval_code || undefined,
        cardLast4: data?.last4 || data?.card?.last4 || undefined,
      },
    };
  } catch (err) {
    return {
      statusCode: 504,
      body: {
        error: 'CLIP_TIMEOUT_OR_NETWORK',
        configured: true,
        mode: 'live',
        message: 'No se pudo consultar la terminal Clip en este momento.',
      },
    };
  }
}

export async function cancelClipPaymentIntent(paymentRequestId, branch = 'refugio') {
  const id = String(paymentRequestId || '').trim();
  if (!SAFE_ID_REGEX.test(id)) {
    return {
      statusCode: 400,
      body: { error: 'INVALID_PAYMENT_ID', message: 'Identificador de cobro inválido.' },
    };
  }

  const creds = getClipCredentials(branch);
  if (!creds.configured) {
    return {
      statusCode: 200,
      body: {
        provider: 'clip',
        branch: creds.branch,
        configured: false,
        mode: 'pending_credentials',
        paymentRequestId: id,
        cancelled: true,
      },
    };
  }

  try {
    const baseUrl = getClipBaseUrl();
    const res = await fetchWithTimeout(
      `${baseUrl}/paymentrequest/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: buildBasicAuthHeader(creds.apiKey, creds.apiSecret),
      }
    );

    return {
      statusCode: res.ok ? 200 : res.status,
      body: {
        provider: 'clip',
        branch: creds.branch,
        configured: true,
        mode: 'live',
        paymentRequestId: id,
        cancelled: res.ok,
      },
    };
  } catch {
    return {
      statusCode: 504,
      body: {
        error: 'CLIP_CANCEL_ERROR',
        configured: true,
        mode: 'live',
        cancelled: false,
      },
    };
  }
}
