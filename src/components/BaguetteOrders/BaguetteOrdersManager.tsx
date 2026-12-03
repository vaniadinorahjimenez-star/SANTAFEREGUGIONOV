import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Printer,
  Search,
  Trash2,
  User,
  X
} from 'lucide-react';
import { BakeryOrder, BranchId, OrderItem, Settings } from '../../types';
import { getTodayString, getTomorrowString, shiftLocalDate } from '../../utils/storage';
import { playBeep, playCashSound } from '../../utils/audio';
import {
  BaguetteFlavorTotal,
  BaguetteSlotProduction,
  BakerBaguetteTicketPayload,
  buildBakerBaguetteText,
  formatHourLabel12,
  getBranchDisplayName,
  printBakerBaguetteTicket,
  printCustomerBaguetteTicket
} from '../../utils/baguetteTicketPrinter';

interface BaguetteOrdersManagerProps {
  orders: BakeryOrder[];
  activeBranch: BranchId;
  settings: Settings;
  onSaveOrder: (order: BakeryOrder) => void;
  onUpdateOrder: (order: BakeryOrder) => void;
  onDeleteOrder: (orderId: string) => void;
}

const MAX_BAGUETTES_PER_HOUR = 120;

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
  '18:00',
  '19:00',
  '20:00'
];

const DEFAULT_BAGUETTE_FLAVORS: Array<{ id: string; name: string }> = [
  { id: 'bag_hierbas', name: 'Hierbas Finas' },
  { id: 'bag_chile', name: 'Ajo con Chile' },
  { id: 'bag_ajo', name: 'Ajo' },
  { id: 'bag_parmesano', name: 'Parmesano' },
  { id: 'bag_natural', name: 'Natural' },
  { id: 'bag_ajonjoli', name: 'Ajonjolí' }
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
  const h = Math.max(8, Math.min(20, parseInt(match[1], 10)));
  return `${String(h).padStart(2, '0')}:00`;
}

function getOrderBranch(order: BakeryOrder): BranchId {
  return order.branch === 'zakia' ? 'zakia' : 'refugio';
}

