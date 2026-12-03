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
import { SaleTicket } from '../../types';
import { resolveTicketShift } from '../../utils/storage';
import { extractTicketDate, isDeliveryTicket, MONTH_NAMES_ES } from '../../utils/salesAnalyticsUtils';

export type AverageTicketBranchScope = 'todas' | 'zakia' | 'refugio';
export type AverageTicketPeriodMode = 'dia' | 'semana' | 'mes';

interface AverageTicketStatsPanelProps {
  tickets: SaleTicket[];
  activeDates: string[];
  branchScope: AverageTicketBranchScope;
  periodMode: AverageTicketPeriodMode;
  periodLabel: string;
  viewYear: number;
  viewMonthIdx: number;
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
}

type ChartTab = 'diario' | 'hora' | 'rangos';

const SHORT_MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatMoneyPrecise(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function formatMoneyRound(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `$${safe.toLocaleString('es-MX')}`;
}

function formatShortDateEs(dateStr: string): string {
  const parts = (dateStr || '').split('-');
  if (parts.length !== 3) return dateStr;
  const day = parseInt(parts[2], 10);
  const mIdx = parseInt(parts[1], 10) - 1;
  return `${day} ${SHORT_MONTHS_ES[mIdx] || parts[1]}`;
}

function parseTicketHour(timeStr?: string): number | null {
  if (!timeStr) return null;
  const raw = timeStr.trim().toUpperCase();
  const match = raw.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  let h = parseInt(match[1], 10);
  if (isNaN(h)) return null;
  const isPM = raw.includes('PM') || raw.includes('P.M.');
  const isAM = raw.includes('AM') || raw.includes('A.M.');
  if (isPM && h < 12) h += 12;
  if (isAM && h === 12) h = 0;
  if (h < 0 || h > 23) return null;
  return h;
}

function formatHourShort(hour24: number): string {
  if (hour24 === 0) return '12a';
  if (hour24 < 12) return `${hour24}a`;
  if (hour24 === 12) return '12p';
  return `${hour24 - 12}p`;
}

function formatHourFull(hour24: number): string {
  if (hour24 === 0) return '12:00 AM';
  if (hour24 < 12) return `${hour24}:00 AM`;
  if (hour24 === 12) return '12:00 PM';
  return `${hour24 - 12}:00 PM`;
}

function getTicketPieces(t: SaleTicket): number {
  return (t.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export const AverageTicketStatsPanel: React.FC<AverageTicketStatsPanelProps> = ({
  tickets,
  activeDates,
  branchScope,
  periodMode,
  periodLabel,
  viewYear,
  viewMonthIdx,
  selectedDate,
  onSelectDate
}) => {
  const [chartTab, setChartTab] = useState<ChartTab>('diario');

  const activeDateSet = useMemo(() => new Set(activeDates), [activeDates]);
  const monthPrefix = `${viewYear}-${String(viewMonthIdx + 1).padStart(2, '0')}-`;

  // Filtrar estrictamente tickets de mostrador (excluye reparto para no distorsionar el ticket promedio)
  const counterTicketsAll = useMemo(() => {
    return tickets.filter(t => {
      if (!t || isDeliveryTicket(t)) return false;
      const total = Number(t.total) || 0;
      return total > 0;
    });
  }, [tickets]);

  const matchesBranch = (t: SaleTicket): boolean => {
    if (branchScope === 'todas') return true;
    const tBranch = t.branch === 'zakia' ? 'zakia' : 'refugio';
    return tBranch === branchScope;
  };

  // Tickets del período activo (todas las sucursales, para comparativa Zakia vs Refugio)
  const periodAllBranchTickets = useMemo(() => {
    return counterTicketsAll.filter(t => activeDateSet.has(extractTicketDate(t)));
  }, [counterTicketsAll, activeDateSet]);

  // Tickets del período activo filtrados por sucursal seleccionada
  const periodScopedTickets = useMemo(() => {
    return periodAllBranchTickets.filter(matchesBranch);
  }, [periodAllBranchTickets, branchScope]);

  // Tickets de todo el mes visible filtrados por sucursal seleccionada (para tendencia diaria y referencia mensual)
  const monthScopedTickets = useMemo(() => {
    return counterTicketsAll.filter(t => {
      if (!matchesBranch(t)) return false;
      return extractTicketDate(t).startsWith(monthPrefix);
    });
  }, [counterTicketsAll, branchScope, monthPrefix]);

  // Métricas principales del período activo
  const stats = useMemo(() => {
    const totals: number[] = [];
    let sumSales = 0;
    let sumPieces = 0;
    let maxTicket = 0;
    let minTicket = Infinity;

    let cashSum = 0;
    let cashCount = 0;
    let cardSum = 0;
    let cardCount = 0;

    let t1Sum = 0;
    let t1Count = 0;
    let t2Sum = 0;
    let t2Count = 0;

    for (const t of periodScopedTickets) {
      const amt = Number(t.total) || 0;
      const pcs = getTicketPieces(t);
      totals.push(amt);
      sumSales += amt;
      sumPieces += pcs;
      if (amt > maxTicket) maxTicket = amt;
      if (amt < minTicket) minTicket = amt;

      if (t.paymentMethod === 'tarjeta') {
        cardSum += amt;
        cardCount += 1;
      } else {
        cashSum += amt;
        cashCount += 1;
      }

      const sh = resolveTicketShift(t);
      if (sh === 'turno2') {
        t2Sum += amt;
        t2Count += 1;
      } else {
        t1Sum += amt;
        t1Count += 1;
      }
    }

    // Comparativa Zakia vs El Refugio en el período activo
    let zakiaSum = 0;
    let zakiaCount = 0;
    let zakiaPieces = 0;
    let refugioSum = 0;
    let refugioCount = 0;
    let refugioPieces = 0;

    for (const t of periodAllBranchTickets) {
      const amt = Number(t.total) || 0;
      const pcs = getTicketPieces(t);
      if (t.branch === 'zakia') {
        zakiaSum += amt;
        zakiaCount += 1;
        zakiaPieces += pcs;
      } else {
        refugioSum += amt;
        refugioCount += 1;
        refugioPieces += pcs;
      }
    }

    // Promedio mensual de referencia
    let monthSum = 0;
    for (const t of monthScopedTickets) {
      monthSum += Number(t.total) || 0;
    }
    const monthAvg = monthScopedTickets.length > 0 ? monthSum / monthScopedTickets.length : 0;

    const count = periodScopedTickets.length;
    const avgTicket = count > 0 ? sumSales / count : 0;
    const avgPieces = count > 0 ? sumPieces / count : 0;
    const medianTicket = computeMedian(totals);
    const deltaVsMonthPct =
      monthAvg > 0 && count > 0 && periodMode !== 'mes'
        ? Math.round(((avgTicket - monthAvg) / monthAvg) * 100)
        : null;

    return {
      count,
      sumSales,
      avgTicket,
      avgPieces,
      medianTicket,
      minTicket: count > 0 ? minTicket : 0,
      maxTicket,
      monthAvg,
      deltaVsMonthPct,
      cashAvg: cashCount > 0 ? cashSum / cashCount : 0,
      cashCount,
      cardAvg: cardCount > 0 ? cardSum / cardCount : 0,
      cardCount,
      t1Avg: t1Count > 0 ? t1Sum / t1Count : 0,
      t1Count,
      t2Avg: t2Count > 0 ? t2Sum / t2Count : 0,
      t2Count,
      zakiaAvg: zakiaCount > 0 ? zakiaSum / zakiaCount : 0,
      zakiaCount,
      zakiaAvgPieces: zakiaCount > 0 ? zakiaPieces / zakiaCount : 0,
      refugioAvg: refugioCount > 0 ? refugioSum / refugioCount : 0,
      refugioCount,
      refugioAvgPieces: refugioCount > 0 ? refugioPieces / refugioCount : 0
    };
  }, [periodScopedTickets, periodAllBranchTickets, monthScopedTickets, periodMode]);

  // Datos Serie 1: Tendencia diaria del mes visible
  const dailyTrendData = useMemo(() => {
    const byDate = new Map<string, { sum: number; count: number; pieces: number }>();
    for (const t of monthScopedTickets) {
      const d = extractTicketDate(t);
      const cur = byDate.get(d) || { sum: 0, count: 0, pieces: 0 };
      cur.sum += Number(t.total) || 0;
      cur.count += 1;
      cur.pieces += getTicketPieces(t);
      byDate.set(d, cur);
    }

    const daysInMonth = new Date(viewYear, viewMonthIdx + 1, 0).getDate();
    const mm = String(viewMonthIdx + 1).padStart(2, '0');
    const points: Array<{
      date: string;
      dayNum: string;
      label: string;
      avg: number;
      tickets: number;
      avgPieces: number;
      sales: number;
    }> = [];

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${viewYear}-${mm}-${String(d).padStart(2, '0')}`;
      const agg = byDate.get(dateStr);
      if (!agg || agg.count === 0) continue;
      points.push({
        date: dateStr,
        dayNum: String(d),
        label: formatShortDateEs(dateStr),
        avg: Math.round((agg.sum / agg.count) * 100) / 100,
        tickets: agg.count,
        avgPieces: Math.round((agg.pieces / agg.count) * 10) / 10,
        sales: Math.round(agg.sum)
      });
    }

    const bestDay = points.reduce<(typeof points)[number] | null>(
      (best, p) => (!best || p.avg > best.avg ? p : best),
      null
    );

    return { points, bestDay };
  }, [monthScopedTickets, viewYear, viewMonthIdx]);

  // Datos Serie 2: Ticket promedio por hora del día (período activo)
  const hourlyData = useMemo(() => {
    const byHour = new Map<number, { sum: number; count: number; pieces: number }>();
    for (const t of periodScopedTickets) {
      const h = parseTicketHour(t.time);
      if (h === null) continue;
      const cur = byHour.get(h) || { sum: 0, count: 0, pieces: 0 };
      cur.sum += Number(t.total) || 0;
      cur.count += 1;
      cur.pieces += getTicketPieces(t);
      byHour.set(h, cur);
    }

    const hours = Array.from(byHour.keys()).sort((a, b) => a - b);
    const points = hours.map(h => {
      const agg = byHour.get(h)!;
      return {
        hour: h,
        shortLabel: formatHourShort(h),
        fullLabel: formatHourFull(h),
        avg: Math.round((agg.sum / agg.count) * 100) / 100,
        tickets: agg.count,
        avgPieces: Math.round((agg.pieces / agg.count) * 10) / 10
      };
    });

    const peakHour = points.reduce<(typeof points)[number] | null>(
      (best, p) => (!best || p.avg > best.avg ? p : best),
      null
    );

    return { points, peakHour };
  }, [periodScopedTickets]);

  // Datos Serie 3: Distribución por rangos de compra
  const bracketData = useMemo(() => {
    const defs = [
      { id: 'lt30', label: 'Menos de $30', min: 0, max: 30 },
      { id: '30_60', label: '$30 a $60', min: 30, max: 60 },
      { id: '60_100', label: '$60 a $100', min: 60, max: 100 },
      { id: '100_200', label: '$100 a $200', min: 100, max: 200 },
      { id: 'gt200', label: 'Más de $200', min: 200, max: Infinity }
    ];

    const buckets = defs.map(d => ({ ...d, count: 0, revenue: 0 }));
    for (const t of periodScopedTickets) {
      const amt = Number(t.total) || 0;
      const found = buckets.find(b => amt >= b.min && amt < b.max) || buckets[buckets.length - 1];
      found.count += 1;
      found.revenue += amt;
    }

    const totalCount = periodScopedTickets.length || 1;
    const totalRev = stats.sumSales || 1;
    const maxCount = Math.max(1, ...buckets.map(b => b.count));

    return buckets.map(b => ({
      ...b,
      pctTickets: periodScopedTickets.length > 0 ? Math.round((b.count / totalCount) * 100) : 0,
      pctRevenue: stats.sumSales > 0 ? Math.round((b.revenue / totalRev) * 100) : 0,
      barPct: Math.round((b.count / maxCount) * 100)
    }));
  }, [periodScopedTickets, stats.sumSales]);

  const branchScopeLabel =
    branchScope === 'zakia' ? 'Zakia' : branchScope === 'refugio' ? 'El Refugio' : 'Todas las sucursales';

  return (
    <section
      id="average-ticket-stats-panel"
      className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4"
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Estadísticas del Ticket Promedio
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Mostrador ({branchScopeLabel}) · {periodLabel}
            {stats.count > 0 && (
              <>
                {' · '}
                <strong className="text-slate-700 font-semibold">
                  {stats.count.toLocaleString('es-MX')} tickets
                </strong>
              </>
            )}
          </p>
        </div>

        {/* Selector de gráfica */}
        <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
          {([
            { id: 'diario', label: 'Diario (Mes)' },
            { id: 'hora', label: 'Por Hora' },
            { id: 'rangos', label: 'Rangos $' }
          ] as const).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setChartTab(tab.id)}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                chartTab === tab.id
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4 KPIs Principales (sin tarjetas anidadas, divisores limpios) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 border-b border-slate-100 pb-4">
        <div className="pb-3 lg:pb-0 lg:pr-4">
          <p className="text-[11px] font-medium text-slate-500">Ticket promedio</p>
          <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
            {formatMoneyPrecise(stats.avgTicket)}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
            {stats.deltaVsMonthPct !== null ? (
              <span
                className={
                  stats.deltaVsMonthPct >= 0
                    ? 'text-emerald-700 font-semibold'
                    : 'text-rose-700 font-semibold'
                }
              >
                {stats.deltaVsMonthPct >= 0 ? `+${stats.deltaVsMonthPct}%` : `${stats.deltaVsMonthPct}%`} vs mes ({formatMoneyRound(stats.monthAvg)})
              </span>
            ) : (
              <span>Promedio del período</span>
            )}
          </p>
        </div>

        <div className="pb-3 lg:pb-0 pl-3 lg:px-4">
          <p className="text-[11px] font-medium text-slate-500">Piezas por ticket</p>
          <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
            {stats.avgPieces.toFixed(1)} <span className="text-xs font-sans font-semibold text-slate-500">pzs</span>
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
            Mediana: <strong className="text-slate-700 font-mono">{formatMoneyRound(stats.medianTicket)}</strong> · Máx. <strong className="text-slate-700 font-mono">{formatMoneyRound(stats.maxTicket)}</strong>
          </p>
        </div>

        <div className="pt-3 lg:pt-0 lg:px-4">
          <p className="text-[11px] font-medium text-slate-500">Efectivo vs Tarjeta</p>
          <div className="mt-1 space-y-0.5 text-xs tabular-nums">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-slate-600">Efectivo ({stats.cashCount})</span>
              <strong className="font-mono text-slate-900">{formatMoneyPrecise(stats.cashAvg)}</strong>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-slate-600">Tarjeta ({stats.cardCount})</span>
              <strong className="font-mono text-emerald-700">{formatMoneyPrecise(stats.cardAvg)}</strong>
            </div>
          </div>
        </div>

        <div className="pt-3 lg:pt-0 pl-3 lg:pl-4">
          <p className="text-[11px] font-medium text-slate-500">Por Turno (T1 vs T2)</p>
          <div className="mt-1 space-y-0.5 text-xs tabular-nums">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-slate-600">T1 Mañana ({stats.t1Count})</span>
              <strong className="font-mono text-slate-900">{formatMoneyPrecise(stats.t1Avg)}</strong>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-slate-600">T2 Tarde ({stats.t2Count})</span>
              <strong className="font-mono text-slate-900">{formatMoneyPrecise(stats.t2Avg)}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Comparativa rápida de sucursales (Zakia vs El Refugio) + Gráfica */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Columna Gráfica (8/12) */}
        <div className="lg:col-span-8">
          {chartTab === 'diario' && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs text-slate-500 tabular-nums">
                <span>
                  Evolución diaria en <strong className="text-slate-800 capitalize">{MONTH_NAMES_ES[viewMonthIdx]} {viewYear}</strong>
                  {' · '}Prom. mes: <strong className="text-slate-900 font-mono">{formatMoneyPrecise(stats.monthAvg)}</strong>
                </span>
                {dailyTrendData.bestDay && (
                  <span>
                    Mayor: <strong className="text-emerald-700 font-mono">{dailyTrendData.bestDay.label} ({formatMoneyPrecise(dailyTrendData.bestDay.avg)})</strong>
                  </span>
                )}
              </div>

              {dailyTrendData.points.length === 0 ? (
                <div className="h-[205px] flex items-center justify-center text-xs text-slate-400">
                  Sin tickets de mostrador registrados en {MONTH_NAMES_ES[viewMonthIdx]} {viewYear}.
                </div>
              ) : (
                <div className="h-[205px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={dailyTrendData.points}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis
                        dataKey="dayNum"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={v => `$${v}`}
                      />
                      <Tooltip
                        cursor={{ fill: '#f8fafc' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const p = payload[0].payload as (typeof dailyTrendData.points)[number];
                          return (
                            <div className="bg-slate-900 text-white text-xs rounded-xl px-3 py-2 shadow-lg space-y-0.5 tabular-nums">
                              <div className="font-bold">{p.label}</div>
                              <div>
                                Ticket prom.: <strong className="font-mono text-amber-300">{formatMoneyPrecise(p.avg)}</strong>
                              </div>
                              <div className="text-slate-300">
                                {p.tickets} tickets · {p.avgPieces} pzs/ticket · {formatMoneyRound(p.sales)}
                              </div>
                            </div>
                          );
                        }}
                      />
                      {stats.monthAvg > 0 && (
                        <ReferenceLine
                          y={stats.monthAvg}
                          stroke="#94a3b8"
                          strokeDasharray="4 4"
                        />
                      )}
                      <Bar
                        dataKey="avg"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={26}
                        onClick={(data) => {
                          if (data && data.date) onSelectDate(String(data.date));
                        }}
                        className="cursor-pointer"
                      >
                        {dailyTrendData.points.map(entry => {
                          const isSel = entry.date === selectedDate;
                          const aboveAvg = entry.avg >= stats.monthAvg;
                          return (
                            <Cell
                              key={entry.date}
                              fill={isSel ? '#0f172a' : aboveAvg ? '#0f766e' : '#cbd5e1'}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}

          {chartTab === 'hora' && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs text-slate-500 tabular-nums">
                <span>Ticket promedio por hora del día ({periodLabel})</span>
                {hourlyData.peakHour && (
                  <span>
                    Hora de mayor ticket:{' '}
                    <strong className="text-emerald-700 font-mono">
                      {hourlyData.peakHour.fullLabel} ({formatMoneyPrecise(hourlyData.peakHour.avg)})
                    </strong>
                  </span>
                )}
              </div>

              {hourlyData.points.length === 0 ? (
                <div className="h-[205px] flex items-center justify-center text-xs text-slate-400">
                  Sin tickets de mostrador en {periodLabel}.
                </div>
              ) : (
                <div className="h-[205px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={hourlyData.points}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis
                        dataKey="shortLabel"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={v => `$${v}`}
                      />
                      <Tooltip
                        cursor={{ fill: '#f8fafc' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const p = payload[0].payload as (typeof hourlyData.points)[number];
                          return (
                            <div className="bg-slate-900 text-white text-xs rounded-xl px-3 py-2 shadow-lg space-y-0.5 tabular-nums">
                              <div className="font-bold">{p.fullLabel}</div>
                              <div>
                                Ticket prom.: <strong className="font-mono text-amber-300">{formatMoneyPrecise(p.avg)}</strong>
                              </div>
                              <div className="text-slate-300">
                                {p.tickets} tickets · {p.avgPieces} pzs/ticket
                              </div>
                            </div>
                          );
                        }}
                      />
                      {stats.avgTicket > 0 && (
                        <ReferenceLine
                          y={stats.avgTicket}
                          stroke="#94a3b8"
                          strokeDasharray="4 4"
                        />
                      )}
                      <Bar dataKey="avg" radius={[6, 6, 0, 0]} maxBarSize={30}>
                        {hourlyData.points.map(entry => {
                          const isPeak = hourlyData.peakHour?.hour === entry.hour;
                          return (
                            <Cell
                              key={entry.hour}
                              fill={isPeak ? '#D95D39' : '#334155'}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}

          {chartTab === 'rangos' && (
            <div className="space-y-2.5">
              <div className="text-xs text-slate-500">
                Distribución de tickets por monto de compra ({periodLabel})
              </div>
              {stats.count === 0 ? (
                <div className="h-[180px] flex items-center justify-center text-xs text-slate-400">
                  Sin tickets de mostrador en {periodLabel}.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {bracketData.map(b => (
                    <div key={b.id} className="py-2 space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                        <span className="font-semibold text-slate-800">{b.label}</span>
                        <span className="text-slate-500">
                          <strong className="text-slate-900 font-mono">{b.count}</strong> tickets ({b.pctTickets}%) ·{' '}
                          <strong className="text-slate-900 font-mono">{formatMoneyRound(b.revenue)}</strong> ({b.pctRevenue}% venta)
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-slate-800 transition-all"
                          style={{ width: `${b.barPct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Columna Comparativa Zakia vs El Refugio (4/12) */}
        <div className="lg:col-span-4 lg:border-l lg:border-slate-100 lg:pl-5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-slate-700">
              Comparativa por sucursal ({periodLabel})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Gasto promedio por cliente en mostrador
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            <div className="py-2.5 flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-emerald-800">Zakia</div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {stats.zakiaCount} tickets · {stats.zakiaAvgPieces.toFixed(1)} pzs/ticket
                </div>
              </div>
              <div className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                {formatMoneyPrecise(stats.zakiaAvg)}
              </div>
            </div>

            <div className="py-2.5 flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#B84524]">El Refugio</div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {stats.refugioCount} tickets · {stats.refugioAvgPieces.toFixed(1)} pzs/ticket
                </div>
              </div>
              <div className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                {formatMoneyPrecise(stats.refugioAvg)}
              </div>
            </div>
          </div>

          {stats.zakiaCount > 0 && stats.refugioCount > 0 && (
            <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600 tabular-nums">
              {stats.zakiaAvg >= stats.refugioAvg ? (
                <span>
                  <strong className="text-emerald-800">Zakia</strong> lidera por{' '}
                  <strong className="font-mono text-slate-900">
                    {formatMoneyPrecise(stats.zakiaAvg - stats.refugioAvg)}
                  </strong>{' '}
                  por ticket.
                </span>
              ) : (
                <span>
                  <strong className="text-[#B84524]">El Refugio</strong> lidera por{' '}
                  <strong className="font-mono text-slate-900">
                    {formatMoneyPrecise(stats.refugioAvg - stats.zakiaAvg)}
                  </strong>{' '}
                  por ticket.
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
