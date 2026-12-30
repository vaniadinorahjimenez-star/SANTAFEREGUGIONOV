import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  BarChart3,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  Layers,
  RefreshCw,
  Search,
  User,
  Wallet,
  X
} from 'lucide-react';
import { CashOutflowItem, ShiftCutRecord } from '../../types';
import {
  formatLocalDate,
  getDeletedOutflowIds,
  getDeletedShiftCutIds,
  getTodayString,
  shiftLocalDate
} from '../../utils/storage';
import { MONTH_NAMES_ES } from '../../utils/salesAnalyticsUtils';
import {
  buildHomologatedConceptLabel,
  classifyOutflowCategory,
  normalizeOutflowText,
  OUTFLOW_CATEGORIES,
  OutflowCategoryId
} from '../../utils/outflowCategories';
import { fetchHistoryMonthDataset, HistoryMonthDataset } from '../../services/supabase';

export type OutflowsPeriodTab = 'dia' | 'semana' | 'mes' | 'rango';

interface OutflowsPayrollPanelProps {
  outflows: CashOutflowItem[];
  shiftCuts: ShiftCutRecord[];
  branchScope: 'todas' | 'zakia' | 'refugio';
  selectedDate: string;
  viewYear: number;
  viewMonthIdx: number;
  onSelectDate?: (dateStr: string) => void;
  onStepMonth?: (dir: -1 | 1) => void;
}

interface NormalizedOutflow {
  id: string;
  date: string;
  time: string;
  concept: string;
  recipient: string;
  personKey: string;
  personDisplay: string;
  homologatedKey: string;
  homologatedLabel: string;
  categoryId: OutflowCategoryId;
  notes: string;
  amount: number;
  branch: 'refugio' | 'zakia';
  branchLabel: string;
  shiftShort: string;
  isLoanLike: boolean;
}

interface GroupedSummary {
  key: string;
  label: string;
  categoryId: OutflowCategoryId;
  count: number;
  total: number;
  loanTotal: number;
  hasLoanLike: boolean;
  dates: string[];
  rawVariants: string[];
}

interface CategoryReportItem {
  categoryId: OutflowCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  total: number;
  count: number;
  avgAmount: number;
  pct: number;
  barWidthPct: number;
  refugioTotal: number;
  zakiaTotal: number;
}

const SHORT_MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const SHORT_WEEKDAYS_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function formatMoney(amount: number): string {
  const rounded = Math.round((Number(amount) || 0) * 100) / 100;
  const hasCents = Math.abs(rounded - Math.round(rounded)) > 0.001;
  return `$${rounded.toLocaleString('es-MX', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0
  })}`;
}

function formatDateWithWeekday(dateStr: string): string {
  const parts = (dateStr || '').split('-');
  if (parts.length !== 3) return dateStr;
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
  if (isNaN(d.getTime())) return dateStr;
  return `${SHORT_WEEKDAYS_ES[d.getDay()]} ${d.getDate()} ${SHORT_MONTHS_ES[d.getMonth()]}`;
}

function formatShortDay(dateStr: string): { weekday: string; dayNum: number; monthShort: string } {
  const parts = (dateStr || '').split('-');
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
  return {
    weekday: SHORT_WEEKDAYS_ES[d.getDay()] || '',
    dayNum: d.getDate(),
    monthShort: SHORT_MONTHS_ES[d.getMonth()] || ''
  };
}

function resolveShiftShort(shiftCode?: string, shiftName?: string): string {
  const combined = `${shiftCode || ''} ${shiftName || ''}`.toLowerCase();
  if (combined.includes('1') || combined.includes('mañana') || combined.includes('matutino')) return 'T1';
  if (combined.includes('2') || combined.includes('tarde') || combined.includes('vespertino')) return 'T2';
  return 'Caja';
}

/**
 * Calcula la semana de nómina de Miércoles a Martes (7 días inclusivos: Mié → Mar) para pago en Martes.
 */
export function getWednesdayToTuesdayPayrollWeek(
  anchorDateStr: string,
  offsetWeeks: number = 0
): {
  startWednesday: string;
  endTuesday: string;
  payTuesday: string;
  dates: string[];
} {
  const safeAnchor = /^\d{4}-\d{2}-\d{2}$/.test(anchorDateStr) ? anchorDateStr : getTodayString();
  const p = safeAnchor.split('-');
  const d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10), 12, 0, 0);
  const dow = d.getDay(); // 0=Dom, 1=Lun, 2=Mar, 3=Mié, 4=Jue, 5=Vie, 6=Sáb

  const daysBackToWednesday = (dow - 3 + 7) % 7;

  const baseStart = shiftLocalDate(safeAnchor, -daysBackToWednesday);
  const startWednesday = shiftLocalDate(baseStart, offsetWeeks * 7);
  const endTuesday = shiftLocalDate(startWednesday, 6);
  const payTuesday = endTuesday;

  const dates: string[] = [];
  for (let i = 0; i <= 6; i++) {
    dates.push(shiftLocalDate(startWednesday, i));
  }

  return { startWednesday, endTuesday, payTuesday, dates };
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

