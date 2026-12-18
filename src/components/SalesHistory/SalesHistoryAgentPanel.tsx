import React, { useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Send,
  RefreshCw,
  Trash2,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Loader2,
  Copy,
  Check
} from 'lucide-react';
import {
  SaleTicket,
  BakeryOrder,
  VipOrder,
  CashOutflowItem
} from '../../types';
import {
  extractTicketDate,
  extractOrderDate,
  isDeliveryTicket,
  MONTH_NAMES_ES
} from '../../utils/salesAnalyticsUtils';
import { getTodayString } from '../../utils/storage';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  meta?: {
    source?: string;
    dateRange?: { desde: string; hasta: string } | null;
    ticketsCount?: number | null;
    monthsCount?: number | null;
  };
}

interface SalesHistoryAgentPanelProps {
  tickets: SaleTicket[];
  orders: BakeryOrder[];
  vipOrders: VipOrder[];
  outflows: CashOutflowItem[];
  branchScope: 'todas' | 'zakia' | 'refugio';
  isOpen: boolean;
  onToggleOpen: (next: boolean) => void;
}

const QUICK_QUESTIONS = [
  '¿Cuánto se ha vendido por mes?',
  '¿Cuántas mieles se han vendido?',
  '¿Cuáles son los 10 productos más vendidos?',
  'Compara Zakia vs El Refugio por mes',
  '¿Cuánto salió en salidas y préstamos este mes?'
];

function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemSpanishWord(word: string): string {
  const w = normalizeText(word);
  if (w.length <= 3) return w;
  if (w.endsWith('ces') && w.length > 4) return `${w.slice(0, -3)}z`;
  if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && w.length > 3) return w.slice(0, -1);
  return w;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  if (!y || !Number.isFinite(idx) || idx < 0 || idx > 11) return monthKey;
  return `${MONTH_NAMES_ES[idx]} ${y}`;
}

/**
 * Renders safe formatted text (**bold**, bullet lines, paragraphs) using pure React elements.
 */
function renderFormattedLines(text: string): React.ReactNode {
  const renderInlineBold = (line: string, keyPrefix: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={`${keyPrefix}-b-${idx}`} className="font-bold text-slate-900">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
    });
  };

  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let currentBullets: string[] = [];

  const flushBullets = (keyIdx: number) => {
    if (currentBullets.length === 0) return;
    blocks.push(
      <ul key={`ul-${keyIdx}`} className="list-disc pl-4 space-y-1 my-1.5">
        {currentBullets.map((b, i) => (
          <li key={`li-${keyIdx}-${i}`} className="text-[13px] leading-relaxed text-slate-800">
            {renderInlineBold(b, `li-${keyIdx}-${i}`)}
          </li>
        ))}
      </ul>
    );
    currentBullets = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushBullets(idx);
      return;
    }
    if (/^([-*•])\s+/.test(trimmed)) {
      currentBullets.push(trimmed.replace(/^([-*•])\s+/, ''));
      return;
    }
    flushBullets(idx);
    blocks.push(
      <p key={`p-${idx}`} className="text-[13px] leading-relaxed text-slate-800 my-1">
        {renderInlineBold(trimmed, `p-${idx}`)}
      </p>
    );
  });

  flushBullets(lines.length);
  return blocks;
}

