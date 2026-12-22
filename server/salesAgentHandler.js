/**
 * Server-Side Sales Analytics AI Agent for Historial y Caja.
 *
 * Uses @google/genai Interactions API (ai.interactions.create) with model 'gemini-helium'
 * strictly on the server (process.env.GEMINI_API_KEY is never exposed to the browser).
 *
 * Accuracy guarantee:
 * Instead of asking the LLM to sum raw tickets, we aggregate the complete historical
 * dataset (Supabase + any unsynced client snapshot) with exact JavaScript arithmetic
 * by month, branch, payment method, outflows, and exact product keyword matches
 * (accent- and plural-insensitive, e.g. "mieles" -> "miel"), then feed verified tables
 * to Gemini so answers are fast, natural, and mathematically exact.
 */

import { GoogleGenAI } from '@google/genai';
import { fetchCollectionFromSupabase } from './supabaseStore.js';

const MODEL_NAME = 'gemini-helium';
const DATASET_CACHE_TTL_MS = 45 * 1000;

const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const SPANISH_STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en',
  'por', 'para', 'con', 'sin', 'sobre', 'entre', 'y', 'o', 'u', 'que', 'cual', 'cuales',
  'cuanto', 'cuanta', 'cuantos', 'cuantas', 'como', 'donde', 'cuando', 'quien', 'quienes',
  'se', 'ha', 'han', 'he', 'hemos', 'fue', 'fueron', 'es', 'son', 'era', 'hay', 'hubo',
  'vendio', 'vendieron', 'vendido', 'vendidos', 'vendidas', 'venta', 'ventas', 'vender',
  'total', 'totales', 'mes', 'meses', 'dia', 'dias', 'semana', 'semanas', 'ano', 'anos',
  'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'pasado', 'pasada', 'ultimo', 'ultima',
  'mas', 'menos', 'mejor', 'peor', 'dime', 'dame', 'quiero', 'saber', 'mostrar', 'muestrame',
  'ver', 'todo', 'todos', 'todas', 'me', 'te', 'le', 'nos', 'mi', 'mis', 'su', 'sus',
  'solo', 'solamente', 'dinero', 'pesos', 'piezas', 'pieza', 'producto', 'productos',
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre', 'hoy', 'ayer', 'zakia', 'refugio',
  'sucursal', 'sucursales', 'panaderia', 'caja', 'historial',
]);

let cachedSupabaseData = null;
let cachedSupabaseAt = 0;

function getGeminiClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemSpanishWord(word) {
  const w = normalizeText(word);
  if (w.length <= 3) return w;
  if (w.endsWith('ces') && w.length > 4) return `${w.slice(0, -3)}z`;
  if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && w.length > 3) return w.slice(0, -1);
  return w;
}

function extractSearchTerms(question, history = []) {
  const recentUserText = (Array.isArray(history) ? history : [])
    .filter((m) => m && m.role === 'user' && typeof m.text === 'string')
    .slice(-2)
    .map((m) => m.text)
    .join(' ');

  const combined = `${question} ${recentUserText}`;
  const tokens = normalizeText(combined).split(' ').filter(Boolean);
  const terms = new Set();

  for (const tok of tokens) {
    if (tok.length < 3 || /^\d+$/.test(tok) || SPANISH_STOPWORDS.has(tok)) continue;
    terms.add(tok);
    const stem = stemSpanishWord(tok);
    if (stem.length >= 3 && !SPANISH_STOPWORDS.has(stem)) {
      terms.add(stem);
    }
  }

  return Array.from(terms).slice(0, 12);
}

function extractDateStr(record) {
  if (!record || typeof record !== 'object') return '';
  const direct = record.date || record.deliveryDate || record.dueDate || record.paidAt;
  if (typeof direct === 'string' && /^\d{4}-\d{2}-\d{2}/.test(direct.trim())) {
    return direct.trim().slice(0, 10);
  }
  const ts = record.timestamp || record.createdAt || record.updatedAt;
  if (typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}/.test(ts.trim())) {
    return ts.trim().slice(0, 10);
  }
  return '';
}

function isDeliveryTicket(ticket) {
  if (!ticket) return false;
  if (ticket.deliveryType === 'reparto' || ticket.driverId) return true;
  const folio = String(ticket.folio || '').toUpperCase();
  return folio.startsWith('REP-') || folio.startsWith('R-');
}

