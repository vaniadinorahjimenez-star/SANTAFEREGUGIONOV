/**
 * Server-Side Repartos AI Assistant for DailyDeliverySheet (Módulo de Repartos).
 *
 * Uses @google/genai Interactions API (ai.interactions.create) with model 'gemini-helium'
 * strictly on the server (process.env.GEMINI_API_KEY is never exposed to the browser).
 *
 * Aggregates exact delivery analytics across Osvaldo & Simón, all 3 shifts
 * (madrugada, mañana, tarde), all clients, all breads/products, settlement status
 * (liquidado vs pendiente), and red mismatches ("No coincide") + comments.
 */

import { GoogleGenAI } from '@google/genai';
import { fetchCollectionFromSupabase } from './supabaseStore.js';

const MODEL_NAME = 'gemini-helium';
const DATASET_CACHE_TTL_MS = 45 * 1000;

const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const SHIFT_LABELS = {
  madrugada: 'Madrugada',
  manana: 'Mañana (7 a 1 PM)',
  tarde: 'Tarde (1 a 10 PM)',
};

const SPANISH_STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en',
  'por', 'para', 'con', 'sin', 'sobre', 'entre', 'y', 'o', 'u', 'que', 'cual', 'cuales',
  'cuanto', 'cuanta', 'cuantos', 'cuantas', 'como', 'donde', 'cuando', 'quien', 'quienes',
  'se', 'ha', 'han', 'he', 'hemos', 'fue', 'fueron', 'es', 'son', 'era', 'hay', 'hubo',
  'vendio', 'vendieron', 'vendido', 'vendidos', 'vendidas', 'venta', 'ventas', 'vender',
  'entrego', 'entregaron', 'entregado', 'entregas', 'reparto', 'repartos', 'repartidor',
  'total', 'totales', 'mes', 'meses', 'dia', 'dias', 'semana', 'semanas', 'ano', 'anos',
  'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'pasado', 'pasada', 'ultimo', 'ultima',
  'mas', 'menos', 'mejor', 'peor', 'dime', 'dame', 'quiero', 'saber', 'mostrar', 'muestrame',
  'ver', 'todo', 'todos', 'todas', 'me', 'te', 'le', 'nos', 'mi', 'mis', 'su', 'sus',
  'solo', 'solamente', 'dinero', 'pesos', 'piezas', 'pieza', 'pan', 'panes', 'producto',
  'cliente', 'clientes', 'turno', 'turnos', 'enero', 'febrero', 'marzo', 'abril', 'mayo',
  'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre', 'hoy', 'ayer',
]);

let cachedRepartosCloud = null;
let cachedRepartosAt = 0;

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

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatMonthLabel(monthKey) {
  const [y, m] = String(monthKey || '').split('-');
  const idx = Number(m) - 1;
  if (!y || !Number.isFinite(idx) || idx < 0 || idx > 11) return monthKey;
  return `${MONTH_NAMES_ES[idx]} ${y}`;
}

function resolveBreadPrice(client, breadName, ticketItemsRef) {
  const normTarget = normalizeText(breadName);
  if (client) {
    if (client.customPriceOverrides && typeof client.customPriceOverrides === 'object') {
      if (Number(client.customPriceOverrides[breadName]) > 0) {
        return Number(client.customPriceOverrides[breadName]);
      }
      for (const [k, v] of Object.entries(client.customPriceOverrides)) {
        if (normalizeText(k) === normTarget && Number(v) > 0) return Number(v);
      }
    }
    if (Array.isArray(client.items)) {
      for (const it of client.items) {
        if (normalizeText(it?.breadName) === normTarget && Number(it?.unitPrice) > 0) {
          return Number(it.unitPrice);
        }
      }
    }
  }
  if (Array.isArray(ticketItemsRef)) {
    for (const ti of ticketItemsRef) {
      const tName = ti?.productName || ti?.name || '';
      const p = Number(ti?.unitPrice ?? ti?.price) || 0;
      if (normalizeText(tName) === normTarget && p > 0) return p;
    }
  }
  // Standard bakery delivery defaults if unspecified
  if (normTarget.includes('bolillo') || normTarget.includes('telera')) return 4.5;
  if (normTarget.includes('baguette')) return 20;
  return 10;
}

