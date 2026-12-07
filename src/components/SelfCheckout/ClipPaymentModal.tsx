import React, { useEffect, useRef, useState } from 'react';
import { CreditCard, X, CheckCircle2, RotateCcw, AlertCircle, ShieldCheck } from 'lucide-react';
import { BranchId } from '../../types';
import {
  cancelClipPaymentIntent,
  createClipPaymentIntent,
  fetchClipPaymentStatus,
} from '../../services/clipTerminalService';
import { playCashSound } from '../../utils/audio';
import { SmilingBolillito } from './SmilingBolillito';

interface ClipPaymentModalProps {
  isOpen: boolean;
  amount: number;
  folio: string;
  branch: BranchId;
  totalPieces: number;
  onCancel: () => void;
  onSuccess: (details: {
    authCode: string;
    reference: string;
    cardLast4?: string;
    isTestMode?: boolean;
  }) => void;
}

type PaymentStage =
  | 'initializing'
  | 'waiting_card'
  | 'pending_credentials'
  | 'approved'
  | 'error';

export const ClipPaymentModal: React.FC<ClipPaymentModalProps> = ({
  isOpen,
  amount,
  folio,
  branch,
  totalPieces,
  onCancel,
  onSuccess,
}) => {
  const [stage, setStage] = useState<PaymentStage>('initializing');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [paymentRequestId, setPaymentRequestId] = useState<string>('');
  const [approvedInfo, setApprovedInfo] = useState<{
    authCode: string;
    cardLast4?: string;
    isTestMode?: boolean;
  } | null>(null);
  const [countdown, setCountdown] = useState<number>(4);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const completedRef = useRef<boolean>(false);
  const requestIdRef = useRef<string>('');

  const clearPoll = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const finishApproved = (info: { authCode: string; cardLast4?: string; isTestMode?: boolean }) => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearPoll();
    playCashSound();
    setApprovedInfo(info);
    setStage('approved');
    setCountdown(4);
    onSuccess({
      authCode: info.authCode,
      reference: folio,
      cardLast4: info.cardLast4,
      isTestMode: info.isTestMode,
    });
  };

  const startClipCharge = async () => {
    clearPoll();
    completedRef.current = false;
    setErrorMessage('');
    setApprovedInfo(null);
    setStage('initializing');

    try {
      const res = await createClipPaymentIntent({
        amount,
        reference: folio,
        branch,
        description: `Autocobro ${branch === 'zakia' ? 'Zakia' : 'El Refugio'} · ${totalPieces} pz`,
      });

      if (!res.configured || res.mode === 'pending_credentials') {
        setStage('pending_credentials');
        return;
      }

      if (res.error) {
        setErrorMessage(res.message || 'No se pudo iniciar el cobro en Clip.');
        setStage('error');
        return;
      }

      const reqId = res.paymentRequestId || folio;
      setPaymentRequestId(reqId);
      requestIdRef.current = reqId;
      setStage('waiting_card');

      pollTimerRef.current = setInterval(async () => {
        if (completedRef.current) return;
        try {
          const statusRes = await fetchClipPaymentStatus(reqId, branch);
          if (statusRes.status === 'approved') {
            finishApproved({
              authCode: statusRes.authCode || `CLIP-${Date.now().toString().slice(-6)}`,
              cardLast4: statusRes.cardLast4,
              isTestMode: false,
            });
          } else if (statusRes.status === 'rejected' || statusRes.status === 'cancelled') {
            clearPoll();
            setErrorMessage(
              statusRes.status === 'cancelled'
                ? 'Pago cancelado en la terminal Clip.'
                : 'Tarjeta declinada. Intenta nuevamente.'
            );
            setStage('error');
          }
        } catch {
          // Mantener sondeo en caso de micro-corte momentáneo
        }
      }, 1800);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error al conectar con la terminal Clip.');
      setStage('error');
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearPoll();
      completedRef.current = false;
      requestIdRef.current = '';
      return;
    }
    startClipCharge();
    return () => {
      clearPoll();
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

  const handleCloseClick = async () => {
    clearPoll();
    if (stage === 'waiting_card' && requestIdRef.current && !completedRef.current) {
      await cancelClipPaymentIntent(requestIdRef.current, branch);
    }
    onCancel();
  };

  const handleSimulateApproval = () => {
    finishApproved({
      authCode: `CLIP-DEMO-${Math.floor(1000 + Math.random() * 9000)}`,
      cardLast4: '4242',
      isTestMode: true,
    });
  };

  const branchLabel = branch === 'zakia' ? 'Zakia' : 'El Refugio';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pago con tarjeta Clip"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E5E1DA] shadow-2xl overflow-hidden">
        {/* Cabecera compacta */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#FAF8F6] border-b border-[#EFECE6]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#D95D39]/10 text-[#D95D39] flex items-center justify-center">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#2C1810] leading-tight">
                Pago con Tarjeta · Clip
              </h2>
              <p className="text-xs text-slate-500 font-medium">
                {branchLabel} · Folio {folio}
              </p>
            </div>
          </div>

          {stage !== 'approved' && (
            <button
              type="button"
              onClick={handleCloseClick}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 transition-colors"
              aria-label="Cerrar"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Cuerpo */}
        <div className="p-6 text-center">
          {/* Monto destacado */}
          {stage !== 'approved' && (
            <div className="mb-5">
              <div className="text-xs uppercase tracking-wider font-bold text-slate-500">
                Total a pagar ({totalPieces} {totalPieces === 1 ? 'pieza' : 'piezas'})
              </div>
              <div className="text-4xl font-black tabular-nums text-[#2C1810] mt-0.5">
                ${amount.toFixed(2)}
              </div>
            </div>
          )}

          {stage === 'initializing' && (
            <div className="py-4 flex flex-col items-center gap-3">
              <SmilingBolillito size="md" />
              <div className="w-8 h-8 border-4 border-[#D95D39]/25 border-t-[#D95D39] rounded-full animate-spin" />
              <p className="text-sm font-semibold text-slate-700">
                Conectando con la terminal Clip...
              </p>
            </div>
          )}

          {stage === 'waiting_card' && (
            <div className="py-2 flex flex-col items-center gap-4">
              <SmilingBolillito size="md" />
              <div className="w-full rounded-xl bg-[#FFF5F0] border border-[#F5D0C3] p-4">
                <p className="text-base font-extrabold text-[#2C1810]">
                  Acerca o inserta tu tarjeta en la terminal Clip
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  Esperando confirmación automática...
                </p>
                {paymentRequestId && (
                  <p className="text-[11px] font-mono text-slate-400 mt-2">
                    Ref: {paymentRequestId}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleCloseClick}
                className="w-full h-11 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors"
              >
                Cancelar cobro
              </button>
            </div>
          )}

          {stage === 'pending_credentials' && (
            <div className="flex flex-col items-center gap-4">
              <SmilingBolillito size="md" />
              <div className="w-full rounded-xl bg-amber-50 border border-amber-200 p-4 text-left">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-extrabold text-amber-950">
                      Terminal Clip lista para activar
                    </p>
                    <p className="text-xs text-amber-900/80 mt-1 leading-relaxed">
                      En cuanto llegue tu terminal Clip, agrega las credenciales en Secrets y los
                      cobros reales se enviarán directo sin cambiar nada del diseño.
                    </p>
                  </div>
                </div>
              </div>

              <div className="w-full flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleSimulateApproval}
                  className="w-full h-12 rounded-xl bg-[#D95D39] hover:bg-[#C14D2A] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  Simular pago con tarjeta (Prueba)
                </button>
                <button
                  type="button"
                  onClick={handleCloseClick}
                  className="w-full h-11 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Volver al pedido
                </button>
              </div>
            </div>
          )}

          {stage === 'error' && (
            <div className="flex flex-col items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
                <AlertCircle className="w-8 h-8" />
              </div>
              <p className="text-sm font-bold text-slate-800">{errorMessage}</p>
              <div className="w-full grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseClick}
                  className="h-11 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Volver
                </button>
                <button
                  type="button"
                  onClick={startClipCharge}
                  className="h-11 rounded-xl bg-[#D95D39] hover:bg-[#C14D2A] text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Reintentar
                </button>
              </div>
            </div>
          )}

          {stage === 'approved' && (
            <div className="py-2 flex flex-col items-center gap-3">
              <SmilingBolillito size="lg" celebrating />
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="w-6 h-6" />
                <h3 className="text-2xl font-black text-[#2C1810]">¡Gracias por tu compra!</h3>
              </div>
              <p className="text-lg font-extrabold tabular-nums text-emerald-700">
                Pago aprobado · ${amount.toFixed(2)}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                Folio {folio}
                {approvedInfo?.authCode ? ` · Aut. ${approvedInfo.authCode}` : ''}
                {approvedInfo?.isTestMode ? ' (Modo prueba)' : ''}
              </p>
              <button
                type="button"
                onClick={onCancel}
                className="mt-2 w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-base transition-colors cursor-pointer"
              >
                Nuevo pedido ({countdown}s)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
