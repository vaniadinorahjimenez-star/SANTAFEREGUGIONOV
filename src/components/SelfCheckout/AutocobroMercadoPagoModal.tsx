import React, { useEffect, useRef, useState } from 'react';
import {
  CreditCard,
  X,
  CheckCircle2,
  RotateCcw,
  AlertCircle,
  ShieldCheck,
  Radio,
} from 'lucide-react';
import {
  cancelAutocobroPointIntent,
  checkAutocobroPointIntent,
  createAutocobroPointIntent,
} from '../../services/autocobroMercadoPagoService';
import { playCashSound } from '../../utils/audio';
import { SmilingBolillito } from './SmilingBolillito';

interface AutocobroMercadoPagoModalProps {
  isOpen: boolean;
  amount: number;
  folio: string;
  totalPieces: number;
  onCancel: () => void;
  onSuccess: (details: {
    authCode: string;
    reference: string;
    cardLast4?: string;
  }) => void;
}

type KioskPaymentStage =
  | 'initializing'
  | 'waiting_card'
  | 'processing'
  | 'pending_credentials'
  | 'approved'
  | 'error';

export const AutocobroMercadoPagoModal: React.FC<AutocobroMercadoPagoModalProps> = ({
  isOpen,
  amount,
  folio,
  totalPieces,
  onCancel,
  onSuccess,
}) => {
  const [stage, setStage] = useState<KioskPaymentStage>('initializing');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [tokenTruncated, setTokenTruncated] = useState<boolean>(false);
  const [approvedInfo, setApprovedInfo] = useState<{
    authCode: string;
    cardLast4?: string;
  } | null>(null);
  const [countdown, setCountdown] = useState<number>(4);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedRef = useRef<boolean>(false);
  const flowIdRef = useRef<number>(0);
  const activeIntentIdRef = useRef<string>('');
  const serverCreatedAtRef = useRef<number | undefined>(undefined);
  const pollCountRef = useRef<number>(0);

  const clearPoll = () => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const finishApproved = (info: { authCode: string; cardLast4?: string; reference?: string }) => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearPoll();
    activeIntentIdRef.current = '';
    playCashSound();
    setApprovedInfo({ authCode: info.authCode, cardLast4: info.cardLast4 });
    setStage('approved');
    setCountdown(4);
    onSuccess({
      authCode: info.authCode,
      reference: info.reference || folio,
      cardLast4: info.cardLast4,
    });
  };

  const schedulePoll = (flowId: number, intentId: string) => {
    clearPoll();
    pollTimerRef.current = setTimeout(async () => {
      if (completedRef.current || flowIdRef.current !== flowId) return;

      pollCountRef.current += 1;
      const deepCheck = pollCountRef.current % 3 === 0;

      const statusRes = await checkAutocobroPointIntent({
        intentId,
        reference: folio,
        amount,
        serverCreatedAt: serverCreatedAtRef.current,
        deepCheck,
      });

      if (completedRef.current || flowIdRef.current !== flowId) return;

      if (statusRes.status === 'approved') {
        finishApproved({
          authCode: statusRes.authCode || `MP-${Date.now().toString().slice(-6)}`,
          cardLast4: statusRes.cardLast4,
          reference: statusRes.reference || folio,
        });
        return;
      }

      if (statusRes.status === 'declined' || statusRes.status === 'cancelled') {
        clearPoll();
        activeIntentIdRef.current = '';
        setErrorMessage(
          statusRes.message ||
            (statusRes.status === 'cancelled'
              ? 'Pago cancelado en la terminal.'
              : 'Tarjeta declinada. Intenta nuevamente.')
        );
        setStage('error');
        return;
      }

      if (statusRes.status === 'processing') {
        setStage('processing');
      }

      // Seguir consultando (incluso ante micro-cortes de red)
      schedulePoll(flowId, intentId);
    }, 1400);
  };

  const startMercadoPagoCharge = async () => {
    const flowId = ++flowIdRef.current;
    clearPoll();
    completedRef.current = false;
    activeIntentIdRef.current = '';
    serverCreatedAtRef.current = undefined;
    pollCountRef.current = 0;
    setErrorMessage('');
    setTokenTruncated(false);
    setApprovedInfo(null);
    setStage('initializing');

    const res = await createAutocobroPointIntent({
      amount,
      reference: folio,
    });

    if (flowIdRef.current !== flowId) return;

    if (!res.configured || res.mode === 'pending_credentials') {
      setTokenTruncated(Boolean(res.tokenTruncated));
      setErrorMessage(res.message || '');
      setStage('pending_credentials');
      return;
    }

    if (!res.success || !res.intentId) {
      setErrorMessage(res.message || 'No se pudo enviar el cobro a la terminal Mercado Pago.');
      setStage('error');
      return;
    }

    activeIntentIdRef.current = res.intentId;
    serverCreatedAtRef.current = res.serverCreatedAt;
    setStage('waiting_card');
    schedulePoll(flowId, res.intentId);
  };

  useEffect(() => {
    if (!isOpen) {
      flowIdRef.current += 1;
      clearPoll();
      if (activeIntentIdRef.current && !completedRef.current) {
        cancelAutocobroPointIntent(activeIntentIdRef.current);
      }
      activeIntentIdRef.current = '';
      completedRef.current = false;
      return;
    }

    startMercadoPagoCharge();

    return () => {
      flowIdRef.current += 1;
      clearPoll();
      if (activeIntentIdRef.current && !completedRef.current) {
        cancelAutocobroPointIntent(activeIntentIdRef.current);
      }
      activeIntentIdRef.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, folio]);

  // Cierre automático suave tras pago aprobado para dejar listo al siguiente cliente
  useEffect(() => {
    if (stage !== 'approved' || !isOpen) return;
    if (countdown <= 0) {
      onCancel();
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [stage, countdown, isOpen, onCancel]);

  if (!isOpen) return null;

  const handleAbort = async () => {
    flowIdRef.current += 1;
    clearPoll();
    const idToCancel = activeIntentIdRef.current;
    activeIntentIdRef.current = '';
    if (idToCancel && !completedRef.current) {
      cancelAutocobroPointIntent(idToCancel);
    }
    onCancel();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cobro con tarjeta en terminal Mercado Pago"
    >
      <div className="w-full max-w-md rounded-3xl bg-white shadow-2xl border-2 border-[#E7D8C9] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[#FFF6EE] border-b border-[#E7D8C9]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#009EE3] text-white flex items-center justify-center shadow-xs">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-black leading-tight">
                Pago con Tarjeta · Mercado Pago
              </h3>
              <p className="text-xs font-bold text-slate-600">
                Caja Rápida · {totalPieces} {totalPieces === 1 ? 'pieza' : 'piezas'} · Folio {folio}
              </p>
            </div>
          </div>
          {stage !== 'approved' && (
            <button
              type="button"
              onClick={handleAbort}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 hover:bg-black/5 transition-colors cursor-pointer"
              aria-label="Cancelar cobro"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 text-center space-y-5">
          {/* Monto grande */}
          <div className="rounded-2xl bg-[#FAF6F0] border border-[#E7D8C9] py-4 px-5">
            <span className="text-xs font-black uppercase tracking-wider text-slate-600">
              Total a pagar
            </span>
            <div className="text-5xl font-black text-black tabular-nums mt-1">
              ${amount.toFixed(2)}
            </div>
          </div>

          {stage === 'initializing' && (
            <div className="py-5 space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full border-4 border-[#009EE3]/20 border-t-[#009EE3] animate-spin" />
              <p className="text-base font-black text-black">
                Enviando cobro a la terminal Mercado Pago...
              </p>
            </div>
          )}

          {(stage === 'waiting_card' || stage === 'processing') && (
            <div className="py-3 space-y-4">
              <div className="flex justify-center">
                <SmilingBolillito size="md" />
              </div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-50 border border-sky-200 text-sky-900 text-xs font-black">
                <Radio className="w-3.5 h-3.5 animate-pulse text-[#009EE3]" />
                {stage === 'processing'
                  ? 'Procesando tarjeta con el banco...'
                  : 'Terminal lista · Esperando tarjeta'}
              </div>
              <div className="space-y-1">
                <p className="text-xl font-black text-black leading-snug">
                  {stage === 'processing'
                    ? 'No retires la tarjeta todavía'
                    : 'Acerca, inserta o desliza tu tarjeta en la terminal'}
                </p>
                <p className="text-sm font-semibold text-slate-600">
                  Aceptamos Visa, Mastercard, Carnet y pago sin contacto.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAbort}
                className="w-full py-3.5 rounded-xl border-2 border-slate-300 text-black font-black text-base hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancelar cobro
              </button>
            </div>
          )}

          {stage === 'pending_credentials' && (
            <div className="space-y-4">
              <div className="flex justify-center">
                <SmilingBolillito size="md" />
              </div>
              <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-4 text-left space-y-1.5">
                <div className="flex items-center gap-2 text-amber-950 font-black text-sm">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[#D95D39]" />
                  {tokenTruncated
                    ? 'Access Token incompleto en el servidor'
                    : 'Terminal N950 lista — falta activar Access Token'}
                </div>
                <p className="text-xs font-semibold text-amber-900 leading-relaxed">
                  La terminal de Caja Rápida (<strong>N950 · SN NCD600532942</strong>) ya está vinculada de forma independiente sin tocar las demás terminales. Solo falta guardar el <strong>Access Token completo</strong> de producción en el secreto del servidor <code className="font-mono font-black">MP_AUTOCOBRO_ACCESS_TOKEN</code>.
                </p>
              </div>

              <button
                type="button"
                onClick={handleAbort}
                className="w-full py-3.5 rounded-xl bg-black hover:bg-neutral-800 text-white font-black text-base transition-colors cursor-pointer"
              >
                Regresar al pedido
              </button>
            </div>
          )}

          {stage === 'approved' && (
            <div className="py-2 space-y-4">
              <div className="flex justify-center">
                <SmilingBolillito size="lg" />
              </div>
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-100 text-emerald-900 text-sm font-black">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                ¡Pago aprobado!
              </div>
              <div>
                <p className="text-2xl font-black text-black">¡Gracias por tu compra!</p>
                <p className="text-sm font-semibold text-slate-600 mt-1">
                  Autorización: {approvedInfo?.authCode}
                  {approvedInfo?.cardLast4 ? ` · Tarjeta ****${approvedInfo.cardLast4}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onCancel}
                className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-lg transition-colors cursor-pointer"
              >
                Listo ({countdown}s)
              </button>
            </div>
          )}

          {stage === 'error' && (
            <div className="py-2 space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center">
                <AlertCircle className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <p className="text-lg font-black text-black">No se completó el cobro</p>
                <p className="text-sm font-semibold text-rose-700">{errorMessage}</p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleAbort}
                  className="py-3.5 rounded-xl border-2 border-slate-300 text-black font-black text-base hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Volver
                </button>
                <button
                  type="button"
                  onClick={startMercadoPagoCharge}
                  className="py-3.5 rounded-xl bg-[#009EE3] hover:bg-[#0086C3] text-white font-black text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Reintentar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
