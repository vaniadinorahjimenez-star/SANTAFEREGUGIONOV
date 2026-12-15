import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
  Printer,
  RefreshCw,
  Wifi,
  X,
  MessageCircle,
  MessageSquare,
  AlertTriangle,
  Save,
  CheckCircle2,
  Receipt
} from 'lucide-react';
import {
  BakeryOrder,
  DeliveryClientIssue,
  DeliveryShift,
  DriverCustomer,
  DriverDaySettlement,
  Settings
} from '../../types';
import {
  formatLocalDate,
  getDailyDeliverySheet,
  getTodayString,
  getYesterdayString,
  loadDeliveryRunMeta,
  loadDriverCustomers,
  loadDriverSettlements,
  loadTickets,
  setDriverDaySettlementLocal,
  updateDriverDaySettlementDetailsLocal,
  evaluateDriverShiftMismatch,
  shiftLocalDate,
  getNormalizedDriverCustomerItems,
  resolveDeliveryBreadUnitPrice
} from '../../utils/storage';
import { getMondayOfWeek, MONTH_NAMES_ES, SHORT_DAY_NAMES_ES } from '../../utils/salesAnalyticsUtils';
import {
  printDeliveryClientTicketDirectToPrinter,
  printDriverConsolidatedTicketDirectToPrinter
} from '../../utils/thermalPrinter';
import {
  onCloudSyncUpdated,
  saveDriverSettlementToCloud,
  syncDailyDeliveriesFromCloud
} from '../../services/cloudSyncService';
import {
  onPusherDelta,
  onPusherRefresh,
  onPusherStatusChange,
  getPusherStatus,
  PusherStatusInfo
} from '../../services/pusherService';
import { playBeep, playCashSound } from '../../utils/audio';

interface DriverTotalsSummaryPanelProps {
  driverCustomers: DriverCustomer[];
  orders?: BakeryOrder[];
  settings: Settings;
  activeDate?: string;
}

type PeriodMode = 'semana' | 'dia' | 'mes' | 'rango';

interface ShiftClientSummary {
  clientId?: string;
  clientName: string;
  clientPhone?: string;
  clientAddress?: string;
  shift?: DeliveryShift;
  shiftLabel?: string;
  itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
  clientTotal: number;
  clientPieces: number;
  deliveryNumber?: number;
  deliveryTime?: string;
  previousDeliveryNote?: string;
}

interface ShiftSummaryResult {
  shift: DeliveryShift;
  shiftShortTitle: string; // "MADRUGADA" | "7 A 1:00 PM" | "1 A 10:00 PM"
  shiftFullTitle: string;
  totalAmount: number;
  totalPieces: number;
  clientSummaries: ShiftClientSummary[];
  breadBreakdown: Record<string, number>;
}

interface DaySummaryItem {
  dateStr: string;
  dayNum: number;
  monthShortUpper: string; // e.g. "NOV"
  dateLabelUpper: string; // e.g. "12 NOV"
  weekdayShort: string; // e.g. "Jue"
  shifts: [ShiftSummaryResult, ShiftSummaryResult, ShiftSummaryResult];
  dayTotalAmount: number;
  dayTotalPieces: number;
}

interface TicketModalState {
  driverId: 'osvaldo' | 'simon';
  driverName: string;
  dateStr: string;
  dateLabelUpper: string;
  shift?: DeliveryShift;
  shiftLabel: string;
  totalAmount: number;
  totalPieces: number;
  dayTotalAmount?: number;
  dayTotalPieces?: number;
  shiftExpectedAmounts?: Partial<Record<DeliveryShift, number>>;
  clientSummaries: ShiftClientSummary[];
  breadBreakdown: Record<string, number>;
}

const MONTH_SHORT_ES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

