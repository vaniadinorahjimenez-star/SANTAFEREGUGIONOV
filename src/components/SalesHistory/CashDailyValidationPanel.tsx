import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  MessageCircle,
  MessageSquare,
  Receipt,
  RefreshCw,
  Save,
  Trash2,
  X
} from 'lucide-react';
import {
  BranchId,
  CashDayAuditRecord,
  CashOutflowItem,
  SaleTicket,
  ShiftCutRecord
} from '../../types';
import {
  deleteShiftCutLocal,
  formatLocalDate,
  getDeletedShiftCutIds,
  getTodayString,
  getYesterdayString,
  loadCashDayAudits,
  mergeCashDayAudits,
  saveCashDayAudits,
  shiftLocalDate,
  upsertCashDayAuditLocal
} from '../../utils/storage';
import {
  extractTicketDate,
  getMondayOfWeek,
  isDeliveryTicket,
  MONTH_NAMES_ES,
  SHORT_DAY_NAMES_ES
} from '../../utils/salesAnalyticsUtils';
import {
  deleteShiftCutFromSupabase,
  fetchCashDayAuditsFromSupabase,
  fetchHistoryMonthDataset,
  HistoryMonthDataset,
  saveCashDayAuditToSupabase,
  subscribeToSupabaseCashDayAudits
} from '../../services/supabase';
import { playBeep, playCashSound } from '../../utils/audio';

type ValidationPeriodMode = 'dia' | 'semana' | 'mes' | 'rango';

interface CashDailyValidationPanelProps {
  tickets: SaleTicket[];
  shiftCuts: ShiftCutRecord[];
  outflows: CashOutflowItem[];
  branchScope: 'todas' | 'zakia' | 'refugio';
  selectedDate: string;
  viewYear: number;
  viewMonthIdx: number;
  onSelectDate?: (dateStr: string) => void;
  onPreviewShiftCut?: (cut: ShiftCutRecord) => void;
  onDeleteShiftCut?: (cut: ShiftCutRecord) => void | Promise<void>;
}

interface NormalizedDayOutflow {
  id: string;
  date: string;
  branch: BranchId;
  concept: string;
  recipient?: string;
  amount: number;
  time?: string;
}

interface CashDayRow {
  dateStr: string;
  dayNum: number;
  dateLabelShort: string; // e.g. "11 dic"
  dateLabelUpper: string; // e.g. "11 DIC"
  weekdayShort: string; // e.g. "Vie"
  branch: BranchId;
  branchName: string;
  tarjeta: number;
  efectivoVentasBruto: number;
  salidas: number;
  outflowItems: NormalizedDayOutflow[];
  efectivoRealRegistrado: number; // efectivoVentasBruto - salidas
  efectivoContadoCortes: number;
  efectivoContado: number; // manual override if present, else efectivoContadoCortes
  hasCountedCash: boolean;
  isCountedManualOverride: boolean;
  total: number; // tarjeta + efectivoVentasBruto (= tarjeta + efectivoRealRegistrado + salidas)
  diferencia: number; // efectivoContado - efectivoRealRegistrado (0 when !hasCountedCash)
  ticketsCount: number;
  cuts: ShiftCutRecord[];
  cutNotes: string[];
  hasActivity: boolean;
}

const SHORT_MONTHS_LOWER = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const SHORT_MONTHS_UPPER = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function formatMoney(amount: number): string {
  const r = round2(amount);
  const hasCents = Math.abs(r - Math.round(r)) > 0.001;
  return `$${r.toLocaleString('es-MX', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0
  })}`;
}

function formatPlainNumber(amount: number): string {
  const r = round2(amount);
  const hasCents = Math.abs(r - Math.round(r)) > 0.001;
  return r.toLocaleString('es-MX', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0
  });
}

function extractOutflowDate(item: CashOutflowItem, fallbackDate?: string): string {
  if (item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date.trim())) {
    return item.date.trim();
  }
  if (item.createdAt) {
    const parsed = new Date(item.createdAt);
    if (!isNaN(parsed.getTime())) return formatLocalDate(parsed);
    const iso = item.createdAt.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  }
  if (fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate.trim())) {
    return fallbackDate.trim();
  }
  return getTodayString();
}

function getCutCountedCash(cut: ShiftCutRecord): number {
  if (cut.actualInBag !== undefined && cut.actualInBag !== null) {
    return Number(cut.actualInBag) || 0;
  }
  if (cut.cashToDeliver !== undefined && cut.cashToDeliver !== null) {
    return Number(cut.cashToDeliver) || 0;
  }
  if (cut.actualCashInDrawer !== undefined && cut.actualCashInDrawer !== null) {
    const nextFund = Number(cut.nextShiftCash ?? cut.initialCash ?? 0) || 0;
    return Math.max(0, Number(cut.actualCashInDrawer) - nextFund);
  }
  return 0;
}

function getShortShiftLabel(shiftName?: string): string {
  const low = (shiftName || '').toLowerCase();
  if (low.includes('1') || low.includes('mañana') || low.includes('matutino')) return 'T1';
  if (low.includes('2') || low.includes('tarde') || low.includes('vespertino')) return 'T2';
  return 'Corte';
}

function buildDayTextLines(row: CashDayRow, audit?: CashDayAuditRecord): string[] {
  const lines: string[] = [
    row.branchName,
    `${row.dateLabelShort} (${row.weekdayShort})`,
    `${formatPlainNumber(row.tarjeta)} tarjeta`,
    `${formatPlainNumber(row.efectivoRealRegistrado)} efectivo real registrado`,
    row.hasCountedCash
      ? `${formatPlainNumber(row.efectivoContado)} efectivo contado`
      : `Sin corte (efectivo contado pendiente)`,
    `${formatPlainNumber(row.salidas)} salidas`,
    `Total ${formatPlainNumber(row.total)}`
  ];

  if (row.hasCountedCash) {
    if (row.diferencia < -0.009) {
      lines.push(`Faltó ${formatPlainNumber(Math.abs(row.diferencia))}`);
    } else if (row.diferencia > 0.009) {
      lines.push(`Sobró ${formatPlainNumber(row.diferencia)}`);
    } else {
      lines.push(`Cuadró exacto (0)`);
    }
  }

  if (audit?.comment?.trim()) {
    lines.push(`Comentario: ${audit.comment.trim()}`);
  }
  return lines;
}