export const SalesHistoryAgentPanel: React.FC<SalesHistoryAgentPanelProps> = ({
  tickets,
  orders,
  vipOrders,
  outflows,
  branchScope,
  isOpen,
  onToggleOpen
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastMeta, setLastMeta] = useState<ChatMessage['meta'] | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Local fallback analytics computed from browser datasets (in case cloud DB is offline)
  const localIndex = useMemo(() => {
    const monthlyMap = new Map<
      string,
      {
        monthKey: string;
        mostradorTotal: number;
        zakiaTotal: number;
        refugioTotal: number;
        repartoTotal: number;
        vipTotal: number;
        grandTotal: number;
        cashTotal: number;
        cardTotal: number;
        ticketsCount: number;
        piecesCount: number;
        outflowsTotal: number;
      }
    >();

    const productMap = new Map<
      string,
      {
        name: string;
        norm: string;
        totalQty: number;
        totalRevenue: number;
        zakiaQty: number;
        refugioQty: number;
        repartoQty: number;
        byMonth: Record<string, { qty: number; revenue: number }>;
      }
    >();

    const ensureMonth = (mk: string) => {
      if (!monthlyMap.has(mk)) {
        monthlyMap.set(mk, {
          monthKey: mk,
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
          outflowsTotal: 0
        });
      }
      return monthlyMap.get(mk)!;
    };

    const addProd = (
      rawName: string,
      qty: number,
      rev: number,
      mk: string,
      branch: 'zakia' | 'refugio',
      isReparto: boolean
    ) => {
      const name = String(rawName || '').trim();
      const norm = normalizeText(name);
      if (!name || !norm || qty <= 0) return;
      if (!productMap.has(norm)) {
        productMap.set(norm, {
          name,
          norm,
          totalQty: 0,
          totalRevenue: 0,
          zakiaQty: 0,
          refugioQty: 0,
          repartoQty: 0,
          byMonth: {}
        });
      }
      const p = productMap.get(norm)!;
      p.totalQty += qty;
      p.totalRevenue += rev;
      if (isReparto) p.repartoQty += qty;
      else if (branch === 'zakia') p.zakiaQty += qty;
      else p.refugioQty += qty;
      if (mk) {
        if (!p.byMonth[mk]) p.byMonth[mk] = { qty: 0, revenue: 0 };
        p.byMonth[mk].qty += qty;
        p.byMonth[mk].revenue += rev;
      }
    };

    let minDate = '';
    let maxDate = '';

    for (const t of tickets) {
      if (!t) continue;
      const dateStr = extractTicketDate(t);
      if (!dateStr) continue;
      if (!minDate || dateStr < minDate) minDate = dateStr;
      if (!maxDate || dateStr > maxDate) maxDate = dateStr;
      const mk = dateStr.slice(0, 7);
      const m = ensureMonth(mk);
      const total = Number(t.total) || 0;
      const rep = isDeliveryTicket(t);
      const br: 'zakia' | 'refugio' = t.branch === 'zakia' ? 'zakia' : 'refugio';
      const items = Array.isArray(t.items) ? t.items : [];
      const pieces = items.reduce((a, it) => a + (Number(it.quantity) || 0), 0);

      if (rep) {
        m.repartoTotal += total;
      } else {
        m.mostradorTotal += total;
        m.ticketsCount += 1;
        if (br === 'zakia') m.zakiaTotal += total;
        else m.refugioTotal += total;
        if (t.paymentMethod === 'tarjeta') m.cardTotal += total;
        else m.cashTotal += total;
      }
      m.grandTotal += total;
      m.piecesCount += pieces;

      for (const it of items) {
        const q = Number(it.quantity) || 0;
        const rev = Number(it.subtotal) || q * (Number(it.unitPrice) || 0);
        addProd(it.productName, q, rev, mk, br, rep);
      }
    }

    for (const v of vipOrders) {
      if (!v || v.status === 'cancelado') continue;
      const dateStr = String(v.date || '').slice(0, 10);
      if (!dateStr) continue;
      const mk = dateStr.slice(0, 7);
      const m = ensureMonth(mk);
      const total = Number(v.total) || 0;
      m.vipTotal += total;
      m.grandTotal += total;
      for (const it of v.items || []) {
        const q = Number(it.quantity) || 0;
        const rev = Number(it.subtotal) || q * (Number(it.unitPrice) || 0);
        addProd(it.productName, q, rev, mk, 'refugio', false);
      }
    }

    for (const o of orders) {
      if (!o || o.status === 'cancelado') continue;
      const dateStr = extractOrderDate(o);
      const mk = dateStr.slice(0, 7);
      const br: 'zakia' | 'refugio' = o.branch === 'zakia' ? 'zakia' : 'refugio';
      for (const it of o.items || []) {
        const q = Number(it.quantity) || 0;
        const rev = Number(it.subtotal) || q * (Number(it.unitPrice) || 0);
        addProd(`${it.productName} (Pedido)`, q, rev, mk, br, false);
      }
    }

    for (const out of outflows) {
      if (!out) continue;
      const dateStr = String(out.date || '').slice(0, 10);
      if (!dateStr) continue;
      const mk = dateStr.slice(0, 7);
      ensureMonth(mk).outflowsTotal += Number(out.amount) || 0;
    }

    const monthly = Array.from(monthlyMap.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map((m) => ({
        mes: m.monthKey,
        nombreMes: formatMonthLabel(m.monthKey),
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
        salidasCaja: round2(m.outflowsTotal)
      }));

    return {
      minDate,
      maxDate,
      monthly,
      products: Array.from(productMap.values())
    };
  }, [tickets, orders, vipOrders, outflows]);

  const buildLocalFallbackPayload = (question: string) => {
    const tokens = normalizeText(question)
      .split(' ')
      .filter((t) => t.length >= 3);
    const terms = Array.from(new Set(tokens.flatMap((t) => [t, stemSpanishWord(t)])));

    const formatProd = (p: (typeof localIndex.products)[number]) => ({
      producto: p.name,
      cantidadTotal: p.totalQty,
      ingresosTotales: round2(p.totalRevenue),
      zakia: { cantidad: p.zakiaQty },
      refugio: { cantidad: p.refugioQty },
      repartos: { cantidad: p.repartoQty },
      porMes: Object.fromEntries(
        (Object.entries(p.byMonth) as [string, { qty: number; revenue: number }][])
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([mk, v]) => [mk, { cantidad: v.qty, ingresos: round2(v.revenue) }])
      )
    });

    const matched = localIndex.products
      .filter((p) => terms.some((term) => p.norm.includes(term) || term.includes(p.norm)))
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 35)
      .map(formatProd);

    const topProducts = [...localIndex.products]
      .sort((a, b) => b.totalRevenue - a.totalRevenue)
      .slice(0, 25)
      .map(formatProd);

    return {
      rangoFechas: { desde: localIndex.minDate || 'sin datos', hasta: localIndex.maxDate || 'sin datos' },
      totalesGlobales: {
        ticketsAnalizados: tickets.length,
        mesesConDatos: localIndex.monthly.length,
        ventaTotalAcumulada: round2(localIndex.monthly.reduce((acc, m) => acc + m.ventaTotal, 0)),
        productosUnicos: localIndex.products.length
      },
      resumenPorMes: localIndex.monthly,
      coincidenciasExactasPorPregunta: {
        terminosBuscados: terms,
        productosCoincidentes: matched,
        resumenProductosCoincidentes:
          matched.length > 0
            ? {
                variantesEncontradas: matched.length,
                cantidadCombinada: matched.reduce((acc, p) => acc + p.cantidadTotal, 0),
                ingresosCombinados: round2(matched.reduce((acc, p) => acc + p.ingresosTotales, 0))
              }
            : null
      },
      top30ProductosMasVendidos: topProducts
    };
  };

  const sendQuestion = async (rawQuestion: string, forceRefresh = false) => {
    const question = rawQuestion.trim();
    if (!question || isLoading) return;

    if (!isOpen) {
      onToggleOpen(true);
    }

    const nowTime = new Date().toLocaleTimeString('es-MX', {
      hour: '2-digit',
      minute: '2-digit'
    });

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
      timestamp: nowTime
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputValue('');
    setErrorMessage('');
    setIsLoading(true);

    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);

    try {
      const res = await fetch('/api/sales-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          branchScope,
          todayStr: getTodayString(),
          forceRefresh,
          clientAnalytics: buildLocalFallbackPayload(question)
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.answer) {
        setErrorMessage(
          data?.error || 'No se pudo obtener respuesta del agente. Intenta nuevamente.'
        );
        return;
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: String(data.answer),
        timestamp: new Date().toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit'
        }),
        meta: data.meta || undefined
      };
      if (data.meta) {
        setLastMeta(data.meta);
      }
      setMessages((prev) => [...prev, assistantMsg]);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    } catch {
      setErrorMessage('Error de conexión con el servidor del agente. Verifica tu internet e intenta de nuevo.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendQuestion(inputValue);
  };

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <section
      id="sales-history-agent-panel"
      className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs"
    >
      {/* Cabecera compacta siempre visible */}
      <div className="px-4 py-2.5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onToggleOpen(!isOpen)}
          className="flex items-center gap-2.5 text-left cursor-pointer min-w-0 flex-1"
        >
          <div className="w-8 h-8 rounded-xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-amber-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xs sm:text-sm font-bold tracking-tight text-white">
                Agente de Consultas de Ventas y Caja
              </h2>
              {lastMeta?.monthsCount ? (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white/10 text-amber-200">
                  {lastMeta.monthsCount} meses analizados
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-slate-300 truncate">
              Pregunta ventas por mes, productos vendidos (ej. mieles, bolillos), sucursales o salidas de caja
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {isOpen && messages.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                  if (lastUser) sendQuestion(lastUser.text, true);
                }}
                disabled={isLoading}
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                title="Volver a consultar con datos frescos de la nube"
              >
                <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Actualizar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setErrorMessage('');
                }}
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-rose-500/30 text-[11px] font-semibold text-slate-200 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                title="Limpiar conversación"
              >
                <Trash2 className="w-3 h-3" />
                <span className="hidden sm:inline">Limpiar</span>
              </button>
            </>
          )}
          <button
            type="button"
            id="toggle-sales-agent-btn"
            onClick={() => onToggleOpen(!isOpen)}
            className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{isOpen ? 'Ocultar' : 'Preguntar'}</span>
            {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Cuerpo expandido del Agente */}
      {isOpen && (
        <div className="p-3 sm:p-4 bg-slate-50/70 space-y-3">
          {/* Preguntas rápidas sugeridas */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isLoading}
                onClick={() => sendQuestion(q)}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-[11.5px] font-semibold text-slate-700 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Historial de mensajes */}
          {messages.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-3 max-h-[380px] overflow-y-auto space-y-3">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[84%] rounded-2xl px-3.5 py-2.5 ${
                      msg.role === 'user'
                        ? 'bg-slate-900 text-white rounded-br-sm'
                        : 'bg-slate-50 border border-slate-200 text-slate-900 rounded-bl-sm'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="text-[13px] font-medium leading-relaxed">{msg.text}</p>
                    ) : (
                      <div>
                        {renderFormattedLines(msg.text)}
                        <div className="mt-2 pt-1.5 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500">
                          <span>
                            {msg.meta?.dateRange?.desde && msg.meta?.dateRange?.hasta
                              ? `Historial: ${msg.meta.dateRange.desde} a ${msg.meta.dateRange.hasta}`
                              : `Respondido ${msg.timestamp}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(msg)}
                            className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            {copiedId === msg.id ? (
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
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {isLoading && (
                <div className="flex justify-start">
                  <div className="bg-amber-50 border border-amber-200 rounded-2xl rounded-bl-sm px-3.5 py-2.5 inline-flex items-center gap-2 text-xs font-semibold text-amber-900">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700" />
                    <span>Calculando ventas exactas del historial...</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}

          {/* Mensaje de error si aplica */}
          {errorMessage && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Barra de escritura */}
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              ref={inputRef}
              id="sales-agent-input"
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              disabled={isLoading}
              placeholder="Ej: ¿Cuánto se vendió en noviembre? o ¿Cuántas mieles vendimos en Zakia?"
              className="flex-1 bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900 disabled:opacity-60"
            />
            <button
              id="sales-agent-send-btn"
              type="submit"
              disabled={isLoading || !inputValue.trim()}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0 transition-colors"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>Consultar</span>
            </button>
          </form>
        </div>
      )}
    </section>
  );
};