export const OutflowsPayrollPanel: React.FC<OutflowsPayrollPanelProps> = ({
  outflows,
  shiftCuts,
  branchScope,
  selectedDate,
  viewYear,
  viewMonthIdx,
  onSelectDate,
  onStepMonth
}) => {
  const todayStr = getTodayString();
  const [periodTab, setPeriodTab] = useState<OutflowsPeriodTab>('mes');
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [rangeStart, setRangeStart] = useState<string>(() => shiftLocalDate(todayStr, -14));
  const [rangeEnd, setRangeEnd] = useState<string>(() => todayStr);

  // Filtros interactivos del reporte homologado
  const [selectedCategory, setSelectedCategory] = useState<OutflowCategoryId | null>(null);
  const [onlyLoans, setOnlyLoans] = useState<boolean>(false);
  const [groupMode, setGroupMode] = useState<'homologado' | 'persona'>('homologado');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
  const [selectedDayInWeek, setSelectedDayInWeek] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [categoryDetailSort, setCategoryDetailSort] = useState<'fecha' | 'monto'>('fecha');
  const [copiedCategoryId, setCopiedCategoryId] = useState<OutflowCategoryId | null>(null);

  // Caché desde Supabase cuando se selecciona un rango personalizado (o semanas fuera del mes visible)
  const rangeCacheRef = useRef<Map<string, HistoryMonthDataset>>(new Map());
  const [extraCloudData, setExtraCloudData] = useState<HistoryMonthDataset | null>(null);
  const [isLoadingCloudRange, setIsLoadingCloudRange] = useState<boolean>(false);

  const normalizedRangeStart = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
  const normalizedRangeEnd = rangeStart <= rangeEnd ? rangeEnd : rangeStart;

  const payrollWeek = useMemo(() => {
    return getWednesdayToTuesdayPayrollWeek(selectedDate || todayStr, weekOffset);
  }, [selectedDate, todayStr, weekOffset]);

  const monthPrefix = `${viewYear}-${String(viewMonthIdx + 1).padStart(2, '0')}`;

  useEffect(() => {
    let fetchStart = '';
    let fetchEnd = '';
    if (periodTab === 'rango') {
      fetchStart = normalizedRangeStart;
      fetchEnd = normalizedRangeEnd;
    } else if (periodTab === 'semana' && weekOffset !== 0) {
      fetchStart = payrollWeek.startWednesday;
      fetchEnd = payrollWeek.endTuesday;
    } else {
      return;
    }

    const cacheKey = `${fetchStart}_${fetchEnd}`;
    const cached = rangeCacheRef.current.get(cacheKey);
    if (cached) {
      setExtraCloudData(cached);
      return;
    }

    let cancelled = false;
    setIsLoadingCloudRange(true);
    fetchHistoryMonthDataset(fetchStart, fetchEnd)
      .then((ds) => {
        if (cancelled) return;
        if (ds) {
          rangeCacheRef.current.set(cacheKey, ds);
          setExtraCloudData(ds);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingCloudRange(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    periodTab,
    normalizedRangeStart,
    normalizedRangeEnd,
    weekOffset,
    payrollWeek.startWednesday,
    payrollWeek.endTuesday
  ]);

  // Combinar y deduplicar TODAS las salidas (tabla outflows + salidas embebidas en cortes de caja + rango nube)
  const allNormalizedOutflows = useMemo<NormalizedOutflow[]>(() => {
    const deletedOutflowIds = getDeletedOutflowIds();
    const deletedCutIds = getDeletedShiftCutIds();

    const byId = new Map<
      string,
      CashOutflowItem & {
        _fallbackDate?: string;
        _fallbackBranch?: 'refugio' | 'zakia';
        _fallbackShift?: string;
      }
    >();

    const register = (
      raw: CashOutflowItem,
      fallbackDate?: string,
      fallbackBranch?: 'refugio' | 'zakia',
      fallbackShift?: string
    ) => {
      if (!raw) return;
      if (raw.id && deletedOutflowIds.has(String(raw.id))) return;
      const amt = Number(raw.amount) || 0;
      if (amt <= 0) return;
      const resolvedDate = extractOutflowDate(raw, fallbackDate);
      const dedupeKey =
        raw.id && String(raw.id).trim()
          ? String(raw.id).trim()
          : `${resolvedDate}|${amt}|${normalizeOutflowText(raw.concept || '')}|${(raw.time || '').trim()}`;

      const prev = byId.get(dedupeKey);
      if (!prev) {
        byId.set(dedupeKey, {
          ...raw,
          date: resolvedDate,
          branch: raw.branch || fallbackBranch || 'refugio',
          shiftName: raw.shiftName || fallbackShift,
          _fallbackDate: fallbackDate,
          _fallbackBranch: fallbackBranch,
          _fallbackShift: fallbackShift
        });
      } else {
        byId.set(dedupeKey, {
          ...prev,
          ...raw,
          date: raw.date || prev.date || resolvedDate,
          recipient: raw.recipient || prev.recipient,
          notes: raw.notes || prev.notes,
          branch: raw.branch || prev.branch || fallbackBranch || 'refugio',
          shiftName: raw.shiftName || prev.shiftName || fallbackShift
        });
      }
    };

    const allCuts = [...(extraCloudData?.shiftCuts || []), ...(shiftCuts || [])];
    for (const cut of allCuts) {
      if (!cut || !Array.isArray(cut.outflows)) continue;
      if ((cut.id && deletedCutIds.has(cut.id)) || (cut.folio && deletedCutIds.has(cut.folio))) continue;
      const cutBranch: 'refugio' | 'zakia' = cut.branch === 'zakia' ? 'zakia' : 'refugio';
      for (const o of cut.outflows) {
        register(o, cut.date, cutBranch, cut.shiftName);
      }
    }

    for (const o of extraCloudData?.outflows || []) {
      register(o);
    }
    for (const o of outflows || []) {
      register(o);
    }

    const result: NormalizedOutflow[] = [];
    for (const [id, o] of byId.entries()) {
      const branch: 'refugio' | 'zakia' = o.branch === 'zakia' ? 'zakia' : 'refugio';
      if (branchScope !== 'todas' && branch !== branchScope) continue;

      const concept = (o.concept || 'Salida de caja').trim();
      const recipient = (o.recipient || '').trim();
      const notes = (o.notes || '').trim();
      const personDisplay = recipient || concept;
      const personKey = normalizeOutflowText(personDisplay) || 'sin_concepto';

      const { categoryId, isLoanLike } = classifyOutflowCategory(concept, recipient, notes);
      const homologated = buildHomologatedConceptLabel(concept, recipient, categoryId);

      result.push({
        id,
        date: extractOutflowDate(o, o._fallbackDate),
        time: (o.time || '').trim(),
        concept,
        recipient,
        personKey,
        personDisplay,
        homologatedKey: homologated.key,
        homologatedLabel: homologated.label,
        categoryId,
        notes,
        amount: Number(o.amount) || 0,
        branch,
        branchLabel: branch === 'zakia' ? 'Zakia' : 'El Refugio',
        shiftShort: resolveShiftShort(o.shiftCode, o.shiftName),
        isLoanLike
      });
    }

    result.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.time.localeCompare(a.time);
    });

    return result;
  }, [outflows, shiftCuts, extraCloudData, branchScope]);

  // Semanas Miércoles → Martes dentro del mes visible (para vista Mensual)
  const monthPayrollWeeks = useMemo(() => {
    const daysInMonth = new Date(viewYear, viewMonthIdx + 1, 0).getDate();
    const firstOfMonth = `${monthPrefix}-01`;
    const lastOfMonth = `${monthPrefix}-${String(daysInMonth).padStart(2, '0')}`;

    const firstObj = new Date(viewYear, viewMonthIdx, 1, 12, 0, 0);
    const dow = firstObj.getDay();
    const backToWed = (dow - 3 + 7) % 7;
    let cursorWednesday = shiftLocalDate(firstOfMonth, -backToWed);

    const weeks: Array<{
      startWednesday: string;
      endTuesday: string;
      payTuesday: string;
      total: number;
      loanTotal: number;
      count: number;
    }> = [];

    for (let i = 0; i < 6; i++) {
      const endTuesday = shiftLocalDate(cursorWednesday, 6);
      if (cursorWednesday > lastOfMonth) break;

      const inWeek = allNormalizedOutflows.filter(
        (o) => o.date >= cursorWednesday && o.date <= endTuesday
      );
      const total = inWeek.reduce((s, o) => s + o.amount, 0);
      const loanTotal = inWeek.filter((o) => o.isLoanLike).reduce((s, o) => s + o.amount, 0);

      weeks.push({
        startWednesday: cursorWednesday,
        endTuesday,
        payTuesday: endTuesday,
        total,
        loanTotal,
        count: inWeek.length
      });

      cursorWednesday = shiftLocalDate(cursorWednesday, 7);
    }

    return weeks;
  }, [viewYear, viewMonthIdx, monthPrefix, allNormalizedOutflows]);

  // Filtrar salidas por el período activo (Día / Semana Mié–Mar / Mes / Rango)
  const periodOutflows = useMemo(() => {
    if (periodTab === 'dia') {
      const target = selectedDate || todayStr;
      return allNormalizedOutflows.filter((o) => o.date === target);
    }
    if (periodTab === 'semana') {
      return allNormalizedOutflows.filter(
        (o) => o.date >= payrollWeek.startWednesday && o.date <= payrollWeek.endTuesday
      );
    }
    if (periodTab === 'rango') {
      return allNormalizedOutflows.filter(
        (o) => o.date >= normalizedRangeStart && o.date <= normalizedRangeEnd
      );
    }
    return allNormalizedOutflows.filter((o) => o.date.startsWith(monthPrefix));
  }, [
    allNormalizedOutflows,
    periodTab,
    selectedDate,
    todayStr,
    payrollWeek,
    monthPrefix,
    normalizedRangeStart,
    normalizedRangeEnd
  ]);

  // Reporte Homologado por Rubro (¿En dónde se está yendo el dinero?)
  const categoryReport = useMemo<CategoryReportItem[]>(() => {
    const map = new Map<
      OutflowCategoryId,
      { total: number; count: number; refugioTotal: number; zakiaTotal: number }
    >();

    let grandTotal = 0;
    for (const o of periodOutflows) {
      grandTotal += o.amount;
      let cur = map.get(o.categoryId);
      if (!cur) {
        cur = { total: 0, count: 0, refugioTotal: 0, zakiaTotal: 0 };
        map.set(o.categoryId, cur);
      }
      cur.total += o.amount;
      cur.count += 1;
      if (o.branch === 'zakia') cur.zakiaTotal += o.amount;
      else cur.refugioTotal += o.amount;
    }

    const sorted = Array.from(map.entries())
      .map(([catId, stats]) => {
        const meta = OUTFLOW_CATEGORIES[catId];
        return {
          categoryId: catId,
          label: meta.label,
          shortLabel: meta.shortLabel,
          description: meta.description,
          total: stats.total,
          count: stats.count,
          avgAmount: stats.count > 0 ? stats.total / stats.count : 0,
          pct: grandTotal > 0 ? (stats.total / grandTotal) * 100 : 0,
          barWidthPct: 0,
          refugioTotal: stats.refugioTotal,
          zakiaTotal: stats.zakiaTotal
        };
      })
      .sort((a, b) => b.total - a.total || b.count - a.count);

    const maxTotal = sorted[0]?.total || 1;
    for (const item of sorted) {
      item.barWidthPct = Math.max(6, Math.round((item.total / maxTotal) * 100));
    }

    return sorted;
  }, [periodOutflows]);

  // Desglose por sucursal del período
  const branchTotals = useMemo(() => {
    let refugio = 0;
    let zakia = 0;
    for (const o of periodOutflows) {
      if (o.branch === 'zakia') zakia += o.amount;
      else refugio += o.amount;
    }
    const total = refugio + zakia;
    return {
      refugio,
      zakia,
      total,
      refugioPct: total > 0 ? Math.round((refugio / total) * 100) : 0,
      zakiaPct: total > 0 ? Math.round((zakia / total) * 100) : 0
    };
  }, [periodOutflows]);

  // Totales por cada uno de los 7 días de la semana Mié → Mar
  const weekDaysBreakdown = useMemo(() => {
    return payrollWeek.dates.map((dateStr, idx) => {
      const list =
        periodTab === 'semana'
          ? periodOutflows.filter((o) => o.date === dateStr)
          : allNormalizedOutflows.filter((o) => o.date === dateStr);
      const total = list.reduce((s, o) => s + o.amount, 0);
      const { weekday, dayNum, monthShort } = formatShortDay(dateStr);
      return {
        date: dateStr,
        weekday,
        dayNum,
        monthShort,
        isOpeningWednesday: idx === 0,
        isClosingTuesday: idx === 6,
        count: list.length,
        total
      };
    });
  }, [payrollWeek.dates, periodTab, periodOutflows, allNormalizedOutflows]);

  // Aplicar filtros: categoría homologada, solo préstamos, día de la semana y buscador
  const filteredOutflows = useMemo(() => {
    const q = normalizeOutflowText(searchQuery);
    return periodOutflows.filter((o) => {
      if (selectedCategory && o.categoryId !== selectedCategory) return false;
      if (onlyLoans && !o.isLoanLike) return false;
      if (periodTab === 'semana' && selectedDayInWeek && o.date !== selectedDayInWeek) return false;
      if (q) {
        const catLabel = OUTFLOW_CATEGORIES[o.categoryId].label;
        const hay = normalizeOutflowText(
          `${o.concept} ${o.homologatedLabel} ${catLabel} ${o.recipient} ${o.notes} ${o.branchLabel} ${o.date}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [periodOutflows, selectedCategory, onlyLoans, searchQuery, periodTab, selectedDayInWeek]);

  // Agrupado izquierdo: Homologado (junta variaciones como "taxi" / "Taxis") o Por Persona (descuento martes)
  const groupedSummaries = useMemo<GroupedSummary[]>(() => {
    const map = new Map<string, GroupedSummary>();
    for (const o of filteredOutflows) {
      const key = groupMode === 'homologado' ? o.homologatedKey : o.personKey;
      const label = groupMode === 'homologado' ? o.homologatedLabel : o.personDisplay;
      let cur = map.get(key);
      if (!cur) {
        cur = {
          key,
          label,
          categoryId: o.categoryId,
          count: 0,
          total: 0,
          loanTotal: 0,
          hasLoanLike: false,
          dates: [],
          rawVariants: []
        };
        map.set(key, cur);
      }
      cur.count += 1;
      cur.total += o.amount;
      if (o.isLoanLike) {
        cur.loanTotal += o.amount;
        cur.hasLoanLike = true;
      }
      if (!cur.dates.includes(o.date)) {
        cur.dates.push(o.date);
      }
      if (o.concept && !cur.rawVariants.includes(o.concept)) {
        cur.rawVariants.push(o.concept);
      }
    }
    for (const g of map.values()) {
      g.dates.sort((a, b) => a.localeCompare(b));
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total || b.count - a.count);
  }, [filteredOutflows, groupMode]);

  // Lista final detallada
  const visibleRows = useMemo(() => {
    if (!selectedGroupKey) return filteredOutflows;
    return filteredOutflows.filter((o) =>
      groupMode === 'homologado' ? o.homologatedKey === selectedGroupKey : o.personKey === selectedGroupKey
    );
  }, [filteredOutflows, selectedGroupKey, groupMode]);

  const summaryTotals = useMemo(() => {
    const totalAll = periodOutflows.reduce((s, o) => s + o.amount, 0);
    const totalLoans = periodOutflows
      .filter((o) => o.categoryId === 'prestamos' || o.isLoanLike)
      .reduce((s, o) => s + o.amount, 0);
    const loansCount = periodOutflows.filter(
      (o) => o.categoryId === 'prestamos' || o.isLoanLike
    ).length;
    const totalTaxis = periodOutflows
      .filter((o) => o.categoryId === 'taxis')
      .reduce((s, o) => s + o.amount, 0);
    const taxisCount = periodOutflows.filter((o) => o.categoryId === 'taxis').length;
    const filteredTotal = visibleRows.reduce((s, o) => s + o.amount, 0);
    return {
      totalAll,
      countAll: periodOutflows.length,
      totalLoans,
      loansCount,
      totalTaxis,
      taxisCount,
      filteredTotal,
      filteredCount: visibleRows.length
    };
  }, [periodOutflows, visibleRows]);

  const activePeriodTitle = useMemo(() => {
    if (periodTab === 'dia') {
      return `Día: ${formatDateWithWeekday(selectedDate || todayStr)}`;
    }
    if (periodTab === 'semana') {
      return `Semana Mié → Mar: ${formatDateWithWeekday(payrollWeek.startWednesday)} al ${formatDateWithWeekday(payrollWeek.endTuesday)}`;
    }
    if (periodTab === 'rango') {
      return `Rango: ${formatDateWithWeekday(normalizedRangeStart)} al ${formatDateWithWeekday(normalizedRangeEnd)}`;
    }
    return `Mes: ${MONTH_NAMES_ES[viewMonthIdx]} ${viewYear}`;
  }, [
    periodTab,
    selectedDate,
    todayStr,
    payrollWeek,
    viewMonthIdx,
    viewYear,
    normalizedRangeStart,
    normalizedRangeEnd
  ]);

  const handleJumpToPayrollWeek = (targetStartWednesday: string) => {
    setWeekOffset(0);
    setSelectedDayInWeek(null);
    setSelectedGroupKey(null);
    if (onSelectDate) onSelectDate(targetStartWednesday);
    setPeriodTab('semana');
  };

  const handleCopySummary = () => {
    const lines: string[] = [];
    lines.push(`REPORTE DE SALIDAS HOMOLOGADO — ${activePeriodTitle.toUpperCase()}`);
    if (branchScope !== 'todas') {
      lines.push(`Sucursal: ${branchScope === 'zakia' ? 'Zakia' : 'El Refugio'}`);
    } else if (branchTotals.total > 0) {
      lines.push(
        `El Refugio: ${formatMoney(branchTotals.refugio)} (${branchTotals.refugioPct}%) · Zakia: ${formatMoney(branchTotals.zakia)} (${branchTotals.zakiaPct}%)`
      );
    }
    if (periodTab === 'semana') {
      lines.push(`Nómina / Pago Martes: ${formatDateWithWeekday(payrollWeek.payTuesday)}`);
    }
    lines.push(`TOTAL SALIDAS: -${formatMoney(summaryTotals.totalAll)} (${summaryTotals.countAll} movimientos)`);
    lines.push('');

    if (categoryReport.length > 0) {
      lines.push('¿EN DÓNDE SE ESTÁ YENDO EL DINERO? (POR RUBRO):');
      for (const cat of categoryReport) {
        lines.push(
          `• ${cat.label}: -${formatMoney(cat.total)} (${cat.pct.toFixed(1)}% · ${cat.count} mov.)`
        );
      }
      lines.push('');
    }

    if (groupedSummaries.length > 0) {
      lines.push(
        groupMode === 'homologado'
          ? 'TOP CONCEPTOS HOMOLOGADOS:'
          : 'RESUMEN PARA DESCUENTO POR PERSONA / CONCEPTO:'
      );
      for (const g of groupedSummaries.slice(0, 20)) {
        const datesList = g.dates.map(formatDateWithWeekday).join(', ');
        lines.push(
          `• ${g.label}: -${formatMoney(g.total)} (${g.count} salida${g.count === 1 ? '' : 's'} · ${datesList})`
        );
      }
      lines.push('');
    }

    if (visibleRows.length > 0 && visibleRows.length <= 60) {
      lines.push('DETALLE DE MOVIMIENTOS:');
      for (const row of visibleRows) {
        const cat = OUTFLOW_CATEGORIES[row.categoryId].shortLabel;
        const rec = row.recipient ? ` [${row.recipient}]` : '';
        const note = row.notes ? ` (${row.notes})` : '';
        lines.push(
          `- ${formatDateWithWeekday(row.date)} · [${cat}] ${row.concept}${rec}: -${formatMoney(row.amount)} (${row.branchLabel} ${row.shiftShort})${note}`
        );
      }
    }

    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => {
          setCopiedSummary(true);
          setTimeout(() => setCopiedSummary(false), 2400);
        })
        .catch(() => {});
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Fecha',
      'Hora',
      'Sucursal',
      'Turno',
      'Rubro Homologado',
      'Concepto Homologado',
      'Recibio / Persona',
      'Concepto Original',
      'Monto',
      'Notas'
    ];
    const csvRows = [
      headers.join(','),
      ...visibleRows.map((r) =>
        [
          r.date,
          r.time,
          r.branchLabel,
          r.shiftShort,
          `"${OUTFLOW_CATEGORIES[r.categoryId].label.replace(/"/g, '""')}"`,
          `"${r.homologatedLabel.replace(/"/g, '""')}"`,
          `"${(r.recipient || '').replace(/"/g, '""')}"`,
          `"${r.concept.replace(/"/g, '""')}"`,
          r.amount,
          `"${r.notes.replace(/"/g, '""')}"`
        ].join(',')
      )
    ];

    const blob = new Blob(['\ufeff' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug =
      periodTab === 'dia'
        ? selectedDate || todayStr
        : periodTab === 'semana'
        ? `mie_${payrollWeek.startWednesday}_a_mar_${payrollWeek.endTuesday}`
        : periodTab === 'rango'
        ? `${normalizedRangeStart}_a_${normalizedRangeEnd}`
        : monthPrefix;
    a.download = `reporte_salidas_homologado_${slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const topLeak = categoryReport[0] || null;

  return (
    <section
      id="outflows-payroll-panel"
      className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
    >
      {/* CABECERA: TÍTULO + TABS DÍA / SEMANA (MIÉ–MAR) / MES / RANGO + ACCIONES */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
            <ArrowDownCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Reporte de Salidas Homologado y Préstamos
              </h2>
              {periodTab === 'semana' && (
                <span className="text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                  Pago Martes: {formatDateWithWeekday(payrollWeek.payTuesday)}
                </span>
              )}
              {isLoadingCloudRange && (
                <span className="text-[11px] font-medium text-slate-500 inline-flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  Cargando salidas...
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {activePeriodTitle}
              {branchScope !== 'todas'
                ? ` · ${branchScope === 'zakia' ? 'Zakia' : 'El Refugio'}`
                : ' · Todas las sucursales'}
              {topLeak && (
                <>
                  {' · Mayor fuga: '}
                  <strong className="text-rose-700 font-semibold">
                    {topLeak.shortLabel} ({formatMoney(topLeak.total)}, {topLeak.pct.toFixed(0)}%)
                  </strong>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Selector Por Día / Semana (Mié–Mar) / Por Mes / Rango */}
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
            {([
              { id: 'dia', label: 'Por Día' },
              { id: 'semana', label: 'Semana (Mié–Mar)' },
              { id: 'mes', label: 'Por Mes' },
              { id: 'rango', label: 'Rango' }
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPeriodTab(tab.id);
                  setSelectedDayInWeek(null);
                  setSelectedGroupKey(null);
                }}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  periodTab === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            disabled={periodOutflows.length === 0}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
            title="Copiar reporte homologado de salidas para WhatsApp"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700">Copiado</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar reporte</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={visibleRows.length === 0}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
            title="Descargar reporte homologado en Excel (CSV)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* BARRA DE NAVEGACIÓN DE FECHA / SEMANA / MES / RANGO + KPIs RÁPIDOS */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/80 border border-slate-200/80 rounded-xl px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {periodTab === 'dia' && (
            <>
              <button
                type="button"
                onClick={() => onSelectDate && onSelectDate(shiftLocalDate(selectedDate || todayStr, -1))}
                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                aria-label="Día anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>{formatDateWithWeekday(selectedDate || todayStr)}</span>
              </div>
              <button
                type="button"
                onClick={() => onSelectDate && onSelectDate(shiftLocalDate(selectedDate || todayStr, 1))}
                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                aria-label="Día siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {selectedDate !== todayStr && onSelectDate && (
                <button
                  type="button"
                  onClick={() => onSelectDate(todayStr)}
                  className="text-xs font-semibold text-[#1A73E8] hover:underline px-1.5 cursor-pointer"
                >
                  Hoy
                </button>
              )}
            </>
          )}

          {periodTab === 'semana' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setWeekOffset((w) => w - 1);
                  setSelectedDayInWeek(null);
                  setSelectedGroupKey(null);
                }}
                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                aria-label="Semana anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-rose-600" />
                <span>
                  {formatDateWithWeekday(payrollWeek.startWednesday)} →{' '}
                  {formatDateWithWeekday(payrollWeek.endTuesday)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWeekOffset((w) => w + 1);
                  setSelectedDayInWeek(null);
                  setSelectedGroupKey(null);
                }}
                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                aria-label="Semana siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {weekOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setWeekOffset(0);
                    setSelectedDayInWeek(null);
                  }}
                  className="text-xs font-semibold text-[#1A73E8] hover:underline px-1.5 cursor-pointer"
                >
                  Semana actual
                </button>
              )}
            </>
          )}

          {periodTab === 'mes' && (
            <>
              <button
                type="button"
                onClick={() => onStepMonth && onStepMonth(-1)}
                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                aria-label="Mes anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 capitalize flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {MONTH_NAMES_ES[viewMonthIdx]} {viewYear}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onStepMonth && onStepMonth(1)}
                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                aria-label="Mes siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}

          {periodTab === 'rango' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-600">Del</span>
              <input
                type="date"
                value={rangeStart}
                onChange={(e) => {
                  if (e.target.value) setRangeStart(e.target.value);
                }}
                className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900"
              />
              <span className="font-semibold text-slate-600">al</span>
              <input
                type="date"
                value={rangeEnd}
                onChange={(e) => {
                  if (e.target.value) setRangeEnd(e.target.value);
                }}
                className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900"
              />
            </div>
          )}
        </div>

        {/* Totales rápidos del período */}
        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">Total salidas:</span>
            <strong className="text-rose-700 font-bold text-sm">
              -{formatMoney(summaryTotals.totalAll)}
            </strong>
            <span className="text-slate-400">({summaryTotals.countAll})</span>
          </div>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">Préstamos:</span>
            <strong className="text-amber-800 font-bold text-sm">
              -{formatMoney(summaryTotals.totalLoans)}
            </strong>
            <span className="text-slate-400">({summaryTotals.loansCount})</span>
          </div>
          {summaryTotals.totalTaxis > 0 && (
            <>
              <span className="text-slate-300 hidden sm:inline">|</span>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">Taxis / Uber:</span>
                <strong className="text-sky-800 font-bold text-sm">
                  -{formatMoney(summaryTotals.totalTaxis)}
                </strong>
                <span className="text-slate-400">({summaryTotals.taxisCount})</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* REPORTE VISUAL HOMOLOGADO: ¿EN DÓNDE SE ESTÁ YENDO EL DINERO? */}
      {categoryReport.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <BarChart3 className="w-4 h-4 text-rose-700 shrink-0" />
              <h3 className="text-xs font-bold text-slate-900">
                ¿En dónde se están yendo las salidas? (Homologado por rubro)
              </h3>
              <span className="text-[11px] text-slate-500">
                · Toca un monto para ver su desglose
              </span>
            </div>

            {branchScope === 'todas' && branchTotals.total > 0 && (
              <div className="flex items-center gap-2 text-[11px] tabular-nums">
                <span className="text-slate-600">
                  El Refugio:{' '}
                  <strong className="text-slate-900">
                    {formatMoney(branchTotals.refugio)} ({branchTotals.refugioPct}%)
                  </strong>
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-600">
                  Zakia:{' '}
                  <strong className="text-slate-900">
                    {formatMoney(branchTotals.zakia)} ({branchTotals.zakiaPct}%)
                  </strong>
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {categoryReport.map((cat) => {
              const meta = OUTFLOW_CATEGORIES[cat.categoryId];
              const isSelected = selectedCategory === cat.categoryId;

              const catItems = isSelected
                ? periodOutflows
                    .filter((o) => o.categoryId === cat.categoryId)
                    .sort((a, b) => {
                      if (categoryDetailSort === 'monto') {
                        return b.amount - a.amount || b.date.localeCompare(a.date);
                      }
                      if (a.date !== b.date) return b.date.localeCompare(a.date);
                      return b.time.localeCompare(a.time);
                    })
                : [];

              const handleCopyCat = () => {
                const lines = [
                  `${cat.label.toUpperCase()} — ${activePeriodTitle.toUpperCase()}`,
                  `Total: -${formatMoney(cat.total)} (${cat.count} ${cat.count === 1 ? 'salida' : 'salidas'})`,
                  ''
                ];
                for (const item of catItems) {
                  const rec = item.recipient ? ` [${item.recipient}]` : '';
                  const note = item.notes ? ` (${item.notes})` : '';
                  lines.push(
                    `• ${formatDateWithWeekday(item.date)} · ${item.concept}${rec}: -${formatMoney(item.amount)} (${item.branchLabel})${note}`
                  );
                }
                if (navigator.clipboard && navigator.clipboard.writeText) {
                  navigator.clipboard
                    .writeText(lines.join('\n'))
                    .then(() => {
                      setCopiedCategoryId(cat.categoryId);
                      setTimeout(() => setCopiedCategoryId(null), 2000);
                    })
                    .catch(() => {});
                }
              };

              return (
                <div
                  key={cat.categoryId}
                  className={`rounded-xl border transition-all overflow-hidden ${
                    isSelected
                      ? `${meta.cardActiveClass} sm:col-span-2 lg:col-span-3 shadow-xs`
                      : 'bg-white hover:bg-slate-50 border-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory(isSelected ? null : cat.categoryId);
                      setOnlyLoans(false);
                      setSelectedGroupKey(null);
                    }}
                    className="w-full p-2.5 text-left cursor-pointer"
                    title={cat.description}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${meta.dotClass}`} />
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {cat.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-sm font-black text-rose-700 tabular-nums">
                          -{formatMoney(cat.total)}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 transition-transform ${
                            isSelected ? 'rotate-180 text-slate-800' : ''
                          }`}
                        />
                      </div>
                    </div>

                    {/* Barra proporcional */}
                    <div className="mt-1.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${meta.barClass}`}
                        style={{ width: `${cat.barWidthPct}%` }}
                      />
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500 tabular-nums">
                      <span>
                        <strong className="text-slate-800">{cat.pct.toFixed(1)}%</strong> ·{' '}
                        {cat.count} {cat.count === 1 ? 'salida' : 'salidas'} · prom.{' '}
                        {formatMoney(cat.avgAmount)}
                      </span>
                      {branchScope === 'todas' && cat.refugioTotal > 0 && cat.zakiaTotal > 0 && (
                        <span className="text-[10px] text-slate-500 whitespace-nowrap">
                          Ref {formatMoney(cat.refugioTotal)} / Zak {formatMoney(cat.zakiaTotal)}
                        </span>
                      )}
                    </div>
                  </button>

                  {/* DESGLOSE INMEDIATO AL TOCAR EL RUBRO / MONTO (FECHA, CONCEPTO Y MONTO) */}
                  {isSelected && (
                    <div className="border-t border-slate-200/90 bg-white">
                      <div className="px-3 py-2 bg-slate-50/90 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-bold text-slate-700">
                          Desglose de {cat.label} · {activePeriodTitle} ({catItems.length})
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <div className="inline-flex items-center bg-slate-200/70 p-0.5 rounded-lg text-[10.5px] font-bold">
                            <button
                              type="button"
                              onClick={() => setCategoryDetailSort('fecha')}
                              className={`px-2 py-0.5 rounded-md cursor-pointer ${
                                categoryDetailSort === 'fecha'
                                  ? 'bg-white text-slate-900 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Por fecha
                            </button>
                            <button
                              type="button"
                              onClick={() => setCategoryDetailSort('monto')}
                              className={`px-2 py-0.5 rounded-md cursor-pointer ${
                                categoryDetailSort === 'monto'
                                  ? 'bg-white text-slate-900 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Mayor monto
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={handleCopyCat}
                            className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[10.5px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedCategoryId === cat.categoryId ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span className="text-emerald-700">Copiado</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copiar</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setSelectedCategory(null)}
                            className="p-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 cursor-pointer"
                            aria-label="Cerrar desglose"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
                        {catItems.map((item) => (
                          <div
                            key={item.id}
                            className="px-3 py-2 flex items-start justify-between gap-3 hover:bg-slate-50/80"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-slate-900 break-words">
                                {item.concept}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span className="font-semibold text-slate-700">
                                  {formatDateWithWeekday(item.date)}
                                </span>
                                {item.time && <span className="tabular-nums">{item.time}</span>}
                                <span>·</span>
                                <span>
                                  {item.branchLabel} ({item.shiftShort})
                                </span>
                                {item.recipient && (
                                  <>
                                    <span>·</span>
                                    <span className="font-semibold text-slate-700">
                                      Recibió: {item.recipient}
                                    </span>
                                  </>
                                )}
                              </div>
                              {item.notes && (
                                <div className="text-[11px] text-slate-500 italic mt-0.5 break-words">
                                  {item.notes}
                                </div>
                              )}
                            </div>

                            <div className="text-sm font-black text-rose-700 tabular-nums shrink-0 pt-0.5">
                              -{formatMoney(item.amount)}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="px-3 py-2 bg-slate-900 text-white flex items-center justify-between gap-2 text-xs font-bold tabular-nums">
                        <span>
                          Total {cat.label} ({catItems.length}{' '}
                          {catItems.length === 1 ? 'salida' : 'salidas'})
                        </span>
                        <span className="text-rose-300">-{formatMoney(cat.total)}</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TIRA DE 7 DÍAS (MIÉ → MAR) EN VISTA SEMANAL */}
      {periodTab === 'semana' && (
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
          {weekDaysBreakdown.map((day) => {
            const isSelected = selectedDayInWeek === day.date;
            const isToday = day.date === todayStr;
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => setSelectedDayInWeek(isSelected ? null : day.date)}
                className={`rounded-xl px-2 py-2 border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : day.total > 0
                    ? 'bg-rose-50/60 hover:bg-rose-50 border-rose-200 text-slate-900'
                    : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-500'
                }`}
                title={`Filtrar salidas del ${day.weekday} ${day.dayNum} ${day.monthShort}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[10px] font-bold uppercase ${
                      isSelected
                        ? 'text-slate-300'
                        : day.isOpeningWednesday || day.isClosingTuesday
                        ? 'text-rose-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {day.weekday} {day.dayNum}
                  </span>
                  {isToday && (
                    <span
                      className={`text-[9px] font-bold px-1 rounded ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      Hoy
                    </span>
                  )}
                </div>
                <div
                  className={`text-xs font-bold tabular-nums mt-1 ${
                    isSelected
                      ? 'text-white'
                      : day.total > 0
                      ? 'text-rose-700'
                      : 'text-slate-300'
                  }`}
                >
                  {day.total > 0 ? `-${formatMoney(day.total)}` : '$0'}
                </div>
                <div
                  className={`text-[10px] tabular-nums ${
                    isSelected ? 'text-slate-300' : 'text-slate-400'
                  }`}
                >
                  {day.count > 0 ? `${day.count} sal.` : 'Sin mov.'}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* BLOQUES SEMANALES MIÉRCOLES → MARTES DEL MES (EN VISTA POR MES) */}
      {periodTab === 'mes' && monthPayrollWeeks.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {monthPayrollWeeks.map((w) => (
            <button
              key={w.startWednesday}
              type="button"
              onClick={() => handleJumpToPayrollWeek(w.startWednesday)}
              className="rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-amber-50/70 hover:border-amber-300 px-3 py-2 text-left transition-colors cursor-pointer"
              title="Clic para abrir el desglose de esta semana Miércoles a Martes"
            >
              <div className="text-[11px] font-bold text-slate-800">
                {formatDateWithWeekday(w.startWednesday)} → {formatDateWithWeekday(w.endTuesday)}
              </div>
              <div className="text-[10px] text-amber-800 font-medium mt-0.5">
                Pago: {formatDateWithWeekday(w.payTuesday)}
              </div>
              <div className="flex items-baseline justify-between gap-2 mt-1.5 tabular-nums">
                <span className={`text-sm font-bold ${w.total > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
                  {w.total > 0 ? `-${formatMoney(w.total)}` : '$0'}
                </span>
                <span className="text-[10px] text-slate-500">
                  {w.count} salida{w.count === 1 ? '' : 's'}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* BARRA DE FILTROS: TODAS VS PRÉSTAMOS + CHIPS ACTIVOS + BUSCADOR */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setOnlyLoans(false);
                setSelectedCategory(null);
                setSelectedGroupKey(null);
              }}
              className={`px-2.5 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                !onlyLoans && !selectedCategory
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todas ({summaryTotals.countAll})
            </button>
            <button
              type="button"
              onClick={() => {
                setOnlyLoans(true);
                setSelectedCategory(null);
                setSelectedGroupKey(null);
              }}
              className={`px-2.5 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                onlyLoans
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Préstamos / Vales ({summaryTotals.loansCount})
            </button>
          </div>

          {selectedCategory && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(null);
                setSelectedGroupKey(null);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-bold cursor-pointer ${OUTFLOW_CATEGORIES[selectedCategory].badgeClass}`}
            >
              <span>Rubro: {OUTFLOW_CATEGORIES[selectedCategory].label}</span>
              <X className="w-3 h-3" />
            </button>
          )}

          {selectedDayInWeek && (
            <button
              type="button"
              onClick={() => setSelectedDayInWeek(null)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 text-white text-[11px] font-semibold cursor-pointer"
            >
              <span>Día: {formatDateWithWeekday(selectedDayInWeek)}</span>
              <X className="w-3 h-3" />
            </button>
          )}

          {selectedGroupKey && (
            <button
              type="button"
              onClick={() => setSelectedGroupKey(null)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-100 text-amber-950 border border-amber-300 text-[11px] font-semibold cursor-pointer"
            >
              <span>
                {groupMode === 'homologado' ? 'Concepto' : 'Persona'}:{' '}
                {groupedSummaries.find((g) => g.key === selectedGroupKey)?.label || ''}
              </span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar taxi, préstamo, empleado..."
            className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-7 py-1.5 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Limpiar búsqueda"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* CONTENIDO PRINCIPAL: AGRUPADO HOMOLOGADO/PERSONA (IZQ) + LISTADO DETALLADO (DER) */}
      {filteredOutflows.length === 0 ? (
        <div className="py-10 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
          <Wallet className="w-7 h-7 text-slate-300 mx-auto mb-1.5" />
          <p className="text-xs font-semibold text-slate-600">
            No hay salidas de caja registradas con estos filtros.
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Las salidas y préstamos capturados en Corte de Caja aparecen aquí automáticamente.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* COLUMNA IZQUIERDA: TOP CONCEPTOS HOMOLOGADOS O DESCUENTOS POR PERSONA */}
          <div className="lg:col-span-4 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="bg-slate-50 px-2.5 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="inline-flex items-center bg-slate-200/70 p-0.5 rounded-lg text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setGroupMode('homologado');
                    setSelectedGroupKey(null);
                  }}
                  className={`px-2 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    groupMode === 'homologado'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>Homologados</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGroupMode('persona');
                    setSelectedGroupKey(null);
                  }}
                  className={`px-2 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    groupMode === 'persona'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <User className="w-3 h-3" />
                  <span>Por Persona</span>
                </button>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {groupedSummaries.length}
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto">
              {groupedSummaries.map((group) => {
                const isSelected = selectedGroupKey === group.key;
                const catMeta = OUTFLOW_CATEGORIES[group.categoryId];
                const formattedDates = group.dates.map(formatDateWithWeekday);
                const datesLabel =
                  formattedDates.length <= 2
                    ? formattedDates.join(', ')
                    : `${formattedDates.slice(0, 2).join(', ')} +${formattedDates.length - 2} días`;
                return (
                  <button
                    key={group.key}
                    type="button"
                    onClick={() => setSelectedGroupKey(isSelected ? null : group.key)}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected ? 'bg-amber-50' : 'hover:bg-slate-50'
                    }`}
                    title={
                      group.rawVariants.length > 1
                        ? `Incluye: ${group.rawVariants.join(' · ')}`
                        : formattedDates.join(' · ')
                    }
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${catMeta.dotClass}`} />
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {group.label}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1">
                        <span className="font-semibold text-slate-600">{catMeta.shortLabel}</span>
                        <span>·</span>
                        <span>
                          {group.count} {group.count === 1 ? 'salida' : 'salidas'}
                        </span>
                        <span>·</span>
                        <span className="text-slate-600">{datesLabel}</span>
                      </div>
                    </div>
                    <div className="text-xs font-bold text-rose-700 tabular-nums shrink-0">
                      -{formatMoney(group.total)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* COLUMNA DERECHA: LISTADO DETALLADO DE SALIDAS */}
          <div className="lg:col-span-8 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                Listado detallado ({visibleRows.length} movimiento{visibleRows.length === 1 ? '' : 's'})
              </span>
              <span className="text-xs font-bold text-rose-700 tabular-nums">
                Total listado: -{formatMoney(summaryTotals.filteredTotal)}
              </span>
            </div>

            <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/90 text-slate-600 font-bold uppercase text-[10px] sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5 whitespace-nowrap">Fecha / Hora</th>
                    <th className="py-2 px-2.5">Rubro y Concepto</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Recibió</th>
                    <th className="py-2 px-2 whitespace-nowrap">Caja</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row) => {
                    const catMeta = OUTFLOW_CATEGORIES[row.categoryId];
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-2.5 whitespace-nowrap align-top">
                          <div className="font-semibold text-slate-900">
                            {formatDateWithWeekday(row.date)}
                          </div>
                          <div className="text-[10.5px] text-slate-400 tabular-nums">
                            {row.time || '—'}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 align-top">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[9.5px] font-bold border px-1.5 py-0.2 rounded shrink-0 ${catMeta.badgeClass}`}
                            >
                              {catMeta.shortLabel}
                            </span>
                            <span className="font-semibold text-slate-900">{row.concept}</span>
                          </div>
                          {row.notes && (
                            <div className="text-[11px] text-slate-500 mt-0.5">{row.notes}</div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap align-top">
                          <span className="font-medium text-slate-700">{row.recipient || '—'}</span>
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap align-top">
                          <div className="text-[11px] font-semibold text-slate-700">
                            {row.branchLabel}
                          </div>
                          <div className="text-[10px] text-slate-400">{row.shiftShort}</div>
                        </td>
                        <td className="py-2 px-2.5 text-right whitespace-nowrap align-top font-bold text-rose-700 tabular-nums">
                          -{formatMoney(row.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-bold text-xs sticky bottom-0">
                  <tr>
                    <td className="py-2 px-2.5" colSpan={4}>
                      TOTAL SALIDAS ({visibleRows.length})
                    </td>
                    <td className="py-2 px-2.5 text-right tabular-nums text-rose-300">
                      -{formatMoney(summaryTotals.filteredTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
