import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Edit3,
  Landmark,
  Layers,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  User,
  Wallet,
  X
} from 'lucide-react';
import { BakeryOrder, BranchId, OrderItem, SaleTicket, Settings } from '../../types';
import { getTodayString } from '../../utils/storage';
import {
  BakerRoscaSlotSummary,
  BakerRoscaTicketPayload,
  buildBakerRoscaText,
  buildRoscaItemKey,
  buildRoscaItemName,
  formatDateEsLong,
  formatHourLabel12,
  formatRoscaOrderNumber,
  getBranchDisplayName,
  getRoscaSizeById,
  getRoscaUnitPrice,
  printBakerRoscaTicket,
  printCustomerRoscaTicket,
  ROSCA_BRANCH_CAPACITY,
  ROSCA_EXTRA_FILLING_PRICE,
  ROSCA_FILLINGS,
  ROSCA_MAX_PER_HOUR,
  ROSCA_SIZES,
  RoscaFilling,
  RoscaSizeId
} from '../../utils/roscaTicketPrinter';
import { MercadoPagoPaymentModal } from '../PosCounter/MercadoPagoPaymentModal';

interface RoscaOrdersManagerProps {
  orders: BakeryOrder[];
  activeBranch: BranchId;
  settings: Settings;
  onSaveOrder: (order: BakeryOrder) => void;
  onUpdateOrder: (order: BakeryOrder) => void;
  onDeleteOrder: (orderId: string) => void;
  onSaveTicket: (ticket: SaleTicket) => void;
}

interface RoscaCartEntry {
  key: string;
  sizeId: RoscaSizeId;
  isFilled: boolean;
  filling?: RoscaFilling;
  hasExtraFilling: boolean;
  productName: string;
  unitPrice: number;
  quantity: number;
}

const HOUR_SLOTS_24: string[] = [
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00'
];

const FILLED_ELIGIBLE_SIZES = ROSCA_SIZES.filter(s => s.filledPrice !== null);

const addDaysToDateStr = (dateStr: string, daysToAdd: number): string => {
  const base = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(base.getTime())) return dateStr;
  base.setDate(base.getDate() + daysToAdd);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const normalizeHourSlot = (raw?: string): string => {
  if (!raw) return '08:00';
  const match = String(raw).trim().match(/^(\d{1,2})/);
  if (!match) return '08:00';
  const h = Number(match[1]);
  if (Number.isNaN(h)) return '08:00';
  const clamped = Math.max(8, Math.min(18, h));
  return `${String(clamped).padStart(2, '0')}:00`;
};

const isRoscaOrder = (order: BakeryOrder): boolean => {
  if (order.origin === 'pedidos_roscas') return true;
  if (order.id && order.id.startsWith('ros_')) return true;
  if (order.folio && order.folio.toUpperCase().startsWith('ROS-')) return true;
  return false;
};

const getOrderBranch = (order: BakeryOrder): BranchId => {
  if (order.branch === 'zakia') return 'zakia';
  if (order.branch === 'refugio') return 'refugio';
  if (order.folio && order.folio.toUpperCase().includes('-ZAK-')) return 'zakia';
  return 'refugio';
};

const getOrderTotalPieces = (order: BakeryOrder): number => {
  return (order.items || []).reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
};

const getRoscaOrderNumber = (order: BakeryOrder, fallbackIndex: number): number => {
  if (typeof order.roscaOrderNumber === 'number' && order.roscaOrderNumber > 0) {
    return order.roscaOrderNumber;
  }
  const folioMatch = String(order.folio || '').match(/(\d{3,6})$/);
  if (folioMatch) {
    const parsed = Number(folioMatch[1]);
    if (parsed > 0) return parsed;
  }
  return fallbackIndex + 1;
};

const inferSizeLabelFromName = (name: string): string => {
  const lower = (name || '').toLowerCase();
  if (lower.startsWith('mini')) return 'Mini';
  if (lower.startsWith('chica')) return 'Chica';
  if (lower.startsWith('mediana')) return 'Mediana';
  if (lower.startsWith('grande')) return 'Grande';
  if (lower.startsWith('jumbo')) return 'Jumbo';
  return 'Otra';
};

const parseCartEntryFromOrderItem = (item: OrderItem): RoscaCartEntry => {
  const name = (item.name || '').trim();
  const lower = name.toLowerCase();
  let sizeId: RoscaSizeId = 'chica';
  if (lower.startsWith('mini')) sizeId = 'mini';
  else if (lower.startsWith('chica')) sizeId = 'chica';
  else if (lower.startsWith('mediana')) sizeId = 'mediana';
  else if (lower.startsWith('grande')) sizeId = 'grande';
  else if (lower.startsWith('jumbo')) sizeId = 'jumbo';

  const isFilled = sizeId !== 'mini' && lower.includes('rellena');
  const hasExtraFilling = isFilled && lower.includes('extra');

  let filling: RoscaFilling | undefined;
  if (isFilled) {
    const matched = ROSCA_FILLINGS.find(f => lower.includes(f.toLowerCase()));
    filling = matched || ROSCA_FILLINGS[0];
  }

  const key = buildRoscaItemKey(sizeId, isFilled, filling, hasExtraFilling);
  const computedName = buildRoscaItemName(sizeId, isFilled, filling, hasExtraFilling);
  const unitPrice = Number(item.unitPrice) || getRoscaUnitPrice(sizeId, isFilled, hasExtraFilling);

  return {
    key,
    sizeId,
    isFilled,
    filling,
    hasExtraFilling,
    productName: name || computedName,
    unitPrice,
    quantity: Math.max(1, Number(item.quantity) || 1)
  };
};

