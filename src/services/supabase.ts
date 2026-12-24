import { createClient, type SupabaseClient, type RealtimeChannel } from '@supabase/supabase-js';
import { safeGetItem, safeSetJson } from '../utils/safeStorage';
import { formatLocalDate } from '../utils/storage';
import type {
  SaleTicket,
  BakeryOrder,
  ShiftCutRecord,
  CashOutflowItem,
  Customer,
  DriverCustomer,
  OperationalExpense,
  SupplierBill,
  SupplierBankInfo,
  VipCustomer,
  VipOrder,
  BranchId,
  DriverDaySettlement,
} from '../types';

export const SUPABASE_PROJECT_ID = 'icroicyyekqxmufyxeqc';
export const SUPABASE_URL = (
  ((import.meta as any).env?.VITE_SUPABASE_URL as string | undefined) ||
  `https://${SUPABASE_PROJECT_ID}.supabase.co`
).trim();
const SUPABASE_ANON_KEY = (
  ((import.meta as any).env?.VITE_SUPABASE_ANON_KEY as string | undefined) || ''
).trim();

const SUPABASE_REQUEST_TIMEOUT_MS = 8000;
const SUPABASE_OUTBOX_KEY = 'santafe_supabase_outbox_v1';

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = SUPABASE_REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    // Llamar abort() sin argumento para conservar name === 'AbortError' y detener reintentos de postgrest-js
    controller.abort();
  }, timeoutMs);

  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

// Limpiar bloqueo previo de cuota de Firebase para reactivar guardados en la nube al instante
try {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('santafe_firestore_quota_exceeded');
  }
} catch {}

let browserSupabaseClient: SupabaseClient | null = null;
let runtimeBootstrapPromise: Promise<SupabaseClient | null> | null = null;

function createDirectSupabaseClient(url: string, anonKey: string): SupabaseClient | null {
  if (!url || !anonKey) return null;
  try {
    return createClient(url, anonKey, {
      realtime: { params: { eventsPerSecond: 15 } },
      global: {
        fetch: (input, init) => fetchWithTimeout(input, init, SUPABASE_REQUEST_TIMEOUT_MS),
      },
    });
  } catch (e) {
    console.warn('[Supabase] No se pudo inicializar cliente directo:', e);
    return null;
  }
}

