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
  ShoppingBag,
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
  emoji: string;
  cardTheme: string;
  iconBg: string;
}

export const SELF_CHECKOUT_PRODUCTS: SelfCheckoutProduct[] = [
  {
    id: 'sc_bolillo',
    name: 'Bolillo',
    price: 5,
    emoji: '🥖',
    cardTheme: 'bg-gradient-to-br from-amber-50 to-amber-100/90 border-amber-400 hover:border-amber-500',
    iconBg: 'bg-amber-200/80 border-amber-300',
  },
  {
    id: 'sc_baguette_25',
    name: 'Baguette 25 cm',
    price: 25,
    emoji: '🥖',
    cardTheme: 'bg-gradient-to-br from-orange-50 to-orange-100/90 border-orange-400 hover:border-orange-500',
    iconBg: 'bg-orange-200/80 border-orange-300',
  },
  {
    id: 'sc_baguette_50',
    name: 'Baguette 50 cm',
    price: 50,
    emoji: '🥖',
    cardTheme: 'bg-gradient-to-br from-red-50 to-orange-100/90 border-red-300 hover:border-red-500',
    iconBg: 'bg-red-200/75 border-red-300',
  },
  {
    id: 'sc_rosca_mini',
    name: 'Rosca Mini',
    price: 50,
    emoji: '🍩',
    cardTheme: 'bg-gradient-to-br from-rose-50 to-pink-100/90 border-rose-300 hover:border-rose-500',
    iconBg: 'bg-rose-200/80 border-rose-300',
  },
  {
    id: 'sc_esfera_rellena',
    name: 'Esfera Rellena',
    price: 35,
    emoji: '🎄',
    cardTheme: 'bg-gradient-to-br from-emerald-50 to-teal-100/85 border-emerald-400 hover:border-emerald-500',
    iconBg: 'bg-emerald-200/80 border-emerald-300',
  },
  {
    id: 'sc_rosca_caja',
    name: 'Rosca en Caja',
    price: 55,
    emoji: '🎁',
    cardTheme: 'bg-gradient-to-br from-sky-50 to-cyan-100/85 border-sky-400 hover:border-sky-500',
    iconBg: 'bg-sky-200/80 border-sky-300',
  },
  {
    id: 'sc_galletas_mantequilla',
    name: 'Galletas Mantequilla',
    price: 65,
    emoji: '🍪',
    cardTheme: 'bg-gradient-to-br from-yellow-50 to-amber-100/90 border-yellow-400 hover:border-yellow-500',
    iconBg: 'bg-yellow-200/85 border-yellow-300',
  },
  {
    id: 'sc_galletas_artesanales',
    name: 'Galletas Artesanales',
    price: 65,
    emoji: '🥨',
    cardTheme: 'bg-gradient-to-br from-violet-50 to-purple-100/85 border-violet-300 hover:border-violet-500',
    iconBg: 'bg-violet-200/80 border-violet-300',
  },
];