async function loadCloudRepartosCollections(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedRepartosCloud && now - cachedRepartosAt < DATASET_CACHE_TTL_MS) {
    return cachedRepartosCloud;
  }

  const [dailyDeliveries, driverCustomers, driverSettlements, tickets, orders] = await Promise.all([
    fetchCollectionFromSupabase('dailyDeliveries', 5000).catch(() => null),
    fetchCollectionFromSupabase('driverCustomers', 2000).catch(() => null),
    fetchCollectionFromSupabase('driverSettlements', 5000).catch(() => null),
    fetchCollectionFromSupabase('tickets', 20000).catch(() => null),
    fetchCollectionFromSupabase('orders', 5000).catch(() => null),
  ]);

  const hasCloud =
    Array.isArray(dailyDeliveries) ||
    Array.isArray(driverCustomers) ||
    Array.isArray(driverSettlements) ||
    Array.isArray(tickets);

  if (!hasCloud) return null;

  cachedRepartosCloud = {
    dailyDeliveries: Array.isArray(dailyDeliveries) ? dailyDeliveries : [],
    driverCustomers: Array.isArray(driverCustomers) ? driverCustomers : [],
    driverSettlements: Array.isArray(driverSettlements) ? driverSettlements : [],
    tickets: Array.isArray(tickets) ? tickets : [],
    orders: Array.isArray(orders) ? orders : [],
  };
  cachedRepartosAt = now;
  return cachedRepartosCloud;
}

