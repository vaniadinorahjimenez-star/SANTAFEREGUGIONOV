import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Link2,
  MessageCircle,
  RefreshCw,
  Store
} from 'lucide-react';
import { BakeryOrder, DeliveryClientIssue, DeliveryShift, DriverCustomer, DriverDaySettlement, SaleTicket } from '../../types';
import {
  evaluateDriverShiftMismatch,
  formatLocalDate,
  getDailyDeliverySheet,
  getNormalizedDriverCustomerItems,
  getTodayString,
  loadDeliveryRunMeta,
  loadDriverCustomers,
  loadDriverSettlements,
  loadTickets,
  resolveDeliveryBreadUnitPrice,
  setDriverDaySettlementLocal
} from '../../utils/storage';
import {
  onCloudSyncUpdated,
  pullFastDeltaFromCloud,
  saveDriverSettlementToCloud,
  syncDailyDeliveriesFromCloud
} from '../../services/cloudSyncService';
import { SociosDailyDeliveryRow } from '../../services/supabase';
import { MONTH_NAMES_ES } from '../../utils/salesAnalyticsUtils';
import { formatMoney } from './sociosAnalytics';

type DriverFilterMode = 'osvaldo' | 'simon' | 'ambos';

interface ShiftClientBreakdown {
  clientId?: string;
  clientName: string;
  pieces: number;
  amount: number;
  time?: string;
}

interface DriverShiftSummary {
  shift: DeliveryShift;
  shortLabel: string;
  fullLabel: string;
  pieces: number;
  amount: number;
  settled: boolean;
  clients: ShiftClientBreakdown[];
}

interface DriverDayBreakdown {
  driverId: 'osvaldo' | 'simon';
  driverName: string;
  shifts: [DriverShiftSummary, DriverShiftSummary, DriverShiftSummary];
  totalAmount: number;
  totalPieces: number;
  settledAmount: number;
  pendingAmount: number;
  isFullySettled: boolean;
}

interface DayCalendarData {
  dateStr: string;
  dayNum: number;
  osvaldo: DriverDayBreakdown;
  simon: DriverDayBreakdown;
  combinedAmount: number;
  combinedPieces: number;
  combinedSettledAmount: number;
  combinedPendingAmount: number;
  isCombinedFullySettled: boolean;
}

interface DriverLiquidationCalendarProps {
  tickets: SaleTicket[];
  orders?: BakeryOrder[];
  driverCustomers?: DriverCustomer[];
  cloudDailyDeliveries?: SociosDailyDeliveryRow[];
  onRefresh?: () => void;
  isRefreshing?: boolean;
  standalone?: boolean;
  onBack?: () => void;
  onOpenFullApp?: () => void;
}

const SHIFT_DEFS: Array<{ shift: DeliveryShift; shortLabel: string; fullLabel: string }> = [
  { shift: 'madrugada', shortLabel: 'Madrugada', fullLabel: 'Madrugada' },
  { shift: 'manana', shortLabel: '7:00 a 1:00 PM', fullLabel: 'Mañana (7:00 a 1:00 PM)' },
  { shift: 'tarde', shortLabel: '1:00 a 10:00 PM', fullLabel: 'Tarde (1:00 a 10:00 PM)' }
];

const WEEKDAY_HEADERS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const FULL_WEEKDAYS_ES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTH_LOWER_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
];

function getOrderShift(order: BakeryOrder): DeliveryShift {
  const timeStr = (order.deliveryTime || '').trim();
  if (!timeStr) return 'manana';
  const match = timeStr.match(/(\d{1,2}):(\d{2})/);
  if (!match) return 'manana';
  let hour = parseInt(match[1], 10);
  const upper = timeStr.toUpperCase();
  if (upper.includes('PM') && hour < 12) hour += 12;
  if (upper.includes('AM') && hour === 12) hour = 0;
  if (hour < 7) return 'madrugada';
  if (hour < 13) return 'manana';
  return 'tarde';
}

function formatFullSpanishDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  const weekday = FULL_WEEKDAYS_ES[dt.getDay()] || '';
  const month = MONTH_LOWER_ES[m - 1] || '';
  return `${weekday} ${d} de ${month} ${y}`;
}

