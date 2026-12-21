import React, { useState, useEffect, useMemo } from 'react';
import { DriverCustomer, Settings, DeliveryClientBreadItem, SaleTicket, TicketItem, DeliveryRunMetadata, DeliveryShift, BakeryOrder, DriverDaySettlement, DeliveryClientIssue } from '../../types';
import { 
  Truck, 
  Calendar, 
  Printer, 
  Plus, 
  Search, 
  Check, 
  ChevronLeft, 
  ChevronRight, 
  Edit3, 
  Trash2, 
  X, 
  DollarSign, 
  AlertCircle,
  AlertTriangle,
  FileSpreadsheet,
  RefreshCw,
  Wifi,
  Clock,
  Sparkles,
  CheckCircle2,
  ListOrdered,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  MessageSquare,
  Save,
  BarChart2
} from 'lucide-react';
import { playBeep, playCashSound } from '../../utils/audio';
import { 
  getTodayString, 
  getTomorrowString,
  getDailyDeliverySheet, 
  saveDailyDeliverySheet, 
  getDailyDeliveryPiecesCount,
  saveDriverCustomers,
  saveTickets,
  loadTickets,
  loadDrivers,
  loadDriverSettlements,
  updateDriverDaySettlementDetailsLocal,
  evaluateDriverShiftMismatch,
  mergeTickets,
  mergeDailyDeliverySheets,
  markDeliveryAsDeleted,
  unmarkDeliveryAsDeleted,
  getDeletedDeliveryKeys,
  markDriverCustomerAsDeleted,
  loadDeliveryRunMeta,
  saveDeliveryRunMeta,
  getNormalizedDriverCustomerItems,
  resolveDeliveryBreadUnitPrice,
  getAliasesForCanonicalDriverCustomer,
  resolveCanonicalDriverCustomerId,
  normalizeDriverCustomerNameKey,
  mergeDriverCustomerBreadItems,
  parseTimeToMinutes,
  DAILY_DELIVERY_PREFIX
} from '../../utils/storage';
import { 
  printDeliveryClientTicketDirectToPrinter, 
  printDriverConsolidatedTicketDirectToPrinter 
} from '../../utils/thermalPrinter';
import {
  subscribeToDailyDelivery,
  saveDailyDeliveryToFirestore,
  fetchDailyDeliveryFromFirestore,
  saveSaleTicketToFirestore,
  deleteSaleTicketFromFirestore,
  saveDriverCustomerToFirestore,
  deleteDriverCustomerFromFirestore
} from '../../services/firebase';
import { broadcastDailyDeliveryPusher, syncWithCloud, notifyCloudDeletion, syncDailyDeliveriesFromCloud, saveDriverSettlementToCloud, onCloudSyncUpdated } from '../../services/cloudSyncService';
import { DeliveryComparisonChart } from './DeliveryComparisonChart';
import { DriverTotalsSummaryPanel } from './DriverTotalsSummaryPanel';
import { RepartosAgentPanel } from './RepartosAgentPanel';

interface DailyDeliverySheetProps {
  driverCustomers: DriverCustomer[];
  orders?: BakeryOrder[];
  settings: Settings;
  onUpdateDriverCustomers: (updated: DriverCustomer[]) => void;
  onSaveTicket?: (ticket: SaleTicket) => void;
  onDeleteTicket?: (ticketId: string) => void;
}

