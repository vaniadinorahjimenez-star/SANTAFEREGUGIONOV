import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Edit3,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
  User,
  X
} from 'lucide-react';
import { BakeryOrder, BranchId, OrderItem, SaleTicket, Settings } from '../../types';
import { getTodayString, getTomorrowString, shiftLocalDate } from '../../utils/storage';
import { playBeep, playCashSound } from '../../utils/audio';
import {
  BAGUETTE_UNIT_PRICE,
  BaguetteFlavorTotal,
  BaguetteSlotProduction,
  BakerBaguetteTicketPayload,
  buildBakerBaguetteText,
  formatBaguetteOrderNumber,
  formatHourLabel12,
  getBranchDisplayName,
  printBakerBaguetteTicket,
  printCustomerBaguetteTicket
} from '../../utils/baguetteTicketPrinter';
import { MercadoPagoPaymentModal } from '../PosCounter/MercadoPagoPaymentModal';

interface BaguetteOrdersManagerProps {
  orders: BakeryOrder[];
  activeBranch: BranchId;
  settings: Settings;
  onSaveOrder: (order: BakeryOrder) => void;
  onUpdateOrder: (order: BakeryOrder) => void;
  onDeleteOrder: (orderId: string) => void;
  onSaveTicket?: (ticket: SaleTicket) => void;
}

const BRANCH_MAX_BAGUETTES_PER_HOUR: Record<BranchId, number> = {
  refugio: 140,
  zakia: 100
};

function getBranchMaxBaguettesPerHour(branch: BranchId): number {
  return BRANCH_MAX_BAGUETTES_PER_HOUR[branch] ?? 140;
}

const HOURLY_SLOTS: string[] = [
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

const DEFAULT_BAGUETTE_FLAVORS: Array<{ id: string; name: string; dot: string; activeBg: string }> = [
  { id: 'bag_hierbas', name: 'Hierbas Finas', dot: 'bg-emerald-500', activeBg: 'bg-emerald-50 border-emerald-400' },
  { id: 'bag_chile', name: 'Ajo con Chile', dot: 'bg-rose-500', activeBg: 'bg-rose-50 border-rose-400' },
  { id: 'bag_ajo', name: 'Ajo', dot: 'bg-amber-500', activeBg: 'bg-amber-50 border-amber-400' },
  { id: 'bag_parmesano', name: 'Parmesano', dot: 'bg-yellow-500', activeBg: 'bg-yellow-50 border-yellow-400' },
  { id: 'bag_natural', name: 'Natural', dot: 'bg-orange-400', activeBg: 'bg-orange-50 border-orange-400' },
  { id: 'bag_ajonjoli', name: 'Ajonjolí', dot: 'bg-indigo-500', activeBg: 'bg-indigo-50 border-indigo-400' }
];

const WEEKDAYS_ES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre'
];
const MONTHS_SHORT_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function formatFriendlyDateEs(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  return `${WEEKDAYS_ES[dt.getDay()]} ${d} de ${MONTHS_ES[m - 1]} ${y}`;
}

function formatShortDateEs(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  const wd = WEEKDAYS_ES[dt.getDay()].slice(0, 3);
  return `${wd} ${d} ${MONTHS_SHORT_ES[m - 1]}`;
}

export function isBaguetteOrder(order: BakeryOrder): boolean {
  if (order.origin === 'pedidos_baguettes') return true;
  if (typeof order.id === 'string' && order.id.startsWith('bag_')) return true;
  if (typeof order.folio === 'string' && order.folio.toUpperCase().startsWith('BAG-')) return true;
  return false;
}

function normalizeSlotHour(timeStr: string | undefined): string {
  const raw = (timeStr || '').trim();
  const match = raw.match(/^(\d{1,2})/);
  if (!match) return HOURLY_SLOTS[0];
  const h = Math.max(8, Math.min(18, parseInt(match[1], 10)));
  return `${String(h).padStart(2, '0')}:00`;
}

function parseTimeToMinutes(timeStr: string | undefined): number {
  const raw = (timeStr || '').trim();
  const match = raw.match(/^(\d{1,2})(?::(\d{1,2}))?/);
  if (!match) return 8 * 60;
  const h = parseInt(match[1], 10);
  const m = match[2] ? parseInt(match[2], 10) : 0;
  return (isNaN(h) ? 8 : h) * 60 + (isNaN(m) ? 0 : m);
}

function getOrderBranch(order: BakeryOrder): BranchId {
  return order.branch === 'zakia' ? 'zakia' : 'refugio';
}