if (SUPABASE_URL && SUPABASE_ANON_KEY) {
  browserSupabaseClient = createDirectSupabaseClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

export function getSupabaseClient(): SupabaseClient | null {
  return browserSupabaseClient;
}

export async function ensureBrowserSupabaseClient(): Promise<SupabaseClient | null> {
  if (browserSupabaseClient) return browserSupabaseClient;
  if (runtimeBootstrapPromise) return runtimeBootstrapPromise;
  runtimeBootstrapPromise = (async () => {
    try {
      const res = await fetchWithTimeout('/api/supabase/config', { method: 'GET' }, 4000);
      if (res.ok) {
        const cfg = await res.json();
        if (cfg?.url && cfg?.anonKey) {
          browserSupabaseClient = createDirectSupabaseClient(String(cfg.url), String(cfg.anonKey));
          if (browserSupabaseClient) {
            ensureGlobalRealtimeChannel();
          }
        }
      }
    } catch {}
    return browserSupabaseClient;
  })();
  try {
    return await runtimeBootstrapPromise;
  } finally {
    runtimeBootstrapPromise = null;
  }
}

export interface SupabaseStatusInfo {
  configured: boolean;
  projectId: string;
  url: string;
  mode: 'client_anon' | 'server_proxy' | 'unconfigured';
  tablesReady: boolean;
  pendingCount?: number;
  error?: string;
}

let cachedStatus: SupabaseStatusInfo = {
  configured: Boolean(SUPABASE_ANON_KEY),
  projectId: SUPABASE_PROJECT_ID,
  url: SUPABASE_URL,
  mode: SUPABASE_ANON_KEY ? 'client_anon' : 'unconfigured',
  tablesReady: false,
  pendingCount: 0,
};

const statusSubscribers = new Set<(status: SupabaseStatusInfo) => void>();

export function getCachedSupabaseStatus(): SupabaseStatusInfo {
  return cachedStatus;
}

export function onSupabaseStatusChange(cb: (status: SupabaseStatusInfo) => void): () => void {
  statusSubscribers.add(cb);
  cb(cachedStatus);
  return () => {
    statusSubscribers.delete(cb);
  };
}

function updateSupabaseStatus(next: SupabaseStatusInfo) {
  cachedStatus = next;
  statusSubscribers.forEach((cb) => {
    try {
      cb(next);
    } catch {}
  });
}

let inFlightStatusCheck: Promise<SupabaseStatusInfo> | null = null;

export async function checkSupabaseConnection(): Promise<SupabaseStatusInfo> {
  if (inFlightStatusCheck) return inFlightStatusCheck;

  inFlightStatusCheck = (async () => {
    let serverOutboxPending = 0;

    // 1. Verificar vía servidor (/api/supabase/status) con timeout estricto
    try {
      const res = await fetchWithTimeout('/api/supabase/status', { method: 'GET' }, 9000);
      if (res.ok) {
        const json = await res.json();
        serverOutboxPending = Number(json.pendingOutboxCount || 0) || 0;
        const info: SupabaseStatusInfo = {
          configured: Boolean(json.configured || SUPABASE_ANON_KEY),
          projectId: json.projectId || SUPABASE_PROJECT_ID,
          url: json.url || SUPABASE_URL,
          mode: json.configured ? 'server_proxy' : SUPABASE_ANON_KEY ? 'client_anon' : 'unconfigured',
          tablesReady: Boolean(json.tablesReady),
          pendingCount: getSupabasePendingCount() + serverOutboxPending,
          error: json.error,
        };
        const errLower = typeof json.error === 'string' ? json.error.toLowerCase() : '';
        const isTimeoutErr =
          errLower.includes('timeout') ||
          errLower.includes('abort') ||
          errLower.includes('no respondió a tiempo');
        if (info.configured && !info.tablesReady && !isTimeoutErr && browserSupabaseClient) {
          try {
            const { error } = await browserSupabaseClient.from('bakery_tickets').select('id').limit(1);
            info.tablesReady = !error;
            if (!error) info.error = undefined;
            else info.error = error.message;
          } catch {}
        }
        updateSupabaseStatus(info);
        if (info.tablesReady) {
          ensureBrowserSupabaseClient().then((c) => {
            if (c) ensureGlobalRealtimeChannel();
          }).catch(() => {});
          if ((info.pendingCount || 0) > 0) {
            flushSupabaseOutbox().catch(() => {});
          }
        }
        return info;
      }
    } catch {}

    // 2. Fallback directo con cliente anon en navegador
    if (browserSupabaseClient) {
      try {
        const { error } = await browserSupabaseClient.from('bakery_tickets').select('id').limit(1);
        const info: SupabaseStatusInfo = {
          configured: true,
          projectId: SUPABASE_PROJECT_ID,
          url: SUPABASE_URL,
          mode: 'client_anon',
          tablesReady: !error,
          pendingCount: getSupabasePendingCount() + serverOutboxPending,
          error: error?.message,
        };
        updateSupabaseStatus(info);
        if (info.tablesReady && (info.pendingCount || 0) > 0) {
          flushSupabaseOutbox().catch(() => {});
        }
        return info;
      } catch (err: any) {
        const info: SupabaseStatusInfo = {
          configured: true,
          projectId: SUPABASE_PROJECT_ID,
          url: SUPABASE_URL,
          mode: 'client_anon',
          tablesReady: false,
          pendingCount: getSupabasePendingCount() + serverOutboxPending,
          error: err?.message || 'Error conectando a Supabase',
        };
        updateSupabaseStatus(info);
        return info;
      }
    }

    const unconfigured: SupabaseStatusInfo = {
      configured: false,
      projectId: SUPABASE_PROJECT_ID,
      url: SUPABASE_URL,
      mode: 'unconfigured',
      tablesReady: false,
      pendingCount: getSupabasePendingCount(),
      error: 'Falta configurar SUPABASE_ANON_KEY o SUPABASE_SERVICE_ROLE_KEY',
    };
    updateSupabaseStatus(unconfigured);
    return unconfigured;
  })();

  try {
    return await inFlightStatusCheck;
  } finally {
    inFlightStatusCheck = null;
  }
}

export function resolveBranchId(itemBranch?: string | null): BranchId {
  if (itemBranch === 'zakia') return 'zakia';
  if (itemBranch === 'refugio') return 'refugio';
  try {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('santafe_active_branch') : null;
    if (saved === 'zakia') return 'zakia';
  } catch {}
  return 'refugio';
}

function sanitizePayload<T extends Record<string, any>>(obj: T): T {
  return JSON.parse(JSON.stringify(obj, (_, val) => (val === undefined ? null : val)));
}

type CollectionKey =
  | 'tickets'
  | 'orders'
  | 'shiftCuts'
  | 'outflows'
  | 'customers'
  | 'dailyDeliveries'
  | 'driverCustomers'
  | 'driverSettlements'
  | 'operationalExpenses'
  | 'supplierBills'
  | 'supplierBankProfiles'
  | 'vipCustomers'
  | 'vipOrders';

const COLLECTION_TABLE_MAP: Record<CollectionKey, string> = {
  tickets: 'bakery_tickets',
  orders: 'bakery_orders',
  shiftCuts: 'bakery_shift_cuts',
  outflows: 'bakery_outflows',
  customers: 'bakery_customers',
  dailyDeliveries: 'bakery_daily_deliveries',
  driverCustomers: 'bakery_driver_customers',
  driverSettlements: 'bakery_driver_settlements',
  operationalExpenses: 'bakery_operational_expenses',
  supplierBills: 'bakery_supplier_bills',
  supplierBankProfiles: 'bakery_supplier_bank_profiles',
  vipCustomers: 'bakery_vip_customers',
  vipOrders: 'bakery_vip_orders',
};

const TABLE_TO_COLLECTION_MAP: Record<string, CollectionKey> = Object.fromEntries(
  Object.entries(COLLECTION_TABLE_MAP).map(([k, v]) => [v, k as CollectionKey])
) as Record<string, CollectionKey>;

function buildTableRow(collection: CollectionKey, record: Record<string, any>): Record<string, any> {
  const nowIso = new Date().toISOString();
  const localToday = formatLocalDate(new Date());
  const branch = resolveBranchId(record.branch || record.branchId);
  const id = String(record.id || record.folio || record.phone || `${collection}_${Date.now()}`);

  switch (collection) {
    case 'tickets':
      return {
        id,
        folio: String(record.folio || id),
        date: String(record.date || localToday),
        branch,
        updated_at: nowIso,
        payload: { ...record, id },
      };
    case 'orders':
      return {
        id,
        folio: String(record.folio || id),
        branch,
        delivery_date: record.deliveryDate ? String(record.deliveryDate) : null,
        updated_at: nowIso,
        payload: { ...record, id },
      };
    case 'shiftCuts':
      return {
        id,
        date: String(record.date || localToday),
        branch,
        shift_type: record.shiftType ? String(record.shiftType) : null,
        updated_at: nowIso,
        payload: { ...record, id },
      };
    case 'outflows':
    case 'operationalExpenses':
    case 'supplierBills':
      return {
        id,
        date: String(record.date || localToday),
        branch,
        updated_at: nowIso,
        payload: { ...record, id },
      };
    case 'customers':
      return {
        id,
        phone: record.phone ? String(record.phone) : null,
        branch,
        updated_at: nowIso,
        payload: { ...record, id },
      };
    case 'dailyDeliveries':
      return {
        id,
        date: String(record.date || ''),
        shift: String(record.shift || 'manana'),
        branch,
        updated_at: nowIso,
        payload: { ...record, id, updatedAt: nowIso },
      };
    case 'driverCustomers':
    case 'supplierBankProfiles':
      return {
        id,
        branch,
        updated_at: nowIso,
        payload: { ...record, id },
      };
    case 'driverSettlements':
      return {
        id,
        date: String(record.date || ''),
        driver_id: String(record.driverId || ''),
        shift: record.shift ? String(record.shift) : null,
        settled: Boolean(record.settled),
        updated_at: nowIso,
        payload: { ...record, id, updatedAt: nowIso },
      };
    case 'vipCustomers':
      return {
        id,
        updated_at: nowIso,
        payload: { ...record, id },
      };
    case 'vipOrders':
      return {
        id,
        delivery_date: record.date ? String(record.date) : (record.deliveryDate ? String(record.deliveryDate) : null),
        updated_at: nowIso,
        payload: { ...record, id, updatedAt: nowIso },
      };
  }
}

interface SupabaseOutboxItem {
  type: 'upsert' | 'delete';
  collection: CollectionKey;
  id: string;
  record?: Record<string, any>;
  updatedAt: string;
}

let isFlushingBrowserOutbox = false;

function readBrowserOutbox(): SupabaseOutboxItem[] {
  try {
    const raw = safeGetItem(SUPABASE_OUTBOX_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function writeBrowserOutbox(items: SupabaseOutboxItem[]): void {
  const capped = items.length > 600 ? items.slice(items.length - 600) : items;
  safeSetJson(SUPABASE_OUTBOX_KEY, capped);
  const nextPending = capped.length;
  if ((cachedStatus.pendingCount || 0) !== nextPending) {
    updateSupabaseStatus({ ...cachedStatus, pendingCount: nextPending });
  }
}

function enqueueOutbox(item: SupabaseOutboxItem): void {
  const list = readBrowserOutbox();
  const key = `${item.collection}::${item.id}`;
  const filtered = list.filter((it) => `${it.collection}::${it.id}` !== key);
  filtered.push(item);
  writeBrowserOutbox(filtered);
}

function removeOutboxItem(collection: CollectionKey, id: string): void {
  const list = readBrowserOutbox();
  if (list.length === 0) return;
  const filtered = list.filter((it) => !(it.collection === collection && it.id === id));
  if (filtered.length !== list.length) {
    writeBrowserOutbox(filtered);
  }
}

export function getSupabasePendingCount(): number {
  return readBrowserOutbox().length;
}

async function tryUpsertOnce(collection: CollectionKey, cleanRecord: Record<string, any>): Promise<boolean> {
  if (browserSupabaseClient) {
    try {
      const table = COLLECTION_TABLE_MAP[collection];
      const row = buildTableRow(collection, cleanRecord);
      const { error } = await browserSupabaseClient.from(table).upsert(row, { onConflict: 'id' });
      if (!error) return true;
    } catch {}
  }

  try {
    const res = await fetchWithTimeout('/api/supabase/mutate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert',
        collection,
        record: cleanRecord,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      return Boolean(json?.ok);
    }
  } catch {}
  return false;
}

async function tryDeleteOnce(collection: CollectionKey, id: string): Promise<boolean> {
  if (browserSupabaseClient) {
    try {
      const table = COLLECTION_TABLE_MAP[collection];
      await browserSupabaseClient.from('bakery_deleted_records').upsert(
        {
          entity_id: `${collection}::${id}`,
          entity: collection,
          record_id: String(id),
          deleted_at: new Date().toISOString(),
        },
        { onConflict: 'entity_id' }
      );
      const { error } = await browserSupabaseClient.from(table).delete().eq('id', String(id));
      if (!error) return true;
    } catch {}
  }

  try {
    const res = await fetchWithTimeout('/api/supabase/mutate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'delete',
        collection,
        id: String(id),
      }),
    });
    if (res.ok) {
      const json = await res.json();
      return Boolean(json?.ok);
    }
  } catch {}
  return false;
}

export async function flushSupabaseOutbox(): Promise<{ flushed: number; remaining: number }> {
  const current = readBrowserOutbox();
  if (isFlushingBrowserOutbox) {
    return { flushed: 0, remaining: current.length };
  }
  isFlushingBrowserOutbox = true;
  let flushed = 0;

  try {
    // Vaciar cola del servidor en paralelo si no bloquea
    fetchWithTimeout('/api/supabase/mutate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'flush' }),
    }, 5000).catch(() => {});

    if (current.length === 0) {
      return { flushed: 0, remaining: 0 };
    }

    // Agrupar upserts por colección para enviar 1 sola petición batch por tabla en vez de N peticiones secuenciales
    const upsertGroups = new Map<CollectionKey, SupabaseOutboxItem[]>();
    const deleteItems: SupabaseOutboxItem[] = [];
    for (const item of current) {
      if (item.type === 'upsert' && item.record) {
        const arr = upsertGroups.get(item.collection) || [];
        arr.push(item);
        upsertGroups.set(item.collection, arr);
      } else if (item.type === 'delete') {
        deleteItems.push(item);
      }
    }

    const remaining: SupabaseOutboxItem[] = [];

    const groupResults = await Promise.all(
      Array.from(upsertGroups.entries()).map(async ([collection, items]) => {
        const records = items.map((it) => it.record!).filter(Boolean);
        let ok = false;
        if (browserSupabaseClient) {
          try {
            const table = COLLECTION_TABLE_MAP[collection];
            const rows = records.map((r) => buildTableRow(collection, r));
            const { error } = await browserSupabaseClient.from(table).upsert(rows, { onConflict: 'id' });
            if (!error) ok = true;
          } catch {}
        }
        if (!ok) {
          try {
            const res = await fetchWithTimeout('/api/supabase/mutate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'upsert', collection, records }),
            });
            if (res.ok) {
              const json = await res.json();
              ok = Boolean(json?.ok);
            }
          } catch {}
        }
        return { items, ok };
      })
    );

    for (const { items, ok } of groupResults) {
      if (ok) flushed += items.length;
      else remaining.push(...items);
    }

    for (const item of deleteItems) {
      const ok = await tryDeleteOnce(item.collection, item.id);
      if (ok) flushed++;
      else remaining.push(item);
    }

    writeBrowserOutbox(remaining);
    return { flushed, remaining: remaining.length };
  } finally {
    isFlushingBrowserOutbox = false;
  }
}