function getOrderTotalPieces(order: BakeryOrder): number {
  return (order.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
}

function extractOrderNumber(order: BakeryOrder): number {
  if (typeof order.baguetteOrderNumber === 'number' && order.baguetteOrderNumber > 0) {
    return order.baguetteOrderNumber;
  }
  const m = (order.folio || '').match(/(\d+)$/);
  return m ? parseInt(m[1], 10) || 1 : 1;
}

export const BaguetteOrdersManager: React.FC<BaguetteOrdersManagerProps> = ({
  orders,
  activeBranch,
  settings,
  onSaveOrder,
  onUpdateOrder,
  onDeleteOrder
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

  // Alcance del límite de 120 baguettes/hora: horno compartido (ambas) o por sucursal
  const [capacityScope, setCapacityScope] = useState<'global' | 'branch'>('global');

  // Alcance del Ticket de Panaderos: solo sucursal activa o consolidado (Refugio + Zakia)
  const [bakerTicketScope, setBakerTicketScope] = useState<'branch' | 'todas'>('todas');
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
  const [toastNotice, setToastNotice] = useState<string>('');
  const [copiedBakerText, setCopiedBakerText] = useState<boolean>(false);

  // Filtros de la lista de pedidos
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'pendiente' | 'en_camino' | 'entregado'>('todos');
  const [hourListFilter, setHourListFilter] = useState<string>('todos');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastNotice(msg);
    setTimeout(() => setToastNotice(''), 3200);
  };

  // Todos los pedidos de baguettes registrados
  const allBaguetteOrders = useMemo(() => {
    return orders.filter(isBaguetteOrder);
  }, [orders]);

  // Pedidos de la fecha seleccionada (todas las sucursales)
  const dateBaguetteOrders = useMemo(() => {
    return allBaguetteOrders.filter(o => o.deliveryDate === selectedDate);
  }, [allBaguetteOrders, selectedDate]);

  // Pedidos de la fecha y sucursal seleccionada
  const branchDateOrders = useMemo(() => {
    return dateBaguetteOrders
      .filter(o => getOrderBranch(o) === selectedBranch)
      .sort((a, b) => extractOrderNumber(a) - extractOrderNumber(b));
  }, [dateBaguetteOrders, selectedBranch]);

  // Próximas fechas que ya tienen pedidos de baguettes (acceso rápido)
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
      .slice(0, 8);
  }, [allBaguetteOrders, todayStr]);

  // Siguiente número de pedido automático empezando en 1 por sucursal y fecha
  const nextOrderNumber = useMemo(() => {
    if (branchDateOrders.length === 0) return 1;
    const maxNum = branchDateOrders.reduce((max, o) => Math.max(max, extractOrderNumber(o)), 0);
    return maxNum + 1;
  }, [branchDateOrders]);

  // Lista completa de sabores visibles en el formulario (default + personalizados + los usados ese día)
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

  // Cálculo de ocupación por horario (máx 120 baguettes/hora)
  // Si estamos editando un pedido, excluimos sus piezas actuales para validar correctamente el espacio real.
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
        remaining: MAX_BAGUETTES_PER_HOUR,
        ordersCount: 0,
        isFull: false
      };
    });

    dateBaguetteOrders.forEach(order => {
      if (editingOrderId && order.id === editingOrderId) return;
      const branch = getOrderBranch(order);
      if (capacityScope === 'branch' && branch !== selectedBranch) return;

      const slot = normalizeSlotHour(order.deliveryTime);
      const qty = getOrderTotalPieces(order);
      if (!map[slot]) return;

      map[slot].used += qty;
      map[slot].ordersCount += 1;
      if (branch === 'zakia') map[slot].zakiaUsed += qty;
      else map[slot].refugioUsed += qty;
    });

    HOURLY_SLOTS.forEach(h => {
      map[h].remaining = Math.max(0, MAX_BAGUETTES_PER_HOUR - map[h].used);
      map[h].isFull = map[h].remaining <= 0;
    });

    return map;
  }, [dateBaguetteOrders, capacityScope, selectedBranch, editingOrderId]);

  // Total de baguettes que está armando el usuario en el formulario
  const formTotalPieces = useMemo(() => {
    return (Object.values(flavorQuantities) as number[]).reduce(
      (sum: number, q: number) => sum + Math.max(0, Number(q) || 0),
      0
    );
  }, [flavorQuantities]);

  // Primer horario disponible con capacidad suficiente para las piezas del pedido (o al menos 1)
  const firstAvailableSlotForForm = useMemo(() => {
    const needed = Math.max(1, formTotalPieces);
    const exactFit = HOURLY_SLOTS.find(h => hourlyCapacityMap[h].remaining >= needed);
    if (exactFit) return exactFit;
    return HOURLY_SLOTS.find(h => !hourlyCapacityMap[h].isFull) || HOURLY_SLOTS[0];
  }, [hourlyCapacityMap, formTotalPieces]);

  // Al cambiar de fecha o cuando el horario seleccionado ya se llenó (y no estamos editando),
  // avanzar automáticamente al siguiente horario con cupo disponible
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
  const exceedsSelectedSlot = formTotalPieces > currentSlotInfo.remaining;
  const nextFittingSlot = useMemo(() => {
    if (!exceedsSelectedSlot) return null;
    return HOURLY_SLOTS.find(h => h !== selectedHour && hourlyCapacityMap[h].remaining >= formTotalPieces) || null;
  }, [exceedsSelectedSlot, selectedHour, hourlyCapacityMap, formTotalPieces]);

  // Helpers de cantidad de sabores
  const setFlavorQty = (flavor: string, qty: number) => {
    const clean = Math.max(0, Math.min(MAX_BAGUETTES_PER_HOUR, isNaN(qty) ? 0 : Math.round(qty)));
    setFormError('');
    setFlavorQuantities(prev => {
      if (clean === 0) {
        const next = { ...prev };
        delete next[flavor];
        return next;
      }
      return { ...prev, [flavor]: clean };
    });
  };

  const adjustFlavorQty = (flavor: string, delta: number) => {
    playBeep(delta > 0 ? 720 : 520, 'sine', 0.03);
    const current = flavorQuantities[flavor] || 0;
    setFlavorQty(flavor, current + delta);
  };

  const handleAddCustomFlavor = () => {
    const clean = newFlavorInput.trim();
    if (!clean) return;
    if (!availableFlavors.some(f => f.toLowerCase() === clean.toLowerCase())) {
      setCustomFlavors(prev => [...prev, clean]);
    }
    setFlavorQty(clean, (flavorQuantities[clean] || 0) + 1);
    setNewFlavorInput('');
  };

  const resetForm = (keepHour?: string) => {
    setEditingOrderId(null);
    setCustomerName('');
    setCustomerPhone('');
    setFlavorQuantities({});
    setNotes('');
    setFormError('');
    if (keepHour) setSelectedHour(keepHour);
  };

  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customerName.trim();
    if (!cleanName) {
      setFormError('Escribe el nombre del cliente.');
      return;
    }
    if (formTotalPieces <= 0) {
      setFormError('Selecciona al menos 1 baguette en algún sabor.');
      return;
    }
    if (formTotalPieces > MAX_BAGUETTES_PER_HOUR) {
      setFormError(`Un solo horario acepta máximo ${MAX_BAGUETTES_PER_HOUR} baguettes. Divide el pedido en dos horarios.`);
      return;
    }
    if (exceedsSelectedSlot) {
      setFormError(
        `El horario de ${currentSlotInfo.hourLabel} solo tiene ${currentSlotInfo.remaining} baguettes disponibles.`
      );
      return;
    }

    const items: OrderItem[] = (Object.entries(flavorQuantities) as Array<[string, number]>)
      .filter(([, qty]) => qty > 0)
      .map(([flavor, qty]) => ({
        breadId: `bag_${flavor.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        name: flavor,
        category: 'Baguettes',
        quantity: Number(qty),
        unitPrice: 0,
        total: 0,
        unit: 'PZ'
      }));

    if (editingOrderId) {
      const existing = allBaguetteOrders.find(o => o.id === editingOrderId);
      if (existing) {
        const updated: BakeryOrder = {
          ...existing,
          customerName: cleanName,
          customerPhone: customerPhone.trim(),
          deliveryDate: selectedDate,
          deliveryTime: selectedHour,
          branch: selectedBranch,
          items,
          notes: notes.trim() || undefined
        };
        onUpdateOrder(updated);
        playCashSound();
        showToast(`Pedido #${extractOrderNumber(updated)} actualizado (${formTotalPieces} baguettes)`);
        resetForm();
        return;
      }
    }

    const assignedNumber = nextOrderNumber;
    const branchCode = selectedBranch === 'zakia' ? 'ZAK' : 'REF';
    const newOrder: BakeryOrder = {
      id: `bag_${selectedDate}_${selectedBranch}_${assignedNumber}_${Date.now()}`,
      folio: `BAG-${branchCode}-${String(assignedNumber).padStart(2, '0')}`,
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
      total: 0,
      deposit: 0,
      pendingAmount: 0,
      paymentStatus: 'pendiente',
      assignedDriverId: 'ninguno',
      deliveryStatus: 'pendiente',
      notes: notes.trim() || undefined,
      createdAt: new Date().toISOString()
    };

    onSaveOrder(newOrder);
    playCashSound();
    showToast(
      `Pedido #${assignedNumber} guardado · ${cleanName} (${formTotalPieces} baguettes para las ${formatHourLabel12(selectedHour)})`
    );

    // Si este horario se llenó exactamente al llegar a 120, mover al siguiente horario disponible
    const willBeFull = currentSlotInfo.used + formTotalPieces >= MAX_BAGUETTES_PER_HOUR;
    if (willBeFull) {
      const nextOpen = HOURLY_SLOTS.find(
        h => h !== selectedHour && hourlyCapacityMap[h].remaining > 0
      );
      resetForm(nextOpen || selectedHour);
    } else {
      resetForm(selectedHour);
    }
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
    showToast(`Pedido #${extractOrderNumber(order)} eliminado`);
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
        const matchName = (order.customerName || '').toLowerCase().includes(q);
        const matchPhone = (order.customerPhone || '').toLowerCase().includes(q);
        const matchNum = numStr === q || `pedido ${numStr}`.includes(q) || `#${numStr}`.includes(q);
        const matchFlavor = (order.items || []).some(it => (it.name || '').toLowerCase().includes(q));
        if (!matchName && !matchPhone && !matchNum && !matchFlavor) return false;
      }
      return true;
    });
  }, [branchDateOrders, statusFilter, hourListFilter, searchQuery]);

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

  // Horarios que tienen pedidos hoy (para el filtro de horario del ticket panadero)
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
    dateBaguetteOrders.forEach(o => {
      const qty = getOrderTotalPieces(o);
      if (getOrderBranch(o) === 'zakia') {
        zakiaPieces += qty;
        zakiaOrders += 1;
      } else {
        refugioPieces += qty;
        refugioOrders += 1;
      }
    });
    return {
      refugioPieces,
      zakiaPieces,
      refugioOrders,
      zakiaOrders,
      totalPieces: refugioPieces + zakiaPieces,
      totalOrders: refugioOrders + zakiaOrders
    };
  }, [dateBaguetteOrders]);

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
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  const handleWhatsAppCustomerTicket = (order: BakeryOrder) => {
    const orderNum = extractOrderNumber(order);
    const totalPzs = getOrderTotalPieces(order);
    const itemsText = (order.items || [])
      .filter(it => (Number(it.quantity) || 0) > 0)
      .map(it => `• ${it.name}: ${it.quantity} pzs`)
      .join('\n');

    const msg = [
      `*PANADERÍA SANTA FÉ — ${getBranchDisplayName(order.branch).toUpperCase()}*`,
      `*Pedido de Baguettes #${orderNum}*`,
      `Cliente: ${order.customerName}`,
      `Fecha de recolección: ${formatFriendlyDateEs(order.deliveryDate)}`,
      `Horario: ${formatHourLabel12(order.deliveryTime)}`,
      `--------------------------------`,
      itemsText,
      `*Total: ${totalPzs} baguettes*`,
      order.notes ? `Nota: ${order.notes}` : '',
      `Presenta tu número de pedido (#${orderNum}) al recoger.`
    ]
      .filter(Boolean)
      .join('\n');

    const digits = (order.customerPhone || '').replace(/\D/g, '');
    const phone = digits.length === 10 ? `52${digits}` : digits;
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  };

  return (
    <div className="max-w-[1440px] mx-auto pb-8 space-y-4">
      {/* Notificación breve no bloqueante */}
      {toastNotice && (
        <div className="fixed top-16 right-4 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-lg border border-slate-700 text-xs font-semibold flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastNotice}</span>
        </div>
      )}

      {/* 1. CABECERA DEL MÓDULO: TÍTULO, SELECTOR DE CENTRO (EL REFUGIO / ZAKIA) Y FECHAS */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Pedidos Baguettes
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
              Capacidad máxima: {MAX_BAGUETTES_PER_HOUR} baguettes por hora
              <span className="mx-1.5" aria-hidden="true">·</span>
              {formatFriendlyDateEs(selectedDate)}
              <span className="mx-1.5" aria-hidden="true">·</span>
              Total día: <strong className="text-slate-900">{daySummary.totalPieces} pzs</strong> ({daySummary.totalOrders} pedidos)
            </p>
          </div>

          {/* Selector de Centro: El Refugio / Zakia */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Centro:</span>
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
              <button
                type="button"
                id="baguettes-branch-refugio"
                onClick={() => {
                  playBeep(680, 'sine', 0.03);
                  setSelectedBranch('refugio');
                  setHourListFilter('todos');
                }}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  selectedBranch === 'refugio'
                    ? 'bg-[#D95D39] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                El Refugio ({daySummary.refugioPieces} pzs)
              </button>
              <button
                type="button"
                id="baguettes-branch-zakia"
                onClick={() => {
                  playBeep(680, 'sine', 0.03);
                  setSelectedBranch('zakia');
                  setHourListFilter('todos');
                }}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  selectedBranch === 'zakia'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Zakia ({daySummary.zakiaPieces} pzs)
              </button>
            </div>
          </div>
        </div>

        {/* Barra de Fechas (Hoy, Mañana, Pasado, Flechas y Calendario) */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(todayStr);
                  setHourListFilter('todos');
                  setBakerHourFilter('todos');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  selectedDate === todayStr
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(tomorrowStr);
                  setHourListFilter('todos');
                  setBakerHourFilter('todos');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  selectedDate === tomorrowStr
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mañana
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(dayAfterStr);
                  setHourListFilter('todos');
                  setBakerHourFilter('todos');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  selectedDate === dayAfterStr
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pasado
              </button>
            </div>

            <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => changeDateByDays(-1)}
                className="p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                title="Día anterior"
                aria-label="Día anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <label className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-slate-800">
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
                    }
                  }}
                  className="bg-transparent outline-none font-mono text-xs font-semibold text-slate-900 cursor-pointer"
                />
              </label>
              <button
                type="button"
                onClick={() => changeDateByDays(1)}
                className="p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                title="Día siguiente"
                aria-label="Día siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Fechas próximas que ya tienen pedidos programados */}
          {scheduledDatesSummary.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-500 font-medium">Fechas con pedidos:</span>
              {scheduledDatesSummary.map(item => (
                <button
                  key={item.date}
                  type="button"
                  onClick={() => {
                    setSelectedDate(item.date);
                    setHourListFilter('todos');
                    setBakerHourFilter('todos');
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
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
        </div>
      </section>

      {/* 2. GRID PRINCIPAL: IZQUIERDA (HORARIOS + CAPTURA + LISTA) / DERECHA (TICKET PANADEROS) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* COLUMNA IZQUIERDA (7/12) */}
        <div className="lg:col-span-7 space-y-4">
          {/* A. PANEL DE HORARIOS CON CAPACIDAD DE 120 BAGUETTES / HORA */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Horarios disponibles (máx. {MAX_BAGUETTES_PER_HOUR}/hora)
                </h2>
                <p className="text-xs text-slate-500">
                  Toca una hora para asignarla al pedido. Los horarios llenos se marcan automáticamente.
                </p>
              </div>

              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCapacityScope('global')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    capacityScope === 'global'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Horno compartido
                </button>
                <button
                  type="button"
                  onClick={() => setCapacityScope('branch')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    capacityScope === 'branch'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Solo {getBranchDisplayName(selectedBranch)}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {HOURLY_SLOTS.map(hour => {
                const slot = hourlyCapacityMap[hour];
                const pct = Math.min(100, Math.round((slot.used / MAX_BAGUETTES_PER_HOUR) * 100));
                const isSelected = selectedHour === hour;
                const isLow = !slot.isFull && slot.remaining <= 30;

                return (
                  <button
                    key={hour}
                    type="button"
                    disabled={slot.isFull && !isSelected}
                    onClick={() => {
                      playBeep(660, 'sine', 0.03);
                      setSelectedHour(hour);
                      setFormError('');
                    }}
                    className={`text-left p-2.5 rounded-xl border transition-all ${
                      slot.isFull && !isSelected
                        ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-75'
                        : isSelected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs cursor-pointer'
                          : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold tabular-nums">{slot.hourLabel}</span>
                      <span
                        className={`text-[10px] font-semibold ${
                          slot.isFull
                            ? 'text-rose-600'
                            : isSelected
                              ? 'text-amber-300'
                              : isLow
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                        }`}
                      >
                        {slot.isFull ? 'Lleno' : `Libres ${slot.remaining}`}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-baseline justify-between font-mono tabular-nums text-[11px]">
                      <span className={isSelected ? 'text-white font-bold' : 'text-slate-700 font-semibold'}>
                        {slot.used}/{MAX_BAGUETTES_PER_HOUR}
                      </span>
                      {capacityScope === 'global' && (slot.refugioUsed > 0 || slot.zakiaUsed > 0) && (
                        <span className={`text-[10px] ${isSelected ? 'text-slate-300' : 'text-slate-400'}`}>
                          R:{slot.refugioUsed} · Z:{slot.zakiaUsed}
                        </span>
                      )}
                    </div>

                    <div className={`mt-1.5 h-1.5 w-full rounded-full overflow-hidden ${isSelected ? 'bg-white/20' : 'bg-slate-100'}`}>
                      <div
                        className={`h-full rounded-full transition-all ${
                          slot.isFull
                            ? 'bg-rose-500'
                            : isLow
                              ? 'bg-amber-500'
                              : isSelected
                                ? 'bg-emerald-400'
                                : 'bg-emerald-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* B. FORMULARIO RÁPIDO DE NUEVO PEDIDO */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
            <form onSubmit={handleSubmitOrder} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {editingOrderId
                      ? `Editando Pedido #${extractOrderNumber(allBaguetteOrders.find(o => o.id === editingOrderId) || ({} as BakeryOrder))}`
                      : `Nuevo Pedido #${nextOrderNumber}`}
                  </h2>
                  <p className="text-xs text-slate-500 tabular-nums">
                    Centro: <strong className="text-slate-800">{getBranchDisplayName(selectedBranch)}</strong>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    Recolección: <strong className="text-slate-800">{formatShortDateEs(selectedDate)} a las {formatHourLabel12(selectedHour)}</strong>
                  </p>
                </div>

                {editingOrderId && (
                  <button
                    type="button"
                    onClick={() => resetForm()}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancelar edición
                  </button>
                )}
              </div>

              {/* Nombre, Teléfono y Horario */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label htmlFor="bag-customer-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre del cliente
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="bag-customer-name"
                      type="text"
                      value={customerName}
                      onChange={e => {
                        setCustomerName(e.target.value);
                        setFormError('');
                      }}
                      placeholder="Ej. María López"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#D95D39] focus:ring-2 focus:ring-[#D95D39]/15 outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <label htmlFor="bag-customer-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                    Teléfono / WhatsApp
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="bag-customer-phone"
                      type="tel"
                      value={customerPhone}
                      onChange={e => setCustomerPhone(e.target.value)}
                      placeholder="Ej. 442 123 4567"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 font-mono focus:border-[#D95D39] focus:ring-2 focus:ring-[#D95D39]/15 outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor="bag-pickup-hour" className="block text-xs font-semibold text-slate-700 mb-1">
                    Hora de recolección
                  </label>
                  <div className="relative">
                    <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      id="bag-pickup-hour"
                      value={selectedHour}
                      onChange={e => {
                        setSelectedHour(e.target.value);
                        setFormError('');
                      }}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 bg-white focus:border-[#D95D39] focus:ring-2 focus:ring-[#D95D39]/15 outline-none cursor-pointer"
                    >
                      {HOURLY_SLOTS.map(h => {
                        const s = hourlyCapacityMap[h];
                        return (
                          <option key={h} value={h} disabled={s.isFull && selectedHour !== h}>
                            {s.hourLabel} ({s.isFull ? 'Lleno' : `${s.remaining} libres`})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>
              </div>

              {/* Alerta si la cantidad excede el cupo restante del horario elegido */}
              {exceedsSelectedSlot && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>
                      En <strong>{currentSlotInfo.hourLabel}</strong> solo quedan{' '}
                      <strong className="font-mono">{currentSlotInfo.remaining}</strong> baguettes disponibles (estás pidiendo{' '}
                      <strong className="font-mono">{formTotalPieces}</strong>).
                    </span>
                  </div>
                  {nextFittingSlot && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedHour(nextFittingSlot);
                        setFormError('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Cambiar a {formatHourLabel12(nextFittingSlot)}
                    </button>
                  )}
                </div>
              )}

              {/* Selección de Sabores */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Sabores y cantidad de baguettes
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-600">
                    Total pedido: <strong className="text-slate-900">{formTotalPieces} pzs</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {availableFlavors.map(flavor => {
                    const qty = flavorQuantities[flavor] || 0;
                    const active = qty > 0;
                    return (
                      <div
                        key={flavor}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-colors ${
                          active
                            ? 'bg-amber-50/70 border-amber-400'
                            : 'bg-slate-50/60 border-slate-200'
                        }`}
                      >
                        <span className={`text-sm font-semibold truncate ${active ? 'text-slate-900' : 'text-slate-700'}`}>
                          {flavor}
                        </span>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => adjustFlavorQty(flavor, -1)}
                            disabled={qty === 0}
                            className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center text-slate-700 cursor-pointer"
                            aria-label={`Restar ${flavor}`}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>

                          <input
                            type="number"
                            min={0}
                            max={MAX_BAGUETTES_PER_HOUR}
                            value={qty === 0 ? '' : qty}
                            placeholder="0"
                            onChange={e => setFlavorQty(flavor, parseInt(e.target.value || '0', 10))}
                            className="w-12 h-8 text-center font-mono tabular-nums font-bold text-sm rounded-lg border border-slate-200 bg-white text-slate-900 outline-none focus:border-[#D95D39]"
                            aria-label={`Cantidad de ${flavor}`}
                          />

                          <button
                            type="button"
                            onClick={() => adjustFlavorQty(flavor, 1)}
                            className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-900 cursor-pointer"
                            aria-label={`Sumar 1 ${flavor}`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => adjustFlavorQty(flavor, 5)}
                            className="h-8 px-2 rounded-lg border border-slate-200 bg-white hover:bg-amber-100 text-[11px] font-mono font-bold text-slate-700 cursor-pointer"
                            title={`Sumar 5 de ${flavor}`}
                          >
                            +5
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustFlavorQty(flavor, 10)}
                            className="h-8 px-2 rounded-lg border border-slate-200 bg-white hover:bg-amber-100 text-[11px] font-mono font-bold text-slate-700 cursor-pointer"
                            title={`Sumar 10 de ${flavor}`}
                          >
                            +10
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Agregar otro sabor especial al vuelo */}
                <div className="flex items-center gap-2 pt-1">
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
                    placeholder="¿Otro sabor? Ej. Tres Quesos, Aceituna, Cebolla..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:border-[#D95D39] outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomFlavor}
                    disabled={!newFlavorInput.trim()}
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    + Agregar sabor
                  </button>
                </div>
              </div>

              {/* Nota opcional + Botón guardar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <input
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Nota opcional (ej. bien doraditas, partidas a la mitad...)"
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 focus:border-[#D95D39] outline-none"
                />

                <button
                  id="bag-save-order-btn"
                  type="submit"
                  disabled={exceedsSelectedSlot || formTotalPieces === 0}
                  className="px-5 py-2.5 rounded-xl bg-[#D95D39] hover:bg-[#c44e2c] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {editingOrderId
                    ? `Guardar cambios (${formTotalPieces} pzs)`
                    : `Guardar Pedido #${nextOrderNumber}${formTotalPieces > 0 ? ` (${formTotalPieces} pzs)` : ''}`}
                </button>
              </div>

              {formError && (
                <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {formError}
                </p>
              )}
            </form>
          </section>

          {/* C. LISTA DE PEDIDOS DEL DÍA (DEL CENTRO SELECCIONADO) */}
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Pedidos de {getBranchDisplayName(selectedBranch)}
                </h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  {branchDateOrders.length} {branchDateOrders.length === 1 ? 'pedido' : 'pedidos'}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  {selectedBranch === 'zakia' ? daySummary.zakiaPieces : daySummary.refugioPieces} baguettes en total
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Buscar cliente o #..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 w-40 sm:w-48 outline-none focus:border-[#D95D39]"
                  />
                </div>

                <select
                  value={hourListFilter}
                  onChange={e => setHourListFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none cursor-pointer"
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
                      className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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

            {filteredBranchOrders.length === 0 ? (
              <div className="p-8 text-center space-y-1">
                <p className="text-sm font-semibold text-slate-700">
                  {branchDateOrders.length === 0
                    ? `Aún no hay pedidos de baguettes en ${getBranchDisplayName(selectedBranch)} para esta fecha.`
                    : 'Ningún pedido coincide con los filtros seleccionados.'}
                </p>
                <p className="text-xs text-slate-500">
                  Registra el primer pedido arriba y se le asignará automáticamente el <strong>Pedido #{nextOrderNumber}</strong>.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredBranchOrders.map(order => {
                  const orderNum = extractOrderNumber(order);
                  const totalPzs = getOrderTotalPieces(order);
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
                      className="px-4 py-3 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="font-mono tabular-nums text-sm font-bold text-[#D95D39]">
                            Pedido #{orderNum}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {order.customerName}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-xs font-semibold text-slate-700">
                            {formatHourLabel12(order.deliveryTime)}
                          </span>
                          {order.customerPhone && (
                            <>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className="font-mono text-xs text-slate-500">
                                {order.customerPhone}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="text-xs text-slate-600 tabular-nums">
                          {(order.items || [])
                            .filter(it => (Number(it.quantity) || 0) > 0)
                            .map((it, idx) => (
                              <span key={`${order.id}_${it.name}_${idx}`}>
                                {idx > 0 && <span className="mx-1.5 text-slate-300">·</span>}
                                <strong className="text-slate-900">{it.quantity}</strong> {it.name}
                              </span>
                            ))}
                          <span className="mx-1.5 text-slate-300">—</span>
                          <strong className="font-mono text-slate-900">{totalPzs} pzs</strong>
                        </div>

                        {order.notes && (
                          <p className="text-xs text-slate-500 italic">Nota: {order.notes}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCycleStatus(order)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${statusColor}`}
                          title="Cambiar estado (Pendiente → Listo → Entregado)"
                        >
                          {statusLabel}
                        </button>

                        <button
                          type="button"
                          onClick={() => printCustomerBaguetteTicket(order, settings)}
                          className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                          title={`Imprimir comprobante Pedido #${orderNum}`}
                          aria-label={`Imprimir comprobante Pedido #${orderNum}`}
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleWhatsAppCustomerTicket(order)}
                          className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 text-emerald-700 cursor-pointer"
                          title={`Enviar resumen por WhatsApp a ${order.customerName}`}
                          aria-label={`Enviar WhatsApp a ${order.customerName}`}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleStartEdit(order)}
                          className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                          title={`Editar Pedido #${orderNum}`}
                          aria-label={`Editar Pedido #${orderNum}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        {confirmDeleteId === order.id ? (
                          <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                            <button
                              type="button"
                              onClick={() => handleConfirmDelete(order)}
                              className="text-xs font-bold text-rose-700 hover:text-rose-900 cursor-pointer"
                            >
                              Eliminar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                              aria-label="Cancelar"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(order.id)}
                            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-700 cursor-pointer"
                            title={`Eliminar Pedido #${orderNum}`}
                            aria-label={`Eliminar Pedido #${orderNum}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* COLUMNA DERECHA (5/12): TICKET CONSOLIDADO DE PRODUCCIÓN PARA PANADEROS */}
        <aside className="lg:col-span-5 lg:sticky lg:top-16 space-y-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Ticket para Panaderos
                </h2>
                <p className="text-xs text-slate-500">
                  Total agrupado por sabor y horario para hornear.
                </p>
              </div>

              {/* Alcance del ticket: Ambas sucursales o solo sucursal activa */}
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setBakerTicketScope('todas');
                    setBakerHourFilter('todos');
                  }}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    bakerTicketScope === 'todas'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ambas (Ref + Zak)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBakerTicketScope('branch');
                    setBakerHourFilter('todos');
                  }}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    bakerTicketScope === 'branch'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Solo {getBranchDisplayName(selectedBranch)}
                </button>
              </div>
            </div>

            {/* Filtro opcional de horario para el ticket del panadero */}
            {activeHoursForBakerFilter.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-500 font-medium">Horario:</span>
                <button
                  type="button"
                  onClick={() => setBakerHourFilter('todos')}
                  className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                    bakerHourFilter === 'todos'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Todo el día
                </button>
                {activeHoursForBakerFilter.map(h => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setBakerHourFilter(h)}
                    className={`px-2.5 py-1 rounded-lg border font-mono font-semibold cursor-pointer ${
                      bakerHourFilter === h
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {formatHourLabel12(h)}
                  </button>
                ))}
              </div>
            )}

            {/* Vista previa tipo ticket térmico (lista para cocina / horno) */}
            <div className="rounded-xl bg-[#FAF8F6] border border-slate-200 p-4 font-mono text-slate-900 space-y-3">
              <div className="text-center pb-3 border-b border-dashed border-slate-300 space-y-0.5">
                <div className="text-xs font-bold tracking-wide">PANADERÍA SANTA FÉ</div>
                <div className="text-sm font-black">PRODUCCIÓN BAGUETTES</div>
                <div className="text-[11px] font-bold text-slate-700">
                  {bakerProductionData.scopeLabel}
                </div>
                <div className="text-[11px] text-slate-600">
                  {bakerProductionData.dateFormatted}
                  {bakerProductionData.hourFilterLabel ? ` · ${bakerProductionData.hourFilterLabel}` : ''}
                </div>
              </div>

              {bakerProductionData.totalPieces === 0 ? (
                <div className="py-6 text-center font-sans text-xs text-slate-500">
                  Sin baguettes programadas para este filtro. Al guardar pedidos aparecerán aquí sumados por sabor.
                </div>
              ) : (
                <>
                  {/* Total por sabor */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-500 tracking-wide">
                      TOTAL POR SABOR
                    </div>
                    <div className="divide-y divide-dotted divide-slate-300">
                      {bakerProductionData.flavorTotals.map(item => (
                        <div
                          key={item.flavor}
                          className="py-1.5 flex items-baseline justify-between gap-2 text-sm"
                        >
                          <span className="font-sans font-semibold text-slate-800">
                            {item.flavor}
                          </span>
                          <span className="font-black tabular-nums text-base text-slate-950">
                            {item.quantity} <span className="text-xs font-semibold text-slate-500">pzs</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Gran Total */}
                  <div className="pt-2.5 border-t-2 border-dashed border-slate-400 flex items-baseline justify-between">
                    <div>
                      <div className="text-xs font-black">TOTAL A HORNEAR</div>
                      <div className="font-sans text-[11px] text-slate-500">
                        {bakerProductionData.totalOrders} {bakerProductionData.totalOrders === 1 ? 'pedido' : 'pedidos'}
                      </div>
                    </div>
                    <div className="text-2xl font-black tabular-nums text-[#D95D39]">
                      {bakerProductionData.totalPieces} <span className="text-xs font-bold text-slate-700">pzs</span>
                    </div>
                  </div>

                  {/* Desglose por horario de horneado */}
                  {bakerProductionData.slotBreakdown.length > 0 && (
                    <div className="pt-3 border-t border-dashed border-slate-300 space-y-2">
                      <div className="text-[11px] font-bold text-slate-500 tracking-wide">
                        POR HORARIO DE ENTREGA
                      </div>
                      <div className="space-y-2">
                        {bakerProductionData.slotBreakdown.map(slot => (
                          <div key={slot.hour} className="pb-2 border-b border-dotted border-slate-300 last:border-b-0 last:pb-0">
                            <div className="flex items-baseline justify-between text-xs font-bold">
                              <span>
                                {slot.hourLabel}{' '}
                                <span className="font-sans font-normal text-slate-500">
                                  ({slot.ordersCount} {slot.ordersCount === 1 ? 'ped.' : 'peds.'})
                                </span>
                              </span>
                              <span className="tabular-nums font-black text-slate-950">
                                {slot.totalPieces} pzs
                              </span>
                            </div>
                            <div className="font-sans text-xs text-slate-700 mt-0.5 leading-snug">
                              {slot.flavors.map(f => `${f.quantity} ${f.flavor}`).join(' · ')}
                            </div>
                            {bakerTicketScope === 'todas' && (slot.refugioPieces > 0 || slot.zakiaPieces > 0) && (
                              <div className="font-sans text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                El Refugio: {slot.refugioPieces} pzs · Zakia: {slot.zakiaPieces} pzs
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Acciones de Impresión y Envío */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                id="bag-print-baker-ticket-btn"
                type="button"
                disabled={bakerProductionData.totalPieces === 0}
                onClick={() => printBakerBaguetteTicket(bakerProductionData, settings)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Ticket Panaderos</span>
              </button>

              <button
                type="button"
                disabled={bakerProductionData.totalPieces === 0}
                onClick={handleCopyBakerTicket}
                className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title="Copiar resumen en texto"
              >
                {copiedBakerText ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copiedBakerText ? 'Copiado' : 'Copiar'}</span>
              </button>

              <button
                type="button"
                disabled={bakerProductionData.totalPieces === 0}
                onClick={handleWhatsAppBakerTicket}
                className="px-3 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-xs font-semibold text-emerald-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title="Enviar resumen por WhatsApp a panaderos"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
