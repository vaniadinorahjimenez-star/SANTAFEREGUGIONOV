import React, { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Minus,
  Plus,
  Trash2,
  ExternalLink,
  Check,
  Copy,
  Delete,
  X,
} from 'lucide-react';
import { BranchId, SaleTicket, TicketItem } from '../../types';
import {
  getNextTicketFolio,
  getNowTimeString,
  getTodayString,
} from '../../utils/storage';
import { playBeep } from '../../utils/audio';
import {
  ClipTerminalStatus,
  fetchClipTerminalStatus,
} from '../../services/clipTerminalService';
import { SmilingBolillito } from './SmilingBolillito';
import { ClipPaymentModal } from './ClipPaymentModal';

export interface SelfCheckoutProduct {
  id: string;
  name: string;
  price: number;
  group: 'salado' | 'dulce';
}

export const SELF_CHECKOUT_PRODUCTS: SelfCheckoutProduct[] = [
  { id: 'sc_bolillo', name: 'Bolillo', price: 5, group: 'salado' },
  { id: 'sc_baguette_25', name: 'Baguette 25 cm', price: 25, group: 'salado' },
  { id: 'sc_baguette_50', name: 'Baguette 50 cm', price: 50, group: 'salado' },
  { id: 'sc_rosca_mini', name: 'Rosca Mini', price: 50, group: 'dulce' },
  { id: 'sc_esfera_rellena', name: 'Esfera Rellena', price: 35, group: 'dulce' },
  { id: 'sc_rosca_caja', name: 'Rosca en Caja', price: 55, group: 'dulce' },
  { id: 'sc_galletas_mantequilla', name: 'Galletas Mantequilla', price: 65, group: 'dulce' },
  { id: 'sc_galletas_artesanales', name: 'Galletas Artesanales', price: 65, group: 'dulce' },
];

const QUICK_PIECES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const QUICK_LARGE_PIECES = [15, 20, 30, 40, 50];
const ALL_PRESET_PIECES = new Set([...QUICK_PIECES, ...QUICK_LARGE_PIECES]);

interface SelfCheckoutKioskProps {
  branch: BranchId;
  onChangeBranch?: (branch: BranchId) => void;
  tickets: SaleTicket[];
  onSaveTicket: (ticket: SaleTicket) => void;
  standalone?: boolean;
  lockedBranch?: boolean;
}