const SHIFT_CONFIGS: Array<{ shift: DeliveryShift; shortTitle: string; fullTitle: string }> = [
  { shift: 'madrugada', shortTitle: 'MADRUGADA', fullTitle: 'Madrugada (Pedidos Madrugada)' },
  { shift: 'manana', shortTitle: '7 A 1:00 PM', fullTitle: 'Mañana (7:00 a 1:00 PM)' },
  { shift: 'tarde', shortTitle: '1 A 10:00 PM', fullTitle: 'Tarde (1:00 a 10:00 PM)' }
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

export const DriverTotalsSummaryPanel: React.FC<DriverTotalsSummaryPanelProps> = ({
  driverCustomers: propDriverCustomers,
  orders = [],
  settings,
  activeDate
}) => {
  const todayStr = getTodayString();
  const yesterdayStr = getYesterdayString();

  // Switch Osvaldo / Simón
  const [selectedDriver, setSelectedDriver] = useState<'osvaldo' | 'simon'>('osvaldo');

  // Filtro de período: toda la semana por defecto, o día, mes, rango personalizado
  const [periodMode, setPeriodMode] = useState<PeriodMode>('semana');
  const [anchorDate, setAnchorDate] = useState<string>(activeDate || todayStr);
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [rangeStart, setRangeStart] = useState<string>(() => formatLocalDate(getMondayOfWeek(todayStr)));
  const [rangeEnd, setRangeEnd] = useState<string>(() => todayStr);
  const [hideEmptyMonthDays, setHideEmptyMonthDays] = useState<boolean>(false);

  // Estado de sincronización en vivo Firebase + Pusher
  const [syncTick, setSyncTick] = useState<number>(0);
  const [isSyncingCloud, setIsSyncingCloud] = useState<boolean>(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>(() =>
    new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [pusherStatus, setPusherStatus] = useState<PusherStatusInfo>(() => getPusherStatus());

  // Modal de Consulta de Ticket
  const [ticketModal, setTicketModal] = useState<TicketModalState | null>(null);

  // Estado de liquidación, comentarios y diferencias por repartidor/turno
  const [settlementRecordsMap, setSettlementRecordsMap] = useState<Record<string, DriverDaySettlement>>(() => {
    const map: Record<string, DriverDaySettlement> = {};
    loadDriverSettlements().forEach(s => {
      if (s?.id) map[s.id] = s;
    });
    return map;
  });

  // Filtro opcional: mostrar solo días con diferencias ("No coincide") o con comentarios
  const [onlyMismatchesOrComments, setOnlyMismatchesOrComments] = useState<boolean>(false);

  // Editor inline de comentario / cuadre por turno (`${dateStr}_${driverId}_${shift}`)
  const [openCommentKey, setOpenCommentKey] = useState<string | null>(null);
  const [inlineDeliveredText, setInlineDeliveredText] = useState<string>('');
  const [inlineHasMismatch, setInlineHasMismatch] = useState<boolean>(false);
  const [inlineCommentText, setInlineCommentText] = useState<string>('');

  const settlementMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    (Object.entries(settlementRecordsMap) as [string, DriverDaySettlement][]).forEach(([id, s]) => {
      map[id] = Boolean(s?.settled);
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

  // Sincronizar fecha ancla si cambia la fecha activa en la hoja superior y el usuario está en modo día
  useEffect(() => {
    if (activeDate && /^\d{4}-\d{2}-\d{2}$/.test(activeDate)) {
      setAnchorDate(activeDate);
    }
  }, [activeDate]);

  // Escuchar en tiempo real: Firebase + Pusher + Storage + eventos locales
  useEffect(() => {
    const triggerRefresh = () => {
      refreshSettlementMap();
      setSyncTick(t => t + 1);
      setLastUpdatedLabel(
        new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    };

    const unsubPusherStatus = onPusherStatusChange((st) => setPusherStatus(st));
    const unsubPusherDelta = onPusherDelta(() => triggerRefresh());
    const unsubPusherRefresh = onPusherRefresh(() => {
      syncDailyDeliveriesFromCloud().then(() => triggerRefresh()).catch(() => {});
    });
    const unsubCloudSync = onCloudSyncUpdated(() => triggerRefresh());

    // Al abrir el resumen de repartidores, jalar inmediatamente de Supabase hojas, choferes y liquidaciones
    syncDailyDeliveriesFromCloud().then(() => triggerRefresh()).catch(() => {});

    window.addEventListener('dailyDeliveryUpdated', triggerRefresh);
    window.addEventListener('driverCustomersUpdated', triggerRefresh);
    window.addEventListener('driverSettlementsUpdated', refreshSettlementMap);
    window.addEventListener('storage', triggerRefresh);

    return () => {
      unsubPusherStatus();
      unsubPusherDelta();
      unsubPusherRefresh();
      unsubCloudSync();
      window.removeEventListener('dailyDeliveryUpdated', triggerRefresh);
      window.removeEventListener('driverCustomersUpdated', triggerRefresh);
      window.removeEventListener('driverSettlementsUpdated', refreshSettlementMap);
      window.removeEventListener('storage', triggerRefresh);
    };
  }, [refreshSettlementMap]);

  const activeClients = useMemo(() => {
    void syncTick;
    const stored = loadDriverCustomers();
    const map = new Map<string, DriverCustomer>();
    stored.forEach(c => {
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
  }, [propDriverCustomers, syncTick]);

  // Lista de fechas según el selector elegido (Semana, Día, Mes, Rango)
  const dateRange = useMemo(() => {
    if (periodMode === 'dia') {
      return [anchorDate];
    }

    if (periodMode === 'semana') {
      const monday = getMondayOfWeek(anchorDate);
      const list: string[] = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        list.push(formatLocalDate(d));
      }
      return list;
    }

    if (periodMode === 'mes') {
      const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
      const mStr = String(selectedMonth + 1).padStart(2, '0');
      const list: string[] = [];
      for (let i = 1; i <= daysInMonth; i++) {
        list.push(`${selectedYear}-${mStr}-${String(i).padStart(2, '0')}`);
      }
      return list;
    }

    // Rango personalizado
    const start = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const end = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
    const list: string[] = [];
    let cursor = start;
    let guard = 0;
    while (cursor <= end && guard < 62) {
      list.push(cursor);
      cursor = shiftLocalDate(cursor, 1);
      guard++;
    }
    return list;
  }, [periodMode, anchorDate, selectedMonth, selectedYear, rangeStart, rangeEnd]);

  // Al cambiar fechas visibles, traer datos frescos de Firestore + Servidor/Pusher en segundo plano
  const handleManualCloudSync = useCallback(async () => {
    setIsSyncingCloud(true);
    try {
      await syncDailyDeliveriesFromCloud(dateRange.slice(0, 14));
      setSyncTick(t => t + 1);
      setLastUpdatedLabel(
        new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    } finally {
      setIsSyncingCloud(false);
    }
  }, [dateRange]);

  useEffect(() => {
    syncDailyDeliveriesFromCloud(dateRange.slice(0, 14)).catch(() => {});
  }, [dateRange]);

  // Calcular resumen exacto de un turno para un chofer en una fecha
  const computeShiftSummary = useCallback(
    (dateStr: string, driverId: 'osvaldo' | 'simon', shiftCfg: typeof SHIFT_CONFIGS[number]): ShiftSummaryResult => {
      const sheet = getDailyDeliverySheet(dateStr, shiftCfg.shift);
      const metaMap = loadDeliveryRunMeta(dateStr, shiftCfg.shift);
      const allTickets = loadTickets();
      const ticketPrefix = `rep_${dateStr}_${shiftCfg.shift}_`;
      const shiftDeliveryTickets = allTickets.filter(
        t => t && t.id && t.id.startsWith(ticketPrefix) && t.driverId === driverId
      );

      let totalAmount = 0;
      let totalPieces = 0;
      const firstSummaries: ShiftClientSummary[] = [];
      const repeatedSummaries: ShiftClientSummary[] = [];
      const breadBreakdown: Record<string, number> = {};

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
          const numA = parseInt(a.replace(prefix, ''), 10) || 0;
          const numB = parseInt(b.replace(prefix, ''), 10) || 0;
          return numA - numB;
        });

        let prevSummaryRef: { pieces: number; amount: number; time: string } | null = null;

        sortedKeys.forEach((key, index) => {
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
          const itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }> = [];
          const seenBreadNames = new Set<string>();

          items.forEach(it => {
            seenBreadNames.add(it.breadName);
            const q = Number(clientQty[it.breadName] || 0);
            if (q > 0) {
              const rawPrice = Number(it.unitPrice || 0);
              const unitPrice =
                rawPrice > 0
                  ? rawPrice
                  : resolveDeliveryBreadUnitPrice(client, it.breadName, items, ticketItemsRef);
              const itemTotal = q * unitPrice;
              runPieces += q;
              runAmount += itemTotal;
              itemsSummary.push({
                name: it.breadName,
                quantity: q,
                unitPrice,
                total: itemTotal
              });
              const bKey = (it.breadName || 'Pan').trim();
              breadBreakdown[bKey] = (breadBreakdown[bKey] || 0) + q;
            }
          });

          // Capturar cualquier otro pan guardado en la hoja (ej. "Dulce" o nombre anterior) resolviendo su precio real
          Object.entries(clientQty).forEach(([bName, qtyVal]) => {
            const q = Number(qtyVal || 0);
            if (q > 0 && !seenBreadNames.has(bName)) {
              const unitPrice = resolveDeliveryBreadUnitPrice(client, bName, items, ticketItemsRef);
              const itemTotal = q * unitPrice;
              runPieces += q;
              runAmount += itemTotal;
              itemsSummary.push({
                name: bName,
                quantity: q,
                unitPrice,
                total: itemTotal
              });
              const bKey = (bName || 'Pan').trim();
              breadBreakdown[bKey] = (breadBreakdown[bKey] || 0) + q;
            }
          });

          if (runPieces > 0) {
            const deliveryNumber = index + 1;
            const meta = metaMap[key];
            const defaultTime =
              shiftCfg.shift === 'madrugada'
                ? '05:30 AM'
                : shiftCfg.shift === 'manana'
                ? '07:00 AM'
                : '01:30 PM';
            const time = meta?.time || defaultTime;

            let previousDeliveryNote: string | undefined;
            if (deliveryNumber > 1 && prevSummaryRef) {
              previousDeliveryNote = `${prevSummaryRef.pieces} pzs a las ${prevSummaryRef.time} ($${prevSummaryRef.amount.toFixed(2)})`;
            }

            prevSummaryRef = { pieces: runPieces, amount: runAmount, time };
            totalPieces += runPieces;
            totalAmount += runAmount;

            const entry: ShiftClientSummary = {
              clientId: client.id,
              clientName: deliveryNumber > 1 ? `${client.name} (Vuelta #${deliveryNumber})` : client.name,
              clientPhone: client.phone,
              clientAddress: client.address,
              shiftLabel: shiftCfg.shortTitle,
              itemsSummary,
              clientTotal: runAmount,
              clientPieces: runPieces,
              deliveryNumber,
              deliveryTime: time,
              previousDeliveryNote
            };

            if (deliveryNumber === 1) {
              firstSummaries.push(entry);
            } else {
              repeatedSummaries.push(entry);
            }
          }
        });
      });

      // Respaldo: recuperar tickets de reparto guardados en Caja si algún cliente no estuvo en activeClients
      const recordedKeys = new Set(
        [...firstSummaries, ...repeatedSummaries].map(s => `${s.clientName}|${s.clientTotal.toFixed(2)}`)
      );
      shiftDeliveryTickets.forEach(t => {
        if (t && t.id) {
          const baseName = (t.customerName || 'Cliente Reparto').trim();
          const sig = `${baseName}|${Number(t.total || 0).toFixed(2)}`;
          const alreadyAdded =
            recordedKeys.has(sig) ||
            [...firstSummaries, ...repeatedSummaries].some(
              s => s.clientId && t.id.includes(s.clientId)
            );
          if (!alreadyAdded && Array.isArray(t.items) && t.items.length > 0) {
            const tPieces = t.items.reduce((acc, it) => acc + Number(it.quantity || 0), 0);
            const tItems = t.items.map(it => {
              const bKey = (it.name || 'Pan').trim();
              breadBreakdown[bKey] = (breadBreakdown[bKey] || 0) + Number(it.quantity || 0);
              return {
                name: it.name,
                quantity: Number(it.quantity || 0),
                unitPrice: Number(it.price || 0),
                total: Number(it.total || 0)
              };
            });
            totalPieces += tPieces;
            totalAmount += Number(t.total || 0);
            firstSummaries.push({
              clientName: baseName,
              shiftLabel: shiftCfg.shortTitle,
              itemsSummary: tItems,
              clientTotal: Number(t.total || 0),
              clientPieces: tPieces,
              deliveryNumber: 1,
              deliveryTime: t.time || ''
            });
          }
        }
      });

      // Incluir también encargos especiales (BakeryOrder) asignados a este repartidor en esta fecha y turno
      orders.forEach(order => {
        if (order.deliveryDate === dateStr && order.assignedDriverId === driverId) {
          if (getOrderShift(order) === shiftCfg.shift) {
            const orderPieces = order.items.reduce((s, it) => s + Number(it.quantity || 0), 0);
            const orderItems = order.items.map(it => {
              const bKey = (it.name || 'Pan').trim();
              breadBreakdown[bKey] = (breadBreakdown[bKey] || 0) + Number(it.quantity || 0);
              return {
                name: it.name,
                quantity: Number(it.quantity || 0),
                unitPrice: Number(it.unitPrice || 0),
                total: Number(it.total || 0)
              };
            });
            totalPieces += orderPieces;
            totalAmount += Number(order.total || 0);
            firstSummaries.push({
              clientName: `${order.customerName} [Encargo #${order.folio}]`,
              itemsSummary: orderItems,
              clientTotal: Number(order.total || 0),
              clientPieces: orderPieces,
              deliveryNumber: 1,
              deliveryTime: order.deliveryTime || ''
            });
          }
        }
      });

      repeatedSummaries.sort((a, b) => (a.deliveryNumber || 1) - (b.deliveryNumber || 1));

      return {
        shift: shiftCfg.shift,
        shiftShortTitle: shiftCfg.shortTitle,
        shiftFullTitle: shiftCfg.fullTitle,
        totalAmount,
        totalPieces,
        clientSummaries: [...firstSummaries, ...repeatedSummaries],
        breadBreakdown
      };
    },
    [activeClients, orders]
  );

  // Construir lista de días con sus 3 turnos para el repartidor activo
  const daysList: DaySummaryItem[] = useMemo(() => {
    // Dependencia explícita de syncTick para refrescar tras actualizaciones en tiempo real
    void syncTick;
    return dateRange.map(dStr => {
      const parts = dStr.split('-');
      const year = parseInt(parts[0], 10);
      const monthIdx = parseInt(parts[1], 10) - 1;
      const dayNum = parseInt(parts[2], 10);
      const d = new Date(year, monthIdx, dayNum, 12, 0, 0);
      const monthShortUpper = MONTH_SHORT_ES[monthIdx] || '';
      const dateLabelUpper = `${dayNum} ${monthShortUpper}`;
      const weekdayShort = SHORT_DAY_NAMES_ES[d.getDay()] || '';

      const sMadrugada = computeShiftSummary(dStr, selectedDriver, SHIFT_CONFIGS[0]);
      const sManana = computeShiftSummary(dStr, selectedDriver, SHIFT_CONFIGS[1]);
      const sTarde = computeShiftSummary(dStr, selectedDriver, SHIFT_CONFIGS[2]);

      const dayTotalAmount = sMadrugada.totalAmount + sManana.totalAmount + sTarde.totalAmount;
      const dayTotalPieces = sMadrugada.totalPieces + sManana.totalPieces + sTarde.totalPieces;

      return {
        dateStr: dStr,
        dayNum,
        monthShortUpper,
        dateLabelUpper,
        weekdayShort,
        shifts: [sMadrugada, sManana, sTarde],
        dayTotalAmount,
        dayTotalPieces
      };
    });
  }, [dateRange, selectedDriver, computeShiftSummary, syncTick]);

  const visibleDays = useMemo(() => {
    let list = daysList;
    if (periodMode === 'mes' && hideEmptyMonthDays) {
      list = list.filter(d => d.dayTotalAmount > 0 || d.dayTotalPieces > 0);
    }
    if (onlyMismatchesOrComments) {
      list = list.filter(d =>
        d.shifts.some(sh => {
          const rec = settlementRecordsMap[`${d.dateStr}_${selectedDriver}_${sh.shift}`];
          const ev = evaluateDriverShiftMismatch(rec, sh.totalAmount);
          return ev.hasMismatch || ev.hasAnyComment;
        })
      );
    }
    return list;
  }, [daysList, periodMode, hideEmptyMonthDays, onlyMismatchesOrComments, settlementRecordsMap, selectedDriver]);

  // Gran Total del período seleccionado (para hacer cuentas con Osvaldo / Simón)
  const periodTotals = useMemo(() => {
    let totalAmount = 0;
    let totalPieces = 0;
    let madrugadaAmount = 0;
    let mananaAmount = 0;
    let tardeAmount = 0;
    let settledAmount = 0;
    let pendingAmount = 0;
    let mismatchShiftsCount = 0;
    let commentedShiftsCount = 0;

    daysList.forEach(d => {
      totalAmount += d.dayTotalAmount;
      totalPieces += d.dayTotalPieces;
      madrugadaAmount += d.shifts[0].totalAmount;
      mananaAmount += d.shifts[1].totalAmount;
      tardeAmount += d.shifts[2].totalAmount;

      d.shifts.forEach(sh => {
        const key = `${d.dateStr}_${selectedDriver}_${sh.shift}`;
        const rec = settlementRecordsMap[key];
        const ev = evaluateDriverShiftMismatch(rec, sh.totalAmount);
        if (ev.hasMismatch) mismatchShiftsCount++;
        if (ev.hasAnyComment) commentedShiftsCount++;

        if (sh.totalAmount <= 0) return;
        const settled = Boolean(settlementMap[key]);
        if (settled) settledAmount += sh.totalAmount;
        else pendingAmount += sh.totalAmount;
      });
    });

    return {
      totalAmount,
      totalPieces,
      madrugadaAmount,
      mananaAmount,
      tardeAmount,
      settledAmount,
      pendingAmount,
      mismatchShiftsCount,
      commentedShiftsCount
    };
  }, [daysList, settlementMap, settlementRecordsMap, selectedDriver]);

  // Etiqueta amigable del rango/período actual
  const periodLabel = useMemo(() => {
    if (periodMode === 'dia') {
      const day = daysList[0];
      return day ? `${day.weekdayShort} ${day.dateLabelUpper}` : anchorDate;
    }
    if (periodMode === 'semana' && daysList.length >= 7) {
      const first = daysList[0];
      const last = daysList[daysList.length - 1];
      return `Semana: ${first.dateLabelUpper} al ${last.dateLabelUpper}`;
    }
    if (periodMode === 'mes') {
      return `${MONTH_NAMES_ES[selectedMonth]} ${selectedYear}`;
    }
    return `Del ${rangeStart} al ${rangeEnd}`;
  }, [periodMode, daysList, anchorDate, selectedMonth, selectedYear, rangeStart, rangeEnd]);

  // Navegar semana o día anterior / siguiente
  const handleStepPeriod = (delta: number) => {
    playBeep(620, 'sine', 0.03);
    if (periodMode === 'dia') {
      setAnchorDate(prev => shiftLocalDate(prev, delta));
    } else if (periodMode === 'semana') {
      setAnchorDate(prev => shiftLocalDate(prev, delta * 7));
    } else if (periodMode === 'mes') {
      const d = new Date(selectedYear, selectedMonth + delta, 1);
      setSelectedMonth(d.getMonth());
      setSelectedYear(d.getFullYear());
    }
  };

  // Abrir Modal para Ver Ticket de un turno específico
  const handleOpenShiftTicket = (day: DaySummaryItem, shiftRes: ShiftSummaryResult) => {
    playBeep(700, 'sine', 0.03);
    setTicketModal({
      driverId: selectedDriver,
      driverName: selectedDriver === 'osvaldo' ? 'Osvaldo' : 'Simón',
      dateStr: day.dateStr,
      dateLabelUpper: day.dateLabelUpper,
      shift: shiftRes.shift,
      shiftLabel: shiftRes.shiftShortTitle,
      totalAmount: shiftRes.totalAmount,
      totalPieces: shiftRes.totalPieces,
      dayTotalAmount: day.dayTotalAmount,
      dayTotalPieces: day.dayTotalPieces,
      clientSummaries: shiftRes.clientSummaries,
      breadBreakdown: shiftRes.breadBreakdown
    });
  };

  // Abrir Modal para Ver Ticket completo del Día (3 turnos juntos)
  const handleOpenFullDayTicket = (day: DaySummaryItem) => {
    playBeep(700, 'sine', 0.03);
    const combinedClients: ShiftClientSummary[] = [];
    const combinedBread: Record<string, number> = {};
    const shiftExpectedAmounts: Partial<Record<DeliveryShift, number>> = {};

    day.shifts.forEach(s => {
      shiftExpectedAmounts[s.shift] = s.totalAmount;
      s.clientSummaries.forEach(cs => {
        combinedClients.push({
          ...cs,
          shift: s.shift,
          clientName: `${cs.clientName} (${s.shiftShortTitle})`
        });
      });
      Object.entries(s.breadBreakdown).forEach(([bName, qty]) => {
        combinedBread[bName] = (combinedBread[bName] || 0) + qty;
      });
    });

    setTicketModal({
      driverId: selectedDriver,
      driverName: selectedDriver === 'osvaldo' ? 'Osvaldo' : 'Simón',
      dateStr: day.dateStr,
      dateLabelUpper: day.dateLabelUpper,
      shiftLabel: 'DÍA COMPLETO (3 TURNOS)',
      totalAmount: day.dayTotalAmount,
      totalPieces: day.dayTotalPieces,
      shiftExpectedAmounts,
      clientSummaries: combinedClients,
      breadBreakdown: combinedBread
    });
  };

  const handlePrintModalTicket = () => {
    if (!ticketModal) return;
    playCashSound();
    printDriverConsolidatedTicketDirectToPrinter(
      ticketModal.driverName,
      ticketModal.dateStr,
      ticketModal.clientSummaries,
      ticketModal.totalAmount,
      ticketModal.totalPieces,
      settings,
      ticketModal.shiftLabel
    );
  };

  const handlePrintSingleClientFromModal = (c: ShiftClientSummary) => {
    if (!ticketModal) return;
    playCashSound();
    printDeliveryClientTicketDirectToPrinter(
      c.clientName,
      ticketModal.driverName,
      ticketModal.dateStr,
      c.itemsSummary,
      c.clientTotal,
      c.clientPieces,
      settings,
      c.shiftLabel || ticketModal.shiftLabel,
      {
        deliveryNumber: c.deliveryNumber,
        deliveryTime: c.deliveryTime,
        previousDeliveryNote: c.previousDeliveryNote
      }
    );
  };

  const handleWhatsAppModalTicket = () => {
    if (!ticketModal) return;
    playBeep(750, 'sine', 0.03);
    const clientBlocks = ticketModal.clientSummaries.map((c, i) => {
      const itemLines = c.itemsSummary
        .map(it => `   • ${it.quantity}x ${it.name} ($${it.unitPrice.toFixed(2)}) = $${it.total.toFixed(2)}`)
        .join('\n');
      return `*${i + 1}. ${c.clientName}*${c.deliveryTime ? ` (${c.deliveryTime})` : ''} — ${c.clientPieces} pzs — *$${c.clientTotal.toFixed(2)}*\n${itemLines}`;
    });
    const extraCommentLines: string[] = [];
    const shiftsForWa = ticketModal.shift
      ? [{ label: ticketModal.shiftLabel, shift: ticketModal.shift, expected: ticketModal.totalAmount }]
      : SHIFT_CONFIGS.map(cfg => ({
          label: cfg.shortTitle,
          shift: cfg.shift,
          expected: ticketModal.shiftExpectedAmounts?.[cfg.shift] ?? 0
        }));

    shiftsForWa.forEach(({ label, shift, expected }) => {
      const rec = settlementRecordsMap[`${ticketModal.dateStr}_${ticketModal.driverId}_${shift}`];
      const ev = evaluateDriverShiftMismatch(rec, expected);
      if (!ev.hasMismatch && !ev.hasAnyComment) return;
      const prefix = ticketModal.shift ? '' : `[${label}] `;
      if (ev.hasMismatch) {
        extraCommentLines.push(
          `🔴 ${prefix}*NO COINCIDE*${
            ev.amountDiff !== null
              ? ` (Real: $${Number(rec?.deliveredAmount || 0).toFixed(2)} · Dif: ${ev.amountDiff > 0 ? '+' : ''}$${ev.amountDiff.toFixed(2)})`
              : ''
          }`
        );
      }
      if (rec?.comment?.trim()) {
        extraCommentLines.push(`💬 ${prefix}*Comentario:* ${rec.comment.trim()}`);
      }
      (Object.values(rec?.clientIssues || {}) as DeliveryClientIssue[]).forEach(ci => {
        const hasAct = ci.actualAmount !== undefined && ci.actualAmount !== null;
        const cDiff = hasAct && ci.expectedAmount !== undefined ? Number(ci.actualAmount) - Number(ci.expectedAmount) : null;
        const cMis = Boolean(ci.mismatch) || (cDiff !== null && Math.abs(cDiff) >= 0.01);
        extraCommentLines.push(
          `${cMis ? '🔴' : '💬'} ${prefix}*${ci.clientName}:* ${ci.comment || 'No coincide'}${
            cDiff !== null ? ` (Real: $${Number(ci.actualAmount).toFixed(2)}, Dif: ${cDiff > 0 ? '+' : ''}$${cDiff.toFixed(2)})` : ''
          }`
        );
      });
    });

    const lines = [
      `*PANADERÍA SANTA FÉ - TICKET COMPLETO DE REPARTO*`,
      `Repartidor: *${ticketModal.driverName}*`,
      `Fecha: *${ticketModal.dateLabelUpper}* (${ticketModal.dateStr})`,
      `Turno: *${ticketModal.shiftLabel}*`,
      `--------------------------------`,
      ...clientBlocks,
      `--------------------------------`,
      `Clientes: *${ticketModal.clientSummaries.length}*`,
      `Total Piezas: *${ticketModal.totalPieces} pzs*`,
      `*TOTAL A ENTREGAR: $${ticketModal.totalAmount.toFixed(2)}*`,
      ...(extraCommentLines.length > 0 ? [`--------------------------------`, ...extraCommentLines] : [])
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(lines)}`, '_blank');
  };

  const handleToggleShiftSettled = (dateStr: string, shift: DeliveryShift) => {
    const key = `${dateStr}_${selectedDriver}_${shift}`;
    const nextSettled = !Boolean(settlementMap[key]);
    if (nextSettled) {
      playCashSound();
    } else {
      playBeep(520, 'sine', 0.03);
    }
    const record = setDriverDaySettlementLocal(dateStr, selectedDriver, shift, nextSettled);
    setSettlementRecordsMap(prev => ({ ...prev, [record.id]: record }));
    saveDriverSettlementToCloud(record).catch(() => {});
  };

  const handleOpenInlineCommentEditor = (dateStr: string, shift: DeliveryShift) => {
    const key = `${dateStr}_${selectedDriver}_${shift}`;
    if (openCommentKey === key) {
      setOpenCommentKey(null);
      return;
    }
    playBeep(660, 'sine', 0.02);
    const existing = settlementRecordsMap[key];
    setOpenCommentKey(key);
    setInlineDeliveredText(
      existing?.deliveredAmount !== undefined && existing?.deliveredAmount !== null
        ? String(existing.deliveredAmount)
        : ''
    );
    setInlineHasMismatch(Boolean(existing?.hasMismatch));
    setInlineCommentText(existing?.comment || '');
  };

  const handleSaveInlineShiftComment = (dateStr: string, shift: DeliveryShift, expectedAmount: number) => {
    const rawDel = inlineDeliveredText.trim();
    const parsedDel = rawDel !== '' ? parseFloat(rawDel) : null;
    const deliveredAmount = parsedDel !== null && Number.isFinite(parsedDel) && parsedDel >= 0 ? parsedDel : null;
    const autoMismatch = deliveredAmount !== null && Math.abs(deliveredAmount - expectedAmount) >= 0.01;
    const finalMismatch = inlineHasMismatch || autoMismatch;

    const record = updateDriverDaySettlementDetailsLocal(dateStr, selectedDriver, shift, {
      hasMismatch: finalMismatch,
      deliveredAmount,
      comment: inlineCommentText.trim()
    });
    setSettlementRecordsMap(prev => ({ ...prev, [record.id]: record }));
    saveDriverSettlementToCloud(record).catch(() => {});
    playBeep(finalMismatch ? 500 : 760, 'sine', 0.04);
    setOpenCommentKey(null);
  };

  // Liquidar o revertir todo el día completo (los 3 turnos en 1 clic)
  const handleToggleFullDaySettled = (day: DaySummaryItem) => {
    const activeShifts = day.shifts.filter(s => s.totalAmount > 0 || s.totalPieces > 0);
    const targetShifts: DeliveryShift[] =
      activeShifts.length > 0
        ? activeShifts.map(s => s.shift)
        : ['madrugada', 'manana', 'tarde'];
    const allSettled = targetShifts.every(sh => Boolean(settlementMap[`${day.dateStr}_${selectedDriver}_${sh}`]));
    const nextSettled = !allSettled;

    if (nextSettled) {
      playCashSound();
    } else {
      playBeep(520, 'sine', 0.03);
    }

    const shiftsToUpdate: DeliveryShift[] = ['madrugada', 'manana', 'tarde'];
    const updatedRecords: Record<string, DriverDaySettlement> = {};
    shiftsToUpdate.forEach(sh => {
      const record = setDriverDaySettlementLocal(day.dateStr, selectedDriver, sh, nextSettled);
      updatedRecords[record.id] = record;
      saveDriverSettlementToCloud(record).catch(() => {});
    });
    setSettlementRecordsMap(prev => ({ ...prev, ...updatedRecords }));
  };

  const isOsvaldo = selectedDriver === 'osvaldo';

  return (
    <section
      id="driver-totals-quick-summary"
      className="bg-white rounded-3xl border-2 border-slate-200 shadow-sm overflow-hidden"
    >
      {/* 1. HEADER + SWITCH OSVALDO / SIMÓN + CONEXIÓN FIREBASE + PUSHER */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center font-black text-lg shadow-xs">
              📊
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black tracking-tight text-white">
                Vista Rápida de Totales (Cuentas de Reparto)
              </h3>
              <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-slate-300 font-semibold">
                <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                  <Wifi className="w-3 h-3" />
                  <span>
                    Firebase + Pusher {pusherStatus.state === 'connected' ? 'En Vivo' : 'Activo'}
                  </span>
                </span>
                <span className="text-slate-500">•</span>
                <span>Act. {lastUpdatedLabel}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* SWITCH OSVALDO / SIMÓN */}
            <div
              role="group"
              aria-label="Seleccionar repartidor"
              className="flex items-center bg-slate-950/80 p-1 rounded-2xl border border-slate-700 gap-1"
            >
              <button
                id="driver-summary-switch-osvaldo"
                type="button"
                onClick={() => {
                  playBeep(680, 'sine', 0.03);
                  setSelectedDriver('osvaldo');
                }}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                  isOsvaldo
                    ? 'bg-amber-500 text-slate-950 shadow-md scale-[1.02]'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                <span>🛵</span>
                <span>OSVALDO</span>
              </button>
              <button
                id="driver-summary-switch-simon"
                type="button"
                onClick={() => {
                  playBeep(680, 'sine', 0.03);
                  setSelectedDriver('simon');
                }}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                  !isOsvaldo
                    ? 'bg-blue-500 text-white shadow-md scale-[1.02]'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                <span>🚴</span>
                <span>SIMÓN</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleManualCloudSync}
              disabled={isSyncingCloud}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-black flex items-center gap-1.5 border border-white/15 transition-all cursor-pointer disabled:opacity-60"
              title="Actualizar totales desde Firebase y Pusher"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sincronizar</span>
            </button>
          </div>
        </div>

        {/* 2. SELECTOR DE PERÍODO Y FECHAS (SEMANA / DÍA / MES / RANGO) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-white/10">
          {/* Tabs de modo */}
          <div className="flex items-center bg-slate-950/60 p-1 rounded-xl gap-1 border border-white/10">
            {[
              { id: 'semana' as PeriodMode, label: 'Toda la Semana' },
              { id: 'dia' as PeriodMode, label: 'Por Día' },
              { id: 'mes' as PeriodMode, label: 'Por Mes' },
              { id: 'rango' as PeriodMode, label: 'Rango Fechas' }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playBeep(600, 'sine', 0.02);
                  setPeriodMode(tab.id);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                  periodMode === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Controles de fecha específicos según el modo */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(periodMode === 'semana' || periodMode === 'dia') && (
              <>
                <button
                  type="button"
                  onClick={() => handleStepPeriod(-1)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  title={periodMode === 'semana' ? 'Semana anterior' : 'Día anterior'}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-1.5 bg-white/10 px-2.5 py-1 rounded-lg border border-white/15">
                  <Calendar className="w-3.5 h-3.5 text-amber-300" />
                  <input
                    type="date"
                    value={anchorDate}
                    onChange={(e) => e.target.value && setAnchorDate(e.target.value)}
                    className="bg-transparent text-white text-xs font-bold focus:outline-none cursor-pointer [color-scheme:dark]"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => handleStepPeriod(1)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  title={periodMode === 'semana' ? 'Semana siguiente' : 'Día siguiente'}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setAnchorDate(todayStr)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-black cursor-pointer transition-all ${
                    anchorDate === todayStr
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {periodMode === 'semana' ? 'Esta Semana' : 'Hoy'}
                </button>

                {periodMode === 'dia' && (
                  <button
                    type="button"
                    onClick={() => setAnchorDate(yesterdayStr)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-black cursor-pointer transition-all ${
                      anchorDate === yesterdayStr
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    Ayer
                  </button>
                )}
              </>
            )}

            {periodMode === 'mes' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleStepPeriod(-1)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="bg-slate-800 border border-white/20 text-white text-xs font-bold rounded-lg px-2.5 py-1.5 focus:outline-none cursor-pointer"
                >
                  {MONTH_NAMES_ES.map((m, idx) => (
                    <option key={m} value={idx}>{m}</option>
                  ))}
                </select>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="bg-slate-800 border border-white/20 text-white text-xs font-bold rounded-lg px-2.5 py-1.5 focus:outline-none cursor-pointer"
                >
                  {[2025, 2026, 2027].map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleStepPeriod(1)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setHideEmptyMonthDays(v => !v)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer border ${
                    hideEmptyMonthDays
                      ? 'bg-amber-400 text-slate-950 border-amber-400'
                      : 'bg-white/10 text-white border-white/15'
                  }`}
                >
                  {hideEmptyMonthDays ? 'Mostrando con venta' : 'Solo días con venta'}
                </button>
              </div>
            )}

            {periodMode === 'rango' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1 bg-white/10 px-2 py-1 rounded-lg border border-white/15">
                  <span className="text-[10px] text-slate-300 font-bold uppercase">De:</span>
                  <input
                    type="date"
                    value={rangeStart}
                    onChange={(e) => e.target.value && setRangeStart(e.target.value)}
                    className="bg-transparent text-white text-xs font-bold focus:outline-none cursor-pointer [color-scheme:dark]"
                  />
                </div>
                <div className="flex items-center gap-1 bg-white/10 px-2 py-1 rounded-lg border border-white/15">
                  <span className="text-[10px] text-slate-300 font-bold uppercase">A:</span>
                  <input
                    type="date"
                    value={rangeEnd}
                    onChange={(e) => e.target.value && setRangeEnd(e.target.value)}
                    className="bg-transparent text-white text-xs font-bold focus:outline-none cursor-pointer [color-scheme:dark]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. TOTAL GENERAL DEL PERÍODO PARA HACER CUENTAS */}
      <div
        className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3 ${
          isOsvaldo
            ? 'bg-amber-50/90 border-amber-200'
            : 'bg-blue-50/90 border-blue-200'
        }`}
      >
        <div>
          <span
            className={`text-[10px] font-black uppercase tracking-wider block ${
              isOsvaldo ? 'text-amber-800' : 'text-blue-800'
            }`}
          >
            {isOsvaldo ? '🛵 CUENTA OSVALDO' : '🚴 CUENTA SIMÓN'} • {periodLabel}
          </span>
          <div className="flex items-baseline gap-2.5 mt-0.5 flex-wrap">
            <span className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-slate-900">
              ${periodTotals.totalAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-xs font-black text-slate-600 tabular-nums">
              ({periodTotals.totalPieces.toLocaleString('es-MX')} pzs)
            </span>
            {periodTotals.totalAmount > 0 && (
              <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                · Liquidado{' '}
                <strong className="text-emerald-700">
                  ${periodTotals.settledAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
                {' · '}Pend.{' '}
                <strong className={periodTotals.pendingAmount > 0 ? 'text-rose-700' : 'text-slate-600'}>
                  ${periodTotals.pendingAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
              </span>
            )}
            <button
              type="button"
              onClick={() => setOnlyMismatchesOrComments(v => !v)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer transition-all border ${
                onlyMismatchesOrComments
                  ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                  : periodTotals.mismatchShiftsCount > 0
                  ? 'bg-rose-100 hover:bg-rose-200 text-rose-800 border-rose-300'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-300'
              }`}
              title="Filtrar solo días/turnos que no coinciden o tienen comentarios"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                {periodTotals.mismatchShiftsCount > 0
                  ? `${periodTotals.mismatchShiftsCount} no coincide${periodTotals.mismatchShiftsCount === 1 ? '' : 'n'}`
                  : 'No coinciden / Comentarios'}
                {periodTotals.commentedShiftsCount > 0 ? ` · ${periodTotals.commentedShiftsCount} com.` : ''}
              </span>
            </button>
          </div>
        </div>

        {/* Totales por turno acumulados en el período */}
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <div className="bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[10px] font-bold text-slate-500 block uppercase">Madrugada</span>
            <strong className="font-mono font-black text-slate-900">
              ${periodTotals.madrugadaAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </strong>
          </div>
          <div className="bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[10px] font-bold text-slate-500 block uppercase">7 a 1:00 PM</span>
            <strong className="font-mono font-black text-slate-900">
              ${periodTotals.mananaAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </strong>
          </div>
          <div className="bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[10px] font-bold text-slate-500 block uppercase">1 a 10:00 PM</span>
            <strong className="font-mono font-black text-slate-900">
              ${periodTotals.tardeAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </strong>
          </div>
          <div className="bg-slate-900 text-white px-3 py-1.5 rounded-xl border border-slate-800 shadow-2xs">
            <span className="text-[10px] font-black text-amber-300 block uppercase">Suma 3 turnos</span>
            <strong className="font-mono font-black text-white">
              ${periodTotals.totalAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </strong>
          </div>
        </div>
      </div>

      {/* 4. LISTA COMPACTA SOLAMENTE DE LOS TOTALES POR DÍA Y TURNO + BOTÓN VER TICKET */}
      <div className="p-3 sm:p-4 bg-slate-50/70 space-y-2.5">
        {visibleDays.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-slate-200 text-xs font-bold text-slate-500">
            {onlyMismatchesOrComments
              ? 'No hay diferencias ("No coincide") ni comentarios registrados en este período.'
              : 'Sin repartos registrados para este período.'}
          </div>
        ) : (
          visibleDays.map(day => {
            const isToday = day.dateStr === todayStr;
            const hasDayActivity = day.dayTotalAmount > 0 || day.dayTotalPieces > 0;
            const activeShiftsForDay = day.shifts.filter(s => s.totalAmount > 0 || s.totalPieces > 0);
            const isDayFullySettled =
              activeShiftsForDay.length > 0 &&
              activeShiftsForDay.every(s => Boolean(settlementMap[`${day.dateStr}_${selectedDriver}_${s.shift}`]));
            const dayPendingAmount = day.shifts.reduce((acc, s) => {
              if (s.totalAmount <= 0) return acc;
              const isSettled = Boolean(settlementMap[`${day.dateStr}_${selectedDriver}_${s.shift}`]);
              return isSettled ? acc : acc + s.totalAmount;
            }, 0);
            const dayHasMismatch = day.shifts.some(s =>
              evaluateDriverShiftMismatch(
                settlementRecordsMap[`${day.dateStr}_${selectedDriver}_${s.shift}`],
                s.totalAmount
              ).hasMismatch
            );

            return (
              <div
                key={day.dateStr}
                className={`bg-white rounded-2xl border overflow-hidden transition-all ${
                  dayHasMismatch
                    ? 'border-rose-400 ring-1 ring-rose-200 shadow-xs'
                    : isToday
                    ? isOsvaldo
                      ? 'border-amber-400 ring-1 ring-amber-200 shadow-xs'
                      : 'border-blue-400 ring-1 ring-blue-200 shadow-xs'
                    : 'border-slate-200'
                }`}
              >
                {/* Cabecera compacta del Día con monto sumado pequeño y liquidación de todo el día */}
                <div className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${
                  dayHasMismatch
                    ? 'bg-rose-50/90 border-rose-200'
                    : 'bg-slate-100/80 border-slate-200'
                }`}>
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <span className={`font-black text-xs sm:text-sm uppercase whitespace-nowrap ${
                      dayHasMismatch ? 'text-rose-900' : 'text-slate-900'
                    }`}>
                      {day.weekdayShort} {day.dateLabelUpper}
                    </span>
                    {isToday && (
                      <span className="bg-emerald-600 text-white text-[9px] font-black uppercase px-1.5 py-0.5 rounded">
                        Hoy
                      </span>
                    )}
                    {dayHasMismatch && (
                      <span className="bg-rose-600 text-white text-[9px] font-black uppercase px-1.5 py-0.5 rounded flex items-center gap-1">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        <span>No coincide</span>
                      </span>
                    )}
                    {hasDayActivity && (
                      <span className="text-[11px] font-bold text-slate-600 font-mono tabular-nums truncate">
                        · Sumado:{' '}
                        <strong className={dayHasMismatch ? 'text-rose-800' : 'text-slate-900'}>
                          ${day.dayTotalAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </strong>
                        <span className="text-slate-500"> ({day.dayTotalPieces} pzs)</span>
                        {!isDayFullySettled && dayPendingAmount < day.dayTotalAmount && dayPendingAmount > 0 && (
                          <span className="text-rose-700 font-bold">
                            {' '}· Restan ${dayPendingAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!hasDayActivity && (
                      <span className="text-xs font-mono tabular-nums text-slate-400 font-bold">
                        $0.00
                      </span>
                    )}
                    {hasDayActivity && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenFullDayTicket(day)}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-950 text-white text-[10px] font-black flex items-center gap-1 cursor-pointer transition-all active:scale-95 whitespace-nowrap"
                          title="Ver ticket consolidado del día completo (3 turnos)"
                        >
                          <Receipt className="w-3 h-3" />
                          <span>Ticket Día</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleFullDaySettled(day)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer active:scale-95 border whitespace-nowrap ${
                            isDayFullySettled
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                              : 'bg-white hover:bg-emerald-50 text-emerald-800 border-emerald-300'
                          }`}
                          title={
                            isDayFullySettled
                              ? 'Revertir liquidación de todo el día'
                              : 'Marcar los 3 turnos del día como liquidados'
                          }
                        >
                          {isDayFullySettled ? '✓ Día liquidado' : 'Liquidar día'}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* 3 Filas limpias: MADRUGADA, 7 A 1:00 PM, 1 A 10:00 PM */}
                <div className="divide-y divide-slate-100">
                  {day.shifts.map(shiftRes => {
                    const hasData = shiftRes.totalAmount > 0 || shiftRes.totalPieces > 0;
                    const rowKey = `${day.dateStr}_${selectedDriver}_${shiftRes.shift}`;
                    const rec = settlementRecordsMap[rowKey];
                    const isShiftSettled = Boolean(rec?.settled);
                    const shiftEval = evaluateDriverShiftMismatch(rec, shiftRes.totalAmount);
                    const isEditorOpen = openCommentKey === rowKey;
                    const shiftComment = rec?.comment?.trim() || '';
                    const clientIssuesList: DeliveryClientIssue[] = Object.values(rec?.clientIssues || {}) as DeliveryClientIssue[];

                    return (
                      <div
                        key={`${day.dateStr}_${shiftRes.shift}`}
                        className={`transition-colors ${
                          shiftEval.hasMismatch
                            ? 'bg-rose-50/90 border-l-4 border-l-rose-600'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                shiftEval.hasMismatch
                                  ? 'bg-rose-600'
                                  : hasData
                                  ? isOsvaldo
                                    ? 'bg-amber-500'
                                    : 'bg-blue-600'
                                  : 'bg-slate-300'
                              }`}
                            />
                            <span className={`text-xs sm:text-sm font-black tracking-tight truncate ${
                              shiftEval.hasMismatch ? 'text-rose-900' : 'text-slate-800'
                            }`}>
                              {day.dateLabelUpper} {shiftRes.shiftShortTitle}
                            </span>
                            {shiftEval.hasMismatch && (
                              <span className="bg-rose-600 text-white text-[9.5px] font-black px-1.5 py-0.5 rounded uppercase">
                                NO COINCIDE
                                {shiftEval.amountDiff !== null
                                  ? ` (${shiftEval.amountDiff > 0 ? '+' : ''}$${shiftEval.amountDiff.toFixed(2)})`
                                  : ''}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap">
                            <div className="text-right">
                              <span
                                className={`text-sm sm:text-base font-black font-mono tabular-nums ${
                                  shiftEval.hasMismatch
                                    ? 'text-rose-700'
                                    : hasData
                                    ? 'text-slate-900'
                                    : 'text-slate-400'
                                }`}
                              >
                                ${shiftRes.totalAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                              {rec?.deliveredAmount !== undefined && rec?.deliveredAmount !== null && (
                                <span className={`block text-[10px] font-mono font-bold leading-none ${
                                  shiftEval.hasAmountMismatch ? 'text-rose-700' : 'text-emerald-700'
                                }`}>
                                  Real: ${Number(rec.deliveredAmount).toFixed(2)}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleOpenInlineCommentEditor(day.dateStr, shiftRes.shift)}
                              className={`px-2 py-1 rounded-lg text-[10.5px] font-black flex items-center gap-1 transition-all cursor-pointer active:scale-95 border ${
                                shiftEval.hasMismatch
                                  ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700 shadow-2xs'
                                  : shiftEval.hasAnyComment
                                  ? 'bg-amber-100 hover:bg-amber-200 text-amber-950 border-amber-300'
                                  : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-300'
                              }`}
                              title="Agregar comentario o marcar si no coincide"
                            >
                              {shiftEval.hasMismatch ? (
                                <AlertTriangle className="w-3 h-3" />
                              ) : (
                                <MessageSquare className="w-3 h-3" />
                              )}
                              <span className="hidden sm:inline">
                                {shiftEval.hasMismatch ? 'Diferencia' : shiftEval.hasAnyComment ? 'Comentario' : 'Comentar'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenShiftTicket(day, shiftRes)}
                              disabled={!hasData}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all ${
                                hasData
                                  ? isOsvaldo
                                    ? 'bg-amber-100 hover:bg-amber-500 text-amber-950 hover:text-slate-950 border border-amber-300 cursor-pointer active:scale-95'
                                    : 'bg-blue-100 hover:bg-blue-600 text-blue-950 hover:text-white border border-blue-300 cursor-pointer active:scale-95'
                                  : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                              }`}
                            >
                              <Eye className="w-3 h-3" />
                              <span>Ver Ticket</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleShiftSettled(day.dateStr, shiftRes.shift)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer active:scale-95 border whitespace-nowrap ${
                                isShiftSettled
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                                  : 'bg-white hover:bg-amber-50 text-slate-600 border-slate-300'
                              }`}
                              title={
                                isShiftSettled
                                  ? `Marcar ${shiftRes.shiftShortTitle} como aún no liquidado`
                                  : `Marcar ${shiftRes.shiftShortTitle} como liquidado`
                              }
                            >
                              {isShiftSettled ? '✓ Liquidado' : 'Aún no'}
                            </button>
                          </div>
                        </div>

                        {/* Bloque visible en ROJO junto con los comentarios del turno y clientes */}
                        {(shiftEval.hasMismatch || shiftComment.length > 0 || clientIssuesList.length > 0) && !isEditorOpen && (
                          <div
                            onClick={() => handleOpenInlineCommentEditor(day.dateStr, shiftRes.shift)}
                            className={`mx-3.5 mb-2 px-2.5 py-1.5 rounded-xl border text-[11px] space-y-1 cursor-pointer ${
                              shiftEval.hasMismatch
                                ? 'bg-rose-100/90 border-rose-300 text-rose-950'
                                : 'bg-amber-50/90 border-amber-200 text-amber-950'
                            }`}
                          >
                            {shiftComment && (
                              <div className="flex items-start gap-1.5 font-semibold">
                                <span className="shrink-0">{shiftEval.hasMismatch ? '🔴' : '💬'}</span>
                                <span>{shiftComment}</span>
                              </div>
                            )}
                            {!shiftComment && shiftEval.hasMismatch && clientIssuesList.length === 0 && (
                              <div className="flex items-center gap-1.5 font-bold text-rose-800">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>Marcado que no coincide — toca para agregar un comentario explicando la diferencia.</span>
                              </div>
                            )}
                            {clientIssuesList.map(ci => {
                              const hasAct = ci.actualAmount !== undefined && ci.actualAmount !== null;
                              const cDiff = hasAct && ci.expectedAmount !== undefined ? Number(ci.actualAmount) - Number(ci.expectedAmount) : null;
                              const cMismatch = Boolean(ci.mismatch) || (cDiff !== null && Math.abs(cDiff) >= 0.01);
                              return (
                                <div
                                  key={ci.runKey}
                                  className={`flex flex-wrap items-center justify-between gap-1 text-[10.5px] ${
                                    cMismatch ? 'text-rose-900 font-bold' : 'text-slate-700 font-medium'
                                  }`}
                                >
                                  <span>
                                    {cMismatch ? '🔴' : '💬'} <strong>{ci.clientName}:</strong>{' '}
                                    {ci.comment || 'No coincide'}
                                  </span>
                                  {cDiff !== null && (
                                    <span className="font-mono font-black text-rose-800">
                                      Real ${Number(ci.actualAmount).toFixed(2)} ({cDiff > 0 ? '+' : ''}${cDiff.toFixed(2)})
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Editor Inline rápido de Comentario y Cuadre */}
                        {isEditorOpen && (
                          <div className="mx-3.5 mb-2.5 p-3 rounded-xl bg-white border-2 border-rose-300 shadow-xs space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-black text-slate-900">
                                Comentario y Cuadre · {day.dateLabelUpper} {shiftRes.shiftShortTitle}
                              </span>
                              <button
                                type="button"
                                onClick={() => setInlineHasMismatch(v => !v)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer border ${
                                  inlineHasMismatch
                                    ? 'bg-rose-600 text-white border-rose-700'
                                    : 'bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 border-slate-300'
                                }`}
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>{inlineHasMismatch ? 'NO COINCIDE (Rojo)' : 'Marcar No Coincide'}</span>
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 flex-1 min-w-[180px]">
                                <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap">Real entregado $:</span>
                                <input
                                  type="number"
                                  step="0.50"
                                  min="0"
                                  placeholder={shiftRes.totalAmount.toFixed(2)}
                                  value={inlineDeliveredText}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setInlineDeliveredText(val);
                                    const parsed = parseFloat(val);
                                    if (val.trim() !== '' && Number.isFinite(parsed)) {
                                      setInlineHasMismatch(Math.abs(parsed - shiftRes.totalAmount) >= 0.01);
                                    }
                                  }}
                                  className="w-full bg-transparent text-xs font-mono font-black text-slate-900 focus:outline-none"
                                />
                                {shiftRes.totalAmount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInlineDeliveredText(shiftRes.totalAmount.toFixed(2));
                                      setInlineHasMismatch(false);
                                    }}
                                    className="text-[10px] font-black text-emerald-700 hover:bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 cursor-pointer shrink-0"
                                  >
                                    Exacto
                                  </button>
                                )}
                              </div>

                              {inlineDeliveredText.trim() !== '' && Number.isFinite(parseFloat(inlineDeliveredText)) && (
                                <span className={`px-2.5 py-1.5 rounded-lg font-mono font-black text-xs border ${
                                  Math.abs(parseFloat(inlineDeliveredText) - shiftRes.totalAmount) >= 0.01
                                    ? 'bg-rose-600 text-white border-rose-700'
                                    : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                }`}>
                                  {Math.abs(parseFloat(inlineDeliveredText) - shiftRes.totalAmount) >= 0.01
                                    ? `NO COINCIDE: ${parseFloat(inlineDeliveredText) - shiftRes.totalAmount > 0 ? '+' : ''}$${(parseFloat(inlineDeliveredText) - shiftRes.totalAmount).toFixed(2)}`
                                    : '✓ Coincide exacto'}
                                </span>
                              )}
                            </div>

                            <textarea
                              rows={2}
                              placeholder="Escribe el comentario (ej. faltó dinero de cliente X, devolvió 5 piezas, pendiente por aclarar...)"
                              value={inlineCommentText}
                              onChange={(e) => setInlineCommentText(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                            />

                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setOpenCommentKey(null)}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveInlineShiftComment(day.dateStr, shiftRes.shift, shiftRes.totalAmount)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-black text-white flex items-center gap-1 cursor-pointer active:scale-95 ${
                                  inlineHasMismatch ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-black'
                                }`}
                              >
                                <Save className="w-3.5 h-3.5" />
                                <span>Guardar</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Fila resumen compacta con la suma de los 3 turnos de entrega del día */}
                  {hasDayActivity && (
                    <div className="px-3.5 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[11px] sm:text-xs font-black uppercase tracking-tight text-slate-700 truncate">
                          Total 3 turnos ({day.dateLabelUpper})
                        </span>
                        <span className="text-[11px] font-mono tabular-nums font-bold text-slate-500 shrink-0">
                          {day.dayTotalPieces} pzs
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!isDayFullySettled && dayPendingAmount < day.dayTotalAmount && dayPendingAmount > 0 && (
                          <span className="text-[10.5px] font-mono tabular-nums font-bold text-rose-700">
                            Pend. ${dayPendingAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        )}
                        <span className={`text-sm sm:text-base font-black font-mono tabular-nums ${
                          dayHasMismatch ? 'text-rose-700' : 'text-emerald-700'
                        }`}>
                          ${day.dayTotalAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 5. MODAL PARA CONSULTAR TICKETS COMPLETOS CON EL DETALLE DE LOS CLIENTES */}
      {ticketModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in"
          onClick={() => setTicketModal(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <span className="font-black text-xs sm:text-sm block truncate">
                    Ticket Completo • {ticketModal.driverName} • {ticketModal.dateLabelUpper}
                  </span>
                  <span className="text-[11px] font-bold text-amber-300 block truncate">
                    {ticketModal.shiftLabel} ({ticketModal.clientSummaries.length} clientes • {ticketModal.totalPieces} pzs • ${ticketModal.totalAmount.toFixed(2)})
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTicketModal(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Ticket Completo con Detalle de Clientes */}
            <div className="p-3 sm:p-5 overflow-y-auto bg-slate-100 space-y-3">
              <div
                className="bg-white w-full p-4 sm:p-5 rounded-2xl border border-slate-300 shadow-sm text-black"
                style={{
                  fontFamily: "'Arial', 'Helvetica Neue', Helvetica, sans-serif",
                  fontVariantNumeric: 'tabular-nums'
                }}
              >
                {/* Encabezado del Ticket */}
                <div className="text-center border-b-2 border-dashed border-black pb-3 mb-3">
                  <div className="text-base font-black uppercase">
                    {settings.bakeryName || 'Panadería Santa Fé'}
                  </div>
                  <div className="text-xs font-bold text-slate-700 mt-0.5">
                    CONSOLIDADO DE REPARTO • TICKET COMPLETO
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs font-black">
                    <span className="bg-slate-900 text-white px-2.5 py-0.5 rounded-md">
                      REPARTIDOR: {ticketModal.driverName.toUpperCase()}
                    </span>
                    <span className="bg-amber-100 text-amber-950 border border-amber-300 px-2.5 py-0.5 rounded-md">
                      {ticketModal.dateLabelUpper} ({ticketModal.dateStr})
                    </span>
                    <span className="bg-slate-100 text-slate-900 border border-slate-300 px-2.5 py-0.5 rounded-md">
                      {ticketModal.shiftLabel}
                    </span>
                  </div>
                </div>

                {/* Detalle Completo Cliente por Cliente */}
                <div className="space-y-2.5 border-b-2 border-dashed border-black pb-3 mb-3">
                  <div className="flex items-center justify-between text-xs font-black uppercase text-slate-900">
                    <span>Detalle por Cliente ({ticketModal.clientSummaries.length})</span>
                    <span>{ticketModal.totalPieces} pzs totales</span>
                  </div>

                  {ticketModal.clientSummaries.length === 0 ? (
                    <div className="text-xs text-center py-4 font-bold text-slate-500">
                      Sin entregas registradas en este turno.
                    </div>
                  ) : (
                    ticketModal.clientSummaries.map((c, idx) => {
                      const rowShift = c.shift || ticketModal.shift;
                      const shiftRec = rowShift
                        ? settlementRecordsMap[`${ticketModal.dateStr}_${ticketModal.driverId}_${rowShift}`]
                        : undefined;
                      const matchedIssue = shiftRec?.clientIssues
                        ? (Object.values(shiftRec.clientIssues) as DeliveryClientIssue[]).find(ci => {
                            if (c.clientId && ci.clientId === c.clientId) return true;
                            const baseName = c.clientName.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
                            return ci.clientName.trim().toLowerCase() === baseName;
                          })
                        : undefined;
                      const issueHasAct = matchedIssue?.actualAmount !== undefined && matchedIssue?.actualAmount !== null;
                      const issueDiff =
                        issueHasAct && matchedIssue?.expectedAmount !== undefined
                          ? Number(matchedIssue.actualAmount) - Number(matchedIssue.expectedAmount)
                          : null;
                      const isClientMismatch = Boolean(
                        matchedIssue && (matchedIssue.mismatch || (issueDiff !== null && Math.abs(issueDiff) >= 0.01))
                      );

                      return (
                      <div
                        key={idx}
                        className={`rounded-xl border overflow-hidden ${
                          isClientMismatch
                            ? 'border-rose-400 bg-rose-50/80 ring-1 ring-rose-200'
                            : 'border-slate-300 bg-slate-50/70'
                        }`}
                      >
                        {/* Cabecera del Cliente */}
                        <div className={`px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${
                          isClientMismatch
                            ? 'bg-rose-100/90 border-rose-300'
                            : 'bg-slate-200/70 border-slate-300'
                        }`}>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`text-xs sm:text-sm font-black ${
                                isClientMismatch ? 'text-rose-950' : 'text-slate-950'
                              }`}>
                                #{idx + 1} {c.clientName}
                              </span>
                              {isClientMismatch && (
                                <span className="text-[10px] font-black bg-rose-600 text-white px-1.5 py-0.5 rounded uppercase">
                                  NO COINCIDE
                                  {issueDiff !== null
                                    ? ` (${issueDiff > 0 ? '+' : ''}$${issueDiff.toFixed(2)})`
                                    : ''}
                                </span>
                              )}
                              {c.deliveryTime && (
                                <span className="text-[10px] font-bold bg-white text-slate-700 px-1.5 py-0.5 rounded border border-slate-300">
                                  🕒 {c.deliveryTime}
                                </span>
                              )}
                              {c.shiftLabel && ticketModal.shiftLabel.includes('DÍA COMPLETO') && (
                                <span className="text-[10px] font-black bg-slate-800 text-white px-1.5 py-0.5 rounded">
                                  {c.shiftLabel}
                                </span>
                              )}
                            </div>
                            {(c.clientAddress || c.clientPhone) && (
                              <div className="text-[11px] font-semibold text-slate-600 flex flex-wrap gap-x-3 mt-0.5">
                                {c.clientAddress && <span>📍 {c.clientAddress}</span>}
                                {c.clientPhone && <span>📞 {c.clientPhone}</span>}
                              </div>
                            )}
                            {c.previousDeliveryNote && (
                              <div className="text-[10.5px] font-bold text-amber-800 mt-0.5">
                                ⚠️ Entrega previa: {c.previousDeliveryNote}
                              </div>
                            )}
                            {matchedIssue && (matchedIssue.comment || isClientMismatch) && (
                              <div className={`text-[11px] font-bold mt-1 px-2 py-0.5 rounded inline-flex items-center gap-1 ${
                                isClientMismatch
                                  ? 'bg-rose-200/80 text-rose-950'
                                  : 'bg-amber-100 text-amber-950'
                              }`}>
                                <span>{isClientMismatch ? '🔴' : '💬'}</span>
                                <span>{matchedIssue.comment || 'Marcado que no coincide'}</span>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <span className="text-[10px] font-bold text-slate-600 block">
                                {c.clientPieces} pzs
                              </span>
                              <span className={`text-sm font-black ${
                                isClientMismatch ? 'text-rose-700' : 'text-slate-950'
                              }`}>
                                ${c.clientTotal.toFixed(2)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handlePrintSingleClientFromModal(c)}
                              className="px-2 py-1 rounded-lg bg-white hover:bg-slate-900 text-slate-800 hover:text-white border border-slate-300 text-[10px] font-black flex items-center gap-1 cursor-pointer transition-colors"
                              title={`Imprimir ticket individual de ${c.clientName}`}
                            >
                              <Printer className="w-3 h-3" />
                              <span className="hidden sm:inline">Ticket</span>
                            </button>
                          </div>
                        </div>

                        {/* Tabla Producto por Producto del Cliente */}
                        <div className="px-3 py-2 bg-white">
                          <table className="w-full text-[11px] sm:text-xs">
                            <thead>
                              <tr className="text-[10px] uppercase text-slate-500 font-black border-b border-slate-200">
                                <th className="py-1 text-left w-14">Cant.</th>
                                <th className="py-1 text-left">Pan / Producto</th>
                                <th className="py-1 text-right w-20">P. Unit.</th>
                                <th className="py-1 text-right w-20">Importe</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {c.itemsSummary.map((it, iIdx) => (
                                <tr key={iIdx} className="font-bold text-slate-900">
                                  <td className="py-1 pr-2 font-black">{it.quantity}</td>
                                  <td className="py-1 pr-2">{it.name}</td>
                                  <td className="py-1 text-right text-slate-600">
                                    ${it.unitPrice.toFixed(2)}
                                  </td>
                                  <td className="py-1 text-right font-black">
                                    ${it.total.toFixed(2)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                      );
                    })
                  )}
                </div>

                {/* Desglose total de piezas por pan */}
                {Object.keys(ticketModal.breadBreakdown).length > 0 && (
                  <div className="bg-slate-100 border border-black rounded-xl p-3 mb-3">
                    <div className="text-xs font-black text-center border-b border-dashed border-black pb-1.5 mb-2 uppercase">
                      Resumen Total de Piezas por Pan
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
                      {Object.entries(ticketModal.breadBreakdown).map(([bName, qty]) => (
                        <div key={bName} className="flex justify-between text-xs font-bold border-b border-dotted border-slate-300 py-0.5">
                          <span>• {bName}</span>
                          <span className="font-black">{qty} pzs</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Total Final */}
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-xs font-bold">
                    <span>TOTAL CLIENTES SURTIDOS:</span>
                    <span>{ticketModal.clientSummaries.length} clientes</span>
                  </div>
                  <div className="flex justify-between text-xs font-bold">
                    <span>TOTAL PIEZAS:</span>
                    <span>{ticketModal.totalPieces} pzs</span>
                  </div>
                  <div className="flex justify-between text-lg font-black border-t-2 border-dashed border-black pt-2 mt-1">
                    <span>TOTAL A ENTREGAR:</span>
                    <span>${ticketModal.totalAmount.toFixed(2)}</span>
                  </div>
                  {ticketModal.dayTotalAmount !== undefined &&
                    !ticketModal.shiftLabel.includes('DÍA COMPLETO') &&
                    ticketModal.dayTotalAmount > ticketModal.totalAmount && (
                      <div className="flex justify-between text-[11px] font-bold text-slate-600 pt-1">
                        <span>Total sumado del día (3 turnos · {ticketModal.dayTotalPieces} pzs):</span>
                        <span className="font-black text-slate-900 font-mono">
                          ${ticketModal.dayTotalAmount.toFixed(2)}
                        </span>
                      </div>
                    )}
                </div>
                {/* Comentarios y Diferencias en el Ticket Completo */}
                {(() => {
                  const relevantSettlements = ticketModal.shift
                    ? [
                        {
                          label: ticketModal.shiftLabel,
                          rec: settlementRecordsMap[`${ticketModal.dateStr}_${ticketModal.driverId}_${ticketModal.shift}`],
                          expected: ticketModal.totalAmount
                        }
                      ]
                    : SHIFT_CONFIGS.map(cfg => ({
                        label: cfg.shortTitle,
                        rec: settlementRecordsMap[`${ticketModal.dateStr}_${ticketModal.driverId}_${cfg.shift}`],
                        expected: ticketModal.shiftExpectedAmounts?.[cfg.shift] ?? 0
                      }));

                  const entriesWithNotes = relevantSettlements.filter(({ rec, expected }) => {
                    if (!rec) return false;
                    const ev = evaluateDriverShiftMismatch(rec, expected);
                    return ev.hasMismatch || ev.hasAnyComment;
                  });

                  if (entriesWithNotes.length === 0) return null;

                  return (
                    <div className="mt-3 pt-2 border-t-2 border-dashed border-rose-400 space-y-2">
                      <div className="text-xs font-black uppercase text-rose-800 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Comentarios y Diferencias</span>
                      </div>
                      {entriesWithNotes.map(({ label, rec, expected }, idx) => {
                        const ev = evaluateDriverShiftMismatch(rec, expected);
                        const issues: DeliveryClientIssue[] = Object.values(rec?.clientIssues || {}) as DeliveryClientIssue[];
                        return (
                          <div
                            key={idx}
                            className={`rounded-xl p-2.5 border text-xs space-y-1 ${
                              ev.hasMismatch
                                ? 'bg-rose-50 border-rose-300 text-rose-950'
                                : 'bg-amber-50 border-amber-200 text-amber-950'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 font-black">
                              <span>{label}</span>
                              {ev.hasMismatch && (
                                <span className="bg-rose-600 text-white text-[10px] px-1.5 py-0.5 rounded uppercase">
                                  NO COINCIDE
                                  {ev.amountDiff !== null
                                    ? ` (${ev.amountDiff > 0 ? '+' : ''}$${ev.amountDiff.toFixed(2)})`
                                    : ''}
                                </span>
                              )}
                            </div>
                            {rec?.comment?.trim() && (
                              <p className="font-semibold">💬 {rec.comment.trim()}</p>
                            )}
                            {issues.map(ci => (
                              <div key={ci.runKey} className={ci.mismatch ? 'text-rose-800 font-bold' : 'text-slate-700'}>
                                {ci.mismatch ? '🔴' : '💬'} <strong>{ci.clientName}:</strong> {ci.comment || 'No coincide'}
                              </div>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Acciones */}
            <div className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handlePrintModalTicket}
                className="flex-1 bg-slate-900 hover:bg-black text-white font-black py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Consolidado</span>
              </button>
              <button
                type="button"
                onClick={handleWhatsAppModalTicket}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-black py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => setTicketModal(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 px-3 rounded-xl text-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
