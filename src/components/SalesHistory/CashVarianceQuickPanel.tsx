import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  Cell
} from 'recharts';
import { ShiftCutRecord } from '../../types';
import { getTodayString, shiftLocalDate } from '../../utils/storage';
import { MONTH_NAMES_ES } from '../../utils/salesAnalyticsUtils';

export type CashVarianceBranchScope = 'todas' | 'zakia' | 'refugio';

interface CashVarianceQuickPanelProps {
  shiftCuts: ShiftCutRecord[];
  branchScope: CashVarianceBranchScope;
  viewYear: number;
  viewMonthIdx: number;
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  onPreviewShiftCut?: (cut: ShiftCutRecord) => void;
}

interface NormalizedCutEntry {
  cut: ShiftCutRecord;
  date: string;
  cashierName: string;
  cashierKey: string;
  branchLabel: string;
  shiftShort: string;
  expected: number;
  actual: number;
  diff: number;
}

interface DailyVariancePoint {
  date: string;
  shortLabel: string;
  fullLabel: string;
  netDiff: number;
  shortageTotal: number; // negative or 0
  surplusTotal: number; // positive or 0
  cutsCount: number;
  entries: NormalizedCutEntry[];
}

interface CashierVarianceSummary {
  cashierKey: string;
  cashierName: string;
  branches: string[];
  cutsCount: number;
  shortageCount: number;
  surplusCount: number;
  exactCount: number;
  shortageSum: number; // negative or 0
  surplusSum: number; // positive or 0
  netDiff: number;
  lastDate: string;
}

const SHORT_MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function computeCutDiff(cut: ShiftCutRecord): { expected: number; actual: number; diff: number } {
  const expected =
    cut.expectedInBag !== undefined
      ? Number(cut.expectedInBag)
      : Number(cut.totalCashSales || 0) - Number(cut.totalOutflows || 0);
  const actual =
    cut.actualInBag !== undefined
      ? Number(cut.actualInBag)
      : Number(cut.actualCashInDrawer ?? cut.cashToDeliver ?? 0);
  const rawDiff =
    cut.bagDifference !== undefined
      ? Number(cut.bagDifference)
      : cut.difference !== undefined
      ? Number(cut.difference)
      : actual - expected;

  const diff = Math.round((Number.isFinite(rawDiff) ? rawDiff : 0) * 100) / 100;
  return {
    expected: Math.round((Number.isFinite(expected) ? expected : 0) * 100) / 100,
    actual: Math.round((Number.isFinite(actual) ? actual : 0) * 100) / 100,
    diff
  };
}

function formatSignedMoney(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  if (rounded === 0) return '$0';
  const abs = Math.abs(rounded);
  const hasCents = Math.abs(abs - Math.round(abs)) > 0.001;
  const formatted = abs.toLocaleString('es-MX', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0
  });
  return rounded > 0 ? `+$${formatted}` : `-$${formatted}`;
}

function formatShortDateEs(dateStr: string): string {
  const parts = (dateStr || '').split('-');
  if (parts.length !== 3) return dateStr;
  const day = parseInt(parts[2], 10);
  const mIdx = parseInt(parts[1], 10) - 1;
  return `${day} ${SHORT_MONTHS_ES[mIdx] || parts[1]}`;
}

function getShortShiftLabel(shiftName?: string): string {
  const low = (shiftName || '').toLowerCase();
  if (low.includes('1') || low.includes('mañana') || low.includes('matutino')) return 'T1';
  if (low.includes('2') || low.includes('tarde') || low.includes('vespertino')) return 'T2';
  return 'Día';
}