export const SelfCheckoutKiosk: React.FC<SelfCheckoutKioskProps> = ({
  branch,
  onChangeBranch,
  tickets,
  onSaveTicket,
  standalone = false,
  lockedBranch = false,
}) => {
  const [selectedMultiplier, setSelectedMultiplier] = useState<number>(1);
  const [cart, setCart] = useState<TicketItem[]>([]);
  const [isPaymentOpen, setIsPaymentOpen] = useState<boolean>(false);
  const [activeFolio, setActiveFolio] = useState<string>('');
  const [paymentSnapshot, setPaymentSnapshot] = useState<{
    amount: number;
    totalPieces: number;
    folio: string;
  }>({ amount: 0, totalPieces: 0, folio: '' });
  const [clipStatus, setClipStatus] = useState<ClipTerminalStatus | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [customQtyModal, setCustomQtyModal] = useState<{
    isOpen: boolean;
    targetProductId: string | null;
    targetProductName?: string;
    value: string;
  }>({
    isOpen: false,
    targetProductId: null,
    value: '',
  });

  useEffect(() => {
    let active = true;
    fetchClipTerminalStatus(branch).then((status) => {
      if (active) setClipStatus(status);
    });
    return () => {
      active = false;
    };
  }, [branch]);

  const branchTickets = useMemo(
    () => tickets.filter((t) => (t.branch || 'refugio') === branch),
    [tickets, branch]
  );

  const qtyByProductId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart) {
      if (item.productId) {
        map[item.productId] = (map[item.productId] || 0) + item.quantity;
      }
    }
    return map;
  }, [cart]);

  const totalPieces = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );

  const totalAmount = useMemo(
    () => cart.reduce((acc, item) => acc + item.total, 0),
    [cart]
  );

  const handleAddProduct = (product: SelfCheckoutProduct) => {
    playBeep(880, 'sine', 0.05);
    const qtyToAdd = selectedMultiplier;

    setCart((prev) => {
      const existingIdx = prev.findIndex((i) => i.productId === product.id);
      if (existingIdx >= 0) {
        const next = [...prev];
        const current = next[existingIdx];
        const newQty = current.quantity + qtyToAdd;
        next[existingIdx] = {
          ...current,
          quantity: newQty,
          total: newQty * product.price,
        };
        return next;
      }
      return [
        ...prev,
        {
          id: `sc-item-${product.id}`,
          productId: product.id,
          name: product.name,
          price: product.price,
          quantity: qtyToAdd,
          total: qtyToAdd * product.price,
        },
      ];
    });

    if (selectedMultiplier !== 1) {
      setSelectedMultiplier(1);
    }
  };

  const handleUpdateQty = (productId: string, delta: number) => {
    playBeep(delta > 0 ? 840 : 620, 'sine', 0.04);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          return {
            ...item,
            quantity: nextQty,
            total: nextQty * item.price,
          };
        })
        .filter((item): item is TicketItem => item !== null)
    );
  };

  const handleClearCart = () => {
    setCart([]);
    setSelectedMultiplier(1);
  };

  const openCustomQtyModal = (targetProductId: string | null = null, targetProductName?: string, initialVal?: number) => {
    playBeep(760, 'sine', 0.03);
    setCustomQtyModal({
      isOpen: true,
      targetProductId,
      targetProductName,
      value: initialVal && initialVal > 0 ? String(initialVal) : '',
    });
  };

  const handleCustomQtyDigit = (digit: string) => {
    playBeep(780, 'sine', 0.025);
    setCustomQtyModal((prev) => {
      const next = (prev.value + digit).replace(/^0+/, '').slice(0, 3);
      return { ...prev, value: next };
    });
  };

  const handleCustomQtyBackspace = () => {
    playBeep(600, 'sine', 0.025);
    setCustomQtyModal((prev) => ({ ...prev, value: prev.value.slice(0, -1) }));
  };

  const handleApplyCustomQty = () => {
    const parsed = parseInt(customQtyModal.value, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setCustomQtyModal({ isOpen: false, targetProductId: null, value: '' });
      return;
    }
    const clamped = Math.min(500, parsed);
    playBeep(880, 'sine', 0.04);

    if (customQtyModal.targetProductId) {
      const targetId = customQtyModal.targetProductId;
      setCart((prev) =>
        prev.map((item) =>
          item.productId === targetId
            ? { ...item, quantity: clamped, total: clamped * item.price }
            : item
        )
      );
    } else {
      setSelectedMultiplier(clamped);
    }
    setCustomQtyModal({ isOpen: false, targetProductId: null, value: '' });
  };

  const handleStartPayment = () => {
    if (cart.length === 0 || totalAmount <= 0) return;
    const nextFolio = getNextTicketFolio(branchTickets, branch);
    setActiveFolio(nextFolio);
    setPaymentSnapshot({
      amount: totalAmount,
      totalPieces,
      folio: nextFolio,
    });
    setIsPaymentOpen(true);
  };

  const handlePaymentSuccess = (details: {
    authCode: string;
    reference: string;
    cardLast4?: string;
    isTestMode?: boolean;
  }) => {
    const newTicket: SaleTicket = {
      id: `sale-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      folio: details.reference || activeFolio || getNextTicketFolio(branchTickets, branch),
      branch,
      timestamp: new Date().toISOString(),
      date: getTodayString(),
      time: getNowTimeString(true),
      items: cart.map((item) => ({ ...item })),
      subtotal: totalAmount,
      discount: 0,
      total: totalAmount,
      paymentMethod: 'tarjeta',
      cardTerminal: 'clip',
      cardAuthCode: details.authCode,
      cardReference: details.reference || activeFolio,
      cardLast4: details.cardLast4,
      amountPaid: totalAmount,
      change: 0,
      pointsEarned: 0,
      pointsRedeemed: 0,
      cashier: details.isTestMode ? 'Autocobro (Prueba)' : 'Autocobro',
      shift: new Date().getHours() < 15 ? 'turno1' : 'turno2',
    };

    onSaveTicket(newTicket);
  };

  const handleClosePaymentModal = () => {
    setIsPaymentOpen(false);
    // Si ya se guardó o cerró tras aprobación, limpiamos para el siguiente cliente solo si hubo cobro o se reseteó
  };

  const handlePaymentCompleteAndReset = (details: {
    authCode: string;
    reference: string;
    cardLast4?: string;
    isTestMode?: boolean;
  }) => {
    handlePaymentSuccess(details);
    setCart([]);
    setSelectedMultiplier(1);
  };

  const kioskUrl = useMemo(() => {
    if (typeof window === 'undefined') return '?vista=autocobro';
    return `${window.location.origin}${window.location.pathname}?vista=autocobro&sucursal=${branch}`;
  }, [branch]);

  const handleCopyKioskLink = async () => {
    try {
      await navigator.clipboard.writeText(kioskUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {}
  };

  return (
    <div
      className={`${
        standalone ? 'h-[100dvh]' : 'h-[calc(100dvh-74px)] rounded-2xl border border-[#E5E1DA]'
      } w-full bg-[#FAF8F6] text-[#2C1810] flex flex-col overflow-hidden select-none`}
    >
      {/* Cabecera delgada de una sola línea */}
      <header className="shrink-0 h-13 px-3 sm:px-4 bg-white border-b border-[#E5E1DA] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <SmilingBolillito size="xs" />
          <h1 className="text-lg sm:text-xl font-black tracking-tight text-[#2C1810] truncate">
            Autocobro
          </h1>
          <span className="hidden sm:inline text-xs font-semibold text-slate-400">·</span>
          <span className="hidden sm:inline text-xs font-bold text-[#D95D39] truncate">
            {branch === 'zakia' ? 'Zakia' : 'El Refugio'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!lockedBranch && onChangeBranch && (
            <div className="inline-flex rounded-lg bg-[#F3EFEA] p-0.5 border border-[#E5E1DA]">
              <button
                type="button"
                onClick={() => onChangeBranch('refugio')}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  branch === 'refugio'
                    ? 'bg-[#D95D39] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Refugio
              </button>
              <button
                type="button"
                onClick={() => onChangeBranch('zakia')}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  branch === 'zakia'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Zakia
              </button>
            </div>
          )}

          {!standalone && (
            <div className="hidden md:flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyKioskLink}
                className="h-8 px-2.5 rounded-lg border border-[#E5E1DA] bg-[#FAF8F6] hover:bg-[#F3EFEA] text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Copiar enlace directo para tablet de clientes"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Enlace kiosco
                  </>
                )}
              </button>
              <a
                href={`?vista=autocobro&sucursal=${branch}`}
                className="h-8 px-2.5 rounded-lg bg-[#2C1810] hover:bg-[#43261A] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                title="Abrir en pantalla completa para clientes"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Pantalla cliente
              </a>
            </div>
          )}
        </div>
      </header>

      {/* Vista principal única (sin scroll) */}
      <div className="flex-1 min-h-0 grid grid-cols-12 gap-2.5 sm:gap-3 p-2.5 sm:p-3 overflow-hidden">
        {/* Columna izquierda: Piezas + Productos */}
        <section className="col-span-12 md:col-span-8 flex flex-col gap-2.5 min-h-0 overflow-hidden">
          {/* Selector rápido de número de piezas (1-10, 15-50 y + manual) */}
          <div className="shrink-0 bg-white border border-[#E5E1DA] rounded-xl px-2.5 py-2 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-extrabold uppercase tracking-wide text-slate-500 px-1 shrink-0 w-12">
                Piezas
              </span>
              <div className="flex-1 grid grid-cols-10 gap-1">
                {QUICK_PIECES.map((num) => {
                  const isSelected = selectedMultiplier === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        playBeep(760, 'sine', 0.03);
                        setSelectedMultiplier(num);
                      }}
                      className={`h-10 rounded-lg font-black text-base tabular-nums transition-all cursor-pointer active:scale-95 ${
                        isSelected
                          ? 'bg-[#D95D39] text-white shadow-xs'
                          : 'bg-[#FAF8F6] text-[#2C1810] border border-[#E5E1DA] hover:bg-[#FFF5F0]'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-400 px-1 shrink-0 w-12">
                +10 pz
              </span>
              <div className="flex-1 grid grid-cols-6 gap-1">
                {QUICK_LARGE_PIECES.map((num) => {
                  const isSelected = selectedMultiplier === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        playBeep(760, 'sine', 0.03);
                        setSelectedMultiplier(num);
                      }}
                      className={`h-9 rounded-lg font-black text-sm tabular-nums transition-all cursor-pointer active:scale-95 ${
                        isSelected
                          ? 'bg-[#D95D39] text-white shadow-xs'
                          : 'bg-[#FAF8F6] text-[#2C1810] border border-[#E5E1DA] hover:bg-[#FFF5F0]'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() =>
                    openCustomQtyModal(
                      null,
                      undefined,
                      !ALL_PRESET_PIECES.has(selectedMultiplier) ? selectedMultiplier : undefined
                    )
                  }
                  className={`h-9 rounded-lg font-black text-sm tabular-nums transition-all cursor-pointer active:scale-95 inline-flex items-center justify-center gap-1 ${
                    !ALL_PRESET_PIECES.has(selectedMultiplier)
                      ? 'bg-[#D95D39] text-white shadow-xs'
                      : 'bg-[#2C1810] text-white hover:bg-[#43261A]'
                  }`}
                  title="Escribir cantidad manual de piezas"
                >
                  <Plus className="w-4 h-4" />
                  {!ALL_PRESET_PIECES.has(selectedMultiplier) ? selectedMultiplier : 'Manual'}
                </button>
              </div>
            </div>
          </div>

          {/* Grid compacto de los 8 productos (exactamente 1 pantalla, sin scroll) */}
          <div className="flex-1 min-h-0 grid grid-cols-2 sm:grid-cols-4 grid-rows-4 sm:grid-rows-2 gap-2.5">
            {SELF_CHECKOUT_PRODUCTS.map((product) => {
              const countInCart = qtyByProductId[product.id] || 0;
              const isSalado = product.group === 'salado';

              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => handleAddProduct(product)}
                  className={`relative rounded-2xl border p-3 sm:p-3.5 text-left flex flex-col justify-between transition-all cursor-pointer active:scale-[0.98] ${
                    countInCart > 0
                      ? 'bg-[#FFF7F3] border-[#D95D39] ring-1 ring-[#D95D39]/40 shadow-xs'
                      : 'bg-white border-[#E5E1DA] hover:border-[#D95D39]/60 hover:bg-[#FFFDFB]'
                  }`}
                >
                  {/* Barra superior de acento sutil */}
                  <div className="flex items-start justify-between gap-2 w-full">
                    <span
                      className={`w-7 h-1.5 rounded-full mt-1 ${
                        isSalado ? 'bg-amber-500' : 'bg-[#D95D39]'
                      }`}
                    />
                    {countInCart > 0 && (
                      <span className="min-w-7 h-7 px-2 rounded-lg bg-[#D95D39] text-white text-sm font-black tabular-nums inline-flex items-center justify-center">
                        ×{countInCart}
                      </span>
                    )}
                  </div>

                  {/* Nombre y precio limpios */}
                  <div className="mt-auto">
                    <div className="text-base sm:text-lg font-extrabold text-[#2C1810] leading-tight">
                      {product.name}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-2xl sm:text-3xl font-black tabular-nums text-[#D95D39]">
                        ${product.price}
                      </span>
                      {selectedMultiplier > 1 && (
                        <span className="text-xs font-extrabold tabular-nums text-slate-500">
                          +{selectedMultiplier} pz
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Columna derecha: Ticket compacto + Pagar con Tarjeta */}
        <aside className="col-span-12 md:col-span-4 flex flex-col min-h-0 bg-white border border-[#E5E1DA] rounded-2xl overflow-hidden">
          {/* Header del pedido */}
          <div className="shrink-0 px-3.5 py-2.5 border-b border-[#EFECE6] flex items-center justify-between">
            <div className="flex items-baseline gap-2">
              <h2 className="text-base font-black text-[#2C1810]">Tu pedido</h2>
              <span className="text-xs font-bold tabular-nums text-slate-500">
                {totalPieces} {totalPieces === 1 ? 'pz' : 'pzs'}
              </span>
            </div>

            {cart.length > 0 && (
              <button
                type="button"
                onClick={handleClearCart}
                className="h-8 px-2.5 rounded-lg text-xs font-bold text-slate-500 hover:text-red-600 hover:bg-red-50 inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpiar
              </button>
            )}
          </div>

          {/* Lista compacta de piezas (filas delgadas) */}
          <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-3 gap-2">
                <SmilingBolillito size="md" />
                <p className="text-sm font-bold text-slate-700">
                  Elige tu pan y las piezas
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#F1EDE7]">
                {cart.map((item) => (
                  <li
                    key={item.id}
                    className="py-1.5 px-1 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#2C1810] truncate leading-tight">
                        {item.name}
                      </div>
                      <div className="text-xs font-semibold tabular-nums text-slate-500">
                        ${item.price} c/u
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleUpdateQty(item.productId || '', -1)}
                        className="w-8 h-8 rounded-lg bg-[#F5F2EC] hover:bg-[#EAE4DC] text-[#2C1810] flex items-center justify-center transition-colors cursor-pointer"
                        aria-label={`Quitar uno de ${item.name}`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openCustomQtyModal(item.productId || null, item.name, item.quantity)
                        }
                        className="min-w-8 h-8 px-1.5 rounded-lg text-center text-sm font-black tabular-nums text-[#2C1810] hover:bg-[#FFF5F0] hover:text-[#D95D39] transition-colors cursor-pointer"
                        title="Tocar para cambiar cantidad manual"
                      >
                        {item.quantity}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateQty(item.productId || '', 1)}
                        className="w-8 h-8 rounded-lg bg-[#F5F2EC] hover:bg-[#EAE4DC] text-[#2C1810] flex items-center justify-center transition-colors cursor-pointer"
                        aria-label={`Agregar uno de ${item.name}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="w-16 text-right text-sm font-black tabular-nums text-[#2C1810] shrink-0">
                      ${item.total}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Total + Botón único de pago con tarjeta */}
          <div className="shrink-0 p-3 border-t border-[#EFECE6] bg-[#FFFDFB] space-y-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-extrabold uppercase tracking-wide text-slate-500">
                Total
              </span>
              <span className="text-3xl font-black tabular-nums text-[#2C1810]">
                ${totalAmount.toFixed(2)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleStartPayment}
              disabled={cart.length === 0}
              className="w-full h-14 rounded-xl bg-[#D95D39] hover:bg-[#C14D2A] disabled:bg-slate-300 disabled:text-slate-500 text-white font-black text-lg flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer disabled:cursor-not-allowed active:scale-[0.99]"
            >
              <CreditCard className="w-5 h-5" />
              Pagar con Tarjeta
            </button>

            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-0.5">
              <span>Solo pago con tarjeta · Clip</span>
              {!standalone && clipStatus && (
                <span
                  className={
                    clipStatus.configured ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'
                  }
                >
                  {clipStatus.configured ? 'Clip activa' : 'Pendiente credenciales'}
                </span>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Modal de cobro Clip */}
      <ClipPaymentModal
        isOpen={isPaymentOpen}
        amount={paymentSnapshot.amount}
        folio={paymentSnapshot.folio || activeFolio}
        branch={branch}
        totalPieces={paymentSnapshot.totalPieces}
        onCancel={handleClosePaymentModal}
        onSuccess={handlePaymentCompleteAndReset}
      />

      {/* Modal táctil de cantidad manual de piezas */}
      {customQtyModal.isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cantidad manual de piezas"
        >
          <div className="w-full max-w-xs rounded-2xl bg-white border border-[#E5E1DA] shadow-2xl overflow-hidden">
            <div className="px-4 py-3 bg-[#FAF8F6] border-b border-[#EFECE6] flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-[#2C1810]">
                  {customQtyModal.targetProductName
                    ? customQtyModal.targetProductName
                    : '¿Cuántas piezas?'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCustomQtyModal({ isOpen: false, targetProductId: null, value: '' })}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200/70 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="h-14 rounded-xl bg-[#FAF8F6] border border-[#E5E1DA] px-4 flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-400">Piezas</span>
                <span className="text-3xl font-black tabular-nums text-[#2C1810]">
                  {customQtyModal.value || '0'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleCustomQtyDigit(digit)}
                    className="h-12 rounded-xl bg-[#FAF8F6] hover:bg-[#FFF5F0] border border-[#E5E1DA] text-xl font-black tabular-nums text-[#2C1810] active:scale-95 transition-all cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCustomQtyModal((prev) => ({ ...prev, value: '' }))}
                  className="h-12 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-extrabold text-slate-600 active:scale-95 transition-all cursor-pointer"
                >
                  Borrar
                </button>
                <button
                  type="button"
                  onClick={() => handleCustomQtyDigit('0')}
                  className="h-12 rounded-xl bg-[#FAF8F6] hover:bg-[#FFF5F0] border border-[#E5E1DA] text-xl font-black tabular-nums text-[#2C1810] active:scale-95 transition-all cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleCustomQtyBackspace}
                  className="h-12 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
                  aria-label="Borrar último dígito"
                >
                  <Delete className="w-5 h-5" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleApplyCustomQty}
                disabled={!customQtyModal.value || parseInt(customQtyModal.value, 10) <= 0}
                className="w-full h-12 rounded-xl bg-[#D95D39] hover:bg-[#C14D2A] disabled:bg-slate-300 disabled:text-slate-500 text-white font-black text-base transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                Usar {customQtyModal.value || '0'} piezas
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