function getOrderTotalPieces(order: BakeryOrder): number {
  return (order.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
}

function getOrderTotalAmount(order: BakeryOrder): number {
  return (order.items || []).reduce((sum, it) => {
    const qty = Number(it.quantity) || 0;
    const unit = Number(it.unitPrice) > 0 ? Number(it.unitPrice) : BAGUETTE_UNIT_PRICE;
    return sum + qty * unit;
  }, 0);
}

function extractOrderNumber(order: BakeryOrder): number {
  if (typeof order.baguetteOrderNumber === 'number' && order.baguetteOrderNumber > 0) {
    return order.baguetteOrderNumber;
  }
  const seqMatch = (order.folio || '').match(/BAG-[A-Z]+-(?:\d{8}-)?(\d+)/i);
  if (seqMatch) return parseInt(seqMatch[1], 10) || 1;
  const m = (order.folio || '').match(/(\d+)$/);
  return m ? parseInt(m[1], 10) || 1 : 1;
}

function getFlavorStyle(flavorName: string) {
  const found = DEFAULT_BAGUETTE_FLAVORS.find(
    f => f.name.toLowerCase() === flavorName.trim().toLowerCase()
  );
  return found || { dot: 'bg-teal-500', activeBg: 'bg-teal-50 border-teal-400' };
}

type PaymentMethodChoice = 'efectivo' | 'tarjeta' | 'transferencia';

export const BaguetteOrdersManager: React.FC<BaguetteOrdersManagerProps> = ({
  orders,
  activeBranch,
  settings,
  onSaveOrder,
  onUpdateOrder,
  onDeleteOrder,
  onSaveTicket
}) => {
  const todayStr = getTodayString();
  const tomorrowStr = getTomorrowString();
  const dayAfterStr = shiftLocalDate(todayStr, 2);

  // Sucursal activa dentro del módulo (El Refugio o Zakia)
  const [selectedBranch, setSelectedBranch] = useState<BranchId>(() => {
    try {
      const saved = localStorage.getItem('santafe_baguettes_branch');
      if (saved === 'zakia' || saved === 'refugio') return saved;
    } catch {
      // ignore
    }
    return activeBranch;
  });

  useEffect(() => {
    try {
      localStorage.setItem('santafe_baguettes_branch', selectedBranch);
    } catch {
      // ignore
    }
  }, [selectedBranch]);

  // Fecha seleccionada para programar y consultar pedidos
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  // Capacidad independiente por sucursal (El Refugio: 140/hr, Zakia: 100/hr)
  const branchMaxPerHour = getBranchMaxBaguettesPerHour(selectedBranch);

  // Alcance del Acumulado y Ticket de Panaderos
  const [bakerTicketScope, setBakerTicketScope] = useState<'branch' | 'todas'>('branch');
  const [bakerHourFilter, setBakerHourFilter] = useState<string>('todos');

  // Estado del formulario de nuevo pedido / edición
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [selectedHour, setSelectedHour] = useState<string>('09:00');
  const [flavorQuantities, setFlavorQuantities] = useState<Record<string, number>>({});
  const [customFlavors, setCustomFlavors] = useState<string[]>([]);
  const [newFlavorInput, setNewFlavorInput] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [capNotice, setCapNotice] = useState<string>('');
  const [toastNotice, setToastNotice] = useState<string>('');
  const [copiedBakerText, setCopiedBakerText] = useState<boolean>(false);
  const [lastSavedOrder, setLastSavedOrder] = useState<BakeryOrder | null>(null);

  // Estado del Modal de Cobro directo en Pedidos Baguettes
  const [checkoutOrder, setCheckoutOrder] = useState<BakeryOrder | null>(null);
  const [checkoutIsNew, setCheckoutIsNew] = useState<boolean>(false);
  const [checkoutMethod, setCheckoutMethod] = useState<PaymentMethodChoice>('efectivo');
  const [cashReceivedInput, setCashReceivedInput] = useState<string>('');
  const [transferRefInput, setTransferRefInput] = useState<string>('');
  const [autoPrintAfterPay, setAutoPrintAfterPay] = useState<boolean>(true);
  const [mpModalOpen, setMpModalOpen] = useState<boolean>(false);

  // Filtros de la lista de pedidos y matriz de acumulados
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'pendiente' | 'en_camino' | 'entregado'>('todos');
  const [hourListFilter, setHourListFilter] = useState<string>('todos');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showAllHoursInMatrix, setShowAllHoursInMatrix] = useState<boolean>(false);

  const showToast = (msg: string) => {
    setToastNotice(msg);
    setTimeout(() => setToastNotice(''), 3400);
  };

  // Todos los pedidos de baguettes registrados
  const allBaguetteOrders = useMemo(() => {
    return orders.filter(isBaguetteOrder);
  }, [orders]);

  // Pedidos de la fecha seleccionada (todas las sucursales)
  const dateBaguetteOrders = useMemo(() => {
    return allBaguetteOrders.filter(o => o.deliveryDate === selectedDate);
  }, [allBaguetteOrders, selectedDate]);

  // Pedidos de la fecha y sucursal seleccionada (ordenados por horario de entrega y luego # de pedido)
  const branchDateOrders = useMemo(() => {
    return dateBaguetteOrders
      .filter(o => getOrderBranch(o) === selectedBranch)
      .sort((a, b) => {
        const slotDiff = normalizeSlotHour(a.deliveryTime).localeCompare(normalizeSlotHour(b.deliveryTime));
        if (slotDiff !== 0) return slotDiff;
        const minDiff = parseTimeToMinutes(a.deliveryTime) - parseTimeToMinutes(b.deliveryTime);
        if (minDiff !== 0) return minDiff;
        return extractOrderNumber(a) - extractOrderNumber(b);
      });
  }, [dateBaguetteOrders, selectedBranch]);

  // Próximas fechas que ya tienen pedidos de baguettes
  const scheduledDatesSummary = useMemo(() => {
    const map = new Map<string, { date: string; orders: number; pieces: number }>();
    allBaguetteOrders.forEach(o => {
      if (!o.deliveryDate) return;
      const cur = map.get(o.deliveryDate) || { date: o.deliveryDate, orders: 0, pieces: 0 };
      cur.orders += 1;
      cur.pieces += getOrderTotalPieces(o);
      map.set(o.deliveryDate, cur);
    });
    return Array.from(map.values())
      .filter(item => item.date >= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);
  }, [allBaguetteOrders, todayStr]);

  // Siguiente número de pedido automático empezando en 1 por sucursal y fecha
  const nextOrderNumber = useMemo(() => {
    if (branchDateOrders.length === 0) return 1;
    const maxNum = branchDateOrders.reduce((max, o) => Math.max(max, extractOrderNumber(o)), 0);
    return maxNum + 1;
  }, [branchDateOrders]);

  // Lista completa de sabores visibles en el formulario
  const availableFlavors = useMemo(() => {
    const names = new Set<string>(DEFAULT_BAGUETTE_FLAVORS.map(f => f.name));
    customFlavors.forEach(f => {
      if (f.trim()) names.add(f.trim());
    });
    dateBaguetteOrders.forEach(o => {
      (o.items || []).forEach(it => {
        if (it.name?.trim()) names.add(it.name.trim());
      });
    });
    Object.keys(flavorQuantities).forEach(k => {
      if (k.trim()) names.add(k.trim());
    });
    return Array.from(names);
  }, [customFlavors, dateBaguetteOrders, flavorQuantities]);

  // Cálculo base de ocupación por horario (pedidos ya guardados, excluyendo el que se está editando)
  const hourlyCapacityMap = useMemo(() => {
    const map: Record<
      string,
      {
        hour: string;
        hourLabel: string;
        used: number;
        refugioUsed: number;
        zakiaUsed: number;
        remaining: number;
        ordersCount: number;
        isFull: boolean;
      }
    > = {};

    HOURLY_SLOTS.forEach(h => {
      map[h] = {
        hour: h,
        hourLabel: formatHourLabel12(h),
        used: 0,
        refugioUsed: 0,
        zakiaUsed: 0,
        remaining: branchMaxPerHour,
        ordersCount: 0,
        isFull: false
      };
    });

    dateBaguetteOrders.forEach(order => {
      if (editingOrderId && order.id === editingOrderId) return;
      const branch = getOrderBranch(order);
      if (branch !== selectedBranch) return;

      const slot = normalizeSlotHour(order.deliveryTime);
      const qty = getOrderTotalPieces(order);
      if (!map[slot]) return;

      map[slot].used += qty;
      map[slot].ordersCount += 1;
      if (branch === 'zakia') map[slot].zakiaUsed += qty;
      else map[slot].refugioUsed += qty;
    });

    HOURLY_SLOTS.forEach(h => {
      map[h].remaining = Math.max(0, branchMaxPerHour - map[h].used);
      map[h].isFull = map[h].remaining <= 0;
    });

    return map;
  }, [dateBaguetteOrders, selectedBranch, branchMaxPerHour, editingOrderId]);

  // Total de baguettes que se están cargando en el formulario ahora mismo
  const formTotalPieces = useMemo(() => {
    return (Object.values(flavorQuantities) as number[]).reduce(
      (sum: number, q: number) => sum + Math.max(0, Number(q) || 0),
      0
    );
  }, [flavorQuantities]);

  const formTotalAmount = formTotalPieces * BAGUETTE_UNIT_PRICE;

  // Desglose de sabores activos en el formulario (para el panel Vista Cliente)
  const selectedFlavorEntries = useMemo(() => {
    return (Object.entries(flavorQuantities) as Array<[string, number]>)
      .filter(([, q]) => q > 0);
  }, [flavorQuantities]);

  // Al cambiar de fecha o cuando el horario seleccionado ya se llenó, avanzar al siguiente horario libre
  useEffect(() => {
    if (editingOrderId) return;
    const currentSlotInfo = hourlyCapacityMap[selectedHour];
    if (!currentSlotInfo || currentSlotInfo.isFull) {
      const nextOpen = HOURLY_SLOTS.find(h => !hourlyCapacityMap[h].isFull);
      if (nextOpen && nextOpen !== selectedHour) {
        setSelectedHour(nextOpen);
      }
    }
  }, [selectedDate, hourlyCapacityMap, selectedHour, editingOrderId]);

  const currentSlotInfo = hourlyCapacityMap[selectedHour] || hourlyCapacityMap[HOURLY_SLOTS[0]];
  // Cupo restante EN TIEMPO REAL descontando lo que ya se está capturando en el pedido actual
  const liveSlotRemaining = Math.max(0, currentSlotInfo.remaining - formTotalPieces);
  const exceedsSelectedSlot = formTotalPieces > currentSlotInfo.remaining;
  const liveUsedPct = Math.min(
    100,
    Math.round(((currentSlotInfo.used + Math.min(formTotalPieces, currentSlotInfo.remaining)) / branchMaxPerHour) * 100)
  );

  const nextFittingSlot = useMemo(() => {
    const needed = Math.max(1, formTotalPieces);
    return HOURLY_SLOTS.find(h => h !== selectedHour && hourlyCapacityMap[h].remaining >= needed) || null;
  }, [selectedHour, hourlyCapacityMap, formTotalPieces]);

  // Helpers de cantidad de sabores CON DESCUENTO Y TOPE EN TIEMPO REAL contra el cupo disponible del horario
  const setFlavorQty = (flavor: string, rawQty: number) => {
    const requested = Math.max(0, isNaN(rawQty) ? 0 : Math.round(rawQty));
    const currentForFlavor = flavorQuantities[flavor] || 0;
    const otherFlavorsTotal = Math.max(0, formTotalPieces - currentForFlavor);
    const maxAllowedForFlavor = Math.max(0, currentSlotInfo.remaining - otherFlavorsTotal);

    let finalQty = requested;
    if (requested > maxAllowedForFlavor) {
      finalQty = maxAllowedForFlavor;
      playBeep(360, 'sawtooth', 0.05);
      setCapNotice(
        maxAllowedForFlavor === 0
          ? `Ya no quedan lugares en ${formatHourLabel12(selectedHour)} (0 disponibles). Cambia de hora para cargar más.`
          : `Ajustado a ${maxAllowedForFlavor} pzs: se agotó el cupo de ${formatHourLabel12(selectedHour)} (quedan 0 disponibles).`
      );
    } else {
      setCapNotice('');
    }

    setFormError('');
    setFlavorQuantities(prev => {
      if (finalQty === 0) {
        const next = { ...prev };
        delete next[flavor];
        return next;
      }
      return { ...prev, [flavor]: finalQty };
    });
  };

  const adjustFlavorQty = (flavor: string, delta: number) => {
    const current = flavorQuantities[flavor] || 0;
    if (delta > 0 && liveSlotRemaining <= 0) {
      playBeep(360, 'sawtooth', 0.05);
      setCapNotice(
        `Sin lugares disponibles en ${formatHourLabel12(selectedHour)}. Elige otro horario para agregar más baguettes.`
      );
      return;
    }
    playBeep(delta > 0 ? 740 : 520, 'sine', 0.03);
    setFlavorQty(flavor, current + delta);
  };

  const handleAddCustomFlavor = () => {
    const clean = newFlavorInput.trim();
    if (!clean) return;
    if (!availableFlavors.some(f => f.toLowerCase() === clean.toLowerCase())) {
      setCustomFlavors(prev => [...prev, clean]);
    }
    if (liveSlotRemaining > 0) {
      setFlavorQty(clean, (flavorQuantities[clean] || 0) + 1);
    }
    setNewFlavorInput('');
  };

  const resetForm = (keepHour?: string) => {
    setEditingOrderId(null);
    setCustomerName('');
    setCustomerPhone('');
    setFlavorQuantities({});
    setNotes('');
    setFormError('');
    setCapNotice('');
    if (keepHour) setSelectedHour(keepHour);
  };

  // Construye el objeto BakeryOrder validado desde el formulario actual
  const buildValidatedOrderFromForm = (): { order: BakeryOrder; isEdit: boolean } | null => {
    const cleanName = customerName.trim();
    if (!cleanName) {
      setFormError('Escribe el nombre del cliente para continuar.');
      return null;
    }
    if (formTotalPieces <= 0) {
      setFormError('Selecciona al menos 1 baguette.');
      return null;
    }
    if (formTotalPieces > branchMaxPerHour) {
      setFormError(
        `En ${getBranchDisplayName(selectedBranch)} cada horario acepta máximo ${branchMaxPerHour} baguettes.`
      );
      return null;
    }
    if (exceedsSelectedSlot) {
      setFormError(
        `El horario de ${currentSlotInfo.hourLabel} solo tiene ${currentSlotInfo.remaining} baguettes disponibles.`
      );
      return null;
    }

    const items: OrderItem[] = selectedFlavorEntries.map(([flavor, qty]) => {
      const cleanQty = Number(qty);
      return {
        breadId: `bag_${flavor.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        name: flavor,
        category: 'Baguettes',
        quantity: cleanQty,
        unitPrice: BAGUETTE_UNIT_PRICE,
        total: cleanQty * BAGUETTE_UNIT_PRICE,
        unit: 'PZ'
      };
    });

    const computedOrderTotal = formTotalPieces * BAGUETTE_UNIT_PRICE;

    if (editingOrderId) {
      const existing = allBaguetteOrders.find(o => o.id === editingOrderId);
      if (existing) {
        const existingPaid = existing.paymentStatus === 'pagado';
        const existingDeposit = existingPaid ? computedOrderTotal : Number(existing.deposit) || 0;
        const updated: BakeryOrder = {
          ...existing,
          customerName: cleanName,
          customerPhone: customerPhone.trim(),
          deliveryDate: selectedDate,
          deliveryTime: selectedHour,
          branch: selectedBranch,
          items,
          total: computedOrderTotal,
          deposit: existingDeposit,
          pendingAmount: existingPaid ? 0 : Math.max(0, computedOrderTotal - existingDeposit),
          notes: notes.trim() || undefined
        };
        return { order: updated, isEdit: true };
      }
    }

    const assignedNumber = nextOrderNumber;
    const paddedNumber = formatBaguetteOrderNumber(assignedNumber);
    const branchCode = selectedBranch === 'zakia' ? 'ZAK' : 'REF';
    const dateCompact = selectedDate.replace(/-/g, '');
    const uniqueTail = String(Date.now()).slice(-4);
    const newOrder: BakeryOrder = {
      id: `bag_${dateCompact}_${selectedBranch}_${assignedNumber}_${Date.now()}`,
      // Folio único por fecha y sufijo: evita que borrar un pedido #00001 de prueba bloquee futuros #00001 en deletedOrderIds
      folio: `BAG-${branchCode}-${dateCompact}-${paddedNumber}-${uniqueTail}`,
      baguetteOrderNumber: assignedNumber,
      branch: selectedBranch,
      origin: 'pedidos_baguettes',
      customerName: cleanName,
      customerPhone: customerPhone.trim(),
      deliveryType: 'recoger_tienda',
      orderChannel: 'recoger_tienda',
      deliveryDate: selectedDate,
      deliveryTime: selectedHour,
      items,
      total: computedOrderTotal,
      deposit: 0,
      pendingAmount: computedOrderTotal,
      paymentStatus: 'pendiente',
      assignedDriverId: 'ninguno',
      deliveryStatus: 'pendiente',
      notes: notes.trim() || undefined,
      createdAt: new Date().toISOString()
    };

    return { order: newOrder, isEdit: false };
  };

  const advanceSlotAfterSave = (savedPieces: number) => {
    const willBeFull = currentSlotInfo.used + savedPieces >= branchMaxPerHour;
    if (willBeFull) {
      const nextOpen = HOURLY_SLOTS.find(
        h => h !== selectedHour && hourlyCapacityMap[h].remaining > 0
      );
      resetForm(nextOpen || selectedHour);
    } else {
      resetForm(selectedHour);
    }
  };

  const saveCurrentOrder = (andPrintCustomerTicket = false) => {
    const built = buildValidatedOrderFromForm();
    if (!built) return;

    const { order, isEdit } = built;
    const paddedNum = formatBaguetteOrderNumber(extractOrderNumber(order));

    if (isEdit) {
      onUpdateOrder(order);
      setLastSavedOrder(order);
      playCashSound();
      showToast(`Pedido #${paddedNum} actualizado (${getOrderTotalPieces(order)} pzs · $${order.total.toFixed(2)})`);
      if (andPrintCustomerTicket) {
        printCustomerBaguetteTicket(order, settings);
      }
      resetForm();
      return;
    }

    onSaveOrder(order);
    setLastSavedOrder(order);
    playCashSound();
    showToast(
      `Pedido #${paddedNum} guardado · ${order.customerName} (${getOrderTotalPieces(order)} pzs · ${formatHourLabel12(order.deliveryTime)})`
    );
    if (andPrintCustomerTicket) {
      printCustomerBaguetteTicket(order, settings);
    }
    advanceSlotAfterSave(getOrderTotalPieces(order));
  };

  // Abre el modal de cobro para el pedido que se está capturando
  const handleStartCheckoutFromForm = () => {
    const built = buildValidatedOrderFromForm();
    if (!built) return;
    playBeep(760, 'sine', 0.04);
    const totalAmt = getOrderTotalAmount(built.order);
    setCheckoutOrder(built.order);
    setCheckoutIsNew(!built.isEdit);
    setCheckoutMethod('efectivo');
    setCashReceivedInput(String(totalAmt));
    setTransferRefInput('');
    setAutoPrintAfterPay(true);
  };

  // Abre el modal de cobro para un pedido existente en la lista
  const handleStartCheckoutExisting = (order: BakeryOrder) => {
    playBeep(760, 'sine', 0.04);
    const totalAmt = getOrderTotalAmount(order);
    setCheckoutOrder(order);
    setCheckoutIsNew(false);
    setCheckoutMethod('efectivo');
    setCashReceivedInput(String(totalAmt));
    setTransferRefInput('');
    setAutoPrintAfterPay(true);
  };

  // Completa el cobro: marca el pedido como PAGADO, genera SaleTicket en caja y opcionalmente imprime el ticket cliente
  const completeOrderPayment = (
    method: PaymentMethodChoice,
    extra?: {
      amountPaid?: number;
      change?: number;
      authCode?: string;
      last4?: string;
      reference?: string;
    }
  ) => {
    if (!checkoutOrder || checkoutOrder.paymentStatus === 'pagado') return;
    const orderTotal = getOrderTotalAmount(checkoutOrder);
    const orderPieces = getOrderTotalPieces(checkoutOrder);
    const now = new Date();
    const paidOrder: BakeryOrder = {
      ...checkoutOrder,
      total: orderTotal,
      deposit: orderTotal,
      collectedAmount: orderTotal,
      pendingAmount: 0,
      paymentStatus: 'pagado',
      paidDate: getTodayString(),
      paidMethod: method === 'tarjeta' ? 'mercadopago' : method,
      paidReference: extra?.authCode || extra?.reference || undefined
    };

    if (checkoutIsNew) {
      onSaveOrder(paidOrder);
      advanceSlotAfterSave(orderPieces);
    } else {
      onUpdateOrder(paidOrder);
      if (editingOrderId === paidOrder.id) {
        resetForm();
      }
    }

    // Registrar la venta en caja (SaleTicket) para Corte de Turno, Historial y Socios
    if (onSaveTicket) {
      const hourNum = now.getHours();
      const shift: 'turno1' | 'turno2' = hourNum < 15 ? 'turno1' : 'turno2';
      const paddedOrderNum = formatBaguetteOrderNumber(extractOrderNumber(paidOrder));
      const ticketFolio = `BAG-${paddedOrderNum}-${String(Date.now()).slice(-4)}`;
      const amountPaid = extra?.amountPaid !== undefined ? extra.amountPaid : orderTotal;
      const change = extra?.change !== undefined ? extra.change : Math.max(0, amountPaid - orderTotal);

      const saleTicket: SaleTicket = {
        id: `tkt_bag_${paidOrder.id}`,
        folio: ticketFolio,
        branch: getOrderBranch(paidOrder),
        timestamp: now.toISOString(),
        date: getTodayString(),
        time: now.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false }),
        items: (paidOrder.items || [])
          .filter(it => (Number(it.quantity) || 0) > 0)
          .map((it, idx) => {
            const qty = Number(it.quantity) || 0;
            const unit = Number(it.unitPrice) > 0 ? Number(it.unitPrice) : BAGUETTE_UNIT_PRICE;
            return {
              id: `${it.breadId || 'bag'}_${idx}`,
              productId: it.breadId || `bag_${idx}`,
              name: `Baguette ${it.name} (Ped #${paddedOrderNum})`,
              price: unit,
              quantity: qty,
              total: qty * unit
            };
          }),
        subtotal: orderTotal,
        discount: 0,
        total: orderTotal,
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
        cashier: 'Pedidos Baguettes',
        shift
      };
      onSaveTicket(saleTicket);
    }

    setLastSavedOrder(paidOrder);
    playCashSound();
    const paddedNum = formatBaguetteOrderNumber(extractOrderNumber(paidOrder));
    const methodLabel =
      method === 'efectivo' ? 'Efectivo' : method === 'tarjeta' ? 'Tarjeta Terminal' : 'Transferencia';
    showToast(`Pedido #${paddedNum} COBRADO ($${orderTotal.toFixed(2)} · ${methodLabel})`);

    if (autoPrintAfterPay) {
      printCustomerBaguetteTicket(paidOrder, settings);
    }

    setMpModalOpen(false);
    setCheckoutOrder(null);
    setCheckoutIsNew(false);
  };

  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    saveCurrentOrder(false);
  };

  const handleStartEdit = (order: BakeryOrder) => {
    setEditingOrderId(order.id);
    setSelectedBranch(getOrderBranch(order));
    setSelectedDate(order.deliveryDate);
    setCustomerName(order.customerName || '');
    setCustomerPhone(order.customerPhone || '');
    setSelectedHour(normalizeSlotHour(order.deliveryTime));
    setNotes(order.notes || '');
    const qtyMap: Record<string, number> = {};
    (order.items || []).forEach(it => {
      if ((Number(it.quantity) || 0) > 0 && it.name) {
        qtyMap[it.name] = Number(it.quantity);
      }
    });
    setFlavorQuantities(qtyMap);
    setFormError('');
    setCapNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCycleStatus = (order: BakeryOrder) => {
    playBeep(680, 'sine', 0.04);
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

  const handleConfirmDelete = (order: BakeryOrder) => {
    playBeep(420, 'sawtooth', 0.05);
    onDeleteOrder(order.id);
    if (editingOrderId === order.id) resetForm();
    setConfirmDeleteId(null);
    showToast(`Pedido #${formatBaguetteOrderNumber(extractOrderNumber(order))} eliminado`);
  };

  const changeDateByDays = (delta: number) => {
    playBeep(620, 'sine', 0.03);
    setSelectedDate(prev => shiftLocalDate(prev, delta));
    setHourListFilter('todos');
    setBakerHourFilter('todos');
  };

  // Pedidos filtrados para la lista del centro activo
  const filteredBranchOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchDateOrders.filter(order => {
      if (statusFilter !== 'todos' && order.deliveryStatus !== statusFilter) return false;
      if (hourListFilter !== 'todos' && normalizeSlotHour(order.deliveryTime) !== hourListFilter) {
        return false;
      }
      if (q) {
        const numStr = String(extractOrderNumber(order));
        const paddedStr = formatBaguetteOrderNumber(extractOrderNumber(order));
        const matchName = (order.customerName || '').toLowerCase().includes(q);
        const matchPhone = (order.customerPhone || '').toLowerCase().includes(q);
        const matchNum =
          numStr === q ||
          paddedStr.includes(q) ||
          `pedido ${numStr}`.includes(q) ||
          `pedido ${paddedStr}`.includes(q) ||
          `#${numStr}`.includes(q) ||
          `#${paddedStr}`.includes(q);
        const matchFlavor = (order.items || []).some(it => (it.name || '').toLowerCase().includes(q));
        if (!matchName && !matchPhone && !matchNum && !matchFlavor) return false;
      }
      return true;
    });
  }, [branchDateOrders, statusFilter, hourListFilter, searchQuery]);

  // Pedidos agrupados cronológicamente por horario para armar entregas por hora
  const filteredOrdersByHour = useMemo(() => {
    const slotMap = new Map<
      string,
      {
        hour: string;
        hourLabel: string;
        orders: BakeryOrder[];
        totalPieces: number;
        pendingCount: number;
        readyCount: number;
        deliveredCount: number;
      }
    >();

    filteredBranchOrders.forEach(order => {
      const slot = normalizeSlotHour(order.deliveryTime);
      let group = slotMap.get(slot);
      if (!group) {
        group = {
          hour: slot,
          hourLabel: formatHourLabel12(slot),
          orders: [],
          totalPieces: 0,
          pendingCount: 0,
          readyCount: 0,
          deliveredCount: 0
        };
        slotMap.set(slot, group);
      }
      group.orders.push(order);
      group.totalPieces += getOrderTotalPieces(order);
      if (order.deliveryStatus === 'entregado') group.deliveredCount += 1;
      else if (order.deliveryStatus === 'en_camino') group.readyCount += 1;
      else group.pendingCount += 1;
    });

    return Array.from(slotMap.values())
      .sort((a, b) => a.hour.localeCompare(b.hour))
      .map(group => {
        const flavorTotals = new Map<string, number>();
        group.orders.forEach(order => {
          (order.items || []).forEach(it => {
            const qty = Number(it.quantity) || 0;
            if (qty <= 0) return;
            const name = (it.name || 'Baguette').trim();
            flavorTotals.set(name, (flavorTotals.get(name) || 0) + qty);
          });
        });
        return {
          ...group,
          flavors: Array.from(flavorTotals.entries())
            .map(([name, quantity]) => ({ name, quantity }))
            .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))
        };
      });
  }, [filteredBranchOrders]);

  // Datos consolidados para el Ticket de Producción de Panaderos
  const bakerProductionData = useMemo<BakerBaguetteTicketPayload>(() => {
    const scopedOrders = dateBaguetteOrders.filter(o => {
      if (bakerTicketScope === 'branch' && getOrderBranch(o) !== selectedBranch) return false;
      if (bakerHourFilter !== 'todos' && normalizeSlotHour(o.deliveryTime) !== bakerHourFilter) {
        return false;
      }
      return true;
    });

    const flavorMap = new Map<string, number>();
    const slotMap = new Map<
      string,
      {
        hour: string;
        totalPieces: number;
        refugioPieces: number;
        zakiaPieces: number;
        ordersCount: number;
        flavors: Map<string, number>;
      }
    >();

    let totalPieces = 0;

    scopedOrders.forEach(order => {
      const slot = normalizeSlotHour(order.deliveryTime);
      const branch = getOrderBranch(order);
      if (!slotMap.has(slot)) {
        slotMap.set(slot, {
          hour: slot,
          totalPieces: 0,
          refugioPieces: 0,
          zakiaPieces: 0,
          ordersCount: 0,
          flavors: new Map<string, number>()
        });
      }
      const slotEntry = slotMap.get(slot)!;
      slotEntry.ordersCount += 1;

      (order.items || []).forEach(it => {
        const qty = Number(it.quantity) || 0;
        if (qty <= 0) return;
        const flavorName = (it.name || 'Baguette').trim();
        totalPieces += qty;
        flavorMap.set(flavorName, (flavorMap.get(flavorName) || 0) + qty);

        slotEntry.totalPieces += qty;
        if (branch === 'zakia') slotEntry.zakiaPieces += qty;
        else slotEntry.refugioPieces += qty;
        slotEntry.flavors.set(flavorName, (slotEntry.flavors.get(flavorName) || 0) + qty);
      });
    });

    const flavorTotals: BaguetteFlavorTotal[] = Array.from(flavorMap.entries())
      .map(([flavor, quantity]) => ({ flavor, quantity }))
      .sort((a, b) => b.quantity - a.quantity || a.flavor.localeCompare(b.flavor));

    const slotBreakdown: BaguetteSlotProduction[] = Array.from(slotMap.values())
      .sort((a, b) => a.hour.localeCompare(b.hour))
      .map(s => ({
        hour: s.hour,
        hourLabel: formatHourLabel12(s.hour),
        totalPieces: s.totalPieces,
        refugioPieces: s.refugioPieces,
        zakiaPieces: s.zakiaPieces,
        ordersCount: s.ordersCount,
        flavors: Array.from(s.flavors.entries())
          .map(([flavor, quantity]) => ({ flavor, quantity }))
          .sort((a, b) => b.quantity - a.quantity)
      }));

    const scopeLabel =
      bakerTicketScope === 'todas'
        ? 'EL REFUGIO + ZAKIA'
        : selectedBranch === 'zakia'
          ? 'ZAKIA'
          : 'EL REFUGIO';

    return {
      dateStr: selectedDate,
      dateFormatted: formatFriendlyDateEs(selectedDate),
      scopeLabel,
      hourFilterLabel: bakerHourFilter === 'todos' ? undefined : formatHourLabel12(bakerHourFilter),
      totalPieces,
      totalOrders: scopedOrders.length,
      flavorTotals,
      slotBreakdown
    };
  }, [dateBaguetteOrders, bakerTicketScope, selectedBranch, bakerHourFilter, selectedDate]);

  const activeHoursForBakerFilter = useMemo(() => {
    const set = new Set<string>();
    dateBaguetteOrders.forEach(o => {
      if (bakerTicketScope === 'branch' && getOrderBranch(o) !== selectedBranch) return;
      set.add(normalizeSlotHour(o.deliveryTime));
    });
    return Array.from(set).sort();
  }, [dateBaguetteOrders, bakerTicketScope, selectedBranch]);

  // Totales rápidos del día
  const daySummary = useMemo(() => {
    let refugioPieces = 0;
    let zakiaPieces = 0;
    let refugioOrders = 0;
    let zakiaOrders = 0;
    let paidAmount = 0;
    let pendingAmount = 0;
    dateBaguetteOrders.forEach(o => {
      const qty = getOrderTotalPieces(o);
      const amt = getOrderTotalAmount(o);
      const b = getOrderBranch(o);
      if (b === 'zakia') {
        zakiaPieces += qty;
        zakiaOrders += 1;
      } else {
        refugioPieces += qty;
        refugioOrders += 1;
      }
      if (b === selectedBranch) {
        if (o.paymentStatus === 'pagado') paidAmount += amt;
        else pendingAmount += amt;
      }
    });
    return {
      refugioPieces,
      zakiaPieces,
      refugioOrders,
      zakiaOrders,
      totalPieces: refugioPieces + zakiaPieces,
      totalOrders: refugioOrders + zakiaOrders,
      paidAmount,
      pendingAmount
    };
  }, [dateBaguetteOrders, selectedBranch]);

  // Acumulado sincronizado del día por HORA y por TIPO
  const accumulationMatrix = useMemo(() => {
    const scopedOrders = dateBaguetteOrders.filter(o =>
      bakerTicketScope === 'branch' ? getOrderBranch(o) === selectedBranch : true
    );

    const flavorTotalsMap = new Map<string, number>();
    const flavorByHourMap = new Map<string, Map<string, number>>();
    const hourMap = new Map<
      string,
      {
        hour: string;
        hourLabel: string;
        totalPieces: number;
        refugioPieces: number;
        zakiaPieces: number;
        ordersCount: number;
        byFlavor: Record<string, number>;
      }
    >();

    HOURLY_SLOTS.forEach(h => {
      hourMap.set(h, {
        hour: h,
        hourLabel: formatHourLabel12(h),
        totalPieces: 0,
        refugioPieces: 0,
        zakiaPieces: 0,
        ordersCount: 0,
        byFlavor: {}
      });
    });

    let grandTotalPieces = 0;
    let totalRefugioPieces = 0;
    let totalZakiaPieces = 0;

    scopedOrders.forEach(order => {
      const slot = normalizeSlotHour(order.deliveryTime);
      const branch = getOrderBranch(order);
      const row = hourMap.get(slot);
      if (!row) return;
      row.ordersCount += 1;

      (order.items || []).forEach(it => {
        const qty = Number(it.quantity) || 0;
        if (qty <= 0) return;
        const flavor = (it.name || 'Baguette').trim();
        grandTotalPieces += qty;
        row.totalPieces += qty;
        row.byFlavor[flavor] = (row.byFlavor[flavor] || 0) + qty;
        if (branch === 'zakia') {
          row.zakiaPieces += qty;
          totalZakiaPieces += qty;
        } else {
          row.refugioPieces += qty;
          totalRefugioPieces += qty;
        }

        flavorTotalsMap.set(flavor, (flavorTotalsMap.get(flavor) || 0) + qty);
        if (!flavorByHourMap.has(flavor)) {
          flavorByHourMap.set(flavor, new Map<string, number>());
        }
        const fHourMap = flavorByHourMap.get(flavor)!;
        fHourMap.set(slot, (fHourMap.get(slot) || 0) + qty);
      });
    });

    const flavorsSorted = Array.from(flavorTotalsMap.entries())
      .map(([flavor, total]) => {
        const fHours = flavorByHourMap.get(flavor) || new Map<string, number>();
        const hours = Array.from(fHours.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([hour, quantity]) => ({
            hour,
            hourLabel: formatHourLabel12(hour),
            quantity
          }));
        return { flavor, total, hours };
      })
      .sort((a, b) => b.total - a.total || a.flavor.localeCompare(b.flavor));

    const allRows = HOURLY_SLOTS.map(h => {
      const row = hourMap.get(h)!;
      const refugioRemaining = Math.max(0, BRANCH_MAX_BAGUETTES_PER_HOUR.refugio - row.refugioPieces);
      const zakiaRemaining = Math.max(0, BRANCH_MAX_BAGUETTES_PER_HOUR.zakia - row.zakiaPieces);
      const remaining = Math.max(0, branchMaxPerHour - row.totalPieces);
      const isFull =
        bakerTicketScope === 'todas'
          ? refugioRemaining <= 0 && zakiaRemaining <= 0
          : remaining <= 0;
      return {
        ...row,
        refugioRemaining,
        zakiaRemaining,
        remaining,
        isFull
      };
    });

    const activeRows = allRows.filter(r => r.totalPieces > 0);

    return {
      flavorsSorted,
      allRows,
      activeRows,
      grandTotalPieces,
      totalOrders: scopedOrders.length,
      totalRefugioPieces,
      totalZakiaPieces
    };
  }, [dateBaguetteOrders, bakerTicketScope, selectedBranch, branchMaxPerHour]);

  const openExternalLink = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const handleCopyBakerTicket = async () => {
    const text = buildBakerBaguetteText(bakerProductionData);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBakerText(true);
      showToast('Resumen para panaderos copiado al portapapeles');
      setTimeout(() => setCopiedBakerText(false), 2200);
    } catch {
      showToast('No se pudo copiar automáticamente');
    }
  };

  const handleWhatsAppBakerTicket = () => {
    const text = buildBakerBaguetteText(bakerProductionData);
    openExternalLink(`https://wa.me/?text=${encodeURIComponent(text)}`);
  };

  const handleWhatsAppCustomerTicket = (order: BakeryOrder) => {
    const orderNum = extractOrderNumber(order);
    const paddedNum = formatBaguetteOrderNumber(orderNum);
    const totalPzs = getOrderTotalPieces(order);
    const totalAmt = getOrderTotalAmount(order);
    const refugioPhone = (settings.phone || '442 816 3291').trim();
    const itemsText = (order.items || [])
      .filter(it => (Number(it.quantity) || 0) > 0)
      .map(it => {
        const qty = Number(it.quantity) || 0;
        const unit = Number(it.unitPrice) > 0 ? Number(it.unitPrice) : BAGUETTE_UNIT_PRICE;
        return `• ${qty}x ${it.name} — $${(qty * unit).toFixed(2)}`;
      })
      .join('\n');

    const statusPayLine =
      order.paymentStatus === 'pagado' ? 'Estado de pago: *PAGADO*' : 'Estado de pago: Pendiente al recoger';

    const msg = [
      `*PANADERÍA SANTA FÉ — ${getBranchDisplayName(order.branch).toUpperCase()}*`,
      `Tel. El Refugio: ${refugioPhone}`,
      `*Pedido de Baguettes #${paddedNum}*`,
      `Cliente: ${order.customerName}`,
      `Fecha de recolección: ${formatFriendlyDateEs(order.deliveryDate)}`,
      `Hora de recolección: *${formatHourLabel12(order.deliveryTime)}*`,
      `--------------------------------`,
      itemsText,
      `Total piezas: ${totalPzs} baguettes ($${BAGUETTE_UNIT_PRICE} c/u)`,
      `*TOTAL: $${totalAmt.toFixed(2)}*`,
      statusPayLine,
      order.notes ? `Nota: ${order.notes}` : '',
      `Por favor, pase a recoger su pedido a tiempo en el horario indicado (presentando el #${paddedNum}).`,
      `¡Gracias por su preferencia y felices fiestas!`
    ]
      .filter(Boolean)
      .join('\n');

    const digits = (order.customerPhone || '').replace(/\D/g, '');
    const phone = digits.length === 10 ? `52${digits}` : digits;
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    openExternalLink(url);
  };

  const activeOrderNumDisplay = editingOrderId
    ? formatBaguetteOrderNumber(
        extractOrderNumber(allBaguetteOrders.find(o => o.id === editingOrderId) || ({} as BakeryOrder))
      )
    : formatBaguetteOrderNumber(nextOrderNumber);

  const checkoutTotalAmount = checkoutOrder ? getOrderTotalAmount(checkoutOrder) : 0;
  const cashReceivedNum = parseFloat(cashReceivedInput) || 0;
  const cashChange = Math.max(0, cashReceivedNum - checkoutTotalAmount);
  const cashIsSufficient = cashReceivedNum >= checkoutTotalAmount;

  return (
    <div className="max-w-[1440px] mx-auto pb-8 space-y-3">
      {/* Notificación breve no bloqueante */}
      {toastNotice && (
        <div className="fixed top-16 right-4 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-lg border border-slate-700 text-xs font-semibold flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastNotice}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 1. BARRA SUPERIOR COMPACTA (SUCURSAL + FECHA + TOTAL DEL DÍA)          */}
      {/* ===================================================================== */}
      <section className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#D95D39]" />
            <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-none">
              Pedidos Baguettes
            </h1>
          </div>

          {/* Selector de Centro */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              id="baguettes-branch-refugio"
              onClick={() => {
                playBeep(680, 'sine', 0.03);
                setSelectedBranch('refugio');
                setHourListFilter('todos');
                setCapNotice('');
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                selectedBranch === 'refugio'
                  ? 'bg-[#D95D39] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              El Refugio ({daySummary.refugioPieces})
            </button>
            <button
              type="button"
              id="baguettes-branch-zakia"
              onClick={() => {
                playBeep(680, 'sine', 0.03);
                setSelectedBranch('zakia');
                setHourListFilter('todos');
                setCapNotice('');
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                selectedBranch === 'zakia'
                  ? 'bg-emerald-700 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Zakia ({daySummary.zakiaPieces})
            </button>
          </div>
        </div>

        {/* Selector compacto de Fecha */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
            {[
              { label: 'Hoy', val: todayStr },
              { label: 'Mañana', val: tomorrowStr },
              { label: 'Pasado', val: dayAfterStr }
            ].map(d => (
              <button
                key={d.val}
                type="button"
                onClick={() => {
                  setSelectedDate(d.val);
                  setHourListFilter('todos');
                  setBakerHourFilter('todos');
                  setCapNotice('');
                }}
                className={`px-2 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  selectedDate === d.val
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-white border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => changeDateByDays(-1)}
              className="p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
              title="Día anterior"
              aria-label="Día anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <label className="flex items-center gap-1 px-1.5 text-xs font-semibold text-slate-800">
              <Calendar className="w-3.5 h-3.5 text-[#D95D39]" />
              <input
                id="baguettes-date-picker"
                type="date"
                value={selectedDate}
                onChange={e => {
                  if (e.target.value) {
                    setSelectedDate(e.target.value);
                    setHourListFilter('todos');
                    setBakerHourFilter('todos');
                    setCapNotice('');
                  }
                }}
                className="bg-transparent outline-none font-mono text-xs font-bold text-slate-900 cursor-pointer"
              />
            </label>
            <button
              type="button"
              onClick={() => changeDateByDays(1)}
              className="p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
              title="Día siguiente"
              aria-label="Día siguiente"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="hidden xl:flex items-center gap-2 pl-2 border-l border-slate-200 text-xs tabular-nums">
            <span className="text-slate-500">
              Día: <strong className="text-slate-900">{daySummary.totalPieces} pzs</strong> ({daySummary.totalOrders})
            </span>
            <span className="text-emerald-700 font-bold">
              Cobrado: ${daySummary.paidAmount.toFixed(0)}
            </span>
          </div>
        </div>

        {/* Acceso rápido a otras fechas con pedidos */}
        {scheduledDatesSummary.length > 0 && (
          <div className="w-full pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-1 text-[11px]">
            <span className="text-slate-500 font-semibold mr-0.5">Fechas con pedidos:</span>
            {scheduledDatesSummary.map(item => (
              <button
                key={item.date}
                type="button"
                onClick={() => {
                  setSelectedDate(item.date);
                  setHourListFilter('todos');
                  setBakerHourFilter('todos');
                }}
                className={`px-2 py-0.5 rounded-md border font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                  selectedDate === item.date
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {formatShortDateEs(item.date)} · {item.pieces} pzs
              </button>
            ))}
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* 2. VISTA TIPO MOSTRADOR (UNA SOLA PANTALLA: IZQ CAPTURA / DER COBRO)  */}
      {/* ===================================================================== */}
      <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* COLUMNA IZQUIERDA (7 cols): DATOS CLIENTE + HORA CON DESCUENTO EN VIVO + FILAS DELGADAS DE SABORES */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-3 space-y-2.5">
          {/* A) Fila compacta de Cliente, Teléfono y Nota */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-5 relative">
              <User className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                id="bag-customer-name"
                type="text"
                value={customerName}
                onChange={e => {
                  setCustomerName(e.target.value);
                  setFormError('');
                }}
                placeholder="Nombre del cliente *"
                className="w-full h-9 pl-8 pr-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#D95D39] focus:ring-2 focus:ring-[#D95D39]/15 outline-none"
              />
            </div>
            <div className="sm:col-span-3 relative">
              <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                id="bag-customer-phone"
                type="tel"
                value={customerPhone}
                onChange={e => setCustomerPhone(e.target.value)}
                placeholder="Teléfono"
                className="w-full h-9 pl-8 pr-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-[#D95D39] outline-none"
              />
            </div>
            <div className="sm:col-span-4">
              <input
                type="text"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Nota (ej. doraditas, partidas...)"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#D95D39] outline-none"
              />
            </div>
          </div>

          {/* B) Hora de recolección CON DESCUENTO EN TIEMPO REAL DEL CUPO DISPONIBLE */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#D95D39]" />
                <span className="text-xs font-black uppercase tracking-wide text-slate-700">
                  Hora de recolección
                </span>
                <span className="text-[11px] text-slate-500">
                  ({getBranchDisplayName(selectedBranch)} · máx {branchMaxPerHour}/hr)
                </span>
              </div>

              {/* Medidor EN VIVO del horario seleccionado */}
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-0.5 rounded-md font-mono text-xs font-black tabular-nums border ${
                    liveSlotRemaining === 0
                      ? 'bg-rose-50 text-rose-700 border-rose-300'
                      : liveSlotRemaining <= 25
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  }`}
                >
                  {formatHourLabel12(selectedHour)}: {liveSlotRemaining} disponibles
                  {formTotalPieces > 0 && (
                    <span className="ml-1 opacity-75">(-{formTotalPieces})</span>
                  )}
                </span>
              </div>
            </div>

            {/* Barra de progreso en vivo del horno para la hora elegida */}
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  liveSlotRemaining === 0
                    ? 'bg-rose-500'
                    : liveSlotRemaining <= 25
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${liveUsedPct}%` }}
              />
            </div>

            {/* Grid compacto de horarios (8 AM - 6 PM) */}
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
              {HOURLY_SLOTS.map(hour => {
                const slot = hourlyCapacityMap[hour];
                const isSelected = selectedHour === hour;
                // En la hora seleccionada, descontamos en tiempo real las piezas cargadas en el formulario
                const shownRemaining = isSelected ? liveSlotRemaining : slot.remaining;
                const isLow = shownRemaining > 0 && shownRemaining <= 25;

                return (
                  <button
                    key={hour}
                    type="button"
                    disabled={slot.isFull && !isSelected}
                    onClick={() => {
                      playBeep(660, 'sine', 0.03);
                      setSelectedHour(hour);
                      setFormError('');
                      setCapNotice('');
                    }}
                    className={`px-2 py-1.5 rounded-lg border text-left transition-all flex flex-col justify-between ${
                      slot.isFull && !isSelected
                        ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-65'
                        : isSelected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs cursor-pointer ring-2 ring-[#D95D39]/40'
                          : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800 cursor-pointer'
                    }`}
                  >
                    <span className="text-xs font-extrabold tabular-nums leading-tight">
                      {slot.hourLabel}
                    </span>
                    <span
                      className={`text-[10.5px] font-bold font-mono tabular-nums leading-tight ${
                        shownRemaining === 0
                          ? isSelected
                            ? 'text-rose-300'
                            : 'text-rose-600'
                          : isSelected
                            ? 'text-emerald-300'
                            : isLow
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                      }`}
                    >
                      {shownRemaining === 0 ? '0 disp.' : `${shownRemaining} disp.`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Alerta de tope o exceso al cambiar de hora */}
          {(capNotice || exceedsSelectedSlot) && (
            <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>
                  {exceedsSelectedSlot
                    ? `En ${currentSlotInfo.hourLabel} solo caben ${currentSlotInfo.remaining} baguettes y tienes ${formTotalPieces} cargadas.`
                    : capNotice}
                </span>
              </div>
              {nextFittingSlot && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedHour(nextFittingSlot);
                    setFormError('');
                    setCapNotice('');
                  }}
                  className="px-2.5 py-1 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                >
                  Cambiar a {formatHourLabel12(nextFittingSlot)} ({hourlyCapacityMap[nextFittingSlot].remaining} disp.)
                </button>
              )}
            </div>
          )}

          {/* C) FILAS DELGADAS DE SABORES DE BAGUETTE (ESTILO MOSTRADOR) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-black uppercase tracking-wide text-slate-700">
                Sabores de Baguette (${BAGUETTE_UNIT_PRICE}.00 c/u)
              </span>
              <span className="text-[11px] font-mono font-bold text-slate-500 tabular-nums">
                Cupo libre en {formatHourLabel12(selectedHour)}:{' '}
                <strong className={liveSlotRemaining === 0 ? 'text-rose-600' : 'text-emerald-700'}>
                  {liveSlotRemaining} pzs
                </strong>
              </span>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
              {availableFlavors.map(flavor => {
                const qty = flavorQuantities[flavor] || 0;
                const active = qty > 0;
                const style = getFlavorStyle(flavor);
                const otherTotal = Math.max(0, formTotalPieces - qty);
                const maxThisFlavor = Math.max(0, currentSlotInfo.remaining - otherTotal);

                return (
                  <div
                    key={flavor}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 transition-colors ${
                      active ? style.activeBg : 'bg-white hover:bg-slate-50/80'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${style.dot}`} />
                      <span
                        className={`text-sm font-bold truncate ${
                          active ? 'text-slate-950' : 'text-slate-800'
                        }`}
                      >
                        {flavor}
                      </span>
                      {active && (
                        <span className="hidden sm:inline-block text-xs font-mono font-extrabold text-emerald-700 tabular-nums">
                          ${(qty * BAGUETTE_UNIT_PRICE).toFixed(0)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustFlavorQty(flavor, -1)}
                        disabled={qty === 0}
                        className="w-7 h-7 rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-30 flex items-center justify-center text-slate-800 cursor-pointer"
                        aria-label={`Restar ${flavor}`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>

                      <input
                        type="number"
                        min={0}
                        max={maxThisFlavor}
                        value={qty === 0 ? '' : qty}
                        placeholder="0"
                        onChange={e => setFlavorQty(flavor, parseInt(e.target.value || '0', 10))}
                        className="w-11 h-7 text-center font-mono tabular-nums font-black text-sm rounded-md border border-slate-300 bg-white text-slate-950 outline-none focus:border-[#D95D39]"
                        aria-label={`Cantidad de ${flavor}`}
                      />

                      <button
                        type="button"
                        onClick={() => adjustFlavorQty(flavor, 1)}
                        disabled={liveSlotRemaining <= 0}
                        className="w-7 h-7 rounded-md border border-slate-300 bg-white hover:bg-emerald-50 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-slate-900 cursor-pointer"
                        aria-label={`Sumar 1 ${flavor}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => adjustFlavorQty(flavor, 5)}
                        disabled={liveSlotRemaining <= 0}
                        className="h-7 px-1.5 rounded-md border border-slate-200 bg-white hover:bg-amber-100 disabled:opacity-35 disabled:cursor-not-allowed text-[11px] font-mono font-bold text-slate-700 cursor-pointer"
                        title={`Sumar hasta 5 de ${flavor}`}
                      >
                        +5
                      </button>

                      <button
                        type="button"
                        onClick={() => adjustFlavorQty(flavor, 10)}
                        disabled={liveSlotRemaining <= 0}
                        className="h-7 px-1.5 rounded-md border border-slate-200 bg-white hover:bg-amber-100 disabled:opacity-35 disabled:cursor-not-allowed text-[11px] font-mono font-bold text-slate-700 cursor-pointer"
                        title={`Sumar hasta 10 de ${flavor}`}
                      >
                        +10
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Agregar sabor especial en 1 fila delgada */}
            <div className="flex items-center gap-1.5 pt-1">
              <input
                type="text"
                value={newFlavorInput}
                onChange={e => setNewFlavorInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomFlavor();
                  }
                }}
                placeholder="+ Otro sabor especial (Ej. Tres Quesos, Aceituna...)"
                className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:border-[#D95D39] outline-none"
              />
              <button
                type="button"
                onClick={handleAddCustomFlavor}
                disabled={!newFlavorInput.trim()}
                className="h-8 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-xs font-bold text-slate-800 cursor-pointer whitespace-nowrap"
              >
                Agregar
              </button>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* COLUMNA DERECHA (5 cols): VISTA CLIENTE / CAJA ESTILO MOSTRADOR       */}
        {/* ===================================================================== */}
        <aside className="lg:col-span-5 bg-white rounded-2xl border-2 border-slate-900/10 shadow-sm overflow-hidden lg:sticky lg:top-16">
          {/* Cabecera estilo Mostrador */}
          <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-amber-400" />
                <span className="font-mono font-black text-base tracking-wide">
                  {editingOrderId ? `EDITANDO #${activeOrderNumDisplay}` : `PEDIDO #${activeOrderNumDisplay}`}
                </span>
              </div>
              <div className="text-[11px] text-slate-300 tabular-nums">
                {getBranchDisplayName(selectedBranch)} · {formatShortDateEs(selectedDate)} ·{' '}
                <strong className="text-amber-300 font-mono">{formatHourLabel12(selectedHour)}</strong>
              </div>
            </div>

            <div className="text-right">
              <div
                className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-black tabular-nums ${
                  liveSlotRemaining === 0
                    ? 'bg-rose-600 text-white'
                    : liveSlotRemaining <= 25
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-emerald-500 text-slate-950'
                }`}
              >
                {liveSlotRemaining} disp.
              </div>
              {editingOrderId && (
                <button
                  type="button"
                  onClick={() => resetForm()}
                  className="text-[10px] text-slate-300 hover:text-white underline mt-0.5 cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
          </div>

          {/* Cuerpo: Resumen claro del pedido para que el cliente lo vea de un vistazo */}
          <div className="p-3.5 space-y-3">
            {/* Datos cliente visibles */}
            <div className="flex items-center justify-between text-xs pb-2 border-b border-dashed border-slate-200">
              <div className="truncate">
                <span className="text-slate-500">Cliente: </span>
                <strong className="text-slate-900 text-sm">
                  {customerName.trim() || 'Escribe el nombre del cliente'}
                </strong>
              </div>
              {customerPhone.trim() && (
                <span className="font-mono text-slate-500 shrink-0 ml-2">{customerPhone.trim()}</span>
              )}
            </div>

            {/* Lista delgada de baguettes seleccionadas */}
            {selectedFlavorEntries.length === 0 ? (
              <div className="py-5 text-center rounded-xl bg-[#FAF8F6] border border-dashed border-slate-200">
                <p className="text-xs font-bold text-slate-600">
                  Elige los sabores a la izquierda
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Las cantidades se descuentan en vivo del cupo de {formatHourLabel12(selectedHour)}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[210px] overflow-y-auto pr-0.5">
                {selectedFlavorEntries.map(([flavor, qty]) => (
                  <div
                    key={flavor}
                    className="py-1.5 flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-md bg-slate-900 text-white font-mono text-xs font-black tabular-nums">
                        {qty}
                      </span>
                      <span className="font-bold text-slate-900 truncate">{flavor}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        ${(qty * BAGUETTE_UNIT_PRICE).toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFlavorQty(flavor, 0)}
                        className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title={`Quitar ${flavor}`}
                        aria-label={`Quitar ${flavor}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Total grande estilo Mostrador */}
            <div className="rounded-xl bg-[#FAF8F6] border border-slate-200 px-3.5 py-2.5 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Total Pedido
                </div>
                <div className="text-xs font-mono font-bold text-slate-700 tabular-nums">
                  {formTotalPieces} {formTotalPieces === 1 ? 'baguette' : 'baguettes'} × ${BAGUETTE_UNIT_PRICE}
                </div>
              </div>
              <div className="font-mono font-black text-3xl text-slate-950 tabular-nums tracking-tight">
                ${formTotalAmount.toFixed(2)}
              </div>
            </div>

            {formError && (
              <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {formError}
              </p>
            )}

            {/* Botones principales de acción: COBRAR AQUÍ MISMO + GUARDAR E IMPRIMIR + SOLO GUARDAR */}
            <div className="space-y-2">
              <button
                id="bag-charge-now-btn"
                type="button"
                disabled={exceedsSelectedSlot || formTotalPieces === 0}
                onClick={handleStartCheckoutFromForm}
                className="w-full h-12 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-base font-black shadow-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                <Banknote className="w-5 h-5" />
                <span>
                  {editingOrderId
                    ? `Cobrar Pedido #${activeOrderNumDisplay} · $${formTotalAmount.toFixed(2)}`
                    : `Cobrar Ahora · $${formTotalAmount.toFixed(2)}`}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  id="bag-save-and-print-btn"
                  type="button"
                  disabled={exceedsSelectedSlot || formTotalPieces === 0}
                  onClick={() => saveCurrentOrder(true)}
                  className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Guardar e Imprimir</span>
                </button>

                <button
                  id="bag-save-order-btn"
                  type="submit"
                  disabled={exceedsSelectedSlot || formTotalPieces === 0}
                  className="h-10 px-3 rounded-xl bg-[#D95D39] hover:bg-[#c44e2c] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Solo Guardar (Pendiente)
                </button>
              </div>
            </div>

            {/* Banner compacto del último pedido guardado/cobrado para reimprimir o mandar WhatsApp */}
            {lastSavedOrder && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-emerald-950">
                  <span className="truncate">
                    <strong className="font-mono">
                      #{formatBaguetteOrderNumber(extractOrderNumber(lastSavedOrder))}
                    </strong>{' '}
                    · <strong>{lastSavedOrder.customerName}</strong> ·{' '}
                    {formatHourLabel12(lastSavedOrder.deliveryTime)}
                    {lastSavedOrder.paymentStatus === 'pagado' && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black">
                        PAGADO
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLastSavedOrder(null)}
                    className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
                    aria-label="Cerrar"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => printCustomerBaguetteTicket(lastSavedOrder, settings)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3 h-3" />
                    <span>Reimprimir Ticket</span>
                  </button>
                  {lastSavedOrder.paymentStatus !== 'pagado' && (
                    <button
                      type="button"
                      onClick={() => handleStartCheckoutExisting(lastSavedOrder)}
                      className="py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Banknote className="w-3 h-3" />
                      <span>Cobrar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleWhatsAppCustomerTicket(lastSavedOrder)}
                    className="py-1.5 px-2.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MessageCircle className="w-3 h-3" />
                    <span>WhatsApp</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </form>

      {/* ===================================================================== */}
      {/* 3. ACUMULADO POR HORA Y TOTAL DEL DÍA (FILAS DELGADAS + PANADEROS)    */}
      {/* ===================================================================== */}
      <section className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div>
            <h2 className="text-base font-black text-slate-900 tracking-tight">
              Acumulado por Hora y Total del Día
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              {formatFriendlyDateEs(selectedDate)} · Total:{' '}
              <strong className="text-slate-900">{accumulationMatrix.grandTotalPieces} baguettes</strong> (
              {accumulationMatrix.totalOrders} {accumulationMatrix.totalOrders === 1 ? 'pedido' : 'pedidos'})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => {
                  setBakerTicketScope('branch');
                  setBakerHourFilter('todos');
                }}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  bakerTicketScope === 'branch'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Solo {getBranchDisplayName(selectedBranch)}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBakerTicketScope('todas');
                  setBakerHourFilter('todos');
                }}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  bakerTicketScope === 'todas'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ambas Sucursales
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAllHoursInMatrix(v => !v)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
            >
              {showAllHoursInMatrix ? 'Solo horas con pedidos' : 'Todas las horas (8 AM - 6 PM)'}
            </button>
          </div>
        </div>

        {/* Tabla compacta Hora × Tipo de Sabor */}
        {accumulationMatrix.grandTotalPieces === 0 && !showAllHoursInMatrix ? (
          <div className="rounded-xl border border-slate-200 bg-[#FAF8F6] p-4 text-center text-xs text-slate-500">
            Aún no hay baguettes guardadas para esta fecha. Al cobrar o guardar un pedido arriba aparecerá al instante en el acumulado por hora y del día.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-1.5 px-2.5 font-bold whitespace-nowrap">Hora</th>
                  {(accumulationMatrix.flavorsSorted.length > 0
                    ? accumulationMatrix.flavorsSorted.map(f => f.flavor)
                    : DEFAULT_BAGUETTE_FLAVORS.map(f => f.name)
                  ).map(flavor => (
                    <th key={flavor} className="py-1.5 px-2.5 font-bold text-right whitespace-nowrap">
                      {flavor}
                    </th>
                  ))}
                  <th className="py-1.5 px-2.5 font-bold text-right whitespace-nowrap text-slate-900 bg-slate-100/70">
                    Total Hora
                  </th>
                  <th className="py-1.5 px-2.5 font-bold text-right whitespace-nowrap">
                    {bakerTicketScope === 'branch' ? `Cupo (/${branchMaxPerHour})` : 'Cupo (Indep.)'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(showAllHoursInMatrix ? accumulationMatrix.allRows : accumulationMatrix.activeRows).map(row => {
                  const flavorsCols =
                    accumulationMatrix.flavorsSorted.length > 0
                      ? accumulationMatrix.flavorsSorted.map(f => f.flavor)
                      : DEFAULT_BAGUETTE_FLAVORS.map(f => f.name);
                  const isLow =
                    bakerTicketScope === 'todas'
                      ? row.refugioRemaining <= 30 || row.zakiaRemaining <= 25
                      : !row.isFull && row.remaining <= 30;
                  return (
                    <tr
                      key={row.hour}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        row.totalPieces === 0 ? 'text-slate-400' : 'text-slate-800'
                      }`}
                    >
                      <td className="py-1.5 px-2.5 font-mono font-bold whitespace-nowrap text-slate-900">
                        {row.hourLabel}
                        {bakerTicketScope === 'todas' && (row.refugioPieces > 0 || row.zakiaPieces > 0) && (
                          <span className="ml-1.5 font-sans text-[10px] font-normal text-slate-500">
                            (Ref:{row.refugioPieces} · Zak:{row.zakiaPieces})
                          </span>
                        )}
                      </td>
                      {flavorsCols.map(flavor => {
                        const q = row.byFlavor[flavor] || 0;
                        return (
                          <td
                            key={`${row.hour}_${flavor}`}
                            className={`py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                              q > 0 ? 'font-bold text-slate-900' : 'text-slate-300'
                            }`}
                          >
                            {q > 0 ? q : '—'}
                          </td>
                        );
                      })}
                      <td className="py-1.5 px-2.5 text-right font-mono font-black tabular-nums whitespace-nowrap text-slate-950 bg-slate-50/80">
                        {row.totalPieces}
                      </td>
                      <td
                        className={`py-1.5 px-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                          row.isFull
                            ? 'text-rose-600'
                            : isLow
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {bakerTicketScope === 'todas'
                          ? `Ref ${row.refugioRemaining} · Zak ${row.zakiaRemaining}`
                          : row.isFull
                            ? 'Lleno'
                            : `${row.remaining} libres`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {accumulationMatrix.grandTotalPieces > 0 && (
                <tfoot>
                  <tr className="bg-slate-900 text-white border-t-2 border-slate-900">
                    <td className="py-2 px-2.5 font-bold whitespace-nowrap">TOTAL DEL DÍA</td>
                    {accumulationMatrix.flavorsSorted.map(f => (
                      <td
                        key={`total_${f.flavor}`}
                        className="py-2 px-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap"
                      >
                        {f.total}
                      </td>
                    ))}
                    <td className="py-2 px-2.5 text-right font-mono font-black text-sm tabular-nums whitespace-nowrap text-amber-300">
                      {accumulationMatrix.grandTotalPieces}
                    </td>
                    <td className="py-2 px-2.5 text-right text-[11px] text-slate-300 whitespace-nowrap tabular-nums">
                      {accumulationMatrix.totalOrders}{' '}
                      {accumulationMatrix.totalOrders === 1 ? 'pedido' : 'pedidos'}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {/* Total por Tipo + Ticket Panaderos (compactos lado a lado) */}
        <div className="pt-2 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-bold text-slate-900">Acumulado Total del Día por Tipo</h3>
              <span className="font-mono font-black text-base text-[#D95D39] tabular-nums">
                {accumulationMatrix.grandTotalPieces} baguettes
              </span>
            </div>

            {accumulationMatrix.flavorsSorted.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-[#FAF8F6] p-4 text-center text-xs text-slate-500">
                Sin totales acumulados todavía para esta fecha.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {accumulationMatrix.flavorsSorted.map(item => (
                  <div
                    key={item.flavor}
                    className="px-3 py-1.5 bg-white flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-bold text-slate-900">{item.flavor}</span>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {item.hours.map((h, idx) => (
                          <span key={`${item.flavor}_${h.hour}`}>
                            {idx > 0 && <span className="mx-1 text-slate-300">·</span>}
                            <span className="font-mono">{h.hourLabel}:</span>{' '}
                            <strong className="font-mono text-slate-800">{h.quantity}</strong>
                          </span>
                        ))}
                      </span>
                    </div>
                    <div className="font-mono font-black text-base text-slate-950 tabular-nums shrink-0">
                      {item.total} <span className="text-[11px] font-semibold text-slate-500">pzs</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Ticket Panaderos */}
          <div className="lg:col-span-5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Ticket para Panaderos (Por Horario)</h3>
              {activeHoursForBakerFilter.length > 1 && (
                <select
                  value={bakerHourFilter}
                  onChange={e => setBakerHourFilter(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none cursor-pointer"
                  aria-label="Filtrar ticket panadero por horario"
                >
                  <option value="todos">Todo el día (ticket largo)</option>
                  {activeHoursForBakerFilter.map(h => (
                    <option key={h} value={h}>
                      Solo {formatHourLabel12(h)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="rounded-xl bg-[#FAF8F6] border border-slate-200 p-3 font-mono text-slate-900 space-y-2.5 max-h-[340px] overflow-y-auto">
              <div className="flex items-center justify-between text-[11px] pb-1.5 border-b border-dashed border-slate-300">
                <span className="font-black">HORNEADO · {bakerProductionData.scopeLabel}</span>
                <span className="font-bold text-[#D95D39]">
                  {bakerProductionData.totalPieces} bag. ({bakerProductionData.totalOrders} ped.)
                </span>
              </div>

              {bakerProductionData.totalPieces === 0 ? (
                <div className="py-2 text-center font-sans text-xs text-slate-500">
                  Sin baguettes programadas.
                </div>
              ) : (
                <>
                  {/* Desglose por hora (igual que el ticket impreso) */}
                  <div className="space-y-2">
                    {bakerProductionData.slotBreakdown.map(slot => (
                      <div
                        key={slot.hour}
                        className="rounded-lg border border-slate-300 bg-white overflow-hidden"
                      >
                        <div className="bg-slate-900 text-white px-2.5 py-1 flex items-center justify-between text-xs font-black">
                          <span>{slot.hourLabel}</span>
                          <span className="text-amber-300 tabular-nums">{slot.totalPieces} bag.</span>
                        </div>
                        <div className="px-2.5 py-1 divide-y divide-dotted divide-slate-200">
                          {slot.flavors.map(fl => (
                            <div
                              key={`${slot.hour}_${fl.flavor}`}
                              className="py-0.5 flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span className="font-sans font-semibold text-slate-800">{fl.flavor}</span>
                              <span className="font-black tabular-nums text-slate-950">{fl.quantity}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Gran total por sabor y total general al final */}
                  <div className="pt-2 border-t-2 border-dashed border-slate-400 space-y-1">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                      Gran Total por Sabor
                    </div>
                    <div className="divide-y divide-dotted divide-slate-300">
                      {bakerProductionData.flavorTotals.map(item => (
                        <div
                          key={item.flavor}
                          className="py-0.5 flex items-baseline justify-between gap-2 text-xs"
                        >
                          <span className="font-sans font-semibold text-slate-800">{item.flavor}</span>
                          <span className="font-black tabular-nums text-slate-950">{item.quantity}</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-1.5 pt-1.5 border-t-2 border-slate-900 flex items-baseline justify-between text-sm font-black">
                      <span>GRAN TOTAL:</span>
                      <span className="text-[#D95D39] tabular-nums">
                        {bakerProductionData.totalPieces} BAGUETTES
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                id="bag-print-baker-ticket-btn"
                type="button"
                disabled={bakerProductionData.totalPieces === 0}
                onClick={() => printBakerBaguetteTicket(bakerProductionData, settings)}
                className="flex-1 h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir Ticket Panaderos</span>
              </button>
              <button
                type="button"
                disabled={bakerProductionData.totalPieces === 0}
                onClick={handleCopyBakerTicket}
                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
              >
                {copiedBakerText ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedBakerText ? 'Copiado' : 'Copiar'}</span>
              </button>
              <button
                type="button"
                disabled={bakerProductionData.totalPieces === 0}
                onClick={handleWhatsAppBakerTicket}
                className="h-9 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-xs font-semibold text-emerald-800 flex items-center gap-1 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 4. LISTA COMPACTA DE PEDIDOS DEL DÍA CON BOTÓN DE COBRO DIRECTO       */}
      {/* ===================================================================== */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="text-base font-black text-slate-900">
              Pedidos de {getBranchDisplayName(selectedBranch)} por Horario
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {branchDateOrders.length} {branchDateOrders.length === 1 ? 'pedido' : 'pedidos'} ·{' '}
              {selectedBranch === 'zakia' ? daySummary.zakiaPieces : daySummary.refugioPieces} pzs
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar cliente o #..."
                className="pl-7 pr-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-800 w-36 sm:w-44 outline-none focus:border-[#D95D39]"
              />
            </div>

            <select
              value={hourListFilter}
              onChange={e => setHourListFilter(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none cursor-pointer"
              aria-label="Filtrar pedidos por horario"
            >
              <option value="todos">Todas las horas</option>
              {HOURLY_SLOTS.map(h => (
                <option key={h} value={h}>
                  {formatHourLabel12(h)}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-[11px]">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'pendiente', label: 'Pend.' },
                  { id: 'en_camino', label: 'Listos' },
                  { id: 'entregado', label: 'Entreg.' }
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredOrdersByHour.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <p className="text-sm font-semibold text-slate-700">
              {branchDateOrders.length === 0
                ? `Aún no hay pedidos de baguettes en ${getBranchDisplayName(selectedBranch)} para esta fecha.`
                : 'Ningún pedido coincide con los filtros seleccionados.'}
            </p>
            <p className="text-xs text-slate-500">
              Registra el primer pedido arriba y se acomodará automáticamente en su bloque de horario.
            </p>
          </div>
        ) : (
          <div className="divide-y-2 divide-slate-200">
            {filteredOrdersByHour.map(hourGroup => (
              <div key={hourGroup.hour} className="bg-white">
                {/* Encabezado del bloque de horario para armar pedidos por hora */}
                <div className="px-3.5 py-2 bg-[#FAF8F6] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-amber-300 font-mono text-xs sm:text-sm font-black tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                      <span>{hourGroup.hourLabel}</span>
                    </span>
                    <span className="text-xs font-black text-slate-900 tabular-nums">
                      {hourGroup.orders.length}{' '}
                      {hourGroup.orders.length === 1 ? 'pedido' : 'pedidos'} · {hourGroup.totalPieces}{' '}
                      {hourGroup.totalPieces === 1 ? 'baguette' : 'baguettes'}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                      {hourGroup.pendingCount > 0 && (
                        <span className="text-slate-700">{hourGroup.pendingCount} pend.</span>
                      )}
                      {hourGroup.readyCount > 0 && (
                        <span className="text-amber-700">
                          {hourGroup.pendingCount > 0 ? ' · ' : ''}
                          {hourGroup.readyCount} {hourGroup.readyCount === 1 ? 'listo' : 'listos'}
                        </span>
                      )}
                      {hourGroup.deliveredCount > 0 && (
                        <span className="text-emerald-700">
                          {hourGroup.pendingCount > 0 || hourGroup.readyCount > 0 ? ' · ' : ''}
                          {hourGroup.deliveredCount} entreg.
                        </span>
                      )}
                    </span>
                  </div>

                  {/* Resumen rápido de sabores de esta hora para el armado */}
                  {hourGroup.flavors.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
                      {hourGroup.flavors.map((fl, idx) => (
                        <span key={`${hourGroup.hour}_${fl.name}`}>
                          {idx > 0 && <span className="mr-2 text-slate-300">·</span>}
                          <strong className="font-mono font-black text-slate-900">{fl.quantity}</strong>{' '}
                          {fl.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Pedidos de este horario */}
                <div className="divide-y divide-slate-100">
                  {hourGroup.orders.map(order => {
                    const orderNum = extractOrderNumber(order);
                    const paddedOrderNum = formatBaguetteOrderNumber(orderNum);
                    const totalPzs = getOrderTotalPieces(order);
                    const totalAmt = getOrderTotalAmount(order);
                    const isPaid = order.paymentStatus === 'pagado';
                    const paidMethodShort =
                      order.paidMethod === 'tarjeta' || order.paidMethod === 'mercadopago'
                        ? 'Tarjeta'
                        : order.paidMethod === 'transferencia'
                          ? 'Transf.'
                          : 'Efectivo';

                    const statusLabel =
                      order.deliveryStatus === 'entregado'
                        ? 'Entregado'
                        : order.deliveryStatus === 'en_camino'
                          ? 'Listo'
                          : 'Pendiente';
                    const statusColor =
                      order.deliveryStatus === 'entregado'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                        : order.deliveryStatus === 'en_camino'
                          ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100';

                    return (
                      <div
                        key={order.id}
                        className="px-3.5 py-2 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs sm:text-sm">
                            <span className="font-mono tabular-nums text-xs font-black text-slate-900 bg-amber-100/80 border border-amber-200 px-1.5 py-0.5 rounded">
                              {formatHourLabel12(order.deliveryTime)}
                            </span>
                            <span className="font-bold text-slate-900 truncate">{order.customerName}</span>
                            <span className="font-mono tabular-nums text-xs font-bold text-[#D95D39]">
                              #{paddedOrderNum}
                            </span>
                            <span className="text-xs text-slate-600 tabular-nums">
                              {(order.items || [])
                                .filter(it => (Number(it.quantity) || 0) > 0)
                                .map((it, idx) => (
                                  <span key={`${order.id}_${it.name}_${idx}`}>
                                    {idx > 0 && <span className="mx-1 text-slate-300">·</span>}
                                    <strong className="text-slate-900">{it.quantity}</strong> {it.name}
                                  </span>
                                ))}
                            </span>
                            <span className="font-mono font-black text-slate-900 tabular-nums">
                              ({totalPzs} pzs · ${totalAmt.toFixed(0)})
                            </span>
                          </div>
                          {order.notes && (
                            <p className="text-[11px] text-slate-500 italic mt-0.5">Nota: {order.notes}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {isPaid ? (
                            <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-black inline-flex items-center gap-1 whitespace-nowrap">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Pagado · {paidMethodShort}</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleStartCheckoutExisting(order)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shadow-2xs"
                              title={`Cobrar Pedido #${paddedOrderNum}`}
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              <span>Cobrar ${totalAmt.toFixed(0)}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleCycleStatus(order)}
                            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${statusColor}`}
                            title="Cambiar estado (Pendiente → Listo → Entregado)"
                          >
                            {statusLabel}
                          </button>

                          <button
                            type="button"
                            onClick={() => printCustomerBaguetteTicket(order, settings)}
                            className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            title={`Imprimir ticket cliente Pedido #${paddedOrderNum}`}
                          >
                            <Printer className="w-3 h-3" />
                            <span>Ticket</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleWhatsAppCustomerTicket(order)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 text-emerald-700 cursor-pointer"
                            title={`Enviar WhatsApp a ${order.customerName}`}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleStartEdit(order)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                            title={`Editar Pedido #${paddedOrderNum}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          {confirmDeleteId === order.id ? (
                            <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-0.5">
                              <button
                                type="button"
                                onClick={() => handleConfirmDelete(order)}
                                className="text-[11px] font-bold text-rose-700 hover:text-rose-900 cursor-pointer"
                              >
                                Eliminar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                aria-label="Cancelar"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(order.id)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-700 cursor-pointer"
                              title={`Eliminar Pedido #${paddedOrderNum}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* 5. MODAL DE COBRO DIRECTO DESDE PEDIDOS BAGUETTES                     */}
      {/* ===================================================================== */}
      {checkoutOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            {/* Header */}
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
              <div>
                <div className="text-xs text-amber-300 font-bold uppercase tracking-wider">
                  Cobrar Pedido Baguettes
                </div>
                <div className="font-mono font-black text-lg leading-tight">
                  Pedido #{formatBaguetteOrderNumber(extractOrderNumber(checkoutOrder))} ·{' '}
                  {checkoutOrder.customerName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCheckoutOrder(null);
                  setCheckoutIsNew(false);
                }}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                aria-label="Cerrar cobro"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {/* Resumen compacto del pedido */}
              <div className="rounded-xl bg-[#FAF8F6] border border-slate-200 p-3 flex items-center justify-between">
                <div className="text-xs text-slate-600">
                  <div className="font-bold text-slate-900">
                    {getOrderTotalPieces(checkoutOrder)} baguettes ·{' '}
                    {formatHourLabel12(checkoutOrder.deliveryTime)}
                  </div>
                  <div className="mt-0.5 truncate max-w-[210px]">
                    {(checkoutOrder.items || [])
                      .filter(i => (Number(i.quantity) || 0) > 0)
                      .map(i => `${i.quantity} ${i.name}`)
                      .join(', ')}
                  </div>
                </div>
                <div className="font-mono font-black text-2xl text-slate-950 tabular-nums">
                  ${checkoutTotalAmount.toFixed(2)}
                </div>
              </div>

              {/* Selector de método de pago */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playBeep(680, 'sine', 0.03);
                    setCheckoutMethod('efectivo');
                    setCashReceivedInput(String(checkoutTotalAmount));
                  }}
                  className={`py-2.5 px-2 rounded-xl border-2 text-xs font-black flex flex-col items-center gap-1 cursor-pointer transition-all ${
                    checkoutMethod === 'efectivo'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Banknote className="w-5 h-5" />
                  <span>Efectivo</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playBeep(680, 'sine', 0.03);
                    setCheckoutMethod('tarjeta');
                  }}
                  className={`py-2.5 px-2 rounded-xl border-2 text-xs font-black flex flex-col items-center gap-1 cursor-pointer transition-all ${
                    checkoutMethod === 'tarjeta'
                      ? 'border-sky-600 bg-sky-50 text-sky-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <CreditCard className="w-5 h-5" />
                  <span>Tarjeta</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playBeep(680, 'sine', 0.03);
                    setCheckoutMethod('transferencia');
                  }}
                  className={`py-2.5 px-2 rounded-xl border-2 text-xs font-black flex flex-col items-center gap-1 cursor-pointer transition-all ${
                    checkoutMethod === 'transferencia'
                      ? 'border-violet-600 bg-violet-50 text-violet-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Building2 className="w-5 h-5" />
                  <span>Transferencia</span>
                </button>
              </div>

              {/* Contenido según método */}
              {checkoutMethod === 'efectivo' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Efectivo recibido
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={cashReceivedInput}
                      onChange={e => setCashReceivedInput(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-mono font-black text-xl text-slate-950 focus:border-emerald-600 outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[checkoutTotalAmount, 100, 200, 500, 1000]
                      .filter((v, idx, arr) => v >= checkoutTotalAmount && arr.indexOf(v) === idx)
                      .slice(0, 5)
                      .map(bill => (
                        <button
                          key={bill}
                          type="button"
                          onClick={() => setCashReceivedInput(String(bill))}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 font-mono text-xs font-bold text-slate-800 cursor-pointer"
                        >
                          {bill === checkoutTotalAmount ? 'Exacto' : `$${bill}`}
                        </button>
                      ))}
                  </div>

                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-900">Cambio a devolver:</span>
                    <span className="font-mono font-black text-xl text-emerald-800 tabular-nums">
                      ${cashChange.toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

              {checkoutMethod === 'tarjeta' && (
                <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-xs text-sky-950 space-y-1">
                  <div className="font-bold">
                    Terminal Mercado Pago Point · {getBranchDisplayName(getOrderBranch(checkoutOrder))}
                  </div>
                  <p className="text-sky-800">
                    Al presionar el botón de abajo se enviará el cobro de{' '}
                    <strong className="font-mono">${checkoutTotalAmount.toFixed(2)}</strong> directamente a la terminal física.
                  </p>
                </div>
              )}

              {checkoutMethod === 'transferencia' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Referencia / Folio de transferencia (opcional)
                  </label>
                  <input
                    type="text"
                    value={transferRefInput}
                    onChange={e => setTransferRefInput(e.target.value)}
                    placeholder="Ej. SPEI 123456"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-mono text-slate-900 focus:border-violet-600 outline-none"
                  />
                </div>
              )}

              {/* Checkbox imprimir ticket al cobrar */}
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoPrintAfterPay}
                  onChange={e => setAutoPrintAfterPay(e.target.checked)}
                  className="w-4 h-4 rounded accent-slate-900"
                />
                <span>Imprimir ticket del cliente al confirmar cobro</span>
              </label>

              {/* Botón final de cobro */}
              {checkoutMethod === 'tarjeta' ? (
                <button
                  type="button"
                  onClick={() => setMpModalOpen(true)}
                  className="w-full h-12 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm sm:text-base font-black flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  <CreditCard className="w-5 h-5" />
                  <span>Enviar a Terminal (${checkoutTotalAmount.toFixed(2)})</span>
                </button>
              ) : checkoutMethod === 'efectivo' ? (
                <button
                  type="button"
                  disabled={!cashIsSufficient}
                  onClick={() =>
                    completeOrderPayment('efectivo', {
                      amountPaid: cashReceivedNum,
                      change: cashChange
                    })
                  }
                  className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm sm:text-base font-black flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  <span>Confirmar Cobro en Efectivo</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    completeOrderPayment('transferencia', {
                      amountPaid: checkoutTotalAmount,
                      change: 0,
                      reference: transferRefInput.trim() || undefined
                    })
                  }
                  className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm sm:text-base font-black flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  <span>Confirmar Transferencia (${checkoutTotalAmount.toFixed(2)})</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Terminal Física Mercado Pago Point (integrado al cobro de Baguettes) */}
      {checkoutOrder && (
        <MercadoPagoPaymentModal
          isOpen={mpModalOpen}
          amount={checkoutTotalAmount}
          folio={`BAG-${formatBaguetteOrderNumber(extractOrderNumber(checkoutOrder))}`}
          customerName={checkoutOrder.customerName}
          branch={getOrderBranch(checkoutOrder)}
          onClose={() => setMpModalOpen(false)}
          onPaymentApproved={details => {
            completeOrderPayment('tarjeta', {
              amountPaid: checkoutTotalAmount,
              change: 0,
              authCode: details.authCode,
              last4: details.last4,
              reference: details.reference
            });
          }}
        />
      )}
    </div>
  );
};