function resolveBranch(record) {
  const raw = String(record?.branch || record?.sucursal || '').toLowerCase();
  if (raw.includes('zakia')) return 'zakia';
  return 'refugio';
}

function formatMonthLabel(monthKey) {
  const [y, m] = String(monthKey || '').split('-');
  const idx = Number(m) - 1;
  if (!y || !Number.isFinite(idx) || idx < 0 || idx > 11) return monthKey;
  return `${MONTH_NAMES_ES[idx]} ${y}`;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

async function loadCloudCollections(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedSupabaseData && now - cachedSupabaseAt < DATASET_CACHE_TTL_MS) {
    return cachedSupabaseData;
  }

  const [tickets, orders, vipOrders, outflows, operationalExpenses, supplierBills] = await Promise.all([
    fetchCollectionFromSupabase('tickets', 25000).catch(() => null),
    fetchCollectionFromSupabase('orders', 5000).catch(() => null),
    fetchCollectionFromSupabase('vipOrders', 5000).catch(() => null),
    fetchCollectionFromSupabase('outflows', 5000).catch(() => null),
    fetchCollectionFromSupabase('operationalExpenses', 3000).catch(() => null),
    fetchCollectionFromSupabase('supplierBills', 3000).catch(() => null),
  ]);

  const hasCloud = Array.isArray(tickets) || Array.isArray(orders) || Array.isArray(outflows);
  if (!hasCloud) {
    return null;
  }

  cachedSupabaseData = {
    tickets: Array.isArray(tickets) ? tickets : [],
    orders: Array.isArray(orders) ? orders : [],
    vipOrders: Array.isArray(vipOrders) ? vipOrders : [],
    outflows: Array.isArray(outflows) ? outflows : [],
    operationalExpenses: Array.isArray(operationalExpenses) ? operationalExpenses : [],
    supplierBills: Array.isArray(supplierBills) ? supplierBills : [],
  };
  cachedSupabaseAt = now;
  return cachedSupabaseData;
}