function buildRepartosAnalytics(collections, searchTerms) {
  const dailyDeliveries = Array.isArray(collections.dailyDeliveries) ? collections.dailyDeliveries : [];
  const driverCustomers = Array.isArray(collections.driverCustomers) ? collections.driverCustomers : [];
  const driverSettlements = Array.isArray(collections.driverSettlements) ? collections.driverSettlements : [];
  const allTickets = Array.isArray(collections.tickets) ? collections.tickets : [];
  const allOrders = Array.isArray(collections.orders) ? collections.orders : [];

  const clientById = new Map();
  for (const c of driverCustomers) {
    if (c && c.id) clientById.set(String(c.id), c);
  }

  const settlementByKey = new Map();
  for (const s of driverSettlements) {
    if (!s) continue;
    const key = s.id || (s.date && s.driverId && s.shift ? `${s.date}_${s.driverId}_${s.shift}` : '');
    if (key) settlementByKey.set(key, s);
  }

  // Index delivery tickets by id prefix for accurate price fallback & ticket-only days
  const deliveryTickets = allTickets.filter(
    (t) =>
      t &&
      !t.deleted &&
      !t.cancelled &&
      (t.deliveryType === 'reparto' ||
        t.driverId === 'osvaldo' ||
        t.driverId === 'simon' ||
        String(t.id || '').startsWith('rep_') ||
        String(t.folio || '').toUpperCase().startsWith('REP-'))
  );
  const ticketById = new Map();
  for (const t of deliveryTickets) {
    if (t.id) ticketById.set(String(t.id), t);
  }

  // Monthly, daily, driver-shift, client, and product accumulators
  const monthlyMap = new Map();
  const dailyMap = new Map();
  const shiftTotalsMap = new Map(); // `${date}_${driverId}_${shift}` -> { date, driverId, shift, amount, pieces }
  const clientStatsMap = new Map(); // clientId -> stats
  const productStatsMap = new Map(); // normName -> stats

  const ensureMonth = (mk) => {
    if (!monthlyMap.has(mk)) {
      monthlyMap.set(mk, {
        monthKey: mk,
        label: formatMonthLabel(mk),
        totalAmount: 0,
        totalPieces: 0,
        osvaldoAmount: 0,
        osvaldoPieces: 0,
        simonAmount: 0,
        simonPieces: 0,
        madrugadaAmount: 0,
        mananaAmount: 0,
        tardeAmount: 0,
        settledAmount: 0,
        pendingAmount: 0,
        mismatchShiftsCount: 0,
      });
    }
    return monthlyMap.get(mk);
  };

  const ensureDay = (dateStr) => {
    if (!dailyMap.has(dateStr)) {
      dailyMap.set(dateStr, {
        date: dateStr,
        osvaldoAmount: 0,
        osvaldoPieces: 0,
        simonAmount: 0,
        simonPieces: 0,
        totalAmount: 0,
        totalPieces: 0,
        pendingAmount: 0,
        hasMismatch: false,
      });
    }
    return dailyMap.get(dateStr);
  };

  const ensureShiftSlot = (dateStr, driverId, shift) => {
    const key = `${dateStr}_${driverId}_${shift}`;
    if (!shiftTotalsMap.has(key)) {
      shiftTotalsMap.set(key, {
        key,
        date: dateStr,
        driverId,
        shift,
        amount: 0,
        pieces: 0,
      });
    }
    return shiftTotalsMap.get(key);
  };

  const recordClientAndBread = (clientId, clientName, driverId, dateStr, shift, breadName, qty, amount) => {
    if (qty <= 0 && amount <= 0) return;
    const mk = dateStr.slice(0, 7);

    // Client stats
    const cKey = clientId || normalizeText(clientName) || 'desconocido';
    if (!clientStatsMap.has(cKey)) {
      clientStatsMap.set(cKey, {
        clientId: cKey,
        name: clientName || 'Cliente Reparto',
        norm: normalizeText(clientName || ''),
        driverId,
        totalAmount: 0,
        totalPieces: 0,
        deliveryDays: new Set(),
        byMonth: {},
        breads: {},
      });
    }
    const cs = clientStatsMap.get(cKey);
    cs.totalAmount += amount;
    cs.totalPieces += qty;
    cs.deliveryDays.add(dateStr);
    if (!cs.byMonth[mk]) cs.byMonth[mk] = { amount: 0, pieces: 0 };
    cs.byMonth[mk].amount += amount;
    cs.byMonth[mk].pieces += qty;
    if (breadName) {
      if (!cs.breads[breadName]) cs.breads[breadName] = { qty: 0, amount: 0 };
      cs.breads[breadName].qty += qty;
      cs.breads[breadName].amount += amount;
    }

    // Product/bread stats
    const normB = normalizeText(breadName);
    if (normB) {
      if (!productStatsMap.has(normB)) {
        productStatsMap.set(normB, {
          name: breadName,
          norm: normB,
          totalQty: 0,
          totalAmount: 0,
          osvaldoQty: 0,
          simonQty: 0,
          byMonth: {},
        });
      }
      const ps = productStatsMap.get(normB);
      ps.totalQty += qty;
      ps.totalAmount += amount;
      if (driverId === 'simon') ps.simonQty += qty;
      else ps.osvaldoQty += qty;
      if (!ps.byMonth[mk]) ps.byMonth[mk] = { qty: 0, amount: 0 };
      ps.byMonth[mk].qty += qty;
      ps.byMonth[mk].amount += amount;
    }

    // Shift, Day, Month totals
    const slot = ensureShiftSlot(dateStr, driverId, shift);
    slot.amount += amount;
    slot.pieces += qty;

    const d = ensureDay(dateStr);
    const m = ensureMonth(mk);
    if (driverId === 'simon') {
      d.simonAmount += amount;
      d.simonPieces += qty;
      m.simonAmount += amount;
      m.simonPieces += qty;
    } else {
      d.osvaldoAmount += amount;
      d.osvaldoPieces += qty;
      m.osvaldoAmount += amount;
      m.osvaldoPieces += qty;
    }
    d.totalAmount += amount;
    d.totalPieces += qty;
    m.totalAmount += amount;
    m.totalPieces += qty;
    if (shift === 'madrugada') m.madrugadaAmount += amount;
    else if (shift === 'tarde') m.tardeAmount += amount;
    else m.mananaAmount += amount;
  };

  let minDate = '';
  let maxDate = '';
  const trackDate = (d) => {
    if (!d) return;
    if (!minDate || d < minDate) minDate = d;
    if (!maxDate || d > maxDate) maxDate = d;
  };

  const processedDateShifts = new Set();

  // 1. Daily Delivery Sheets (primary source of Repartos)
  for (const row of dailyDeliveries) {
    if (!row || typeof row !== 'object') continue;
    const dateStr = String(row.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    const shift = row.shift === 'madrugada' || row.shift === 'tarde' ? row.shift : 'manana';
    const sheetData = row.data && typeof row.data === 'object' ? row.data : row.sheet && typeof row.sheet === 'object' ? row.sheet : null;
    if (!sheetData) continue;

    trackDate(dateStr);
    processedDateShifts.add(`${dateStr}_${shift}`);

    for (const [runKey, qtyMap] of Object.entries(sheetData)) {
      if (!qtyMap || typeof qtyMap !== 'object') continue;
      const baseClientId = runKey.includes('__run_') ? runKey.split('__run_')[0] : runKey;
      const client = clientById.get(baseClientId);
      const driverId = client?.driverId === 'simon' ? 'simon' : client?.driverId === 'osvaldo' ? 'osvaldo' : null;
      if (!driverId) continue;

      const matchingTicket =
        ticketById.get(`rep_${dateStr}_${shift}_${runKey}`) ||
        ticketById.get(`rep_${dateStr}_${shift}_${baseClientId}`);
      const ticketItemsRef = Array.isArray(matchingTicket?.items) ? matchingTicket.items : undefined;

      for (const [breadName, rawQty] of Object.entries(qtyMap)) {
        const qty = Number(rawQty) || 0;
        if (qty <= 0) continue;
        const unitPrice = resolveBreadPrice(client, breadName, ticketItemsRef);
        recordClientAndBread(
          baseClientId,
          client.name,
          driverId,
          dateStr,
          shift,
          breadName,
          qty,
          qty * unitPrice
        );
      }
    }
  }

  // 2. Fallback: Delivery tickets on dates/shifts without a daily sheet record
  for (const t of deliveryTickets) {
    const dateStr = String(t.date || t.timestamp || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    const idParts = String(t.id || '').split('_');
    const shift =
      idParts[2] === 'madrugada' || idParts[2] === 'manana' || idParts[2] === 'tarde'
        ? idParts[2]
        : 'manana';
    if (processedDateShifts.has(`${dateStr}_${shift}`)) continue;

    trackDate(dateStr);
    const driverId = t.driverId === 'simon' ? 'simon' : 'osvaldo';
    const clientName = t.customerName || 'Cliente Reparto';
    const items = Array.isArray(t.items) ? t.items : [];
    if (items.length > 0) {
      for (const it of items) {
        const q = Number(it?.quantity) || 0;
        const rev = Number(it?.subtotal ?? it?.total) || q * (Number(it?.unitPrice ?? it?.price) || 0);
        recordClientAndBread(
          normalizeText(clientName),
          clientName,
          driverId,
          dateStr,
          shift,
          it?.productName || it?.name || 'Pan de reparto',
          q,
          rev
        );
      }
    } else if (Number(t.total) > 0) {
      recordClientAndBread(
        normalizeText(clientName),
        clientName,
        driverId,
        dateStr,
        shift,
        'Reparto',
        1,
        Number(t.total)
      );
    }
  }

  // 3. Special delivery orders (pedidos especiales asignados a repartidor)
  const specialDeliveryOrders = allOrders
    .filter((o) => o && o.status !== 'cancelado' && (o.deliveryType === 'reparto' || o.driverId))
    .slice(0, 40)
    .map((o) => ({
      fecha: String(o.deliveryDate || o.createdAt || '').slice(0, 10),
      cliente: o.customerName || 'Pedido',
      repartidor: o.driverId === 'simon' ? 'Simón' : o.driverId === 'osvaldo' ? 'Osvaldo' : 'Reparto',
      total: round2(o.total),
      estadoPago: o.paymentStatus || 'pendiente',
    }));

  // 4. Evaluate settlements (liquidado vs pendiente) & mismatches ("No coincide") + comments
  let osvaldoPending = 0;
  let simonPending = 0;
  let osvaldoSettled = 0;
  let simonSettled = 0;
  const pendingShiftsList = [];
  const mismatchesAndComments = [];
  const visitedSettlementKeys = new Set();

  for (const slot of shiftTotalsMap.values()) {
    const rec = settlementByKey.get(slot.key);
    visitedSettlementKeys.add(slot.key);
    const isSettled = Boolean(rec?.settled);
    const m = ensureMonth(slot.date.slice(0, 7));
    const d = ensureDay(slot.date);

    if (slot.amount > 0) {
      if (isSettled) {
        m.settledAmount += slot.amount;
        if (slot.driverId === 'simon') simonSettled += slot.amount;
        else osvaldoSettled += slot.amount;
      } else {
        m.pendingAmount += slot.amount;
        d.pendingAmount += slot.amount;
        if (slot.driverId === 'simon') simonPending += slot.amount;
        else osvaldoPending += slot.amount;
        pendingShiftsList.push({
          fecha: slot.date,
          repartidor: slot.driverId === 'simon' ? 'Simón' : 'Osvaldo',
          turno: SHIFT_LABELS[slot.shift] || slot.shift,
          monto: round2(slot.amount),
          piezas: slot.pieces,
        });
      }
    }

    const hasDelivered = rec?.deliveredAmount !== undefined && rec?.deliveredAmount !== null;
    const diff = hasDelivered ? round2(Number(rec.deliveredAmount) - slot.amount) : null;
    const clientIssues = rec?.clientIssues && typeof rec.clientIssues === 'object' ? Object.values(rec.clientIssues) : [];
    const hasClientMismatch = clientIssues.some((ci) => Boolean(ci?.mismatch));
    const hasMismatch = Boolean(rec?.hasMismatch) || (diff !== null && Math.abs(diff) >= 0.01) || hasClientMismatch;
    const comment = String(rec?.comment || '').trim();

    if (hasMismatch) {
      m.mismatchShiftsCount += 1;
      d.hasMismatch = true;
    }

    if (hasMismatch || comment || clientIssues.length > 0) {
      mismatchesAndComments.push({
        fecha: slot.date,
        repartidor: slot.driverId === 'simon' ? 'Simón' : 'Osvaldo',
        turno: SHIFT_LABELS[slot.shift] || slot.shift,
        noCoincide: hasMismatch,
        montoSistema: round2(slot.amount),
        montoRealRecibido: hasDelivered ? round2(rec.deliveredAmount) : null,
        diferencia: diff,
        liquidado: isSettled,
        comentarioTurno: comment || null,
        comentariosClientes: clientIssues.map((ci) => ({
          cliente: ci.clientName || 'Cliente',
          noCoincide: Boolean(ci.mismatch),
          comentario: ci.comment || '',
          esperado: ci.expectedAmount !== undefined ? round2(ci.expectedAmount) : null,
          real: ci.actualAmount !== undefined && ci.actualAmount !== null ? round2(ci.actualAmount) : null,
        })),
      });
    }
  }

  // Also capture settlements that have comments/mismatches even if sheet amount was 0
  for (const [key, rec] of settlementByKey.entries()) {
    if (visitedSettlementKeys.has(key) || !rec) continue;
    const clientIssues = rec.clientIssues && typeof rec.clientIssues === 'object' ? Object.values(rec.clientIssues) : [];
    const comment = String(rec.comment || '').trim();
    const hasMismatch = Boolean(rec.hasMismatch) || clientIssues.some((ci) => Boolean(ci?.mismatch));
    if (hasMismatch || comment || clientIssues.length > 0) {
      mismatchesAndComments.push({
        fecha: rec.date || '',
        repartidor: rec.driverId === 'simon' ? 'Simón' : 'Osvaldo',
        turno: SHIFT_LABELS[rec.shift] || rec.shift || 'Turno',
        noCoincide: hasMismatch,
        montoSistema: 0,
        montoRealRecibido: rec.deliveredAmount ?? null,
        diferencia: null,
        liquidado: Boolean(rec.settled),
        comentarioTurno: comment || null,
        comentariosClientes: clientIssues.map((ci) => ({
          cliente: ci.clientName || 'Cliente',
          noCoincide: Boolean(ci.mismatch),
          comentario: ci.comment || '',
        })),
      });
    }
  }

  mismatchesAndComments.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  pendingShiftsList.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));

  const monthly = Array.from(monthlyMap.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((m) => ({
      mes: m.monthKey,
      nombreMes: m.label,
      totalRepartos: round2(m.totalAmount),
      piezasTotales: m.totalPieces,
      osvaldo: { monto: round2(m.osvaldoAmount), piezas: m.osvaldoPieces },
      simon: { monto: round2(m.simonAmount), piezas: m.simonPieces },
      turnos: {
        madrugada: round2(m.madrugadaAmount),
        manana: round2(m.mananaAmount),
        tarde: round2(m.tardeAmount),
      },
      liquidado: round2(m.settledAmount),
      pendienteLiquidar: round2(m.pendingAmount),
      turnosConDiferenciaRoja: m.mismatchShiftsCount,
    }));

  const recentDays = Array.from(dailyMap.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 31)
    .reverse()
    .map((d) => ({
      fecha: d.date,
      total: round2(d.totalAmount),
      piezas: d.totalPieces,
      osvaldo: round2(d.osvaldoAmount),
      simon: round2(d.simonAmount),
      pendiente: round2(d.pendingAmount),
      tieneDiferencia: d.hasMismatch,
    }));

  const formatClient = (c) => ({
    cliente: c.name,
    repartidor: c.driverId === 'simon' ? 'Simón' : 'Osvaldo',
    montoTotal: round2(c.totalAmount),
    piezasTotales: c.totalPieces,
    diasEntregados: c.deliveryDays.size,
    porMes: Object.fromEntries(
      Object.entries(c.byMonth)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([mk, v]) => [mk, { monto: round2(v.amount), piezas: v.pieces }])
    ),
    panesPrincipales: Object.entries(c.breads)
      .sort(([, a], [, b]) => b.qty - a.qty)
      .slice(0, 8)
      .map(([bName, v]) => ({ pan: bName, piezas: v.qty, monto: round2(v.amount) })),
  });

  const formatProduct = (p) => ({
    producto: p.name,
    piezasTotales: p.totalQty,
    montoTotal: round2(p.totalAmount),
    osvaldoPiezas: p.osvaldoQty,
    simonPiezas: p.simonQty,
    porMes: Object.fromEntries(
      Object.entries(p.byMonth)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([mk, v]) => [mk, { piezas: v.qty, monto: round2(v.amount) }])
    ),
  });

  const allClients = Array.from(clientStatsMap.values());
  const allProducts = Array.from(productStatsMap.values());

  const matchedClients =
    searchTerms.length > 0
      ? allClients
          .filter((c) => searchTerms.some((t) => c.norm.includes(t) || t.includes(c.norm)))
          .sort((a, b) => b.totalAmount - a.totalAmount)
          .slice(0, 25)
          .map(formatClient)
      : [];

  const matchedProducts =
    searchTerms.length > 0
      ? allProducts
          .filter((p) => searchTerms.some((t) => p.norm.includes(t) || t.includes(p.norm)))
          .sort((a, b) => b.totalQty - a.totalQty)
          .slice(0, 25)
          .map(formatProduct)
      : [];

  return {
    fuenteDatos: 'supabase_repartos',
    rangoFechas: { desde: minDate || 'sin datos', hasta: maxDate || 'sin datos' },
    totalesGlobales: {
      hojasAnalizadas: dailyDeliveries.length,
      mesesConDatos: monthly.length,
      clientesActivos: allClients.length,
      totalRepartosAcumulado: round2(monthly.reduce((a, m) => a + m.totalRepartos, 0)),
      liquidacion: {
        osvaldoLiquidado: round2(osvaldoSettled),
        osvaldoPendiente: round2(osvaldoPending),
        simonLiquidado: round2(simonSettled),
        simonPendiente: round2(simonPending),
        totalPendiente: round2(osvaldoPending + simonPending),
      },
    },
    resumenPorMes: monthly,
    ultimos31Dias: recentDays,
    turnosPendientesDeLiquidarRecientes: pendingShiftsList.slice(0, 40),
    diferenciasYComentariosEnRojo: mismatchesAndComments.slice(0, 50),
    coincidenciasExactasPorPregunta: {
      terminosBuscados: searchTerms,
      clientesCoincidentes: matchedClients,
      productosCoincidentes: matchedProducts,
    },
    top25ClientesReparto: [...allClients]
      .sort((a, b) => b.totalAmount - a.totalAmount)
      .slice(0, 25)
      .map(formatClient),
    top25PanesEnReparto: [...allProducts]
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 25)
      .map(formatProduct),
    pedidosEspecialesReparto: specialDeliveryOrders,
  };
}