async function upsertViaSupabase(collection: CollectionKey, record: Record<string, any>): Promise<boolean> {
  const cleanRecord = sanitizePayload(record);
  const recordId = String(cleanRecord.id || cleanRecord.folio || cleanRecord.phone || `${collection}_${Date.now()}`);
  const ok = await tryUpsertOnce(collection, { ...cleanRecord, id: recordId });
  if (ok) {
    removeOutboxItem(collection, recordId);
    return true;
  }
  enqueueOutbox({
    type: 'upsert',
    collection,
    id: recordId,
    record: { ...cleanRecord, id: recordId },
    updatedAt: new Date().toISOString(),
  });
  return false;
}

async function deleteViaSupabase(collection: CollectionKey, id: string): Promise<boolean> {
  if (!id) return false;
  const strId = String(id);
  const ok = await tryDeleteOnce(collection, strId);
  if (ok) {
    removeOutboxItem(collection, strId);
    return true;
  }
  enqueueOutbox({
    type: 'delete',
    collection,
    id: strId,
    updatedAt: new Date().toISOString(),
  });
  return false;
}

async function fetchCollectionViaSupabase<T>(collection: CollectionKey, maxRows?: number): Promise<T[]> {
  const resolvedMax = typeof maxRows === 'number' ? maxRows : (collection === 'tickets' ? 20000 : 5000);
  if (browserSupabaseClient) {
    try {
      const table = COLLECTION_TABLE_MAP[collection];
      const pageSize = 1000;
      const results: T[] = [];
      let offset = 0;

      while (offset < resolvedMax) {
        const to = Math.min(offset + pageSize - 1, resolvedMax - 1);
        let q = browserSupabaseClient.from(table).select('payload, updated_at');
        if (collection === 'tickets') {
          q = q.order('date', { ascending: false }).order('updated_at', { ascending: false }).range(offset, to);
        } else {
          q = q.order('updated_at', { ascending: false }).range(offset, to);
        }
        const { data, error } = await q;
        if (error || !Array.isArray(data)) {
          if (results.length > 0) return results;
          break;
        }
        for (const row of data) {
          if (row && (row as any).payload) {
            results.push((row as any).payload as T);
          }
        }
        if (data.length < pageSize) {
          return results;
        }
        offset += pageSize;
      }
      if (results.length > 0) return results;
    } catch {}
  }

  try {
    const res = await fetchWithTimeout('/api/supabase/mutate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'fetch',
        collection,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.ok && Array.isArray(json.data)) {
        return json.data as T[];
      }
    }
  } catch {}
  return [];
}

// ==================== CANAL REALTIME MULTIPLEXADO (1 SOLA CONEXIÓN PARA TODA LA APP) ====================
// Evita abrir 14 WebSockets simultáneos en celular; entrega cada cambio al instante (<50ms)
// vía postgres_changes + broadcast global y se reconecta automáticamente al despertar el teléfono.

interface CollectionSubscriberEntry {
  collection: CollectionKey;
  onUpdate: (items: any[]) => void;
  filterFn?: (item: any) => boolean;
}

const collectionSubscribers = new Set<CollectionSubscriberEntry>();
const deletedRecordSubscribers = new Set<(entity: string, recordId: string) => void>();
const livePushBroadcastListeners = new Set<(payload: any) => void>();