export const RoscaOrdersManager: React.FC<RoscaOrdersManagerProps> = ({
  orders,
  activeBranch,
  settings,
  onSaveOrder,
  onUpdateOrder,
  onDeleteOrder,
  onSaveTicket
}) => {
  const todayStr = getTodayString();
  const tomorrowStr = useMemo(() => addDaysToDateStr(todayStr, 1), [todayStr]);
  const dayAfterStr = useMemo(() => addDaysToDateStr(todayStr, 2), [todayStr]);

  // Sucursal activa para captura y visualización
  const [selectedBranch, setSelectedBranch] = useState<BranchId>(() => {
    try {
      const saved = localStorage.getItem('santafe_roscas_branch');
      if (saved === 'refugio' || saved === 'zakia') return saved;
    } catch {
      // ignore
    }
    return activeBranch || 'refugio';
  });

  useEffect(() => {
    try {
      localStorage.setItem('santafe_roscas_branch', selectedBranch);
    } catch {
      // ignore
    }
  }, [selectedBranch]);

  // Fecha seleccionada para agendar / revisar
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  // Estado del formulario de captura
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedHour, setSelectedHour] = useState<string>('08:00');
  const [notes, setNotes] = useState('');
  const [cartEntries, setCartEntries] = useState<RoscaCartEntry[]>([]);

  // Configurador rápido para agregar Rosca Rellena (1 sabor + opción Relleno Extra +$100)
  const [filledSizeId, setFilledSizeId] = useState<RoscaSizeId>('chica');
  const [filledFlavor, setFilledFlavor] = useState<RoscaFilling>(ROSCA_FILLINGS[0]);
  const [filledExtra, setFilledExtra] = useState<boolean>(false);
  const [filledQty, setFilledQty] = useState<number>(1);

  // Filtros de lista y producción
  const [searchQuery, setSearchQuery] = useState('');
  const [filterHour, setFilterHour] = useState<string>('todas');
  const [filterStatus, setFilterStatus] = useState<'todos' | 'pendiente' | 'listo' | 'entregado'>('todos');
  const [productionScope, setProductionScope] = useState<'sucursal' | 'todas'>('sucursal');

  // Mensajes de feedback, confirmaciones y último pedido
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [lastSavedOrder, setLastSavedOrder] = useState<BakeryOrder | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedBaker, setCopiedBaker] = useState(false);

  // Estado de Cobro Directo (Efectivo / Tarjeta Mercado Pago / Transferencia)
  const [checkoutOrder, setCheckoutOrder] = useState<BakeryOrder | null>(null);
  const [checkoutMethod, setCheckoutMethod] = useState<'efectivo' | 'tarjeta' | 'transferencia'>('efectivo');
  const [cashReceivedInput, setCashReceivedInput] = useState<string>('');
  const [transferReference, setTransferReference] = useState<string>('');
  const [showMpModal, setShowMpModal] = useState<boolean>(false);

  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    setFeedback({ type, message });
  };

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(t);
  }, [feedback]);

  const branchMaxPerHour = ROSCA_BRANCH_CAPACITY[selectedBranch] || ROSCA_MAX_PER_HOUR;

  // Todos los pedidos de roscas registrados
  const allRoscaOrders = useMemo(() => {
    return (orders || []).filter(isRoscaOrder);
  }, [orders]);

  // Pedidos de la fecha y sucursal activas
  const branchDayOrders = useMemo(() => {
    return allRoscaOrders
      .filter(o => o.deliveryDate === selectedDate && getOrderBranch(o) === selectedBranch)
      .sort((a, b) => {
        const hA = normalizeHourSlot(a.deliveryTime);
        const hB = normalizeHourSlot(b.deliveryTime);
        if (hA !== hB) return hA.localeCompare(hB);
        const nA = getRoscaOrderNumber(a, 0);
        const nB = getRoscaOrderNumber(b, 0);
        if (nA !== nB) return nA - nB;
        return (a.createdAt || '').localeCompare(b.createdAt || '');
      });
  }, [allRoscaOrders, selectedDate, selectedBranch]);

  // Próximas fechas que ya tienen pedidos de roscas
  const scheduledDatesSummary = useMemo(() => {
    const map = new Map<string, { date: string; orders: number; pieces: number }>();
    allRoscaOrders.forEach(o => {
      if (!o.deliveryDate) return;
      if (getOrderBranch(o) !== selectedBranch) return;
      const prev = map.get(o.deliveryDate) || { date: o.deliveryDate, orders: 0, pieces: 0 };
      prev.orders += 1;
      prev.pieces += getOrderTotalPieces(o);
      map.set(o.deliveryDate, prev);
    });
    return Array.from(map.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8);
  }, [allRoscaOrders, selectedBranch]);

  // Número consecutivo siguiente (#00001+) para la fecha y sucursal
  const nextOrderNumber = useMemo(() => {
    if (editingOrderId) {
      const existing = allRoscaOrders.find(o => o.id === editingOrderId);
      if (existing) return getRoscaOrderNumber(existing, branchDayOrders.length);
    }
    let maxNum = 0;
    branchDayOrders.forEach((o, idx) => {
      const n = getRoscaOrderNumber(o, idx);
      if (n > maxNum) maxNum = n;
    });
    return maxNum + 1;
  }, [allRoscaOrders, branchDayOrders, editingOrderId]);

  // Ocupación por hora (excluyendo el pedido en edición si existe)
  const slotOccupancyMap = useMemo(() => {
    const map: Record<string, { used: number; ordersCount: number; remaining: number; max: number }> = {};
    HOUR_SLOTS_24.forEach(h => {
      map[h] = { used: 0, ordersCount: 0, remaining: branchMaxPerHour, max: branchMaxPerHour };
    });

    branchDayOrders.forEach(o => {
      if (editingOrderId && o.id === editingOrderId) return;
      const h = normalizeHourSlot(o.deliveryTime);
      if (!map[h]) {
        map[h] = { used: 0, ordersCount: 0, remaining: branchMaxPerHour, max: branchMaxPerHour };
      }
      const pcs = getOrderTotalPieces(o);
      map[h].used += pcs;
      map[h].ordersCount += 1;
      map[h].remaining = Math.max(0, branchMaxPerHour - map[h].used);
    });

    return map;
  }, [branchDayOrders, branchMaxPerHour, editingOrderId]);

  const currentSlotInfo = useMemo(() => {
    const info = slotOccupancyMap[selectedHour] || {
      used: 0,
      ordersCount: 0,
      remaining: branchMaxPerHour,
      max: branchMaxPerHour
    };
    return {
      ...info,
      hourLabel: formatHourLabel12(selectedHour)
    };
  }, [slotOccupancyMap, selectedHour, branchMaxPerHour]);

  // Totales del formulario actual
  const formTotalPieces = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + (Number(entry.quantity) || 0), 0),
    [cartEntries]
  );

  const formTotalAmount = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + entry.quantity * entry.unitPrice, 0),
    [cartEntries]
  );

  // Cupo en vivo descontando lo que estás capturando ahora mismo
  const liveSlotUsed = currentSlotInfo.used + formTotalPieces;
  const liveSlotRemaining = Math.max(0, currentSlotInfo.max - liveSlotUsed);
  const liveSlotOverLimit = formTotalPieces > currentSlotInfo.remaining;

  // Mapa rápido de cantidades tradicionales en carrito por tamaño
  const traditionalQtyBySize = useMemo(() => {
    const map: Record<RoscaSizeId, number> = {
      mini: 0,
      chica: 0,
      mediana: 0,
      grande: 0,
      jumbo: 0
    };
    cartEntries.forEach(entry => {
      if (!entry.isFilled) {
        map[entry.sizeId] = (map[entry.sizeId] || 0) + entry.quantity;
      }
    });
    return map;
  }, [cartEntries]);

  // Precio unitario en vivo del configurador de Rosca Rellena
  const filledPreviewUnitPrice = useMemo(
    () => getRoscaUnitPrice(filledSizeId, true, filledExtra),
    [filledSizeId, filledExtra]
  );

  // Handlers de cantidad para Tradicionales
  const setTraditionalQty = (sizeId: RoscaSizeId, rawQty: number) => {
    const cleanQty = Math.max(0, Math.floor(Number(rawQty) || 0));
    const key = buildRoscaItemKey(sizeId, false);
    const existing = cartEntries.find(e => e.key === key);
    const otherPieces = formTotalPieces - (existing ? existing.quantity : 0);
    const maxForThis = Math.max(0, currentSlotInfo.remaining - otherPieces);

    if (cleanQty > maxForThis) {
      if (maxForThis === 0) {
        showToast(
          'error',
          `Sin lugares disponibles en ${formatHourLabel12(selectedHour)} (máx ${branchMaxPerHour}/hr). Elige otro horario.`
        );
      } else {
        showToast(
          'info',
          `Solo quedan ${maxForThis} lugares disponibles en ${formatHourLabel12(selectedHour)}. Se ajustó la cantidad.`
        );
      }
    }

    const finalQty = Math.min(cleanQty, maxForThis);
    setCartEntries(prev => {
      if (finalQty <= 0) {
        return prev.filter(e => e.key !== key);
      }
      const unitPrice = getRoscaUnitPrice(sizeId, false, false);
      const productName = buildRoscaItemName(sizeId, false);
      const existsIdx = prev.findIndex(e => e.key === key);
      if (existsIdx >= 0) {
        return prev.map((e, i) => (i === existsIdx ? { ...e, quantity: finalQty } : e));
      }
      return [
        ...prev,
        {
          key,
          sizeId,
          isFilled: false,
          hasExtraFilling: false,
          productName,
          unitPrice,
          quantity: finalQty
        }
      ];
    });
  };

  const adjustTraditionalQty = (sizeId: RoscaSizeId, delta: number) => {
    const current = traditionalQtyBySize[sizeId] || 0;
    setTraditionalQty(sizeId, current + delta);
  };

  // Agregar Rosca Rellena desde configurador
  const handleAddFilledRosca = () => {
    const size = getRoscaSizeById(filledSizeId);
    if (size.filledPrice === null) {
      showToast('error', 'La Rosca Mini solo está disponible en versión Tradicional.');
      return;
    }
    const qtyToAdd = Math.max(1, Math.floor(Number(filledQty) || 1));
    if (liveSlotRemaining <= 0) {
      showToast(
        'error',
        `El horario de ${formatHourLabel12(selectedHour)} ya llegó al máximo de ${branchMaxPerHour} roscas. Selecciona otro horario.`
      );
      return;
    }

    const finalAdd = Math.min(qtyToAdd, liveSlotRemaining);
    if (finalAdd < qtyToAdd) {
      showToast(
        'info',
        `Solo cabían ${finalAdd} roscas más en ${formatHourLabel12(selectedHour)}. Se agregaron ${finalAdd}.`
      );
    }

    const key = buildRoscaItemKey(filledSizeId, true, filledFlavor, filledExtra);
    const productName = buildRoscaItemName(filledSizeId, true, filledFlavor, filledExtra);
    const unitPrice = getRoscaUnitPrice(filledSizeId, true, filledExtra);

    setCartEntries(prev => {
      const idx = prev.findIndex(e => e.key === key);
      if (idx >= 0) {
        return prev.map((e, i) =>
          i === idx ? { ...e, quantity: e.quantity + finalAdd } : e
        );
      }
      return [
        ...prev,
        {
          key,
          sizeId: filledSizeId,
          isFilled: true,
          filling: filledFlavor,
          hasExtraFilling: filledExtra,
          productName,
          unitPrice,
          quantity: finalAdd
        }
      ];
    });
    setFilledQty(1);
  };

  // Ajustar o eliminar cualquier línea del carrito
  const adjustCartEntryQty = (key: string, delta: number) => {
    const target = cartEntries.find(e => e.key === key);
    if (!target) return;
    const nextQty = target.quantity + delta;
    if (nextQty <= 0) {
      setCartEntries(prev => prev.filter(e => e.key !== key));
      return;
    }
    if (delta > 0 && liveSlotRemaining < delta) {
      showToast(
        'error',
        `El horario de ${formatHourLabel12(selectedHour)} llegó a su máximo de ${branchMaxPerHour} roscas.`
      );
      return;
    }
    setCartEntries(prev => prev.map(e => (e.key === key ? { ...e, quantity: nextQty } : e)));
  };

  const removeCartEntry = (key: string) => {
    setCartEntries(prev => prev.filter(e => e.key !== key));
  };

  const resetForm = (keepHour = true) => {
    setEditingOrderId(null);
    setCustomerName('');
    setCustomerPhone('');
    setNotes('');
    setCartEntries([]);
    setFilledQty(1);
    setFilledExtra(false);
    if (!keepHour) setSelectedHour('08:00');
  };

  // Construye y guarda el pedido de roscas (retorna el BakeryOrder guardado o null si falla validación)
  const buildAndPersistOrder = (): BakeryOrder | null => {
    const cleanName = customerName.trim();
    if (!cleanName) {
      showToast('error', 'Escribe el nombre del cliente para registrar el pedido.');
      return null;
    }
    if (formTotalPieces <= 0) {
      showToast('error', 'Agrega al menos 1 rosca al pedido.');
      return null;
    }
    if (formTotalPieces > branchMaxPerHour) {
      showToast(
        'error',
        `En ${getBranchDisplayName(selectedBranch)} cada horario acepta máximo ${branchMaxPerHour} roscas.`
      );
      return null;
    }
    if (formTotalPieces > currentSlotInfo.remaining) {
      showToast(
        'error',
        `El horario de ${currentSlotInfo.hourLabel} solo tiene ${currentSlotInfo.remaining} roscas disponibles.`
      );
      return null;
    }

    const items: OrderItem[] = cartEntries
      .filter(entry => entry.quantity > 0)
      .map(entry => ({
        breadId: `ros_${entry.key}`,
        name: entry.productName,
        category: 'Roscas y Especiales',
        quantity: entry.quantity,
        unitPrice: entry.unitPrice,
        total: entry.quantity * entry.unitPrice,
        unit: 'PZ',
        itemType: entry.sizeId === 'mini' ? 'Mini' : 'Normal'
      }));

    const existingOrder = editingOrderId
      ? allRoscaOrders.find(o => o.id === editingOrderId) || null
      : null;

    const assignedNumber = existingOrder
      ? getRoscaOrderNumber(existingOrder, branchDayOrders.length)
      : nextOrderNumber;

    const paddedNumber = formatRoscaOrderNumber(assignedNumber);
    const branchCode = selectedBranch === 'zakia' ? 'ZAK' : 'REF';
    const dateCompact = selectedDate.replace(/-/g, '');
    const uniqueTail = String(Date.now()).slice(-4);

    const existingPaid = existingOrder?.paymentStatus === 'pagado';
    const existingDeposit = existingPaid ? formTotalAmount : Number(existingOrder?.deposit) || 0;

    const orderToSave: BakeryOrder = {
      id: existingOrder
        ? existingOrder.id
        : `ros_${dateCompact}_${selectedBranch}_${assignedNumber}_${Date.now()}`,
      folio: existingOrder ? existingOrder.folio : `ROS-${branchCode}-${dateCompact}-${paddedNumber}-${uniqueTail}`,
      customerName: cleanName,
      customerPhone: customerPhone.trim(),
      deliveryDate: selectedDate,
      deliveryTime: selectedHour,
      items,
      total: formTotalAmount,
      deposit: existingDeposit,
      pendingAmount: existingPaid ? 0 : Math.max(0, formTotalAmount - existingDeposit),
      paymentStatus: existingOrder?.paymentStatus || 'pendiente',
      deliveryType: 'recoger_tienda',
      orderChannel: 'recoger_tienda',
      assignedDriverId: 'ninguno',
      deliveryStatus: existingOrder?.deliveryStatus || 'pendiente',
      notes: notes.trim() || undefined,
      createdAt: existingOrder ? existingOrder.createdAt : new Date().toISOString(),
      paidDate: existingOrder?.paidDate,
      paidMethod: existingOrder?.paidMethod,
      paidReference: existingOrder?.paidReference,
      collectedAmount: existingOrder?.collectedAmount,
      roscaOrderNumber: assignedNumber,
      branch: selectedBranch,
      origin: 'pedidos_roscas'
    };

    if (existingOrder) {
      onUpdateOrder(orderToSave);
    } else {
      onSaveOrder(orderToSave);
    }

    setLastSavedOrder(orderToSave);
    resetForm(true);
    return orderToSave;
  };

  const handleSaveRoscaOrder = (printAfterSave: boolean) => {
    const wasEditing = Boolean(editingOrderId);
    const saved = buildAndPersistOrder();
    if (!saved) return;

    const paddedNumber = formatRoscaOrderNumber(getRoscaOrderNumber(saved, 0));
    showToast(
      'success',
      wasEditing
        ? `Pedido #${paddedNumber} actualizado (${getOrderTotalPieces(saved)} roscas · ${formatHourLabel12(saved.deliveryTime)}).`
        : `Pedido #${paddedNumber} guardado · ${getOrderTotalPieces(saved)} roscas para las ${formatHourLabel12(saved.deliveryTime)}.`
    );

    if (printAfterSave) {
      printCustomerRoscaTicket(saved, settings);
    }
  };

  // Guardar el pedido actual y abrir inmediatamente el modal de cobro
  const handleSaveAndOpenCheckout = () => {
    const saved = buildAndPersistOrder();
    if (!saved) return;
    openCheckoutForOrder(saved);
  };

  // Abrir modal de cobro para cualquier pedido existente o recién guardado
  const openCheckoutForOrder = (order: BakeryOrder) => {
    setCheckoutOrder(order);
    setCheckoutMethod('efectivo');
    setCashReceivedInput(String(Math.ceil(Number(order.total) || 0)));
    setTransferReference('');
    setShowMpModal(false);
  };

  // Finalizar cobro (registra el SaleTicket en Caja/Historial + marca el pedido como PAGADO)
  const completeOrderPayment = (
    method: 'efectivo' | 'tarjeta' | 'transferencia',
    extra?: {
      cashReceived?: number;
      change?: number;
      reference?: string;
      authCode?: string;
      last4?: string;
    }
  ) => {
    if (!checkoutOrder) return;

    const orderBranch = getOrderBranch(checkoutOrder);
    const now = new Date();
    const todayDate = getTodayString();
    const total = Number(checkoutOrder.total) || 0;
    const orderNum = getRoscaOrderNumber(checkoutOrder, 0);
    const paddedNum = formatRoscaOrderNumber(orderNum);

    const paidOrder: BakeryOrder = {
      ...checkoutOrder,
      paymentStatus: 'pagado',
      deposit: total,
      pendingAmount: 0,
      collectedAmount: total,
      paidDate: todayDate,
      paidMethod: method === 'tarjeta' ? 'mercadopago' : method,
      paidReference: extra?.authCode || extra?.reference || checkoutOrder.paidReference
    };

    onUpdateOrder(paidOrder);

    // Generar SaleTicket real en el POS de la sucursal para Caja, Corte e Historial
    const currentHour = now.getHours();
    const shift: 'turno1' | 'turno2' = currentHour < 15 ? 'turno1' : 'turno2';
    const amountPaid = extra?.cashReceived !== undefined ? extra.cashReceived : total;
    const change = extra?.change !== undefined ? extra.change : Math.max(0, amountPaid - total);

    const ticket: SaleTicket = {
      id: `tkt_ros_${paidOrder.id}`,
      folio: `ROS-${paddedNum}-${String(Date.now()).slice(-4)}`,
      branch: orderBranch,
      timestamp: now.toISOString(),
      date: todayDate,
      time: now.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false }),
      items: (paidOrder.items || [])
        .filter(it => (Number(it.quantity) || 0) > 0)
        .map((it, idx) => {
          const qty = Number(it.quantity) || 0;
          const unit = Number(it.unitPrice) || 0;
          return {
            id: `${it.breadId || 'ros'}_${idx}`,
            productId: it.breadId || `ros_${idx}`,
            name: `Rosca ${it.name} (Ped #${paddedNum})`,
            price: unit,
            quantity: qty,
            total: qty * unit
          };
        }),
      subtotal: total,
      discount: 0,
      total,
      paymentMethod: method === 'efectivo' ? 'efectivo' : 'tarjeta',
      ...(method === 'tarjeta'
        ? {
            cardTerminal: 'mercadopago' as const,
            cardAuthCode: extra?.authCode,
            cardLast4: extra?.last4,
            cardReference: extra?.reference || paidOrder.folio
          }
        : {}),
      ...(method === 'transferencia'
        ? {
            cardTerminal: 'otro' as const,
            cardAuthCode: extra?.reference ? `TRANSF-${extra.reference}` : 'TRANSFERENCIA',
            cardReference: extra?.reference || `TRANSF-${paidOrder.folio}`
          }
        : {}),
      amountPaid,
      change,
      customerName: paidOrder.customerName,
      customerPhone: paidOrder.customerPhone || undefined,
      pointsEarned: 0,
      pointsRedeemed: 0,
      cashier: 'Pedidos Roscas',
      shift
    };

    onSaveTicket(ticket);

    setLastSavedOrder(paidOrder);
    setCheckoutOrder(null);
    setShowMpModal(false);

    const methodLabel =
      method === 'efectivo'
        ? 'Efectivo'
        : method === 'tarjeta'
        ? 'Tarjeta (Terminal)'
        : 'Transferencia';

    showToast(
      'success',
      `Pedido #${paddedNum} COBRADO ($${total.toFixed(2)} · ${methodLabel}) y registrado en Caja de ${getBranchDisplayName(orderBranch)}.`
    );

    // Imprimir automáticamente el comprobante pagado del cliente
    printCustomerRoscaTicket(paidOrder, settings);
  };

  const handleEditOrder = (order: BakeryOrder) => {
    setSelectedBranch(getOrderBranch(order));
    setSelectedDate(order.deliveryDate || todayStr);
    setEditingOrderId(order.id);
    setCustomerName(order.customerName || '');
    setCustomerPhone(order.customerPhone || '');
    setSelectedHour(normalizeHourSlot(order.deliveryTime));
    setNotes(order.notes || '');
    setCartEntries((order.items || []).filter(i => (Number(i.quantity) || 0) > 0).map(parseCartEntryFromOrderItem));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCycleDeliveryStatus = (order: BakeryOrder) => {
    const nextStatus: BakeryOrder['deliveryStatus'] =
      order.deliveryStatus === 'pendiente'
        ? 'en_camino'
        : order.deliveryStatus === 'en_camino'
        ? 'entregado'
        : 'pendiente';
    onUpdateOrder({
      ...order,
      deliveryStatus: nextStatus,
      deliveredAt: nextStatus === 'entregado' ? new Date().toISOString() : undefined
    });
  };

  const handleTogglePaymentStatus = (order: BakeryOrder) => {
    if (order.paymentStatus !== 'pagado') {
      openCheckoutForOrder(order);
      return;
    }
    onUpdateOrder({
      ...order,
      paymentStatus: 'pendiente',
      deposit: 0,
      pendingAmount: order.total,
      paidDate: undefined,
      paidMethod: undefined
    });
    showToast('info', `Pedido #${formatRoscaOrderNumber(getRoscaOrderNumber(order, 0))} marcado como Pendiente de pago.`);
  };

  const handleConfirmDelete = (orderId: string) => {
    onDeleteOrder(orderId);
    if (editingOrderId === orderId) resetForm(true);
    if (lastSavedOrder?.id === orderId) setLastSavedOrder(null);
    setConfirmDeleteId(null);
    showToast('info', 'Pedido de roscas eliminado y cupo liberado.');
  };

  // Matriz de Acumulado por Hora y Total del Día (para panaderos y control)
  const productionOrders = useMemo(() => {
    return allRoscaOrders.filter(o => {
      if (o.deliveryDate !== selectedDate) return false;
      if (productionScope === 'sucursal' && getOrderBranch(o) !== selectedBranch) return false;
      return true;
    });
  }, [allRoscaOrders, selectedDate, productionScope, selectedBranch]);

  const accumulationMatrix = useMemo(() => {
    const slots: BakerRoscaSlotSummary[] = HOUR_SLOTS_24.map(h => ({
      hour24: h,
      hourLabel: formatHourLabel12(h),
      totalPieces: 0,
      orderCount: 0,
      itemsByName: {}
    }));
    const slotByHour = new Map<string, BakerRoscaSlotSummary>();
    slots.forEach(s => slotByHour.set(s.hour24, s));

    const totalsByName: Record<string, number> = {};
    const totalsBySize: Record<string, number> = {
      Mini: 0,
      Chica: 0,
      Mediana: 0,
      Grande: 0,
      Jumbo: 0
    };
    let grandTotalPieces = 0;
    let grandTotalOrders = 0;

    productionOrders.forEach(order => {
      const h = normalizeHourSlot(order.deliveryTime);
      const slot = slotByHour.get(h);
      if (!slot) return;
      const orderPieces = getOrderTotalPieces(order);
      if (orderPieces <= 0) return;

      slot.orderCount += 1;
      slot.totalPieces += orderPieces;
      grandTotalOrders += 1;
      grandTotalPieces += orderPieces;

      (order.items || []).forEach(it => {
        const qty = Number(it.quantity) || 0;
        if (qty <= 0) return;
        const name = (it.name || 'Rosca').trim();
        slot.itemsByName[name] = (slot.itemsByName[name] || 0) + qty;
        totalsByName[name] = (totalsByName[name] || 0) + qty;
        const sz = inferSizeLabelFromName(name);
        totalsBySize[sz] = (totalsBySize[sz] || 0) + qty;
      });
    });

    const activeVariantColumns = Object.keys(totalsByName)
      .filter(k => (totalsByName[k] || 0) > 0)
      .sort((a, b) => {
        const orderMap: Record<string, number> = { Mini: 0, Chica: 1, Mediana: 2, Grande: 3, Jumbo: 4 };
        const sa = orderMap[inferSizeLabelFromName(a)] ?? 99;
        const sb = orderMap[inferSizeLabelFromName(b)] ?? 99;
        if (sa !== sb) return sa - sb;
        const aTrad = a.includes('Tradicional') ? 0 : 1;
        const bTrad = b.includes('Tradicional') ? 0 : 1;
        if (aTrad !== bTrad) return aTrad - bTrad;
        return a.localeCompare(b, 'es-MX');
      });

    const payload: BakerRoscaTicketPayload = {
      date: selectedDate,
      branchScope: productionScope === 'todas' ? 'todas' : selectedBranch,
      slots,
      totalsByName,
      totalsBySize,
      grandTotalPieces,
      grandTotalOrders
    };

    return {
      slots,
      activeSlots: slots.filter(s => s.totalPieces > 0),
      totalsByName,
      totalsBySize,
      activeVariantColumns,
      grandTotalPieces,
      grandTotalOrders,
      payload
    };
  }, [productionOrders, selectedDate, productionScope, selectedBranch]);

  // Totales del día de la sucursal activa
  const dayStats = useMemo(() => {
    const totalOrders = branchDayOrders.length;
    const totalPieces = branchDayOrders.reduce((s, o) => s + getOrderTotalPieces(o), 0);
    const totalAmount = branchDayOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const paidAmount = branchDayOrders.reduce(
      (s, o) => s + (o.paymentStatus === 'pagado' ? Number(o.total) || 0 : 0),
      0
    );
    return { totalOrders, totalPieces, totalAmount, paidAmount };
  }, [branchDayOrders]);

  // Pedidos filtrados para la lista (agrupados por horario cronológicamente)
  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchDayOrders.filter(o => {
      if (filterHour !== 'todas' && normalizeHourSlot(o.deliveryTime) !== filterHour) return false;
      if (filterStatus !== 'todos') {
        if (filterStatus === 'entregado' && o.deliveryStatus !== 'entregado') return false;
        if (filterStatus === 'listo' && o.deliveryStatus !== 'en_camino') return false;
        if (filterStatus === 'pendiente' && o.deliveryStatus !== 'pendiente') return false;
      }
      if (!q) return true;
      const numStr = formatRoscaOrderNumber(getRoscaOrderNumber(o, 0));
      const itemsText = (o.items || []).map(i => i.name).join(' ').toLowerCase();
      return (
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.customerPhone || '').toLowerCase().includes(q) ||
        numStr.includes(q) ||
        (o.folio || '').toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [branchDayOrders, filterHour, filterStatus, searchQuery]);

  const groupedOrdersByHour = useMemo(() => {
    const map = new Map<
      string,
      {
        hour24: string;
        hourLabel: string;
        orders: BakeryOrder[];
        totalPieces: number;
        totalAmount: number;
        paidCount: number;
        deliveredCount: number;
      }
    >();

    filteredOrders.forEach(order => {
      const h = normalizeHourSlot(order.deliveryTime);
      const existing = map.get(h) || {
        hour24: h,
        hourLabel: formatHourLabel12(h),
        orders: [],
        totalPieces: 0,
        totalAmount: 0,
        paidCount: 0,
        deliveredCount: 0
      };
      existing.orders.push(order);
      existing.totalPieces += getOrderTotalPieces(order);
      existing.totalAmount += Number(order.total) || 0;
      if (order.paymentStatus === 'pagado') existing.paidCount += 1;
      if (order.deliveryStatus === 'entregado') existing.deliveredCount += 1;
      map.set(h, existing);
    });

    return Array.from(map.values()).sort((a, b) => a.hour24.localeCompare(b.hour24));
  }, [filteredOrders]);

  const handleCopyBakerSummary = async () => {
    const text = buildBakerRoscaText(accumulationMatrix.payload);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBaker(true);
      setTimeout(() => setCopiedBaker(false), 2500);
      showToast('success', 'Lista de horneado de Roscas copiada para WhatsApp.');
    } catch {
      showToast('error', 'No se pudo copiar al portapapeles.');
    }
  };

  const handleWhatsAppBaker = () => {
    const text = buildBakerRoscaText(accumulationMatrix.payload);
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
  };

  const handleWhatsAppCustomer = (order: BakeryOrder) => {
    const orderNumStr = formatRoscaOrderNumber(getRoscaOrderNumber(order, 0));
    const totalPzs = getOrderTotalPieces(order);
    const itemsList = (order.items || [])
      .filter(i => (Number(i.quantity) || 0) > 0)
      .map(i => `• ${i.quantity}x ${i.name} ($${(Number(i.total) || 0).toFixed(0)})`)
      .join('\n');
    const branchName = getBranchDisplayName(getOrderBranch(order));
    const msg = [
      `👑 *Panadería Santa Fé · Sucursal ${branchName}*`,
      `Confirmación de Pedido de Rosca de Reyes *#${orderNumStr}*`,
      ``,
      `👤 Cliente: ${order.customerName}`,
      `📅 Fecha: ${formatDateEsLong(order.deliveryDate)}`,
      `⏰ Horario de recolección: *${formatHourLabel12(order.deliveryTime)}*`,
      ``,
      `*Detalle (${totalPzs} ${totalPzs === 1 ? 'rosca' : 'roscas'}):*`,
      itemsList,
      ``,
      `💰 Total: *$${(Number(order.total) || 0).toFixed(2)}*`,
      `📌 Estatus: ${order.paymentStatus === 'pagado' ? '✅ PAGADO' : '⏳ Pendiente de pago al recoger'}`,
      ``,
      `Por favor presenta tu número *#${orderNumStr}* al pasar por tu pedido. ¡Feliz Día de Reyes!`
    ].join('\n');

    const rawDigits = (order.customerPhone || '').replace(/\D/g, '');
    const waPhone = rawDigits.length === 10 ? `52${rawDigits}` : rawDigits;
    const url = waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
  };

  // Valores calculados para el modal de cobro
  const checkoutTotal = checkoutOrder ? Number(checkoutOrder.total) || 0 : 0;
  const cashReceivedNum = Number(cashReceivedInput) || 0;
  const cashChange = Math.max(0, cashReceivedNum - checkoutTotal);
  const cashInsufficient = checkoutMethod === 'efectivo' && cashReceivedNum < checkoutTotal;
  const checkoutBranch: BranchId = checkoutOrder ? getOrderBranch(checkoutOrder) : selectedBranch;

  return (
    <div className="max-w-7xl mx-auto pb-16 space-y-5">
      {/* Barra superior compacta y limpia */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Crown className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  Pedidos de Roscas de Reyes
                </h1>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                  Máx. {ROSCA_MAX_PER_HOUR} roscas/hr por sucursal
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                El Refugio ({ROSCA_MAX_PER_HOUR}/hr) · Zakia ({ROSCA_MAX_PER_HOUR}/hr) · 5 tamaños · 5 rellenos · Relleno extra +${ROSCA_EXTRA_FILLING_PRICE}
              </p>
            </div>
          </div>

          {/* Selector de Sucursal */}
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 self-start lg:self-auto">
            <button
              id="roscas-branch-refugio"
              type="button"
              onClick={() => {
                setSelectedBranch('refugio');
                setFilterHour('todas');
              }}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-black transition-all flex items-center gap-2 ${
                selectedBranch === 'refugio'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>El Refugio</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                  selectedBranch === 'refugio' ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                }`}
              >
                {ROSCA_MAX_PER_HOUR}/hr
              </span>
            </button>
            <button
              id="roscas-branch-zakia"
              type="button"
              onClick={() => {
                setSelectedBranch('zakia');
                setFilterHour('todas');
              }}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-black transition-all flex items-center gap-2 ${
                selectedBranch === 'zakia'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Zakia</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                  selectedBranch === 'zakia' ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                }`}
              >
                {ROSCA_MAX_PER_HOUR}/hr
              </span>
            </button>
          </div>
        </div>

        {/* Barra de Fecha + Totales del Día */}
        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1 mr-1">
              <Calendar className="w-3.5 h-3.5" /> Fecha:
            </span>
            {[
              { label: 'Hoy', val: todayStr },
              { label: 'Mañana', val: tomorrowStr },
              { label: 'Pasado', val: dayAfterStr }
            ].map(chip => (
              <button
                key={chip.val}
                type="button"
                onClick={() => setSelectedDate(chip.val)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                  selectedDate === chip.val
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {chip.label}
              </button>
            ))}
            <div className="relative">
              <input
                id="roscas-date-picker"
                type="date"
                value={selectedDate}
                onChange={e => e.target.value && setSelectedDate(e.target.value)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
            <span className="text-xs font-semibold text-slate-500 capitalize hidden sm:inline ml-1">
              {formatDateEsLong(selectedDate)}
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs sm:text-sm">
            <div className="flex items-baseline gap-1.5">
              <span className="text-slate-500 font-semibold">Roscas hoy:</span>
              <span className="font-black text-slate-900 text-base">{dayStats.totalPieces}</span>
              <span className="text-slate-400">({dayStats.totalOrders} ped.)</span>
            </div>
            <div className="h-4 w-px bg-slate-200" />
            <div className="flex items-baseline gap-1.5">
              <span className="text-slate-500 font-semibold">Cobrado:</span>
              <span className="font-black text-emerald-700 text-base">
                ${dayStats.paidAmount.toLocaleString('es-MX')}
              </span>
              <span className="text-slate-400 text-xs">
                / ${dayStats.totalAmount.toLocaleString('es-MX')}
              </span>
            </div>
          </div>
        </div>

        {/* Fechas con pedidos agendados */}
        {scheduledDatesSummary.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400 mr-1">Fechas con pedidos:</span>
            {scheduledDatesSummary.map(item => (
              <button
                key={item.date}
                type="button"
                onClick={() => setSelectedDate(item.date)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition-all ${
                  selectedDate === item.date
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {item.date.slice(5).replace('-', '/')} · {item.pieces} pzs
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Notificación tipo Toast */}
      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-sm font-bold flex items-center justify-between gap-3 shadow-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs opacity-60 hover:opacity-100 font-black"
          >
            ✕
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* ZONA PRINCIPAL DE CAPTURA (2 COLUMNAS TIPO MOSTRADOR)              */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* COLUMNA IZQUIERDA (7 cols): Cliente + Horario + Selección de Roscas */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-5">
          {/* Encabezado de edición si aplica */}
          {editingOrderId && (
            <div className="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
              <div className="text-xs sm:text-sm font-black text-amber-900">
                Editando Pedido #{formatRoscaOrderNumber(nextOrderNumber)}
              </div>
              <button
                type="button"
                onClick={() => resetForm(true)}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-900 hover:bg-amber-100 flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Cancelar edición
              </button>
            </div>
          )}

          {/* 1. Datos del Cliente */}
          <div>
            <div className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">
              1. Datos del Cliente
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-slate-400" /> Nombre *
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                  placeholder="Ej. Familia Ramírez"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-slate-400" /> Teléfono / WhatsApp
                </label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={e => setCustomerPhone(e.target.value)}
                  placeholder="Ej. 442 123 4567"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                />
              </div>
            </div>
            <div className="mt-2.5">
              <input
                type="text"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Nota opcional (ej. sin ate, con más costra de azúcar, pasa esposo...)"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          {/* 2. Selector de Horario con Cupo en Vivo (Máx 50/hr) */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> 2. Hora de recolección ({getBranchDisplayName(selectedBranch)} · máx {branchMaxPerHour}/hr)
              </div>
              <div
                className={`text-xs font-black px-2.5 py-0.5 rounded-full ${
                  liveSlotOverLimit
                    ? 'bg-red-100 text-red-700'
                    : liveSlotRemaining <= 10
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {formatHourLabel12(selectedHour)}: {liveSlotRemaining} disp. ({liveSlotUsed}/{currentSlotInfo.max})
              </div>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
              {HOUR_SLOTS_24.map(h => {
                const slot = slotOccupancyMap[h];
                const isSelected = selectedHour === h;
                const displayUsed = isSelected ? slot.used + formTotalPieces : slot.used;
                const displayRemaining = Math.max(0, slot.max - displayUsed);
                const isFull = slot.remaining <= 0;
                const isLow = displayRemaining > 0 && displayRemaining <= 10;

                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setSelectedHour(h)}
                    className={`rounded-xl px-2 py-2 border text-left transition-all ${
                      isSelected
                        ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                        : isFull
                        ? 'bg-red-50 border-red-200 text-red-700 opacity-80'
                        : isLow
                        ? 'bg-amber-50 border-amber-200 text-amber-900 hover:border-amber-400'
                        : 'bg-white border-slate-200 text-slate-800 hover:border-slate-400'
                    }`}
                  >
                    <div className="text-xs font-black leading-tight">{formatHourLabel12(h)}</div>
                    <div
                      className={`text-[10px] font-bold mt-0.5 ${
                        isSelected
                          ? 'text-amber-300'
                          : isFull
                          ? 'text-red-600'
                          : isLow
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {isFull && !isSelected ? 'LLENO' : `${displayRemaining} disp.`}
                    </div>
                  </button>
                );
              })}
            </div>

            {liveSlotOverLimit && (
              <div className="mt-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-bold text-red-800">
                {currentSlotInfo.remaining === 0
                  ? `El horario de ${currentSlotInfo.hourLabel} ya está lleno (${branchMaxPerHour}/${branchMaxPerHour}). Selecciona otra hora disponible.`
                  : `En ${currentSlotInfo.hourLabel} solo caben ${currentSlotInfo.remaining} roscas más y tienes ${formTotalPieces} cargadas.`}
              </div>
            )}
          </div>

          {/* 3A. Roscas Tradicionales (1 toque por tamaño) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-black uppercase tracking-wider text-slate-400">
                3A. Roscas Tradicionales (1 toque)
              </div>
              {formTotalPieces > 0 && (
                <button
                  type="button"
                  onClick={() => setCartEntries([])}
                  className="text-xs font-bold text-slate-500 hover:text-red-600"
                >
                  Limpiar roscas
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ROSCA_SIZES.map(sz => {
                const qty = traditionalQtyBySize[sz.id] || 0;
                const active = qty > 0;
                return (
                  <div
                    key={sz.id}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-2 transition-all ${
                      active
                        ? 'bg-amber-50/70 border-amber-400 shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-black text-sm text-slate-900">{sz.label}</span>
                        <span className="text-[11px] font-semibold text-slate-500">({sz.servings})</span>
                      </div>
                      <div className="text-xs font-bold text-amber-800 mt-0.5">
                        Tradicional · ${sz.traditionalPrice}
                        {active && (
                          <span className="ml-1.5 text-slate-700 font-black">
                            → ${(qty * sz.traditionalPrice).toLocaleString('es-MX')}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustTraditionalQty(sz.id, -1)}
                        disabled={qty <= 0}
                        className="w-8 h-8 rounded-lg border border-slate-300 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-30"
                        aria-label={`Quitar ${sz.label} Tradicional`}
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={branchMaxPerHour}
                        value={qty === 0 ? '' : qty}
                        placeholder="0"
                        onChange={e => setTraditionalQty(sz.id, Number(e.target.value))}
                        className={`w-11 h-8 text-center rounded-lg border text-sm font-black focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                          active
                            ? 'border-amber-400 bg-white text-slate-900'
                            : 'border-slate-200 bg-slate-50 text-slate-500'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => adjustTraditionalQty(sz.id, 1)}
                        disabled={liveSlotRemaining <= 0}
                        className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center hover:bg-slate-800 disabled:opacity-30"
                        aria-label={`Agregar ${sz.label} Tradicional`}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustTraditionalQty(sz.id, 5)}
                        disabled={liveSlotRemaining <= 0}
                        className="h-8 px-2 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black hover:bg-amber-200 disabled:opacity-30"
                        title="Sumar 5 piezas"
                      >
                        +5
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3B. Roscas Rellenas (Tamaño + 1 Sabor de Relleno + Opcional Relleno Extra +$100) */}
          <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-black uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" /> 3B. Agregar Rosca Rellena
              </div>
              <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full">
                *Relleno solo de 1 sabor · Mini: N/A
              </span>
            </div>

            {/* Tamaño de Rellena */}
            <div>
              <div className="text-[11px] font-bold text-slate-600 mb-1.5">Tamaño:</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {FILLED_ELIGIBLE_SIZES.map(sz => {
                  const selected = filledSizeId === sz.id;
                  return (
                    <button
                      key={sz.id}
                      type="button"
                      onClick={() => setFilledSizeId(sz.id)}
                      className={`rounded-xl px-2.5 py-2 border text-left transition-all ${
                        selected
                          ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                          : 'bg-white border-slate-200 text-slate-800 hover:border-amber-400'
                      }`}
                    >
                      <div className="text-xs font-black">{sz.label}</div>
                      <div
                        className={`text-[10px] font-semibold ${
                          selected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {sz.servings}
                      </div>
                      <div
                        className={`text-xs font-black mt-0.5 ${
                          selected ? 'text-amber-300' : 'text-amber-800'
                        }`}
                      >
                        ${sz.filledPrice}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Relleno (solo 1 sabor) */}
            <div>
              <div className="text-[11px] font-bold text-slate-600 mb-1.5">Sabor de relleno (elige 1):</div>
              <div className="flex flex-wrap gap-1.5">
                {ROSCA_FILLINGS.map(flavor => {
                  const selected = filledFlavor === flavor;
                  return (
                    <button
                      key={flavor}
                      type="button"
                      onClick={() => setFilledFlavor(flavor)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                        selected
                          ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-amber-400'
                      }`}
                    >
                      {flavor}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Relleno Extra (+$100) + Cantidad + Botón Agregar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setFilledExtra(prev => !prev)}
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-black flex items-center gap-2 transition-all ${
                  filledExtra
                    ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-amber-400'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border ${
                    filledExtra ? 'bg-white text-amber-700 border-white' : 'border-slate-400'
                  }`}
                >
                  {filledExtra && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <span>*Relleno extra (+${ROSCA_EXTRA_FILLING_PRICE})</span>
              </button>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setFilledQty(q => Math.max(1, q - 1))}
                    className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700"
                    aria-label="Restar cantidad rellena"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-8 text-center text-sm font-black text-slate-900">{filledQty}</span>
                  <button
                    type="button"
                    onClick={() => setFilledQty(q => Math.min(Math.max(1, liveSlotRemaining), q + 1))}
                    disabled={liveSlotRemaining <= 0}
                    className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 disabled:opacity-30"
                    aria-label="Sumar cantidad rellena"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAddFilledRosca}
                  disabled={liveSlotRemaining <= 0}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    Agregar (${(filledPreviewUnitPrice * filledQty).toLocaleString('es-MX')})
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Lista de precios de referencia compacta */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
              Lista Oficial de Precios · Panadería Santa Fé
            </div>
            <div className="grid grid-cols-5 gap-1.5 text-[11px] text-center">
              {ROSCA_SIZES.map(sz => (
                <div key={sz.id} className="bg-white rounded-lg border border-slate-200 py-1.5 px-1">
                  <div className="font-black text-slate-900">{sz.label}</div>
                  <div className="text-[10px] text-slate-400">{sz.servings.replace(' personas', 'p')}</div>
                  <div className="font-bold text-slate-700 mt-0.5">T: ${sz.traditionalPrice}</div>
                  <div className="font-bold text-amber-800">
                    {sz.filledPrice !== null ? `R: $${sz.filledPrice}` : 'R: N/A'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* COLUMNA DERECHA (5 cols): Resumen del Pedido + Botones de Cobro/Guardar */}
        <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-20">
          <div className="bg-white rounded-2xl border-2 border-slate-900 shadow-md overflow-hidden">
            {/* Encabezado limpio estilo ticket */}
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {editingOrderId ? 'Editando Orden' : 'Siguiente Orden'}
                </div>
                <div className="text-2xl font-black tracking-wider font-mono leading-none mt-0.5">
                  #{formatRoscaOrderNumber(nextOrderNumber)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold text-amber-300">
                  {getBranchDisplayName(selectedBranch)}
                </div>
                <div className="text-sm font-black">{formatHourLabel12(selectedHour)}</div>
                <div className="text-[11px] text-slate-300">{selectedDate}</div>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Cliente actual */}
              <div className="flex items-center justify-between text-xs pb-3 border-b border-slate-100">
                <span className="text-slate-500 font-semibold">Cliente:</span>
                <span className="font-black text-slate-900 truncate max-w-[220px]">
                  {customerName.trim() || 'Sin nombre aún'}
                </span>
              </div>

              {/* Lista de roscas seleccionadas */}
              {cartEntries.length === 0 ? (
                <div className="py-7 text-center text-xs text-slate-400 font-semibold border border-dashed border-slate-200 rounded-xl">
                  Selecciona roscas tradicionales o agrega una rellena a la izquierda
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {cartEntries.map(entry => (
                    <div
                      key={entry.key}
                      className="flex items-center justify-between gap-2 text-xs bg-slate-50 rounded-xl px-3 py-2 border border-slate-200"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-black text-slate-900 leading-snug">{entry.productName}</div>
                        <div className="text-[11px] text-slate-500 font-semibold">
                          ${entry.unitPrice.toLocaleString('es-MX')} c/u · Subtotal:{' '}
                          <strong className="text-slate-900">
                            ${(entry.quantity * entry.unitPrice).toLocaleString('es-MX')}
                          </strong>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => adjustCartEntryQty(entry.key, -1)}
                          className="w-6 h-6 rounded-md border border-slate-300 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-100"
                          aria-label="Restar 1"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center font-black text-slate-900">{entry.quantity}</span>
                        <button
                          type="button"
                          onClick={() => adjustCartEntryQty(entry.key, 1)}
                          disabled={liveSlotRemaining <= 0}
                          className="w-6 h-6 rounded-md bg-slate-900 text-white flex items-center justify-center hover:bg-slate-800 disabled:opacity-30"
                          aria-label="Sumar 1"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCartEntry(entry.key)}
                          className="w-6 h-6 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center ml-0.5"
                          aria-label="Quitar línea"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Gran Total */}
              <div className="pt-3 border-t border-slate-200 flex items-baseline justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-500 uppercase">Total a pagar</div>
                  <div className="text-xs font-semibold text-slate-500">
                    {formTotalPieces} {formTotalPieces === 1 ? 'rosca' : 'roscas'}
                  </div>
                </div>
                <div className="text-3xl font-black text-slate-900 tracking-tight">
                  ${formTotalAmount.toLocaleString('es-MX')}
                </div>
              </div>

              {/* Botones de acción principales */}
              <div className="space-y-2 pt-1">
                {/* Botón principal: Cobrar Ahora */}
                <button
                  type="button"
                  onClick={handleSaveAndOpenCheckout}
                  disabled={formTotalPieces <= 0 || liveSlotOverLimit}
                  className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm sm:text-base shadow-sm flex items-center justify-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Wallet className="w-5 h-5" />
                  <span>Cobrar Ahora (${formTotalAmount.toLocaleString('es-MX')})</span>
                </button>

                {/* Botones secundarios: Guardar sin cobrar */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSaveRoscaOrder(true)}
                    disabled={formTotalPieces <= 0 || liveSlotOverLimit}
                    className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-40"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Guardar e Imprimir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveRoscaOrder(false)}
                    disabled={formTotalPieces <= 0 || liveSlotOverLimit}
                    className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-40"
                  >
                    <Save className="w-4 h-4" />
                    <span>Solo Guardar (Pend.)</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Banner compacto del último pedido guardado */}
          {lastSavedOrder && (
            <div className="bg-emerald-50 rounded-2xl border border-emerald-200 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Último: #{formatRoscaOrderNumber(getRoscaOrderNumber(lastSavedOrder, 0))} ·{' '}
                    {lastSavedOrder.customerName}
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-emerald-800 mt-0.5">
                  {getOrderTotalPieces(lastSavedOrder)} roscas · ${Number(lastSavedOrder.total || 0).toLocaleString('es-MX')} ·{' '}
                  {formatHourLabel12(lastSavedOrder.deliveryTime)} ·{' '}
                  {lastSavedOrder.paymentStatus === 'pagado' ? 'PAGADO' : 'PENDIENTE'}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => printCustomerRoscaTicket(lastSavedOrder, settings)}
                  className="p-2 rounded-lg bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-100"
                  title="Reimprimir ticket"
                >
                  <Printer className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleWhatsAppCustomer(lastSavedOrder)}
                  className="p-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                  title="Enviar por WhatsApp"
                >
                  <MessageCircle className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* SECCIÓN 2: ACUMULADO POR HORA Y TOTAL DEL DÍA (PANADEROS)          */}
      {/* ================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <ChefHat className="w-5 h-5 text-amber-600" />
              <span>Acumulado por Hora y Total del Día (Roscas)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Vista para panaderos y control ·{' '}
              <strong className="text-slate-900">{accumulationMatrix.grandTotalPieces} roscas</strong> (
              {accumulationMatrix.grandTotalOrders} pedidos) en{' '}
              {productionScope === 'todas' ? 'Ambas Sucursales' : getBranchDisplayName(selectedBranch)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold">
              <button
                type="button"
                onClick={() => setProductionScope('sucursal')}
                className={`px-2.5 py-1.5 rounded-md transition-all ${
                  productionScope === 'sucursal'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Solo {getBranchDisplayName(selectedBranch)}
              </button>
              <button
                type="button"
                onClick={() => setProductionScope('todas')}
                className={`px-2.5 py-1.5 rounded-md transition-all ${
                  productionScope === 'todas'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ambas Sucursales
              </button>
            </div>

            <button
              type="button"
              onClick={() => printBakerRoscaTicket(accumulationMatrix.payload, settings)}
              disabled={accumulationMatrix.grandTotalPieces === 0}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-40"
            >
              <Printer className="w-4 h-4" /> Ticket Panaderos
            </button>

            <button
              type="button"
              onClick={handleCopyBakerSummary}
              disabled={accumulationMatrix.grandTotalPieces === 0}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              {copiedBaker ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedBaker ? 'Copiado' : 'Copiar'}</span>
            </button>

            <button
              type="button"
              onClick={handleWhatsAppBaker}
              disabled={accumulationMatrix.grandTotalPieces === 0}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </button>
          </div>
        </div>

        {accumulationMatrix.grandTotalPieces === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs sm:text-sm text-slate-400 font-semibold">
            Aún no hay roscas guardadas para esta fecha. Al cobrar o guardar un pedido arriba aparecerá al instante en el acumulado por hora y del día.
          </div>
        ) : (
          <div className="space-y-4">
            {/* Resumen rápido por Tamaño */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {ROSCA_SIZES.map(sz => {
                const qty = accumulationMatrix.totalsBySize[sz.label] || 0;
                return (
                  <div
                    key={sz.id}
                    className={`rounded-xl border p-3 flex items-center justify-between ${
                      qty > 0 ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50 border-slate-200 opacity-60'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-black text-slate-900">{sz.label}</div>
                      <div className="text-[10px] font-semibold text-slate-500">{sz.servings}</div>
                    </div>
                    <div className="text-xl font-black text-amber-900">{qty}</div>
                  </div>
                );
              })}
            </div>

            {/* Vista Previa del Ticket para Panaderos (Por Horario) */}
            <div className="rounded-2xl border-2 border-slate-900 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <div className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                    <Printer className="w-4 h-4 text-amber-600" />
                    Vista previa · Ticket para Panaderos (Por Horario)
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    Muestra cada hora con el desglose exacto por tamaño, relleno y relleno extra, más el GRAN TOTAL al final.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => printBakerRoscaTicket(accumulationMatrix.payload, settings)}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm shrink-0"
                >
                  <Printer className="w-4 h-4" /> Imprimir Ticket Panaderos
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {accumulationMatrix.activeSlots.map(slot => {
                  const variants = Object.keys(slot.itemsByName)
                    .filter(k => (slot.itemsByName[k] || 0) > 0)
                    .sort((a, b) => a.localeCompare(b, 'es-MX'));
                  return (
                    <div
                      key={slot.hour24}
                      className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-xs"
                    >
                      <div className="bg-slate-900 text-white px-3 py-2 flex items-center justify-between">
                        <span className="text-xs font-black">{slot.hourLabel}</span>
                        <span className="text-xs font-black text-amber-300">
                          {slot.totalPieces} {slot.totalPieces === 1 ? 'rosca' : 'roscas'}
                        </span>
                      </div>
                      <div className="p-2.5 divide-y divide-slate-100">
                        {variants.map(variant => (
                          <div
                            key={variant}
                            className="py-1 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-bold text-slate-700">{variant}</span>
                            <span className="font-black text-slate-900 text-sm shrink-0">
                              {slot.itemsByName[variant]}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Gran Total del Día en la vista previa */}
              <div className="rounded-xl bg-slate-900 text-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Gran Total del Día ({productionScope === 'todas' ? 'El Refugio + Zakia' : getBranchDisplayName(selectedBranch)})
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5 flex flex-wrap gap-x-3 gap-y-1">
                    {accumulationMatrix.activeVariantColumns.map(variant => (
                      <span key={variant}>
                        {variant}: <strong className="text-white">{accumulationMatrix.totalsByName[variant]}</strong>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-2xl font-black text-amber-300 leading-none">
                    {accumulationMatrix.grandTotalPieces} roscas
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {accumulationMatrix.grandTotalOrders} pedidos · {accumulationMatrix.activeSlots.length} horarios
                  </div>
                </div>
              </div>
            </div>

            {/* Tabla Matriz Compacta: Horario x Variante */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-black uppercase tracking-wider">Horario</th>
                    {accumulationMatrix.activeVariantColumns.map(col => (
                      <th key={col} className="py-2.5 px-2.5 font-black text-center whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 font-black text-right uppercase tracking-wider bg-slate-100 text-slate-900">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accumulationMatrix.activeSlots.map(slot => (
                    <tr key={slot.hour24} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-black text-slate-900 whitespace-nowrap">
                        {slot.hourLabel}
                        <span className="ml-1.5 text-[11px] font-semibold text-slate-400">
                          ({slot.orderCount} ped.)
                        </span>
                      </td>
                      {accumulationMatrix.activeVariantColumns.map(col => {
                        const qty = slot.itemsByName[col] || 0;
                        return (
                          <td
                            key={col}
                            className={`py-2.5 px-2.5 text-center font-bold ${
                              qty > 0 ? 'text-slate-900' : 'text-slate-300'
                            }`}
                          >
                            {qty > 0 ? qty : '—'}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right font-black text-slate-900 bg-slate-50">
                        {slot.totalPieces}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-900 text-white font-black">
                    <td className="py-3 px-3 uppercase tracking-wider">Total del Día</td>
                    {accumulationMatrix.activeVariantColumns.map(col => (
                      <td key={col} className="py-3 px-2.5 text-center text-sm">
                        {accumulationMatrix.totalsByName[col] || 0}
                      </td>
                    ))}
                    <td className="py-3 px-3 text-right text-base text-amber-300">
                      {accumulationMatrix.grandTotalPieces}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* SECCIÓN 3: LISTA DE PEDIDOS AGRUPADOS POR HORARIO                 */}
      {/* ================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <Layers className="w-5 h-5 text-slate-700" />
              <span>
                Pedidos de {getBranchDisplayName(selectedBranch)} por Horario ({filteredOrders.length})
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              Ordenados cronológicamente por hora de recolección · {formatDateEsLong(selectedDate)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar cliente, # o relleno..."
                className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500 w-48 sm:w-56"
              />
            </div>

            <select
              value={filterHour}
              onChange={e => setFilterHour(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="todas">Todas las horas</option>
              {HOUR_SLOTS_24.map(h => (
                <option key={h} value={h}>
                  {formatHourLabel12(h)} ({slotOccupancyMap[h]?.used || 0}/{branchMaxPerHour})
                </option>
              ))}
            </select>

            <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-bold">
              {[
                { id: 'todos', label: 'Todos' },
                { id: 'pendiente', label: 'Pend.' },
                { id: 'listo', label: 'Listos' },
                { id: 'entregado', label: 'Entreg.' }
              ].map(st => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setFilterStatus(st.id as 'todos' | 'pendiente' | 'listo' | 'entregado')}
                  className={`px-2.5 py-1.5 rounded-lg transition-all ${
                    filterStatus === st.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {groupedOrdersByHour.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs sm:text-sm text-slate-400 font-semibold">
            {branchDayOrders.length === 0
              ? `Aún no hay pedidos de roscas en ${getBranchDisplayName(selectedBranch)} para esta fecha.`
              : 'No hay pedidos que coincidan con el filtro aplicado.'}
          </div>
        ) : (
          <div className="space-y-4">
            {groupedOrdersByHour.map(hourGroup => {
              const slotMeta = slotOccupancyMap[hourGroup.hour24];
              return (
                <div
                  key={hourGroup.hour24}
                  className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50/50"
                >
                  {/* Encabezado de bloque horario */}
                  <div className="bg-slate-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 text-sm font-black text-amber-300">
                        <Clock className="w-4 h-4" />
                        {hourGroup.hourLabel}
                      </span>
                      <span className="text-xs font-bold bg-white/15 px-2 py-0.5 rounded-full">
                        {hourGroup.orders.length} {hourGroup.orders.length === 1 ? 'pedido' : 'pedidos'}
                      </span>
                      <span className="text-xs font-black bg-amber-500/20 text-amber-200 border border-amber-400/30 px-2 py-0.5 rounded-full">
                        {hourGroup.totalPieces} {hourGroup.totalPieces === 1 ? 'rosca' : 'roscas'}
                        {slotMeta ? ` / ${slotMeta.max}` : ''}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-300 flex items-center gap-3">
                      <span>Pagados: {hourGroup.paidCount}/{hourGroup.orders.length}</span>
                      <span>Entregados: {hourGroup.deliveredCount}/{hourGroup.orders.length}</span>
                      <span className="text-white font-black">
                        ${hourGroup.totalAmount.toLocaleString('es-MX')}
                      </span>
                    </div>
                  </div>

                  {/* Pedidos dentro de esta hora */}
                  <div className="p-3 space-y-2.5">
                    {hourGroup.orders.map((order, idx) => {
                      const orderNumStr = formatRoscaOrderNumber(getRoscaOrderNumber(order, idx));
                      const totalPzs = getOrderTotalPieces(order);
                      const isPaid = order.paymentStatus === 'pagado';
                      const isDelivered = order.deliveryStatus === 'entregado';
                      const isReady = order.deliveryStatus === 'en_camino';
                      const paidMethodLabel =
                        order.paidMethod === 'tarjeta' || order.paidMethod === 'mercadopago'
                          ? 'Tarjeta'
                          : order.paidMethod === 'transferencia'
                          ? 'Transf.'
                          : 'Efectivo';

                      return (
                        <div
                          key={order.id}
                          className={`rounded-xl border p-3.5 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-all ${
                            isDelivered
                              ? 'border-slate-200 opacity-75'
                              : isPaid
                              ? 'border-emerald-200'
                              : 'border-slate-200'
                          }`}
                        >
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-black text-sm px-2 py-0.5 rounded-lg bg-slate-900 text-white">
                                #{orderNumStr}
                              </span>
                              <span className="font-black text-sm sm:text-base text-slate-900 truncate">
                                {order.customerName}
                              </span>
                              {order.customerPhone && (
                                <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                                  <Phone className="w-3 h-3" /> {order.customerPhone}
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() => handleTogglePaymentStatus(order)}
                                className={`text-[11px] font-black px-2 py-0.5 rounded-full border transition-all ${
                                  isPaid
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200'
                                    : 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                                }`}
                                title={isPaid ? 'Clic para revertir a pendiente' : 'Clic para cobrar ahora'}
                              >
                                {isPaid ? `✓ PAGADO (${paidMethodLabel})` : 'PENDIENTE DE PAGO'}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleCycleDeliveryStatus(order)}
                                className={`text-[11px] font-black px-2 py-0.5 rounded-full border transition-all ${
                                  isDelivered
                                    ? 'bg-slate-200 text-slate-700 border-slate-300'
                                    : isReady
                                    ? 'bg-blue-100 text-blue-800 border-blue-300'
                                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                                }`}
                                title="Clic para avanzar estado: Pendiente → Listo → Entregado"
                              >
                                {isDelivered ? 'Entregado' : isReady ? 'Listo' : 'En preparación'}
                              </button>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              {(order.items || [])
                                .filter(i => (Number(i.quantity) || 0) > 0)
                                .map((it, iIdx) => (
                                  <span
                                    key={`${order.id}_it_${iIdx}`}
                                    className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-950 border border-amber-200"
                                  >
                                    {it.quantity}x {it.name} (${(Number(it.total) || 0).toLocaleString('es-MX')})
                                  </span>
                                ))}
                            </div>

                            {order.notes && (
                              <div className="text-xs text-slate-600 italic">Nota: {order.notes}</div>
                            )}
                          </div>

                          {/* Monto y Acciones */}
                          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-2 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
                            <div className="text-left lg:text-right mr-1">
                              <div className="text-base font-black text-slate-900">
                                ${(Number(order.total) || 0).toLocaleString('es-MX')}
                              </div>
                              <div className="text-[11px] font-semibold text-slate-500">
                                {totalPzs} {totalPzs === 1 ? 'rosca' : 'roscas'}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {!isPaid && (
                                <button
                                  type="button"
                                  onClick={() => openCheckoutForOrder(order)}
                                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 shadow-xs"
                                >
                                  <Wallet className="w-3.5 h-3.5" /> Cobrar
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => printCustomerRoscaTicket(order, settings)}
                                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                title="Imprimir ticket cliente"
                              >
                                <Printer className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleWhatsAppCustomer(order)}
                                className="p-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                title="Enviar confirmación por WhatsApp"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleEditOrder(order)}
                                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                title="Editar pedido"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>

                              {confirmDeleteId === order.id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDelete(order.id)}
                                    className="px-2.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black"
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(order.id)}
                                  className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50"
                                  title="Eliminar pedido"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODAL DE COBRO DIRECTO (EFECTIVO / TARJETA MP / TRANSFERENCIA)    */}
      {/* ================================================================= */}
      {checkoutOrder && !showMpModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  Cobrar Pedido de Roscas #{formatRoscaOrderNumber(getRoscaOrderNumber(checkoutOrder, 0))}
                </div>
                <div className="text-base font-black truncate max-w-[260px]">
                  {checkoutOrder.customerName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutOrder(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Total */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-center">
                <div className="text-xs font-bold text-slate-500 uppercase">Total a Cobrar</div>
                <div className="text-4xl font-black text-slate-900 mt-0.5">
                  ${checkoutTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                </div>
                <div className="text-xs font-semibold text-slate-500 mt-1">
                  {getOrderTotalPieces(checkoutOrder)} {getOrderTotalPieces(checkoutOrder) === 1 ? 'rosca' : 'roscas'} ·{' '}
                  {getBranchDisplayName(checkoutBranch)} · {formatHourLabel12(checkoutOrder.deliveryTime)}
                </div>
              </div>

              {/* Métodos de pago */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'efectivo', label: 'Efectivo', icon: Wallet },
                  { id: 'tarjeta', label: 'Tarjeta', icon: CreditCard },
                  { id: 'transferencia', label: 'Transf.', icon: Landmark }
                ].map(m => {
                  const Icon = m.icon;
                  const active = checkoutMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setCheckoutMethod(m.id as 'efectivo' | 'tarjeta' | 'transferencia')}
                      className={`py-3 px-2 rounded-xl border text-xs font-black flex flex-col items-center gap-1.5 transition-all ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Detalle por método */}
              {checkoutMethod === 'efectivo' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Efectivo recibido ($)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={cashReceivedInput}
                      onChange={e => setCashReceivedInput(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-slate-300 text-lg font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[checkoutTotal, 100, 200, 500, 1000]
                      .filter((v, i, arr) => v >= checkoutTotal && arr.indexOf(v) === i)
                      .slice(0, 4)
                      .map(amount => (
                        <button
                          key={amount}
                          type="button"
                          onClick={() => setCashReceivedInput(String(amount))}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-black text-slate-800"
                        >
                          ${amount}
                        </button>
                      ))}
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5">
                    <span className="text-xs font-bold text-emerald-800">Cambio:</span>
                    <span className="text-lg font-black text-emerald-900">
                      ${cashChange.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              )}

              {checkoutMethod === 'tarjeta' && (
                <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 text-xs text-blue-900 space-y-1">
                  <div className="font-black">Terminal Mercado Pago ({getBranchDisplayName(checkoutBranch)})</div>
                  <div className="font-medium text-blue-800">
                    Al continuar se enviará el cobro de <strong>${checkoutTotal.toFixed(2)}</strong> a la terminal de {getBranchDisplayName(checkoutBranch)}, o puedes registrarlo manualmente si usaste terminal externa.
                  </div>
                </div>
              )}

              {checkoutMethod === 'transferencia' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Referencia o folio bancario (opcional)
                  </label>
                  <input
                    type="text"
                    value={transferReference}
                    onChange={e => setTransferReference(e.target.value)}
                    placeholder="Ej. SPEI 849201"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}

              {/* Botones de confirmación */}
              <div className="space-y-2 pt-1">
                {checkoutMethod === 'tarjeta' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowMpModal(true)}
                      className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm flex items-center justify-center gap-2 shadow-sm"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Enviar a Terminal Mercado Pago</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => completeOrderPayment('tarjeta', { reference: 'TERMINAL_EXTERNA' })}
                      className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs"
                    >
                      Registrar pago con otra terminal (sin Mercado Pago)
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={cashInsufficient}
                    onClick={() =>
                      completeOrderPayment(checkoutMethod, {
                        cashReceived: checkoutMethod === 'efectivo' ? cashReceivedNum : undefined,
                        change: checkoutMethod === 'efectivo' ? cashChange : undefined,
                        reference: checkoutMethod === 'transferencia' ? transferReference.trim() || undefined : undefined
                      })
                    }
                    className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm flex items-center justify-center gap-2 shadow-sm disabled:opacity-40"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Confirmar Cobro e Imprimir Ticket (${checkoutTotal.toLocaleString('es-MX')})
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Terminal Mercado Pago (Point) */}
      {checkoutOrder && (
        <MercadoPagoPaymentModal
          isOpen={showMpModal}
          amount={checkoutTotal}
          folio={`ROS-${formatRoscaOrderNumber(getRoscaOrderNumber(checkoutOrder, 0))}`}
          customerName={checkoutOrder.customerName}
          branch={checkoutBranch}
          onClose={() => setShowMpModal(false)}
          onPaymentApproved={details =>
            completeOrderPayment('tarjeta', {
              cashReceived: checkoutTotal,
              change: 0,
              authCode: details.authCode,
              last4: details.last4,
              reference: details.reference
            })
          }
        />
      )}
    </div>
  );
};
