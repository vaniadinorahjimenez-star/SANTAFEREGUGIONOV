import React, { useRef, useState } from 'react';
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
  BakeryOrder,
  DeliveryShift,
  DriverCustomer,
  DriverDaySettlement
} from '../../types';
import {
  getDailyDeliverySheet,
  getNormalizedDriverCustomerItems,
  loadDriverSettlements,
  resolveDeliveryBreadUnitPrice,
  shiftLocalDate
} from '../../utils/storage';
import { MONTH_NAMES_ES } from '../../utils/salesAnalyticsUtils';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  meta?: {
    source?: string;
    dateRange?: { desde: string; hasta: string } | null;
    monthsCount?: number | null;
    clientsCount?: number | null;
  };
}

interface RepartosAgentPanelProps {
  driverCustomers: DriverCustomer[];
  orders?: BakeryOrder[];
  selectedDate: string;
  activeShift: DeliveryShift;
  isOpen: boolean;
  onToggleOpen: (next: boolean) => void;
}

const QUICK_REPARTOS_QUESTIONS = [
  '¿Cuánto han vendido Osvaldo y Simón por mes?',
  '¿Qué turnos o entregas no coinciden y qué comentarios hay?',
  '¿Cuánto falta por liquidar de Osvaldo y Simón?',
  '¿Cuáles son los clientes que más pan compran en reparto?',
  '¿Cuántos bolillos se han entregado en reparto este mes?'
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

export const RepartosAgentPanel: React.FC<RepartosAgentPanelProps> = ({
  driverCustomers,
  selectedDate,
  activeShift,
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

  // Build local fallback snapshot from the last 60 days of local delivery sheets + settlements
  const buildLocalRepartosFallback = (question: string) => {
    const tokens = normalizeText(question)
      .split(' ')
      .filter((t) => t.length >= 3);
    const terms = Array.from(new Set(tokens.flatMap((t) => [t, stemSpanishWord(t)])));

    const clientById = new Map<string, DriverCustomer>();
    driverCustomers.forEach((c) => {
      if (c?.id) clientById.set(c.id, c);
    });

    const settlements = loadDriverSettlements();
    const settlementByKey = new Map<string, DriverDaySettlement>();
    settlements.forEach((s) => {
      if (s?.id) settlementByKey.set(s.id, s);
    });

    const monthlyMap = new Map<
      string,
      {
        monthKey: string;
        total: number;
        pieces: number;
        osvaldo: number;
        osvaldoPieces: number;
        simon: number;
        simonPieces: number;
        settled: number;
        pending: number;
      }
    >();

    const clientStats = new Map<
      string,
      { name: string; norm: string; driver: string; total: number; pieces: number }
    >();
    const breadStats = new Map<
      string,
      { name: string; norm: string; qty: number; total: number }
    >();

    const shifts: DeliveryShift[] = ['madrugada', 'manana', 'tarde'];
    const mismatchesAndComments: Array<Record<string, unknown>> = [];

    let minDate = '';
    let maxDate = '';

    for (let offset = 0; offset < 60; offset++) {
      const dateStr = shiftLocalDate(selectedDate, -offset);
      const mk = dateStr.slice(0, 7);

      for (const sh of shifts) {
        const sheet = getDailyDeliverySheet(dateStr, sh);
        const runKeys = Object.keys(sheet || {});
        let osvaldoShiftAmt = 0;
        let simonShiftAmt = 0;

        for (const runKey of runKeys) {
          const baseId = runKey.includes('__run_') ? runKey.split('__run_')[0] : runKey;
          const client = clientById.get(baseId);
          if (!client || (client.driverId !== 'osvaldo' && client.driverId !== 'simon')) continue;

          const items = getNormalizedDriverCustomerItems(client);
          const qtyMap = sheet[runKey] || {};

          for (const [bName, rawQ] of Object.entries(qtyMap)) {
            const q = Number(rawQ) || 0;
            if (q <= 0) continue;
            if (!minDate || dateStr < minDate) minDate = dateStr;
            if (!maxDate || dateStr > maxDate) maxDate = dateStr;

            const price = resolveDeliveryBreadUnitPrice(client, bName, items);
            const amt = q * price;

            if (!monthlyMap.has(mk)) {
              monthlyMap.set(mk, {
                monthKey: mk,
                total: 0,
                pieces: 0,
                osvaldo: 0,
                osvaldoPieces: 0,
                simon: 0,
                simonPieces: 0,
                settled: 0,
                pending: 0
              });
            }
            const m = monthlyMap.get(mk)!;
            m.total += amt;
            m.pieces += q;
            if (client.driverId === 'simon') {
              m.simon += amt;
              m.simonPieces += q;
              simonShiftAmt += amt;
            } else {
              m.osvaldo += amt;
              m.osvaldoPieces += q;
              osvaldoShiftAmt += amt;
            }

            if (!clientStats.has(client.id)) {
              clientStats.set(client.id, {
                name: client.name,
                norm: normalizeText(client.name),
                driver: client.driverId === 'simon' ? 'Simón' : 'Osvaldo',
                total: 0,
                pieces: 0
              });
            }
            const cs = clientStats.get(client.id)!;
            cs.total += amt;
            cs.pieces += q;

            const normB = normalizeText(bName);
            if (!breadStats.has(normB)) {
              breadStats.set(normB, { name: bName, norm: normB, qty: 0, total: 0 });
            }
            const bs = breadStats.get(normB)!;
            bs.qty += q;
            bs.total += amt;
          }
        }

        (['osvaldo', 'simon'] as const).forEach((drv) => {
          const shiftAmt = drv === 'simon' ? simonShiftAmt : osvaldoShiftAmt;
          const rec = settlementByKey.get(`${dateStr}_${drv}_${sh}`);
          if (shiftAmt > 0 && monthlyMap.has(mk)) {
            const m = monthlyMap.get(mk)!;
            if (rec?.settled) m.settled += shiftAmt;
            else m.pending += shiftAmt;
          }
          const comment = (rec?.comment || '').trim();
          const hasDel = rec?.deliveredAmount !== undefined && rec?.deliveredAmount !== null;
          const diff = hasDel ? round2(Number(rec?.deliveredAmount) - shiftAmt) : null;
          const hasMis =
            Boolean(rec?.hasMismatch) || (diff !== null && Math.abs(diff) >= 0.01);
          const cIssues = Object.values(rec?.clientIssues || {});
          if (hasMis || comment || cIssues.length > 0) {
            mismatchesAndComments.push({
              fecha: dateStr,
              repartidor: drv === 'simon' ? 'Simón' : 'Osvaldo',
              turno: sh,
              noCoincide: hasMis,
              montoSistema: round2(shiftAmt),
              montoRealRecibido: hasDel ? round2(Number(rec?.deliveredAmount)) : null,
              diferencia: diff,
              comentarioTurno: comment || null,
              comentariosClientes: cIssues
            });
          }
        });
      }
    }

    const monthly = Array.from(monthlyMap.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map((m) => ({
        mes: m.monthKey,
        nombreMes: formatMonthLabel(m.monthKey),
        totalRepartos: round2(m.total),
        piezasTotales: m.pieces,
        osvaldo: { monto: round2(m.osvaldo), piezas: m.osvaldoPieces },
        simon: { monto: round2(m.simon), piezas: m.simonPieces },
        liquidado: round2(m.settled),
        pendienteLiquidar: round2(m.pending)
      }));

    const allC = Array.from(clientStats.values());
    const allB = Array.from(breadStats.values());

    return {
      rangoFechas: { desde: minDate || selectedDate, hasta: maxDate || selectedDate },
      totalesGlobales: {
        mesesConDatos: monthly.length,
        clientesActivos: allC.length,
        totalRepartosAcumulado: round2(monthly.reduce((a, m) => a + m.totalRepartos, 0))
      },
      resumenPorMes: monthly,
      diferenciasYComentariosEnRojo: mismatchesAndComments.slice(0, 40),
      coincidenciasExactasPorPregunta: {
        terminosBuscados: terms,
        clientesCoincidentes: allC
          .filter((c) => terms.some((t) => c.norm.includes(t) || t.includes(c.norm)))
          .slice(0, 20),
        productosCoincidentes: allB
          .filter((b) => terms.some((t) => b.norm.includes(t) || t.includes(b.norm)))
          .slice(0, 20)
      },
      top25ClientesReparto: [...allC].sort((a, b) => b.total - a.total).slice(0, 20),
      top25PanesEnReparto: [...allB].sort((a, b) => b.qty - a.qty).slice(0, 20)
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

    setMessages((prev) => [...prev, userMsg]);
    setInputValue('');
    setErrorMessage('');
    setIsLoading(true);

    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);

    try {
      const res = await fetch('/api/repartos-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          selectedDate,
          activeShift,
          forceRefresh,
          clientAnalytics: buildLocalRepartosFallback(question)
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.answer) {
        setErrorMessage(
          data?.error || 'No se pudo obtener respuesta del asistente de repartos. Intenta nuevamente.'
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
      setErrorMessage('Error de conexión con el servidor del asistente. Verifica tu internet e intenta de nuevo.');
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
      id="repartos-agent-panel"
      className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs"
    >
      {/* Cabecera compacta igual al Agente de Historial y Caja */}
      <div className="px-3.5 py-2 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onToggleOpen(!isOpen)}
          className="flex items-center gap-2.5 text-left cursor-pointer min-w-0 flex-1"
        >
          <div className="w-7 h-7 rounded-lg bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xs sm:text-sm font-bold tracking-tight text-white">
                Asistente de Repartos (Osvaldo y Simón)
              </h2>
              {lastMeta?.monthsCount ? (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white/10 text-amber-200">
                  {lastMeta.monthsCount} meses analizados
                </span>
              ) : null}
            </div>
            <p className="text-[10.5px] text-slate-300 truncate">
              Pregunta totales por mes, saldos pendientes por liquidar, clientes, piezas o diferencias y comentarios en rojo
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
            id="toggle-repartos-agent-btn"
            onClick={() => onToggleOpen(!isOpen)}
            className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{isOpen ? 'Ocultar' : 'Preguntar'}</span>
            {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Cuerpo expandido */}
      {isOpen && (
        <div className="p-3 sm:p-4 bg-slate-50/70 space-y-3">
          {/* Preguntas rápidas sugeridas */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_REPARTOS_QUESTIONS.map((q) => (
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
                              ? `Repartos: ${msg.meta.dateRange.desde} a ${msg.meta.dateRange.hasta}`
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
                    <span>Consultando repartos, liquidaciones y diferencias...</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}

          {/* Error */}
          {errorMessage && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Input */}
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              ref={inputRef}
              id="repartos-agent-input"
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              disabled={isLoading}
              placeholder="Ej: ¿Cuánto falta por liquidar Osvaldo? o ¿Qué entregas no coincidieron?"
              className="flex-1 bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900 disabled:opacity-60"
            />
            <button
              id="repartos-agent-send-btn"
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
