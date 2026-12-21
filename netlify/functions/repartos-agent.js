/**
 * Netlify Serverless Function: repartos-agent.js
 * Ruta: /api/repartos-agent -> /.netlify/functions/repartos-agent
 *
 * Proxy server-side para el Asistente IA del módulo de Repartos usando @google/genai.
 */

import { handleRepartosAgentRequest } from '../../server/repartosAgentHandler.js';

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

export const handler = async (event) => {
  const method = String(event.httpMethod || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        ...BASE_HEADERS,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
      body: '',
    };
  }

  if (method !== 'POST') {
    return {
      statusCode: 405,
      headers: BASE_HEADERS,
      body: JSON.stringify({ ok: false, error: 'Método no permitido' }),
    };
  }

  try {
    let payload = {};
    if (event.body) {
      try {
        payload = JSON.parse(event.body);
      } catch {
        return {
          statusCode: 400,
          headers: BASE_HEADERS,
          body: JSON.stringify({ ok: false, error: 'Cuerpo JSON inválido' }),
        };
      }
    }

    const result = await handleRepartosAgentRequest(payload);
    return {
      statusCode: result.statusCode || 200,
      headers: BASE_HEADERS,
      body: JSON.stringify(result.body),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: BASE_HEADERS,
      body: JSON.stringify({
        ok: false,
        error: err?.message || 'Error interno en el Asistente de Repartos',
      }),
    };
  }
};

export default handler;