export async function handleRepartosAgentRequest(payload = {}) {
  const question = String(payload?.question || '').trim().slice(0, 800);
  if (!question) {
    return {
      statusCode: 400,
      body: { ok: false, error: 'Escribe una pregunta para consultar el módulo de Repartos.' },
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
  const selectedDate = String(payload?.selectedDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const activeShift = String(payload?.activeShift || 'manana');
  const forceRefresh = payload?.forceRefresh === true;

  const searchTerms = extractSearchTerms(question, history);

  const cloudData = await loadCloudRepartosCollections(forceRefresh);
  let analyticsContext;
  if (
    cloudData &&
    (cloudData.dailyDeliveries.length > 0 ||
      cloudData.driverSettlements.length > 0 ||
      cloudData.tickets.length > 0)
  ) {
    analyticsContext = buildRepartosAnalytics(cloudData, searchTerms);
  } else if (payload?.clientAnalytics && typeof payload.clientAnalytics === 'object') {
    analyticsContext = {
      fuenteDatos: 'navegador_local_repartos',
      ...payload.clientAnalytics,
    };
  } else {
    analyticsContext = {
      fuenteDatos: 'sin_datos',
      mensaje: 'No se encontraron hojas ni registros de reparto cargados todavía.',
    };
  }

  const systemInstruction = [
    'Eres el Asistente Especialista de Repartos de Panadería Santa Fé (repartidores Osvaldo y Simón, turnos Madrugada, Mañana 7 a 1 PM y Tarde 1 a 10 PM).',
    'Respondes exclusivamente en español de México, de forma clara, directa, amigable y fácil de leer.',
    'REGLAS ESTRICTAS DE PRECISIÓN:',
    '1. Usa ÚNICAMENTE los números exactos del JSON de datos verificados. NUNCA inventes ni estimes cifras.',
    '2. Formatea dinero en pesos mexicanos (ejemplo: $4,250.00) y cantidades en piezas (pzs).',
    '3. Si preguntan por ventas de repartos por mes o por repartidor (Osvaldo vs Simón), muestra cada mes ordenado con monto, piezas, liquidado y pendiente.',
    '4. Si preguntan por diferencias, faltantes, "lo que no coincide" o comentarios, consulta `diferenciasYComentariosEnRojo` y detalla fecha, repartidor, turno, monto sistema vs real recibido, diferencia y el comentario exacto.',
    '5. Si preguntan por un cliente específico o un pan específico (ej. bolillos, telera, conchas), revisa `coincidenciasExactasPorPregunta` y da el desglose exacto total y por mes.',
    '6. Si preguntan cuánto falta por liquidar, usa `totalesGlobales.liquidacion` y lista los turnos pendientes más recientes.',
    '7. Usa viñetas limpias y negritas solo donde ayuden a leer rápido. No uses tablas anchas ni bloques de código.',
    `Fecha seleccionada en pantalla: ${selectedDate}. Turno visible: ${SHIFT_LABELS[activeShift] || activeShift}.`,
  ].join('\n');

  const historyTranscript =
    history.length > 0
      ? history
          .map((m) => `${m.role === 'user' ? 'Usuario' : 'Asistente'}: ${String(m.text || '').slice(0, 400)}`)
          .join('\n')
      : '';

  const userPrompt = [
    'DATOS VERIFICADOS DE REPARTOS (JSON):',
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
        body: { ok: false, error: 'El asistente no devolvió una respuesta. Intenta reformular la pregunta.' },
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
          monthsCount: analyticsContext.totalesGlobales?.mesesConDatos ?? null,
          clientsCount: analyticsContext.totalesGlobales?.clientesActivos ?? null,
        },
      },
    };
  } catch (err) {
    const status = Number(err?.status || err?.statusCode || 500);
    const rawDetail = `${String(err?.message || '')} ${typeof err?.body === 'string' ? err.body : JSON.stringify(err?.body || '')}`;
    const lower = rawDetail.toLowerCase();
    let friendly = 'No se pudo conectar con el asistente en este momento. Intenta de nuevo en unos segundos.';

    if (lower.includes('service_disabled') || lower.includes('generativelanguage.googleapis.com')) {
      friendly = 'La API de Gemini aún no está activada en ese proyecto de Google Cloud. Crea una clave en aistudio.google.com/apikey y guárdala en GEMINI_API_KEY.';
    } else if (status === 403 || (status === 400 && lower.includes('api_key'))) {
      friendly = 'La clave de Gemini (GEMINI_API_KEY) no es válida o no tiene permisos. Verifica tu clave en Netlify → Environment variables o Settings → Secrets.';
    } else if (status === 429) {
      friendly = 'Se alcanzó el límite temporal de consultas. Espera unos segundos o revisa tu cuota de Gemini API.';
    }

    return {
      statusCode: status >= 400 && status < 600 ? status : 500,
      body: { ok: false, error: friendly },
    };
  }
}