export const DailyDeliverySheet: React.FC<DailyDeliverySheetProps> = ({
  driverCustomers,
  orders = [],
  settings,
  onUpdateDriverCustomers,
  onSaveTicket,
  onDeleteTicket
}) => {
  // Fecha seleccionada persistida (para no cambiar de fecha al recargar la página)
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('santafe_active_delivery_date');
      if (saved && /^\d{4}-\d{2}-\d{2}$/.test(saved)) return saved;
    } catch {}
    return getTodayString();
  });
  // Turno de reparto persistido: 'madrugada' | 'manana' | 'tarde'
  const [deliveryShift, setDeliveryShift] = useState<DeliveryShift>(() => {
    try {
      const saved = localStorage.getItem('santafe_active_delivery_shift');
      if (saved === 'madrugada' || saved === 'manana' || saved === 'tarde') return saved;
    } catch {}
    return 'manana';
  });

  // Guardar en localStorage inmediatamente al cambiar fecha o turno
  useEffect(() => {
    try {
      localStorage.setItem('santafe_active_delivery_date', selectedDate);
    } catch {}
  }, [selectedDate]);

  useEffect(() => {
    try {
      localStorage.setItem('santafe_active_delivery_shift', deliveryShift);
    } catch {}
  }, [deliveryShift]);
  // Cantidades del día: { [runKey]: { [breadName]: quantity } }
  const [dailyQuantities, setDailyQuantities] = useState<Record<string, Record<string, number>>>({});
  // Dispara recálculo de la suma de los 3 turnos cuando se sincronizan otros turnos en background
  const [otherShiftsTick, setOtherShiftsTick] = useState<number>(0);
  // Metadatos de vueltas/entregas del día { [runKey]: DeliveryRunMetadata }
  const [deliveryRunMeta, setDeliveryRunMeta] = useState<Record<string, DeliveryRunMetadata>>(() => {
    return loadDeliveryRunMeta(selectedDate, deliveryShift);
  });
  // Vuelta activa por cliente para la columna de captura { [clientId]: activeRunKey }
  const [activeRunPerClient, setActiveRunPerClient] = useState<Record<string, string>>({});

  useEffect(() => {
    setDeliveryRunMeta(loadDeliveryRunMeta(selectedDate, deliveryShift));
    setActiveRunPerClient({});
  }, [selectedDate, deliveryShift]);

  // Filtro de repartidor: 'todos' | 'osvaldo' | 'simon'
  const [driverFilter, setDriverFilter] = useState<'todos' | 'osvaldo' | 'simon'>('todos');
  // Filtro de captura: 'todos' | 'pendientes' | 'cargados' | 'no_coincide'
  const [completionFilter, setCompletionFilter] = useState<'todos' | 'pendientes' | 'cargados' | 'no_coincide'>('todos');
  // Filtro de repartidor para la lista cotejo: 'todos' | 'osvaldo' | 'simon'
  const [checklistDriverFilter, setChecklistDriverFilter] = useState<'todos' | 'osvaldo' | 'simon'>('todos');
  const [checklistOnlyMismatches, setChecklistOnlyMismatches] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  // Vista dual dividida (anti-scroll), tabla ancha o gráfica comparativa de choferes
  const [viewLayout, setViewLayout] = useState<'dual_cotejo' | 'tabla_excel' | 'grafica_estadisticas'>('dual_cotejo');
  // Clientes con variedad de panes expandidos (para que las filas se mantengan delgadas y sobrias por defecto)
  const [expandedClients, setExpandedClients] = useState<Record<string, boolean>>({});
  // Panel desplegable del Asistente de Repartos (IA)
  const [isRepartosAgentOpen, setIsRepartosAgentOpen] = useState<boolean>(false);

  // Estado de liquidaciones, comentarios y control de diferencias ("No coincide") sincronizado en vivo
  const [settlementRecordsMap, setSettlementRecordsMap] = useState<Record<string, DriverDaySettlement>>(() => {
    const map: Record<string, DriverDaySettlement> = {};
    loadDriverSettlements().forEach(s => {
      if (s?.id) map[s.id] = s;
    });
    return map;
  });

  // Borradores del apartado de comentarios y monto real entregado por repartidor en el turno activo
  const [driverCommentDrafts, setDriverCommentDrafts] = useState<Record<'osvaldo' | 'simon', string>>({
    osvaldo: '',
    simon: ''
  });
  const [driverDeliveredDrafts, setDriverDeliveredDrafts] = useState<Record<'osvaldo' | 'simon', string>>({
    osvaldo: '',
    simon: ''
  });

  // Modal rápido para comentar o marcar "No coincide" en una entrega/cliente específico
  const [editingClientIssue, setEditingClientIssue] = useState<{
    driverId: 'osvaldo' | 'simon';
    clientId: string;
    clientName: string;
    runKey: string;
    expectedAmount: number;
    mismatch: boolean;
    actualAmountText: string;
    comment: string;
  } | null>(null);

  const commentsSectionRef = React.useRef<HTMLDivElement | null>(null);

  const refreshSettlementRecords = React.useCallback(() => {
    const map: Record<string, DriverDaySettlement> = {};
    loadDriverSettlements().forEach(s => {
      if (s?.id) map[s.id] = s;
    });
    setSettlementRecordsMap(map);
  }, []);

  useEffect(() => {
    const unsubCloud = onCloudSyncUpdated(() => refreshSettlementRecords());
    window.addEventListener('driverSettlementsUpdated', refreshSettlementRecords);
    window.addEventListener('storage', refreshSettlementRecords);
    return () => {
      unsubCloud();
      window.removeEventListener('driverSettlementsUpdated', refreshSettlementRecords);
      window.removeEventListener('storage', refreshSettlementRecords);
    };
  }, [refreshSettlementRecords]);

  // Sincronizar borradores de comentarios/monto real cuando cambia fecha, turno o llega actualización remota
  const osvaldoShiftSettlement = settlementRecordsMap[`${selectedDate}_osvaldo_${deliveryShift}`];
  const simonShiftSettlement = settlementRecordsMap[`${selectedDate}_simon_${deliveryShift}`];

  useEffect(() => {
    setDriverCommentDrafts({
      osvaldo: osvaldoShiftSettlement?.comment || '',
      simon: simonShiftSettlement?.comment || ''
    });
    setDriverDeliveredDrafts({
      osvaldo:
        osvaldoShiftSettlement?.deliveredAmount !== undefined && osvaldoShiftSettlement?.deliveredAmount !== null
          ? String(osvaldoShiftSettlement.deliveredAmount)
          : '',
      simon:
        simonShiftSettlement?.deliveredAmount !== undefined && simonShiftSettlement?.deliveredAmount !== null
          ? String(simonShiftSettlement.deliveredAmount)
          : ''
    });
  }, [
    selectedDate,
    deliveryShift,
    osvaldoShiftSettlement?.updatedAt,
    simonShiftSettlement?.updatedAt
  ]);

  const getClientIssueForRun = (driverId: 'osvaldo' | 'simon', runKey: string): DeliveryClientIssue | undefined => {
    const rec = driverId === 'osvaldo' ? osvaldoShiftSettlement : simonShiftSettlement;
    return rec?.clientIssues?.[runKey];
  };

  const isClientRunMismatch = (
    issue: DeliveryClientIssue | undefined,
    expectedAmount: number
  ): { isMismatch: boolean; diff: number | null } => {
    if (!issue) return { isMismatch: false, diff: null };
    const hasActual = issue.actualAmount !== undefined && issue.actualAmount !== null && Number.isFinite(Number(issue.actualAmount));
    const diff = hasActual ? Number(issue.actualAmount) - expectedAmount : null;
    const amountDiffers = diff !== null && Math.abs(diff) >= 0.01;
    return {
      isMismatch: Boolean(issue.mismatch) || amountDiffers,
      diff
    };
  };

  const handleOpenClientIssueModal = (
    client: DriverCustomer,
    runKey: string,
    expectedAmount: number,
    deliveryNumber: number = 1
  ) => {
    if (client.driverId !== 'osvaldo' && client.driverId !== 'simon') return;
    playBeep(680, 'sine', 0.03);
    const existing = getClientIssueForRun(client.driverId, runKey);
    const displayName = deliveryNumber > 1 ? `${client.name} (Vuelta #${deliveryNumber})` : client.name;
    setEditingClientIssue({
      driverId: client.driverId,
      clientId: client.id,
      clientName: displayName,
      runKey,
      expectedAmount,
      mismatch: Boolean(existing?.mismatch),
      actualAmountText:
        existing?.actualAmount !== undefined && existing?.actualAmount !== null
          ? String(existing.actualAmount)
          : '',
      comment: existing?.comment || ''
    });
  };

  const handleSaveClientIssue = () => {
    if (!editingClientIssue) return;
    const rawActual = editingClientIssue.actualAmountText.trim();
    const parsedActual = rawActual !== '' ? parseFloat(rawActual) : undefined;
    const hasValidActual = parsedActual !== undefined && Number.isFinite(parsedActual) && parsedActual >= 0;
    const amountDiffers = hasValidActual && Math.abs(parsedActual - editingClientIssue.expectedAmount) >= 0.01;
    const finalMismatch = editingClientIssue.mismatch || amountDiffers;
    const cleanComment = editingClientIssue.comment.trim();

    const issuePayload: DeliveryClientIssue | null =
      !finalMismatch && !cleanComment && !hasValidActual
        ? null
        : {
            runKey: editingClientIssue.runKey,
            clientId: editingClientIssue.clientId,
            clientName: editingClientIssue.clientName,
            mismatch: finalMismatch,
            comment: cleanComment,
            expectedAmount: editingClientIssue.expectedAmount,
            ...(hasValidActual ? { actualAmount: parsedActual } : {}),
            updatedAt: new Date().toISOString()
          };

    const updatedRecord = updateDriverDaySettlementDetailsLocal(
      selectedDate,
      editingClientIssue.driverId,
      deliveryShift,
      {
        clientIssueUpdate: {
          runKey: editingClientIssue.runKey,
          issue: issuePayload
        }
      }
    );
    setSettlementRecordsMap(prev => ({ ...prev, [updatedRecord.id]: updatedRecord }));
    saveDriverSettlementToCloud(updatedRecord).catch(() => {});
    playBeep(finalMismatch ? 500 : 760, 'sine', 0.04);
    setEditingClientIssue(null);
    showToast(
      finalMismatch
        ? `🔴 Marcado como "No coincide" con comentario: ${editingClientIssue.clientName}`
        : cleanComment
        ? `💬 Comentario guardado para ${editingClientIssue.clientName}`
        : `✅ Registro limpiado para ${editingClientIssue.clientName}`
    );
  };

  const handleClearClientIssue = (driverId: 'osvaldo' | 'simon', runKey: string, clientName: string) => {
    const updatedRecord = updateDriverDaySettlementDetailsLocal(selectedDate, driverId, deliveryShift, {
      clientIssueUpdate: { runKey, issue: null }
    });
    setSettlementRecordsMap(prev => ({ ...prev, [updatedRecord.id]: updatedRecord }));
    saveDriverSettlementToCloud(updatedRecord).catch(() => {});
    playBeep(700, 'sine', 0.03);
    showToast(`✅ Marca/comentario eliminado de ${clientName}`);
  };

  const handleSaveDriverShiftReview = (
    driverId: 'osvaldo' | 'simon',
    overrides?: { hasMismatch?: boolean; deliveredText?: string; commentText?: string }
  ) => {
    const expectedAmt = driverId === 'osvaldo' ? osvaldoTotals.amount : simonTotals.amount;
    const deliveredText = overrides?.deliveredText !== undefined ? overrides.deliveredText : driverDeliveredDrafts[driverId];
    const commentText = overrides?.commentText !== undefined ? overrides.commentText : driverCommentDrafts[driverId];
    const trimmedDel = deliveredText.trim();
    const parsedDel = trimmedDel !== '' ? parseFloat(trimmedDel) : null;
    const deliveredAmount = parsedDel !== null && Number.isFinite(parsedDel) && parsedDel >= 0 ? parsedDel : null;
    const currentRec = driverId === 'osvaldo' ? osvaldoShiftSettlement : simonShiftSettlement;

    const autoAmountMismatch = deliveredAmount !== null && Math.abs(deliveredAmount - expectedAmt) >= 0.01;
    const nextMismatch =
      overrides?.hasMismatch !== undefined
        ? overrides.hasMismatch
        : deliveredAmount !== null
        ? autoAmountMismatch
        : Boolean(currentRec?.hasMismatch);

    const updatedRecord = updateDriverDaySettlementDetailsLocal(selectedDate, driverId, deliveryShift, {
      hasMismatch: nextMismatch,
      deliveredAmount,
      comment: commentText
    });
    setSettlementRecordsMap(prev => ({ ...prev, [updatedRecord.id]: updatedRecord }));
    saveDriverSettlementToCloud(updatedRecord).catch(() => {});
    playBeep(nextMismatch ? 500 : 760, 'sine', 0.03);
    const driverLabel = driverId === 'osvaldo' ? 'Osvaldo' : 'Simón';
    showToast(
      nextMismatch
        ? `🔴 Diferencia y comentario guardados para ${driverLabel}`
        : `💬 Comentario y cuadre guardados para ${driverLabel}`
    );
  };

  const toggleExpandClient = (clientId: string) => {
    setExpandedClients(prev => ({ ...prev, [clientId]: !prev[clientId] }));
  };
  
  // Feedback toast & errores / confirmación in-app (sin window.alert / window.confirm bloqueados en iframe)
  const [toastNotice, setToastNotice] = useState<string>('');
  const [formClientError, setFormClientError] = useState<string>('');
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Modal para Agregar / Editar Cliente
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [editingClient, setEditingClient] = useState<DriverCustomer | null>(null);

  // Formulario de Cliente
  const [formDriverId, setFormDriverId] = useState<'osvaldo' | 'simon'>('simon');
  const [formClientName, setFormClientName] = useState<string>('');
  const [formPhone, setFormPhone] = useState<string>('');
  const [formAddress, setFormAddress] = useState<string>('');
  const [formBreadItems, setFormBreadItems] = useState<Array<{ breadName: string; unitPrice: number }>>([
    { breadName: 'Bolillo', unitPrice: 4.00 },
    { breadName: 'Dulce', unitPrice: 8.50 },
    { breadName: 'Rosca', unitPrice: 45.00 }
  ]);

  // Estado de sincronización en tiempo real y protección anti-sobrescritura de capturas activas
  const [isLiveConnected, setIsLiveConnected] = useState<boolean>(true);
  const [isLiveSyncing, setIsLiveSyncing] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>('');
  const syncTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyKeysRef = React.useRef<Set<string>>(new Set<string>());
  const lastLocalEditMsRef = React.useRef<number>(0);
  const hasPendingFlushRef = React.useRef<boolean>(false);

  // Clientes de reparto activos (excluyendo solo mostrador "tienda" a menos que se desee)
  const deliveryClients = useMemo(() => {
    return driverCustomers.filter(c => c.driverId === 'osvaldo' || c.driverId === 'simon');
  }, [driverCustomers]);

  // Helper para obtener items de un cliente con valores por defecto si no tiene
  const getClientItems = (c: DriverCustomer): DeliveryClientBreadItem[] => {
    return getNormalizedDriverCustomerItems(c);
  };

  // Cálculo de totales por cliente o vuelta específica
  const getClientTotals = (c: DriverCustomer, overrideQuantities?: Record<string, number>) => {
    const items = getClientItems(c);
    const clientQty = overrideQuantities || dailyQuantities[c.id] || {};
    let totalPieces = 0;
    let totalAmount = 0;
    const itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }> = [];

    const seenBreadNames = new Set<string>();
    items.forEach(it => {
      seenBreadNames.add(it.breadName);
      const q = Number(clientQty[it.breadName] || 0);
      if (q > 0) {
        const unitPrice = Number(it.unitPrice || 0) > 0
          ? Number(it.unitPrice)
          : resolveDeliveryBreadUnitPrice(c, it.breadName, items);
        const itemTotal = q * unitPrice;
        totalPieces += q;
        totalAmount += itemTotal;
        itemsSummary.push({
          name: it.breadName,
          quantity: q,
          unitPrice,
          total: itemTotal
        });
      }
    });

    Object.entries(clientQty).forEach(([bName, qtyVal]) => {
      const q = Number(qtyVal || 0);
      if (q > 0 && !seenBreadNames.has(bName)) {
        const unitPrice = resolveDeliveryBreadUnitPrice(c, bName, items);
        const itemTotal = q * unitPrice;
        totalPieces += q;
        totalAmount += itemTotal;
        itemsSummary.push({
          name: bName,
          quantity: q,
          unitPrice,
          total: itemTotal
        });
      }
    });

    return { totalPieces, totalAmount, itemsSummary };
  };

  // Helper para obtener todas las vueltas/entregas de un cliente (vuelta 1 = client.id, vueltas 2+ = client.id__run_X)
  const getRunsForClient = (client: DriverCustomer) => {
    const runs: Array<{
      runKey: string;
      deliveryNumber: number;
      time: string;
      totalPieces: number;
      totalAmount: number;
      itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
      previousTime?: string;
      previousPieces?: number;
      previousAmount?: number;
      previousDeliveryNote?: string;
    }> = [];

    const prefix = `${client.id}__run_`;
    const runKeys = new Set<string>();
    runKeys.add(client.id);

    Object.keys(dailyQuantities).forEach(k => {
      if (k === client.id || k.startsWith(prefix)) {
        runKeys.add(k);
      }
    });

    Object.keys(deliveryRunMeta).forEach(k => {
      if (k === client.id || k.startsWith(prefix)) {
        runKeys.add(k);
      }
    });

    const sortedKeys = Array.from(runKeys).sort((a, b) => {
      if (a === client.id) return -1;
      if (b === client.id) return 1;
      const numA = parseInt(a.replace(prefix, ''), 10) || 0;
      const numB = parseInt(b.replace(prefix, ''), 10) || 0;
      return numA - numB;
    });

    sortedKeys.forEach((key, index) => {
      const deliveryNumber = index + 1;
      const meta = deliveryRunMeta[key];
      const defaultTime = deliveryShift === 'madrugada' ? '05:30 AM' : (deliveryShift === 'manana' ? '07:00 AM' : '01:30 PM');
      const time = meta?.time || defaultTime;
      const totals = getClientTotals(client, dailyQuantities[key] || {});

      let previousDeliveryNote: string | undefined = undefined;
      let previousTime: string | undefined = meta?.previousTime;
      let previousPieces: number | undefined = meta?.previousPieces;
      let previousAmount: number | undefined = meta?.previousAmount;

      if (deliveryNumber > 1 && runs.length > 0) {
        const prev = runs[runs.length - 1];
        previousTime = previousTime || prev.time;
        previousPieces = previousPieces !== undefined ? previousPieces : prev.totalPieces;
        previousAmount = previousAmount !== undefined ? previousAmount : prev.totalAmount;
        previousDeliveryNote = `${previousPieces} pzs a las ${previousTime}${previousAmount ? ` ($${previousAmount.toFixed(2)})` : ''}`;
      }

      runs.push({
        runKey: key,
        deliveryNumber,
        time,
        totalPieces: totals.totalPieces,
        totalAmount: totals.totalAmount,
        itemsSummary: totals.itemsSummary,
        previousTime,
        previousPieces,
        previousAmount,
        previousDeliveryNote
      });
    });

    return runs;
  };

  // Crear una nueva entrega/vuelta para el cliente (ej. Miriam viene por 20 bolillos más a las 09:00)
  const handleCreateNewDeliveryRun = (client: DriverCustomer) => {
    playCashSound();
    const currentRuns = getRunsForClient(client);
    const nextNumber = currentRuns.length + 1;
    const newKey = `${client.id}__run_${nextNumber}`;
    const nowTime = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true });

    const lastRun = currentRuns[currentRuns.length - 1];
    const prevTime = lastRun?.time || (deliveryShift === 'madrugada' ? '05:30 AM' : (deliveryShift === 'manana' ? '07:00 AM' : '01:30 PM'));
    const prevPieces = lastRun?.totalPieces || 0;
    const prevAmount = lastRun?.totalAmount || 0;

    const newMetaItem: DeliveryRunMetadata = {
      key: newKey,
      clientId: client.id,
      clientName: client.name,
      deliveryNumber: nextNumber,
      time: nowTime,
      timestamp: new Date().toISOString(),
      previousTime: prevTime,
      previousPieces: prevPieces,
      previousAmount: prevAmount
    };

    const updatedMeta = {
      ...deliveryRunMeta,
      [newKey]: newMetaItem
    };

    if (!updatedMeta[client.id]) {
      updatedMeta[client.id] = {
        key: client.id,
        clientId: client.id,
        clientName: client.name,
        deliveryNumber: 1,
        time: prevTime,
        timestamp: new Date().toISOString()
      };
    }

    setDeliveryRunMeta(updatedMeta);
    saveDeliveryRunMeta(selectedDate, deliveryShift, updatedMeta);

    setActiveRunPerClient(prev => ({ ...prev, [client.id]: newKey }));
    showToast(`✨ Entrega #${nextNumber} creada para ${client.name} (${nowTime}). Ya puedes ingresar las piezas.`);
  };

  // Eliminar una entrega/vuelta específica
  const executeDeleteDeliveryRun = (client: DriverCustomer, runKey: string, runNumber: number) => {
    playBeep(450, 'sawtooth', 0.05);
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
      syncTimeoutRef.current = null;
    }

    const removedKeys = [runKey];
    markDeliveryAsDeleted(selectedDate, deliveryShift, runKey);
    dirtyKeysRef.current.delete(runKey);
    hasPendingFlushRef.current = dirtyKeysRef.current.size > 0;

    const updated = { ...dailyQuantitiesRef.current };
    delete updated[runKey];
    dailyQuantitiesRef.current = updated;
    setDailyQuantities(updated);
    saveDailyDeliverySheet(selectedDate, updated, deliveryShift);

    const cleanedPayload = buildCleanPayload(updated);
    const nowIso = new Date().toISOString();
    saveDailyDeliveryToFirestore(selectedDate, deliveryShift, cleanedPayload).catch(console.warn);
    syncWithCloud({
      dailyDeliveries: [{
        date: selectedDate,
        shift: deliveryShift,
        quantities: cleanedPayload,
        deletedClientIds: removedKeys,
        updatedAt: nowIso
      }]
    }).catch(console.warn);
    broadcastDailyDeliveryPusher(selectedDate, deliveryShift, cleanedPayload, removedKeys).catch(console.warn);

    const updatedMeta = { ...deliveryRunMeta };
    delete updatedMeta[runKey];
    setDeliveryRunMeta(updatedMeta);
    saveDeliveryRunMeta(selectedDate, deliveryShift, updatedMeta);

    const ticketId = `rep_${selectedDate}_${deliveryShift}_${runKey}`;
    const currentTickets = loadTickets();
    const filtered = currentTickets.filter(t => t.id !== ticketId);
    saveTickets(filtered, true);
    deleteSaleTicketFromFirestore(ticketId).catch(() => {});
    notifyCloudDeletion('tickets', [ticketId]).catch(() => {});
    if (onDeleteTicket) onDeleteTicket(ticketId);

    setActiveRunPerClient(prev => ({ ...prev, [client.id]: client.id }));
    window.dispatchEvent(new Event('dailyDeliveryUpdated'));
    showToast(`🗑️ Entrega #${runNumber} de ${client.name} eliminada`);
  };

  const handleDeleteDeliveryRun = (client: DriverCustomer, runKey: string, runNumber: number) => {
    setConfirmModal({
      title: `Eliminar Entrega #${runNumber}`,
      message: `¿Eliminar la entrega #${runNumber} de "${client.name}" en este turno?`,
      confirmLabel: 'Sí, Eliminar',
      onConfirm: () => executeDeleteDeliveryRun(client, runKey, runNumber)
    });
  };

  // Construir objeto SaleTicket oficial para vincular a Historial de Ventas, Caja y Firestore
  const buildDeliverySaleTicket = (
    client: DriverCustomer,
    runKey: string = client.id,
    overrideQuantities?: Record<string, number>,
    runMeta?: { deliveryNumber?: number; time?: string }
  ): SaleTicket | null => {
    const clientQty = overrideQuantities || dailyQuantities[runKey] || {};
    const { totalPieces, totalAmount, itemsSummary } = getClientTotals(client, clientQty);
    if (totalPieces === 0) return null;

    const deliveryNumber = runMeta?.deliveryNumber || (runKey === client.id ? 1 : (parseInt(runKey.split('__run_')[1] || '1', 10) || 1));
    const runTime = runMeta?.time || (deliveryShift === 'madrugada' ? '05:30' : (deliveryShift === 'manana' ? '07:00' : '13:30'));
    const driverName = client.driverId === 'osvaldo' ? 'Osvaldo' : 'Simón';
    const ticketId = runKey === client.id ? `rep_${selectedDate}_${deliveryShift}_${client.id}` : `rep_${selectedDate}_${deliveryShift}_${runKey}`;
    const folioSuffix = deliveryNumber > 1 ? `-V${deliveryNumber}` : '';
    const folioCode = `${client.driverId === 'osvaldo' ? 'OSV' : 'SIM'}-${client.name.replace(/[^a-zA-Z0-9]/g, '').substring(0, 4).toUpperCase()}${folioSuffix}`;

    const [yy, mm, dd] = selectedDate.split('-').map(Number);
    const totalMins = parseTimeToMinutes(runTime);
    const localDt = new Date(yy, (mm || 1) - 1, dd || 1, Math.floor(totalMins / 60), totalMins % 60, 0);
    const localIsoTimestamp = !isNaN(localDt.getTime()) ? localDt.toISOString() : new Date().toISOString();

    const ticketItems: TicketItem[] = itemsSummary.map(it => ({
      id: `it_${ticketId}_${it.name.replace(/\s+/g, '_')}`,
      name: it.name,
      price: it.unitPrice,
      quantity: it.quantity,
      total: it.total
    }));

    const ticket: SaleTicket = {
      id: ticketId,
      folio: `REP-${folioCode}-${selectedDate.replace(/-/g, '')}`,
      timestamp: localIsoTimestamp,
      date: selectedDate,
      time: runTime,
      items: ticketItems,
      subtotal: totalAmount,
      discount: 0,
      total: totalAmount,
      paymentMethod: 'efectivo',
      amountPaid: totalAmount,
      change: 0,
      customerName: deliveryNumber > 1 ? `${client.name} (Entrega #${deliveryNumber})` : client.name,
      customerPhone: client.phone || '',
      pointsEarned: 0,
      pointsRedeemed: 0,
      cashier: `Reparto (${driverName})`,
      shift: deliveryShift === 'tarde' ? 'turno2' : 'turno1',
      driverId: client.driverId,
      driverName,
      isDelivery: true,
      deliveryShift,
      deliveryDate: selectedDate,
      deliveryStatus: 'cargado'
    };

    return ticket;
  };

  // Vincular y sincronizar un cliente / entrega individual con Caja, Historial y Firestore
  const syncClientToCashAndHistory = (
    client: DriverCustomer,
    runKey: string = client.id,
    overrideQuantities?: Record<string, number>,
    runMeta?: { deliveryNumber?: number; time?: string }
  ) => {
    const ticket = buildDeliverySaleTicket(client, runKey, overrideQuantities, runMeta);
    const ticketId = runKey === client.id ? `rep_${selectedDate}_${deliveryShift}_${client.id}` : `rep_${selectedDate}_${deliveryShift}_${runKey}`;
    const currentTickets = loadTickets();

    if (!ticket) {
      // Si ya no tiene piezas, eliminar ticket existente de almacenamiento local y Firestore
      const filtered = currentTickets.filter(t => t.id !== ticketId);
      if (filtered.length !== currentTickets.length) {
        saveTickets(filtered, true);
        deleteSaleTicketFromFirestore(ticketId).catch(() => {});
        if (onDeleteTicket) onDeleteTicket(ticketId);
      }
      return null;
    }

    // Guardar / actualizar en almacenamiento local de forma inmediata
    const merged = mergeTickets([ticket], currentTickets);
    saveTickets(merged);

    // Notificar a App.tsx para que actualice en memoria Caja e Historial
    if (onSaveTicket) {
      onSaveTicket(ticket);
    }

    // Persistir directamente a Firestore en la colección 'tickets' para visibilidad global
    saveSaleTicketToFirestore(ticket).catch((err) => {
      console.warn('Error syncing delivery ticket to Firestore:', err);
    });

    return ticket;
  };

  // Helper limpio para depurar payload (solo panes con piezas > 0)
  const buildCleanPayload = (source: Record<string, Record<string, number>>): Record<string, Record<string, number>> => {
    const cleaned: Record<string, Record<string, number>> = {};
    Object.entries(source || {}).forEach(([cId, breads]) => {
      const activeBreads: Record<string, number> = {};
      Object.entries(breads || {}).forEach(([bName, bQty]) => {
        if (Number(bQty) > 0) activeBreads[bName] = Number(bQty);
      });
      if (Object.keys(activeBreads).length > 0) {
        cleaned[cId] = activeBreads;
      }
    });
    return cleaned;
  };

  // Vincular y sincronizar TODOS los clientes cargados hacia Caja, Historial, /api/sync y Firestore
  const handleSyncAllToCashAndHistory = async () => {
    setIsLiveSyncing(true);
    playCashSound();
    let syncedCount = 0;
    let totalAmountSynced = 0;

    const cleanedPayload = buildCleanPayload(dailyQuantities);

    // 1. Guardar hoja completa en servidor (/api/sync -> Supabase) y Firestore
    const [fsOk, cloudRes] = await Promise.all([
      saveDailyDeliveryToFirestore(selectedDate, deliveryShift, cleanedPayload).catch(() => false),
      syncWithCloud({
        dailyDeliveries: [{
          date: selectedDate,
          shift: deliveryShift,
          quantities: cleanedPayload,
          updatedAt: new Date().toISOString()
        }]
      }).catch(() => ({ success: false }))
    ]);
    broadcastDailyDeliveryPusher(selectedDate, deliveryShift, cleanedPayload).catch(() => {});

    // 2. Generar y unificar tickets de venta
    const currentTickets = loadTickets();
    const newTicketsToMerge: SaleTicket[] = [];

    deliveryClients.forEach(client => {
      const runs = getRunsForClient(client);
      runs.forEach(r => {
        const ticketId = r.runKey === client.id
          ? `rep_${selectedDate}_${deliveryShift}_${client.id}`
          : `rep_${selectedDate}_${deliveryShift}_${r.runKey}`;

        if (r.totalPieces > 0) {
          const ticket = buildDeliverySaleTicket(client, r.runKey, undefined, {
            deliveryNumber: r.deliveryNumber,
            time: r.time
          });
          if (ticket) {
            newTicketsToMerge.push(ticket);
            saveSaleTicketToFirestore(ticket).catch(() => {});
            syncedCount++;
            totalAmountSynced += ticket.total;
          }
        } else {
          deleteSaleTicketFromFirestore(ticketId).catch(() => {});
        }
      });
    });

    if (newTicketsToMerge.length > 0) {
      const merged = mergeTickets(newTicketsToMerge, currentTickets);
      saveTickets(merged);
      newTicketsToMerge.forEach(t => onSaveTicket && onSaveTicket(t));
      syncWithCloud({ tickets: newTicketsToMerge }).catch(() => {});
    }

    hasPendingFlushRef.current = false;
    dirtyKeysRef.current.clear();
    setIsLiveSyncing(false);
    if (fsOk || cloudRes?.success) {
      setLastSyncTime(new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showToast(`✅ ${syncedCount} repartos vinculados a Caja e Historial ($${totalAmountSynced.toFixed(2)}) y sincronizados en la nube.`);
    } else {
      showToast(`💾 ${syncedCount} repartos guardados localmente ($${totalAmountSynced.toFixed(2)}); reintentando nube...`);
    }
  };

  const dailyQuantitiesRef = React.useRef(dailyQuantities);
  useEffect(() => {
    dailyQuantitiesRef.current = dailyQuantities;
  }, [dailyQuantities]);

  // Vaciar guardado pendiente de forma segura (al terminar debounce, cambiar turno/fecha o desmontar)
  const flushDeliverySync = (
    dateStr: string,
    shiftStr: DeliveryShift,
    snapshot: Record<string, Record<string, number>>,
    editedKeys: string[]
  ) => {
    hasPendingFlushRef.current = false;
    const cleanedPayload = buildCleanPayload(snapshot);
    saveDailyDeliverySheet(dateStr, snapshot, shiftStr);

    Promise.all([
      saveDailyDeliveryToFirestore(dateStr, shiftStr, cleanedPayload).catch(() => false),
      syncWithCloud({
        dailyDeliveries: [{
          date: dateStr,
          shift: shiftStr,
          quantities: cleanedPayload,
          updatedAt: new Date().toISOString()
        }]
      }).catch(() => ({ success: false }))
    ]).then(([fsOk, cloudRes]) => {
      editedKeys.forEach(k => dirtyKeysRef.current.delete(k));
      setIsLiveSyncing(false);
      if (fsOk || cloudRes?.success) {
        setLastSyncTime(new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      }
    });

    broadcastDailyDeliveryPusher(dateStr, shiftStr, cleanedPayload).catch(() => {});

    // Vincular automáticamente los clientes editados a Caja, Historial y Supabase/Firestore
    editedKeys.forEach(runKey => {
      const targetClient = deliveryClients.find(c => c.id === runKey || runKey.startsWith(`${c.id}__run_`));
      if (!targetClient) return;
      const clientObj = snapshot[runKey] || {};
      const hasAnyBread = Object.values(clientObj).some(val => Number(val) > 0);
      const ticketId = runKey === targetClient.id
        ? `rep_${dateStr}_${shiftStr}_${targetClient.id}`
        : `rep_${dateStr}_${shiftStr}_${runKey}`;

      if (!hasAnyBread) {
        const currentTickets = loadTickets();
        const filtered = currentTickets.filter(t => t.id !== ticketId);
        if (filtered.length !== currentTickets.length) {
          saveTickets(filtered, true);
          deleteSaleTicketFromFirestore(ticketId).catch(() => {});
          if (onDeleteTicket) onDeleteTicket(ticketId);
        }
      } else if (dateStr === selectedDate && shiftStr === deliveryShift) {
        const runNum = runKey === targetClient.id ? 1 : (parseInt(runKey.split('__run_')[1] || '1', 10) || 1);
        const runMeta = deliveryRunMeta[runKey];
        syncClientToCashAndHistory(targetClient, runKey, clientObj, {
          deliveryNumber: runNum,
          time: runMeta?.time
        });
      }
    });
  };

  // Combinar snapshot remoto sin borrar capturas locales activas ni revivir eliminaciones explícitas
  const applyRemoteQuantitiesSafely = (remoteQuantities: Record<string, Record<string, number>>) => {
    const deletedSet = getDeletedDeliveryKeys();
    const recentlyEdited = Date.now() - lastLocalEditMsRef.current < 3000;

    setDailyQuantities(prev => {
      const next = mergeDailyDeliverySheets(prev, remoteQuantities, selectedDate, deliveryShift);
      for (const dirtyKey of dirtyKeysRef.current) {
        if (prev[dirtyKey]) {
          next[dirtyKey] = { ...prev[dirtyKey] };
        }
      }
      if (recentlyEdited || hasPendingFlushRef.current) {
        for (const [k, v] of Object.entries(prev)) {
          if (v && typeof v === 'object' && Object.keys(v).length > 0 && dirtyKeysRef.current.has(k)) {
            next[k] = { ...(v as Record<string, number>) };
          }
        }
      }
      for (const k of Object.keys(next)) {
        if (deletedSet.has(`${selectedDate}_${deliveryShift}_${k}`) && !dirtyKeysRef.current.has(k)) {
          delete next[k];
        }
      }
      dailyQuantitiesRef.current = next;
      saveDailyDeliverySheet(selectedDate, next, deliveryShift);
      return next;
    });
  };

  // 1. Cargar cantidades guardadas al cambiar fecha o turno + Escuchar en tiempo real de Firestore/Nube
  useEffect(() => {
    dirtyKeysRef.current.clear();
    hasPendingFlushRef.current = false;

    const local = getDailyDeliverySheet(selectedDate, deliveryShift);
    setDailyQuantities(local);

    // Sincronizar directo desde Supabase hojas de reparto, clientes de reparto y liquidaciones
    syncDailyDeliveriesFromCloud([selectedDate])
      .then(() => setOtherShiftsTick(t => t + 1))
      .catch(() => {});

    // También consultar en segundo plano los otros 2 turnos desde Firestore para tener la suma exacta de los 3 turnos
    const otherShifts: DeliveryShift[] = (['madrugada', 'manana', 'tarde'] as DeliveryShift[]).filter(
      sh => sh !== deliveryShift
    );
    otherShifts.forEach(sh => {
      fetchDailyDeliveryFromFirestore(selectedDate, sh)
        .then(remoteOther => {
          if (remoteOther && Object.keys(remoteOther).length > 0) {
            const localOther = getDailyDeliverySheet(selectedDate, sh);
            const mergedOther = mergeDailyDeliverySheets(localOther, remoteOther, selectedDate, sh);
            saveDailyDeliverySheet(selectedDate, mergedOther, sh);
            setOtherShiftsTick(t => t + 1);
          }
        })
        .catch(() => {});
    });

    fetchDailyDeliveryFromFirestore(selectedDate, deliveryShift).then(cloudQuantities => {
      if (cloudQuantities && !syncTimeoutRef.current && dirtyKeysRef.current.size === 0) {
        applyRemoteQuantitiesSafely(cloudQuantities);
      }
    });

    setIsLiveSyncing(true);
    const unsubscribeFirestore = subscribeToDailyDelivery(
      selectedDate,
      deliveryShift,
      (cloudQuantities) => {
        setIsLiveConnected(true);
        setIsLiveSyncing(false);
        setLastSyncTime(new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        if (cloudQuantities && !syncTimeoutRef.current && dirtyKeysRef.current.size === 0) {
          applyRemoteQuantitiesSafely(cloudQuantities);
        }
      }
    );

    const handleDailyDeliveryUpdated = () => {
      setOtherShiftsTick(t => t + 1);
      if (syncTimeoutRef.current || dirtyKeysRef.current.size > 0) return;
      const fresh = getDailyDeliverySheet(selectedDate, deliveryShift);
      dailyQuantitiesRef.current = fresh;
      setDailyQuantities(fresh);
    };
    window.addEventListener('dailyDeliveryUpdated', handleDailyDeliveryUpdated);

    const handleStorage = (e: StorageEvent) => {
      if (syncTimeoutRef.current || dirtyKeysRef.current.size > 0) return;
      const targetKey = deliveryShift === 'madrugada'
        ? `${DAILY_DELIVERY_PREFIX}${selectedDate}_madrugada`
        : (deliveryShift === 'tarde'
          ? `${DAILY_DELIVERY_PREFIX}${selectedDate}_tarde`
          : `${DAILY_DELIVERY_PREFIX}${selectedDate}`);
      if (e.key === targetKey && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed && typeof parsed === 'object') {
            applyRemoteQuantitiesSafely(parsed);
          }
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', handleStorage);

    const handleBeforeUnload = () => {
      saveDailyDeliverySheet(selectedDate, dailyQuantitiesRef.current, deliveryShift);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      unsubscribeFirestore();
      window.removeEventListener('dailyDeliveryUpdated', handleDailyDeliveryUpdated);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
        syncTimeoutRef.current = null;
      }
      // Si había ediciones sin enviar al desmontar o cambiar de fecha/turno, guardarlas de inmediato sin perderlas
      if (hasPendingFlushRef.current || dirtyKeysRef.current.size > 0) {
        const snapshot = dailyQuantitiesRef.current;
        const edited: string[] = Array.from(dirtyKeysRef.current);
        flushDeliverySync(selectedDate, deliveryShift, snapshot, edited);
      }
    };
  }, [selectedDate, deliveryShift]);

  // Forzar sincronización manual a Firestore, Servidor (/api/sync -> Supabase) y Pusher
  const handleForceSync = async () => {
    setIsLiveSyncing(true);
    playBeep(800, 'sine', 0.05);
    const cleaned = buildCleanPayload(dailyQuantities);
    saveDailyDeliverySheet(selectedDate, dailyQuantities, deliveryShift);
    const [fsOk, cloudRes] = await Promise.all([
      saveDailyDeliveryToFirestore(selectedDate, deliveryShift, cleaned).catch(() => false),
      syncWithCloud({
        dailyDeliveries: [{
          date: selectedDate,
          shift: deliveryShift,
          quantities: cleaned,
          updatedAt: new Date().toISOString()
        }]
      }).catch(() => ({ success: false }))
    ]);
    broadcastDailyDeliveryPusher(selectedDate, deliveryShift, cleaned).catch(() => {});
    hasPendingFlushRef.current = false;
    dirtyKeysRef.current.clear();
    setIsLiveSyncing(false);
    if (fsOk || cloudRes?.success) {
      setLastSyncTime(new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showToast('☁️ Repartos guardados y sincronizados en tiempo real con la nube');
    } else {
      showToast('⚠️ Datos guardados localmente, reconectando con la nube...');
    }
  };

  // Guardar cantidades en tiempo real (localStorage inmediato + /api/sync + Firestore debounced + Caja/Historial)
  // IMPORTANTE: Nunca marcar tombstone al poner 0 temporalmente mientras se edita una cantidad.
  const updateQuantity = (runKey: string, breadName: string, qty: number) => {
    const safeQty = Math.max(0, isNaN(qty) ? 0 : Math.round(qty));
    lastLocalEditMsRef.current = Date.now();
    dirtyKeysRef.current.add(runKey);
    hasPendingFlushRef.current = true;

    setDailyQuantities(prev => {
      const clientObj = { ...(prev[runKey] || {}) };
      clientObj[breadName] = safeQty;

      const hasAnyBread = Object.values(clientObj).some(val => Number(val) > 0);
      const updated = {
        ...prev,
        [runKey]: clientObj
      };
      dailyQuantitiesRef.current = updated;

      if (hasAnyBread) {
        unmarkDeliveryAsDeleted(selectedDate, deliveryShift, runKey);
      }

      // 1. Respaldo local inmediato de la hoja de repartos
      saveDailyDeliverySheet(selectedDate, updated, deliveryShift);

      // 2. Transmisión a la nube (/api/sync + Firestore + Pusher + Caja) con debounce rápido (350ms)
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
      }
      setIsLiveSyncing(true);
      const targetDate = selectedDate;
      const targetShift = deliveryShift;
      syncTimeoutRef.current = setTimeout(() => {
        syncTimeoutRef.current = null;
        const edited: string[] = Array.from(dirtyKeysRef.current);
        flushDeliverySync(targetDate, targetShift, dailyQuantitiesRef.current, edited);
      }, 350);

      return updated;
    });
  };

  // Lista viva de entregas que se van cargando (para la columna de cotejo en tiempo real)
  // Cada entrega/vuelta aparece como una fila independiente con su hora y nota de entrega previa
  const clientsWithOrders = useMemo(() => {
    const firstDeliveries: Array<{
      client: DriverCustomer;
      runKey: string;
      deliveryNumber: number;
      time: string;
      totalPieces: number;
      totalAmount: number;
      itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
      previousDeliveryNote?: string;
      dayAccumulatedPieces?: number;
      dayAccumulatedAmount?: number;
      isRepeated: boolean;
    }> = [];

    const repeatedDeliveries: Array<{
      client: DriverCustomer;
      runKey: string;
      deliveryNumber: number;
      time: string;
      totalPieces: number;
      totalAmount: number;
      itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
      previousDeliveryNote?: string;
      dayAccumulatedPieces?: number;
      dayAccumulatedAmount?: number;
      isRepeated: boolean;
    }> = [];

    deliveryClients.forEach(c => {
      const runs = getRunsForClient(c);
      const dayTotalPieces = runs.reduce((sum, r) => sum + r.totalPieces, 0);
      const dayTotalAmount = runs.reduce((sum, r) => sum + r.totalAmount, 0);

      runs.forEach(r => {
        if (r.totalPieces > 0) {
          const item = {
            client: c,
            runKey: r.runKey,
            deliveryNumber: r.deliveryNumber,
            time: r.time,
            totalPieces: r.totalPieces,
            totalAmount: r.totalAmount,
            itemsSummary: r.itemsSummary,
            previousDeliveryNote: r.previousDeliveryNote,
            dayAccumulatedPieces: dayTotalPieces,
            dayAccumulatedAmount: dayTotalAmount,
            isRepeated: r.deliveryNumber > 1
          };
          if (r.deliveryNumber === 1) {
            firstDeliveries.push(item);
          } else {
            repeatedDeliveries.push(item);
          }
        }
      });
    });

    // Ordenar las repetidas por deliveryNumber y hora
    repeatedDeliveries.sort((a, b) => a.deliveryNumber - b.deliveryNumber);

    // "coloca el primer pedido primero y el los siguientes en orden"
    return [...firstDeliveries, ...repeatedDeliveries];
  }, [deliveryClients, dailyQuantities, deliveryRunMeta]);

  // Filtrado de la lista cotejo de entregas
  const filteredChecklist = useMemo(() => {
    return clientsWithOrders.filter(item => {
      if (checklistDriverFilter !== 'todos' && item.client.driverId !== checklistDriverFilter) return false;
      if (checklistOnlyMismatches) {
        if (item.client.driverId !== 'osvaldo' && item.client.driverId !== 'simon') return false;
        const issue = getClientIssueForRun(item.client.driverId, item.runKey);
        const { isMismatch } = isClientRunMismatch(issue, item.totalAmount);
        if (!isMismatch) return false;
      }
      return true;
    });
  }, [clientsWithOrders, checklistDriverFilter, checklistOnlyMismatches, osvaldoShiftSettlement, simonShiftSettlement]);

  // Filtrado para la lista de captura de clientes (con búsqueda y filtros)
  const filteredClients = useMemo(() => {
    return deliveryClients.filter(c => {
      if (driverFilter !== 'todos' && c.driverId !== driverFilter) return false;

      const runs = getRunsForClient(c);
      const totalPieces = runs.reduce((sum, r) => sum + r.totalPieces, 0);
      if (completionFilter === 'cargados' && totalPieces === 0) return false;
      if (completionFilter === 'pendientes' && totalPieces > 0) return false;
      if (completionFilter === 'no_coincide') {
        if (c.driverId !== 'osvaldo' && c.driverId !== 'simon') return false;
        const hasAnyRunMismatch = runs.some(r => {
          const issue = getClientIssueForRun(c.driverId as 'osvaldo' | 'simon', r.runKey);
          return isClientRunMismatch(issue, r.totalAmount).isMismatch;
        });
        if (!hasAnyRunMismatch) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = c.name.toLowerCase().includes(q);
        const matchItems = getClientItems(c).some(it => it.breadName.toLowerCase().includes(q));
        if (!matchName && !matchItems) return false;
      }
      return true;
    });
  }, [deliveryClients, driverFilter, completionFilter, searchQuery, dailyQuantities, deliveryRunMeta, osvaldoShiftSettlement, simonShiftSettlement]);

  // Totales de Osvaldo (incluye todas las vueltas, primeras entregas primero y siguientes en orden)
  const osvaldoTotals = useMemo(() => {
    let pieces = 0;
    let amount = 0;
    const firstSummaries: Array<{
      clientName: string;
      itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
      clientTotal: number;
      clientPieces: number;
      deliveryNumber?: number;
      deliveryTime?: string;
      previousDeliveryNote?: string;
    }> = [];
    const repeatedSummaries: Array<{
      clientName: string;
      itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
      clientTotal: number;
      clientPieces: number;
      deliveryNumber?: number;
      deliveryTime?: string;
      previousDeliveryNote?: string;
    }> = [];

    deliveryClients.filter(c => c.driverId === 'osvaldo').forEach(c => {
      const runs = getRunsForClient(c);
      runs.forEach(r => {
        if (r.totalPieces > 0) {
          pieces += r.totalPieces;
          amount += r.totalAmount;
          const summary = {
            clientName: r.deliveryNumber > 1 ? `${c.name} (Vuelta #${r.deliveryNumber})` : c.name,
            itemsSummary: r.itemsSummary,
            clientTotal: r.totalAmount,
            clientPieces: r.totalPieces,
            deliveryNumber: r.deliveryNumber,
            deliveryTime: r.time,
            previousDeliveryNote: r.previousDeliveryNote
          };
          if (r.deliveryNumber === 1) {
            firstSummaries.push(summary);
          } else {
            repeatedSummaries.push(summary);
          }
        }
      });
    });

    repeatedSummaries.sort((a, b) => (a.deliveryNumber || 1) - (b.deliveryNumber || 1));
    const clientSummaries = [...firstSummaries, ...repeatedSummaries];

    return { pieces, amount, clientSummaries };
  }, [deliveryClients, dailyQuantities, deliveryRunMeta]);

  // Totales de Simón (incluye todas las vueltas, primeras entregas primero y siguientes en orden)
  const simonTotals = useMemo(() => {
    let pieces = 0;
    let amount = 0;
    const firstSummaries: Array<{
      clientName: string;
      itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
      clientTotal: number;
      clientPieces: number;
      deliveryNumber?: number;
      deliveryTime?: string;
      previousDeliveryNote?: string;
    }> = [];
    const repeatedSummaries: Array<{
      clientName: string;
      itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
      clientTotal: number;
      clientPieces: number;
      deliveryNumber?: number;
      deliveryTime?: string;
      previousDeliveryNote?: string;
    }> = [];

    deliveryClients.filter(c => c.driverId === 'simon').forEach(c => {
      const runs = getRunsForClient(c);
      runs.forEach(r => {
        if (r.totalPieces > 0) {
          pieces += r.totalPieces;
          amount += r.totalAmount;
          const summary = {
            clientName: r.deliveryNumber > 1 ? `${c.name} (Vuelta #${r.deliveryNumber})` : c.name,
            itemsSummary: r.itemsSummary,
            clientTotal: r.totalAmount,
            clientPieces: r.totalPieces,
            deliveryNumber: r.deliveryNumber,
            deliveryTime: r.time,
            previousDeliveryNote: r.previousDeliveryNote
          };
          if (r.deliveryNumber === 1) {
            firstSummaries.push(summary);
          } else {
            repeatedSummaries.push(summary);
          }
        }
      });
    });

    repeatedSummaries.sort((a, b) => (a.deliveryNumber || 1) - (b.deliveryNumber || 1));
    const clientSummaries = [...firstSummaries, ...repeatedSummaries];

    return { pieces, amount, clientSummaries };
  }, [deliveryClients, dailyQuantities, deliveryRunMeta]);

  // Desglose de piezas por pan para Osvaldo (bolillos, teleras, rellenos, etc.)
  const osvaldoBreadBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    osvaldoTotals.clientSummaries.forEach(c => {
      (c.itemsSummary || []).forEach(it => {
        const name = (it.name || 'Pan').trim();
        map[name] = (map[name] || 0) + it.quantity;
      });
    });
    return map;
  }, [osvaldoTotals]);

  // Desglose de piezas por pan para Simón (bolillos, teleras, rellenos, etc.)
  const simonBreadBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    simonTotals.clientSummaries.forEach(c => {
      (c.itemsSummary || []).forEach(it => {
        const name = (it.name || 'Pan').trim();
        map[name] = (map[name] || 0) + it.quantity;
      });
    });
    return map;
  }, [simonTotals]);

  // Gran Total del Turno Activo
  const grandTotalAmount = osvaldoTotals.amount + simonTotals.amount;
  const grandTotalPieces = osvaldoTotals.pieces + simonTotals.pieces;
  const totalClientsServed = osvaldoTotals.clientSummaries.length + simonTotals.clientSummaries.length;

  // Evaluación de coincidencias y comentarios del turno activo (Simón y Osvaldo)
  const osvaldoMismatchEval = useMemo(
    () => evaluateDriverShiftMismatch(osvaldoShiftSettlement, osvaldoTotals.amount),
    [osvaldoShiftSettlement, osvaldoTotals.amount]
  );
  const simonMismatchEval = useMemo(
    () => evaluateDriverShiftMismatch(simonShiftSettlement, simonTotals.amount),
    [simonShiftSettlement, simonTotals.amount]
  );

  const activeShiftMismatchCount = useMemo(() => {
    let count = 0;
    if (osvaldoMismatchEval.mismatchedClients.length > 0) {
      count += osvaldoMismatchEval.mismatchedClients.length;
    } else if (osvaldoMismatchEval.hasMismatch) {
      count += 1;
    }
    if (simonMismatchEval.mismatchedClients.length > 0) {
      count += simonMismatchEval.mismatchedClients.length;
    } else if (simonMismatchEval.hasMismatch) {
      count += 1;
    }
    return count;
  }, [osvaldoMismatchEval, simonMismatchEval]);

  const activeShiftHasAnyMismatch = osvaldoMismatchEval.hasMismatch || simonMismatchEval.hasMismatch;

  // Suma combinada de los 3 turnos del día (Madrugada + Mañana + Tarde) para ver el total sin calculadora
  const allShiftsDayTotals = useMemo(() => {
    const shifts: DeliveryShift[] = ['madrugada', 'manana', 'tarde'];
    const byShift: Record<
      DeliveryShift,
      {
        amount: number;
        pieces: number;
        osvaldoAmount: number;
        osvaldoPieces: number;
        simonAmount: number;
        simonPieces: number;
      }
    > = {
      madrugada: { amount: 0, pieces: 0, osvaldoAmount: 0, osvaldoPieces: 0, simonAmount: 0, simonPieces: 0 },
      manana: { amount: 0, pieces: 0, osvaldoAmount: 0, osvaldoPieces: 0, simonAmount: 0, simonPieces: 0 },
      tarde: { amount: 0, pieces: 0, osvaldoAmount: 0, osvaldoPieces: 0, simonAmount: 0, simonPieces: 0 },
    };

    for (const sh of shifts) {
      if (sh === deliveryShift) {
        byShift[sh] = {
          amount: osvaldoTotals.amount + simonTotals.amount,
          pieces: osvaldoTotals.pieces + simonTotals.pieces,
          osvaldoAmount: osvaldoTotals.amount,
          osvaldoPieces: osvaldoTotals.pieces,
          simonAmount: simonTotals.amount,
          simonPieces: simonTotals.pieces,
        };
        continue;
      }

      const sheet = getDailyDeliverySheet(selectedDate, sh);
      const sheetKeys = Object.keys(sheet);
      for (const client of deliveryClients) {
        const prefix = `${client.id}__run_`;
        const runKeys = new Set<string>();
        if (sheet[client.id]) runKeys.add(client.id);
        for (const k of sheetKeys) {
          if (k === client.id || k.startsWith(prefix)) {
            runKeys.add(k);
          }
        }
        for (const rk of runKeys) {
          const totals = getClientTotals(client, sheet[rk] || {});
          if (totals.totalPieces > 0 || totals.totalAmount > 0) {
            byShift[sh].amount += totals.totalAmount;
            byShift[sh].pieces += totals.totalPieces;
            if (client.driverId === 'osvaldo') {
              byShift[sh].osvaldoAmount += totals.totalAmount;
              byShift[sh].osvaldoPieces += totals.totalPieces;
            } else if (client.driverId === 'simon') {
              byShift[sh].simonAmount += totals.totalAmount;
              byShift[sh].simonPieces += totals.totalPieces;
            }
          }
        }
      }
    }

    return {
      byShift,
      totalAmount: byShift.madrugada.amount + byShift.manana.amount + byShift.tarde.amount,
      totalPieces: byShift.madrugada.pieces + byShift.manana.pieces + byShift.tarde.pieces,
      osvaldoDayAmount: byShift.madrugada.osvaldoAmount + byShift.manana.osvaldoAmount + byShift.tarde.osvaldoAmount,
      osvaldoDayPieces: byShift.madrugada.osvaldoPieces + byShift.manana.osvaldoPieces + byShift.tarde.osvaldoPieces,
      simonDayAmount: byShift.madrugada.simonAmount + byShift.manana.simonAmount + byShift.tarde.simonAmount,
      simonDayPieces: byShift.madrugada.simonPieces + byShift.manana.simonPieces + byShift.tarde.simonPieces,
    };
  }, [selectedDate, deliveryShift, deliveryClients, osvaldoTotals, simonTotals, otherShiftsTick]);

  // Conteo de piezas para los botones switch de Madrugada, Mañana y Tarde
  const madrugadaPiecesCount = allShiftsDayTotals.byShift.madrugada.pieces || (
    deliveryShift === 'madrugada' ? grandTotalPieces : getDailyDeliveryPiecesCount(selectedDate, 'madrugada')
  );
  const mananaPiecesCount = allShiftsDayTotals.byShift.manana.pieces || (
    deliveryShift === 'manana' ? grandTotalPieces : getDailyDeliveryPiecesCount(selectedDate, 'manana')
  );
  const tardePiecesCount = allShiftsDayTotals.byShift.tarde.pieces || (
    deliveryShift === 'tarde' ? grandTotalPieces : getDailyDeliveryPiecesCount(selectedDate, 'tarde')
  );

  const fmtMX = (val: number) =>
    val.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const currentShiftLabel = deliveryShift === 'madrugada' 
    ? 'Madrugada (Pedidos Madrugada)' 
    : (deliveryShift === 'manana' ? 'Mañana (7:00 am a 1:00 pm)' : 'Tarde (1:00 pm a 10:00 pm)');

  // Cambiar fecha
  const changeDateByDays = (delta: number) => {
    playBeep(600, 'sine', 0.03);
    const d = new Date(`${selectedDate}T12:00:00`);
    d.setDate(d.getDate() + delta);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    setSelectedDate(`${year}-${month}-${day}`);
  };

  const showToast = (msg: string) => {
    setToastNotice(msg);
    setTimeout(() => setToastNotice(''), 3500);
  };

  // Imprimir Ticket Individual de una entrega/vuelta específica (SEPARADO)
  const handlePrintRunTicket = (item: {
    client: DriverCustomer;
    runKey: string;
    deliveryNumber: number;
    time: string;
    totalPieces: number;
    totalAmount: number;
    itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
    previousDeliveryNote?: string;
    dayAccumulatedPieces?: number;
    dayAccumulatedAmount?: number;
  }) => {
    playCashSound();
    if (item.totalPieces === 0) {
      showToast(`⚠️ Ingresa al menos una pieza para imprimir el ticket de ${item.client.name}`);
      return;
    }

    // Asegurar sincronización en Caja, Historial y Firestore
    syncClientToCashAndHistory(item.client, item.runKey, undefined, {
      deliveryNumber: item.deliveryNumber,
      time: item.time
    });

    const driverName = item.client.driverId === 'osvaldo' ? 'Osvaldo' : 'Simón';
    printDeliveryClientTicketDirectToPrinter(
      item.client.name,
      driverName,
      selectedDate,
      item.itemsSummary,
      item.totalAmount,
      item.totalPieces,
      settings,
      currentShiftLabel,
      {
        deliveryNumber: item.deliveryNumber,
        deliveryTime: item.time,
        previousDeliveryNote: item.previousDeliveryNote,
        dayAccumulatedPieces: item.dayAccumulatedPieces,
        dayAccumulatedAmount: item.dayAccumulatedAmount
      }
    );
    showToast(`🖨️ Imprimiendo ticket separado para ${item.client.name} (Entrega #${item.deliveryNumber} • ${item.time})`);
  };

  // Imprimir Ticket Individual por Cliente (Usa la vuelta activa seleccionada)
  const handlePrintClientTicket = (client: DriverCustomer) => {
    const activeKey = activeRunPerClient[client.id] || client.id;
    const runs = getRunsForClient(client);
    const currentRun = runs.find(r => r.runKey === activeKey) || runs[0];
    const dayTotalPieces = runs.reduce((sum, r) => sum + r.totalPieces, 0);
    const dayTotalAmount = runs.reduce((sum, r) => sum + r.totalAmount, 0);

    if (!currentRun || currentRun.totalPieces === 0) {
      showToast(`⚠️ Ingresa al menos una pieza para imprimir el ticket de ${client.name}`);
      return;
    }

    handlePrintRunTicket({
      client,
      runKey: currentRun.runKey,
      deliveryNumber: currentRun.deliveryNumber,
      time: currentRun.time,
      totalPieces: currentRun.totalPieces,
      totalAmount: currentRun.totalAmount,
      itemsSummary: currentRun.itemsSummary,
      previousDeliveryNote: currentRun.previousDeliveryNote,
      dayAccumulatedPieces: dayTotalPieces,
      dayAccumulatedAmount: dayTotalAmount
    });
  };

  // Imprimir Ticket Consolidado Osvaldo (primeros pedidos primero, siguientes en orden)
  const handlePrintConsolidatedOsvaldo = () => {
    playCashSound();
    if (osvaldoTotals.clientSummaries.length === 0) {
      showToast(`⚠️ No hay pedidos con piezas cargadas para Osvaldo en ${currentShiftLabel}.`);
      return;
    }

    // Asegurar que todos los clientes de Osvaldo y sus vueltas estén sincronizados en Caja e Historial
    deliveryClients.filter(c => c.driverId === 'osvaldo').forEach(c => {
      const runs = getRunsForClient(c);
      runs.forEach(r => {
        if (r.totalPieces > 0) {
          syncClientToCashAndHistory(c, r.runKey, undefined, {
            deliveryNumber: r.deliveryNumber,
            time: r.time
          });
        }
      });
    });

    printDriverConsolidatedTicketDirectToPrinter(
      'Osvaldo',
      selectedDate,
      osvaldoTotals.clientSummaries,
      osvaldoTotals.amount,
      osvaldoTotals.pieces,
      settings,
      currentShiftLabel
    );
    showToast(`🖨️ Consolidado Osvaldo (${currentShiftLabel}): ${osvaldoTotals.pieces} pzs • $${osvaldoTotals.amount.toFixed(2)}`);
  };

  // Imprimir Ticket Consolidado Simón (primeros pedidos primero, siguientes en orden)
  const handlePrintConsolidatedSimon = () => {
    playCashSound();
    if (simonTotals.clientSummaries.length === 0) {
      showToast(`⚠️ No hay pedidos con piezas cargadas para Simón en ${currentShiftLabel}.`);
      return;
    }

    // Asegurar que todos los clientes de Simón y sus vueltas estén sincronizados en Caja e Historial
    deliveryClients.filter(c => c.driverId === 'simon').forEach(c => {
      const runs = getRunsForClient(c);
      runs.forEach(r => {
        if (r.totalPieces > 0) {
          syncClientToCashAndHistory(c, r.runKey, undefined, {
            deliveryNumber: r.deliveryNumber,
            time: r.time
          });
        }
      });
    });

    printDriverConsolidatedTicketDirectToPrinter(
      'Simón',
      selectedDate,
      simonTotals.clientSummaries,
      simonTotals.amount,
      simonTotals.pieces,
      settings,
      currentShiftLabel
    );
    showToast(`🖨️ Consolidado Simón (${currentShiftLabel}): ${simonTotals.pieces} pzs • $${simonTotals.amount.toFixed(2)}`);
  };

  // Abrir Modal para Nuevo Cliente
  const handleOpenAddClient = () => {
    playBeep(700, 'sine', 0.03);
    setEditingClient(null);
    setFormDriverId(driverFilter === 'osvaldo' ? 'osvaldo' : 'simon');
    setFormClientName('');
    setFormPhone('');
    setFormAddress('');
    setFormBreadItems([
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]);
    setShowAddModal(true);
  };

  // Abrir Modal para Editar Cliente Existente
  const handleOpenEditClient = (c: DriverCustomer) => {
    playBeep(700, 'sine', 0.03);
    setEditingClient(c);
    setFormDriverId(c.driverId === 'osvaldo' ? 'osvaldo' : 'simon');
    setFormClientName(c.name);
    setFormPhone(c.phone || '');
    setFormAddress(c.address || '');
    setFormBreadItems(getClientItems(c));
    setShowAddModal(true);
  };

  // Guardar Cliente (Nuevo o Editado)
  const handleSaveClient = () => {
    if (!formClientName.trim()) {
      setFormClientError('Ingresa el nombre del cliente');
      return;
    }
    setFormClientError('');

    playCashSound();
    const validItems = formBreadItems
      .filter(it => it.breadName.trim() !== '')
      .map(it => ({
        breadName: it.breadName.trim(),
        unitPrice: Number(it.unitPrice) || 0
      }));

    if (validItems.length === 0) {
      validItems.push({ breadName: 'Bolillo', unitPrice: 4.00 });
    }

    const nowIso = new Date().toISOString();
    const cleanClientName = formClientName.trim();

    if (editingClient) {
      // Modificar existente
      let updatedClientObj: DriverCustomer | null = null;
      const updated = driverCustomers.map(c => {
        if (c.id === editingClient.id) {
          const mod: DriverCustomer = {
            ...c,
            name: cleanClientName,
            driverId: formDriverId,
            phone: formPhone.trim() || undefined,
            address: formAddress.trim() || undefined,
            items: validItems,
            updatedAt: nowIso
          };
          updatedClientObj = mod;
          return mod;
        }
        return c;
      });
      onUpdateDriverCustomers(updated);
      saveDriverCustomers(updated);
      if (updatedClientObj) {
        saveDriverCustomerToFirestore(updatedClientObj).catch(console.warn);
        syncWithCloud({ driverCustomers: [updatedClientObj] }).catch(console.warn);
      }
      showToast(`✅ Cliente "${cleanClientName}" actualizado correctamente`);
    } else {
      // Evitar crear clientes duplicados si ya existe uno homologable (Cremeria angeles "1" y "2" permanecen separados)
      const resolvedCanonId = resolveCanonicalDriverCustomerId({ name: cleanClientName });
      const normNewName = normalizeDriverCustomerNameKey(cleanClientName);
      const existingMatch = driverCustomers.find(
        c =>
          (resolvedCanonId && c.id === resolvedCanonId) ||
          (normNewName && normalizeDriverCustomerNameKey(c.name) === normNewName)
      );

      if (existingMatch) {
        const mergedClient: DriverCustomer = {
          ...existingMatch,
          driverId: formDriverId,
          phone: formPhone.trim() || existingMatch.phone,
          address: formAddress.trim() || existingMatch.address,
          items: mergeDriverCustomerBreadItems(existingMatch.items || [], validItems),
          updatedAt: nowIso
        };
        const updated = driverCustomers.map(c => (c.id === existingMatch.id ? mergedClient : c));
        onUpdateDriverCustomers(updated);
        saveDriverCustomers(updated);
        saveDriverCustomerToFirestore(mergedClient).catch(console.warn);
        syncWithCloud({ driverCustomers: [mergedClient] }).catch(console.warn);
        showToast(`✅ Cliente "${existingMatch.name}" actualizado (se evitó duplicar el registro)`);
      } else {
        // Crear nuevo cliente
        const newId = `dc_${formDriverId}_${Date.now()}`;
        const newClient: DriverCustomer = {
          id: newId,
          name: cleanClientName,
          driverId: formDriverId,
          customerType: 'reparto',
          phone: formPhone.trim() || undefined,
          address: formAddress.trim() || undefined,
          items: validItems,
          updatedAt: nowIso
        };
        const updated = [...driverCustomers, newClient];
        onUpdateDriverCustomers(updated);
        saveDriverCustomers(updated);
        saveDriverCustomerToFirestore(newClient).catch(console.warn);
        syncWithCloud({ driverCustomers: [newClient] }).catch(console.warn);
        showToast(`✅ Nuevo cliente "${cleanClientName}" agregado a ${formDriverId === 'osvaldo' ? 'Osvaldo' : 'Simón'}`);
      }
    }

    setShowAddModal(false);
  };

  // Eliminar Cliente
  const executeDeleteClient = (c: DriverCustomer) => {
    playBeep(450, 'sawtooth', 0.05);
    markDriverCustomerAsDeleted(c.id);
    const updated = driverCustomers.filter(item => item.id !== c.id);
    onUpdateDriverCustomers(updated);
    saveDriverCustomers(updated);
    deleteDriverCustomerFromFirestore(c.id).catch(console.warn);
    notifyCloudDeletion('driverCustomers', [c.id]).catch(console.warn);
    showToast(`🗑️ Cliente "${c.name}" eliminado`);
  };

  const handleDeleteClient = (c: DriverCustomer) => {
    setConfirmModal({
      title: 'Eliminar Cliente de Reparto',
      message: `¿Eliminar al cliente "${c.name}" de la lista de reparto?`,
      confirmLabel: 'Sí, Eliminar',
      onConfirm: () => executeDeleteClient(c)
    });
  };

  // Limpiar / Eliminar todos los pedidos cargados de un cliente en este turno (incluyendo todas sus vueltas y alias)
  const executeClearClient = (c: DriverCustomer) => {
    playBeep(450, 'sawtooth', 0.05);

    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
      syncTimeoutRef.current = null;
    }

    const clientId = c.id;
    const baseIdsToClear = new Set<string>([
      clientId,
      ...getAliasesForCanonicalDriverCustomer(clientId)
    ]);

    const matchesClientOrRun = (k: string): boolean => {
      for (const bid of baseIdsToClear) {
        if (k === bid || k.startsWith(`${bid}__run_`)) return true;
      }
      return false;
    };

    const removedKeysSet = new Set<string>(baseIdsToClear);
    Object.keys(dailyQuantitiesRef.current || {}).forEach(k => {
      if (matchesClientOrRun(k)) removedKeysSet.add(k);
    });
    Object.keys(deliveryRunMeta || {}).forEach(k => {
      if (matchesClientOrRun(k)) removedKeysSet.add(k);
    });
    const removedKeys = Array.from(removedKeysSet);

    (Array.from(dirtyKeysRef.current) as string[]).forEach(k => {
      if (matchesClientOrRun(k)) dirtyKeysRef.current.delete(k);
    });
    hasPendingFlushRef.current = dirtyKeysRef.current.size > 0;

    // 1. Marcar lápida con timestamp para client.id, todas sus vueltas y posibles alias antiguos
    removedKeys.forEach(k => markDeliveryAsDeleted(selectedDate, deliveryShift, k));

    // 2. Limpiar cantidades de forma síncrona en ref, estado y localStorage
    const updated = { ...dailyQuantitiesRef.current };
    removedKeys.forEach(k => {
      delete updated[k];
    });
    dailyQuantitiesRef.current = updated;
    setDailyQuantities(updated);
    saveDailyDeliverySheet(selectedDate, updated, deliveryShift);

    // 3. Una sola escritura autoritativa hacia Firestore/Supabase, Servidor y Pusher con deletedClientIds
    const cleanedPayload = buildCleanPayload(updated);
    const nowIso = new Date().toISOString();
    saveDailyDeliveryToFirestore(selectedDate, deliveryShift, cleanedPayload).catch(console.warn);
    syncWithCloud({
      dailyDeliveries: [{
        date: selectedDate,
        shift: deliveryShift,
        quantities: cleanedPayload,
        deletedClientIds: removedKeys,
        updatedAt: nowIso
      }]
    }).catch(console.warn);
    broadcastDailyDeliveryPusher(selectedDate, deliveryShift, cleanedPayload, removedKeys).catch(console.warn);

    // 4. Limpiar deliveryRunMeta
    const updatedMeta = { ...deliveryRunMeta };
    Object.keys(updatedMeta).forEach(k => {
      if (matchesClientOrRun(k)) {
        delete updatedMeta[k];
      }
    });
    setDeliveryRunMeta(updatedMeta);
    saveDeliveryRunMeta(selectedDate, deliveryShift, updatedMeta);

    // 5. Eliminar tickets de venta asociados para este cliente en Caja, Historial y Firestore
    const currentTickets = loadTickets();
    const removedTicketIds: string[] = [];
    const normClientName = normalizeDriverCustomerNameKey(c.name);
    const filtered = currentTickets.filter(t => {
      for (const k of removedKeys) {
        if (t.id === `rep_${selectedDate}_${deliveryShift}_${k}` || t.id.startsWith(`rep_${selectedDate}_${deliveryShift}_${k}__run_`)) {
          removedTicketIds.push(t.id);
          return false;
        }
      }
      const normTicketName = normalizeDriverCustomerNameKey(t.customerName || '');
      if (
        t.isDelivery &&
        t.deliveryDate === selectedDate &&
        (t.deliveryShift === deliveryShift ||
          (deliveryShift === 'madrugada' && t.shift === 'turno1') ||
          (deliveryShift === 'manana' && t.shift === 'turno1') ||
          (deliveryShift === 'tarde' && t.shift === 'turno2')) &&
        (baseIdsToClear.has(String((t as any).customerId || '')) ||
          (normClientName && normTicketName && (normTicketName === normClientName || normTicketName.startsWith(normClientName))))
      ) {
        removedTicketIds.push(t.id);
        return false;
      }
      return true;
    });
    saveTickets(filtered, true);
    const ticketIdsToDelete = Array.from(new Set([
      ...removedTicketIds,
      `rep_${selectedDate}_${deliveryShift}_${clientId}`
    ]));
    ticketIdsToDelete.forEach(tid => {
      deleteSaleTicketFromFirestore(tid).catch(() => {});
      if (onDeleteTicket) onDeleteTicket(tid);
    });
    if (ticketIdsToDelete.length > 0) {
      notifyCloudDeletion('tickets', ticketIdsToDelete).catch(() => {});
    }

    setActiveRunPerClient(prev => {
      const next = { ...prev };
      delete next[clientId];
      return next;
    });

    window.dispatchEvent(new Event('dailyDeliveryUpdated'));
    showToast(`🗑️ Pedidos de "${c.name}" eliminados permanentemente`);
  };

  const handleClearClient = (c: DriverCustomer) => {
    setConfirmModal({
      title: 'Limpiar Pedidos del Cliente',
      message: `¿Eliminar y borrar todos los pedidos cargados para "${c.name}" en este turno?`,
      confirmLabel: 'Sí, Borrar Pedidos',
      onConfirm: () => executeClearClient(c)
    });
  };

  // Ajustar cantidad rápida (+1, -1, +10, -10)
  const adjustQty = (clientId: string, breadName: string, delta: number) => {
    playBeep(delta > 0 ? 800 : 500, 'sine', 0.02);
    const current = (dailyQuantities[clientId] || {})[breadName] || 0;
    const next = Math.max(0, current + delta);
    updateQuantity(clientId, breadName, next);
  };

  // Helper de Formateo de Fecha Amigable
  const formatDayDateText = (dateStr: string) => {
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        const weekdayFull = d.toLocaleDateString('es-MX', { weekday: 'long' });
        const weekdayShort = d.toLocaleDateString('es-MX', { weekday: 'short' });
        const monthFull = d.toLocaleDateString('es-MX', { month: 'long' });
        const monthShort = d.toLocaleDateString('es-MX', { month: 'short' });
        const dayNum = String(d.getDate());
        const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
        return {
          weekdayFull: cap(weekdayFull),
          weekdayShort: cap(weekdayShort),
          dayNum,
          monthFull: cap(monthFull),
          monthShort: cap(monthShort),
          shortLabel: `${cap(weekdayFull)} ${dayNum} ${cap(monthShort)}`,
          fullLabel: `${cap(weekdayFull)}, ${dayNum} de ${cap(monthFull)}`
        };
      }
    } catch (e) {}
    return {
      weekdayFull: '',
      weekdayShort: '',
      dayNum: '',
      monthFull: '',
      monthShort: '',
      shortLabel: dateStr,
      fullLabel: dateStr
    };
  };

  // Fechas de referencia
  const todayStr = getTodayString();
  const tomorrowStr = getTomorrowString();
  const targetDateInfo = useMemo(() => formatDayDateText(selectedDate), [selectedDate]);
  const tomorrowDateInfo = useMemo(() => formatDayDateText(tomorrowStr), [tomorrowStr]);
  const todayDateInfo = useMemo(() => formatDayDateText(todayStr), [todayStr]);

  // Textos dinámicos solicitados para los 3 botones de Turno
  const madrugadaShiftButtonText = useMemo(() => {
    if (selectedDate === todayStr) {
      return `Hoy Mañana (Pedidos de la madrugada)`;
    }
    if (selectedDate === tomorrowStr) {
      return `Mañana (Pedidos de la madrugada)`;
    }
    return `Madrugada (Pedidos de la madrugada)`;
  }, [selectedDate, tomorrowStr, todayStr]);

  const morningShiftButtonText = useMemo(() => {
    if (selectedDate === todayStr) {
      return `Hoy Mañana 7:00 a 1:00 pm`;
    }
    if (selectedDate === tomorrowStr) {
      return `Mañana 7:00 a 1:00 pm`;
    }
    return `Mañana 7:00 a 1:00 pm`;
  }, [selectedDate, tomorrowStr, todayStr]);

  const afternoonShiftButtonText = useMemo(() => {
    if (selectedDate === todayStr) {
      return `Hoy de 1:00pm a 10:00 pm`;
    }
    if (selectedDate === tomorrowStr) {
      return `Tarde de 1:00pm a 10:00 pm`;
    }
    return `Tarde de 1:00pm a 10:00 pm`;
  }, [selectedDate, tomorrowStr, todayStr]);

  // Enviar ticket individual por WhatsApp al cliente (acepta entrega/vuelta específica)
  const handleSendWhatsAppClientTicket = (client: DriverCustomer, runItem?: {
    deliveryNumber: number;
    time: string;
    totalPieces: number;
    totalAmount: number;
    itemsSummary: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
    previousDeliveryNote?: string;
  }) => {
    const runs = getRunsForClient(client);
    const activeKey = activeRunPerClient[client.id] || client.id;
    const currentRun = runItem || runs.find(r => r.runKey === activeKey) || runs[0];

    const { totalPieces, totalAmount, itemsSummary } = currentRun
      ? { totalPieces: currentRun.totalPieces, totalAmount: currentRun.totalAmount, itemsSummary: currentRun.itemsSummary }
      : getClientTotals(client);

    if (totalPieces === 0) {
      showToast(`⚠️ No hay piezas cargadas para ${client.name}`);
      return;
    }

    playCashSound();
    const driverName = client.driverId === 'osvaldo' ? 'Osvaldo' : 'Simón';
    const shiftLabel = deliveryShift === 'manana' ? 'Turno Mañana' : 'Turno Tarde';
    const dateFormatted = targetDateInfo.fullLabel;
    const deliveryNumber = currentRun?.deliveryNumber || 1;
    const deliveryTime = currentRun?.time || (deliveryShift === 'manana' ? '07:00 AM' : '04:00 PM');

    const itemsText = itemsSummary
      .map(it => `• *${it.quantity} pzs* ${it.name} ($${it.unitPrice.toFixed(2)} c/u) = *$${it.total.toFixed(2)}*`)
      .join('\n');

    let previousText = '';
    if (deliveryNumber > 1 && currentRun?.previousDeliveryNote) {
      previousText = `\n⚠️ *Entrega previa hoy:* ${currentRun.previousDeliveryNote}\n`;
    }

    const message = 
`🥖 *PANADERÍA SANTA FÉ* 🛵
*TICKET DE ENTREGA - REPARTO*
----------------------------------------
👤 *Cliente:* ${client.name}${deliveryNumber > 1 ? ` *(Entrega #${deliveryNumber})*` : ''}
📅 *Fecha:* ${dateFormatted}
⏰ *Hora:* ${deliveryTime} (${shiftLabel})
🛵 *Repartidor:* ${driverName}
----------------------------------------${previousText}
*DETALLE DEL PEDIDO:*
${itemsText}
----------------------------------------
📦 *Total Piezas:* ${totalPieces} pzs
💵 *TOTAL A PAGAR:* $${totalAmount.toFixed(2)}
----------------------------------------
¡Muchas gracias por su preferencia! 🥖✨
_Panadería Santa Fé • Calidad y Tradición_`;

    const phone = client.phone ? client.phone.replace(/\D/g, '') : '';
    const cleanPhone = phone.length === 10 ? `52${phone}` : phone;
    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;

    window.open(url, '_blank');
    showToast(`📲 Abriendo WhatsApp para ticket de ${client.name}`);
  };

  // Enviar ticket consolidado por WhatsApp a Osvaldo o a Simón
  const handleSendWhatsAppDriverTicket = (driverId: 'osvaldo' | 'simon') => {
    const isOsvaldo = driverId === 'osvaldo';
    const driverName = isOsvaldo ? 'Osvaldo' : 'Simón';
    const totals = isOsvaldo ? osvaldoTotals : simonTotals;

    if (totals.pieces === 0) {
      showToast(`⚠️ No hay repartos cargados para ${driverName} en esta fecha/turno.`);
      return;
    }

    playCashSound();
    const shiftLabel = deliveryShift === 'manana' ? 'Turno Mañana' : 'Turno Tarde';
    const dateFormatted = targetDateInfo.fullLabel;

    const clientListText = totals.clientSummaries.map((c, i) => {
      const breakdown = c.itemsSummary.map(it => `   • ${it.quantity} ${it.name} ($${it.unitPrice.toFixed(2)})`).join('\n');
      return `${i + 1}. *${c.clientName}* (${c.clientPieces} pzs) -> *$${c.clientTotal.toFixed(2)}*\n${breakdown}`;
    }).join('\n\n');

    const breadTotalsMap: Record<string, number> = {};
    totals.clientSummaries.forEach(c => {
      (c.itemsSummary || []).forEach(it => {
        const name = (it.name || 'Pan').trim();
        breadTotalsMap[name] = (breadTotalsMap[name] || 0) + Number(it.quantity || 0);
      });
    });

    const breadBreakdownText = Object.entries(breadTotalsMap)
      .filter(([_, qty]) => qty > 0)
      .map(([name, qty]) => `   • ${name}: ${qty} pzs`)
      .join('\n');

    const message = 
`🛵 *PANADERÍA SANTA FÉ* 🥖
*HOJA DE RUTA Y LIQUIDACIÓN CONSOLIDADA*
----------------------------------------
👤 *Repartidor:* ${driverName} (${isOsvaldo ? 'Ruta 1' : 'Ruta 2'})
📅 *Fecha:* ${dateFormatted}
⏰ *Turno:* ${shiftLabel}
----------------------------------------
📦 *CLIENTES A SURTIR (${totals.clientSummaries.length} entregas):*

${clientListText}

----------------------------------------
📊 *TOTAL PIEZAS:* ${totals.pieces} pzs
🥖 *RESUMEN DE PIEZAS A LLEVAR:*
${breadBreakdownText || '   • Sin piezas cargadas'}
💵 *MONTO TOTAL A LIQUIDAR:* $${totals.amount.toFixed(2)}
----------------------------------------
⚠️ *Nota:* Al terminar la ruta entregar este monto total a mostrador/caja. ¡Buen viaje y excelente reparto! 🥖🛵`;

    // Buscar teléfono del chofer
    const allDrivers = loadDrivers();
    const foundDriver = allDrivers.find(d => d.id === driverId);
    const driverPhone = foundDriver?.phone || (isOsvaldo ? '442 816 3291' : '442 765 4321');
    const cleanDigits = driverPhone.replace(/\D/g, '');
    const cleanPhone = cleanDigits.length === 10 ? `52${cleanDigits}` : cleanDigits;

    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;

    window.open(url, '_blank');
    showToast(`📲 Enviando reporte consolidado por WhatsApp a ${driverName}`);
  };

  return (
    <div className="space-y-2 max-w-[1650px] mx-auto pb-6">
      {/* Toast Notification */}
      {toastNotice && (
        <div className="fixed top-4 right-4 z-50 bg-slate-900 text-white px-3 py-2 rounded-xl shadow-2xl border-2 border-amber-400 font-bold text-xs animate-in slide-in-from-top-3 flex items-center gap-2">
          <span>{toastNotice}</span>
        </div>
      )}

      {/* 1. CABECERA PRINCIPAL COMPACTA: TÍTULO, SELECTOR DE DÍA Y SWITCH DE TURNO */}
      <div className="bg-white rounded-xl p-2 sm:p-2.5 shadow-2xs border border-slate-200 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          
          {/* Título & Badge */}
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-base shadow-2xs">
              🛵
            </div>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-base font-black text-slate-900 leading-tight">
                  Repartos
                </h1>
                <span className="bg-blue-100 text-blue-900 text-[10px] font-bold px-1.5 py-0.2 rounded border border-blue-200">
                  Mostrador
                </span>
                <span className="bg-emerald-100 text-emerald-900 text-[10px] font-bold px-1.5 py-0.2 rounded border border-emerald-300">
                  {clientsWithOrders.length} cargados
                </span>
                {activeShiftHasAnyMismatch && (
                  <button
                    type="button"
                    onClick={() => commentsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                    className="bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black px-2 py-0.5 rounded border border-rose-700 flex items-center gap-1 cursor-pointer shadow-2xs"
                    title="Ver lo que no coincide y sus comentarios"
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>{activeShiftMismatchCount} no coincide{activeShiftMismatchCount === 1 ? '' : 'n'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => commentsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold px-1.5 py-0.5 rounded border border-slate-300 flex items-center gap-1 cursor-pointer"
                  title="Ir al apartado de comentarios y diferencias"
                >
                  <MessageSquare className="w-3 h-3" />
                  <span>Comentarios</span>
                </button>
                <button
                  type="button"
                  id="open-repartos-agent-header-btn"
                  onClick={() => setIsRepartosAgentOpen(prev => !prev)}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded border flex items-center gap-1 cursor-pointer transition-colors ${
                    isRepartosAgentOpen
                      ? 'bg-slate-900 text-amber-300 border-slate-900 shadow-2xs'
                      : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                  }`}
                  title="Abrir Asistente de Repartos (IA)"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Asistente</span>
                </button>
              </div>
              <p className="text-[10.5px] text-slate-500 font-medium">
                {targetDateInfo.fullLabel} • <span className="text-slate-800 font-bold">{deliveryShift === 'madrugada' ? 'Turno Madrugada' : (deliveryShift === 'manana' ? 'Turno Mañana' : 'Turno Tarde')}</span>
              </p>
            </div>
          </div>

          {/* Selector de Fecha Rápido (Mañana por defecto, Hoy o Calendario) */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-50 p-1 rounded-xl border border-slate-200">
            <span className="text-[9.5px] font-bold uppercase text-slate-400 px-1">
              Entrega:
            </span>

            {/* Botón Hoy (Primero a la izquierda) */}
            <button
              type="button"
              onClick={() => {
                setSelectedDate(todayStr);
                playBeep(650, 'sine', 0.03);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                selectedDate === todayStr
                  ? 'bg-blue-600 text-white shadow-2xs font-black'
                  : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
              }`}
              title="Cargar pedidos para hoy"
            >
              Hoy ({todayDateInfo.weekdayShort} {todayDateInfo.dayNum})
            </button>

            {/* Botón Mañana (A la derecha) */}
            <button
              type="button"
              onClick={() => {
                setSelectedDate(tomorrowStr);
                playBeep(650, 'sine', 0.03);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                selectedDate === tomorrowStr
                  ? 'bg-blue-600 text-white shadow-2xs font-black'
                  : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
              }`}
              title="Cargar pedidos para mañana"
            >
              ⚡ Mañana ({tomorrowDateInfo.weekdayShort} {tomorrowDateInfo.dayNum})
            </button>

            {/* Selector Calendario */}
            <div className="flex items-center gap-0.5 bg-white border border-slate-300 rounded-lg px-1 py-0.5">
              <button
                type="button"
                onClick={() => changeDateByDays(-1)}
                className="p-0.5 hover:bg-slate-100 rounded text-slate-600 cursor-pointer"
                title="Día Anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <Calendar className="w-3 h-3 text-blue-600 shrink-0" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="text-[11px] font-bold text-slate-800 bg-transparent focus:outline-none cursor-pointer w-24"
                title="Elegir otra fecha"
              />
              <button
                type="button"
                onClick={() => changeDateByDays(1)}
                className="p-0.5 hover:bg-slate-100 rounded text-slate-600 cursor-pointer"
                title="Día Siguiente"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Sincronización en Tiempo Real */}
            <div className="flex items-center gap-1 bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-lg text-[10.5px] font-bold ml-1">
              <span className={`w-1.5 h-1.5 rounded-full ${isLiveSyncing ? 'bg-amber-500 animate-ping' : 'bg-emerald-500'}`}></span>
              <span>{isLiveSyncing ? 'Sincronizando' : 'En vivo'}</span>
              <button
                type="button"
                onClick={handleForceSync}
                className="p-0.5 hover:bg-emerald-100 rounded text-emerald-700 cursor-pointer ml-0.5"
                title="Actualizar nube"
              >
                <RefreshCw className={`w-2.5 h-2.5 ${isLiveSyncing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </div>

        {/* BOTONES SWITCH DE TURNO DINÁMICOS COMPACTOS (3 TURNOS) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1 border-t border-slate-100">
          {/* 1. Madrugada */}
          <button
            type="button"
            id="btn-shift-madrugada"
            onClick={() => {
              setDeliveryShift('madrugada');
              playBeep(650, 'sine', 0.03);
            }}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center justify-between gap-1.5 cursor-pointer border ${
              deliveryShift === 'madrugada'
                ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-2xs ring-1 ring-amber-300'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <div className="flex items-center gap-1.5 truncate">
              <span>🌅</span>
              <span className="truncate">{madrugadaShiftButtonText}</span>
            </div>
            <span className="bg-slate-900 text-white text-[10px] px-2 py-0.5 rounded-full font-mono tabular-nums shrink-0">
              ${fmtMX(allShiftsDayTotals.byShift.madrugada.amount)} · {madrugadaPiecesCount} pzs
            </span>
          </button>

          {/* 2. Mañana (7:00 a 1:00 pm) */}
          <button
            type="button"
            id="btn-shift-manana"
            onClick={() => {
              setDeliveryShift('manana');
              playBeep(650, 'sine', 0.03);
            }}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center justify-between gap-1.5 cursor-pointer border ${
              deliveryShift === 'manana'
                ? 'bg-yellow-400 text-slate-950 border-yellow-500 shadow-2xs ring-1 ring-yellow-300'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <div className="flex items-center gap-1.5 truncate">
              <span>☀️</span>
              <span className="truncate">{morningShiftButtonText}</span>
            </div>
            <span className="bg-slate-900 text-white text-[10px] px-2 py-0.5 rounded-full font-mono tabular-nums shrink-0">
              ${fmtMX(allShiftsDayTotals.byShift.manana.amount)} · {mananaPiecesCount} pzs
            </span>
          </button>

          {/* 3. Tarde (1:00 pm a 10:00 pm) */}
          <button
            type="button"
            id="btn-shift-tarde"
            onClick={() => {
              setDeliveryShift('tarde');
              playBeep(650, 'sine', 0.03);
            }}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center justify-between gap-1.5 cursor-pointer border ${
              deliveryShift === 'tarde'
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-2xs ring-1 ring-indigo-300'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <div className="flex items-center gap-1.5 truncate">
              <span>🌇</span>
              <span className="truncate">{afternoonShiftButtonText}</span>
            </div>
            <span className="bg-white text-indigo-950 text-[10px] px-2 py-0.5 rounded-full font-mono tabular-nums font-bold shrink-0">
              ${fmtMX(allShiftsDayTotals.byShift.tarde.amount)} · {tardePiecesCount} pzs
            </span>
          </button>
        </div>
      </div>

      {/* ASISTENTE DE REPARTOS (IA) */}
      <RepartosAgentPanel
        driverCustomers={driverCustomers}
        orders={orders}
        selectedDate={selectedDate}
        activeShift={deliveryShift}
        isOpen={isRepartosAgentOpen}
        onToggleOpen={setIsRepartosAgentOpen}
      />

      {/* 2. BARRA COMPACTA DE CONSOLIDADOS POR REPARTIDOR Y TOTAL */}
      <div className="bg-white rounded-xl p-1.5 sm:p-2 shadow-2xs border border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Simón */}
          <div className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 border ${
            simonMismatchEval.hasMismatch
              ? 'bg-rose-50 border-rose-400 ring-1 ring-rose-200'
              : 'bg-blue-50/80 border-blue-200'
          }`}>
            <span className="text-base">🚴</span>
            <div className="text-xs leading-tight">
              <div className="flex items-center gap-1 flex-wrap">
                <span className={`font-black ${simonMismatchEval.hasMismatch ? 'text-rose-800' : 'text-blue-950'}`}>Simón:</span>
                <span className={`font-mono tabular-nums font-bold ${simonMismatchEval.hasMismatch ? 'text-rose-700' : 'text-blue-900'}`}>${fmtMX(simonTotals.amount)}</span>
                <span className={`text-[10.5px] ${simonMismatchEval.hasMismatch ? 'text-rose-600' : 'text-blue-700'}`}>({simonTotals.pieces} pzs)</span>
                {simonMismatchEval.hasMismatch && (
                  <span className="bg-rose-600 text-white text-[9px] font-black px-1.5 py-0.2 rounded uppercase">
                    No coincide
                  </span>
                )}
              </div>
              {allShiftsDayTotals.simonDayAmount !== simonTotals.amount && (
                <div className="text-[10px] font-mono tabular-nums text-blue-700/90 font-bold">
                  3 turnos: ${fmtMX(allShiftsDayTotals.simonDayAmount)} ({allShiftsDayTotals.simonDayPieces} pzs)
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handlePrintConsolidatedSimon}
              disabled={simonTotals.pieces === 0}
              className={`ml-1 px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                simonTotals.pieces > 0
                  ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
              title="Ticket consolidado Simón"
            >
              <Printer className="w-3 h-3" />
              <span>Ticket Simón 📋</span>
            </button>
            <button
              type="button"
              onClick={() => handleSendWhatsAppDriverTicket('simon')}
              disabled={simonTotals.pieces === 0}
              className={`px-1.5 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                simonTotals.pieces > 0
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
              title="Enviar ticket consolidado por WhatsApp a Simón"
            >
              <MessageCircle className="w-3 h-3" />
              <span>Whats</span>
            </button>
          </div>

          {/* Osvaldo */}
          <div className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 border ${
            osvaldoMismatchEval.hasMismatch
              ? 'bg-rose-50 border-rose-400 ring-1 ring-rose-200'
              : 'bg-amber-50/80 border-amber-200'
          }`}>
            <span className="text-base">🛵</span>
            <div className="text-xs leading-tight">
              <div className="flex items-center gap-1 flex-wrap">
                <span className={`font-black ${osvaldoMismatchEval.hasMismatch ? 'text-rose-800' : 'text-amber-950'}`}>Osvaldo:</span>
                <span className={`font-mono tabular-nums font-bold ${osvaldoMismatchEval.hasMismatch ? 'text-rose-700' : 'text-amber-950'}`}>${fmtMX(osvaldoTotals.amount)}</span>
                <span className={`text-[10.5px] ${osvaldoMismatchEval.hasMismatch ? 'text-rose-600' : 'text-amber-800'}`}>({osvaldoTotals.pieces} pzs)</span>
                {osvaldoMismatchEval.hasMismatch && (
                  <span className="bg-rose-600 text-white text-[9px] font-black px-1.5 py-0.2 rounded uppercase">
                    No coincide
                  </span>
                )}
              </div>
              {allShiftsDayTotals.osvaldoDayAmount !== osvaldoTotals.amount && (
                <div className="text-[10px] font-mono tabular-nums text-amber-800/90 font-bold">
                  3 turnos: ${fmtMX(allShiftsDayTotals.osvaldoDayAmount)} ({allShiftsDayTotals.osvaldoDayPieces} pzs)
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handlePrintConsolidatedOsvaldo}
              disabled={osvaldoTotals.pieces === 0}
              className={`ml-1 px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                osvaldoTotals.pieces > 0
                  ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-2xs'
                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
              title="Ticket consolidado Osvaldo"
            >
              <Printer className="w-3 h-3" />
              <span>Ticket Osvaldo 📋</span>
            </button>
            <button
              type="button"
              onClick={() => handleSendWhatsAppDriverTicket('osvaldo')}
              disabled={osvaldoTotals.pieces === 0}
              className={`px-1.5 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                osvaldoTotals.pieces > 0
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
              title="Enviar ticket consolidado por WhatsApp a Osvaldo"
            >
              <MessageCircle className="w-3 h-3" />
              <span>Whats</span>
            </button>
          </div>
        </div>

        {/* Total Turno, Suma 3 Turnos del Día, Botón Conectar a Caja y Selector de Modo */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Botón explícito para conectar y sincronizar todos los repartos a Caja e Historial */}
          <button
            type="button"
            onClick={handleSyncAllToCashAndHistory}
            disabled={clientsWithOrders.length === 0}
            className={`px-2.5 py-1 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              clientsWithOrders.length > 0
                ? 'bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white shadow-xs active:scale-95'
                : 'bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
            title="Conectar y sincronizar todos los pedidos cargados con Historial de Ventas, Caja y Firebase"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Conectar a Caja e Historial ({clientsWithOrders.length})</span>
          </button>

          <div className="text-right">
            <span className="text-[9.5px] uppercase font-bold text-slate-400 block">
              Total {currentShiftLabel}:
            </span>
            <div className="flex items-baseline justify-end gap-1">
              <span className="text-base font-black font-mono tabular-nums text-emerald-700">
                ${fmtMX(grandTotalAmount)}
              </span>
              <span className="text-[11px] font-bold text-slate-500">
                ({grandTotalPieces} pzs)
              </span>
            </div>
          </div>

          <div className="text-right bg-slate-900 text-white px-2.5 py-1 rounded-lg border border-slate-800">
            <span className="text-[9px] uppercase font-black text-amber-300 tracking-wide block">
              Suma 3 turnos hoy
            </span>
            <div className="flex items-baseline justify-end gap-1">
              <span className="text-sm sm:text-base font-black font-mono tabular-nums text-white">
                ${fmtMX(allShiftsDayTotals.totalAmount)}
              </span>
              <span className="text-[10.5px] font-bold text-slate-300">
                ({allShiftsDayTotals.totalPieces} pzs)
              </span>
            </div>
          </div>

          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setViewLayout('dual_cotejo')}
              className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all cursor-pointer ${
                viewLayout === 'dual_cotejo'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Vista Dividida: Carga y Cotejo en la misma pantalla"
            >
              👥 Cotejo en Vivo
            </button>
            <button
              type="button"
              onClick={() => setViewLayout('tabla_excel')}
              className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all cursor-pointer ${
                viewLayout === 'tabla_excel'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Vista de Tabla clásica"
            >
              📑 Tabla
            </button>
            <button
              type="button"
              onClick={() => setViewLayout('grafica_estadisticas')}
              className={`px-2.5 py-0.5 rounded text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                viewLayout === 'grafica_estadisticas'
                  ? 'bg-blue-600 text-white shadow-2xs font-black'
                  : 'text-blue-900 hover:text-blue-950 bg-blue-50/80 font-black'
              }`}
              title="Gráfica interactiva de Simón vs Osvaldo por semana, mes o día"
            >
              <BarChart2 className="w-3.5 h-3.5 text-amber-300" />
              <span>📊 Gráfica Simón vs Osvaldo</span>
            </button>
          </div>
        </div>
      </div>

      {/* =========================================================================
          3. VISTAS DE REPARTO: GRÁFICA COMPARATIVA, VISTA DUAL O TABLA
          ========================================================================= */}
      {viewLayout === 'grafica_estadisticas' ? (
        <DeliveryComparisonChart 
          onSelectDate={(d) => setSelectedDate(d)} 
          currentSelectedDate={selectedDate}
        />
      ) : viewLayout === 'dual_cotejo' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
          
          {/* ==========================================
              COLUMNA IZQUIERDA (lg:col-span-7): BUSCADOR Y CAPTURA ULTRA-COMPACTA
              ========================================== */}
          <div className="lg:col-span-7 space-y-1.5">
            {/* Barra de Filtros y Búsqueda Compacta */}
            <div className="bg-white rounded-xl p-1.5 shadow-2xs border border-slate-200 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                {/* Filtro Repartidor */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setDriverFilter('todos')}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                      driverFilter === 'todos' ? 'bg-slate-900 text-white shadow-2xs' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    Todos ({deliveryClients.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDriverFilter('simon')}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                      driverFilter === 'simon' ? 'bg-blue-600 text-white shadow-2xs' : 'bg-blue-50 text-blue-900 hover:bg-blue-100'
                    }`}
                  >
                    Simón
                  </button>
                  <button
                    type="button"
                    onClick={() => setDriverFilter('osvaldo')}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                      driverFilter === 'osvaldo' ? 'bg-amber-500 text-slate-950 shadow-2xs' : 'bg-amber-50 text-amber-950 hover:bg-amber-100'
                    }`}
                  >
                    Osvaldo
                  </button>
                </div>

                {/* Filtro Estado */}
                <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md text-[10.5px] flex-wrap">
                  <button
                    type="button"
                    onClick={() => setCompletionFilter('todos')}
                    className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                      completionFilter === 'todos' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompletionFilter('pendientes')}
                    className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                      completionFilter === 'pendientes' ? 'bg-amber-500 text-slate-950 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    ⏳ Pendientes
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompletionFilter('cargados')}
                    className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                      completionFilter === 'cargados' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    ✓ Cargados ({clientsWithOrders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompletionFilter('no_coincide')}
                    className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                      completionFilter === 'no_coincide'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : activeShiftMismatchCount > 0
                        ? 'text-rose-700 bg-rose-50 hover:bg-rose-100'
                        : 'text-slate-500 hover:text-rose-700'
                    }`}
                  >
                    ⚠ No coinciden
                  </button>
                </div>

                <button
                  id="btn-add-delivery-client-quick"
                  type="button"
                  onClick={handleOpenAddClient}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-0.5 px-2 rounded-md text-[11px] flex items-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer ml-auto"
                >
                  <Plus className="w-3 h-3" />
                  <span>+ Cliente</span>
                </button>
              </div>

              {/* Buscador Simple y Directo */}
              <div className="relative w-full">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="🔍 Buscar cliente por nombre (ej. San Jose, Bolillo, Liz, Hope)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 rounded-lg pl-8 pr-7 py-1 text-xs font-bold text-slate-900 focus:outline-none transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* TABLA DE FILAS DELGADAS Y SOBRIAS (QUEPAN 22 CLIENTES CÓMODAMENTE) */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="bg-slate-100 text-slate-700 px-2.5 py-1 text-[10.5px] font-bold flex items-center justify-between border-b border-slate-200">
                <span className="w-44 truncate">Cliente / Repartidor</span>
                <span className="flex-1 text-center">Piezas de Pan (Ingreso rápido)</span>
                <span className="w-20 text-right pr-6">Cuenta</span>
              </div>

              <div className="max-h-[calc(100vh-220px)] min-h-[560px] overflow-y-auto divide-y divide-slate-100">
                {filteredClients.length === 0 ? (
                  <div className="p-6 text-center text-slate-400 font-bold text-xs">
                    No se encontraron clientes para "{searchQuery || driverFilter}".
                  </div>
                ) : (
                  filteredClients.map((client) => {
                    const items = getClientItems(client);
                    const runs = getRunsForClient(client);
                    const activeKey = activeRunPerClient[client.id] || client.id;
                    const activeRun = runs.find(r => r.runKey === activeKey) || runs[0];
                    const clientQtyObj = dailyQuantities[activeKey] || {};
                    const { totalPieces, totalAmount, itemsSummary } = getClientTotals(client, clientQtyObj);
                    const dayTotalPieces = runs.reduce((sum, r) => sum + r.totalPieces, 0);
                    const dayTotalAmount = runs.reduce((sum, r) => sum + r.totalAmount, 0);
                    const isSimon = client.driverId === 'simon';
                    const isExpanded = !!expandedClients[client.id];
                    const clientIssue =
                      client.driverId === 'osvaldo' || client.driverId === 'simon'
                        ? getClientIssueForRun(client.driverId, activeKey)
                        : undefined;
                    const clientIssueEval = isClientRunMismatch(clientIssue, totalAmount);

                    // Encontrar índice de entrega si ya está cargado
                    const deliveryIndex = clientsWithOrders.findIndex(item => item.client.id === client.id && item.runKey === activeKey);

                    return (
                      <div
                        key={client.id}
                        className={`transition-colors p-1.5 ${
                          clientIssueEval.isMismatch
                            ? 'bg-rose-50/90 border-l-4 border-l-rose-600'
                            : totalPieces > 0
                            ? 'bg-emerald-50/25'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        {/* Selector de Vueltas / Entregas si tiene varias o si ya cargó piezas en la 1ra */}
                        {(runs.length > 1 || runs[0].totalPieces > 0) && (
                          <div className="flex items-center gap-1 mb-1 flex-wrap">
                            {runs.map((r) => {
                              const isSelected = r.runKey === activeKey;
                              return (
                                <button
                                  key={r.runKey}
                                  type="button"
                                  onClick={() => setActiveRunPerClient(prev => ({ ...prev, [client.id]: r.runKey }))}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer border ${
                                    isSelected
                                      ? 'bg-slate-900 text-amber-400 border-slate-900 shadow-2xs font-black ring-1 ring-amber-400'
                                      : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                                  }`}
                                >
                                  <span>Entrega #{r.deliveryNumber}</span>
                                  <span className="text-[9px] opacity-75">({r.time})</span>
                                  {r.totalPieces > 0 && (
                                    <span className={`px-1 rounded-full text-[8.5px] ${isSelected ? 'bg-amber-400 text-slate-950 font-bold' : 'bg-slate-200 text-slate-700'}`}>
                                      {r.totalPieces}p
                                    </span>
                                  )}
                                </button>
                              );
                            })}

                            {/* Botón para agregar una nueva entrega/vuelta */}
                            <button
                              type="button"
                              onClick={() => handleCreateNewDeliveryRun(client)}
                              className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 flex items-center gap-0.5 shadow-2xs cursor-pointer transition-all active:scale-95"
                              title={`Agregar entrega #${runs.length + 1} para ${client.name} (ej. si viene por más pan más tarde)`}
                            >
                              <Plus className="w-2.5 h-2.5" />
                              <span>{runs.length === 1 && runs[0].totalPieces === 0 ? '+ Otra vuelta' : `+ ${runs.length + 1}da Entrega`}</span>
                            </button>

                            {/* Si la vuelta activa es la 2da o superior, dar opción de eliminarla */}
                            {activeRun.deliveryNumber > 1 && (
                              <button
                                type="button"
                                onClick={() => handleDeleteDeliveryRun(client, activeRun.runKey, activeRun.deliveryNumber)}
                                className="px-1.5 py-0.5 rounded text-[9.5px] font-bold text-rose-600 hover:bg-rose-50 border border-rose-200 cursor-pointer ml-auto"
                                title={`Eliminar Entrega #${activeRun.deliveryNumber}`}
                              >
                                ✕ Quitar #{activeRun.deliveryNumber}
                              </button>
                            )}
                          </div>
                        )}

                        {/* Banner de Entrega Previa si es vuelta 2 o posterior */}
                        {activeRun.deliveryNumber > 1 && (
                          <div className="bg-amber-50 border border-amber-300 rounded px-2 py-0.5 text-[10px] font-medium text-amber-950 flex items-center justify-between mb-1">
                            <div className="flex items-center gap-1 truncate">
                              <span className="text-amber-700 font-bold">⚠️ Entrega previa hoy:</span>
                              <span className="font-semibold text-slate-800">{activeRun.previousDeliveryNote || `${activeRun.previousPieces || 0} pzs a las ${activeRun.previousTime}`}</span>
                            </div>
                            <span className="text-[9.5px] text-amber-800 font-bold ml-1 shrink-0">
                              Hora de esta vuelta: {activeRun.time}
                            </span>
                          </div>
                        )}

                        {/* Fila principal delgada */}
                        <div className="px-1 py-0.5 min-h-[34px] flex items-center justify-between gap-1.5 text-xs">
                          {/* 1. Cliente & Ruta */}
                          <div className="flex items-center gap-1.5 w-44 shrink-0 min-w-0">
                            <span className={`text-[9px] font-black px-1.5 py-0.2 rounded shrink-0 ${
                              clientIssueEval.isMismatch
                                ? 'bg-rose-600 text-white'
                                : isSimon
                                ? 'bg-blue-100 text-blue-900'
                                : 'bg-amber-100 text-amber-900'
                            }`}>
                              {isSimon ? 'S' : 'O'}
                            </span>
                            <span
                              className={`font-bold text-xs truncate ${
                                clientIssueEval.isMismatch ? 'text-rose-800' : 'text-slate-800'
                              }`}
                              title={client.name}
                            >
                              {client.name}
                            </span>
                            {clientIssueEval.isMismatch && (
                              <span className="bg-rose-600 text-white text-[8.5px] font-black px-1 py-0.2 rounded uppercase shrink-0">
                                No coincide
                              </span>
                            )}
                            {activeRun.deliveryNumber > 1 ? (
                              <span className="bg-amber-500 text-slate-950 font-mono text-[9px] font-black px-1 rounded shrink-0">
                                #{activeRun.deliveryNumber}
                              </span>
                            ) : deliveryIndex >= 0 ? (
                              <span className="bg-slate-900 text-amber-400 font-mono text-[9px] font-bold px-1 rounded shrink-0">
                                #{deliveryIndex + 1}
                              </span>
                            ) : null}
                          </div>

                          {/* 2. Ingreso Directo de Piezas */}
                          {items.length <= 3 ? (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 flex-1 justify-center min-w-0">
                              {items.map((it) => (
                                <div key={it.breadName} className="flex items-center gap-1">
                                  <span
                                    className="text-[11px] text-slate-600 font-medium truncate max-w-[76px]"
                                    title={`${it.breadName} ($${it.unitPrice.toFixed(2)})`}
                                  >
                                    {it.breadName}
                                  </span>
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="0"
                                    value={clientQtyObj[it.breadName] !== undefined && clientQtyObj[it.breadName] !== null ? clientQtyObj[it.breadName] : ''}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      if (raw === '' || raw === '0' || raw === '00') {
                                        updateQuantity(activeKey, it.breadName, 0);
                                      } else {
                                        const val = parseInt(raw, 10);
                                        updateQuantity(activeKey, it.breadName, isNaN(val) ? 0 : Math.max(0, val));
                                      }
                                    }}
                                    className="w-11 h-6 text-center font-mono font-bold text-xs bg-slate-50 hover:bg-white focus:bg-white border border-slate-300 focus:border-blue-600 rounded focus:outline-none transition-colors"
                                  />
                                  {Number(clientQtyObj[it.breadName] || 0) > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => updateQuantity(activeKey, it.breadName, 0)}
                                      className="text-[9.5px] font-black font-mono text-slate-400 hover:text-rose-600 hover:bg-rose-50 px-1 py-0.5 rounded cursor-pointer transition-colors"
                                      title="Poner en 00 (quitar piezas de este pan)"
                                    >
                                      00
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-1 justify-center min-w-0">
                              <button
                                type="button"
                                onClick={() => toggleExpandClient(client.id)}
                                className="text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2 py-0.5 rounded cursor-pointer flex items-center gap-1"
                              >
                                <span>{items.length} variedades</span>
                                {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                              {totalPieces > 0 && !isExpanded && (
                                <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                  {totalPieces} pzs
                                </span>
                              )}
                            </div>
                          )}

                          {/* 3. Subtotal y Botones de Acción Rápidos */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className={`w-16 text-right font-mono font-bold text-xs ${
                              clientIssueEval.isMismatch ? 'text-rose-700' : 'text-slate-900'
                            }`}>
                              ${totalAmount.toFixed(2)}
                            </div>

                            {/* Comentario / Marcar No Coincide */}
                            <button
                              type="button"
                              onClick={() => handleOpenClientIssueModal(client, activeRun.runKey, totalAmount, activeRun.deliveryNumber)}
                              className={`p-1 rounded transition-all cursor-pointer ${
                                clientIssueEval.isMismatch
                                  ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-2xs'
                                  : clientIssue?.comment
                                  ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                                  : 'bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600'
                              }`}
                              title={
                                clientIssueEval.isMismatch
                                  ? 'No coincide — Ver o editar comentario'
                                  : clientIssue?.comment
                                  ? 'Ver o editar comentario'
                                  : 'Agregar comentario o marcar que no coincide'
                              }
                            >
                              {clientIssueEval.isMismatch ? (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              ) : (
                                <MessageSquare className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {/* 1. Imprimir Ticket Individual Separado */}
                            <button
                              type="button"
                              onClick={() => handlePrintRunTicket({
                                client,
                                runKey: activeRun.runKey,
                                deliveryNumber: activeRun.deliveryNumber,
                                time: activeRun.time,
                                totalPieces,
                                totalAmount,
                                itemsSummary,
                                previousDeliveryNote: activeRun.previousDeliveryNote,
                                dayAccumulatedPieces: dayTotalPieces,
                                dayAccumulatedAmount: dayTotalAmount
                              })}
                              disabled={totalPieces === 0}
                              className={`p-1 rounded transition-all cursor-pointer ${
                                totalPieces > 0
                                  ? 'bg-slate-900 hover:bg-black text-amber-400 active:scale-95 shadow-2xs'
                                  : 'bg-slate-100 text-slate-300 cursor-not-allowed'
                              }`}
                              title={`Imprimir ticket individual de Entrega #${activeRun.deliveryNumber} ($${totalAmount.toFixed(2)})`}
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>

                            {/* 2. Enviar Ticket por WhatsApp */}
                            <button
                              type="button"
                              onClick={() => handleSendWhatsAppClientTicket(client, {
                                deliveryNumber: activeRun.deliveryNumber,
                                time: activeRun.time,
                                totalPieces,
                                totalAmount,
                                itemsSummary,
                                previousDeliveryNote: activeRun.previousDeliveryNote
                              })}
                              disabled={totalPieces === 0}
                              className={`p-1 rounded transition-all cursor-pointer ${
                                totalPieces > 0
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95 shadow-2xs'
                                  : 'bg-slate-100 text-slate-300 cursor-not-allowed'
                              }`}
                              title={`Enviar ticket por WhatsApp a ${client.name}`}
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </button>

                            {/* 3. Eliminar Pedidos Cargados */}
                            {totalPieces > 0 && (
                              <button
                                type="button"
                                onClick={() => handleClearClient(client)}
                                className="p-1 rounded text-rose-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                title={`Eliminar pedido cargado de ${client.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* 4. Editar Cliente */}
                            <button
                              type="button"
                              onClick={() => handleOpenEditClient(client)}
                              className="p-1 text-slate-300 hover:text-blue-600 cursor-pointer"
                              title="Editar cliente"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Tira visible de Diferencia (EN ROJO) junto con Comentario del cliente */}
                        {(clientIssueEval.isMismatch || Boolean(clientIssue?.comment?.trim())) && (
                          <div
                            onClick={() => handleOpenClientIssueModal(client, activeRun.runKey, totalAmount, activeRun.deliveryNumber)}
                            className={`mt-1 px-2 py-1 rounded-lg text-[11px] flex flex-wrap items-center justify-between gap-1.5 cursor-pointer border ${
                              clientIssueEval.isMismatch
                                ? 'bg-rose-100/90 border-rose-300 text-rose-900 font-bold'
                                : 'bg-amber-50 border-amber-200 text-amber-950 font-medium'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              {clientIssueEval.isMismatch ? (
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                              ) : (
                                <MessageSquare className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              )}
                              <span className="truncate">
                                {clientIssueEval.isMismatch && (
                                  <strong className="text-rose-800 mr-1">NO COINCIDE:</strong>
                                )}
                                {clientIssue?.comment?.trim() || 'Marcado con diferencia (toca para agregar comentario)'}
                              </span>
                            </div>
                            {clientIssueEval.diff !== null && (
                              <span className="font-mono font-black text-[10.5px] text-rose-800 shrink-0">
                                Real ${Number(clientIssue?.actualAmount || 0).toFixed(2)} ({clientIssueEval.diff > 0 ? '+' : ''}${clientIssueEval.diff.toFixed(2)})
                              </span>
                            )}
                          </div>
                        )}

                        {/* Desglose Expandible para clientes con más de 3 panes (como Miriam pozo, Ana pozo, Hope Wash) */}
                        {items.length > 3 && isExpanded && (
                          <div className="px-2.5 py-1.5 bg-slate-50/90 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-3 gap-1 animate-in fade-in">
                            {items.map((it) => (
                              <div key={it.breadName} className="flex items-center justify-between gap-1 bg-white px-1.5 py-0.5 rounded border border-slate-200 text-xs">
                                <span className="truncate text-[10.5px] font-medium text-slate-700" title={it.breadName}>
                                  {it.breadName} <span className="text-slate-400 text-[9.5px]">(${it.unitPrice.toFixed(2)})</span>
                                </span>
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="0"
                                    value={clientQtyObj[it.breadName] !== undefined && clientQtyObj[it.breadName] !== null ? clientQtyObj[it.breadName] : ''}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      if (raw === '' || raw === '0' || raw === '00') {
                                        updateQuantity(activeKey, it.breadName, 0);
                                      } else {
                                        const val = parseInt(raw, 10);
                                        updateQuantity(activeKey, it.breadName, isNaN(val) ? 0 : Math.max(0, val));
                                      }
                                    }}
                                    className="w-11 h-5 text-center font-mono font-bold text-xs bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-600 focus:outline-none"
                                  />
                                  {Number(clientQtyObj[it.breadName] || 0) > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => updateQuantity(activeKey, it.breadName, 0)}
                                      className="text-[9px] font-black font-mono text-slate-400 hover:text-rose-600 hover:bg-rose-50 px-0.5 py-0.2 rounded cursor-pointer transition-colors"
                                      title="Poner en 00"
                                    >
                                      00
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* ==========================================
              COLUMNA DERECHA (lg:col-span-5): COTEJO EN VIVO DE ENTREGAS ENUMERADAS (#1, #2, #3...)
              Filas delgadas y sobrias donde caben 22 entregas en pantalla
              ========================================== */}
          <div className="lg:col-span-5 space-y-1.5">
            {/* Header del Cotejo */}
            <div className="bg-slate-900 text-white rounded-xl px-2.5 py-1.5 shadow-2xs flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <div className="flex items-center gap-1.5">
                <ListOrdered className="w-3.5 h-3.5 text-amber-400" />
                <h3 className="font-black text-xs uppercase tracking-wider text-white">
                  Entregas Cargadas ({filteredChecklist.length})
                </h3>
                <span className="text-[10px] text-slate-400 hidden sm:inline">
                  • Cotejo {targetDateInfo.shortLabel}
                </span>
              </div>

              {/* Filtro rápido por repartidor y solo no coinciden */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setChecklistOnlyMismatches(v => !v)}
                  className={`px-1.5 py-0.5 rounded-lg text-[10px] font-black cursor-pointer border transition-all ${
                    checklistOnlyMismatches
                      ? 'bg-rose-600 text-white border-rose-500'
                      : activeShiftMismatchCount > 0
                      ? 'bg-rose-950/80 text-rose-200 border-rose-700 hover:bg-rose-900'
                      : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                  }`}
                  title="Filtrar solo entregas que no coinciden"
                >
                  ⚠ No coinciden
                </button>
                <div className="flex items-center bg-slate-800 p-0.5 rounded-lg border border-slate-700 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => setChecklistDriverFilter('todos')}
                    className={`px-1.5 py-0.2 rounded font-bold cursor-pointer ${
                      checklistDriverFilter === 'todos' ? 'bg-amber-400 text-slate-950 font-black' : 'text-slate-300'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setChecklistDriverFilter('simon')}
                    className={`px-1.5 py-0.2 rounded font-bold cursor-pointer ${
                      checklistDriverFilter === 'simon' ? 'bg-blue-500 text-white font-black' : 'text-slate-300'
                    }`}
                  >
                    Simón
                  </button>
                  <button
                    type="button"
                    onClick={() => setChecklistDriverFilter('osvaldo')}
                    className={`px-1.5 py-0.2 rounded font-bold cursor-pointer ${
                      checklistDriverFilter === 'osvaldo' ? 'bg-amber-500 text-slate-950 font-black' : 'text-slate-300'
                    }`}
                  >
                    Osvaldo
                  </button>
                </div>
              </div>
            </div>

            {/* Lista Delgada de Entregas (#1, #2, #3...) */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="max-h-[calc(100vh-220px)] min-h-[560px] overflow-y-auto divide-y divide-slate-100">
                {filteredChecklist.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 font-bold border-2 border-dashed border-slate-100 m-2 rounded-xl space-y-1">
                    <p className="text-xs font-bold text-slate-600">
                      {checklistOnlyMismatches ? 'Todas las entregas coinciden en este filtro.' : 'Aún no hay entregas cargadas.'}
                    </p>
                    <p className="text-[10.5px] text-slate-400 font-normal">
                      {checklistOnlyMismatches
                        ? 'Desactiva el filtro "No coinciden" para ver todas las entregas.'
                        : 'Ingresa piezas en la lista izquierda y aparecerán aquí enumeradas en tiempo real.'}
                    </p>
                  </div>
                ) : (
                  filteredChecklist.map((item, idx) => {
                    const itemIssue =
                      item.client.driverId === 'osvaldo' || item.client.driverId === 'simon'
                        ? getClientIssueForRun(item.client.driverId, item.runKey)
                        : undefined;
                    const itemIssueEval = isClientRunMismatch(itemIssue, item.totalAmount);

                    return (
                    <div
                      key={`${item.client.id}_${item.runKey}_${idx}`}
                      className={`px-2.5 py-1.5 min-h-[38px] flex flex-col justify-center gap-0.5 text-xs transition-colors border-b ${
                        itemIssueEval.isMismatch
                          ? 'bg-rose-50 hover:bg-rose-100/70 border-l-4 border-l-rose-600 border-b-rose-200'
                          : item.isRepeated
                          ? 'bg-amber-50/50 hover:bg-amber-50/80 border-l-4 border-l-amber-500 border-b-slate-100'
                          : 'hover:bg-slate-50 border-b-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        {/* # Número + Chofer + Cliente + Vuelta */}
                        <div className="flex items-center gap-1.5 min-w-0 max-w-[190px]">
                          <span className={`w-5 h-5 rounded font-bold font-mono text-[10px] flex items-center justify-center shrink-0 ${
                            itemIssueEval.isMismatch ? 'bg-rose-600 text-white' : 'bg-slate-900 text-amber-400'
                          }`}>
                            #{idx + 1}
                          </span>
                          <span className={`text-[8.5px] font-black px-1 py-0.2 rounded shrink-0 ${
                            itemIssueEval.isMismatch
                              ? 'bg-rose-200 text-rose-950'
                              : item.client.driverId === 'simon'
                              ? 'bg-blue-100 text-blue-900'
                              : 'bg-amber-100 text-amber-900'
                          }`}>
                            {item.client.driverId === 'simon' ? 'S' : 'O'}
                          </span>
                          <div className="truncate min-w-0">
                            <span
                              className={`font-bold text-xs truncate ${
                                itemIssueEval.isMismatch ? 'text-rose-800' : 'text-slate-900'
                              }`}
                              title={item.client.name}
                            >
                              {item.client.name}
                            </span>
                            {itemIssueEval.isMismatch && (
                              <span className="ml-1 bg-rose-600 text-white font-black text-[8.5px] px-1 py-0.2 rounded uppercase shrink-0">
                                No coincide
                              </span>
                            )}
                            {item.isRepeated && (
                              <span className="ml-1 bg-amber-500 text-slate-950 font-black text-[9px] px-1 py-0.2 rounded shrink-0">
                                Vuelta #{item.deliveryNumber}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Hora de entrega */}
                        <div className="flex items-center gap-0.5 text-[10px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.2 rounded shrink-0">
                          <Clock className="w-2.5 h-2.5 text-slate-400" />
                          <span>{item.time}</span>
                        </div>

                        {/* Resumen de Panes (Sobrio y conciso) */}
                        <div 
                          className={`text-[10.5px] truncate flex-1 min-w-0 max-w-[120px] hidden sm:block font-medium ${
                            itemIssueEval.isMismatch ? 'text-rose-700' : 'text-slate-600'
                          }`}
                          title={item.itemsSummary.map(it => `${it.quantity} ${it.name}`).join(', ')}
                        >
                          {item.itemsSummary.map(it => `${it.quantity} ${it.name}`).join(' • ')}
                        </div>

                        {/* Monto y Botones Rápidos */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className={`text-right font-mono font-bold text-xs ${
                            itemIssueEval.isMismatch ? 'text-rose-700' : 'text-slate-950'
                          }`}>
                            ${item.totalAmount.toFixed(2)}
                            <span className={`text-[10px] font-normal ml-1 ${itemIssueEval.isMismatch ? 'text-rose-500' : 'text-slate-400'}`}>({item.totalPieces}p)</span>
                          </div>

                          {/* Comentario / No coincide */}
                          <button
                            type="button"
                            onClick={() => handleOpenClientIssueModal(item.client, item.runKey, item.totalAmount, item.deliveryNumber)}
                            className={`p-1 rounded font-bold transition-all active:scale-95 cursor-pointer shadow-2xs ${
                              itemIssueEval.isMismatch
                                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                : itemIssue?.comment
                                ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                                : 'bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700'
                            }`}
                            title={itemIssueEval.isMismatch ? 'No coincide — Ver/editar comentario' : 'Comentar o marcar que no coincide'}
                          >
                            {itemIssueEval.isMismatch ? (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            ) : (
                              <MessageSquare className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {/* Imprimir Ticket Individual Separado */}
                          <button
                            type="button"
                            onClick={() => handlePrintRunTicket(item)}
                            className="p-1 rounded bg-slate-900 hover:bg-black text-amber-400 font-bold transition-all active:scale-95 cursor-pointer shadow-2xs"
                            title={`Imprimir ticket individual de Entrega #${item.deliveryNumber} ($${item.totalAmount.toFixed(2)})`}
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>

                          {/* Enviar WhatsApp Ticket */}
                          <button
                            type="button"
                            onClick={() => handleSendWhatsAppClientTicket(item.client, item)}
                            className="p-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-all active:scale-95 cursor-pointer shadow-2xs"
                            title={`Enviar ticket por WhatsApp a ${item.client.name}`}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>

                          {/* Modificar */}
                          <button
                            type="button"
                            onClick={() => {
                              setActiveRunPerClient(prev => ({ ...prev, [item.client.id]: item.runKey }));
                              setSearchQuery(item.client.name);
                              playBeep(700, 'sine', 0.02);
                            }}
                            className="p-1 text-slate-400 hover:text-blue-600 cursor-pointer"
                            title={`Modificar Entrega #${item.deliveryNumber}`}
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>

                          {/* Eliminar Pedido */}
                          <button
                            type="button"
                            onClick={() => {
                              if (item.deliveryNumber > 1) {
                                handleDeleteDeliveryRun(item.client, item.runKey, item.deliveryNumber);
                              } else {
                                handleClearClient(item.client);
                              }
                            }}
                            className="p-1 rounded hover:bg-rose-100 text-rose-500 hover:text-rose-700 cursor-pointer transition-colors"
                            title={`Eliminar pedido cargado de ${item.client.name} (Entrega #${item.deliveryNumber})`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Aviso explícito en ROJO de diferencia junto con comentario */}
                      {(itemIssueEval.isMismatch || Boolean(itemIssue?.comment?.trim())) && (
                        <div
                          onClick={() => handleOpenClientIssueModal(item.client, item.runKey, item.totalAmount, item.deliveryNumber)}
                          className={`text-[10.5px] px-2 py-0.5 rounded flex items-center justify-between gap-1.5 cursor-pointer border ${
                            itemIssueEval.isMismatch
                              ? 'bg-rose-100 text-rose-900 border-rose-300 font-bold'
                              : 'bg-amber-50 text-amber-950 border-amber-200 font-medium'
                          }`}
                        >
                          <span className="truncate">
                            {itemIssueEval.isMismatch ? '🔴 NO COINCIDE: ' : '💬 '}
                            {itemIssue?.comment?.trim() || 'Sin comentario (toca para explicar diferencia)'}
                          </span>
                          {itemIssueEval.diff !== null && (
                            <span className="font-mono font-black text-[10px] text-rose-800 shrink-0">
                              Real ${Number(itemIssue?.actualAmount || 0).toFixed(2)} ({itemIssueEval.diff > 0 ? '+' : ''}${itemIssueEval.diff.toFixed(2)})
                            </span>
                          )}
                        </div>
                      )}

                      {/* Aviso explícito de entrega previa si es una vuelta repetida */}
                      {item.isRepeated && item.previousDeliveryNote && (
                        <div className="text-[10px] bg-amber-100/90 text-amber-950 px-2 py-0.5 rounded font-medium flex items-center justify-between">
                          <span className="truncate">⚠️ <b>Entrega previa:</b> {item.previousDeliveryNote}</span>
                          {item.dayAccumulatedAmount !== undefined && (
                            <span className="font-bold font-mono text-[9.5px] text-amber-950 ml-1 shrink-0">
                              Total día: ${item.dayAccumulatedAmount.toFixed(2)} ({item.dayAccumulatedPieces}p)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* =========================================================================
            VISTA TABLA CLÁSICA (TAMBIÉN CON FILAS DELGADAS Y SOBRIAS)
            ========================================================================= */
        <div className="bg-white rounded-xl shadow-2xs border border-slate-200 overflow-hidden">
          {/* Cabecera de la Tabla */}
          <div className="bg-slate-900 text-white px-3 py-1.5 grid grid-cols-12 gap-2 text-[10.5px] font-bold uppercase tracking-wider items-center">
            <div className="col-span-1">Ruta</div>
            <div className="col-span-3">Cliente</div>
            <div className="col-span-5">Piezas por Tipo de Pan</div>
            <div className="col-span-2 text-right">Cuenta</div>
            <div className="col-span-1 text-center">Ticket</div>
          </div>

          {/* Filas Delgadas y Sobrias */}
          <div className="divide-y divide-slate-100 max-h-[70vh] overflow-y-auto">
            {filteredClients.length === 0 ? (
              <div className="p-6 text-center text-slate-400 font-bold text-xs">
                No se encontraron clientes para el filtro seleccionado.
              </div>
            ) : (
              filteredClients.map((client) => {
                const items = getClientItems(client);
                const runs = getRunsForClient(client);
                const activeKey = activeRunPerClient[client.id] || client.id;
                const activeRun = runs.find(r => r.runKey === activeKey) || runs[0];
                const clientQtyObj = dailyQuantities[activeKey] || {};
                const { totalPieces, totalAmount } = getClientTotals(client, clientQtyObj);
                const isSimon = client.driverId === 'simon';
                const tblIssue =
                  client.driverId === 'osvaldo' || client.driverId === 'simon'
                    ? getClientIssueForRun(client.driverId, activeKey)
                    : undefined;
                const tblIssueEval = isClientRunMismatch(tblIssue, totalAmount);

                return (
                  <div
                    key={client.id}
                    className={`transition-colors ${
                      tblIssueEval.isMismatch
                        ? 'bg-rose-50 border-l-4 border-l-rose-600'
                        : totalPieces > 0
                        ? 'bg-amber-50/30'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                  <div 
                    className="px-3 py-1 text-xs grid grid-cols-12 gap-2 items-center min-h-[34px]"
                  >
                    <div className="col-span-1">
                      <span className={`text-[9px] font-black px-1.5 py-0.2 rounded ${
                        tblIssueEval.isMismatch
                          ? 'bg-rose-600 text-white'
                          : isSimon
                          ? 'bg-blue-100 text-blue-900'
                          : 'bg-amber-100 text-amber-900'
                      }`}>
                        {isSimon ? 'Simón' : 'Osvaldo'}
                      </span>
                    </div>

                    <div className="col-span-3 flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className={`font-bold text-xs truncate ${tblIssueEval.isMismatch ? 'text-rose-800' : 'text-slate-900'}`} title={client.name}>
                        {client.name}
                      </span>
                      {tblIssueEval.isMismatch && (
                        <span className="bg-rose-600 text-white font-black text-[8.5px] px-1 rounded uppercase">
                          No coincide
                        </span>
                      )}
                      {activeRun.deliveryNumber > 1 && (
                        <span className="bg-amber-500 text-slate-950 font-black text-[9px] px-1 rounded">
                          V#{activeRun.deliveryNumber}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenEditClient(client)}
                        className="text-slate-300 hover:text-blue-600 p-0.5"
                        title="Editar"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="col-span-5 flex flex-wrap items-center gap-2">
                      {items.map((it) => (
                        <div key={it.breadName} className="flex items-center gap-1 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                          <span className="text-[10.5px] font-medium text-slate-700 truncate max-w-[70px]" title={it.breadName}>
                            {it.breadName}
                          </span>
                          <input
                            type="number"
                            min="0"
                            placeholder="0"
                            value={clientQtyObj[it.breadName] !== undefined && clientQtyObj[it.breadName] !== null ? clientQtyObj[it.breadName] : ''}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '' || raw === '0' || raw === '00') {
                                updateQuantity(activeKey, it.breadName, 0);
                              } else {
                                const val = parseInt(raw, 10);
                                updateQuantity(activeKey, it.breadName, isNaN(val) ? 0 : Math.max(0, val));
                              }
                            }}
                            className="w-12 h-5 text-center font-mono font-bold text-xs bg-white border border-slate-300 rounded focus:border-blue-600 focus:outline-none"
                          />
                          {Number(clientQtyObj[it.breadName] || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => updateQuantity(activeKey, it.breadName, 0)}
                              className="text-[9px] font-black font-mono text-slate-400 hover:text-rose-600 hover:bg-rose-50 px-1 py-0.2 rounded cursor-pointer transition-colors"
                              title="Poner en 00"
                            >
                              00
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="col-span-2 text-right">
                      <span className={`font-bold font-mono text-xs ${tblIssueEval.isMismatch ? 'text-rose-700' : 'text-slate-900'}`}>
                        ${totalAmount.toFixed(2)}
                      </span>
                      <span className="text-[10px] text-slate-400 font-normal ml-1">
                        ({totalPieces}p)
                      </span>
                    </div>

                    <div className="col-span-1 flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenClientIssueModal(client, activeRun.runKey, totalAmount, activeRun.deliveryNumber)}
                        className={`p-1 rounded transition-all cursor-pointer ${
                          tblIssueEval.isMismatch
                            ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-2xs'
                            : tblIssue?.comment
                            ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                            : 'bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-700'
                        }`}
                        title="Comentar o marcar que no coincide"
                      >
                        {tblIssueEval.isMismatch ? (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        ) : (
                          <MessageSquare className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePrintClientTicket(client)}
                        disabled={totalPieces === 0}
                        className={`p-1 rounded transition-all cursor-pointer ${
                          totalPieces > 0
                            ? 'bg-slate-900 hover:bg-black text-amber-400 shadow-2xs active:scale-95'
                            : 'bg-slate-100 text-slate-300 cursor-not-allowed'
                        }`}
                        title="Imprimir ticket"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendWhatsAppClientTicket(client)}
                        disabled={totalPieces === 0}
                        className={`p-1 rounded transition-all cursor-pointer ${
                          totalPieces > 0
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs active:scale-95'
                            : 'bg-slate-100 text-slate-300 cursor-not-allowed'
                        }`}
                        title={`Enviar ticket por WhatsApp a ${client.name}`}
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </button>

                      {totalPieces > 0 && (
                        <button
                          type="button"
                          onClick={() => handleClearClient(client)}
                          className="p-1 rounded hover:bg-rose-100 text-rose-500 hover:text-rose-700 cursor-pointer transition-colors"
                          title={`Eliminar pedido cargado de ${client.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {(tblIssueEval.isMismatch || Boolean(tblIssue?.comment?.trim())) && (
                    <div
                      onClick={() => handleOpenClientIssueModal(client, activeRun.runKey, totalAmount, activeRun.deliveryNumber)}
                      className={`mx-3 mb-1.5 px-2.5 py-1 rounded-lg text-[11px] flex items-center justify-between gap-2 cursor-pointer border ${
                        tblIssueEval.isMismatch
                          ? 'bg-rose-100 border-rose-300 text-rose-900 font-bold'
                          : 'bg-amber-50 border-amber-200 text-amber-950 font-medium'
                      }`}
                    >
                      <span className="truncate">
                        {tblIssueEval.isMismatch ? '🔴 NO COINCIDE: ' : '💬 '}
                        {tblIssue?.comment?.trim() || 'Sin comentario (toca para explicar diferencia)'}
                      </span>
                      {tblIssueEval.diff !== null && (
                        <span className="font-mono font-black text-rose-800 shrink-0">
                          Real ${Number(tblIssue?.actualAmount || 0).toFixed(2)} ({tblIssueEval.diff > 0 ? '+' : ''}${tblIssueEval.diff.toFixed(2)})
                        </span>
                      )}
                    </div>
                  )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          APARTADO DE COMENTARIOS Y CONTROL DE DIFERENCIAS (EN ROJO LO QUE NO COINCIDE)
          ========================================================================= */}
      <div
        ref={commentsSectionRef}
        id="repartos-comentarios-diferencias"
        className={`rounded-2xl border-2 p-3 sm:p-4 shadow-xs space-y-3 transition-all ${
          activeShiftHasAnyMismatch
            ? 'bg-rose-50/70 border-rose-400'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
          <div className="flex items-center gap-2">
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              activeShiftHasAnyMismatch ? 'bg-rose-600 text-white' : 'bg-slate-900 text-amber-400'
            }`}>
              {activeShiftHasAnyMismatch ? <AlertTriangle className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
            </div>
            <div>
              <h3 className={`text-sm font-black leading-tight flex items-center gap-2 ${
                activeShiftHasAnyMismatch ? 'text-rose-950' : 'text-slate-900'
              }`}>
                <span>Comentarios y Diferencias de Reparto</span>
                {activeShiftHasAnyMismatch ? (
                  <span className="bg-rose-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full uppercase">
                    {activeShiftMismatchCount} NO COINCIDE{activeShiftMismatchCount === 1 ? '' : 'N'}
                  </span>
                ) : (
                  <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded-full border border-emerald-300">
                    ✓ Todo coincide
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-slate-600 font-medium">
                {targetDateInfo.shortLabel} · {currentShiftLabel} — Todo lo que no coincida se resalta en rojo junto con sus comentarios
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {([
            {
              id: 'osvaldo' as const,
              name: 'Osvaldo',
              icon: '🛵',
              expectedAmount: osvaldoTotals.amount,
              expectedPieces: osvaldoTotals.pieces,
              settlement: osvaldoShiftSettlement,
              evalData: osvaldoMismatchEval,
              accentBg: 'bg-amber-50/60 border-amber-200'
            },
            {
              id: 'simon' as const,
              name: 'Simón',
              icon: '🚴',
              expectedAmount: simonTotals.amount,
              expectedPieces: simonTotals.pieces,
              settlement: simonShiftSettlement,
              evalData: simonMismatchEval,
              accentBg: 'bg-blue-50/60 border-blue-200'
            }
          ]).map(drv => {
            const isMismatch = drv.evalData.hasMismatch;
            const draftDel = driverDeliveredDrafts[drv.id];
            const draftComment = driverCommentDrafts[drv.id];
            const parsedDel = draftDel.trim() !== '' ? parseFloat(draftDel) : null;
            const liveDiff =
              parsedDel !== null && Number.isFinite(parsedDel)
                ? parsedDel - drv.expectedAmount
                : drv.evalData.amountDiff;
            const liveDiffMismatch = liveDiff !== null && Math.abs(liveDiff) >= 0.01;
            const clientIssuesAll: DeliveryClientIssue[] = Object.values(drv.settlement?.clientIssues || {}) as DeliveryClientIssue[];

            return (
              <div
                key={drv.id}
                className={`rounded-2xl p-3 border-2 space-y-2.5 transition-all ${
                  isMismatch || liveDiffMismatch
                    ? 'bg-rose-50 border-rose-400 shadow-xs'
                    : `${drv.accentBg}`
                }`}
              >
                {/* Header repartidor + Toggle No Coincide */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-base">{drv.icon}</span>
                    <span className={`font-black text-sm ${isMismatch || liveDiffMismatch ? 'text-rose-900' : 'text-slate-900'}`}>
                      {drv.name}
                    </span>
                    <span className="text-xs font-mono font-bold text-slate-600">
                      (Sistema: ${fmtMX(drv.expectedAmount)} · {drv.expectedPieces} pzs)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSaveDriverShiftReview(drv.id, { hasMismatch: !Boolean(drv.settlement?.hasMismatch) })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer transition-all border ${
                      isMismatch || liveDiffMismatch
                        ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700 shadow-2xs'
                        : 'bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border-slate-300'
                    }`}
                    title="Marcar o desmarcar este turno como No Coincide (en rojo)"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{isMismatch || liveDiffMismatch ? 'NO COINCIDE (Rojo)' : 'Marcar No Coincide'}</span>
                  </button>
                </div>

                {/* Comparación rápida: Sistema vs Real Entregado */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <div className="sm:col-span-6 flex items-center gap-1.5 bg-white rounded-xl px-2.5 py-1.5 border border-slate-300">
                    <span className="text-[10.5px] font-bold text-slate-500 whitespace-nowrap">Real recibido $:</span>
                    <input
                      type="number"
                      step="0.50"
                      min="0"
                      placeholder={drv.expectedAmount.toFixed(2)}
                      value={draftDel}
                      onChange={(e) => setDriverDeliveredDrafts(prev => ({ ...prev, [drv.id]: e.target.value }))}
                      onBlur={() => {
                        const savedVal =
                          drv.settlement?.deliveredAmount !== undefined && drv.settlement?.deliveredAmount !== null
                            ? String(drv.settlement.deliveredAmount)
                            : '';
                        if (draftDel !== savedVal) {
                          handleSaveDriverShiftReview(drv.id);
                        }
                      }}
                      className={`w-full font-mono font-black text-xs bg-transparent focus:outline-none ${
                        liveDiffMismatch ? 'text-rose-700' : 'text-slate-900'
                      }`}
                    />
                    {drv.expectedAmount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const exact = drv.expectedAmount.toFixed(2);
                          setDriverDeliveredDrafts(prev => ({ ...prev, [drv.id]: exact }));
                          handleSaveDriverShiftReview(drv.id, { deliveredText: exact, hasMismatch: false });
                        }}
                        className="text-[10px] font-black text-emerald-700 hover:bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 cursor-pointer shrink-0"
                        title="Llenar con el monto exacto del sistema"
                      >
                        Exacto
                      </button>
                    )}
                  </div>

                  <div className="sm:col-span-6 flex items-center justify-end gap-1.5">
                    {liveDiff !== null ? (
                      liveDiffMismatch ? (
                        <div className="w-full text-center sm:text-right px-2.5 py-1.5 rounded-xl bg-rose-600 text-white font-mono font-black text-xs">
                          NO COINCIDE: {liveDiff > 0 ? '+' : ''}${fmtMX(liveDiff)}
                        </div>
                      ) : (
                        <div className="w-full text-center sm:text-right px-2.5 py-1.5 rounded-xl bg-emerald-100 text-emerald-900 border border-emerald-300 font-black text-xs">
                          ✓ Coincide exacto
                        </div>
                      )
                    ) : (
                      <span className="text-[11px] text-slate-500 font-medium">
                        Ingresa lo recibido para validar o marca si no coincide
                      </span>
                    )}
                  </div>
                </div>

                {/* Comentario del turno */}
                <div className="space-y-1.5">
                  <textarea
                    rows={2}
                    placeholder={`Escribe comentarios de ${drv.name} (ej. faltaron piezas, devolución, diferencia en efectivo, cliente pendiente...)`}
                    value={draftComment}
                    onChange={(e) => setDriverCommentDrafts(prev => ({ ...prev, [drv.id]: e.target.value }))}
                    className={`w-full rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 resize-y ${
                      isMismatch || liveDiffMismatch
                        ? 'bg-white border-2 border-rose-300 text-rose-950 placeholder:text-rose-400 focus:ring-rose-500'
                        : 'bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:ring-blue-500'
                    }`}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-slate-500 font-medium">
                      Se guarda en la nube y se muestra en Cuentas de Reparto
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSaveDriverShiftReview(drv.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all ${
                        isMismatch || liveDiffMismatch
                          ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-xs'
                          : 'bg-slate-900 hover:bg-black text-white shadow-xs'
                      }`}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Guardar comentario</span>
                    </button>
                  </div>
                </div>

                {/* Listado en ROJO de clientes/entregas con diferencia o comentario en este turno */}
                {clientIssuesAll.length > 0 && (
                  <div className="pt-2 border-t border-rose-200/80 space-y-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-rose-800 block">
                      Detalle por cliente ({clientIssuesAll.length}):
                    </span>
                    {clientIssuesAll.map(ci => {
                      const hasActual = ci.actualAmount !== undefined && ci.actualAmount !== null;
                      const cDiff = hasActual && ci.expectedAmount !== undefined ? Number(ci.actualAmount) - Number(ci.expectedAmount) : null;
                      const ciMismatch = Boolean(ci.mismatch) || (cDiff !== null && Math.abs(cDiff) >= 0.01);
                      return (
                        <div
                          key={ci.runKey}
                          className={`px-2.5 py-1.5 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                            ciMismatch
                              ? 'bg-rose-100 border-rose-300 text-rose-950'
                              : 'bg-white border-amber-200 text-slate-800'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`font-black ${ciMismatch ? 'text-rose-900' : 'text-slate-900'}`}>
                                {ci.clientName}
                              </span>
                              {ciMismatch && (
                                <span className="bg-rose-600 text-white text-[9px] font-black px-1.5 py-0.2 rounded uppercase">
                                  No coincide
                                </span>
                              )}
                              {cDiff !== null && (
                                <span className="font-mono font-black text-[10.5px] text-rose-700">
                                  Esp. ${Number(ci.expectedAmount || 0).toFixed(2)} · Real ${Number(ci.actualAmount || 0).toFixed(2)} ({cDiff > 0 ? '+' : ''}${cDiff.toFixed(2)})
                                </span>
                              )}
                            </div>
                            {ci.comment && (
                              <p className={`text-[11px] mt-0.5 ${ciMismatch ? 'text-rose-900 font-semibold' : 'text-slate-600'}`}>
                                💬 {ci.comment}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleClearClientIssue(drv.id, ci.runKey, ci.clientName)}
                            className="p-1 rounded hover:bg-rose-200/70 text-rose-700 cursor-pointer shrink-0"
                            title="Quitar marca y comentario"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* =========================================================================
          BOTONES Y TARJETAS DE CONSOLIDADO Y LIQUIDACIÓN AL FONDO
          ========================================================================= */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1">
        {/* REPARTIDOR: OSVALDO */}
        <div className="bg-gradient-to-br from-amber-500 via-amber-600 to-orange-600 text-white rounded-3xl p-4 shadow-sm flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xl">🛵</span>
              <div>
                <h3 className="font-black text-base leading-tight">Osvaldo</h3>
                <p className="text-[11px] text-amber-100 font-medium">
                  {osvaldoTotals.clientSummaries.length} clientes surtidos ({currentShiftLabel})
                </p>
              </div>
            </div>
            <span className="bg-white/20 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded-full">
              Ruta 1
            </span>
          </div>

          <div className="bg-black/15 rounded-2xl p-3 space-y-1.5">
            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-[10px] uppercase font-bold text-amber-100 block">Total a Liquidar</span>
                <span className="text-2xl font-black font-mono tabular-nums tracking-tight">${fmtMX(osvaldoTotals.amount)}</span>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-amber-100 block">Piezas Cargadas</span>
                <span className="text-lg font-black font-mono tabular-nums">{osvaldoTotals.pieces} pzs</span>
              </div>
            </div>
            <div className="pt-1.5 border-t border-white/15 flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="font-sans font-bold text-amber-100">Suma 3 turnos hoy:</span>
              <span className="font-black text-white">
                ${fmtMX(allShiftsDayTotals.osvaldoDayAmount)}{' '}
                <span className="text-amber-100 font-bold">({allShiftsDayTotals.osvaldoDayPieces} pzs)</span>
              </span>
            </div>
          </div>

          {/* Desglose de piezas por pan para Osvaldo */}
          {Object.keys(osvaldoBreadBreakdown).length > 0 && (
            <div className="bg-black/20 rounded-2xl p-2.5 text-[11px] space-y-1">
              <span className="text-[10px] uppercase font-black text-amber-100 block tracking-wider">🥖 Desglose de piezas:</span>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(osvaldoBreadBreakdown).map(([name, qty]) => (
                  <span key={name} className="bg-black/30 text-white font-bold px-2 py-0.5 rounded-lg text-xs flex items-center gap-1 border border-amber-300/30">
                    <span>{name}:</span>
                    <span className="font-mono font-black text-amber-200">{qty} pzs</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              id="btn-print-consolidated-osvaldo"
              type="button"
              onClick={handlePrintConsolidatedOsvaldo}
              className="flex-1 bg-white hover:bg-amber-50 text-slate-900 font-black py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs hover:shadow-md transition-all active:scale-98 cursor-pointer"
            >
              <Printer className="w-4 h-4 text-amber-600" />
              <span>Imprimir Ticket Osvaldo 📋</span>
            </button>
            <button
              type="button"
              onClick={() => handleSendWhatsAppDriverTicket('osvaldo')}
              className="bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white font-black py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs hover:shadow-md transition-all cursor-pointer border border-emerald-400 shrink-0"
              title="Enviar ticket consolidado por WhatsApp a Osvaldo"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </button>
          </div>
        </div>

        {/* REPARTIDOR: SIMÓN */}
        <div className="bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-700 text-white rounded-3xl p-4 shadow-sm flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xl">🚴</span>
              <div>
                <h3 className="font-black text-base leading-tight">Simón</h3>
                <p className="text-[11px] text-blue-100 font-medium">
                  {simonTotals.clientSummaries.length} clientes surtidos ({currentShiftLabel})
                </p>
              </div>
            </div>
            <span className="bg-white/20 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded-full">
              Ruta 2
            </span>
          </div>

          <div className="bg-black/15 rounded-2xl p-3 space-y-1.5">
            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-[10px] uppercase font-bold text-blue-100 block">Total a Liquidar</span>
                <span className="text-2xl font-black font-mono tabular-nums tracking-tight">${fmtMX(simonTotals.amount)}</span>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-blue-100 block">Piezas Cargadas</span>
                <span className="text-lg font-black font-mono tabular-nums">{simonTotals.pieces} pzs</span>
              </div>
            </div>
            <div className="pt-1.5 border-t border-white/15 flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="font-sans font-bold text-blue-100">Suma 3 turnos hoy:</span>
              <span className="font-black text-white">
                ${fmtMX(allShiftsDayTotals.simonDayAmount)}{' '}
                <span className="text-blue-100 font-bold">({allShiftsDayTotals.simonDayPieces} pzs)</span>
              </span>
            </div>
          </div>

          {/* Desglose de piezas por pan para Simón */}
          {Object.keys(simonBreadBreakdown).length > 0 && (
            <div className="bg-black/20 rounded-2xl p-2.5 text-[11px] space-y-1">
              <span className="text-[10px] uppercase font-black text-blue-100 block tracking-wider">🥖 Desglose de piezas:</span>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(simonBreadBreakdown).map(([name, qty]) => (
                  <span key={name} className="bg-black/30 text-white font-bold px-2 py-0.5 rounded-lg text-xs flex items-center gap-1 border border-blue-300/30">
                    <span>{name}:</span>
                    <span className="font-mono font-black text-blue-200">{qty} pzs</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              id="btn-print-consolidated-simon"
              type="button"
              onClick={handlePrintConsolidatedSimon}
              className="flex-1 bg-white hover:bg-blue-50 text-slate-900 font-black py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs hover:shadow-md transition-all active:scale-98 cursor-pointer"
            >
              <Printer className="w-4 h-4 text-blue-600" />
              <span>Imprimir Ticket Simón 📋</span>
            </button>
            <button
              type="button"
              onClick={() => handleSendWhatsAppDriverTicket('simon')}
              className="bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white font-black py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs hover:shadow-md transition-all cursor-pointer border border-emerald-400 shrink-0"
              title="Enviar ticket consolidado por WhatsApp a Simón"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </button>
          </div>
        </div>

        {/* RESUMEN GLOBAL DEL TURNO + SUMA DE LOS 3 TURNOS DEL DÍA + BOTÓN AGREGAR CLIENTE */}
        <div className="bg-slate-900 text-white rounded-3xl p-4 shadow-sm flex flex-col justify-between space-y-2.5 border border-slate-800">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                Total {currentShiftLabel}
              </span>
              <h3 className="text-2xl font-black font-mono tabular-nums text-emerald-400">
                ${fmtMX(grandTotalAmount)}
              </h3>
            </div>
            <div className="text-right">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                Piezas Turno
              </span>
              <span className="text-xl font-black font-mono tabular-nums text-white">
                {grandTotalPieces} pzs
              </span>
            </div>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl px-3 py-2 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[10px] uppercase font-black text-amber-300 tracking-wider">
                Suma 3 turnos del día
              </span>
              <div className="text-right font-mono tabular-nums">
                <span className="text-base font-black text-white">
                  ${fmtMX(allShiftsDayTotals.totalAmount)}
                </span>
                <span className="text-[11px] font-bold text-slate-400 ml-1">
                  ({allShiftsDayTotals.totalPieces} pzs)
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
              <span>Madr ${fmtMX(allShiftsDayTotals.byShift.madrugada.amount)}</span>
              <span>·</span>
              <span>Mañ ${fmtMX(allShiftsDayTotals.byShift.manana.amount)}</span>
              <span>·</span>
              <span>Tarde ${fmtMX(allShiftsDayTotals.byShift.tarde.amount)}</span>
            </div>
          </div>

          <div className="text-[11px] text-slate-300 font-medium">
            {totalClientsServed} clientes surtidos en {currentShiftLabel} ({deliveryClients.length} disponibles en total).
          </div>

          <button
            id="btn-add-delivery-client"
            type="button"
            onClick={handleOpenAddClient}
            className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-2 shadow-xs transition-all active:scale-98 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>+ Agregar Nuevo Cliente de Reparto</span>
          </button>
        </div>
      </div>

      {/* RESUMEN RÁPIDO DE TOTALES POR REPARTIDOR (OSVALDO / SIMÓN) HASTA ABAJO */}
      <DriverTotalsSummaryPanel
        driverCustomers={driverCustomers}
        orders={orders}
        settings={settings}
        activeDate={selectedDate}
      />

      {/* 5. MODAL AGREGAR / EDITAR CLIENTE CON PRODUCTOS Y PRECIOS PERSONALIZADOS */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in">
          <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-2xl max-w-lg w-full border border-slate-200 animate-in zoom-in-95 my-auto max-h-[95vh] overflow-y-auto space-y-4">
            
            {/* Header del Modal */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-bold text-lg">
                  {editingClient ? '✏️' : '➕'}
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-900">
                    {editingClient ? 'Editar Cliente de Reparto' : 'Agregar Nuevo Cliente de Reparto'}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-semibold">
                    Asigna el repartidor y los tipos de pan con su precio unitario
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Selector de Repartidor */}
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Repartidor Asignado:
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFormDriverId('simon')}
                  className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-2 border-2 transition-all cursor-pointer ${
                    formDriverId === 'simon'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>🚴 Simón</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFormDriverId('osvaldo')}
                  className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-2 border-2 transition-all cursor-pointer ${
                    formDriverId === 'osvaldo'
                      ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>🛵 Osvaldo</span>
                </button>
              </div>
            </div>

            {/* Nombre del Cliente */}
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Nombre del Cliente o Negocio:
              </label>
              <input
                type="text"
                placeholder="ej. Abarrotes San Juan, Cremería La Reina..."
                value={formClientName}
                onChange={(e) => {
                  setFormClientName(e.target.value);
                  if (formClientError) setFormClientError('');
                }}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {formClientError && (
                <p className="text-[11px] font-bold text-rose-600 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{formClientError}</span>
                </p>
              )}
            </div>

            {/* Teléfono y Dirección opcionales */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Teléfono (opcional):
                </label>
                <input
                  type="text"
                  placeholder="442..."
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Dirección (opcional):
                </label>
                <input
                  type="text"
                  placeholder="Calle o colonia..."
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {/* Lista Dinámica de Tipos de Pan y Precios */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-slate-800">
                  Tipos de Pan & Precios Unitarios:
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setFormBreadItems(prev => [...prev, { breadName: '', unitPrice: 8.50 }]);
                  }}
                  className="text-xs font-black text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar Pan</span>
                </button>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {formBreadItems.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200">
                    <input
                      type="text"
                      placeholder="Nombre del pan (ej: Bolillo, Dulce, Bagel...)"
                      value={item.breadName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormBreadItems(prev => {
                          const updated = [...prev];
                          updated[idx] = { ...updated[idx], breadName: val };
                          return updated;
                        });
                      }}
                      className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-800"
                    />

                    <div className="flex items-center gap-1">
                      <span className="text-xs font-bold text-slate-400">$</span>
                      <input
                        type="number"
                        step="0.10"
                        min="0"
                        placeholder="0.00"
                        value={item.unitPrice || ''}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setFormBreadItems(prev => {
                            const updated = [...prev];
                            updated[idx] = { ...updated[idx], unitPrice: val };
                            return updated;
                          });
                        }}
                        className="w-20 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-mono font-bold text-slate-900 text-center"
                      />
                    </div>

                    {formBreadItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormBreadItems(prev => prev.filter((_, i) => i !== idx));
                        }}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Botones de Acción del Modal */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveClient}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-xl text-xs shadow-md transition-all active:scale-95 cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{editingClient ? 'Guardar Cambios' : 'Crear Cliente'}</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Modal de Comentario / Marcar "No coincide" por Cliente */}
      {editingClientIssue && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-2xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setEditingClientIssue(null)}
        >
          <div
            className={`bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl border-2 space-y-4 animate-in zoom-in-95 duration-150 ${
              editingClientIssue.mismatch ? 'border-rose-400' : 'border-slate-200'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                  editingClientIssue.mismatch ? 'bg-rose-600 text-white' : 'bg-slate-900 text-amber-400'
                }`}>
                  {editingClientIssue.mismatch ? <AlertTriangle className="w-5 h-5" /> : <MessageSquare className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-slate-900 text-sm truncate">
                    {editingClientIssue.clientName}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-semibold">
                    Sistema: <strong className="font-mono text-slate-800">${editingClientIssue.expectedAmount.toFixed(2)}</strong> · {editingClientIssue.driverId === 'osvaldo' ? 'Osvaldo' : 'Simón'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingClientIssue(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Switch No coincide (Rojo) */}
            <button
              type="button"
              onClick={() => setEditingClientIssue(prev => prev ? { ...prev, mismatch: !prev.mismatch } : prev)}
              className={`w-full py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-between border-2 transition-all cursor-pointer ${
                editingClientIssue.mismatch
                  ? 'bg-rose-600 text-white border-rose-700 shadow-sm'
                  : 'bg-slate-50 hover:bg-rose-50 text-slate-700 hover:text-rose-700 border-slate-200'
              }`}
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                <span>¿No coincide esta entrega? (Resaltar en rojo)</span>
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase ${
                editingClientIssue.mismatch ? 'bg-white text-rose-700' : 'bg-slate-200 text-slate-600'
              }`}>
                {editingClientIssue.mismatch ? 'SÍ · ROJO' : 'Coincide'}
              </span>
            </button>

            {/* Monto real opcional */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 block">
                Monto real entregado / cobrado (opcional):
              </label>
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2">
                  <span className="text-xs font-bold text-slate-400">$</span>
                  <input
                    type="number"
                    step="0.50"
                    min="0"
                    placeholder={editingClientIssue.expectedAmount.toFixed(2)}
                    value={editingClientIssue.actualAmountText}
                    onChange={(e) => {
                      const val = e.target.value;
                      const parsed = parseFloat(val);
                      const differs = val.trim() !== '' && Number.isFinite(parsed) && Math.abs(parsed - editingClientIssue.expectedAmount) >= 0.01;
                      setEditingClientIssue(prev =>
                        prev
                          ? {
                              ...prev,
                              actualAmountText: val,
                              mismatch: differs ? true : prev.mismatch
                            }
                          : prev
                      );
                    }}
                    className="w-full bg-transparent text-xs font-mono font-black text-slate-900 focus:outline-none"
                  />
                </div>
                {editingClientIssue.actualAmountText.trim() !== '' &&
                  Number.isFinite(parseFloat(editingClientIssue.actualAmountText)) && (
                    <span
                      className={`text-xs font-mono font-black px-2.5 py-2 rounded-xl border ${
                        Math.abs(parseFloat(editingClientIssue.actualAmountText) - editingClientIssue.expectedAmount) >= 0.01
                          ? 'bg-rose-100 text-rose-800 border-rose-300'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      }`}
                    >
                      {parseFloat(editingClientIssue.actualAmountText) - editingClientIssue.expectedAmount >= 0 ? '+' : ''}
                      ${(parseFloat(editingClientIssue.actualAmountText) - editingClientIssue.expectedAmount).toFixed(2)}
                    </span>
                  )}
              </div>
            </div>

            {/* Comentario */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 block">
                Comentario / Motivo:
              </label>
              <textarea
                rows={3}
                placeholder="Ej. Faltaron 5 bolillos, devolvió 2 piezas, el cliente pagó de menos, se revisará con repartidor..."
                value={editingClientIssue.comment}
                onChange={(e) => setEditingClientIssue(prev => prev ? { ...prev, comment: e.target.value } : prev)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  handleClearClientIssue(editingClientIssue.driverId, editingClientIssue.runKey, editingClientIssue.clientName);
                  setEditingClientIssue(null);
                }}
                className="px-3 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                Limpiar
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingClientIssue(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveClientIssue}
                  className={`px-4 py-2 rounded-xl text-xs font-black text-white shadow-md active:scale-95 transition-all cursor-pointer flex items-center gap-1.5 ${
                    editingClientIssue.mismatch ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-black'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>Guardar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmación In-App (Sin window.confirm bloqueado en iframe) */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-rose-200 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <h3 className="font-black text-slate-900 text-sm">{confirmModal.title}</h3>
            </div>
            <p className="text-xs text-slate-600 font-medium py-4 leading-relaxed">
              {confirmModal.message}
            </p>
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="flex-1 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmModal.onConfirm;
                  setConfirmModal(null);
                  action();
                }}
                className="flex-1 py-2 rounded-xl text-xs font-black text-white bg-rose-600 hover:bg-rose-700 shadow-md active:scale-95 transition-all cursor-pointer"
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