function formatShortCellMoney(amount: number): string {
  if (amount <= 0) return '';
  if (amount >= 10000) {
    return `$${(amount / 1000).toFixed(1)}k`;
  }
  return `$${Math.round(amount).toLocaleString('es-MX')}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    throw new Error('clipboard unavailable');
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }
}

export const DriverLiquidationCalendar: React.FC<DriverLiquidationCalendarProps> = ({
  tickets,
  orders = [],
  driverCustomers: propDriverCustomers = [],
  cloudDailyDeliveries = [],
  onRefresh,
  isRefreshing = false,
  standalone = false,
  onBack,
  onOpenFullApp
}) => {
  const todayStr = getTodayString();
  const [selectedDriver, setSelectedDriver] = useState<DriverFilterMode>('osvaldo');
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [viewYear, setViewYear] = useState<number>(() => Number(todayStr.slice(0, 4)) || new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => (Number(todayStr.slice(5, 7)) || 1) - 1);

  const [showClientDetails, setShowClientDetails] = useState<boolean>(false);
  const [screenshotMode, setScreenshotMode] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncVersion, setSyncVersion] = useState<number>(0);

  const captureCardRef = useRef<HTMLDivElement | null>(null);

  const [settlementRecordsMap, setSettlementRecordsMap] = useState<Record<string, DriverDaySettlement>>(() => {
    const map: Record<string, DriverDaySettlement> = {};
    loadDriverSettlements().forEach(s => {
      if (s?.id) map[s.id] = s;
    });
    return map;
  });

  const settlementMap = useMemo<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    (Object.values(settlementRecordsMap) as DriverDaySettlement[]).forEach(s => {
      if (s?.id) map[s.id] = Boolean(s.settled);
    });
    return map;
  }, [settlementRecordsMap]);

  const refreshSettlementMap = useCallback(() => {
    const map: Record<string, DriverDaySettlement> = {};
    loadDriverSettlements().forEach(s => {
      if (s?.id) map[s.id] = s;
    });
    setSettlementRecordsMap(map);
  }, []);

  const triggerCloudSync = useCallback(async () => {
    setIsSyncing(true);
    try {
      await Promise.all([
        syncDailyDeliveriesFromCloud().catch(() => false),
        pullFastDeltaFromCloud().catch(() => null)
      ]);
      onRefresh?.();
      refreshSettlementMap();
      setSyncVersion(v => v + 1);
    } finally {
      setIsSyncing(false);
    }
  }, [onRefresh, refreshSettlementMap]);

  useEffect(() => {
    let active = true;
    const bump = () => {
      if (!active) return;
      refreshSettlementMap();
      setSyncVersion(v => v + 1);
    };

    syncDailyDeliveriesFromCloud().then(() => bump()).catch(() => {});

    const unsubCloud = onCloudSyncUpdated(() => bump());
    const handleVis = () => {
      if (document.visibilityState === 'visible') {
        syncDailyDeliveriesFromCloud().then(() => bump()).catch(() => {});
      }
    };

    window.addEventListener('dailyDeliveryUpdated', bump);
    window.addEventListener('driverCustomersUpdated', bump);
    window.addEventListener('driverSettlementsUpdated', bump);
    window.addEventListener('storage', bump);
    window.addEventListener('santafe:pusher-event', bump);
    window.addEventListener('online', bump);
    document.addEventListener('visibilitychange', handleVis);

    return () => {
      active = false;
      unsubCloud();
      window.removeEventListener('dailyDeliveryUpdated', bump);
      window.removeEventListener('driverCustomersUpdated', bump);
      window.removeEventListener('driverSettlementsUpdated', bump);
      window.removeEventListener('storage', bump);
      window.removeEventListener('santafe:pusher-event', bump);
      window.removeEventListener('online', bump);
      document.removeEventListener('visibilitychange', handleVis);
    };
  }, [refreshSettlementMap]);

  // Combinar clientes de reparto locales + props
  const activeClients = useMemo(() => {
    void syncVersion;
    const map = new Map<string, DriverCustomer>();
    loadDriverCustomers().forEach(c => {
      if (c && c.id && (c.driverId === 'osvaldo' || c.driverId === 'simon')) {
        map.set(c.id, c);
      }
    });
    (propDriverCustomers || []).forEach(c => {
      if (c && c.id && (c.driverId === 'osvaldo' || c.driverId === 'simon')) {
        map.set(c.id, { ...(map.get(c.id) || {}), ...c });
      }
    });
    return Array.from(map.values());
  }, [propDriverCustomers, syncVersion]);

  // Combinar tickets locales + props sin duplicados
  const allTickets = useMemo(() => {
    void syncVersion;
    const map = new Map<string, SaleTicket>();
    loadTickets().forEach(t => {
      if (t && (t.id || t.folio)) map.set(String(t.id || t.folio), t);
    });
    (tickets || []).forEach(t => {
      if (t && (t.id || t.folio)) map.set(String(t.id || t.folio), t);
    });
    return Array.from(map.values());
  }, [tickets, syncVersion]);

  // Mapa rápido de hojas de reparto desde Supabase (por si localStorage aún no tiene un día viejo)
  const cloudSheetsByKey = useMemo(() => {
    const map = new Map<string, Record<string, Record<string, number>>>();
    (cloudDailyDeliveries || []).forEach(row => {
      if (!row?.date || !row?.shift || !row?.quantities) return;
      map.set(`${row.date}__${row.shift}`, row.quantities);
    });
    return map;
  }, [cloudDailyDeliveries]);

  // Cálculo exacto por chofer y turno (100% consistente con Reparto / DriverTotalsSummaryPanel)
  const computeDriverShift = useCallback(
    (
      dateStr: string,
      driverId: 'osvaldo' | 'simon',
      shiftDef: typeof SHIFT_DEFS[number]
    ): DriverShiftSummary => {
      const localSheet = getDailyDeliverySheet(dateStr, shiftDef.shift);
      const cloudSheet = cloudSheetsByKey.get(`${dateStr}__${shiftDef.shift}`) || {};
      const sheet: Record<string, Record<string, number>> = { ...cloudSheet };
      Object.entries(localSheet).forEach(([k, breads]) => {
        sheet[k] = { ...(sheet[k] || {}), ...(breads || {}) };
      });

      const metaMap = loadDeliveryRunMeta(dateStr, shiftDef.shift);
      const ticketPrefix = `rep_${dateStr}_${shiftDef.shift}_`;
      const shiftDeliveryTickets = allTickets.filter(
        t => t && t.id && t.id.startsWith(ticketPrefix) && t.driverId === driverId
      );

      let totalAmount = 0;
      let totalPieces = 0;
      const clients: ShiftClientBreakdown[] = [];

      const driverClients = activeClients.filter(c => c.driverId === driverId);

      driverClients.forEach(client => {
        const items = getNormalizedDriverCustomerItems(client);
        const prefix = `${client.id}__run_`;
        const runKeys = new Set<string>([client.id]);
        Object.keys(sheet).forEach(k => {
          if (k === client.id || k.startsWith(prefix)) runKeys.add(k);
        });
        Object.keys(metaMap).forEach(k => {
          if (k === client.id || k.startsWith(prefix)) runKeys.add(k);
        });

        const sortedKeys = Array.from(runKeys).sort((a, b) => {
          if (a === client.id) return -1;
          if (b === client.id) return 1;
          return (parseInt(a.replace(prefix, ''), 10) || 0) - (parseInt(b.replace(prefix, ''), 10) || 0);
        });

        sortedKeys.forEach((key, idx) => {
          const clientQty = sheet[key] || {};
          const matchingTicket = shiftDeliveryTickets.find(
            t =>
              t.id === `${ticketPrefix}${key}` ||
              t.id === `${ticketPrefix}${client.id}` ||
              (t.customerName && t.customerName.trim().toLowerCase() === client.name.trim().toLowerCase())
          );
          const ticketItemsRef = Array.isArray(matchingTicket?.items) ? matchingTicket.items : undefined;

          let runPieces = 0;
          let runAmount = 0;
          const seenNames = new Set<string>();

          items.forEach(it => {
            seenNames.add(it.breadName);
            const q = Number(clientQty[it.breadName] || 0);
            if (q > 0) {
              const rawPrice = Number(it.unitPrice || 0);
              const unitPrice =
                rawPrice > 0
                  ? rawPrice
                  : resolveDeliveryBreadUnitPrice(client, it.breadName, items, ticketItemsRef);
              runPieces += q;
              runAmount += q * unitPrice;
            }
          });

          Object.entries(clientQty).forEach(([bName, qtyVal]) => {
            const q = Number(qtyVal || 0);
            if (q > 0 && !seenNames.has(bName)) {
              const unitPrice = resolveDeliveryBreadUnitPrice(client, bName, items, ticketItemsRef);
              runPieces += q;
              runAmount += q * unitPrice;
            }
          });

          if (runPieces > 0) {
            totalPieces += runPieces;
            totalAmount += runAmount;
            const deliveryNum = idx + 1;
            clients.push({
              clientId: client.id,
              clientName: deliveryNum > 1 ? `${client.name} (Vuelta #${deliveryNum})` : client.name,
              pieces: runPieces,
              amount: runAmount,
              time: metaMap[key]?.time
            });
          }
        });
      });

      // Respaldo con tickets guardados si algún cliente no estaba en el catálogo actual
      const recordedSigs = new Set(clients.map(c => `${c.clientName}|${c.amount.toFixed(2)}`));
      shiftDeliveryTickets.forEach(t => {
        if (!t || !t.id) return;
        const baseName = (t.customerName || 'Cliente Reparto').trim();
        const sig = `${baseName}|${Number(t.total || 0).toFixed(2)}`;
        const alreadyAdded =
          recordedSigs.has(sig) ||
          clients.some(c => c.clientId && t.id.includes(c.clientId));
        if (!alreadyAdded && Array.isArray(t.items) && t.items.length > 0) {
          const tPieces = t.items.reduce((acc, it) => acc + Number(it.quantity || 0), 0);
          const tAmount = Number(t.total || 0);
          totalPieces += tPieces;
          totalAmount += tAmount;
          clients.push({
            clientName: baseName,
            pieces: tPieces,
            amount: tAmount,
            time: t.time
          });
        }
      });

      // Encargos especiales asignados al repartidor en esta fecha y turno
      (orders || []).forEach(order => {
        if (order.deliveryDate === dateStr && order.assignedDriverId === driverId) {
          if (getOrderShift(order) === shiftDef.shift) {
            const orderPieces = order.items.reduce((s, it) => s + Number(it.quantity || 0), 0);
            const orderAmount = Number(order.total || 0);
            totalPieces += orderPieces;
            totalAmount += orderAmount;
            clients.push({
              clientName: `${order.customerName} (Encargo #${order.folio})`,
              pieces: orderPieces,
              amount: orderAmount,
              time: order.deliveryTime
            });
          }
        }
      });

      const settled = Boolean(settlementMap[`${dateStr}_${driverId}_${shiftDef.shift}`]);

      return {
        shift: shiftDef.shift,
        shortLabel: shiftDef.shortLabel,
        fullLabel: shiftDef.fullLabel,
        pieces: totalPieces,
        amount: totalAmount,
        settled,
        clients
      };
    },
    [activeClients, allTickets, cloudSheetsByKey, orders, settlementMap]
  );

  const computeDriverDay = useCallback(
    (dateStr: string, driverId: 'osvaldo' | 'simon'): DriverDayBreakdown => {
      const s0 = computeDriverShift(dateStr, driverId, SHIFT_DEFS[0]);
      const s1 = computeDriverShift(dateStr, driverId, SHIFT_DEFS[1]);
      const s2 = computeDriverShift(dateStr, driverId, SHIFT_DEFS[2]);
      const shifts: [DriverShiftSummary, DriverShiftSummary, DriverShiftSummary] = [s0, s1, s2];

      const totalAmount = s0.amount + s1.amount + s2.amount;
      const totalPieces = s0.pieces + s1.pieces + s2.pieces;
      let settledAmount = 0;
      let pendingAmount = 0;
      const activeShifts = shifts.filter(s => s.amount > 0 || s.pieces > 0);
      shifts.forEach(s => {
        if (s.amount <= 0) return;
        if (s.settled) settledAmount += s.amount;
        else pendingAmount += s.amount;
      });
      const isFullySettled = activeShifts.length > 0 && activeShifts.every(s => s.settled);

      return {
        driverId,
        driverName: driverId === 'osvaldo' ? 'Osvaldo' : 'Simón',
        shifts,
        totalAmount,
        totalPieces,
        settledAmount,
        pendingAmount,
        isFullySettled
      };
    },
    [computeDriverShift]
  );

  const buildDayCalendarData = useCallback(
    (dateStr: string): DayCalendarData => {
      const osvaldo = computeDriverDay(dateStr, 'osvaldo');
      const simon = computeDriverDay(dateStr, 'simon');
      const combinedAmount = osvaldo.totalAmount + simon.totalAmount;
      const combinedPieces = osvaldo.totalPieces + simon.totalPieces;
      const combinedSettledAmount = osvaldo.settledAmount + simon.settledAmount;
      const combinedPendingAmount = osvaldo.pendingAmount + simon.pendingAmount;
      const hasAny = combinedAmount > 0 || combinedPieces > 0;
      const isCombinedFullySettled =
        hasAny &&
        (osvaldo.totalAmount === 0 || osvaldo.isFullySettled) &&
        (simon.totalAmount === 0 || simon.isFullySettled);

      return {
        dateStr,
        dayNum: Number(dateStr.slice(8, 10)) || 1,
        osvaldo,
        simon,
        combinedAmount,
        combinedPieces,
        combinedSettledAmount,
        combinedPendingAmount,
        isCombinedFullySettled
      };
    },
    [computeDriverDay]
  );

  // Construir matriz mensual (Lunes a Domingo)
  const monthDaysData = useMemo(() => {
    void syncVersion;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const mStr = String(viewMonth + 1).padStart(2, '0');
    const days: DayCalendarData[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${viewYear}-${mStr}-${String(d).padStart(2, '0')}`;
      days.push(buildDayCalendarData(dateStr));
    }
    return days;
  }, [viewYear, viewMonth, buildDayCalendarData, syncVersion]);

  const leadingEmptyCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1, 12, 0, 0).getDay(); // 0=Dom..6=Sab
    return firstDay === 0 ? 6 : firstDay - 1; // Lunes = 0
  }, [viewYear, viewMonth]);

  // Datos del día seleccionado (incluso si navega a otro mes)
  const selectedDayData = useMemo(() => {
    void syncVersion;
    const found = monthDaysData.find(d => d.dateStr === selectedDate);
    return found || buildDayCalendarData(selectedDate);
  }, [monthDaysData, selectedDate, buildDayCalendarData, syncVersion]);

  // Totales del mes visible para el filtro actual
  const monthTotals = useMemo(() => {
    let total = 0;
    let settled = 0;
    let pending = 0;
    let daysWithActivity = 0;

    monthDaysData.forEach(d => {
      if (selectedDriver === 'osvaldo') {
        total += d.osvaldo.totalAmount;
        settled += d.osvaldo.settledAmount;
        pending += d.osvaldo.pendingAmount;
        if (d.osvaldo.totalAmount > 0) daysWithActivity++;
      } else if (selectedDriver === 'simon') {
        total += d.simon.totalAmount;
        settled += d.simon.settledAmount;
        pending += d.simon.pendingAmount;
        if (d.simon.totalAmount > 0) daysWithActivity++;
      } else {
        total += d.combinedAmount;
        settled += d.combinedSettledAmount;
        pending += d.combinedPendingAmount;
        if (d.combinedAmount > 0) daysWithActivity++;
      }
    });

    return { total, settled, pending, daysWithActivity };
  }, [monthDaysData, selectedDriver]);

  const handleStepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1, 12, 0, 0);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handleGoToday = () => {
    const today = getTodayString();
    setSelectedDate(today);
    setViewYear(Number(today.slice(0, 4)));
    setViewMonth(Number(today.slice(5, 7)) - 1);
  };

  const handleSelectCalendarDay = (dateStr: string) => {
    setSelectedDate(dateStr);
    if (typeof window !== 'undefined' && window.innerWidth < 1024 && captureCardRef.current) {
      captureCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleToggleShiftSettled = (driverId: 'osvaldo' | 'simon', shift: DeliveryShift) => {
    const key = `${selectedDate}_${driverId}_${shift}`;
    const nextSettled = !Boolean(settlementMap[key]);
    const record = setDriverDaySettlementLocal(selectedDate, driverId, shift, nextSettled);
    setSettlementRecordsMap(prev => ({ ...prev, [record.id]: record }));
    saveDriverSettlementToCloud(record).catch(() => {});
  };

  const handleToggleFullDaySettled = (driverId: 'osvaldo' | 'simon', breakdown: DriverDayBreakdown) => {
    const nextSettled = !breakdown.isFullySettled;
    const shifts: DeliveryShift[] = ['madrugada', 'manana', 'tarde'];
    const updated: Record<string, DriverDaySettlement> = {};
    shifts.forEach(sh => {
      const record = setDriverDaySettlementLocal(selectedDate, driverId, sh, nextSettled);
      updated[record.id] = record;
      saveDriverSettlementToCloud(record).catch(() => {});
    });
    setSettlementRecordsMap(prev => ({ ...prev, ...updated }));
  };

  const buildWhatsAppText = useCallback(() => {
    const dateLabel = formatFullSpanishDate(selectedDate);
    const buildDriverLines = (bd: DriverDayBreakdown) => {
      const lines = [
        `*${bd.driverName.toUpperCase()}*`,
        ...bd.shifts
          .filter(s => s.amount > 0 || s.pieces > 0)
          .map(
            s =>
              `• ${s.shortLabel}: ${formatMoney(s.amount)} (${s.pieces} pzs)${s.settled ? ' — Liquidado' : ''}`
          ),
        `*Total a liquidar: ${formatMoney(bd.totalAmount)}* (${bd.totalPieces} pzs)`
      ];
      if (bd.pendingAmount > 0 && bd.settledAmount > 0) {
        lines.push(`Liquidado: ${formatMoney(bd.settledAmount)} · Pendiente: ${formatMoney(bd.pendingAmount)}`);
      } else if (bd.isFullySettled) {
        lines.push(`Estado: Liquidado completo`);
      }
      return lines;
    };

    const header = [
      `*PANADERÍA SANTA FE — LIQUIDACIÓN DE REPARTO*`,
      `Fecha: *${dateLabel}*`,
      `------------------------------`
    ];

    if (selectedDriver === 'ambos') {
      return [
        ...header,
        ...buildDriverLines(selectedDayData.osvaldo),
        ``,
        ...buildDriverLines(selectedDayData.simon),
        `------------------------------`,
        `*TOTAL GENERAL DEL DÍA: ${formatMoney(selectedDayData.combinedAmount)}*`
      ].join('\n');
    }

    const bd = selectedDriver === 'osvaldo' ? selectedDayData.osvaldo : selectedDayData.simon;
    return [...header, ...buildDriverLines(bd)].join('\n');
  }, [selectedDate, selectedDriver, selectedDayData]);

  const handleCopySummary = async () => {
    const ok = await copyTextToClipboard(buildWhatsAppText());
    if (ok) {
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2400);
    }
  };

  const handleShareWhatsApp = () => {
    const text = buildWhatsAppText();
    const a = document.createElement('a');
    a.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const handleCopyQuickLink = async () => {
    const url = `${window.location.origin}/?vista=liquidacion`;
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2400);
    }
  };

  const activeDriverBreakdowns: DriverDayBreakdown[] = useMemo(() => {
    if (selectedDriver === 'osvaldo') return [selectedDayData.osvaldo];
    if (selectedDriver === 'simon') return [selectedDayData.simon];
    return [selectedDayData.osvaldo, selectedDayData.simon];
  }, [selectedDriver, selectedDayData]);

  const heroAmount =
    selectedDriver === 'osvaldo'
      ? selectedDayData.osvaldo.totalAmount
      : selectedDriver === 'simon'
      ? selectedDayData.simon.totalAmount
      : selectedDayData.combinedAmount;

  const heroPieces =
    selectedDriver === 'osvaldo'
      ? selectedDayData.osvaldo.totalPieces
      : selectedDriver === 'simon'
      ? selectedDayData.simon.totalPieces
      : selectedDayData.combinedPieces;

  const heroSettled =
    selectedDriver === 'osvaldo'
      ? selectedDayData.osvaldo.settledAmount
      : selectedDriver === 'simon'
      ? selectedDayData.simon.settledAmount
      : selectedDayData.combinedSettledAmount;

  const heroPending =
    selectedDriver === 'osvaldo'
      ? selectedDayData.osvaldo.pendingAmount
      : selectedDriver === 'simon'
      ? selectedDayData.simon.pendingAmount
      : selectedDayData.combinedPendingAmount;

  const heroFullySettled =
    selectedDriver === 'osvaldo'
      ? selectedDayData.osvaldo.isFullySettled
      : selectedDriver === 'simon'
      ? selectedDayData.simon.isFullySettled
      : selectedDayData.isCombinedFullySettled;

  const activeDriverTitle =
    selectedDriver === 'osvaldo'
      ? 'Osvaldo'
      : selectedDriver === 'simon'
      ? 'Simón'
      : 'Osvaldo y Simón';

  const fullDateLabel = formatFullSpanishDate(selectedDate);
  const monthHeading = `${MONTH_NAMES_ES[viewMonth]} ${viewYear}`;

  return (
    <div className={`${standalone ? 'min-h-screen' : 'min-h-[calc(100vh-5rem)]'} bg-[#FAF7F2] text-[#1F1814] flex flex-col`}>
      {/* Compact Sticky Top Bar (56px, <= 15% mobile viewport) */}
      <header className="sticky top-0 z-30 bg-[#FAF7F2]/95 backdrop-blur-md border-b border-[#E7DFD3]">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Volver"
                className="min-h-[44px] min-w-[44px] -ml-2 rounded-xl text-[#4A3B31] hover:bg-[#EFE7DC] active:scale-[0.98] transition flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <h1 className="text-base font-bold tracking-tight text-[#1F1814] truncate whitespace-nowrap">
              Liquidación Reparto
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenFullApp && (
              <button
                type="button"
                onClick={onOpenFullApp}
                className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[#4A3B31] hover:bg-[#EFE7DC] active:scale-[0.98] transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Store className="w-4 h-4" />
                <span>Caja</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyQuickLink}
              className="min-h-[44px] px-3 rounded-xl border border-[#E2D6C5] bg-white text-xs font-semibold text-[#4A3B31] hover:bg-[#F5EFE6] active:scale-[0.98] transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Copiar link directo de liquidación para tu móvil"
            >
              {copiedLink ? (
                <>
                  <Check className="w-4 h-4 text-[#0F766E]" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4 text-[#8B6B4F]" />
                  <span className="hidden sm:inline">Copiar link</span>
                  <span className="sm:hidden">Link</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={triggerCloudSync}
              disabled={isSyncing || isRefreshing}
              aria-label="Actualizar liquidación"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E2D6C5] bg-white text-[#4A3B31] hover:bg-[#F5EFE6] active:scale-[0.98] transition flex items-center justify-center disabled:opacity-60 shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing || isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-5 pb-10 space-y-5">
        {/* Driver Segmented Switcher + Screenshot Clean Mode Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Seleccionar repartidor"
            className="grid grid-cols-3 p-1 bg-[#EFE7DC] rounded-xl w-full sm:w-auto sm:min-w-[300px]"
          >
            {(
              [
                { id: 'osvaldo' as DriverFilterMode, label: 'Osvaldo' },
                { id: 'simon' as DriverFilterMode, label: 'Simón' },
                { id: 'ambos' as DriverFilterMode, label: 'Ambos' }
              ]
            ).map(tab => (
              <button
                key={tab.id}
                role="tab"
                aria-selected={selectedDriver === tab.id}
                type="button"
                onClick={() => setSelectedDriver(tab.id)}
                className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                  selectedDriver === tab.id
                    ? 'bg-[#1F1814] text-white shadow-xs'
                    : 'text-[#5A4B40] hover:text-[#1F1814]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setScreenshotMode(v => !v)}
            className={`min-h-[44px] px-4 rounded-xl border text-xs font-semibold transition flex items-center gap-2 whitespace-nowrap ${
              screenshotMode
                ? 'bg-[#1F1814] text-white border-[#1F1814]'
                : 'bg-white text-[#3C3028] border-[#E2D6C5] hover:bg-[#F5EFE6]'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>{screenshotMode ? 'Salir de captura' : 'Vista captura'}</span>
          </button>
        </div>

        {/* Main Responsive Grid: Screenshot Card + Monthly Calendar */}
        <div className={screenshotMode ? 'max-w-md mx-auto' : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'}>
          {/* COLUMN 1: Screenshot-Ready Daily Liquidation Card */}
          <div
            ref={captureCardRef}
            className={screenshotMode ? 'space-y-4' : 'lg:col-span-5 space-y-3 scroll-mt-16'}
          >
            {/* Clean Frame designed specifically for a single crisp phone screenshot */}
            <section className="bg-white rounded-2xl border border-[#E2D6C5] overflow-hidden">
              {/* Top Receipt Header */}
              <div className="px-5 pt-5 pb-4 border-b border-[#EFE7DC]">
                <p className="text-xs font-medium text-[#8B6B4F]">
                  Panadería Santa Fe · Liquidación de reparto
                </p>
                <div className="flex items-baseline justify-between gap-2 mt-1">
                  <h2 className="text-xl font-bold tracking-tight text-[#1F1814]">
                    {activeDriverTitle}
                  </h2>
                  <span className="text-xs font-medium text-[#6B5E55] whitespace-nowrap">
                    {selectedDate === todayStr ? 'Hoy' : selectedDate}
                  </span>
                </div>
                <p className="text-sm text-[#5A4B40] mt-0.5 capitalize">
                  {fullDateLabel}
                </p>
              </div>

              {/* Hero Total a Liquidar */}
              <div className="px-5 py-5 bg-[#FCFBF8] border-b border-[#EFE7DC]">
                <p className="text-xs font-medium text-[#6B5E55]">
                  Total a liquidar del día
                </p>
                <div className="flex items-baseline justify-between gap-3 mt-1">
                  <p className="text-4xl font-bold tracking-tight text-[#1F1814] font-mono tabular-nums">
                    {formatMoney(heroAmount)}
                  </p>
                  <span className="text-sm font-semibold text-[#5A4B40] tabular-nums whitespace-nowrap">
                    {heroPieces.toLocaleString('es-MX')} pzs
                  </span>
                </div>

                {/* Unboxed metadata status line (no pills) */}
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium">
                  {heroAmount <= 0 ? (
                    <span className="text-[#8C7E74]">Sin entregas registradas este día</span>
                  ) : heroFullySettled ? (
                    <span className="text-[#0F766E] font-semibold inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Liquidado completo</span>
                    </span>
                  ) : heroSettled > 0 ? (
                    <>
                      <span className="text-[#0F766E] tabular-nums">
                        Liquidado {formatMoney(heroSettled)}
                      </span>
                      <span className="text-[#B8ABA0]" aria-hidden="true">·</span>
                      <span className="text-[#B45309] font-semibold tabular-nums">
                        Pendiente {formatMoney(heroPending)}
                      </span>
                    </>
                  ) : (
                    <span className="text-[#B45309] font-semibold tabular-nums">
                      Pendiente por liquidar {formatMoney(heroPending)}
                    </span>
                  )}
                </div>
              </div>

              {/* Per-Driver 3-Shift Breakdown */}
              <div className="divide-y divide-[#EFE7DC]">
                {activeDriverBreakdowns.map(bd => (
                  <div key={bd.driverId} className="px-5 py-4 space-y-2.5">
                    {selectedDriver === 'ambos' && (
                      <div className="flex items-baseline justify-between gap-2 pb-1">
                        <h3 className="text-sm font-bold text-[#1F1814]">{bd.driverName}</h3>
                        <span className="text-sm font-bold font-mono tabular-nums text-[#1F1814]">
                          {formatMoney(bd.totalAmount)}
                        </span>
                      </div>
                    )}

                    <div className="divide-y divide-[#F4EFE7]">
                      {bd.shifts.map(sh => {
                        const hasActivity = sh.amount > 0 || sh.pieces > 0;
                        const rec = settlementRecordsMap[`${selectedDate}_${bd.driverId}_${sh.shift}`];
                        const shiftEval = evaluateDriverShiftMismatch(rec, sh.amount);
                        const shiftComment = rec?.comment?.trim() || '';
                        const clientIssuesList: DeliveryClientIssue[] = Object.values(rec?.clientIssues || {}) as DeliveryClientIssue[];

                        return (
                          <div
                            key={sh.shift}
                            className={`py-2.5 first:pt-0 last:pb-0 transition-colors ${
                              shiftEval.hasMismatch
                                ? 'bg-rose-50/90 border-l-4 border-l-rose-600 px-2.5 -mx-2.5 rounded-lg my-1'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className={`text-sm font-semibold ${shiftEval.hasMismatch ? 'text-rose-900' : 'text-[#1F1814]'}`}>
                                    {sh.shortLabel}
                                  </p>
                                  {shiftEval.hasMismatch && (
                                    <span className="inline-flex items-center gap-1 bg-rose-600 text-white text-[9.5px] font-black px-1.5 py-0.5 rounded uppercase">
                                      <AlertTriangle className="w-2.5 h-2.5" />
                                      <span>
                                        NO COINCIDE
                                        {shiftEval.amountDiff !== null
                                          ? ` (${shiftEval.amountDiff > 0 ? '+' : ''}$${shiftEval.amountDiff.toFixed(2)})`
                                          : ''}
                                      </span>
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-[#7A6B60] tabular-nums mt-0.5">
                                  {hasActivity ? (
                                    <>
                                      <span>{sh.pieces.toLocaleString('es-MX')} pzs</span>
                                      <span className="mx-1.5 text-[#C5B9AE]" aria-hidden="true">·</span>
                                      <span className={sh.settled ? 'text-[#0F766E] font-semibold' : 'text-[#B45309]'}>
                                        {sh.settled ? 'Liquidado' : 'Pendiente'}
                                      </span>
                                    </>
                                  ) : (
                                    <span>Sin reparto</span>
                                  )}
                                </p>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <div className="text-right">
                                  <span
                                    className={`text-base font-bold font-mono tabular-nums block ${
                                      shiftEval.hasMismatch
                                        ? 'text-rose-700'
                                        : hasActivity
                                        ? 'text-[#1F1814]'
                                        : 'text-[#B8ABA0]'
                                    }`}
                                  >
                                    {formatMoney(sh.amount)}
                                  </span>
                                  {rec?.deliveredAmount !== undefined && rec?.deliveredAmount !== null && (
                                    <span className={`block text-[10px] font-mono font-bold leading-none ${
                                      shiftEval.hasAmountMismatch ? 'text-rose-700' : 'text-emerald-700'
                                    }`}>
                                      Real: {formatMoney(Number(rec.deliveredAmount))}
                                    </span>
                                  )}
                                </div>
                                {!screenshotMode && hasActivity && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleShiftSettled(bd.driverId, sh.shift)}
                                    aria-label={
                                      sh.settled
                                        ? `Marcar ${sh.shortLabel} como pendiente`
                                        : `Marcar ${sh.shortLabel} como liquidado`
                                    }
                                    className={`min-h-[36px] min-w-[36px] rounded-lg border flex items-center justify-center transition ${
                                      sh.settled
                                        ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                        : 'bg-white border-[#D8CBB8] text-[#8C7E74] hover:border-[#1F1814] hover:text-[#1F1814]'
                                    }`}
                                    title={sh.settled ? 'Liquidado (toca para revertir)' : 'Marcar turno liquidado'}
                                  >
                                    <Check className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Comentarios y Diferencias del turno */}
                            {(shiftEval.hasMismatch || shiftComment.length > 0 || clientIssuesList.length > 0) && (
                              <div
                                className={`mt-2 px-2.5 py-1.5 rounded-lg border text-[11px] space-y-1 ${
                                  shiftEval.hasMismatch
                                    ? 'bg-rose-100/80 border-rose-300 text-rose-950'
                                    : 'bg-amber-50 border-amber-200 text-amber-950'
                                }`}
                              >
                                {shiftComment && (
                                  <div className="font-semibold">
                                    {shiftEval.hasMismatch ? '🔴' : '💬'} {shiftComment}
                                  </div>
                                )}
                                {clientIssuesList.map(ci => {
                                  const hasAct = ci.actualAmount !== undefined && ci.actualAmount !== null;
                                  const cDiff = hasAct && ci.expectedAmount !== undefined ? Number(ci.actualAmount) - Number(ci.expectedAmount) : null;
                                  const cMis = Boolean(ci.mismatch) || (cDiff !== null && Math.abs(cDiff) >= 0.01);
                                  return (
                                    <div key={ci.runKey} className={cMis ? 'text-rose-900 font-bold' : 'text-slate-700'}>
                                      {cMis ? '🔴' : '💬'} <strong>{ci.clientName}:</strong> {ci.comment || 'No coincide'}
                                      {cDiff !== null && ` (Real ${formatMoney(Number(ci.actualAmount))})`}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Optional client-by-client breakdown inside each shift */}
                            {showClientDetails && sh.clients.length > 0 && (
                              <div className="mt-2 pl-3 border-t border-[#F4EFE7] pt-2 space-y-1">
                                {sh.clients.map((cl, idx) => (
                                  <div
                                    key={`${cl.clientName}-${idx}`}
                                    className="flex items-baseline justify-between gap-2 text-xs text-[#5A4B40]"
                                  >
                                    <span className="truncate">
                                      {cl.clientName}{' '}
                                      <span className="text-[#8C7E74] tabular-nums">({cl.pieces} pzs)</span>
                                    </span>
                                    <span className="font-mono font-semibold text-[#1F1814] tabular-nums shrink-0">
                                      {formatMoney(cl.amount)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Subtle expandable client breakdown toggle inside card (hidden in clean screenshot mode if closed) */}
              {(!screenshotMode || showClientDetails) && heroPieces > 0 && (
                <div className="px-5 py-2.5 border-t border-[#EFE7DC] bg-[#FCFBF8]">
                  <button
                    type="button"
                    onClick={() => setShowClientDetails(v => !v)}
                    className="w-full min-h-[36px] flex items-center justify-between text-xs font-semibold text-[#6B5E55] hover:text-[#1F1814] transition"
                  >
                    <span>{showClientDetails ? 'Ocultar detalle por cliente' : 'Ver detalle por cliente'}</span>
                    {showClientDetails ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
              )}
            </section>

            {/* Quick Actions (outside the screenshot card so screenshots stay spotless) */}
            {!screenshotMode && (
              <div className="space-y-2">
                {selectedDriver !== 'ambos' && heroAmount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleToggleFullDaySettled(
                        selectedDriver,
                        selectedDriver === 'osvaldo' ? selectedDayData.osvaldo : selectedDayData.simon
                      )
                    }
                    className={`w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2 ${
                      heroFullySettled
                        ? 'bg-white border border-[#D8CBB8] text-[#4A3B31] hover:bg-[#F5EFE6]'
                        : 'bg-[#0F766E] text-white hover:bg-[#0D655E]'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {heroFullySettled
                        ? `Revertir liquidación de ${activeDriverTitle}`
                        : `Marcar día liquidado (${formatMoney(heroAmount)})`}
                    </span>
                  </button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="min-h-[44px] px-4 rounded-xl border border-[#E2D6C5] bg-white text-xs font-semibold text-[#3C3028] hover:bg-[#F5EFE6] active:scale-[0.98] transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="w-4 h-4 text-[#0F766E]" />
                        <span>Texto copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 text-[#8B6B4F]" />
                        <span>Copiar texto</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleShareWhatsApp}
                    className="min-h-[44px] px-4 rounded-xl bg-[#1F1814] text-xs font-semibold text-white hover:bg-[#33261F] active:scale-[0.98] transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Enviar WhatsApp</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* COLUMN 2: Interactive Monthly Calendar Grid */}
          {!screenshotMode && (
            <section className="lg:col-span-7 bg-white rounded-2xl border border-[#E2D6C5] p-4 sm:p-5 space-y-4">
              {/* Calendar Month Controls */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Calendar className="w-4 h-4 text-[#8B6B4F] shrink-0" />
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#1F1814] truncate">
                    {monthHeading}
                  </h2>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleGoToday}
                    className="min-h-[40px] px-3 rounded-lg border border-[#E2D6C5] text-xs font-semibold text-[#4A3B31] hover:bg-[#F5EFE6] transition whitespace-nowrap"
                  >
                    Hoy
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepMonth(-1)}
                    aria-label="Mes anterior"
                    className="min-h-[40px] min-w-[40px] rounded-lg border border-[#E2D6C5] text-[#4A3B31] hover:bg-[#F5EFE6] transition flex items-center justify-center"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepMonth(1)}
                    aria-label="Mes siguiente"
                    className="min-h-[40px] min-w-[40px] rounded-lg border border-[#E2D6C5] text-[#4A3B31] hover:bg-[#F5EFE6] transition flex items-center justify-center"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEKDAY_HEADERS.map(day => (
                  <div key={day} className="text-[11px] font-semibold text-[#8C7E74] py-1">
                    {day}
                  </div>
                ))}
              </div>

              {/* Calendar Day Cells (44px+ touch targets with daily liquidation totals) */}
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: leadingEmptyCells }).map((_, idx) => (
                  <div key={`empty-${idx}`} className="min-h-[58px] sm:min-h-[64px]" aria-hidden="true" />
                ))}

                {monthDaysData.map(day => {
                  const amount =
                    selectedDriver === 'osvaldo'
                      ? day.osvaldo.totalAmount
                      : selectedDriver === 'simon'
                      ? day.simon.totalAmount
                      : day.combinedAmount;

                  const settled =
                    selectedDriver === 'osvaldo'
                      ? day.osvaldo.isFullySettled
                      : selectedDriver === 'simon'
                      ? day.simon.isFullySettled
                      : day.isCombinedFullySettled;

                  const isSelected = day.dateStr === selectedDate;
                  const isToday = day.dateStr === todayStr;
                  const hasAmount = amount > 0;

                  return (
                    <button
                      key={day.dateStr}
                      type="button"
                      onClick={() => handleSelectCalendarDay(day.dateStr)}
                      className={`min-h-[58px] sm:min-h-[64px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition active:scale-[0.97] ${
                        isSelected
                          ? 'bg-[#1F1814] border-[#1F1814] text-white'
                          : hasAmount && settled
                          ? 'bg-[#F0FAF7] border-[#CBEAE2] text-[#1F1814] hover:border-[#0F766E]'
                          : hasAmount
                          ? 'bg-[#FFFBF4] border-[#EADBC4] text-[#1F1814] hover:border-[#8B6B4F]'
                          : 'bg-[#FAF8F5] border-transparent text-[#9A8C82] hover:border-[#E2D6C5]'
                      } ${isToday && !isSelected ? 'ring-1 ring-[#1F1814]' : ''}`}
                    >
                      <div className="w-full flex items-center justify-between gap-0.5">
                        <span
                          className={`text-xs font-bold tabular-nums leading-none ${
                            isSelected
                              ? 'text-white'
                              : isToday
                              ? 'text-[#1F1814]'
                              : hasAmount
                              ? 'text-[#3C3028]'
                              : 'text-[#9A8C82]'
                          }`}
                        >
                          {day.dayNum}
                        </span>
                        {hasAmount && settled && (
                          <Check
                            className={`w-3 h-3 shrink-0 ${isSelected ? 'text-[#6EE7D8]' : 'text-[#0F766E]'}`}
                          />
                        )}
                      </div>

                      <div className="w-full">
                        {hasAmount ? (
                          <span
                            className={`block text-[10px] sm:text-[11px] font-bold font-mono tabular-nums leading-tight truncate ${
                              isSelected
                                ? 'text-[#F5C77E]'
                                : settled
                                ? 'text-[#0F766E]'
                                : 'text-[#9A3412]'
                            }`}
                          >
                            {formatShortCellMoney(amount)}
                          </span>
                        ) : (
                          <span className="block text-[10px] text-transparent select-none">—</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Clean Month Summary Footer (unboxed typography with hairline divider) */}
              <div className="pt-3 border-t border-[#EFE7DC] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#5A4B40] tabular-nums">
                  <span>
                    Mes: <strong className="text-[#1F1814] font-mono">{formatMoney(monthTotals.total)}</strong>
                  </span>
                  <span className="text-[#C5B9AE]" aria-hidden="true">·</span>
                  <span className="text-[#0F766E]">
                    Liquidado <strong className="font-mono">{formatMoney(monthTotals.settled)}</strong>
                  </span>
                  <span className="text-[#C5B9AE]" aria-hidden="true">·</span>
                  <span className={monthTotals.pending > 0 ? 'text-[#B45309]' : 'text-[#6B5E55]'}>
                    Pendiente <strong className="font-mono">{formatMoney(monthTotals.pending)}</strong>
                  </span>
                </div>
                <span className="text-[#8C7E74] tabular-nums">
                  {monthTotals.daysWithActivity} {monthTotals.daysWithActivity === 1 ? 'día' : 'días'} con reparto
                </span>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
};