export const CashDailyValidationPanel: React.FC<CashDailyValidationPanelProps> = ({
  tickets,
  shiftCuts,
  outflows,
  branchScope,
  selectedDate,
  viewYear,
  viewMonthIdx,
  onSelectDate,
  onPreviewShiftCut,
  onDeleteShiftCut
}) => {
  const todayStr = getTodayString();
  const yesterdayStr = getYesterdayString();

  // Sucursal activa en el panel (Refugio / Zakia)
  const [selectedBranch, setSelectedBranch] = useState<BranchId>(() =>
    branchScope === 'zakia' ? 'zakia' : 'refugio'
  );

  useEffect(() => {
    if (branchScope === 'refugio' || branchScope === 'zakia') {
      setSelectedBranch(branchScope);
    }
  }, [branchScope]);

  // Selector de período igual que en Reparto (Por Día / Toda la Semana / Por Mes / Rango Fechas)
  const [periodMode, setPeriodMode] = useState<ValidationPeriodMode>('mes');
  const [anchorDate, setAnchorDate] = useState<string>(selectedDate || todayStr);
  const [selectedMonth, setSelectedMonth] = useState<number>(viewMonthIdx);
  const [selectedYear, setSelectedYear] = useState<number>(viewYear);
  const [rangeStart, setRangeStart] = useState<string>(() => formatLocalDate(getMondayOfWeek(todayStr)));
  const [rangeEnd, setRangeEnd] = useState<string>(() => todayStr);
  const [hideEmptyDays, setHideEmptyDays] = useState<boolean>(true);
  const [onlyIssuesOrComments, setOnlyIssuesOrComments] = useState<boolean>(false);

  // Sincronizar mes/fecha si cambian desde el calendario superior
  useEffect(() => {
    if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      setAnchorDate(selectedDate);
    }
  }, [selectedDate]);

  useEffect(() => {
    setSelectedYear(viewYear);
    setSelectedMonth(viewMonthIdx);
  }, [viewYear, viewMonthIdx]);

  // Caché de datos mensuales de Supabase para que cualquier mes/semana/rango tenga datos completos
  const rangeCacheRef = useRef<Map<string, HistoryMonthDataset>>(new Map());
  const [extraCloudData, setExtraCloudData] = useState<HistoryMonthDataset | null>(null);
  const [isLoadingCloud, setIsLoadingCloud] = useState<boolean>(false);

  // Comentarios y validaciones por día+sucursal (sincronizados en localStorage + Supabase)
  const [auditsMap, setAuditsMap] = useState<Record<string, CashDayAuditRecord>>(() => {
    const map: Record<string, CashDayAuditRecord> = {};
    loadCashDayAudits().forEach(a => {
      if (a?.id) map[a.id] = a;
    });
    return map;
  });

  // Editor inline de comentario / contado real por día
  const [openEditorKey, setOpenEditorKey] = useState<string | null>(null);
  const [editorComment, setEditorComment] = useState<string>('');
  const [editorCountedInput, setEditorCountedInput] = useState<string>('');
  const [editorHasFlag, setEditorHasFlag] = useState<boolean>(false);
  const [expandedOutflowsKey, setExpandedOutflowsKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteCutKey, setConfirmDeleteCutKey] = useState<string | null>(null);
  const [deletingCutKey, setDeletingCutKey] = useState<string | null>(null);
  const [deletedCutsVersion, setDeletedCutsVersion] = useState<number>(0);

  const refreshAuditsFromLocal = useCallback(() => {
    const map: Record<string, CashDayAuditRecord> = {};
    loadCashDayAudits().forEach(a => {
      if (a?.id) map[a.id] = a;
    });
    setAuditsMap(map);
  }, []);

  // Cargar y suscribirse a comentarios/validaciones desde Supabase en tiempo real
  useEffect(() => {
    let cancelled = false;
    fetchCashDayAuditsFromSupabase()
      .then(remote => {
        if (cancelled || !remote.length) return;
        const merged = mergeCashDayAudits(loadCashDayAudits(), remote);
        saveCashDayAudits(merged);
        const map: Record<string, CashDayAuditRecord> = {};
        merged.forEach(a => {
          if (a?.id) map[a.id] = a;
        });
        setAuditsMap(map);
      })
      .catch(() => {});

    const unsubRealtime = subscribeToSupabaseCashDayAudits(remote => {
      if (cancelled) return;
      const merged = mergeCashDayAudits(loadCashDayAudits(), remote);
      saveCashDayAudits(merged);
      const map: Record<string, CashDayAuditRecord> = {};
      merged.forEach(a => {
        if (a?.id) map[a.id] = a;
      });
      setAuditsMap(map);
    });

    window.addEventListener('cashDayAuditsUpdated', refreshAuditsFromLocal);
    return () => {
      cancelled = true;
      unsubRealtime();
      window.removeEventListener('cashDayAuditsUpdated', refreshAuditsFromLocal);
    };
  }, [refreshAuditsFromLocal]);

  // Lista de fechas del período seleccionado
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

  const rangeStartStr = dateRange[0] || todayStr;
  const rangeEndStr = dateRange[dateRange.length - 1] || todayStr;
  const rangeFetchKey = `${rangeStartStr}_${rangeEndStr}`;

  const fetchRangeFromSupabase = useCallback(
    async (force = false) => {
      if (!force) {
        const cached = rangeCacheRef.current.get(rangeFetchKey);
        if (cached) {
          setExtraCloudData(cached);
          return;
        }
      }
      setIsLoadingCloud(true);
      try {
        const [dataset, remoteAudits] = await Promise.all([
          fetchHistoryMonthDataset(rangeStartStr, rangeEndStr),
          force ? fetchCashDayAuditsFromSupabase().catch(() => []) : Promise.resolve([])
        ]);
        if (dataset) {
          rangeCacheRef.current.set(rangeFetchKey, dataset);
          setExtraCloudData(dataset);
        }
        if (force && remoteAudits.length > 0) {
          const merged = mergeCashDayAudits(loadCashDayAudits(), remoteAudits);
          saveCashDayAudits(merged);
          refreshAuditsFromLocal();
        }
      } catch {
        // ignore
      } finally {
        setIsLoadingCloud(false);
      }
    },
    [rangeFetchKey, rangeStartStr, rangeEndStr, refreshAuditsFromLocal]
  );

  useEffect(() => {
    fetchRangeFromSupabase(false);
  }, [fetchRangeFromSupabase]);

  // Combinar tickets, cortes y salidas (props en vivo + Supabase del rango elegido) sin duplicados
  const allTickets = useMemo(() => {
    const map = new Map<string, SaleTicket>();
    if (extraCloudData?.tickets) {
      for (const t of extraCloudData.tickets) {
        if (t && (t.id || t.folio)) map.set(String(t.id || t.folio), t);
      }
    }
    for (const t of tickets) {
      if (t && (t.id || t.folio)) map.set(String(t.id || t.folio), t);
    }
    return Array.from(map.values());
  }, [extraCloudData, tickets]);

  const allShiftCuts = useMemo(() => {
    const deleted = getDeletedShiftCutIds();
    const map = new Map<string, ShiftCutRecord>();
    if (extraCloudData?.shiftCuts) {
      for (const c of extraCloudData.shiftCuts) {
        if (!c || !(c.id || c.folio)) continue;
        if ((c.id && deleted.has(c.id)) || (c.folio && deleted.has(c.folio))) continue;
        map.set(String(c.id || c.folio), c);
      }
    }
    for (const c of shiftCuts) {
      if (!c || !(c.id || c.folio)) continue;
      if ((c.id && deleted.has(c.id)) || (c.folio && deleted.has(c.folio))) continue;
      map.set(String(c.id || c.folio), c);
    }
    return Array.from(map.values());
  }, [extraCloudData, shiftCuts, deletedCutsVersion]);

  const handleConfirmDeleteShiftCut = async (cut: ShiftCutRecord, cutKey: string) => {
    setDeletingCutKey(cutKey);
    try {
      // 1) Eliminar en localStorage + marcar tombstone para que no reviva al sincronizar
      deleteShiftCutLocal(cut);

      // 2) Limpiar caché local de este panel inmediatamente
      rangeCacheRef.current.forEach((ds, k) => {
        if (ds?.shiftCuts?.length) {
          rangeCacheRef.current.set(k, {
            ...ds,
            shiftCuts: ds.shiftCuts.filter(
              c => !(cut.id && c.id === cut.id) && !(cut.folio && c.folio === cut.folio)
            )
          });
        }
      });
      setExtraCloudData(prev =>
        prev
          ? {
              ...prev,
              shiftCuts: prev.shiftCuts.filter(
                c => !(cut.id && c.id === cut.id) && !(cut.folio && c.folio === cut.folio)
              )
            }
          : prev
      );
      setDeletedCutsVersion(v => v + 1);
      setConfirmDeleteCutKey(null);
      playBeep(520, 'sine', 0.06);

      // 3) Notificar al padre o eliminar directo en Supabase
      if (onDeleteShiftCut) {
        await onDeleteShiftCut(cut);
      } else {
        if (cut.id) await deleteShiftCutFromSupabase(cut.id).catch(() => {});
        if (cut.folio && cut.folio !== cut.id) {
          await deleteShiftCutFromSupabase(cut.folio).catch(() => {});
        }
      }
    } finally {
      setDeletingCutKey(null);
    }
  };

  const allNormalizedOutflows = useMemo<NormalizedDayOutflow[]>(() => {
    const byKey = new Map<string, NormalizedDayOutflow>();

    const register = (raw: CashOutflowItem, fallbackDate?: string, fallbackBranch?: BranchId) => {
      if (!raw) return;
      const amt = Number(raw.amount) || 0;
      if (amt <= 0) return;
      const resolvedDate = extractOutflowDate(raw, fallbackDate);
      const resolvedBranch: BranchId =
        raw.branch === 'zakia' || (!raw.branch && fallbackBranch === 'zakia') ? 'zakia' : 'refugio';
      const normConcept = (raw.concept || 'Salida').trim().toLowerCase().replace(/\s+/g, ' ');
      const key =
        raw.id && String(raw.id).trim()
          ? String(raw.id).trim()
          : `${resolvedDate}|${resolvedBranch}|${amt}|${normConcept}|${(raw.time || '').trim()}`;

      if (!byKey.has(key)) {
        byKey.set(key, {
          id: key,
          date: resolvedDate,
          branch: resolvedBranch,
          concept: (raw.concept || 'Salida de caja').trim(),
          recipient: raw.recipient?.trim() || undefined,
          amount: amt,
          time: raw.time || undefined
        });
      }
    };

    if (extraCloudData?.outflows) {
      for (const o of extraCloudData.outflows) register(o);
    }
    for (const o of outflows) register(o);
    for (const cut of allShiftCuts) {
      const cutDate = String(cut.date || '').slice(0, 10);
      const cutBranch: BranchId = cut.branch === 'zakia' ? 'zakia' : 'refugio';
      if (Array.isArray(cut.outflows)) {
        for (const o of cut.outflows) register(o, cutDate, cutBranch);
      }
    }

    return Array.from(byKey.values());
  }, [extraCloudData, outflows, allShiftCuts]);

  // Calcular fila de validación exacta para cada día del período y sucursal activa
  const dayRows = useMemo<CashDayRow[]>(() => {
    const branchName = selectedBranch === 'zakia' ? 'Zakia' : 'El Refugio';

    // Indexar por fecha para O(N)
    const ticketsByDate = new Map<string, SaleTicket[]>();
    for (const t of allTickets) {
      if (!t || isDeliveryTicket(t)) continue;
      const tBranch: BranchId = t.branch === 'zakia' ? 'zakia' : 'refugio';
      if (tBranch !== selectedBranch) continue;
      const d = extractTicketDate(t) || todayStr;
      if (d < rangeStartStr || d > rangeEndStr) continue;
      const arr = ticketsByDate.get(d) || [];
      arr.push(t);
      ticketsByDate.set(d, arr);
    }

    const cutsByDate = new Map<string, ShiftCutRecord[]>();
    for (const c of allShiftCuts) {
      if (!c || !c.date) continue;
      const cBranch: BranchId = c.branch === 'zakia' ? 'zakia' : 'refugio';
      if (cBranch !== selectedBranch) continue;
      const d = String(c.date).slice(0, 10);
      if (d < rangeStartStr || d > rangeEndStr) continue;
      const arr = cutsByDate.get(d) || [];
      arr.push(c);
      cutsByDate.set(d, arr);
    }

    const outflowsByDate = new Map<string, NormalizedDayOutflow[]>();
    for (const o of allNormalizedOutflows) {
      if (o.branch !== selectedBranch) continue;
      if (o.date < rangeStartStr || o.date > rangeEndStr) continue;
      const arr = outflowsByDate.get(o.date) || [];
      arr.push(o);
      outflowsByDate.set(o.date, arr);
    }

    return dateRange.map(dateStr => {
      const parts = dateStr.split('-');
      const yr = parseInt(parts[0], 10);
      const mIdx = parseInt(parts[1], 10) - 1;
      const dayNum = parseInt(parts[2], 10);
      const dt = new Date(yr, mIdx, dayNum, 12, 0, 0);
      const weekdayShort = SHORT_DAY_NAMES_ES[dt.getDay()] || '';
      const dateLabelShort = `${dayNum} ${SHORT_MONTHS_LOWER[mIdx] || ''}`;
      const dateLabelUpper = `${dayNum} ${SHORT_MONTHS_UPPER[mIdx] || ''}`;

      const dayTickets = ticketsByDate.get(dateStr) || [];
      const dayCuts = (cutsByDate.get(dateStr) || []).sort((a, b) =>
        (a.time || '').localeCompare(b.time || '')
      );
      const dayOutflows = outflowsByDate.get(dateStr) || [];

      let tarjeta = 0;
      let efectivoVentasBruto = 0;
      if (dayTickets.length > 0) {
        for (const t of dayTickets) {
          const amt = Number(t.total) || 0;
          if (t.paymentMethod === 'tarjeta') tarjeta += amt;
          else efectivoVentasBruto += amt;
        }
      } else if (dayCuts.length > 0) {
        for (const c of dayCuts) {
          tarjeta += Number(c.totalCardSales) || 0;
          efectivoVentasBruto += Number(c.totalCashSales) || 0;
        }
      }

      tarjeta = round2(tarjeta);
      efectivoVentasBruto = round2(efectivoVentasBruto);

      let salidas = round2(dayOutflows.reduce((s, o) => s + o.amount, 0));
      if (salidas === 0 && dayCuts.length > 0) {
        salidas = round2(dayCuts.reduce((s, c) => s + (Number(c.totalOutflows) || 0), 0));
      }

      const efectivoRealRegistrado = round2(efectivoVentasBruto - salidas);
      const total = round2(tarjeta + efectivoVentasBruto);

      const efectivoContadoCortes = round2(
        dayCuts.reduce((s, c) => s + getCutCountedCash(c), 0)
      );

      const auditKey = `cash_audit_${dateStr}_${selectedBranch}`;
      const auditRec = auditsMap[auditKey];
      const hasOverride =
        auditRec?.countedCashOverride !== undefined &&
        auditRec?.countedCashOverride !== null &&
        Number.isFinite(Number(auditRec.countedCashOverride));

      const hasCountedCash = hasOverride || dayCuts.length > 0;
      const efectivoContado = hasOverride
        ? round2(Number(auditRec.countedCashOverride))
        : efectivoContadoCortes;

      const diferencia = hasCountedCash
        ? round2(efectivoContado - efectivoRealRegistrado)
        : 0;

      const cutNotes = dayCuts
        .map(c => (c.notes || '').trim())
        .filter(Boolean);

      const hasActivity =
        dayTickets.length > 0 ||
        dayCuts.length > 0 ||
        salidas > 0 ||
        Boolean(auditRec?.comment?.trim()) ||
        Boolean(auditRec?.validated) ||
        hasOverride;

      return {
        dateStr,
        dayNum,
        dateLabelShort,
        dateLabelUpper,
        weekdayShort,
        branch: selectedBranch,
        branchName,
        tarjeta,
        efectivoVentasBruto,
        salidas,
        outflowItems: dayOutflows,
        efectivoRealRegistrado,
        efectivoContadoCortes,
        efectivoContado,
        hasCountedCash,
        isCountedManualOverride: hasOverride,
        total,
        diferencia,
        ticketsCount: dayTickets.length,
        cuts: dayCuts,
        cutNotes,
        hasActivity
      };
    });
  }, [
    selectedBranch,
    allTickets,
    allShiftCuts,
    allNormalizedOutflows,
    dateRange,
    rangeStartStr,
    rangeEndStr,
    todayStr,
    auditsMap
  ]);

  const visibleRows = useMemo(() => {
    let list = dayRows;
    if (periodMode !== 'dia' && hideEmptyDays) {
      list = list.filter(r => r.hasActivity);
    }
    if (onlyIssuesOrComments) {
      list = list.filter(r => {
        const audit = auditsMap[`cash_audit_${r.dateStr}_${r.branch}`];
        const hasDiff = r.hasCountedCash && Math.abs(r.diferencia) >= 0.01;
        const hasComment = Boolean(audit?.comment?.trim()) || r.cutNotes.length > 0;
        return hasDiff || hasComment || Boolean(audit?.hasFlag);
      });
    }
    // Mostrar siempre el día más reciente (hoy) al principio y hacia atrás
    return [...list].sort((a, b) => b.dateStr.localeCompare(a.dateStr));
  }, [dayRows, periodMode, hideEmptyDays, onlyIssuesOrComments, auditsMap]);

  // Totales acumulados del período visible
  const periodTotals = useMemo(() => {
    let tarjeta = 0;
    let efectivoRealRegistrado = 0;
    let efectivoContado = 0;
    let salidas = 0;
    let total = 0;
    let diferenciaNeta = 0;
    let faltanteSum = 0;
    let sobranteSum = 0;
    let daysWithActivity = 0;
    let validatedDays = 0;
    let issuesCount = 0;
    let commentsCount = 0;

    for (const r of dayRows) {
      if (!r.hasActivity) continue;
      daysWithActivity++;
      tarjeta += r.tarjeta;
      efectivoRealRegistrado += r.efectivoRealRegistrado;
      if (r.hasCountedCash) {
        efectivoContado += r.efectivoContado;
        diferenciaNeta += r.diferencia;
        if (r.diferencia < -0.009) {
          faltanteSum += r.diferencia;
          issuesCount++;
        } else if (r.diferencia > 0.009) {
          sobranteSum += r.diferencia;
          issuesCount++;
        }
      }
      salidas += r.salidas;
      total += r.total;

      const audit = auditsMap[`cash_audit_${r.dateStr}_${r.branch}`];
      if (audit?.validated) validatedDays++;
      if (audit?.comment?.trim() || r.cutNotes.length > 0) commentsCount++;
      if (audit?.hasFlag && !(r.hasCountedCash && Math.abs(r.diferencia) >= 0.01)) {
        issuesCount++;
      }
    }

    return {
      tarjeta: round2(tarjeta),
      efectivoRealRegistrado: round2(efectivoRealRegistrado),
      efectivoContado: round2(efectivoContado),
      salidas: round2(salidas),
      total: round2(total),
      diferenciaNeta: round2(diferenciaNeta),
      faltanteSum: round2(faltanteSum),
      sobranteSum: round2(sobranteSum),
      daysWithActivity,
      validatedDays,
      issuesCount,
      commentsCount
    };
  }, [dayRows, auditsMap]);

  const periodLabel = useMemo(() => {
    if (periodMode === 'dia') {
      const first = dayRows[0];
      return first ? `${first.weekdayShort} ${first.dateLabelUpper}` : anchorDate;
    }
    if (periodMode === 'semana' && dayRows.length >= 7) {
      return `Semana: ${dayRows[0].dateLabelUpper} al ${dayRows[dayRows.length - 1].dateLabelUpper}`;
    }
    if (periodMode === 'mes') {
      return `${MONTH_NAMES_ES[selectedMonth]} ${selectedYear}`;
    }
    return `Del ${rangeStart} al ${rangeEnd}`;
  }, [periodMode, dayRows, anchorDate, selectedMonth, selectedYear, rangeStart, rangeEnd]);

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

  const handleToggleValidated = (row: CashDayRow) => {
    const key = `cash_audit_${row.dateStr}_${row.branch}`;
    const nextVal = !Boolean(auditsMap[key]?.validated);
    if (nextVal) playCashSound();
    else playBeep(520, 'sine', 0.03);
    const saved = upsertCashDayAuditLocal(row.dateStr, row.branch, { validated: nextVal });
    setAuditsMap(prev => ({ ...prev, [saved.id]: saved }));
    saveCashDayAuditToSupabase(saved).catch(() => {});
  };

  const handleOpenEditor = (row: CashDayRow) => {
    const key = `cash_audit_${row.dateStr}_${row.branch}`;
    if (openEditorKey === key) {
      setOpenEditorKey(null);
      return;
    }
    playBeep(660, 'sine', 0.02);
    const existing = auditsMap[key];
    setOpenEditorKey(key);
    setEditorComment(existing?.comment || '');
    setEditorCountedInput(
      existing?.countedCashOverride !== undefined && existing?.countedCashOverride !== null
        ? String(existing.countedCashOverride)
        : ''
    );
    setEditorHasFlag(Boolean(existing?.hasFlag));
  };

  const handleSaveEditor = (row: CashDayRow) => {
    const rawCounted = editorCountedInput.trim();
    const parsed = rawCounted !== '' ? parseFloat(rawCounted) : null;
    const countedCashOverride =
      parsed !== null && Number.isFinite(parsed) && parsed >= 0 ? round2(parsed) : null;

    const saved = upsertCashDayAuditLocal(row.dateStr, row.branch, {
      comment: editorComment.trim(),
      countedCashOverride,
      hasFlag: editorHasFlag
    });
    setAuditsMap(prev => ({ ...prev, [saved.id]: saved }));
    saveCashDayAuditToSupabase(saved).catch(() => {});
    playBeep(760, 'sine', 0.04);
    setOpenEditorKey(null);
  };

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      playBeep(760, 'sine', 0.03);
      setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 2000);
    } catch {
      // ignore
    }
  };

  const buildFullListText = () => {
    const activeRows = visibleRows.filter(r => r.hasActivity);
    const header = [
      `CUENTAS DE CAJA — ${selectedBranch === 'zakia' ? 'ZAKIA' : 'EL REFUGIO'}`,
      `Período: ${periodLabel}`,
      `================================`
    ];
    const blocks = activeRows.map(r => {
      const audit = auditsMap[`cash_audit_${r.dateStr}_${r.branch}`];
      return buildDayTextLines(r, audit).join('\n');
    });
    const footer = [
      `================================`,
      `RESUMEN DEL PERÍODO (${activeRows.length} días):`,
      `${formatPlainNumber(periodTotals.tarjeta)} tarjeta`,
      `${formatPlainNumber(periodTotals.efectivoRealRegistrado)} efectivo real registrado`,
      `${formatPlainNumber(periodTotals.efectivoContado)} efectivo contado`,
      `${formatPlainNumber(periodTotals.salidas)} salidas`,
      `Total ${formatPlainNumber(periodTotals.total)}`,
      periodTotals.diferenciaNeta < -0.009
        ? `Faltó neto ${formatPlainNumber(Math.abs(periodTotals.diferenciaNeta))}`
        : periodTotals.diferenciaNeta > 0.009
        ? `Sobró neto ${formatPlainNumber(periodTotals.diferenciaNeta)}`
        : `Cuadró exacto (0)`
    ];
    return [...header, blocks.join('\n--------------------------------\n'), ...footer].join('\n');
  };

  const handleShareWhatsApp = () => {
    const text = buildFullListText();
    const a = document.createElement('a');
    a.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const isRefugio = selectedBranch === 'refugio';

  return (
    <section
      id="cash-daily-validation-panel"
      className="bg-white rounded-3xl border-2 border-slate-200 shadow-sm overflow-hidden"
    >
      {/* 1. CABECERA + SWITCH REFUGIO / ZAKIA + SELECTOR DE PERÍODO (IGUAL QUE REPARTO) */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-black tracking-tight text-white">
              Validación de Cuentas de Caja (Lista por Día y Mes)
            </h2>
            <p className="text-[11px] text-slate-300 font-medium mt-0.5">
              Tarjeta, efectivo real registrado, efectivo contado, salidas, total, faltante / sobrante y comentarios
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Switch El Refugio / Zakia */}
            <div
              role="group"
              aria-label="Seleccionar sucursal"
              className="flex items-center bg-slate-950/80 p-1 rounded-2xl border border-slate-700 gap-1"
            >
              <button
                id="cash-validation-switch-refugio"
                type="button"
                onClick={() => {
                  playBeep(680, 'sine', 0.03);
                  setSelectedBranch('refugio');
                  setOpenEditorKey(null);
                }}
                className={`px-4 py-1.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                  isRefugio
                    ? 'bg-[#D95D39] text-white shadow-md'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                EL REFUGIO
              </button>
              <button
                id="cash-validation-switch-zakia"
                type="button"
                onClick={() => {
                  playBeep(680, 'sine', 0.03);
                  setSelectedBranch('zakia');
                  setOpenEditorKey(null);
                }}
                className={`px-4 py-1.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                  !isRefugio
                    ? 'bg-emerald-600 text-white shadow-md'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                ZAKIA
              </button>
            </div>

            <button
              type="button"
              onClick={() => fetchRangeFromSupabase(true)}
              disabled={isLoadingCloud}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-black flex items-center gap-1.5 border border-white/15 transition-all cursor-pointer disabled:opacity-60"
              title="Actualizar cuentas desde la nube"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCloud ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          </div>
        </div>

        {/* Selector de Período */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-white/10">
          <div className="flex items-center bg-slate-950/60 p-1 rounded-xl gap-1 border border-white/10">
            {(
              [
                { id: 'dia', label: 'Por Día' },
                { id: 'semana', label: 'Toda la Semana' },
                { id: 'mes', label: 'Por Mes' },
                { id: 'rango', label: 'Rango Fechas' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playBeep(600, 'sine', 0.02);
                  setPeriodMode(tab.id);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                  periodMode === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(periodMode === 'dia' || periodMode === 'semana') && (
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
                    onChange={e => e.target.value && setAnchorDate(e.target.value)}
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
                  title="Mes anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(Number(e.target.value))}
                  className="bg-slate-800 border border-white/20 text-white text-xs font-bold rounded-lg px-2.5 py-1.5 focus:outline-none cursor-pointer"
                >
                  {MONTH_NAMES_ES.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedYear}
                  onChange={e => setSelectedYear(Number(e.target.value))}
                  className="bg-slate-800 border border-white/20 text-white text-xs font-bold rounded-lg px-2.5 py-1.5 focus:outline-none cursor-pointer"
                >
                  {[2025, 2026, 2027].map(y => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleStepPeriod(1)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  title="Mes siguiente"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setHideEmptyDays(v => !v)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer border ${
                    hideEmptyDays
                      ? 'bg-amber-400 text-slate-950 border-amber-400'
                      : 'bg-white/10 text-white border-white/15'
                  }`}
                >
                  {hideEmptyDays ? 'Solo días con venta' : 'Todos los días'}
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
                    onChange={e => e.target.value && setRangeStart(e.target.value)}
                    className="bg-transparent text-white text-xs font-bold focus:outline-none cursor-pointer [color-scheme:dark]"
                  />
                </div>
                <div className="flex items-center gap-1 bg-white/10 px-2 py-1 rounded-lg border border-white/15">
                  <span className="text-[10px] text-slate-300 font-bold uppercase">A:</span>
                  <input
                    type="date"
                    value={rangeEnd}
                    onChange={e => e.target.value && setRangeEnd(e.target.value)}
                    className="bg-transparent text-white text-xs font-bold focus:outline-none cursor-pointer [color-scheme:dark]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. RESUMEN GENERAL DEL PERÍODO */}
      <div
        className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3 ${
          isRefugio ? 'bg-orange-50/70 border-orange-200' : 'bg-emerald-50/70 border-emerald-200'
        }`}
      >
        <div className="space-y-1">
          <span
            className={`text-[10px] font-black uppercase tracking-wider block ${
              isRefugio ? 'text-[#B84524]' : 'text-emerald-800'
            }`}
          >
            {isRefugio ? 'EL REFUGIO' : 'ZAKIA'} · {periodLabel}
          </span>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-slate-900">
              {formatMoney(periodTotals.total)}
            </span>
            <span className="text-xs font-bold text-slate-600 tabular-nums">
              ({periodTotals.daysWithActivity}{' '}
              {periodTotals.daysWithActivity === 1 ? 'día' : 'días'} ·{' '}
              <strong className="text-emerald-700">{periodTotals.validatedDays}</strong> validados)
            </span>
            <button
              type="button"
              onClick={() => setOnlyIssuesOrComments(v => !v)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer transition-all border ${
                onlyIssuesOrComments
                  ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                  : periodTotals.issuesCount > 0
                  ? 'bg-rose-100 hover:bg-rose-200 text-rose-800 border-rose-300'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-300'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                {periodTotals.issuesCount > 0
                  ? `${periodTotals.issuesCount} con dif.`
                  : 'Diferencias / Comentarios'}
                {periodTotals.commentsCount > 0 ? ` · ${periodTotals.commentsCount} com.` : ''}
              </span>
            </button>
          </div>
        </div>

        {/* Acumulados del período + Copiar / WhatsApp */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
          <div className="bg-white px-2.5 py-1.5 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-500 block uppercase">Tarjeta</span>
            <strong className="font-mono font-black text-slate-900">
              {formatMoney(periodTotals.tarjeta)}
            </strong>
          </div>
          <div className="bg-white px-2.5 py-1.5 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-500 block uppercase">Ef. Real Reg.</span>
            <strong className="font-mono font-black text-slate-900">
              {formatMoney(periodTotals.efectivoRealRegistrado)}
            </strong>
          </div>
          <div className="bg-white px-2.5 py-1.5 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-500 block uppercase">Ef. Contado</span>
            <strong className="font-mono font-black text-slate-900">
              {formatMoney(periodTotals.efectivoContado)}
            </strong>
          </div>
          <div className="bg-white px-2.5 py-1.5 rounded-xl border border-slate-200">
            <span className="text-[10px] font-bold text-slate-500 block uppercase">Salidas</span>
            <strong className="font-mono font-black text-slate-900">
              {formatMoney(periodTotals.salidas)}
            </strong>
          </div>
          <div
            className={`px-2.5 py-1.5 rounded-xl border ${
              periodTotals.diferenciaNeta < -0.009
                ? 'bg-rose-600 text-white border-rose-700'
                : periodTotals.diferenciaNeta > 0.009
                ? 'bg-emerald-600 text-white border-emerald-700'
                : 'bg-slate-900 text-white border-slate-800'
            }`}
          >
            <span className="text-[10px] font-black block uppercase opacity-90">
              {periodTotals.diferenciaNeta < -0.009
                ? 'Faltó Neto'
                : periodTotals.diferenciaNeta > 0.009
                ? 'Sobró Neto'
                : 'Cuadre Neto'}
            </span>
            <strong className="font-mono font-black">
              {periodTotals.diferenciaNeta < -0.009
                ? formatMoney(Math.abs(periodTotals.diferenciaNeta))
                : periodTotals.diferenciaNeta > 0.009
                ? `+${formatMoney(periodTotals.diferenciaNeta)}`
                : '$0'}
            </strong>
          </div>

          <button
            type="button"
            onClick={() => handleCopyText(buildFullListText(), 'full')}
            className="h-[46px] px-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
            title="Copiar toda la lista en texto"
          >
            {copiedId === 'full' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{copiedId === 'full' ? 'Copiado' : 'Copiar'}</span>
          </button>
          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="h-[46px] px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            title="Enviar lista por WhatsApp"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">WhatsApp</span>
          </button>
        </div>
      </div>

      {/* 3. LISTA DÍA POR DÍA PARA VALIDAR CUENTAS */}
      <div className="p-3 sm:p-4 bg-slate-50/70 space-y-2.5 max-h-[680px] overflow-y-auto">
        {visibleRows.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-slate-200 text-xs font-bold text-slate-500">
            {isLoadingCloud
              ? 'Cargando cuentas del período...'
              : onlyIssuesOrComments
              ? 'No hay días con faltantes, sobrantes ni comentarios en este período.'
              : 'Sin ventas registradas en este período.'}
          </div>
        ) : (
          visibleRows.map(row => {
            const key = `cash_audit_${row.dateStr}_${row.branch}`;
            const audit = auditsMap[key];
            const isValidated = Boolean(audit?.validated);
            const isToday = row.dateStr === todayStr;
            const isShort = row.hasCountedCash && row.diferencia < -0.009;
            const isSurplus = row.hasCountedCash && row.diferencia > 0.009;
            const isExact = row.hasCountedCash && Math.abs(row.diferencia) <= 0.009;
            const isFlagged = Boolean(audit?.hasFlag);
            const isEditorOpen = openEditorKey === key;
            const isOutflowsExpanded = expandedOutflowsKey === key;
            const savedComment = audit?.comment?.trim() || '';

            return (
              <div
                key={key}
                className={`bg-white rounded-2xl border overflow-hidden transition-all ${
                  isShort || isFlagged
                    ? 'border-rose-300 border-l-4 border-l-rose-600 shadow-xs'
                    : isSurplus
                    ? 'border-emerald-300 border-l-4 border-l-emerald-600 shadow-xs'
                    : isToday
                    ? 'border-amber-400 ring-1 ring-amber-200 shadow-xs'
                    : 'border-slate-200'
                }`}
              >
                {/* Cabecera del día */}
                <div
                  className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${
                    isShort || isFlagged
                      ? 'bg-rose-50/80 border-rose-200'
                      : isSurplus
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : 'bg-slate-100/80 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onSelectDate?.(row.dateStr)}
                      className="text-left flex items-center gap-2 cursor-pointer group"
                      title="Ver detalle de este día arriba"
                    >
                      <span
                        className={`text-xs font-black uppercase px-2 py-0.5 rounded-md ${
                          isRefugio
                            ? 'bg-[#D95D39]/15 text-[#B84524]'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {row.branchName}
                      </span>
                      <span className="font-black text-sm text-slate-900 group-hover:underline">
                        {row.dateLabelShort}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        ({row.weekdayShort})
                      </span>
                    </button>

                    {isToday && (
                      <span className="bg-emerald-600 text-white text-[9.5px] font-black uppercase px-1.5 py-0.5 rounded">
                        Hoy
                      </span>
                    )}

                    {/* Resultado Faltó / Sobró / Cuadró / Sin corte */}
                    {isShort && (
                      <span className="bg-rose-600 text-white text-xs font-black px-2.5 py-0.5 rounded-lg tabular-nums">
                        Faltó {formatMoney(Math.abs(row.diferencia))}
                      </span>
                    )}
                    {isSurplus && (
                      <span className="bg-emerald-600 text-white text-xs font-black px-2.5 py-0.5 rounded-lg tabular-nums">
                        Sobró {formatMoney(row.diferencia)}
                      </span>
                    )}
                    {isExact && (
                      <span className="bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-black px-2 py-0.5 rounded-lg tabular-nums">
                        Cuadró exacto $0
                      </span>
                    )}
                    {!row.hasCountedCash && row.hasActivity && (
                      <span className="bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold px-2 py-0.5 rounded-lg">
                        Sin corte de efectivo
                      </span>
                    )}
                  </div>

                  {/* Botones de acción por día */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyText(buildDayTextLines(row, audit).join('\n'), key)
                      }
                      className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-600 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      title="Copiar resumen de este día"
                    >
                      {copiedId === key ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span className="hidden sm:inline">
                        {copiedId === key ? 'Copiado' : 'Copiar'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditor(row)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer border transition-all ${
                        isFlagged
                          ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700'
                          : savedComment || row.isCountedManualOverride
                          ? 'bg-amber-100 hover:bg-amber-200 text-amber-950 border-amber-300'
                          : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                      title="Agregar comentario o ajustar efectivo contado"
                    >
                      <MessageSquare className="w-3 h-3" />
                      <span>{savedComment ? 'Editar comentario' : 'Comentar'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleValidated(row)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer border transition-all whitespace-nowrap ${
                        isValidated
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white hover:bg-emerald-50 text-slate-700 border-slate-300'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{isValidated ? 'Validado' : 'Validar'}</span>
                    </button>
                  </div>
                </div>

                {/* Cuerpo en lista limpia tal como lo solicitó el dueño */}
                <div className="px-4 py-3 space-y-2">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                    {/* Lista vertical exacta de líneas para validar */}
                    <div className="md:col-span-7 divide-y divide-slate-100 text-sm tabular-nums">
                      <div className="py-1 flex items-baseline justify-between gap-3">
                        <span className="text-slate-600 font-medium">Tarjeta</span>
                        <span className="font-mono font-bold text-slate-900">
                          {formatMoney(row.tarjeta)}
                        </span>
                      </div>

                      <div className="py-1 flex items-baseline justify-between gap-3">
                        <div>
                          <span className="text-slate-600 font-medium">Efectivo real registrado</span>
                          {row.salidas > 0 && (
                            <span className="text-[11px] text-slate-400 ml-1.5">
                              (Ventas ef. {formatMoney(row.efectivoVentasBruto)} − Salidas {formatMoney(row.salidas)})
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold text-slate-900">
                          {formatMoney(row.efectivoRealRegistrado)}
                        </span>
                      </div>

                      <div className="py-1 flex items-baseline justify-between gap-3">
                        <span className="text-slate-600 font-medium">
                          Efectivo contado
                          {row.isCountedManualOverride && (
                            <span className="text-[10.5px] font-bold text-amber-700 ml-1.5">
                              (Ajustado)
                            </span>
                          )}
                        </span>
                        <span
                          className={`font-mono font-bold ${
                            !row.hasCountedCash
                              ? 'text-amber-700 text-xs'
                              : isShort
                              ? 'text-rose-700'
                              : isSurplus
                              ? 'text-emerald-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {row.hasCountedCash ? formatMoney(row.efectivoContado) : 'Sin corte'}
                        </span>
                      </div>

                      <div className="py-1 flex items-baseline justify-between gap-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-600 font-medium">Salidas</span>
                          {row.outflowItems.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedOutflowsKey(prev => (prev === key ? null : key))
                              }
                              className="text-[11px] font-semibold text-[#1A73E8] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <span>
                                ({row.outflowItems.length}{' '}
                                {row.outflowItems.length === 1 ? 'concepto' : 'conceptos'})
                              </span>
                              <ChevronDown
                                className={`w-3 h-3 transition-transform ${
                                  isOutflowsExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          )}
                        </div>
                        <span className="font-mono font-bold text-slate-900">
                          {formatMoney(row.salidas)}
                        </span>
                      </div>

                      {isOutflowsExpanded && row.outflowItems.length > 0 && (
                        <div className="py-1.5 pl-3 bg-slate-50/90 rounded-lg space-y-0.5 text-xs">
                          {row.outflowItems.map(item => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 text-slate-700"
                            >
                              <span className="truncate">
                                • {item.concept}
                                {item.recipient ? ` (${item.recipient})` : ''}
                              </span>
                              <span className="font-mono font-bold text-slate-900 shrink-0">
                                {formatMoney(item.amount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="pt-2 pb-1 flex items-baseline justify-between gap-3 border-t-2 border-slate-200">
                        <span className="font-black text-slate-900">Total</span>
                        <span className="font-mono font-black text-base text-slate-950">
                          {formatMoney(row.total)}
                        </span>
                      </div>
                    </div>

                    {/* Columna derecha: Resultado grande + Cortes del día */}
                    <div className="md:col-span-5 md:border-l md:border-slate-100 md:pl-3.5 space-y-2">
                      <div
                        className={`rounded-xl px-3.5 py-2.5 border ${
                          isShort
                            ? 'bg-rose-50 border-rose-200 text-rose-900'
                            : isSurplus
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : isExact
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <div className="text-[10.5px] font-bold uppercase tracking-wider opacity-80">
                          Resultado del cuadre
                        </div>
                        <div className="text-lg font-black font-mono tabular-nums mt-0.5">
                          {isShort
                            ? `Faltó ${formatMoney(Math.abs(row.diferencia))}`
                            : isSurplus
                            ? `Sobró ${formatMoney(row.diferencia)}`
                            : isExact
                            ? 'Cuadró exacto $0'
                            : 'Pendiente de corte'}
                        </div>
                        <div className="text-[11px] opacity-80 mt-0.5 tabular-nums">
                          {row.ticketsCount} {row.ticketsCount === 1 ? 'ticket' : 'tickets'} ·{' '}
                          {row.cuts.length} {row.cuts.length === 1 ? 'corte' : 'cortes'}
                        </div>
                      </div>

                      {/* Detalle rápido de cortes T1/T2 con botón de basurita para eliminar duplicados/incorrectos */}
                      {row.cuts.length > 0 && (() => {
                        const shiftCounts = new Map<string, number>();
                        row.cuts.forEach(c => {
                          const lbl = getShortShiftLabel(c.shiftName);
                          shiftCounts.set(lbl, (shiftCounts.get(lbl) || 0) + 1);
                        });

                        return (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10.5px] font-bold text-slate-500 uppercase">
                                Cortes registrados
                              </span>
                              {Array.from(shiftCounts.values()).some(cnt => cnt > 1) && (
                                <span className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded">
                                  Posible duplicado
                                </span>
                              )}
                            </div>
                            <div className="space-y-1">
                              {row.cuts.map((cut, idx) => {
                                const counted = getCutCountedCash(cut);
                                const shiftLbl = getShortShiftLabel(cut.shiftName);
                                const isDupShift = (shiftCounts.get(shiftLbl) || 0) > 1;
                                const cutKey = `${key}_${cut.id || cut.folio || idx}`;
                                const isConfirmingDelete = confirmDeleteCutKey === cutKey;
                                const isDeletingThis = deletingCutKey === cutKey;

                                return (
                                  <div
                                    key={cut.id || cut.folio || idx}
                                    className={`rounded-lg border transition-colors ${
                                      isConfirmingDelete
                                        ? 'bg-rose-50 border-rose-300'
                                        : isDupShift
                                        ? 'bg-amber-50/70 border-amber-200'
                                        : 'bg-slate-50 border-slate-200'
                                    }`}
                                  >
                                    <div className="flex items-center gap-1 pr-1">
                                      <button
                                        type="button"
                                        onClick={() => onPreviewShiftCut?.(cut)}
                                        className="flex-1 min-w-0 px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs text-left cursor-pointer hover:bg-black/5 rounded-l-lg transition-colors"
                                        title="Ver detalle completo de este corte"
                                      >
                                        <span className="truncate font-semibold text-slate-800 flex items-center gap-1.5 min-w-0">
                                          <Receipt className="w-3 h-3 text-slate-400 shrink-0" />
                                          <span className="font-mono font-black text-slate-900 shrink-0">
                                            {shiftLbl}
                                          </span>
                                          <span className="truncate">
                                            {cut.cashierName || 'Sin nombre'}
                                          </span>
                                          {cut.time && (
                                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                              {cut.time}
                                            </span>
                                          )}
                                        </span>
                                        <span className="font-mono font-bold text-slate-900 shrink-0 tabular-nums">
                                          {formatMoney(counted)}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          setConfirmDeleteCutKey(prev =>
                                            prev === cutKey ? null : cutKey
                                          )
                                        }
                                        disabled={isDeletingThis}
                                        className={`p-1.5 rounded-md transition-colors cursor-pointer shrink-0 ${
                                          isConfirmingDelete
                                            ? 'bg-rose-600 text-white'
                                            : 'text-slate-400 hover:text-rose-600 hover:bg-rose-100'
                                        }`}
                                        title="Eliminar corte duplicado o incorrecto"
                                        aria-label="Eliminar corte"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>

                                    {isConfirmingDelete && (
                                      <div className="px-2.5 py-1.5 border-t border-rose-200 flex items-center justify-between gap-2 text-[11px]">
                                        <span className="font-bold text-rose-900">
                                          ¿Borrar este corte ({shiftLbl} · {formatMoney(counted)})?
                                        </span>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteCutKey(null)}
                                            disabled={isDeletingThis}
                                            className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold cursor-pointer"
                                          >
                                            No
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleConfirmDeleteShiftCut(cut, cutKey)
                                            }
                                            disabled={isDeletingThis}
                                            className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-black cursor-pointer disabled:opacity-50"
                                          >
                                            {isDeletingThis ? 'Borrando...' : 'Sí, borrar'}
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Comentarios guardados o notas del corte */}
                  {(savedComment || row.cutNotes.length > 0 || isFlagged) && !isEditorOpen && (
                    <div
                      onClick={() => handleOpenEditor(row)}
                      className={`px-3 py-2 rounded-xl border text-xs space-y-1 cursor-pointer ${
                        isFlagged || isShort
                          ? 'bg-rose-50 border-rose-200 text-rose-950'
                          : 'bg-amber-50 border-amber-200 text-amber-950'
                      }`}
                    >
                      {savedComment && (
                        <div className="font-semibold flex items-start gap-1.5">
                          <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          <span>{savedComment}</span>
                        </div>
                      )}
                      {row.cutNotes.map((note, idx) => (
                        <div key={idx} className="text-[11px] text-slate-700 italic">
                          Nota de corte: {note}
                        </div>
                      ))}
                      {!savedComment && isFlagged && (
                        <div className="font-bold text-rose-800 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Marcado con observación — toca para agregar comentario.</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Editor inline de comentario + ajuste opcional de efectivo contado */}
                  {isEditorOpen && (
                    <div className="p-3 rounded-xl bg-slate-50 border-2 border-slate-300 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900">
                          Comentario y Validación · {row.branchName} · {row.dateLabelShort}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditorHasFlag(v => !v)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer border ${
                            editorHasFlag
                              ? 'bg-rose-600 text-white border-rose-700'
                              : 'bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border-slate-300'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{editorHasFlag ? 'Con observación (Rojo)' : 'Marcar observación'}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 flex-1 min-w-[210px]">
                          <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap">
                            Efectivo contado real $:
                          </span>
                          <input
                            type="number"
                            step="0.50"
                            min="0"
                            placeholder={
                              row.cuts.length > 0
                                ? `${row.efectivoContadoCortes} (de cortes)`
                                : `${row.efectivoRealRegistrado}`
                            }
                            value={editorCountedInput}
                            onChange={e => setEditorCountedInput(e.target.value)}
                            className="w-full bg-transparent text-xs font-mono font-black text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setEditorCountedInput(String(row.efectivoRealRegistrado))}
                            className="text-[10px] font-black text-emerald-700 hover:bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 cursor-pointer shrink-0"
                          >
                            Exacto
                          </button>
                          {editorCountedInput !== '' && (
                            <button
                              type="button"
                              onClick={() => setEditorCountedInput('')}
                              className="text-[10px] font-bold text-slate-600 hover:bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 cursor-pointer shrink-0"
                            >
                              Usar cortes
                            </button>
                          )}
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={editorComment}
                        onChange={e => setEditorComment(e.target.value)}
                        placeholder="Escribe un comentario para validar este día (ej. Faltó $100 por cambio, sobró $50, revisado con terminal...)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                      />

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setOpenEditorKey(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancelar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEditor(row)}
                          className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Guardar</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