let globalRealtimeChannel: RealtimeChannel | null = null;
let globalRealtimeStatus: string = 'IDLE';
let realtimeReconnectTimer: ReturnType<typeof setTimeout> | null = null;
const LIVE_PUSH_CLIENT_ID = `sb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function scheduleRealtimeReconnect(delayMs = 5000) {
  if (realtimeReconnectTimer) return;
  realtimeReconnectTimer = setTimeout(() => {
    realtimeReconnectTimer = null;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    reconnectSupabaseRealtime();
  }, delayMs);
}

function handleRealtimeTableChange(table: string, payload: any) {
  if (table === 'bakery_deleted_records') {
    const row = payload?.new;
    if (row?.entity && row?.record_id) {
      deletedRecordSubscribers.forEach((cb) => {
        try { cb(String(row.entity), String(row.record_id)); } catch {}
      });
    }
    return;
  }

  const colKey = TABLE_TO_COLLECTION_MAP[table];
  if (!colKey) return;

  if (payload?.eventType === 'DELETE') {
    const oldId = payload?.old?.id;
    if (oldId) {
      deletedRecordSubscribers.forEach((cb) => {
        try { cb(colKey, String(oldId)); } catch {}
      });
    }
    return;
  }

  // INSERT o UPDATE: entregar inmediatamente el registro recibido sin re-descargar 20,000 filas
  const incomingRecord = payload?.new?.payload;
  if (incomingRecord && typeof incomingRecord === 'object') {
    collectionSubscribers.forEach((sub) => {
      if (sub.collection !== colKey) return;
      try {
        if (!sub.filterFn || sub.filterFn(incomingRecord)) {
          sub.onUpdate([incomingRecord]);
        }
      } catch {}
    });
  }
}

export function ensureGlobalRealtimeChannel(): void {
  if (!browserSupabaseClient || typeof window === 'undefined') return;
  if (globalRealtimeChannel && (globalRealtimeStatus === 'SUBSCRIBED' || globalRealtimeStatus === 'JOINING')) {
    return;
  }

  try {
    if (globalRealtimeChannel) {
      browserSupabaseClient.removeChannel(globalRealtimeChannel).catch(() => {});
      globalRealtimeChannel = null;
    }

    globalRealtimeStatus = 'JOINING';
    const ch = browserSupabaseClient.channel('santafe_realtime_push_v2', {
      config: { broadcast: { self: false, ack: false } },
    });

    // 1. Escuchar cambios en vivo en TODAS las tablas de PostgreSQL (public schema) en 1 solo canal
    ch.on(
      'postgres_changes',
      { event: '*', schema: 'public' },
      (payload: any) => {
        const tbl = payload?.table;
        if (tbl) handleRealtimeTableChange(String(tbl), payload);
      }
    );

    // 2. Escuchar señal instantánea de Broadcast global (para fotos, tickets y refresh inmediato)
    ch.on('broadcast', { event: 'live_push' }, (msg: any) => {
      const data = msg?.payload;
      if (!data || data.senderId === LIVE_PUSH_CLIENT_ID) return;
      livePushBroadcastListeners.forEach((cb) => {
        try { cb(data); } catch {}
      });
    });

    ch.subscribe((status) => {
      globalRealtimeStatus = status;
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        scheduleRealtimeReconnect(6000);
      }
    });

    globalRealtimeChannel = ch;
  } catch {
    globalRealtimeStatus = 'ERROR';
    scheduleRealtimeReconnect(8000);
  }
}

export function reconnectSupabaseRealtime(): void {
  if (!browserSupabaseClient) {
    ensureBrowserSupabaseClient().catch(() => {});
    return;
  }
  globalRealtimeStatus = 'RECONNECTING';
  ensureGlobalRealtimeChannel();
}

export function onSupabaseLivePush(cb: (payload: any) => void): () => void {
  livePushBroadcastListeners.add(cb);
  ensureGlobalRealtimeChannel();
  return () => {
    livePushBroadcastListeners.delete(cb);
  };
}

/**
 * Envía una señal en tiempo real a todos los dispositivos conectados en el mundo vía Supabase Realtime Broadcast.
 * Si el payload contiene imágenes grandes (> 20 KB), envía una señal compacta `needsPull: true` para que
 * los celulares descarguen la imagen completa al instante desde la nube.
 */
export async function broadcastSupabaseLivePush(delta: Record<string, any>): Promise<void> {
  if (!browserSupabaseClient || !globalRealtimeChannel || globalRealtimeStatus !== 'SUBSCRIBED') return;
  try {
    const serialized = JSON.stringify(delta);
    const payloadToSend =
      serialized.length <= 24000
        ? { senderId: LIVE_PUSH_CLIENT_ID, ts: Date.now(), mode: 'delta', delta }
        : {
            senderId: LIVE_PUSH_CLIENT_ID,
            ts: Date.now(),
            mode: 'refresh',
            collections: Object.keys(delta || {}),
          };
    await globalRealtimeChannel.send({
      type: 'broadcast',
      event: 'live_push',
      payload: payloadToSend,
    });
  } catch {}
}

const HOT_DELTA_COLLECTIONS: CollectionKey[] = [
  'tickets',
  'orders',
  'dailyDeliveries',
  'driverCustomers',
  'driverSettlements',
  'vipCustomers',
  'vipOrders',
  'supplierBills',
  'supplierBankProfiles',
  'operationalExpenses',
  'outflows',
  'shiftCuts',
  'customers',
];

const OPERATIONAL_SNAPSHOT_COLLECTIONS: CollectionKey[] = [
  'dailyDeliveries',
  'driverCustomers',
  'driverSettlements',
  'orders',
  'shiftCuts',
  'outflows',
  'customers',
  'operationalExpenses',
  'supplierBills',
  'supplierBankProfiles',
  'vipCustomers',
  'vipOrders',
];

/**
 * Descarga directa y paralela desde Supabase de TODAS las tablas operativas ligeras
 * (repartos, clientes de reparto, liquidaciones, pedidos, VIP, gastos, cortes, salidas)
 * en ~200ms sin esperar la paginación de 9,000+ tickets históricos.
 */
export async function fetchOperationalSnapshotFromSupabase(): Promise<Record<string, any> | null> {
  const client = browserSupabaseClient || (await ensureBrowserSupabaseClient());
  if (!client) return null;
  try {
    const [colResults, delRes] = await Promise.all([
      Promise.all(
        OPERATIONAL_SNAPSHOT_COLLECTIONS.map(async (colKey) => {
          const table = COLLECTION_TABLE_MAP[colKey];
          const { data, error } = await client
            .from(table)
            .select('payload, updated_at')
            .order('updated_at', { ascending: false })
            .limit(1000);
          if (error || !Array.isArray(data)) return { colKey, rows: [] as any[] };
          return { colKey, rows: data.map((r: any) => r.payload).filter(Boolean) };
        })
      ),
      client
        .from('bakery_deleted_records')
        .select('entity, record_id')
        .order('deleted_at', { ascending: false })
        .limit(2000),
    ]);

    const snapshot: Record<string, any> = { deletedIds: {} };
    let hasAny = false;
    for (const { colKey, rows } of colResults) {
      if (rows.length > 0) {
        snapshot[colKey] = rows;
        hasAny = true;
      }
    }
    if (Array.isArray(delRes?.data) && delRes.data.length > 0) {
      for (const r of delRes.data as any[]) {
        if (!r?.entity || !r?.record_id) continue;
        if (!snapshot.deletedIds[r.entity]) snapshot.deletedIds[r.entity] = [];
        snapshot.deletedIds[r.entity].push(String(r.record_id));
      }
      hasAny = true;
    }
    return hasAny ? snapshot : null;
  } catch {
    return null;
  }
}

export interface SociosDailyDeliveryRow {
  id: string;
  date: string;
  shift: 'madrugada' | 'manana' | 'tarde';
  quantities: Record<string, Record<string, number>>;
}

export interface SociosHistoricalDataset {
  tickets: SaleTicket[];
  orders: BakeryOrder[];
  vipOrders: VipOrder[];
  driverCustomers: DriverCustomer[];
  dailyDeliveries: SociosDailyDeliveryRow[];
  fetchedAt: string;
}

/**
 * Descarga directa, paralela y de solo lectura desde Supabase para el módulo Socios Santa Fe.
 * Evita el recorte de cuota de 5 MB de localStorage cargando directamente:
 * - Todos los tickets de reparto desde 2026-11-01 (para comisiones reales de todo noviembre)
 * - Todos los tickets de mostrador/sucursales desde 2026-11-20 (Roscas, Esferas y Barra Fría)
 * - Hojas diarias de reparto, pedidos y catálogo de clientes de reparto.
 */
export async function fetchSociosHistoricalDataset(options?: {
  roscasStartDate?: string;
  repartoStartDate?: string;
}): Promise<SociosHistoricalDataset | null> {
  const client = browserSupabaseClient || (await ensureBrowserSupabaseClient());
  if (!client) return null;

  const repartoStart = options?.repartoStartDate || '2026-11-01';
  const roscasStart = options?.roscasStartDate || '2026-11-16';
  const pageSize = 1000;

  const fetchDeliveryTickets = async (): Promise<SaleTicket[]> => {
    const out: SaleTicket[] = [];
    for (let page = 0; page < 15; page++) {
      const from = page * pageSize;
      const to = from + pageSize - 1;
      const { data, error } = await client
        .from('bakery_tickets')
        .select('payload')
        .or('payload->>isDelivery.eq.true,payload->>driverId.eq.simon,payload->>driverId.eq.osvaldo')
        .gte('date', repartoStart)
        .order('date', { ascending: false })
        .order('updated_at', { ascending: false })
        .range(from, to);
      if (error || !Array.isArray(data)) break;
      for (const row of data) {
        if ((row as any)?.payload) out.push((row as any).payload as SaleTicket);
      }
      if (data.length < pageSize) break;
    }
    return out;
  };

  const fetchRecentBranchTickets = async (): Promise<SaleTicket[]> => {
    const out: SaleTicket[] = [];
    for (let page = 0; page < 80; page++) {
      const from = page * pageSize;
      const to = from + pageSize - 1;
      const { data, error } = await client
        .from('bakery_tickets')
        .select('payload')
        .gte('date', roscasStart)
        .order('date', { ascending: false })
        .order('updated_at', { ascending: false })
        .range(from, to);
      if (error || !Array.isArray(data)) break;
      for (const row of data) {
        if ((row as any)?.payload) out.push((row as any).payload as SaleTicket);
      }
      if (data.length < pageSize) break;
    }
    return out;
  };

  try {
    const [deliveryTickets, recentTickets, ordersRes, vipOrdersRes, driverCustRes, dailyDelRes] = await Promise.all([
      fetchDeliveryTickets(),
      fetchRecentBranchTickets(),
      client
        .from('bakery_orders')
        .select('payload')
        .order('updated_at', { ascending: false })
        .limit(1000),
      client
        .from('bakery_vip_orders')
        .select('payload')
        .order('updated_at', { ascending: false })
        .limit(1000),
      client
        .from('bakery_driver_customers')
        .select('payload')
        .order('updated_at', { ascending: false })
        .limit(500),
      client
        .from('bakery_daily_deliveries')
        .select('id, date, shift, payload')
        .gte('date', repartoStart)
        .order('date', { ascending: false })
        .limit(1000),
    ]);

    const ticketMap = new Map<string, SaleTicket>();
    for (const t of deliveryTickets) {
      if (t && (t.id || t.folio)) ticketMap.set(String(t.id || t.folio), t);
    }
    for (const t of recentTickets) {
      if (t && (t.id || t.folio)) ticketMap.set(String(t.id || t.folio), t);
    }

    const orders: BakeryOrder[] = Array.isArray(ordersRes?.data)
      ? (ordersRes.data as any[]).map((r) => r?.payload).filter(Boolean)
      : [];

    const vipOrders: VipOrder[] = Array.isArray(vipOrdersRes?.data)
      ? (vipOrdersRes.data as any[]).map((r) => r?.payload).filter(Boolean)
      : [];

    const driverCustomers: DriverCustomer[] = Array.isArray(driverCustRes?.data)
      ? (driverCustRes.data as any[]).map((r) => r?.payload).filter(Boolean)
      : [];

    const dailyDeliveries: SociosDailyDeliveryRow[] = Array.isArray(dailyDelRes?.data)
      ? (dailyDelRes.data as any[])
          .map((r) => {
            const p = r?.payload || {};
            const date = String(p.date || r.date || '');
            const id = String(p.id || r.id || `${date}_${p.shift || r.shift || 'manana'}`);
            const rawShift = p.shift || r.shift || (id.includes('madrugada') ? 'madrugada' : id.includes('tarde') ? 'tarde' : 'manana');
            const shift: 'madrugada' | 'manana' | 'tarde' =
              rawShift === 'madrugada' || rawShift === 'manana' || rawShift === 'tarde' ? rawShift : 'manana';
            const quantities = (p.quantities || {}) as Record<string, Record<string, number>>;
            return { id, date, shift, quantities };
          })
          .filter((d) => Boolean(d.date && d.quantities))
      : [];

    return {
      tickets: Array.from(ticketMap.values()),
      orders,
      vipOrders,
      driverCustomers,
      dailyDeliveries,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export interface HistoryMonthDataset {
  monthKey: string; // YYYY-MM
  tickets: SaleTicket[];
  orders: BakeryOrder[];
  vipOrders: VipOrder[];
  driverCustomers: DriverCustomer[];
  dailyDeliveries: SociosDailyDeliveryRow[];
  shiftCuts: ShiftCutRecord[];
  outflows: CashOutflowItem[];
  fetchedAt: string;
}

/**
 * Descarga todos los tickets, entregas diarias, pedidos, pedidos VIP y cortes de caja de un mes completo
 * directamente desde Supabase para poblar el calendario mensual y analíticas de Historial y Caja.
 */
export async function fetchHistoryMonthDataset(
  startDate: string,
  endDate: string
): Promise<HistoryMonthDataset | null> {
  const client = browserSupabaseClient || (await ensureBrowserSupabaseClient());
  if (!client) return null;

  const pageSize = 1000;
  const fetchMonthTickets = async (): Promise<SaleTicket[]> => {
    const out: SaleTicket[] = [];
    for (let page = 0; page < 40; page++) {
      const from = page * pageSize;
      const to = from + pageSize - 1;
      const { data, error } = await client
        .from('bakery_tickets')
        .select('payload')
        .gte('date', startDate)
        .lte('date', endDate)
        .order('date', { ascending: false })
        .order('updated_at', { ascending: false })
        .range(from, to);
      if (error || !Array.isArray(data)) break;
      for (const row of data) {
        if ((row as any)?.payload) out.push((row as any).payload as SaleTicket);
      }
      if (data.length < pageSize) break;
    }
    return out;
  };

  try {
    const shiftCutStart = (() => {
      const p = startDate.split('-');
      if (p.length === 3) {
        const d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10), 12, 0, 0);
        d.setDate(d.getDate() - 14);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      return startDate;
    })();

    const outflowEnd = (() => {
      const p = endDate.split('-');
      if (p.length === 3) {
        const d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10), 12, 0, 0);
        d.setDate(d.getDate() + 7);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      return endDate;
    })();

    const [tickets, dailyDelRes, ordersRes, vipOrdersRes, driverCustRes, shiftCutsRes, outflowsRes] = await Promise.all([
      fetchMonthTickets(),
      client
        .from('bakery_daily_deliveries')
        .select('id, date, shift, payload')
        .gte('date', startDate)
        .lte('date', endDate)
        .order('date', { ascending: false })
        .limit(1000),
      client
        .from('bakery_orders')
        .select('payload')
        .order('updated_at', { ascending: false })
        .limit(1000),
      client
        .from('bakery_vip_orders')
        .select('payload')
        .order('updated_at', { ascending: false })
        .limit(1000),
      client
        .from('bakery_driver_customers')
        .select('payload')
        .order('updated_at', { ascending: false })
        .limit(500),
      client
        .from('bakery_shift_cuts')
        .select('payload')
        .gte('date', shiftCutStart)
        .lte('date', outflowEnd)
        .order('date', { ascending: false })
        .limit(500),
      client
        .from('bakery_outflows')
        .select('payload')
        .gte('date', shiftCutStart)
        .lte('date', outflowEnd)
        .order('date', { ascending: false })
        .limit(1000),
    ]);

    const orders: BakeryOrder[] = Array.isArray(ordersRes?.data)
      ? (ordersRes.data as any[]).map((r) => r?.payload).filter(Boolean)
      : [];

    const vipOrders: VipOrder[] = Array.isArray(vipOrdersRes?.data)
      ? (vipOrdersRes.data as any[]).map((r) => r?.payload).filter(Boolean)
      : [];

    const driverCustomers: DriverCustomer[] = Array.isArray(driverCustRes?.data)
      ? (driverCustRes.data as any[]).map((r) => r?.payload).filter(Boolean)
      : [];

    const shiftCuts: ShiftCutRecord[] = Array.isArray(shiftCutsRes?.data)
      ? (shiftCutsRes.data as any[]).map((r) => r?.payload).filter(Boolean)
      : [];

    const outflows: CashOutflowItem[] = Array.isArray(outflowsRes?.data)
      ? (outflowsRes.data as any[]).map((r) => r?.payload).filter(Boolean)
      : [];

    const dailyDeliveries: SociosDailyDeliveryRow[] = Array.isArray(dailyDelRes?.data)
      ? (dailyDelRes.data as any[])
          .map((r) => {
            const p = r?.payload || {};
            const date = String(p.date || r.date || '');
            const id = String(p.id || r.id || `${date}_${p.shift || r.shift || 'manana'}`);
            const rawShift =
              p.shift ||
              r.shift ||
              (id.includes('madrugada') ? 'madrugada' : id.includes('tarde') ? 'tarde' : 'manana');
            const shift: 'madrugada' | 'manana' | 'tarde' =
              rawShift === 'madrugada' || rawShift === 'manana' || rawShift === 'tarde' ? rawShift : 'manana';
            const quantities = (p.quantities || {}) as Record<string, Record<string, number>>;
            return { id, date, shift, quantities };
          })
          .filter((d) => Boolean(d.date && d.quantities))
      : [];

    return {
      monthKey: startDate.slice(0, 7),
      tickets,
      orders,
      vipOrders,
      driverCustomers,
      dailyDeliveries,
      shiftCuts,
      outflows,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/**
 * Descarga incremental ultra-rápida directamente desde Supabase en 1 SOLO round-trip paralelo (~150ms)
 * trayendo únicamente filas modificadas desde `sinceIso` (incluye TODAS las tablas, repartos y choferes).
 */
export async function fetchUpdatedSinceViaSupabase(
  sinceIso: string,
  options?: { hotOnly?: boolean }
): Promise<{
  data: Record<string, any>;
  latestIso: string;
} | null> {
  const client = browserSupabaseClient || (await ensureBrowserSupabaseClient());
  if (!client) return null;
  try {
    const safeSince = sinceIso && !Number.isNaN(new Date(sinceIso).getTime())
      ? new Date(new Date(sinceIso).getTime() - 5000).toISOString()
      : new Date(Date.now() - 10 * 60 * 1000).toISOString();

    const keys = options?.hotOnly
      ? HOT_DELTA_COLLECTIONS
      : (Object.keys(COLLECTION_TABLE_MAP) as CollectionKey[]);
    const delta: Record<string, any> = { deletedIds: {} };
    let hasAny = false;
    let latestIso = sinceIso;
    let latestMs = sinceIso ? new Date(sinceIso).getTime() : 0;

    const [allRes, delRes] = await Promise.all([
      Promise.all(
        keys.map(async (colKey) => {
          const table = COLLECTION_TABLE_MAP[colKey];
          const { data, error } = await client
            .from(table)
            .select('payload, updated_at')
            .gt('updated_at', safeSince)
            .order('updated_at', { ascending: false })
            .limit(250);
          if (error || !Array.isArray(data)) return { colKey, rows: [] as any[] };
          return { colKey, rows: data };
        })
      ),
      client
        .from('bakery_deleted_records')
        .select('entity, record_id, deleted_at')
        .gt('deleted_at', safeSince)
        .order('deleted_at', { ascending: false })
        .limit(250),
    ]);

    for (const { colKey, rows } of allRes) {
      if (rows.length > 0) {
        delta[colKey] = rows.map((r: any) => r.payload).filter(Boolean);
        hasAny = true;
        for (const r of rows) {
          const ms = r.updated_at ? new Date(r.updated_at).getTime() : 0;
          if (ms > latestMs) {
            latestMs = ms;
            latestIso = r.updated_at;
          }
        }
      }
    }

    const delRows = delRes?.data;
    if (Array.isArray(delRows) && delRows.length > 0) {
      hasAny = true;
      for (const r of delRows as any[]) {
        if (!r?.entity || !r?.record_id) continue;
        if (!delta.deletedIds[r.entity]) delta.deletedIds[r.entity] = [];
        delta.deletedIds[r.entity].push(String(r.record_id));
        const ms = r.deleted_at ? new Date(r.deleted_at).getTime() : 0;
        if (ms > latestMs) {
          latestMs = ms;
          latestIso = r.deleted_at;
        }
      }
    }

    return hasAny ? { data: delta, latestIso } : null;
  } catch {
    return null;
  }
}

/**
 * Sube una foto/comprobante/PDF a Supabase Storage (`santafe-media`) para que sea visible
 * instantáneamente desde cualquier celular en el mundo. Si Storage no responde, devuelve el
 * `dataUrl` original comprimido para que jamás se pierda la imagen y viaje dentro del registro.
 */
export async function uploadMediaToCloud(params: {
  dataUrl: string;
  folder?: string;
  fileName?: string;
}): Promise<{ url: string; storedInBucket: boolean }> {
  const { dataUrl, folder = 'receipts', fileName = 'archivo' } = params;
  if (!dataUrl || !dataUrl.startsWith('data:')) {
    return { url: dataUrl, storedInBucket: false };
  }

  // 1. Intentar subida vía proxy de servidor (usa service_role y crea el bucket automáticamente si falta)
  try {
    const res = await fetchWithTimeout(
      '/api/supabase/upload-media',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, folder, fileName }),
      },
      7500
    );
    if (res.ok) {
      const json = await res.json();
      if (json?.ok && json.publicUrl) {
        return { url: String(json.publicUrl), storedInBucket: true };
      }
    }
  } catch {}

  // 2. Intento directo desde navegador si el bucket ya existe con política pública
  if (browserSupabaseClient && cachedStatus.tablesReady) {
    try {
      const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        const contentType = match[1] || 'image/jpeg';
        const binStr = atob(match[2]);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        const blob = new Blob([bytes], { type: contentType });
        const ext = contentType.includes('png')
          ? 'png'
          : contentType.includes('pdf')
          ? 'pdf'
          : contentType.includes('xml')
          ? 'xml'
          : 'jpg';
        const safeFolder = String(folder).replace(/[^a-zA-Z0-9_-]/g, '');
        const safeName = String(fileName).replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
        const objectPath = `${safeFolder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}.${ext}`;
        const { error } = await browserSupabaseClient.storage
          .from('santafe-media')
          .upload(objectPath, blob, { contentType, upsert: true, cacheControl: '31536000' });
        if (!error) {
          const { data: pubData } = browserSupabaseClient.storage.from('santafe-media').getPublicUrl(objectPath);
          if (pubData?.publicUrl) {
            return { url: pubData.publicUrl, storedInBucket: true };
          }
        }
      }
    } catch {}
  }

  // 3. Fallback garantizado: conservar dataUrl comprimido dentro del registro
  return { url: dataUrl, storedInBucket: false };
}

function subscribeCollectionRealtime<T>(
  collection: CollectionKey,
  onUpdate: (items: T[]) => void,
  filterFn?: (item: T) => boolean
): () => void {
  const entry: CollectionSubscriberEntry = { collection, onUpdate, filterFn };
  collectionSubscribers.add(entry);

  // Asegurar que el canal multiplexado global esté activo (o inicializado vía config)
  if (browserSupabaseClient) {
    ensureGlobalRealtimeChannel();
  } else {
    ensureBrowserSupabaseClient().catch(() => {});
  }

  return () => {
    collectionSubscribers.delete(entry);
  };
}

// ==================== API PÚBLICA SUPABASE ====================

export async function saveSaleTicketToSupabase(ticket: SaleTicket): Promise<boolean> {
  const branchId = resolveBranchId(ticket.branch || (ticket as any).branchId);
  const fallbackDate = formatLocalDate(new Date());
  const safeTotal = Math.max(0, Number(ticket.total ?? 0) || 0);
  const safeSubtotal = Math.max(0, Number(ticket.subtotal ?? safeTotal) || 0);
  const cleanTicket = {
    ...ticket,
    id: String(ticket.id || ticket.folio || `tk_${Date.now()}`),
    folio: String(ticket.folio || ticket.id || `T-${Date.now()}`),
    date: ticket.date && typeof ticket.date === 'string' && ticket.date.trim() ? ticket.date.trim() : fallbackDate,
    subtotal: safeSubtotal,
    total: safeTotal,
    branch: branchId,
    branchId,
  };
  return upsertViaSupabase('tickets', cleanTicket);
}

export async function deleteSaleTicketFromSupabase(ticketId: string): Promise<boolean> {
  return deleteViaSupabase('tickets', ticketId);
}

export async function fetchTicketsFromSupabase(): Promise<SaleTicket[]> {
  return fetchCollectionViaSupabase<SaleTicket>('tickets', 20000);
}

export function subscribeToSupabaseTickets(onUpdate: (tickets: SaleTicket[]) => void): () => void {
  return subscribeCollectionRealtime<SaleTicket>('tickets', onUpdate, (t) => Boolean(t && (t.id || t.folio)));
}

export async function saveShiftCutToSupabase(cut: ShiftCutRecord): Promise<boolean> {
  const branchId = resolveBranchId(cut.branch || (cut as any).branchId);
  return upsertViaSupabase('shiftCuts', { ...cut, branch: branchId, branchId });
}

export async function deleteShiftCutFromSupabase(cutId: string): Promise<boolean> {
  return deleteViaSupabase('shiftCuts', cutId);
}

export async function fetchShiftCutsFromSupabase(): Promise<ShiftCutRecord[]> {
  return fetchCollectionViaSupabase<ShiftCutRecord>('shiftCuts');
}

export function subscribeToSupabaseShiftCuts(onUpdate: (cuts: ShiftCutRecord[]) => void): () => void {
  return subscribeCollectionRealtime<ShiftCutRecord>('shiftCuts', onUpdate, (c) => Boolean(c && c.id));
}

export async function saveOrderToSupabase(order: BakeryOrder): Promise<boolean> {
  const branchId = resolveBranchId((order as any).branch || (order as any).branchId);
  return upsertViaSupabase('orders', { ...order, branch: branchId, branchId });
}

export async function deleteOrderFromSupabase(orderId: string): Promise<boolean> {
  return deleteViaSupabase('orders', orderId);
}

export async function fetchOrdersFromSupabase(): Promise<BakeryOrder[]> {
  return fetchCollectionViaSupabase<BakeryOrder>('orders');
}

export function subscribeToSupabaseOrders(onUpdate: (orders: BakeryOrder[]) => void): () => void {
  return subscribeCollectionRealtime<BakeryOrder>('orders', onUpdate, (o) => Boolean(o && (o.id || o.folio)));
}

export async function saveCustomerToSupabase(customer: Customer): Promise<boolean> {
  const branchId = resolveBranchId((customer as any).branch || (customer as any).branchId);
  return upsertViaSupabase('customers', { ...customer, branch: branchId, branchId });
}

export async function fetchCustomersFromSupabase(): Promise<Customer[]> {
  return fetchCollectionViaSupabase<Customer>('customers');
}

export async function saveOutflowToSupabase(outflow: CashOutflowItem): Promise<boolean> {
  const branchId = resolveBranchId(outflow.branch || (outflow as any).branchId);
  return upsertViaSupabase('outflows', { ...outflow, branch: branchId, branchId });
}

export async function deleteOutflowFromSupabase(outflowId: string): Promise<boolean> {
  return deleteViaSupabase('outflows', outflowId);
}

export async function fetchOutflowsFromSupabase(): Promise<CashOutflowItem[]> {
  return fetchCollectionViaSupabase<CashOutflowItem>('outflows');
}

export function subscribeToSupabaseOutflows(onUpdate: (outflows: CashOutflowItem[]) => void): () => void {
  return subscribeCollectionRealtime<CashOutflowItem>('outflows', onUpdate, (o) => Boolean(o && o.id));
}

export async function saveDailyDeliveryToSupabase(
  dateStr: string,
  shift: 'madrugada' | 'manana' | 'tarde',
  quantities: Record<string, Record<string, number>>,
  branch?: BranchId
): Promise<boolean> {
  const docId = `${dateStr}_${shift}`;
  const branchId = resolveBranchId(branch);
  return upsertViaSupabase('dailyDeliveries', {
    id: docId,
    date: dateStr,
    shift,
    quantities: quantities || {},
    branch: branchId,
    branchId,
    updatedAt: new Date().toISOString(),
  });
}

export async function fetchDailyDeliveryFromSupabase(
  dateStr: string,
  shift: 'madrugada' | 'manana' | 'tarde'
): Promise<Record<string, Record<string, number>> | null> {
  const docId = `${dateStr}_${shift}`;
  if (browserSupabaseClient) {
    try {
      const { data, error } = await browserSupabaseClient
        .from('bakery_daily_deliveries')
        .select('payload')
        .eq('id', docId)
        .maybeSingle();
      if (!error && data?.payload?.quantities) {
        return data.payload.quantities as Record<string, Record<string, number>>;
      }
    } catch {}
  }
  const all = await fetchAllDailyDeliveriesFromSupabase();
  const match = all.find((d) => d.id === docId || (d.date === dateStr && d.shift === shift));
  return match?.quantities || null;
}

export async function deleteClientDeliveryFromSupabase(
  dateStr: string,
  shift: 'madrugada' | 'manana' | 'tarde',
  clientId: string
): Promise<boolean> {
  const current = (await fetchDailyDeliveryFromSupabase(dateStr, shift)) || {};
  const next = { ...current };
  delete next[clientId];
  return saveDailyDeliveryToSupabase(dateStr, shift, next);
}

export async function fetchAllDailyDeliveriesFromSupabase(): Promise<
  Array<{
    id: string;
    date: string;
    shift: 'madrugada' | 'manana' | 'tarde';
    quantities: Record<string, Record<string, number>>;
    updatedAt?: string;
  }>
> {
  const list = await fetchCollectionViaSupabase<any>('dailyDeliveries');
  return list
    .filter((d) => d && d.date && d.quantities)
    .map((d) => {
      const id = String(d.id || `${d.date}_${d.shift || 'manana'}`);
      const fallbackShift = id.includes('madrugada') ? 'madrugada' : id.includes('tarde') ? 'tarde' : 'manana';
      return {
        id,
        date: d.date,
        shift: (d.shift || fallbackShift) as 'madrugada' | 'manana' | 'tarde',
        quantities: d.quantities as Record<string, Record<string, number>>,
        updatedAt: d.updatedAt,
      };
    });
}

export function subscribeToSupabaseDailyDelivery(
  dateStr: string,
  shift: 'madrugada' | 'manana' | 'tarde',
  onUpdate: (quantities: Record<string, Record<string, number>>) => void
): () => void {
  const docId = `${dateStr}_${shift}`;
  let active = true;

  const refreshOne = async () => {
    const q = await fetchDailyDeliveryFromSupabase(dateStr, shift);
    if (active && q) onUpdate(q);
  };

  refreshOne().catch(() => {});

  // Usar el canal multiplexado global auto-reconectable (funciona incluso si browserSupabaseClient
  // se inicializa de forma asíncrona desde /api/supabase/config o al despertar el celular).
  const unsubGlobal = subscribeCollectionRealtime<any>(
    'dailyDeliveries',
    (rows) => {
      if (!active || !Array.isArray(rows)) return;
      for (const row of rows) {
        const rowId = String(row?.id || (row?.date && row?.shift ? `${row.date}_${row.shift}` : ''));
        if (rowId === docId && row?.quantities && typeof row.quantities === 'object') {
          onUpdate(row.quantities as Record<string, Record<string, number>>);
        }
      }
    }
  );

  return () => {
    active = false;
    unsubGlobal();
  };
}

export function subscribeToAllSupabaseDailyDeliveries(
  onUpdate: (
    deliveries: Array<{
      id: string;
      date: string;
      shift: 'madrugada' | 'manana' | 'tarde';
      quantities: Record<string, Record<string, number>>;
    }>
  ) => void
): () => void {
  return subscribeCollectionRealtime<any>(
    'dailyDeliveries',
    (rows) => {
      const normalized = rows
        .filter((d) => d && d.date && d.quantities)
        .map((d) => {
          const id = String(d.id || `${d.date}_${d.shift || 'manana'}`);
          const fallbackShift = id.includes('madrugada') ? 'madrugada' : id.includes('tarde') ? 'tarde' : 'manana';
          return {
            id,
            date: d.date,
            shift: (d.shift || fallbackShift) as 'madrugada' | 'manana' | 'tarde',
            quantities: d.quantities as Record<string, Record<string, number>>,
          };
        });
      onUpdate(normalized);
    }
  );
}

export async function saveDriverCustomerToSupabase(customer: DriverCustomer): Promise<boolean> {
  const branchId = resolveBranchId((customer as any).branch || (customer as any).branchId);
  return upsertViaSupabase('driverCustomers', { ...customer, branch: branchId, branchId });
}

export async function deleteDriverCustomerFromSupabase(customerId: string): Promise<boolean> {
  return deleteViaSupabase('driverCustomers', customerId);
}

export async function fetchDriverCustomersFromSupabase(): Promise<DriverCustomer[]> {
  return fetchCollectionViaSupabase<DriverCustomer>('driverCustomers');
}

export function subscribeToSupabaseDriverCustomers(onUpdate: (customers: DriverCustomer[]) => void): () => void {
  return subscribeCollectionRealtime<DriverCustomer>('driverCustomers', onUpdate, (c) => Boolean(c && c.id && c.name));
}

export async function syncAllDriverCustomersToSupabase(customers: DriverCustomer[]): Promise<void> {
  for (const c of customers || []) {
    await saveDriverCustomerToSupabase(c);
  }
}

export async function saveOperationalExpenseToSupabase(expense: OperationalExpense): Promise<boolean> {
  const branchId = resolveBranchId((expense as any).branch || (expense as any).branchId);
  return upsertViaSupabase('operationalExpenses', { ...expense, branch: branchId, branchId });
}

export async function deleteOperationalExpenseFromSupabase(expenseId: string): Promise<boolean> {
  return deleteViaSupabase('operationalExpenses', expenseId);
}

export async function fetchOperationalExpensesFromSupabase(): Promise<OperationalExpense[]> {
  return fetchCollectionViaSupabase<OperationalExpense>('operationalExpenses');
}

export function subscribeToSupabaseOperationalExpenses(onUpdate: (expenses: OperationalExpense[]) => void): () => void {
  return subscribeCollectionRealtime<OperationalExpense>('operationalExpenses', onUpdate, (e) => Boolean(e && e.id && e.concept));
}

export async function saveSupplierBillToSupabase(bill: SupplierBill): Promise<boolean> {
  const branchId = resolveBranchId((bill as any).branch || (bill as any).branchId);
  return upsertViaSupabase('supplierBills', { ...bill, branch: branchId, branchId });
}

export async function deleteSupplierBillFromSupabase(billId: string): Promise<boolean> {
  return deleteViaSupabase('supplierBills', billId);
}

export async function fetchSupplierBillsFromSupabase(): Promise<SupplierBill[]> {
  return fetchCollectionViaSupabase<SupplierBill>('supplierBills');
}

export function subscribeToSupabaseSupplierBills(onUpdate: (bills: SupplierBill[]) => void): () => void {
  return subscribeCollectionRealtime<SupplierBill>('supplierBills', onUpdate, (b) => Boolean(b && b.id && b.supplierName));
}

export async function saveSupplierBankProfileToSupabase(profile: SupplierBankInfo): Promise<boolean> {
  const branchId = resolveBranchId((profile as any).branch || (profile as any).branchId);
  return upsertViaSupabase('supplierBankProfiles', { ...profile, branch: branchId, branchId });
}

export async function fetchSupplierBankProfilesFromSupabase(): Promise<SupplierBankInfo[]> {
  return fetchCollectionViaSupabase<SupplierBankInfo>('supplierBankProfiles');
}

export function subscribeToSupabaseSupplierBankProfiles(onUpdate: (profiles: SupplierBankInfo[]) => void): () => void {
  return subscribeCollectionRealtime<SupplierBankInfo>('supplierBankProfiles', onUpdate, (p) => Boolean(p && p.id && p.supplierName));
}

export async function saveVipCustomerToSupabase(customer: VipCustomer): Promise<boolean> {
  return upsertViaSupabase('vipCustomers', { ...customer, updatedAt: customer.updatedAt || new Date().toISOString() });
}

export async function deleteVipCustomerFromSupabase(id: string): Promise<boolean> {
  return deleteViaSupabase('vipCustomers', id);
}

export async function fetchVipCustomersFromSupabase(): Promise<VipCustomer[]> {
  return fetchCollectionViaSupabase<VipCustomer>('vipCustomers');
}

export function subscribeToSupabaseVipCustomers(onUpdate: (customers: VipCustomer[]) => void): () => void {
  return subscribeCollectionRealtime<VipCustomer>('vipCustomers', onUpdate, (c) => Boolean(c && c.id && c.name));
}

export async function saveVipOrderToSupabase(order: VipOrder): Promise<boolean> {
  return upsertViaSupabase('vipOrders', {
    ...order,
    totalAmount: Math.max(0, Number(order.totalAmount ?? 0) || 0),
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteVipOrderFromSupabase(id: string): Promise<boolean> {
  return deleteViaSupabase('vipOrders', id);
}

export async function fetchVipOrdersFromSupabase(): Promise<VipOrder[]> {
  return fetchCollectionViaSupabase<VipOrder>('vipOrders');
}

export function subscribeToSupabaseVipOrders(onUpdate: (orders: VipOrder[]) => void): () => void {
  return subscribeCollectionRealtime<VipOrder>('vipOrders', onUpdate, (o) => Boolean(o && o.id && o.customerName));
}

export async function saveDriverSettlementToSupabase(settlement: DriverDaySettlement): Promise<boolean> {
  return upsertViaSupabase('driverSettlements', {
    id: settlement.id,
    date: settlement.date,
    driverId: settlement.driverId,
    ...(settlement.shift ? { shift: settlement.shift } : {}),
    settled: Boolean(settlement.settled),
    ...(typeof settlement.hasMismatch === 'boolean' ? { hasMismatch: settlement.hasMismatch } : {}),
    ...(settlement.deliveredAmount !== undefined ? { deliveredAmount: settlement.deliveredAmount } : {}),
    ...(typeof settlement.comment === 'string' ? { comment: settlement.comment } : {}),
    ...(settlement.clientIssues ? { clientIssues: settlement.clientIssues } : {}),
    updatedAt: settlement.updatedAt || new Date().toISOString(),
  });
}

export async function fetchDriverSettlementsFromSupabase(): Promise<DriverDaySettlement[]> {
  const rows = await fetchCollectionViaSupabase<DriverDaySettlement>('driverSettlements');
  return rows.filter((item) => item && item.id && item.date && (item.driverId === 'osvaldo' || item.driverId === 'simon'));
}

export function subscribeToSupabaseDriverSettlements(onUpdate: (settlements: DriverDaySettlement[]) => void): () => void {
  return subscribeCollectionRealtime<DriverDaySettlement>(
    'driverSettlements',
    onUpdate,
    (item) => Boolean(item && item.id && item.date && (item.driverId === 'osvaldo' || item.driverId === 'simon'))
  );
}

function normalizeCashAuditFromRow(item: any): import('../types').CashDayAuditRecord | null {
  if (!item || typeof item.id !== 'string' || !item.id.startsWith('cash_audit_') || !item.date) {
    return null;
  }
  const branch = item.branch === 'zakia' || item.driverId === 'caja_zakia' ? 'zakia' : 'refugio';
  return {
    id: item.id,
    date: String(item.date).slice(0, 10),
    branch,
    validated: Boolean(item.validated ?? item.settled),
    countedCashOverride:
      item.countedCashOverride !== undefined && item.countedCashOverride !== null && Number.isFinite(Number(item.countedCashOverride))
        ? Number(item.countedCashOverride)
        : null,
    hasFlag: Boolean(item.hasFlag ?? item.hasMismatch),
    comment: typeof item.comment === 'string' ? item.comment : '',
    updatedAt: String(item.updatedAt || new Date().toISOString())
  };
}

export async function saveCashDayAuditToSupabase(
  audit: import('../types').CashDayAuditRecord
): Promise<boolean> {
  return upsertViaSupabase('driverSettlements', {
    id: audit.id,
    date: audit.date,
    driverId: audit.branch === 'zakia' ? 'caja_zakia' : 'caja_refugio',
    shift: 'caja_diaria',
    settled: Boolean(audit.validated),
    recordKind: 'cash_day_audit',
    branch: audit.branch,
    validated: Boolean(audit.validated),
    countedCashOverride: audit.countedCashOverride ?? null,
    hasFlag: Boolean(audit.hasFlag),
    comment: audit.comment || '',
    updatedAt: audit.updatedAt || new Date().toISOString(),
  });
}

export async function fetchCashDayAuditsFromSupabase(): Promise<import('../types').CashDayAuditRecord[]> {
  const rows = await fetchCollectionViaSupabase<any>('driverSettlements');
  const out: import('../types').CashDayAuditRecord[] = [];
  for (const row of rows) {
    const norm = normalizeCashAuditFromRow(row);
    if (norm) out.push(norm);
  }
  return out;
}

export function subscribeToSupabaseCashDayAudits(
  onUpdate: (audits: import('../types').CashDayAuditRecord[]) => void
): () => void {
  return subscribeCollectionRealtime<any>(
    'driverSettlements',
    (rows) => {
      const audits: import('../types').CashDayAuditRecord[] = [];
      for (const row of rows) {
        const norm = normalizeCashAuditFromRow(row);
        if (norm) audits.push(norm);
      }
      onUpdate(audits);
    },
    (item) => Boolean(item && typeof item.id === 'string' && item.id.startsWith('cash_audit_') && item.date)
  );
}

export async function fetchDeletedIdsFromSupabase(): Promise<Record<string, string[]>> {
  const grouped: Record<string, string[]> = {};
  if (!browserSupabaseClient) return grouped;
  try {
    const { data, error } = await browserSupabaseClient
      .from('bakery_deleted_records')
      .select('entity, record_id')
      .order('deleted_at', { ascending: false })
      .limit(2000);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (!row?.entity || !row?.record_id) continue;
        if (!grouped[row.entity]) grouped[row.entity] = [];
        grouped[row.entity].push(String(row.record_id));
      }
    }
  } catch {}
  return grouped;
}

export function subscribeToSupabaseDeletedRecords(
  onDeleted: (entity: string, recordId: string) => void
): () => void {
  deletedRecordSubscribers.add(onDeleted);
  if (browserSupabaseClient) {
    ensureGlobalRealtimeChannel();
  } else {
    ensureBrowserSupabaseClient().catch(() => {});
  }
  return () => {
    deletedRecordSubscribers.delete(onDeleted);
  };
}

export const SUPABASE_SCHEMA_SQL = `-- Panadería Santa Fé -> Supabase (icroicyyekqxmufyxeqc)
CREATE TABLE IF NOT EXISTS public.bakery_tickets (
  id TEXT PRIMARY KEY,
  folio TEXT,
  date TEXT,
  branch TEXT DEFAULT 'refugio',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_tickets_date ON public.bakery_tickets (date DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_tickets_branch ON public.bakery_tickets (branch);

CREATE TABLE IF NOT EXISTS public.bakery_orders (
  id TEXT PRIMARY KEY,
  folio TEXT,
  branch TEXT DEFAULT 'refugio',
  delivery_date TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_orders_delivery_date ON public.bakery_orders (delivery_date DESC);

CREATE TABLE IF NOT EXISTS public.bakery_shift_cuts (
  id TEXT PRIMARY KEY,
  date TEXT,
  branch TEXT DEFAULT 'refugio',
  shift_type TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_shift_cuts_date ON public.bakery_shift_cuts (date DESC);

CREATE TABLE IF NOT EXISTS public.bakery_outflows (
  id TEXT PRIMARY KEY,
  date TEXT,
  branch TEXT DEFAULT 'refugio',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_outflows_date ON public.bakery_outflows (date DESC);

CREATE TABLE IF NOT EXISTS public.bakery_customers (
  id TEXT PRIMARY KEY,
  phone TEXT,
  branch TEXT DEFAULT 'refugio',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.bakery_daily_deliveries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  shift TEXT NOT NULL,
  branch TEXT DEFAULT 'refugio',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_daily_deliveries_date ON public.bakery_daily_deliveries (date DESC);

CREATE TABLE IF NOT EXISTS public.bakery_driver_customers (
  id TEXT PRIMARY KEY,
  branch TEXT DEFAULT 'refugio',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.bakery_driver_settlements (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  driver_id TEXT NOT NULL,
  shift TEXT,
  settled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_driver_settlements_date ON public.bakery_driver_settlements (date DESC);

CREATE TABLE IF NOT EXISTS public.bakery_operational_expenses (
  id TEXT PRIMARY KEY,
  date TEXT,
  branch TEXT DEFAULT 'refugio',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_operational_expenses_date ON public.bakery_operational_expenses (date DESC);

CREATE TABLE IF NOT EXISTS public.bakery_supplier_bills (
  id TEXT PRIMARY KEY,
  date TEXT,
  branch TEXT DEFAULT 'refugio',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_supplier_bills_date ON public.bakery_supplier_bills (date DESC);

CREATE TABLE IF NOT EXISTS public.bakery_supplier_bank_profiles (
  id TEXT PRIMARY KEY,
  branch TEXT DEFAULT 'refugio',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.bakery_vip_customers (
  id TEXT PRIMARY KEY,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.bakery_vip_orders (
  id TEXT PRIMARY KEY,
  delivery_date TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_bakery_vip_orders_date ON public.bakery_vip_orders (delivery_date DESC);

CREATE TABLE IF NOT EXISTS public.bakery_deleted_records (
  entity_id TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  record_id TEXT NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bakery_deleted_records_entity ON public.bakery_deleted_records (entity);
CREATE INDEX IF NOT EXISTS idx_bakery_deleted_records_deleted_at ON public.bakery_deleted_records (deleted_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_tickets_updated_at ON public.bakery_tickets (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_orders_updated_at ON public.bakery_orders (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_shift_cuts_updated_at ON public.bakery_shift_cuts (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_outflows_updated_at ON public.bakery_outflows (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_daily_deliveries_updated_at ON public.bakery_daily_deliveries (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_driver_settlements_updated_at ON public.bakery_driver_settlements (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_operational_expenses_updated_at ON public.bakery_operational_expenses (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_supplier_bills_updated_at ON public.bakery_supplier_bills (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bakery_vip_orders_updated_at ON public.bakery_vip_orders (updated_at DESC);

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'bakery_tickets','bakery_orders','bakery_shift_cuts','bakery_outflows',
    'bakery_customers','bakery_daily_deliveries','bakery_driver_customers',
    'bakery_driver_settlements','bakery_operational_expenses','bakery_supplier_bills',
    'bakery_supplier_bank_profiles','bakery_vip_customers','bakery_vip_orders',
    'bakery_deleted_records'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "pos_full_access_%s" ON public.%I', tbl, tbl);
    EXECUTE format('CREATE POLICY "pos_full_access_%s" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)', tbl, tbl);
  END LOOP;
END $$;

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'bakery_tickets','bakery_orders','bakery_shift_cuts','bakery_outflows',
    'bakery_customers','bakery_daily_deliveries','bakery_driver_customers',
    'bakery_driver_settlements','bakery_operational_expenses','bakery_supplier_bills',
    'bakery_supplier_bank_profiles','bakery_vip_customers','bakery_vip_orders',
    'bakery_deleted_records'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    BEGIN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', tbl);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END $$;

INSERT INTO storage.buckets (id, name, public)
VALUES ('santafe-media', 'santafe-media', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "santafe_media_public_read" ON storage.objects;
CREATE POLICY "santafe_media_public_read" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'santafe-media');
DROP POLICY IF EXISTS "santafe_media_public_write" ON storage.objects;
CREATE POLICY "santafe_media_public_write" ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'santafe-media');
DROP POLICY IF EXISTS "santafe_media_public_update" ON storage.objects;
CREATE POLICY "santafe_media_public_update" ON storage.objects FOR UPDATE TO anon, authenticated USING (bucket_id = 'santafe-media') WITH CHECK (bucket_id = 'santafe-media');`;