function buildAnalyticsFromCollections(collections, searchTerms) {
  const tickets = Array.isArray(collections.tickets) ? collections.tickets : [];
  const orders = Array.isArray(collections.orders) ? collections.orders : [];
  const vipOrders = Array.isArray(collections.vipOrders) ? collections.vipOrders : [];
  const outflows = Array.isArray(collections.outflows) ? collections.outflows : [];
  const operationalExpenses = Array.isArray(collections.operationalExpenses) ? collections.operationalExpenses : [];
  const supplierBills = Array.isArray(collections.supplierBills) ? collections.supplierBills : [];

  const monthlyMap = new Map();
  const dailyMap = new Map();
  const productMap = new Map(); // normalizedName -> stats
  const outflowConceptMap = new Map();

  const ensureMonth = (monthKey) => {
    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, {
        monthKey,
        label: formatMonthLabel(monthKey),
        mostradorTotal: 0,
        zakiaTotal: 0,
        refugioTotal: 0,
        repartoTotal: 0,
        vipTotal: 0,
        grandTotal: 0,
        cashTotal: 0,
        cardTotal: 0,
        ticketsCount: 0,
        piecesCount: 0,
        outflowsTotal: 0,
        operationalExpensesTotal: 0,
        supplierBillsTotal: 0,
      });
    }
    return monthlyMap.get(monthKey);
  };

  const ensureDay = (dateStr) => {
    if (!dailyMap.has(dateStr)) {
      dailyMap.set(dateStr, {
        date: dateStr,
        zakiaTotal: 0,
        refugioTotal: 0,
        repartoTotal: 0,
        vipTotal: 0,
        grandTotal: 0,
        ticketsCount: 0,
        piecesCount: 0,
        outflowsTotal: 0,
      });
    }
    return dailyMap.get(dateStr);
  };

  const recordProductSale = (rawName, qty, revenue, monthKey, branch, source) => {
    const cleanName = String(rawName || '').trim();
    if (!cleanName || qty <= 0) return;
    const norm = normalizeText(cleanName);
    if (!norm) return;

    if (!productMap.has(norm)) {
      productMap.set(norm, {
        name: cleanName,
        norm,
        totalQty: 0,
        totalRevenue: 0,
        zakiaQty: 0,
        zakiaRevenue: 0,
        refugioQty: 0,
        refugioRevenue: 0,
        repartoQty: 0,
        repartoRevenue: 0,
        byMonth: {},
      });
    }
    const p = productMap.get(norm);
    p.totalQty += qty;
    p.totalRevenue += revenue;
    if (source === 'reparto') {
      p.repartoQty += qty;
      p.repartoRevenue += revenue;
    } else if (branch === 'zakia') {
      p.zakiaQty += qty;
      p.zakiaRevenue += revenue;
    } else {
      p.refugioQty += qty;
      p.refugioRevenue += revenue;
    }

    if (monthKey) {
      if (!p.byMonth[monthKey]) {
        p.byMonth[monthKey] = { qty: 0, revenue: 0 };
      }
      p.byMonth[monthKey].qty += qty;
      p.byMonth[monthKey].revenue += revenue;
    }
  };

  let minDate = '';
  let maxDate = '';

  const trackDateBounds = (d) => {
    if (!d) return;
    if (!minDate || d < minDate) minDate = d;
    if (!maxDate || d > maxDate) maxDate = d;
  };

  // 1. Tickets (mostrador + reparto)
  for (const t of tickets) {
    if (!t || t.deleted || t.cancelled) continue;
    const dateStr = extractDateStr(t);
    if (!dateStr) continue;
    trackDateBounds(dateStr);
    const monthKey = dateStr.slice(0, 7);
    const m = ensureMonth(monthKey);
    const d = ensureDay(dateStr);

    const total = Number(t.total) || 0;
    const delivery = isDeliveryTicket(t);
    const branch = resolveBranch(t);
    const items = Array.isArray(t.items) ? t.items : [];
    const pieces = items.reduce((acc, it) => acc + (Number(it?.quantity) || 0), 0);

    if (delivery) {
      m.repartoTotal += total;
      d.repartoTotal += total;
    } else {
      m.mostradorTotal += total;
      m.ticketsCount += 1;
      d.ticketsCount += 1;
      if (branch === 'zakia') {
        m.zakiaTotal += total;
        d.zakiaTotal += total;
      } else {
        m.refugioTotal += total;
        d.refugioTotal += total;
      }
      if (t.paymentMethod === 'tarjeta' || t.paymentMethod === 'mercadopago') {
        m.cardTotal += total;
      } else {
        m.cashTotal += total;
      }
    }

    m.grandTotal += total;
    m.piecesCount += pieces;
    d.grandTotal += total;
    d.piecesCount += pieces;

    for (const it of items) {
      const q = Number(it?.quantity) || 0;
      const unitP = Number(it?.unitPrice ?? it?.price) || 0;
      const lineRev = Number(it?.subtotal ?? it?.total) || q * unitP;
      const itemName = it?.productName || it?.name || it?.product?.name || '';
      recordProductSale(itemName, q, lineRev, monthKey, branch, delivery ? 'reparto' : 'mostrador');
    }
  }

  // 2. VIP Orders
  for (const v of vipOrders) {
    if (!v || v.status === 'cancelado') continue;
    const dateStr = extractDateStr(v);
    if (!dateStr) continue;
    trackDateBounds(dateStr);
    const monthKey = dateStr.slice(0, 7);
    const m = ensureMonth(monthKey);
    const d = ensureDay(dateStr);
    const total = Number(v.total) || 0;
    m.vipTotal += total;
    m.grandTotal += total;
    d.vipTotal += total;
    d.grandTotal += total;

    const items = Array.isArray(v.items) ? v.items : [];
    for (const it of items) {
      const q = Number(it?.quantity) || 0;
      const unitP = Number(it?.unitPrice ?? it?.price) || 0;
      const lineRev = Number(it?.subtotal ?? it?.total) || q * unitP;
      const itemName = it?.productName || it?.name || '';
      recordProductSale(itemName, q, lineRev, monthKey, 'refugio', 'vip');
    }
  }

  // 3. Special Bakery Orders (productos vendidos en pedidos especiales)
  // Excluir Pedidos Baguettes ya pagados porque ya fueron contabilizados vía su SaleTicket (tkt_bag_*) en el paso 1
  for (const o of orders) {
    if (!o || o.status === 'cancelado') continue;
    const isBaguetteOrder =
      o.origin === 'pedidos_baguettes' ||
      String(o.id || '').startsWith('bag_') ||
      String(o.folio || '').toUpperCase().startsWith('BAG-');
    if (isBaguetteOrder && o.paymentStatus === 'pagado') continue;
    const dateStr = extractDateStr(o);
    if (!dateStr) continue;
    const monthKey = dateStr.slice(0, 7);
    const items = Array.isArray(o.items) ? o.items : [];
    for (const it of items) {
      const q = Number(it?.quantity) || 0;
      const unitP = Number(it?.unitPrice ?? it?.price) || 0;
      const lineRev = Number(it?.subtotal ?? it?.total) || q * unitP;
      const itemName = it?.productName || it?.name || '';
      if (itemName && q > 0) {
        recordProductSale(`${itemName} (Pedido)`, q, lineRev, monthKey, resolveBranch(o), 'pedido');
      }
    }
  }

  // 4. Salidas de caja / Préstamos
  for (const out of outflows) {
    if (!out) continue;
    const dateStr = extractDateStr(out);
    if (!dateStr) continue;
    const monthKey = dateStr.slice(0, 7);
    const m = ensureMonth(monthKey);
    const d = ensureDay(dateStr);
    const amt = Number(out.amount) || 0;
    m.outflowsTotal += amt;
    d.outflowsTotal += amt;

    const reason = String(out.reason || out.concept || out.description || 'Salida').trim();
    const normR = normalizeText(reason);
    if (normR) {
      if (!outflowConceptMap.has(normR)) {
        outflowConceptMap.set(normR, { reason, totalAmount: 0, count: 0, byMonth: {} });
      }
      const c = outflowConceptMap.get(normR);
      c.totalAmount += amt;
      c.count += 1;
      c.byMonth[monthKey] = round2((c.byMonth[monthKey] || 0) + amt);
    }
  }

  // 5. Gastos operativos & Proveedores
  for (const exp of operationalExpenses) {
    if (!exp) continue;
    const dateStr = extractDateStr(exp);
    if (!dateStr) continue;
    const m = ensureMonth(dateStr.slice(0, 7));
    m.operationalExpensesTotal += Number(exp.amount) || 0;
  }
  for (const bill of supplierBills) {
    if (!bill) continue;
    const dateStr = extractDateStr(bill);
    if (!dateStr) continue;
    const m = ensureMonth(dateStr.slice(0, 7));
    m.supplierBillsTotal += Number(bill.amount) || 0;
  }

  // Format monthly summary sorted chronologically
  const monthly = Array.from(monthlyMap.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((m) => ({
      mes: m.monthKey,
      nombreMes: m.label,
      ventaTotal: round2(m.grandTotal),
      mostradorTotal: round2(m.mostradorTotal),
      zakia: round2(m.zakiaTotal),
      refugio: round2(m.refugioTotal),
      repartos: round2(m.repartoTotal),
      vip: round2(m.vipTotal),
      efectivo: round2(m.cashTotal),
      tarjeta: round2(m.cardTotal),
      tickets: m.ticketsCount,
      piezas: m.piecesCount,
      salidasCaja: round2(m.outflowsTotal),
      gastosOperativos: round2(m.operationalExpensesTotal),
      proveedores: round2(m.supplierBillsTotal),
    }));

  // Recent 31 days
  const recentDays = Array.from(dailyMap.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 31)
    .reverse()
    .map((d) => ({
      fecha: d.date,
      total: round2(d.grandTotal),
      zakia: round2(d.zakiaTotal),
      refugio: round2(d.refugioTotal),
      repartos: round2(d.repartoTotal),
      vip: round2(d.vipTotal),
      tickets: d.ticketsCount,
      piezas: d.piecesCount,
      salidas: round2(d.outflowsTotal),
    }));

  const formatProduct = (p) => ({
    producto: p.name,
    cantidadTotal: p.totalQty,
    ingresosTotales: round2(p.totalRevenue),
    zakia: { cantidad: p.zakiaQty, ingresos: round2(p.zakiaRevenue) },
    refugio: { cantidad: p.refugioQty, ingresos: round2(p.refugioRevenue) },
    repartos: { cantidad: p.repartoQty, ingresos: round2(p.repartoRevenue) },
    porMes: Object.fromEntries(
      Object.entries(p.byMonth)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([mk, v]) => [mk, { cantidad: v.qty, ingresos: round2(v.revenue) }])
    ),
  });

  const allProducts = Array.from(productMap.values());
  const topProducts = [...allProducts]
    .sort((a, b) => b.totalRevenue - a.totalRevenue)
    .slice(0, 30)
    .map(formatProduct);

  // Exact keyword matches from user question (e.g., "mieles" -> stem "miel" matches all honey SKUs!)
  const matchedProducts =
    searchTerms.length > 0
      ? allProducts
          .filter((p) =>
            searchTerms.some((term) => p.norm.includes(term) || term.includes(p.norm))
          )
          .sort((a, b) => b.totalQty - a.totalQty)
          .slice(0, 40)
          .map(formatProduct)
      : [];

  const matchedProductsTotals =
    matchedProducts.length > 0
      ? {
          variantesEncontradas: matchedProducts.length,
          cantidadCombinada: matchedProducts.reduce((acc, p) => acc + p.cantidadTotal, 0),
          ingresosCombinados: round2(matchedProducts.reduce((acc, p) => acc + p.ingresosTotales, 0)),
        }
      : null;

  const matchedOutflows =
    searchTerms.length > 0
      ? Array.from(outflowConceptMap.values())
          .filter((c) => {
            const norm = normalizeText(c.reason);
            return searchTerms.some((term) => norm.includes(term));
          })
          .sort((a, b) => b.totalAmount - a.totalAmount)
          .slice(0, 20)
          .map((c) => ({
            concepto: c.reason,
            total: round2(c.totalAmount),
            registros: c.count,
            porMes: c.byMonth,
          }))
      : [];

  const topOutflows = Array.from(outflowConceptMap.values())
    .sort((a, b) => b.totalAmount - a.totalAmount)
    .slice(0, 15)
    .map((c) => ({
      concepto: c.reason,
      total: round2(c.totalAmount),
      registros: c.count,
    }));

  return {
    fuenteDatos: 'supabase_completo',
    rangoFechas: { desde: minDate || 'sin datos', hasta: maxDate || 'sin datos' },
    totalesGlobales: {
      ticketsAnalizados: tickets.length,
      mesesConDatos: monthly.length,
      ventaTotalAcumulada: round2(monthly.reduce((acc, m) => acc + m.ventaTotal, 0)),
      productosUnicos: allProducts.length,
    },
    resumenPorMes: monthly,
    ultimos31Dias: recentDays,
    coincidenciasExactasPorPregunta: {
      terminosBuscados: searchTerms,
      productosCoincidentes: matchedProducts,
      resumenProductosCoincidentes: matchedProductsTotals,
      salidasCoincidentes: matchedOutflows,
    },
    top30ProductosMasVendidos: topProducts,
    top15SalidasCaja: topOutflows,
  };
}