export const CashVarianceQuickPanel: React.FC<CashVarianceQuickPanelProps> = ({
  shiftCuts,
  branchScope,
  viewYear,
  viewMonthIdx,
  selectedDate,
  onSelectDate,
  onPreviewShiftCut
}) => {
  const todayStr = getTodayString();
  const [rangeMode, setRangeMode] = useState<'mes' | 'ultimos14'>('ultimos14');
  const [rightTab, setRightTab] = useState<'personas' | 'cortes'>('personas');
  const [selectedCashierKey, setSelectedCashierKey] = useState<string | null>(null);

  const monthPrefix = `${viewYear}-${String(viewMonthIdx + 1).padStart(2, '0')}`;
  const fourteenDaysStart = useMemo(() => shiftLocalDate(todayStr, -13), [todayStr]);

  // Filtrar cortes por sucursal y rango elegido (Últimos 14 días o Mes visible)
  const scopedEntries = useMemo<NormalizedCutEntry[]>(() => {
    const out: NormalizedCutEntry[] = [];

    for (const cut of shiftCuts) {
      if (!cut || !cut.date) continue;
      const cutDate = String(cut.date).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cutDate)) continue;

      const cutBranch = cut.branch || 'refugio';
      if (branchScope !== 'todas' && cutBranch !== branchScope) continue;

      if (rangeMode === 'mes') {
        if (!cutDate.startsWith(monthPrefix)) continue;
      } else {
        if (cutDate < fourteenDaysStart || cutDate > todayStr) continue;
      }

      const { expected, actual, diff } = computeCutDiff(cut);
      const rawName = (cut.cashierName || 'Sin nombre').trim();
      const cashierName = rawName || 'Sin nombre';
      const cashierKey = cashierName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      out.push({
        cut,
        date: cutDate,
        cashierName,
        cashierKey,
        branchLabel: cutBranch === 'zakia' ? 'Zakia' : 'El Refugio',
        shiftShort: getShortShiftLabel(cut.shiftName),
        expected,
        actual,
        diff
      });
    }

    out.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.cut.time || '').localeCompare(a.cut.time || '');
    });

    return out;
  }, [shiftCuts, branchScope, rangeMode, monthPrefix, fourteenDaysStart, todayStr]);

  // Resumen por persona (quién incurre en faltantes o sobrantes)
  const cashierSummaries = useMemo<CashierVarianceSummary[]>(() => {
    const map = new Map<string, CashierVarianceSummary>();

    for (const entry of scopedEntries) {
      let cur = map.get(entry.cashierKey);
      if (!cur) {
        cur = {
          cashierKey: entry.cashierKey,
          cashierName: entry.cashierName,
          branches: [entry.branchLabel],
          cutsCount: 0,
          shortageCount: 0,
          surplusCount: 0,
          exactCount: 0,
          shortageSum: 0,
          surplusSum: 0,
          netDiff: 0,
          lastDate: entry.date
        };
        map.set(entry.cashierKey, cur);
      } else if (!cur.branches.includes(entry.branchLabel)) {
        cur.branches.push(entry.branchLabel);
      }

      cur.cutsCount += 1;
      cur.netDiff = Math.round((cur.netDiff + entry.diff) * 100) / 100;
      if (entry.diff < 0) {
        cur.shortageCount += 1;
        cur.shortageSum = Math.round((cur.shortageSum + entry.diff) * 100) / 100;
      } else if (entry.diff > 0) {
        cur.surplusCount += 1;
        cur.surplusSum = Math.round((cur.surplusSum + entry.diff) * 100) / 100;
      } else {
        cur.exactCount += 1;
      }
      if (entry.date > cur.lastDate) cur.lastDate = entry.date;
    }

    // Ordenar poniendo primero a quienes tienen mayor faltante acumulado, luego mayor desviación absoluta
    return Array.from(map.values()).sort((a, b) => {
      if (a.shortageSum !== b.shortageSum) return a.shortageSum - b.shortageSum;
      return Math.abs(b.netDiff) - Math.abs(a.netDiff);
    });
  }, [scopedEntries]);

  // Si la persona filtrada ya no existe en este rango, limpiar el filtro
  const activeCashierKey = useMemo(() => {
    if (!selectedCashierKey) return null;
    return cashierSummaries.some(c => c.cashierKey === selectedCashierKey) ? selectedCashierKey : null;
  }, [selectedCashierKey, cashierSummaries]);

  const activeCashierName = useMemo(() => {
    if (!activeCashierKey) return null;
    return cashierSummaries.find(c => c.cashierKey === activeCashierKey)?.cashierName || null;
  }, [activeCashierKey, cashierSummaries]);

  const chartEntries = useMemo(() => {
    if (!activeCashierKey) return scopedEntries;
    return scopedEntries.filter(e => e.cashierKey === activeCashierKey);
  }, [scopedEntries, activeCashierKey]);

  // Serie diaria para la gráfica divergente (faltante hacia abajo en rojo, sobrante hacia arriba en verde)
  const dailySeries = useMemo<DailyVariancePoint[]>(() => {
    const byDate = new Map<string, NormalizedCutEntry[]>();
    for (const e of chartEntries) {
      const list = byDate.get(e.date) || [];
      list.push(e);
      byDate.set(e.date, list);
    }

    const datesSorted = Array.from(byDate.keys()).sort();
    return datesSorted.map(date => {
      const entries = byDate.get(date) || [];
      let netDiff = 0;
      let shortageTotal = 0;
      let surplusTotal = 0;
      for (const e of entries) {
        netDiff += e.diff;
        if (e.diff < 0) shortageTotal += e.diff;
        else if (e.diff > 0) surplusTotal += e.diff;
      }
      return {
        date,
        shortLabel: formatShortDateEs(date),
        fullLabel: `${formatShortDateEs(date)} (${date})`,
        netDiff: Math.round(netDiff * 100) / 100,
        shortageTotal: Math.round(shortageTotal * 100) / 100,
        surplusTotal: Math.round(surplusTotal * 100) / 100,
        cutsCount: entries.length,
        entries
      };
    });
  }, [chartEntries]);

  // Totales acumulados del bloque
  const totals = useMemo(() => {
    let shortage = 0;
    let surplus = 0;
    let net = 0;
    let shortageCuts = 0;
    let surplusCuts = 0;
    for (const e of chartEntries) {
      net += e.diff;
      if (e.diff < 0) {
        shortage += e.diff;
        shortageCuts += 1;
      } else if (e.diff > 0) {
        surplus += e.diff;
        surplusCuts += 1;
      }
    }
    return {
      shortage: Math.round(shortage * 100) / 100,
      surplus: Math.round(surplus * 100) / 100,
      net: Math.round(net * 100) / 100,
      shortageCuts,
      surplusCuts,
      totalCuts: chartEntries.length
    };
  }, [chartEntries]);

  const rangeSubtitle =
    rangeMode === 'ultimos14'
      ? `Últimos 14 días (${formatShortDateEs(fourteenDaysStart)} – ${formatShortDateEs(todayStr)})`
      : `${MONTH_NAMES_ES[viewMonthIdx]} ${viewYear}`;

  return (
    <section
      id="cash-variance-quick-panel"
      className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
    >
      {/* Cabecera compacta + totales en texto limpio sin cápsulas */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Faltantes y sobrantes en caja (Diario)
            </h2>
            <span className="text-xs text-slate-400" aria-hidden="true">·</span>
            <span className="text-xs text-slate-500">{rangeSubtitle}</span>
            {activeCashierName && (
              <>
                <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setSelectedCashierKey(null)}
                  className="text-xs font-semibold text-[#1A73E8] hover:underline cursor-pointer"
                >
                  Mostrando: {activeCashierName} (ver todos)
                </button>
              </>
            )}
          </div>

          <p className="text-xs text-slate-500 mt-1 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>
              Faltante:{' '}
              <strong className={totals.shortage < 0 ? 'text-rose-700 font-semibold' : 'text-slate-700 font-semibold'}>
                {formatSignedMoney(totals.shortage)}
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>
              Sobrante:{' '}
              <strong className={totals.surplus > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-700 font-semibold'}>
                {formatSignedMoney(totals.surplus)}
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>
              Neto:{' '}
              <strong
                className={
                  totals.net < 0
                    ? 'text-rose-700 font-semibold'
                    : totals.net > 0
                    ? 'text-emerald-700 font-semibold'
                    : 'text-slate-800 font-semibold'
                }
              >
                {formatSignedMoney(totals.net)}
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>
              {totals.totalCuts} {totals.totalCuts === 1 ? 'corte' : 'cortes'}
            </span>
          </p>
        </div>

        {/* Controles segmentados compactos */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setRangeMode('ultimos14')}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                rangeMode === 'ultimos14'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              14 días
            </button>
            <button
              type="button"
              onClick={() => setRangeMode('mes')}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                rangeMode === 'mes'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {MONTH_NAMES_ES[viewMonthIdx]}
            </button>
          </div>
        </div>
      </div>

      {scopedEntries.length === 0 ? (
        <div className="py-8 text-center space-y-1.5">
          <p className="text-xs font-medium text-slate-600">
            No hay cortes de caja registrados en {rangeSubtitle}.
          </p>
          <p className="text-[11px] text-slate-400">
            Al guardar un corte ciego en Mostrador (Zakia o El Refugio), aquí verás automáticamente el faltante o sobrante diario y el nombre de la persona.
          </p>
          {rangeMode === 'mes' && (
            <button
              type="button"
              onClick={() => setRangeMode('ultimos14')}
              className="mt-1 text-xs font-semibold text-[#1A73E8] hover:underline cursor-pointer"
            >
              Ver últimos 14 días
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* IZQUIERDA: GRÁFICA DIARIA DIVERGENTE (FALTANTE ABAJO / SOBRANTE ARRIBA) */}
          <div className="lg:col-span-7">
            <div className="h-[205px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={dailySeries}
                  margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  onClick={(state: any) => {
                    const clickedDate = state?.activePayload?.[0]?.payload?.date;
                    if (clickedDate) onSelectDate(clickedDate);
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 10.5, fill: '#475569', fontWeight: 600 }}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: '#64748b', fontWeight: 500 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => (v === 0 ? '$0' : `${v > 0 ? '+' : '-'}$${Math.abs(v)}`)}
                  />
                  <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="3 3" />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const pt = payload[0].payload as DailyVariancePoint;
                      return (
                        <div className="bg-white border border-slate-200 rounded-xl shadow-md p-2.5 text-xs space-y-1.5 max-w-[260px]">
                          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
                            <span className="font-semibold text-slate-900">{pt.shortLabel}</span>
                            <span
                              className={`font-bold tabular-nums ${
                                pt.netDiff < 0
                                  ? 'text-rose-700'
                                  : pt.netDiff > 0
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              Neto {formatSignedMoney(pt.netDiff)}
                            </span>
                          </div>
                          <div className="space-y-1">
                            {pt.entries.map((e, i) => (
                              <div key={`${e.cut.id || i}`} className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-slate-700 truncate">
                                  <strong className="text-slate-900">{e.cashierName}</strong>{' '}
                                  <span className="text-slate-400">
                                    · {e.shiftShort} · {e.branchLabel}
                                  </span>
                                </span>
                                <span
                                  className={`font-bold tabular-nums shrink-0 ${
                                    e.diff < 0
                                      ? 'text-rose-700'
                                      : e.diff > 0
                                      ? 'text-emerald-700'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {formatSignedMoney(e.diff)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="netDiff" radius={[4, 4, 4, 4]} maxBarSize={32} className="cursor-pointer">
                    {dailySeries.map(entry => {
                      const isSel = entry.date === selectedDate;
                      let fill = '#94A3B8';
                      if (entry.netDiff < 0) fill = isSel ? '#991B1B' : '#DC2626';
                      else if (entry.netDiff > 0) fill = isSel ? '#047857' : '#059669';
                      return <Cell key={entry.date} fill={fill} />;
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="pt-1.5 flex items-center justify-between text-[11px] text-slate-500">
              <span>Rojo = faltante · Verde = sobrante · Toca una barra para ver ese día</span>
              <span className="tabular-nums">{dailySeries.length} días</span>
            </div>
          </div>

          {/* DERECHA: QUIÉN INCURRE (POR PERSONA) O CORTES RECIENTES */}
          <div className="lg:col-span-5 lg:border-l lg:border-slate-100 lg:pl-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                {rightTab === 'personas' ? 'Quién incurre en faltante / sobrante' : 'Detalle por corte'}
              </span>
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setRightTab('personas')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer whitespace-nowrap ${
                    rightTab === 'personas' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Por persona
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('cortes')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer whitespace-nowrap ${
                    rightTab === 'cortes' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Cortes
                </button>
              </div>
            </div>

            {rightTab === 'personas' ? (
              <div className="divide-y divide-slate-100 max-h-[195px] overflow-y-auto pr-1">
                {cashierSummaries.map(person => {
                  const isSelected = activeCashierKey === person.cashierKey;
                  const statusText =
                    person.netDiff < 0
                      ? 'Faltante'
                      : person.netDiff > 0
                      ? 'Sobrante'
                      : 'Cuadrada';

                  return (
                    <button
                      key={person.cashierKey}
                      type="button"
                      onClick={() =>
                        setSelectedCashierKey(prev => (prev === person.cashierKey ? null : person.cashierKey))
                      }
                      className={`w-full py-2 px-2 -mx-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {person.cashierName}
                          </span>
                          <span className="text-[11px] text-slate-400 truncate">
                            {person.branches.join(' / ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {person.cutsCount} {person.cutsCount === 1 ? 'corte' : 'cortes'}
                          {person.shortageCount > 0 && ` · ${person.shortageCount} falt.`}
                          {person.surplusCount > 0 && ` · ${person.surplusCount} sobr.`}
                          {person.shortageCount === 0 && person.surplusCount === 0 && ' · Sin diferencias'}
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <div
                          className={`text-xs font-bold ${
                            person.netDiff < 0
                              ? 'text-rose-700'
                              : person.netDiff > 0
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {statusText} {formatSignedMoney(person.netDiff)}
                        </div>
                        {person.shortageSum < 0 && person.surplusSum > 0 && (
                          <div className="text-[10.5px] text-slate-500">
                            <span className="text-rose-700">{formatSignedMoney(person.shortageSum)}</span>
                            {' / '}
                            <span className="text-emerald-700">{formatSignedMoney(person.surplusSum)}</span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[195px] overflow-y-auto pr-1">
                {chartEntries.slice(0, 25).map((entry, idx) => (
                  <button
                    key={`${entry.cut.id || entry.cut.folio || idx}`}
                    type="button"
                    onClick={() => {
                      if (onPreviewShiftCut) onPreviewShiftCut(entry.cut);
                      else onSelectDate(entry.date);
                    }}
                    className="w-full py-2 px-2 -mx-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {entry.cashierName}{' '}
                        <span className="font-normal text-slate-500">
                          · {formatShortDateEs(entry.date)} · {entry.shiftShort}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {entry.branchLabel} · Esperado ${entry.expected.toLocaleString('es-MX')} · Contado ${entry.actual.toLocaleString('es-MX')}
                      </div>
                    </div>

                    <div
                      className={`text-xs font-bold tabular-nums shrink-0 ${
                        entry.diff < 0
                          ? 'text-rose-700'
                          : entry.diff > 0
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {entry.diff < 0
                        ? `Faltó ${formatSignedMoney(entry.diff)}`
                        : entry.diff > 0
                        ? `Sobró ${formatSignedMoney(entry.diff)}`
                        : 'Cuadrada $0'}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
