import React, { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  Search,
  User,
  Wallet,
  X
} from 'lucide-react';
import { CashOutflowItem, ShiftCutRecord } from '../../types';
import { formatLocalDate, getTodayString, shiftLocalDate } from '../../utils/storage';
import { MONTH_NAMES_ES } from '../../utils/salesAnalyticsUtils';

export type OutflowsPeriodTab = 'dia' | 'semana' | 'mes';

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
  notes: string;
  amount: number;
  branch: 'refugio' | 'zakia';
  branchLabel: string;
  shiftShort: string;
  isLoanLike: boolean;
}

interface PersonSummary {
  personKey: string;
  personDisplay: string;
  count: number;
  total: number;
  loanTotal: number;
  hasLoanLike: boolean;
  dates: string[];
}

const SHORT_MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const SHORT_WEEKDAYS_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const LOAN_KEYWORDS = [
  'prestamo',
  'vale',
  'adelanto',
  'anticipo',
  'a cuenta',
  'descuento',
  'nomina',
  'sueldo',
  'quincena',
  'raya',
  'personal',
  'empleado',
  'panadero',
  'cajera',
  'cajero',
  'chofer',
  'repartidor',
  'ayudante'
];

const SUPPLIER_KEYWORDS = [
  'gas',
  'harina',
  'huevo',
  'leche',
  'mantequilla',
  'bolsa',
  'agua',
  'luz',
  'cfe',
  'hielo',
  'gasolina',
  'refaccion',
  'limpieza',
  'jabon',
  'cloro',
  'servilleta',
  'papel',
  'queso',
  'crema',
  'azucar',
  'sal',
  'levadura',
  'proveedor',
  'dialpa',
  'envio',
  'paqueteria',
  'renta',
  'internet',
  'basura'
];