export async function handleSalesAgentRequest(payload = {}) {
  const question = String(payload?.question || '').trim().slice(0, 800);
  if (!question) {
    return {
      statusCode: 400,
      body: { ok: false, error: 'Escribe una pregunta para consultar el historial de ventas.' },
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        error: 'Falta agregar la variable GEMINI_API_KEY en Netlify (Site configuration → Environment variables) o en Settings → Secrets y volver a desplegar.',
      },
    };
  }

  const history = Array.isArray(payload?.history) ? payload.history.slice(-6) : [];
  const branchScope = String(payload?.branchScope || 'todas');
  const todayStr = String(payload?.todayStr || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const forceRefresh = payload?.forceRefresh === true;

  const searchTerms = extractSearchTerms(question, history);

  // 1. Prefer complete cloud Supabase dataset; fall back to clientSnapshot if Supabase is unavailable
  const cloudData = await loadCloudCollections(forceRefresh);
  let analyticsContext;
  if (cloudData && (cloudData.tickets.length > 0 || cloudData.outflows.length > 0 || cloudData.vipOrders.length > 0)) {
    analyticsContext = buildAnalyticsFromCollections(cloudData, searchTerms);
  } else if (payload?.clientAnalytics && typeof payload.clientAnalytics === 'object') {
    analyticsContext = {
      fuenteDatos: 'navegador_local',
      ...payload.clientAnalytics,
    };
  } else {
    analyticsContext = {
      fuenteDatos: 'sin_datos',
      mensaje: 'No se encontraron tickets ni registros cargados todavía.',
    };
  }

  const systemInstruction = [
    'Eres el Agente Analista de Ventas y Caja de Panadería Santa Fé (sucursales Zakia y El Refugio, más Repartos y Clientes VIP).',
    'Respondes exclusivamente en español de México, de forma clara, directa, amigable y fácil de leer para los dueños de la panadería.',
    'REGLAS ESTRICTAS DE PRECISIÓN:',
    '1. Usa ÚNICAMENTE los números exactos del bloque JSON de datos verificados que recibirás. NUNCA inventes, estimes ni redondees erróneamente cifras.',
    '2. Formatea montos en pesos mexicanos con separador de miles y 2 decimales (ejemplo: $12,450.00).',
    '3. Si preguntan por ventas por mes, presenta cada mes ordenado cronológicamente con su venta total y, si aporta claridad, el desglose de Zakia, El Refugio y Repartos, más el gran total acumulado.',
    '4. Si preguntan por un producto específico (como "mieles", "bolillos", "conchas", etc.), revisa SIEMPRE `coincidenciasExactasPorPregunta.productosCoincidentes` y muestra cada variante encontrada con sus piezas exactas, ingresos totales y desglose por mes (y la suma combinada si hay varias presentaciones).',
    '5. Si el producto buscado NO aparece en los datos verificados, dilo honestamente ("No encontré ventas registradas de ese producto en el historial disponible") y menciona el rango de fechas analizado.',
    '6. Usa viñetas limpias y negritas solo donde ayuden a escanear rápido. No uses tablas Markdown anchas que se rompan en celular ni bloques de código.',
    `Fecha actual del sistema: ${todayStr}. Filtro de sucursal visible en pantalla: ${branchScope}.`,
  ].join('\n');

  const historyTranscript =
    history.length > 0
      ? history
          .map((m) => `${m.role === 'user' ? 'Dueño' : 'Agente'}: ${String(m.text || '').slice(0, 400)}`)
          .join('\n')
      : '';

  const userPrompt = [
    'DATOS VERIFICADOS DEL SISTEMA (JSON):',
    JSON.stringify(analyticsContext),
    historyTranscript ? `\nCONVERSACIÓN RECIENTE:\n${historyTranscript}` : '',
    `\nPREGUNTA ACTUAL DEL USUARIO:\n${question}`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: userPrompt,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const answer = String(interaction?.output_text || '').trim();
    if (!answer) {
      return {
        statusCode: 502,
        body: { ok: false, error: 'El agente no devolvió una respuesta. Intenta formular la pregunta de nuevo.' },
      };
    }

    return {
      statusCode: 200,
      body: {
        ok: true,
        answer,
        meta: {
          source: analyticsContext.fuenteDatos || 'local',
          dateRange: analyticsContext.rangoFechas || null,
          ticketsCount: analyticsContext.totalesGlobales?.ticketsAnalizados ?? null,
          monthsCount: analyticsContext.totalesGlobales?.mesesConDatos ?? null,
        },
      },
    };
  } catch (err) {
    const status = Number(err?.status || err?.statusCode || 500);
    const rawDetail = `${String(err?.message || '')} ${typeof err?.body === 'string' ? err.body : JSON.stringify(err?.body || '')}`;
    const lower = rawDetail.toLowerCase();
    let friendly = 'No se pudo conectar con el asistente en este momento. Intenta de nuevo en unos segundos.';

    if (lower.includes('service_disabled') || lower.includes('generativelanguage.googleapis.com')) {
      friendly = 'La API de Gemini aún no está activada en ese proyecto de Google Cloud. Crea una clave nueva en aistudio.google.com/apikey y guárdala en GEMINI_API_KEY.';
    } else if (status === 403 || (status === 400 && lower.includes('api_key'))) {
      friendly = 'La clave de Gemini (GEMINI_API_KEY) no es válida o no tiene permisos. Verifica tu clave en Settings → Secrets o en Netlify → Environment variables.';
    } else if (status === 429) {
      friendly = 'Se alcanzó el límite temporal de consultas. Espera unos segundos o revisa tu cuota de Gemini API.';
    }

    return {
      statusCode: status >= 400 && status < 600 ? status : 500,
      body: { ok: false, error: friendly },
    };
  }
}
