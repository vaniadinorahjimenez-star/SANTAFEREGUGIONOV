/**
 * Netlify Serverless Function: autocobro-mp.js
 * Rutas: /api/autocobro-mp/* -> /.netlify/functions/autocobro-mp/:splat
 *
 * Canal EXCLUSIVO de Mercado Pago Point para Caja Rápida / Autocobro (Terminal N950 SN: NCD600532942).
 * Completamente aislado de las terminales de mostrador de El Refugio y Zakia.
 * Las credenciales privadas se leen únicamente de las variables de entorno del servidor (process.env).
 */

import {
  getAutocobroMercadoPagoStatus,
  diagnoseAutocobroMercadoPago,
  createAutocobroPaymentIntent,
  checkAutocobroPaymentIntent,
  cancelAutocobroPaymentIntent,
} from '../../server/autocobroMercadoPagoProxy.js';

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function getSubRoute(event) {
  const rawPath = String(event.path || event.rawUrl || '');
  const cleaned = rawPath.split('?')[0].replace(/\/+$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || '';
  if (last === 'autocobro-mp') {
    return String(event.queryStringParameters?.action || 'status').trim();
  }
  return last;
}

export const handler = async (event) => {
  const method = String(event.httpMethod || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        ...BASE_HEADERS,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
      body: '',
    };
  }

  try {
    const route = getSubRoute(event);

    if (route === 'status' && method === 'GET') {
      const result = getAutocobroMercadoPagoStatus();
      return {
        statusCode: result.statusCode || 200,
        headers: BASE_HEADERS,
        body: JSON.stringify(result.body),
      };
    }

    if (route === 'diagnose' && method === 'GET') {
      const result = await diagnoseAutocobroMercadoPago();
      return {
        statusCode: result.statusCode || 200,
        headers: BASE_HEADERS,
        body: JSON.stringify(result.body),
      };
    }

    if (method === 'POST') {
      let payload = {};
      if (event.body) {
        try {
          payload = JSON.parse(event.body);
        } catch {
          return {
            statusCode: 400,
            headers: BASE_HEADERS,
            body: JSON.stringify({
              status: 'ERROR',
              error_code: 'INVALID_JSON',
              error_message: 'El cuerpo de la petición no es un JSON válido.',
            }),
          };
        }
      }

      if (route === 'payment-intent') {
        const result = await createAutocobroPaymentIntent(payload);
        return {
          statusCode: result.statusCode || 200,
          headers: BASE_HEADERS,
          body: JSON.stringify(result.body),
        };
      }

      if (route === 'check-intent') {
        const result = await checkAutocobroPaymentIntent(payload);
        return {
          statusCode: result.statusCode || 200,
          headers: BASE_HEADERS,
          body: JSON.stringify(result.body),
        };
      }

      if (route === 'cancel-intent') {
        const result = await cancelAutocobroPaymentIntent(payload);
        return {
          statusCode: result.statusCode || 200,
          headers: BASE_HEADERS,
          body: JSON.stringify(result.body),
        };
      }
    }

    return {
      statusCode: 404,
      headers: BASE_HEADERS,
      body: JSON.stringify({ error: 'NOT_FOUND', route }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: BASE_HEADERS,
      body: JSON.stringify({
        error: 'AUTOCOBRO_MP_ERROR',
        message: err?.message || 'Error interno en autocobro-mp',
      }),
    };
  }
};

export default handler;