function normalizeText(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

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

function detectLoanLike(concept: string, recipient: string, notes: string): boolean {
  const hay = normalizeText(`${concept} ${notes}`);
  if (LOAN_KEYWORDS.some((kw) => hay.includes(kw))) return true;
  if (recipient.trim()) {
    const recNorm = normalizeText(`${concept} ${recipient}`);
    const looksLikeSupplier = SUPPLIER_KEYWORDS.some((kw) => recNorm.includes(kw));
    if (!looksLikeSupplier) return true;
  }
  return false;
}

/**
 * Calcula la semana de nómina de Lunes a Lunes (8 días inclusivos: Lun → Lun) para pago en Martes.
 * - Miércoles..Domingo: inicia el Lunes de esa misma semana y cierra el siguiente Lunes (pago: Martes).
 * - Lunes: día de cierre antes del pago del Martes, por lo que muestra del Lunes anterior a este Lunes.
 * - Martes: día de pago, por lo que muestra la semana recién cerrada (Lunes anterior → Lunes de ayer).
 */
export function getMondayToMondayPayrollWeek(
  anchorDateStr: string,
  offsetWeeks: number = 0
): {
  startMonday: string;
  endMonday: string;
  payTuesday: string;
  dates: string[];
} {
  const safeAnchor = /^\d{4}-\d{2}-\d{2}$/.test(anchorDateStr) ? anchorDateStr : getTodayString();
  const p = safeAnchor.split('-');
  const d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10), 12, 0, 0);
  const dow = d.getDay(); // 0=Dom, 1=Lun, 2=Mar, 3=Mié, 4=Jue, 5=Vie, 6=Sáb

  let daysBackToStartMonday: number;
  if (dow === 2) {
    // Martes (día de pago): mostrar la semana recién concluida de Lunes a Lunes
    daysBackToStartMonday = 8;
  } else if (dow === 1) {
    // Lunes (cierre de semana): mostrar del Lunes pasado a hoy Lunes
    daysBackToStartMonday = 7;
  } else if (dow === 0) {
    // Domingo: 6 días atrás fue el Lunes
    daysBackToStartMonday = 6;
  } else {
    // Mié(3)->2, Jue(4)->3, Vie(5)->4, Sáb(6)->5
    daysBackToStartMonday = dow - 1;
  }

  const baseStart = shiftLocalDate(safeAnchor, -daysBackToStartMonday);
  const startMonday = shiftLocalDate(baseStart, offsetWeeks * 7);
  const endMonday = shiftLocalDate(startMonday, 7);
  const payTuesday = shiftLocalDate(endMonday, 1);

  const dates: string[] = [];
  for (let i = 0; i <= 7; i++) {
    dates.push(shiftLocalDate(startMonday, i));
  }

  return { startMonday, endMonday, payTuesday, dates };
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
  const [periodTab, setPeriodTab] = useState<OutflowsPeriodTab>('semana');
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [onlyLoans, setOnlyLoans] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPersonKey, setSelectedPersonKey] = useState<string | null>(null);
  const [selectedDayInWeek, setSelectedDayInWeek] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  // Combinar y deduplicar TODAS las salidas (tabla outflows + salidas embebidas en cortes de caja)
  const allNormalizedOutflows = useMemo<NormalizedOutflow[]>(() => {
    const byId = new Map<string, CashOutflowItem & { _fallbackDate?: string; _fallbackBranch?: 'refugio' | 'zakia'; _fallbackShift?: string }>();

    const register = (
      raw: CashOutflowItem,
      fallbackDate?: string,
      fallbackBranch?: 'refugio' | 'zakia',
      fallbackShift?: string
    ) => {
      if (!raw) return;
      const amt = Number(raw.amount) || 0;
      if (amt <= 0) return;
      const resolvedDate = extractOutflowDate(raw, fallbackDate);
      const dedupeKey =
        raw.id && String(raw.id).trim()
          ? String(raw.id).trim()
          : `${resolvedDate}|${amt}|${normalizeText(raw.concept || '')}|${(raw.time || '').trim()}`;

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

    for (const cut of shiftCuts || []) {
      if (!cut || !Array.isArray(cut.outflows)) continue;
      const cutBranch: 'refugio' | 'zakia' = cut.branch === 'zakia' ? 'zakia' : 'refugio';
      for (const o of cut.outflows) {
        register(o, cut.date, cutBranch, cut.shiftName);
      }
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
      const personKey = normalizeText(personDisplay) || 'sin_concepto';

      result.push({
        id,
        date: extractOutflowDate(o, o._fallbackDate),
        time: (o.time || '').trim(),
        concept,
        recipient,
        personKey,
        personDisplay,
        notes,
        amount: Number(o.amount) || 0,
        branch,
        branchLabel: branch === 'zakia' ? 'Zakia' : 'El Refugio',
        shiftShort: resolveShiftShort(o.shiftCode, o.shiftName),
        isLoanLike: detectLoanLike(concept, recipient, notes)
      });
    }

    result.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.time.localeCompare(a.time);
    });

    return result;
  }, [outflows, shiftCuts, branchScope]);

  // Semana de nómina Lunes → Lunes activa
  const payrollWeek = useMemo(() => {
    return getMondayToMondayPayrollWeek(selectedDate || todayStr, weekOffset);
  }, [selectedDate, todayStr, weekOffset]);

  const monthPrefix = `${viewYear}-${String(viewMonthIdx + 1).padStart(2, '0')}`;

  // Semanas Lunes → Lunes dentro del mes visible (para vista Mensual)
  const monthPayrollWeeks = useMemo(() => {
    const daysInMonth = new Date(viewYear, viewMonthIdx + 1, 0).getDate();
    const firstOfMonth = `${monthPrefix}-01`;
    const lastOfMonth = `${monthPrefix}-${String(daysInMonth).padStart(2, '0')}`;

    // Buscar el primer lunes <= firstOfMonth
    const firstObj = new Date(viewYear, viewMonthIdx, 1, 12, 0, 0);
    const dow = firstObj.getDay(); // 0=Dom..6=Sáb
    const backToMon = dow === 0 ? 6 : dow - 1;
    let cursorMonday = shiftLocalDate(firstOfMonth, -backToMon);

    const weeks: Array<{
      startMonday: string;
      endMonday: string;
      payTuesday: string;
      total: number;
      loanTotal: number;
      count: number;
    }> = [];

    for (let i = 0; i < 6; i++) {
      const endMonday = shiftLocalDate(cursorMonday, 7);
      if (cursorMonday > lastOfMonth) break;
      const payTuesday = shiftLocalDate(endMonday, 1);

      const inWeek = allNormalizedOutflows.filter(
        (o) => o.date >= cursorMonday && o.date <= endMonday
      );
      const total = inWeek.reduce((s, o) => s + o.amount, 0);
      const loanTotal = inWeek.filter((o) => o.isLoanLike).reduce((s, o) => s + o.amount, 0);

      weeks.push({
        startMonday: cursorMonday,
        endMonday,
        payTuesday,
        total,
        loanTotal,
        count: inWeek.length
      });

      cursorMonday = endMonday;
    }

    return weeks;
  }, [viewYear, viewMonthIdx, monthPrefix, allNormalizedOutflows]);

  // Filtrar salidas por el período activo (Día / Semana Lun–Lun / Mes)
  const periodOutflows = useMemo(() => {
    if (periodTab === 'dia') {
      const target = selectedDate || todayStr;
      return allNormalizedOutflows.filter((o) => o.date === target);
    }
    if (periodTab === 'semana') {
      return allNormalizedOutflows.filter(
        (o) => o.date >= payrollWeek.startMonday && o.date <= payrollWeek.endMonday
      );
    }
    return allNormalizedOutflows.filter((o) => o.date.startsWith(monthPrefix));
  }, [allNormalizedOutflows, periodTab, selectedDate, todayStr, payrollWeek, monthPrefix]);

  // Totales por cada uno de los 8 días de la semana Lun → Lun (para la barra de días)
  const weekDaysBreakdown = useMemo(() => {
    return payrollWeek.dates.map((dateStr, idx) => {
      const list = periodTab === 'semana'
        ? periodOutflows.filter((o) => o.date === dateStr)
        : allNormalizedOutflows.filter((o) => o.date === dateStr);
      const total = list.reduce((s, o) => s + o.amount, 0);
      const { weekday, dayNum, monthShort } = formatShortDay(dateStr);
      return {
        date: dateStr,
        weekday,
        dayNum,
        monthShort,
        isClosingMonday: idx === 7,
        isOpeningMonday: idx === 0,
        count: list.length,
        total
      };
    });
  }, [payrollWeek.dates, periodTab, periodOutflows, allNormalizedOutflows]);

  // Aplicar filtro de Préstamos/Vales y buscador
  const filteredByTypeAndSearch = useMemo(() => {
    const q = normalizeText(searchQuery);
    return periodOutflows.filter((o) => {
      if (onlyLoans && !o.isLoanLike) return false;
      if (periodTab === 'semana' && selectedDayInWeek && o.date !== selectedDayInWeek) return false;
      if (q) {
        const hay = normalizeText(`${o.concept} ${o.recipient} ${o.notes} ${o.branchLabel} ${o.date}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [periodOutflows, onlyLoans, searchQuery, periodTab, selectedDayInWeek]);

  // Agrupado por Persona / Concepto (ideal para descontar préstamos el martes)
  const personSummaries = useMemo<PersonSummary[]>(() => {
    const map = new Map<string, PersonSummary>();
    for (const o of filteredByTypeAndSearch) {
      let cur = map.get(o.personKey);
      if (!cur) {
        cur = {
          personKey: o.personKey,
          personDisplay: o.personDisplay,
          count: 0,
          total: 0,
          loanTotal: 0,
          hasLoanLike: false,
          dates: []
        };
        map.set(o.personKey, cur);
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
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total || b.count - a.count);
  }, [filteredByTypeAndSearch]);

  // Lista final detallada (aplicando selección de persona si hay una activa)
  const visibleRows = useMemo(() => {
    if (!selectedPersonKey) return filteredByTypeAndSearch;
    return filteredByTypeAndSearch.filter((o) => o.personKey === selectedPersonKey);
  }, [filteredByTypeAndSearch, selectedPersonKey]);

  const summaryTotals = useMemo(() => {
    const totalAll = periodOutflows.reduce((s, o) => s + o.amount, 0);
    const totalLoans = periodOutflows.filter((o) => o.isLoanLike).reduce((s, o) => s + o.amount, 0);
    const loansCount = periodOutflows.filter((o) => o.isLoanLike).length;
    const filteredTotal = visibleRows.reduce((s, o) => s + o.amount, 0);
    return {
      totalAll,
      countAll: periodOutflows.length,
      totalLoans,
      loansCount,
      filteredTotal,
      filteredCount: visibleRows.length
    };
  }, [periodOutflows, visibleRows]);

  const activePeriodTitle = useMemo(() => {
    if (periodTab === 'dia') {
      return `Día: ${formatDateWithWeekday(selectedDate || todayStr)}`;
    }
    if (periodTab === 'semana') {
      return `Semana Lun → Lun: ${formatDateWithWeekday(payrollWeek.startMonday)} al ${formatDateWithWeekday(payrollWeek.endMonday)}`;
    }
    return `Mes: ${MONTH_NAMES_ES[viewMonthIdx]} ${viewYear}`;
  }, [periodTab, selectedDate, todayStr, payrollWeek, viewMonthIdx, viewYear]);

  const handleJumpToPayrollWeek = (targetStartMonday: string) => {
    // Calcular el desplazamiento desde el lunes base actual o seleccionar el miércoles de esa semana
    const midWeekDate = shiftLocalDate(targetStartMonday, 2); // Miércoles de esa semana → ancla exacto a targetStartMonday
    setWeekOffset(0);
    setSelectedDayInWeek(null);
    setSelectedPersonKey(null);
    if (onSelectDate) onSelectDate(midWeekDate);
    setPeriodTab('semana');
  };

  const handleCopySummary = () => {
    const lines: string[] = [];
    lines.push(`SALIDAS DE CAJA Y PRÉSTAMOS — ${activePeriodTitle.toUpperCase()}`);
    if (periodTab === 'semana') {
      lines.push(`Nómina / Pago: ${formatDateWithWeekday(payrollWeek.payTuesday)}`);
    }
    lines.push(`Total período: ${formatMoney(summaryTotals.filteredTotal)} (${summaryTotals.filteredCount} salidas)`);
    lines.push('');

    if (personSummaries.length > 0) {
      lines.push('RESUMEN PARA DESCUENTO POR PERSONA / CONCEPTO:');
      for (const p of personSummaries) {
        lines.push(`• ${p.personDisplay}: -${formatMoney(p.total)} (${p.count} salida${p.count === 1 ? '' : 's'})`);
      }
      lines.push('');
    }

    if (visibleRows.length > 0) {
      lines.push('DETALLE POR DÍA:');
      for (const row of visibleRows) {
        const rec = row.recipient ? ` [${row.recipient}]` : '';
        const note = row.notes ? ` (${row.notes})` : '';
        lines.push(`- ${formatDateWithWeekday(row.date)} ${row.time || ''} · ${row.concept}${rec}: -${formatMoney(row.amount)} (${row.branchLabel} ${row.shiftShort})${note}`);
      }
    }

    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedSummary(true);
        setTimeout(() => setCopiedSummary(false), 2400);
      }).catch(() => {});
    }
  };

  const handleExportCsv = () => {
    const headers = ['Fecha', 'Hora', 'Sucursal', 'Turno', 'Recibio / Persona', 'Concepto', 'Tipo', 'Monto', 'Notas'];
    const csvRows = [
      headers.join(','),
      ...visibleRows.map((r) =>
        [
          r.date,
          r.time,
          r.branchLabel,
          r.shiftShort,
          `"${(r.recipient || r.personDisplay).replace(/"/g, '""')}"`,
          `"${r.concept.replace(/"/g, '""')}"`,
          r.isLoanLike ? 'Prestamo / Vale' : 'Salida general',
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
        ? `lun_${payrollWeek.startMonday}_a_lun_${payrollWeek.endMonday}`
        : monthPrefix;
    a.download = `salidas_caja_${slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      id="outflows-payroll-panel"
      className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
    >
      {/* CABECERA: TÍTULO + TABS DÍA / SEMANA (LUN-LUN) / MES + ACCIONES */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
            <ArrowDownCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Salidas de Caja y Préstamos (Nómina Martes)
              </h2>
              {periodTab === 'semana' && (
                <span className="text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                  Pago Martes: {formatDateWithWeekday(payrollWeek.payTuesday)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {activePeriodTitle}
              {branchScope !== 'todas' ? ` · ${branchScope === 'zakia' ? 'Zakia' : 'El Refugio'}` : ' · Todas las sucursales'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Selector Por Día / Por Semana (Lun→Lun) / Por Mes */}
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
            {([
              { id: 'dia', label: 'Por Día' },
              { id: 'semana', label: 'Semana (Lun–Lun)' },
              { id: 'mes', label: 'Por Mes' }
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPeriodTab(tab.id);
                  setSelectedDayInWeek(null);
                  setSelectedPersonKey(null);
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

          {/* Botones Copiar / Exportar CSV */}
          <button
            type="button"
            onClick={handleCopySummary}
            disabled={visibleRows.length === 0}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
            title="Copiar resumen de salidas y préstamos para descontar el martes"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700">Copiado</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar resumen</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={visibleRows.length === 0}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
            title="Descargar listado en Excel (CSV)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* BARRA DE NAVEGACIÓN DE FECHA / SEMANA LUN–LUN / MES + KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/80 border border-slate-200/80 rounded-xl px-3 py-2">
        {/* Navegación del período */}
        <div className="flex items-center gap-1.5">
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
                  setSelectedPersonKey(null);
                }}
                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                aria-label="Semana anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-rose-600" />
                <span>
                  {formatDateWithWeekday(payrollWeek.startMonday)} → {formatDateWithWeekday(payrollWeek.endMonday)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWeekOffset((w) => w + 1);
                  setSelectedDayInWeek(null);
                  setSelectedPersonKey(null);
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
            <span className="text-slate-500">Préstamos / Vales:</span>
            <strong className="text-amber-800 font-bold text-sm">
              -{formatMoney(summaryTotals.totalLoans)}
            </strong>
            <span className="text-slate-400">({summaryTotals.loansCount})</span>
          </div>
        </div>
      </div>

      {/* TIRA DE 8 DÍAS (LUN → MAR → MIÉ → JUE → VIE → SÁB → DOM → LUN) EN VISTA SEMANAL */}
      {periodTab === 'semana' && (
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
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
                        : day.isOpeningMonday || day.isClosingMonday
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

      {/* BLOQUES SEMANALES LUNES → LUNES DEL MES (EN VISTA POR MES) */}
      {periodTab === 'mes' && monthPayrollWeeks.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {monthPayrollWeeks.map((w) => (
            <button
              key={w.startMonday}
              type="button"
              onClick={() => handleJumpToPayrollWeek(w.startMonday)}
              className="rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-amber-50/70 hover:border-amber-300 px-3 py-2 text-left transition-colors cursor-pointer"
              title="Clic para abrir el desglose de esta semana Lunes a Lunes"
            >
              <div className="text-[11px] font-bold text-slate-800">
                {formatDateWithWeekday(w.startMonday)} → {formatDateWithWeekday(w.endMonday)}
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

      {/* BARRA DE FILTROS: TODAS VS PRÉSTAMOS/VALES + BUSCADOR */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setOnlyLoans(false);
                setSelectedPersonKey(null);
              }}
              className={`px-2.5 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                !onlyLoans ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todas ({summaryTotals.countAll})
            </button>
            <button
              type="button"
              onClick={() => {
                setOnlyLoans(true);
                setSelectedPersonKey(null);
              }}
              className={`px-2.5 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                onlyLoans ? 'bg-amber-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Préstamos / Vales ({summaryTotals.loansCount})
            </button>
          </div>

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

          {selectedPersonKey && (
            <button
              type="button"
              onClick={() => setSelectedPersonKey(null)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-100 text-amber-950 border border-amber-300 text-[11px] font-semibold cursor-pointer"
            >
              <span>
                Persona: {personSummaries.find((p) => p.personKey === selectedPersonKey)?.personDisplay || ''}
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
            placeholder="Buscar empleado, préstamo o concepto..."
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

      {/* CONTENIDO PRINCIPAL: RESUMEN POR PERSONA (IZQ) + LISTADO DETALLADO (DER) */}
      {filteredByTypeAndSearch.length === 0 ? (
        <div className="py-10 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
          <Wallet className="w-7 h-7 text-slate-300 mx-auto mb-1.5" />
          <p className="text-xs font-semibold text-slate-600">
            No hay salidas de caja registradas en este período.
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Las salidas y préstamos capturados en Corte de Caja aparecen aquí automáticamente.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* COLUMNA IZQUIERDA: TOTAL ACUMULADO POR PERSONA / CONCEPTO PARA DESCONTAR EL MARTES */}
          <div className="lg:col-span-4 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-600" />
                <span className="text-xs font-bold text-slate-800">
                  Descuentos por Persona / Concepto
                </span>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {personSummaries.length}
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
              {personSummaries.map((person) => {
                const isSelected = selectedPersonKey === person.personKey;
                return (
                  <button
                    key={person.personKey}
                    type="button"
                    onClick={() => setSelectedPersonKey(isSelected ? null : person.personKey)}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected ? 'bg-amber-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {person.personDisplay}
                        </span>
                        {person.hasLoanLike && (
                          <span className="text-[9.5px] font-bold bg-amber-100 text-amber-900 px-1.5 py-0.2 rounded shrink-0">
                            Préstamo
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-slate-500 mt-0.5">
                        {person.count} salida{person.count === 1 ? '' : 's'} · {person.dates.length} día{person.dates.length === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div className="text-xs font-bold text-rose-700 tabular-nums shrink-0">
                      -{formatMoney(person.total)}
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

            <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/90 text-slate-600 font-bold uppercase text-[10px] sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5 whitespace-nowrap">Fecha / Hora</th>
                    <th className="py-2 px-2.5">Concepto y Notas</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Recibió</th>
                    <th className="py-2 px-2 whitespace-nowrap">Caja</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row) => (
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
                          <span className="font-semibold text-slate-900">{row.concept}</span>
                          {row.isLoanLike && (
                            <span className="text-[9.5px] font-bold bg-amber-100 text-amber-900 px-1.5 py-0.2 rounded">
                              Préstamo / Vale
                            </span>
                          )}
                        </div>
                        {row.notes && (
                          <div className="text-[11px] text-slate-500 mt-0.5">{row.notes}</div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap align-top">
                        <span className="font-medium text-slate-700">
                          {row.recipient || '—'}
                        </span>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap align-top">
                        <div className="text-[11px] font-semibold text-slate-700">{row.branchLabel}</div>
                        <div className="text-[10px] text-slate-400">{row.shiftShort}</div>
                      </td>
                      <td className="py-2 px-2.5 text-right whitespace-nowrap align-top font-bold text-rose-700 tabular-nums">
                        -{formatMoney(row.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-bold text-xs sticky bottom-0">
                  <tr>
                    <td className="py-2 px-2.5" colSpan={4}>
                      TOTAL A DESCONTAR / SALIDAS ({visibleRows.length})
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