const QUICK_PIECES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const QUICK_LARGE_PIECES: Array<{ value: number; theme: string }> = [
  { value: 15, theme: 'bg-amber-50 hover:bg-amber-100 border-amber-400' },
  { value: 20, theme: 'bg-emerald-50 hover:bg-emerald-100 border-emerald-400' },
  { value: 30, theme: 'bg-sky-50 hover:bg-sky-100 border-sky-400' },
  { value: 40, theme: 'bg-rose-50 hover:bg-rose-100 border-rose-400' },
  { value: 50, theme: 'bg-violet-50 hover:bg-violet-100 border-violet-400' },
];
const ALL_PRESET_PIECES = new Set([...QUICK_PIECES, ...QUICK_LARGE_PIECES.map((x) => x.value)]);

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

  const productEmojiById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of SELF_CHECKOUT_PRODUCTS) {
      map[p.id] = p.emoji;
    }
    return map;
  }, []);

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

  const openCustomQtyModal = (
    targetProductId: string | null = null,
    targetProductName?: string,
    initialVal?: number
  ) => {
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

  const isZakia = branch === 'zakia';

  return (
    <div
      className={`${
        standalone ? 'h-[100dvh]' : 'h-[calc(100dvh-74px)] rounded-2xl border-2 border-[#E7D4C4]'
      } w-full bg-gradient-to-b from-[#FFF8F1] via-[#FAF6F0] to-[#FFF4EA] text-black flex flex-col overflow-hidden select-none`}
    >
      {/* Cabecera alegre y colorida estilo Mostrador */}
      <header className="shrink-0 h-14 px-3 sm:px-4 bg-gradient-to-r from-[#FFF2E6] via-white to-[#FFF2E6] border-b-2 border-[#F0D5C0] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <SmilingBolillito size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-black leading-none truncate">
                Autocobro
              </h1>
              <span
                className={`px-2 py-0.5 rounded-lg text-xs font-black text-white shrink-0 ${
                  isZakia ? 'bg-emerald-600' : 'bg-[#D95D39]'
                }`}
              >
                {isZakia ? '🌿 Zakia' : '🥖 El Refugio'}
              </span>
            </div>
            <p className="text-[11px] font-bold text-amber-900/80 leading-tight hidden sm:block">
              Elige tus piezas, toca tu pan y paga con tarjeta
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!lockedBranch && onChangeBranch && (
            <div className="inline-flex rounded-xl bg-amber-100/80 p-0.5 border border-amber-300">
              <button
                type="button"
                onClick={() => onChangeBranch('refugio')}
                className={`px-2.5 py-1 text-xs font-black rounded-lg transition-colors cursor-pointer ${
                  branch === 'refugio'
                    ? 'bg-[#D95D39] text-white shadow-2xs'
                    : 'text-amber-950 hover:text-black'
                }`}
              >
                🥖 Refugio
              </button>
              <button
                type="button"
                onClick={() => onChangeBranch('zakia')}
                className={`px-2.5 py-1 text-xs font-black rounded-lg transition-colors cursor-pointer ${
                  branch === 'zakia'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-amber-950 hover:text-black'
                }`}
              >
                🌿 Zakia
              </button>
            </div>
          )}

          {!standalone && (
            <div className="hidden sm:flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyKioskLink}
                className="h-8 px-2.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-50 text-xs font-black text-black inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Copiar enlace directo para tableta vertical"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Enlace
                  </>
                )}
              </button>
              <a
                href={`?vista=autocobro&sucursal=${branch}`}
                className="h-8 px-2.5 rounded-lg bg-black hover:bg-neutral-800 text-white text-xs font-black inline-flex items-center gap-1.5 transition-colors"
                title="Abrir pantalla completa para tableta de clientes"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Tableta
              </a>
            </div>
          )}
        </div>
      </header>

      {/* Contenedor adaptativo: Vertical para Tableta (portrait) y 2 columnas en horizontal (landscape) — SIEMPRE SIN SCROLL */}
      <div className="flex-1 min-h-0 flex flex-col landscape:grid landscape:grid-cols-12 gap-2.5 p-2.5 sm:p-3 overflow-hidden">
        {/* Bloque principal: Piezas + 8 Productos con íconos y colores */}
        <section className="flex-1 min-h-0 landscape:col-span-8 flex flex-col gap-2.5 overflow-hidden">
          {/* Paso 1: Selector rápido de número de piezas (1-10, 15-50 y + Más) */}
          <div className="shrink-0 bg-white border-2 border-amber-300 rounded-2xl px-2.5 py-2 space-y-1.5 shadow-2xs">
            <div className="flex items-center gap-1.5">
              <span className="text-xs sm:text-sm font-black uppercase tracking-tight text-black shrink-0 w-14 flex items-center gap-1">
                <span>🔢</span> Pzas
              </span>
              <div className="flex-1 grid grid-cols-10 gap-1">
                {QUICK_PIECES.map((num) => {
                  const isSelected = selectedMultiplier === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        playBeep(520 + num * 30, 'sine', 0.03);
                        setSelectedMultiplier(num);
                      }}
                      className={`h-11 sm:h-12 rounded-xl font-black text-xl sm:text-2xl tabular-nums transition-all cursor-pointer active:scale-95 ${
                        isSelected
                          ? 'bg-[#D95D39] text-white border-2 border-[#9E3315] shadow-sm ring-2 ring-[#D95D39]/35'
                          : 'bg-gradient-to-b from-amber-50 to-orange-50/80 text-black border-2 border-amber-300 hover:border-[#D95D39] hover:bg-amber-100'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs font-black text-amber-950 shrink-0 w-14">
                +10 pz
              </span>
              <div className="flex-1 grid grid-cols-6 gap-1">
                {QUICK_LARGE_PIECES.map((item) => {
                  const isSelected = selectedMultiplier === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => {
                        playBeep(760, 'sine', 0.03);
                        setSelectedMultiplier(item.value);
                      }}
                      className={`h-10 sm:h-11 rounded-xl font-black text-lg sm:text-xl tabular-nums transition-all cursor-pointer active:scale-95 ${
                        isSelected
                          ? 'bg-[#D95D39] text-white border-2 border-[#9E3315] shadow-sm ring-2 ring-[#D95D39]/35'
                          : `${item.theme} text-black border-2`
                      }`}
                    >
                      {item.value}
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
                  className={`h-10 sm:h-11 rounded-xl font-black text-base sm:text-lg tabular-nums transition-all cursor-pointer active:scale-95 inline-flex items-center justify-center gap-1 ${
                    !ALL_PRESET_PIECES.has(selectedMultiplier)
                      ? 'bg-[#D95D39] text-white border-2 border-[#9E3315] shadow-sm'
                      : 'bg-black text-white hover:bg-neutral-800 border-2 border-black'
                  }`}
                  title="Escribir cantidad manual de piezas"
                >
                  <Plus className="w-5 h-5 stroke-[3]" />
                  {!ALL_PRESET_PIECES.has(selectedMultiplier) ? selectedMultiplier : 'Más'}
                </button>
              </div>
            </div>
          </div>

          {/* Paso 2: Grid colorido de los 8 productos (2×4 en tableta vertical, 4×2 en pantalla horizontal) */}
          <div className="flex-1 min-h-0 grid grid-cols-2 grid-rows-4 landscape:grid-cols-4 landscape:grid-rows-2 gap-2.5">
            {SELF_CHECKOUT_PRODUCTS.map((product) => {
              const countInCart = qtyByProductId[product.id] || 0;

              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => handleAddProduct(product)}
                  className={`relative rounded-2xl border-2 px-3 py-2.5 sm:p-3.5 text-left flex flex-col justify-between transition-all cursor-pointer active:scale-[0.97] shadow-2xs ${
                    countInCart > 0
                      ? `${product.cardTheme} border-[#D95D39] ring-2 ring-[#D95D39]/45 shadow-sm`
                      : product.cardTheme
                  }`}
                >
                  {/* Fila superior: Ícono divertido + insignia de cantidad en carrito */}
                  <div className="flex items-start justify-between gap-2 w-full">
                    <span
                      className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center text-2xl sm:text-3xl shadow-2xs shrink-0 ${product.iconBg}`}
                      aria-hidden="true"
                    >
                      {product.emoji}
                    </span>

                    {countInCart > 0 ? (
                      <span className="min-w-10 h-9 px-2.5 rounded-xl bg-[#D95D39] text-white text-lg sm:text-xl font-black tabular-nums inline-flex items-center justify-center shadow-xs">
                        ×{countInCart}
                      </span>
                    ) : (
                      selectedMultiplier > 1 && (
                        <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-black/15 text-xs sm:text-sm font-black tabular-nums text-[#C1431E]">
                          +{selectedMultiplier} pz
                        </span>
                      )
                    )}
                  </div>

                  {/* Fila inferior: Nombre en negro fuerte + Precio enorme negro */}
                  <div className="mt-auto pt-1 flex items-end justify-between gap-2 landscape:flex-col landscape:items-start">
                    <div className="text-base sm:text-xl landscape:text-lg font-black text-black leading-tight">
                      {product.name}
                    </div>
                    <div className="flex items-baseline gap-1.5 shrink-0 landscape:w-full landscape:justify-between">
                      <span className="text-3xl sm:text-4xl font-black tabular-nums text-black tracking-tight leading-none">
                        ${product.price}
                      </span>
                      {countInCart > 0 && selectedMultiplier > 1 && (
                        <span className="text-xs font-black tabular-nums text-[#C1431E]">
                          +{selectedMultiplier}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Bloque de Pedido y Pago: Anclado abajo en Tableta Vertical / Columna derecha en Horizontal */}
        <aside className="shrink-0 portrait:max-h-[30dvh] landscape:col-span-4 landscape:h-full flex flex-col min-h-0 bg-white border-2 border-amber-300 rounded-2xl overflow-hidden shadow-sm">
          {/* Header compacto del pedido */}
          <div className="shrink-0 px-3.5 py-2 bg-gradient-to-r from-amber-50 to-orange-50/70 border-b border-amber-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-[#D95D39] text-white flex items-center justify-center">
                <ShoppingBag className="w-4 h-4" />
              </span>
              <h2 className="text-base sm:text-lg font-black text-black">Tu pedido</h2>
              <span className="px-2 py-0.5 rounded-lg bg-white border border-amber-300 text-sm font-black tabular-nums text-black">
                {totalPieces} {totalPieces === 1 ? 'pz' : 'pzs'}
              </span>
            </div>

            {cart.length > 0 && (
              <button
                type="button"
                onClick={handleClearCart}
                className="h-8 px-2.5 rounded-lg bg-white border border-rose-200 text-xs font-black text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpiar
              </button>
            )}
          </div>

          {/* Lista compacta de piezas elegidas */}
          <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-1.5">
            {cart.length === 0 ? (
              <div className="h-full py-2 flex landscape:flex-col items-center justify-center text-center px-3 gap-3 landscape:gap-2">
                <SmilingBolillito size="sm" />
                <p className="text-base sm:text-lg font-black text-black">
                  ¡Toca tu pan favorito para empezar!
                </p>
              </div>
            ) : (
              <ul className="grid grid-cols-1 sm:grid-cols-2 landscape:grid-cols-1 gap-1.5">
                {cart.map((item) => (
                  <li
                    key={item.id}
                    className="py-1.5 px-2 rounded-xl bg-[#FFFBF7] border border-amber-200/90 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-1.5">
                      <span className="text-lg shrink-0" aria-hidden="true">
                        {productEmojiById[item.productId || ''] || '🥖'}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-black text-black truncate leading-tight">
                          {item.name}
                        </div>
                        <div className="text-xs font-bold tabular-nums text-slate-700">
                          ${item.price} c/u
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleUpdateQty(item.productId || '', -1)}
                        className="w-8 h-8 rounded-lg bg-white hover:bg-rose-50 border-2 border-amber-300 text-black flex items-center justify-center transition-colors cursor-pointer"
                        aria-label={`Quitar uno de ${item.name}`}
                      >
                        <Minus className="w-4 h-4 stroke-[3]" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openCustomQtyModal(item.productId || null, item.name, item.quantity)
                        }
                        className="min-w-8 h-8 px-1 rounded-lg text-center text-lg font-black tabular-nums text-black hover:bg-amber-100 transition-colors cursor-pointer"
                        title="Tocar para cambiar cantidad manual"
                      >
                        {item.quantity}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateQty(item.productId || '', 1)}
                        className="w-8 h-8 rounded-lg bg-white hover:bg-emerald-50 border-2 border-amber-300 text-black flex items-center justify-center transition-colors cursor-pointer"
                        aria-label={`Agregar uno de ${item.name}`}
                      >
                        <Plus className="w-4 h-4 stroke-[3]" />
                      </button>
                    </div>

                    <div className="w-16 text-right text-base sm:text-lg font-black tabular-nums text-black shrink-0">
                      ${item.total}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Barra inferior de Total + Botón dominante de Pago con Tarjeta */}
          <div className="shrink-0 p-2.5 sm:p-3 border-t-2 border-amber-200 bg-gradient-to-r from-[#FFF7EE] to-white flex portrait:flex-row portrait:items-center portrait:justify-between portrait:gap-3 landscape:flex-col landscape:space-y-2.5">
            <div className="flex portrait:flex-col landscape:flex-row landscape:items-baseline landscape:justify-between shrink-0">
              <span className="text-xs sm:text-sm font-black uppercase tracking-wide text-amber-950">
                Total a pagar
              </span>
              <span className="text-3xl sm:text-4xl font-black tabular-nums text-black leading-none mt-0.5">
                ${totalAmount.toFixed(2)}
              </span>
            </div>

            <div className="flex-1 landscape:w-full space-y-1">
              <button
                type="button"
                onClick={handleStartPayment}
                disabled={cart.length === 0}
                className="w-full h-14 rounded-xl bg-gradient-to-r from-[#D95D39] to-[#E66C3E] hover:from-[#C14D2A] hover:to-[#D95D39] disabled:from-slate-300 disabled:to-slate-300 disabled:text-slate-600 text-white font-black text-xl flex items-center justify-center gap-2.5 shadow-md transition-all cursor-pointer disabled:cursor-not-allowed active:scale-[0.98]"
              >
                <CreditCard className="w-6 h-6" />
                Pagar con Tarjeta
              </button>

              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 px-0.5">
                <span>💳 Solo pago con tarjeta · Clip</span>
                {!standalone && clipStatus && (
                  <span
                    className={
                      clipStatus.configured ? 'text-emerald-700 font-black' : 'text-amber-800 font-black'
                    }
                  >
                    {clipStatus.configured ? 'Clip activa' : 'Pendiente credenciales'}
                  </span>
                )}
              </div>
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
          <div className="w-full max-w-xs rounded-2xl bg-white border-2 border-amber-300 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 bg-gradient-to-r from-amber-50 to-orange-50 border-b border-amber-200 flex items-center justify-between">
              <h3 className="text-base font-black text-black">
                {customQtyModal.targetProductName
                  ? customQtyModal.targetProductName
                  : '¿Cuántas piezas?'}
              </h3>
              <button
                type="button"
                onClick={() => setCustomQtyModal({ isOpen: false, targetProductId: null, value: '' })}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-black hover:bg-amber-200/60 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="h-16 rounded-xl bg-amber-50/70 border-2 border-amber-400 px-4 flex items-center justify-between">
                <span className="text-sm font-black uppercase text-black">Piezas</span>
                <span className="text-4xl font-black tabular-nums text-black">
                  {customQtyModal.value || '0'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleCustomQtyDigit(digit)}
                    className="h-14 rounded-xl bg-amber-50/70 hover:bg-amber-100 border-2 border-amber-300 text-3xl font-black tabular-nums text-black active:scale-95 transition-all cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCustomQtyModal((prev) => ({ ...prev, value: '' }))}
                  className="h-14 rounded-xl bg-rose-100 hover:bg-rose-200 border-2 border-rose-300 text-sm font-black text-black active:scale-95 transition-all cursor-pointer"
                >
                  Borrar
                </button>
                <button
                  type="button"
                  onClick={() => handleCustomQtyDigit('0')}
                  className="h-14 rounded-xl bg-amber-50/70 hover:bg-amber-100 border-2 border-amber-300 text-3xl font-black tabular-nums text-black active:scale-95 transition-all cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleCustomQtyBackspace}
                  className="h-14 rounded-xl bg-slate-200 hover:bg-slate-300 border-2 border-slate-300 text-black flex items-center justify-center active:scale-95 transition-all cursor-pointer"
                  aria-label="Borrar último dígito"
                >
                  <Delete className="w-6 h-6 stroke-[2.5]" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleApplyCustomQty}
                disabled={!customQtyModal.value || parseInt(customQtyModal.value, 10) <= 0}
                className="w-full h-14 rounded-xl bg-[#D95D39] hover:bg-[#C14D2A] disabled:bg-slate-300 disabled:text-slate-600 text-white font-black text-xl transition-colors cursor-pointer disabled:cursor-not-allowed"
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
