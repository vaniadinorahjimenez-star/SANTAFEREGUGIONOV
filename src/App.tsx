/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { 
  Settings, 
  BreadProduct, 
  SaleTicket, 
  Customer, 
  BakeryOrder, 
  Driver,
  DriverCustomer,
  OperationalExpense,
  SupplierBill,
  VipCustomer,
  VipOrder,
  BranchId
} from './types';
import { 
  loadSettings, 
  saveSettings, 
  loadProducts, 
  saveProducts, 
  loadTickets, 
  saveTickets, 
  loadCustomers, 
  saveCustomers, 
  loadOrders, 
  saveOrders, 
  clearAllOrders,
  loadDrivers, 
  saveDrivers,
  loadDriverCustomers,
  saveDriverCustomers,
  mergeDriverCustomers,
  normalizeDriverCustomerItems,
  homologateDriverCustomers,
  migrateLocalDailyDeliveriesForAliases,
  markDriverCustomerAsDeleted,
  loadOperationalExpenses,
  saveOperationalExpenses,
  loadSupplierBills,
  saveSupplierBills,
  loadVipCustomers,
  saveVipCustomers,
  mergeVipCustomers,
  resolveCanonicalVipCustomerId,
  homologateVipDataset,
  loadVipOrders,
  saveVipOrders,
  mergeVipOrders,
  mergeTickets,
  mergeOrders,
  mergeCustomers,
  mergeOperationalExpenses,
  mergeSupplierBills,
  markOrderAsDeleted,
  unmarkOrderAsDeleted,
  markTicketAsDeleted,
  markOperationalExpenseAsDeleted,
  markSupplierBillAsDeleted,
  markVipCustomerAsDeleted,
  markVipOrderAsDeleted,
  unmarkVipOrderAsDeleted,
  getDeletedTicketIds,
  getDeletedOrderIds,
  getDeletedOperationalExpenseIds,
  getDeletedSupplierBillIds,
  getDeletedVipCustomerIds,
  getDeletedVipOrderIds,
  getDeletedDriverCustomerIds,
  STORAGE_KEYS,
  DEFAULT_SETTINGS,
  DEFAULT_PRODUCTS,
  DEFAULT_DRIVERS,
  INITIAL_CUSTOMERS,
  INITIAL_ORDERS,
  INITIAL_TICKETS,
  getTodayString
} from './utils/storage';
import { safeSetItem, safeSetJson, loadFromIndexedDB, hydrateBillsWithMedia, saveSupplierMediaItem, deleteSupplierMediaItem } from './utils/safeStorage';
import { Navbar, ActiveTabType } from './components/Navbar';
import { PosCounter } from './components/PosCounter/PosCounter';
import { PasswordProtectionModal } from './components/Common/PasswordProtectionModal';
import { OfflineIndicator } from './components/Common/OfflineIndicator';

// Carga diferida de módulos secundarios para que entrar a Mostrador sea casi instantáneo (sin cargar xlsx/recharts al inicio)
const OrdersManager = lazy(() => import('./components/Orders/OrdersManager').then(m => ({ default: m.OrdersManager })));
const BaguetteOrdersManager = lazy(() => import('./components/BaguetteOrders/BaguetteOrdersManager').then(m => ({ default: m.BaguetteOrdersManager })));
const RoscaOrdersManager = lazy(() => import('./components/RoscaOrders/RoscaOrdersManager').then(m => ({ default: m.RoscaOrdersManager })));
const VipCustomersManager = lazy(() => import('./components/VipCustomers/VipCustomersManager').then(m => ({ default: m.VipCustomersManager })));
const BakersWorkshop = lazy(() => import('./components/Bakers/BakersWorkshop').then(m => ({ default: m.BakersWorkshop })));
const ExpensesManager = lazy(() => import('./components/Expenses/ExpensesManager').then(m => ({ default: m.ExpensesManager })));
const LoyaltyManager = lazy(() => import('./components/Loyalty/LoyaltyManager').then(m => ({ default: m.LoyaltyManager })));
const SalesHistory = lazy(() => import('./components/SalesHistory/SalesHistory').then(m => ({ default: m.SalesHistory })));
const ProductionAnalytics = lazy(() => import('./components/Analytics/ProductionAnalytics').then(m => ({ default: m.ProductionAnalytics })));
const AdminSettings = lazy(() => import('./components/AdminSettings/AdminSettings').then(m => ({ default: m.AdminSettings })));
const SociosPortal = lazy(() => import('./components/Socios/SociosPortal').then(m => ({ default: m.SociosPortal })));
const SelfCheckoutKiosk = lazy(() => import('./components/SelfCheckout/SelfCheckoutKiosk').then(m => ({ default: m.SelfCheckoutKiosk })));
import { 
  syncWithCloud, 
  fetchAndMergeCloud, 
  onCloudSyncUpdated, 
  notifyCloudDeletion,
  initFirebaseAutoSync,
  signInWithGoogle,
  logoutFirebase
} from './services/cloudSyncService';
import type { PusherStatusInfo } from './services/pusherService';
import type { SupabaseStatusInfo } from './services/supabase';
import {
  saveSaleTicketToFirestore,
  deleteSaleTicketFromFirestore,
  saveOrderToFirestore,
  deleteOrderFromFirestore,
  saveCustomerToFirestore,
  subscribeToFirestoreDriverCustomers,
  syncAllDriverCustomersToFirestore,
  deleteDriverCustomerFromFirestore,
  saveOperationalExpenseToFirestore,
  deleteOperationalExpenseFromFirestore,
  saveSupplierBillToFirestore,
  deleteSupplierBillFromFirestore,
  saveVipCustomerToFirestore,
  deleteVipCustomerFromFirestore,
  subscribeToVipCustomers,
  saveVipOrderToFirestore,
  deleteVipOrderFromFirestore,
  subscribeToVipOrders,
  isQuotaExceeded
} from './services/firebase';

export default function App() {
  // Application Data States
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [products, setProducts] = useState<BreadProduct[]>(loadProducts);
  const [tickets, setTickets] = useState<SaleTicket[]>(loadTickets);
  const [customers, setCustomers] = useState<Customer[]>(loadCustomers);
  const [orders, setOrders] = useState<BakeryOrder[]>(loadOrders);
  const [drivers, setDrivers] = useState<Driver[]>(loadDrivers);
  const [driverCustomers, setDriverCustomers] = useState<DriverCustomer[]>(loadDriverCustomers);
  const [operationalExpenses, setOperationalExpenses] = useState<OperationalExpense[]>(loadOperationalExpenses);
  const [supplierBills, setSupplierBills] = useState<SupplierBill[]>(loadSupplierBills);
  const [vipCustomers, setVipCustomers] = useState<VipCustomer[]>(loadVipCustomers);
  const [vipOrders, setVipOrders] = useState<VipOrder[]>(loadVipOrders);

  // Supabase + Pusher connection and sync states
  const [firebaseStatus, setFirebaseStatus] = useState<{ connected: boolean; userEmail?: string; pusher?: PusherStatusInfo; supabase?: SupabaseStatusInfo }>({
    connected: false
  });
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [pusherToast, setPusherToast] = useState<{ id: number; message: string } | null>(null);

  // Active Navigation Tab (soporta acceso directo privado del dueño con ?salir_socios=135792&vista=historial)
  const [activeTab, setActiveTab] = useState<ActiveTabType>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const exitKey = params.get('salir_socios');
      const vista = (params.get('vista') || '').toLowerCase();
      if (exitKey === '135792' || exitKey === '13579') {
        if (vista === 'historial' || vista === 'history' || vista === 'caja') {
          return 'history';
        }
      }
    }
    return 'pos';
  });

  // Active Branch ('refugio' | 'zakia') — respeta ?sucursal= en enlace directo de Autocobro
  const [activeBranch, setActiveBranch] = useState<BranchId>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlBranch = (params.get('sucursal') || '').toLowerCase();
      if (urlBranch === 'zakia') return 'zakia';
      if (urlBranch === 'refugio') return 'refugio';
    }
    const saved = localStorage.getItem('santafe_active_branch');
    return saved === 'zakia' ? 'zakia' : 'refugio';
  });

  // Session-based unlocked flags
  const [unlockedRefugio, setUnlockedRefugio] = useState<boolean>(() => {
    return sessionStorage.getItem('santafe_unlocked_refugio') === 'true';
  });
  const [unlockedZakia, setUnlockedZakia] = useState<boolean>(() => {
    return sessionStorage.getItem('santafe_unlocked_zakia') === 'true';
  });
  const [unlockedAdmin, setUnlockedAdmin] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const exitKey = params.get('salir_socios');
      const claveKey = params.get('clave');
      if (
        exitKey === '135792' ||
        exitKey === '13579' ||
        claveKey === '135792' ||
        claveKey === '13579'
      ) {
        try {
          sessionStorage.setItem('santafe_unlocked_admin', 'true');
        } catch {}
        return true;
      }
    }
    return sessionStorage.getItem('santafe_unlocked_admin') === 'true';
  });
  const [unlockedExpenses, setUnlockedExpenses] = useState<boolean>(() => {
    return sessionStorage.getItem('santafe_unlocked_expenses') === 'true';
  });

  // Password Protection Modal State
  const [passwordModalConfig, setPasswordModalConfig] = useState<{
    isOpen: boolean;
    targetTitle: string;
    targetSubtitle?: string;
    expectedPassword: string;
    badgeText?: string;
    badgeColor?: 'orange' | 'emerald' | 'indigo';
    onSuccessAction: () => void;
  }>({
    isOpen: false,
    targetTitle: '',
    expectedPassword: '',
    onSuccessAction: () => {}
  });

  const handleSelectBranchPos = (branch: BranchId) => {
    if (branch === 'refugio') {
      if (unlockedRefugio) {
        setActiveBranch('refugio');
        setActiveTab('pos');
        safeSetItem('santafe_active_branch', 'refugio');
      } else {
        setPasswordModalConfig({
          isOpen: true,
          targetTitle: 'Mostrador El Refugio',
          targetSubtitle: 'Ingresa la clave de acceso para continuar',
          expectedPassword: 'refugio',
          badgeText: 'Sucursal Refugio',
          badgeColor: 'orange',
          onSuccessAction: () => {
            sessionStorage.setItem('santafe_unlocked_refugio', 'true');
            setUnlockedRefugio(true);
            setActiveBranch('refugio');
            setActiveTab('pos');
            safeSetItem('santafe_active_branch', 'refugio');
            setPasswordModalConfig(prev => ({ ...prev, isOpen: false }));
          }
        });
      }
    } else if (branch === 'zakia') {
      if (unlockedZakia) {
        setActiveBranch('zakia');
        setActiveTab('pos');
        safeSetItem('santafe_active_branch', 'zakia');
      } else {
        setPasswordModalConfig({
          isOpen: true,
          targetTitle: 'Mostrador Zakia',
          targetSubtitle: 'Ingresa la clave de acceso para continuar',
          expectedPassword: 'zakia',
          badgeText: 'Sucursal Zakia',
          badgeColor: 'emerald',
          onSuccessAction: () => {
            sessionStorage.setItem('santafe_unlocked_zakia', 'true');
            setUnlockedZakia(true);
            setActiveBranch('zakia');
            setActiveTab('pos');
            safeSetItem('santafe_active_branch', 'zakia');
            setPasswordModalConfig(prev => ({ ...prev, isOpen: false }));
          }
        });
      }
    }
  };

  const handleSelectTabWithSecurity = (tab: ActiveTabType) => {
    if (tab === 'history') {
      if (unlockedAdmin) {
        setActiveTab(tab);
      } else {
        setPasswordModalConfig({
          isOpen: true,
          targetTitle: 'Historial y Caja',
          targetSubtitle: 'Ingresa la clave de acceso para continuar',
          expectedPassword: '135792',
          badgeText: 'Acceso Protegido',
          badgeColor: 'indigo',
          onSuccessAction: () => {
            sessionStorage.setItem('santafe_unlocked_admin', 'true');
            setUnlockedAdmin(true);
            setActiveTab(tab);
            setPasswordModalConfig(prev => ({ ...prev, isOpen: false }));
          }
        });
      }
    } else if (tab === 'expenses') {
      if (unlockedExpenses) {
        setActiveTab(tab);
      } else {
        setPasswordModalConfig({
          isOpen: true,
          targetTitle: 'Gastos y Proveedores',
          targetSubtitle: 'Ingresa la clave de acceso para continuar',
          expectedPassword: '246810',
          badgeText: 'Acceso Protegido',
          badgeColor: 'indigo',
          onSuccessAction: () => {
            sessionStorage.setItem('santafe_unlocked_expenses', 'true');
            setUnlockedExpenses(true);
            setActiveTab(tab);
            setPasswordModalConfig(prev => ({ ...prev, isOpen: false }));
          }
        });
      }
    } else if (tab === 'pos') {
      handleSelectBranchPos(activeBranch);
    } else {
      setActiveTab(tab);
    }
  };

  // Accessibility Zoom Level (-1, 0, 1, 2)
  const [zoomLevel, setZoomLevel] = useState<number>(0);

  // Evitar escrituras redundantes en el primer render (estado recién cargado de localStorage)
  const isFirstMountRef = React.useRef(true);
  const keepPrevIfSame = <T,>(prev: T, next: T): T => {
    try {
      if (prev === next) return prev;
      if (Array.isArray(prev) && Array.isArray(next) && prev.length === next.length) {
        if (prev.length === 0) return prev;
        // Para arreglos grandes (miles de tickets), comparación rápida O(N) por campos clave sin congelar con JSON.stringify
        if (prev.length > 250) {
          let allSame = true;
          for (let i = 0; i < prev.length; i++) {
            const a: any = prev[i];
            const b: any = next[i];
            if (a === b) continue;
            if (
              !a || !b ||
              a.id !== b.id ||
              a.folio !== b.folio ||
              a.total !== b.total ||
              a.timestamp !== b.timestamp ||
              a.updatedAt !== b.updatedAt ||
              a.paymentMethod !== b.paymentMethod ||
              a.status !== b.status ||
              a.deliveryStatus !== b.deliveryStatus ||
              (a.items?.length || 0) !== (b.items?.length || 0)
            ) {
              allSame = false;
              break;
            }
          }
          if (allSame) return prev;
          return next;
        }
        if (JSON.stringify(prev) === JSON.stringify(next)) {
          return prev;
        }
      }
    } catch {}
    return next;
  };

  // Persistence effects (skip initial mount to avoid double-serializing localStorage)
  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveProducts(products);
  }, [products]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    // Debounce corto para no congelar el hilo principal al cobrar o recibir deltas de miles de tickets
    const timer = setTimeout(() => saveTickets(tickets), 350);
    return () => clearTimeout(timer);
  }, [tickets]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveCustomers(customers);
  }, [customers]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveOrders(orders);
  }, [orders]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveDrivers(drivers);
  }, [drivers]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveDriverCustomers(driverCustomers);
  }, [driverCustomers]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveOperationalExpenses(operationalExpenses);
  }, [operationalExpenses]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveSupplierBills(supplierBills);
  }, [supplierBills]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveVipCustomers(vipCustomers);
  }, [vipCustomers]);

  useEffect(() => {
    if (isFirstMountRef.current) return;
    saveVipOrders(vipOrders);
  }, [vipOrders]);

  useEffect(() => {
    isFirstMountRef.current = false;

    // Restaurar respaldo completo desde IndexedDB a memoria local SIN re-subir miles de tickets/fotos históricos al abrir la app
    loadFromIndexedDB<SaleTicket[]>(STORAGE_KEYS.TICKETS).then((idbTickets) => {
      if (Array.isArray(idbTickets) && idbTickets.length > 0) {
        setTickets((prev) => {
          const merged = mergeTickets(prev, idbTickets);
          return merged.length > prev.length ? merged : prev;
        });
      }
    }).catch(() => {});

    Promise.all([
      loadFromIndexedDB<SupplierBill[]>(STORAGE_KEYS.SUPPLIER_BILLS),
      hydrateBillsWithMedia(loadSupplierBills())
    ]).then(([idbBills, hydratedLocal]) => {
      const mergedBase = Array.isArray(idbBills) && idbBills.length > 0
        ? mergeSupplierBills(hydratedLocal.bills, idbBills)
        : hydratedLocal.bills;
      return hydrateBillsWithMedia(mergedBase).then(({ bills: fullyHydrated }) => {
        if (fullyHydrated.length > 0) {
          setSupplierBills((prev) => keepPrevIfSame(prev, mergeSupplierBills(prev, fullyHydrated)));
        }
      });
    }).catch(() => {});
  }, []);

  // Cloud Synchronization: Combina en lugar de sobreescribir entre Computadora y Teléfono con Supabase
  useEffect(() => {
    // 1. Inicializar conexión automática (ya realiza la carga inicial delta/IndexedDB + SSE + Supabase en un solo flujo sin duplicar descargas)
    const unsubFirebase = initFirebaseAutoSync((status) => {
      setFirebaseStatus(prev =>
        prev.connected === status.connected &&
        prev.userEmail === status.userEmail &&
        prev.pusher?.state === status.pusher?.state &&
        prev.supabase?.configured === status.supabase?.configured &&
        prev.supabase?.tablesReady === status.supabase?.tablesReady &&
        prev.supabase?.pendingCount === status.supabase?.pendingCount &&
        prev.supabase?.error === status.supabase?.error
          ? prev
          : status
      );
    });

    // 2. Escuchar actualizaciones de la nube (Supabase + Pusher + SSE) y reflejarlas solo si cambiaron
    const unsubscribe = onCloudSyncUpdated((merged) => {
      if (merged.tickets) {
        const delT = getDeletedTicketIds();
        setTickets(prev => {
          const next = mergeTickets(prev.filter(t => !delT.has(t.id) && !(t.folio && delT.has(t.folio))), merged.tickets!);
          return keepPrevIfSame(prev, next);
        });
      }
      if (merged.orders) {
        const delO = getDeletedOrderIds();
        setOrders(prev => {
          const filteredPrev = prev.filter(o => !delO.has(o.id) && !(o.folio && delO.has(o.folio)));
          const next = mergeOrders(filteredPrev, merged.orders!);
          return keepPrevIfSame(prev, next);
        });
      }
      if (merged.customers) {
        setCustomers(prev => keepPrevIfSame(prev, mergeCustomers(prev, merged.customers!)));
      }
      if (merged.operationalExpenses) {
        const delE = getDeletedOperationalExpenseIds();
        setOperationalExpenses(prev => {
          const next = mergeOperationalExpenses(prev.filter(e => !delE.has(e.id)), merged.operationalExpenses!);
          return keepPrevIfSame(prev, next);
        });
      }
      if (merged.supplierBills) {
        const delB = getDeletedSupplierBillIds();
        setSupplierBills(prev => {
          const next = mergeSupplierBills(prev.filter(b => !delB.has(b.id)), merged.supplierBills!);
          return keepPrevIfSame(prev, next);
        });
      }
      if (merged.vipCustomers) {
        const delVC = getDeletedVipCustomerIds();
        setVipCustomers(prev => {
          const next = mergeVipCustomers(prev.filter(c => !delVC.has(c.id)), merged.vipCustomers!);
          return keepPrevIfSame(prev, next);
        });
      }
      if (merged.vipOrders) {
        const delVO = getDeletedVipOrderIds();
        setVipOrders(prev => {
          const next = mergeVipOrders(prev.filter(o => !delVO.has(o.id)), merged.vipOrders!);
          return keepPrevIfSame(prev, next);
        });
      }
      if (merged.driverCustomers) {
        const delDC = getDeletedDriverCustomerIds();
        setDriverCustomers(prev => {
          const next = mergeDriverCustomers(prev.filter(c => !delDC.has(c.id)), merged.driverCustomers!);
          return keepPrevIfSame(prev, next);
        });
      }
    });

    // 4. Escuchar clientes de reparto en tiempo real desde Supabase y homologar duplicados sin perder datos
    const unsubDriverCustomers = subscribeToFirestoreDriverCustomers((cloudCustomers) => {
      if (cloudCustomers && cloudCustomers.length > 0) {
        const currentLocal = loadDriverCustomers();
        const hom = homologateDriverCustomers([...currentLocal, ...cloudCustomers]);
        if (hom.removedIds.length > 0) {
          const migratedSheets = migrateLocalDailyDeliveriesForAliases(hom.aliasMap);
          hom.removedIds.forEach(id => {
            markDriverCustomerAsDeleted(id);
            deleteDriverCustomerFromFirestore(id).catch(() => {});
          });
          notifyCloudDeletion('driverCustomers', hom.removedIds).catch(() => {});
          if (migratedSheets.length > 0) {
            syncWithCloud({
              dailyDeliveries: migratedSheets.map(s => ({
                ...s,
                updatedAt: new Date().toISOString()
              }))
            }).catch(() => {});
          }
        }
        saveDriverCustomers(hom.customers);
        setDriverCustomers(prev => keepPrevIfSame(prev, hom.customers));
      }
    });

    // 4b. Escuchar clientes VIP en tiempo real desde Firestore/Supabase y homologar duplicados
    const unsubVipCustomers = subscribeToVipCustomers((cloudCustomers) => {
      if (cloudCustomers && cloudCustomers.length > 0) {
        const duplicateIds = cloudCustomers
          .filter(c => c?.id && resolveCanonicalVipCustomerId(c) !== c.id)
          .map(c => c.id);
        if (duplicateIds.length > 0) {
          duplicateIds.forEach(id => {
            markVipCustomerAsDeleted(id);
            deleteVipCustomerFromFirestore(id).catch(() => {});
          });
          notifyCloudDeletion('vipCustomers', duplicateIds).catch(() => {});
        }
        setVipCustomers(prev => keepPrevIfSame(prev, mergeVipCustomers(prev, cloudCustomers)));
      }
    });

    // 4c. Escuchar pedidos VIP en tiempo real desde Firestore
    const unsubVipOrders = subscribeToVipOrders((cloudOrders) => {
      if (cloudOrders && cloudOrders.length > 0) {
        setVipOrders(prev => keepPrevIfSame(prev, mergeVipOrders(prev, cloudOrders)));
      }
    });

    // Sincronizar clientes iniciales a Supabase solo una vez si no se ha hecho
    const hasSyncedDrivers = localStorage.getItem('santafe_driver_customers_synced_v1');
    if (!hasSyncedDrivers && !isQuotaExceeded()) {
      const localDriversCust = loadDriverCustomers();
      if (localDriversCust.length > 0) {
        syncAllDriverCustomersToFirestore(localDriversCust).then(() => {
          safeSetItem('santafe_driver_customers_synced_v1', 'true');
        }).catch(() => {});
      }
    }

    const hasSyncedVipV3 = localStorage.getItem('santafe_vip_homologate_cloud_v3');
    if (!hasSyncedVipV3 && !isQuotaExceeded()) {
      const localVip = loadVipCustomers();
      const localVipOrders = loadVipOrders();
      const hom = homologateVipDataset(localVip, localVipOrders);
      if (hom.removedCustomerIds.length > 0) {
        hom.removedCustomerIds.forEach(id => deleteVipCustomerFromFirestore(id).catch(() => {}));
        notifyCloudDeletion('vipCustomers', hom.removedCustomerIds).catch(() => {});
      }
      if (hom.customers.length > 0) {
        syncWithCloud({ vipCustomers: hom.customers, vipOrders: hom.orders }).then(() => {
          safeSetItem('santafe_vip_homologate_cloud_v3', 'true');
        }).catch(() => {});
      }
    }

    // Homologar clientes de reparto en nube (eliminar duplicados sin perder datos y proteger Pan Dulce de Carro Rojo)
    const hasSyncedDriverHomV1 = localStorage.getItem('santafe_driver_homologate_cloud_v1');
    if (!hasSyncedDriverHomV1 && !isQuotaExceeded()) {
      const localDriverCusts = loadDriverCustomers();
      const hom = homologateDriverCustomers(localDriverCusts);
      const migratedSheets = migrateLocalDailyDeliveriesForAliases(hom.aliasMap);
      if (hom.removedIds.length > 0) {
        hom.removedIds.forEach(id => deleteDriverCustomerFromFirestore(id).catch(() => {}));
        notifyCloudDeletion('driverCustomers', hom.removedIds).catch(() => {});
      }
      if (hom.customers.length > 0) {
        saveDriverCustomers(hom.customers);
        syncWithCloud({
          driverCustomers: hom.customers,
          ...(migratedSheets.length > 0
            ? {
                dailyDeliveries: migratedSheets.map(s => ({
                  ...s,
                  updatedAt: new Date().toISOString()
                }))
              }
            : {})
        }).then(() => {
          safeSetItem('santafe_driver_homologate_cloud_v1', 'true');
        }).catch(() => {});
      }
    }

    // 5. Sincronizar entre pestañas abiertas en el mismo dispositivo
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'santafe_tickets') {
        setTickets(prev => keepPrevIfSame(prev, mergeTickets(prev, loadTickets())));
      } else if (e.key === 'santafe_orders') {
        setOrders(prev => keepPrevIfSame(prev, mergeOrders(prev, loadOrders())));
      } else if (e.key === 'santafe_customers') {
        setCustomers(prev => keepPrevIfSame(prev, mergeCustomers(prev, loadCustomers())));
      } else if (e.key === 'santafe_driver_customers') {
        setDriverCustomers(prev => keepPrevIfSame(prev, loadDriverCustomers()));
      } else if (e.key === 'santafe_operational_expenses') {
        setOperationalExpenses(prev => keepPrevIfSame(prev, loadOperationalExpenses()));
      } else if (e.key === 'santafe_supplier_bills') {
        setSupplierBills(prev => keepPrevIfSame(prev, loadSupplierBills()));
      } else if (e.key === 'santafe_vip_customers') {
        setVipCustomers(prev => keepPrevIfSame(prev, loadVipCustomers()));
      } else if (e.key === 'santafe_vip_orders') {
        setVipOrders(prev => keepPrevIfSame(prev, loadVipOrders()));
      }
    };
    window.addEventListener('storage', handleStorageChange);

    const handleDailyDeliveryUpdated = () => {
      setTickets(prev => keepPrevIfSame(prev, loadTickets()));
    };
    window.addEventListener('dailyDeliveryUpdated', handleDailyDeliveryUpdated);

    let toastTimer: ReturnType<typeof setTimeout> | null = null;
    const handlePusherCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const data = detail?.data;
      let text = '';
      if (typeof data === 'string') {
        text = data;
      } else if (data && typeof data === 'object') {
        text = data.message || data.text || JSON.stringify(data);
      } else {
        text = 'Actualización recibida en tiempo real';
      }
      if (text.length > 160) {
        text = `${text.slice(0, 157)}...`;
      }
      setPusherToast({ id: Date.now(), message: text });
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        setPusherToast(null);
      }, 5000);
    };
    window.addEventListener('santafe:pusher-event', handlePusherCustomEvent);

    return () => {
      unsubFirebase();
      unsubDriverCustomers();
      unsubVipCustomers();
      unsubVipOrders();
      unsubscribe();
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('dailyDeliveryUpdated', handleDailyDeliveryUpdated);
      window.removeEventListener('santafe:pusher-event', handlePusherCustomEvent);
      if (toastTimer) clearTimeout(toastTimer);
    };
  }, []);

  const handleConnectFirebase = async () => {
    setIsSyncing(true);
    try {
      await signInWithGoogle();
      await fetchAndMergeCloud();
    } catch (err) {
      console.warn('Conexión con Firebase cancelada o error:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDisconnectFirebase = async () => {
    try {
      await logoutFirebase();
      setFirebaseStatus({ connected: false });
    } catch (err) {
      console.error(err);
    }
  };

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const { checkSupabaseConnection } = await import('./services/supabase');
      await checkSupabaseConnection();
      await syncWithCloud({
        tickets,
        orders,
        customers,
        operationalExpenses,
        supplierBills,
        vipCustomers,
        vipOrders
      });
      await fetchAndMergeCloud();
    } finally {
      setIsSyncing(false);
    }
  };

  // Handlers
  const handleSaveTicket = (newTicket: SaleTicket, updatedCustomer?: Customer) => {
    // 1. Guardar de forma SÍNCRONA y segura (jamás lanza QuotaExceededError en mostrador)
    try {
      const currentTickets = loadTickets();
      const merged = mergeTickets([newTicket], currentTickets);
      safeSetJson(STORAGE_KEYS.TICKETS, merged);
    } catch (err) {
      console.warn('Respaldo local alternativo para ticket:', err);
    }

    // 2. Actualizar estado de React funcionalmente asegurando que newTicket esté presente
    setTickets(prev => mergeTickets([newTicket], prev));

    if (updatedCustomer) {
      setCustomers(prev => {
        const idx = prev.findIndex(c => c.id === updatedCustomer.id || c.phone === updatedCustomer.phone);
        let updatedList: Customer[];
        if (idx >= 0) {
          updatedList = [...prev];
          updatedList[idx] = updatedCustomer;
        } else {
          updatedList = [updatedCustomer, ...prev];
        }
        try {
          safeSetJson(STORAGE_KEYS.CUSTOMERS, updatedList);
        } catch {}
        return updatedList;
      });
    }

    // 3. Guardar en Supabase directamente + encolar si hay latencia/pausa
    try {
      saveSaleTicketToFirestore(newTicket).catch(err => {
        console.warn('Venta respaldada localmente, sincronización en cola automática:', err);
      });

      if (updatedCustomer) {
        saveCustomerToFirestore(updatedCustomer).catch(() => {});
      }

      // 4. Disparar sincronización con servidor + Supabase + Pusher
      syncWithCloud({ tickets: [newTicket], customers: updatedCustomer ? [updatedCustomer] : [] }).catch(() => {});
    } catch {}
  };

  const handleUpdateTicket = (updatedTicket: SaleTicket) => {
    setTickets(prev => {
      const updated = prev.map(t => (t.id === updatedTicket.id ? updatedTicket : t));
      saveTickets(updated, true);
      return updated;
    });
    saveSaleTicketToFirestore(updatedTicket).catch(console.warn);
    syncWithCloud({ tickets: [updatedTicket] });
  };

  const handleDeleteTicket = (ticketId: string) => {
    const target = loadTickets().find(t => t.id === ticketId);
    markTicketAsDeleted(ticketId, target?.folio);
    const updated = loadTickets().filter(t => t.id !== ticketId);
    saveTickets(updated, true);
    setTickets(updated);
    deleteSaleTicketFromFirestore(ticketId).catch(console.warn);
    notifyCloudDeletion('tickets', target?.folio ? [ticketId, target.folio] : [ticketId]).catch(() => {});
  };

  const handleRegisterCustomer = (newCustomer: Customer) => {
    setCustomers(prev => [newCustomer, ...prev]);
    saveCustomerToFirestore(newCustomer).catch(console.warn);
    syncWithCloud({ customers: [newCustomer] });
  };

  const handleUpdateCustomer = (updatedCustomer: Customer) => {
    setCustomers(prev =>
      prev.map(c => (c.id === updatedCustomer.id ? updatedCustomer : c))
    );
    saveCustomerToFirestore(updatedCustomer).catch(console.warn);
    syncWithCloud({ customers: [updatedCustomer] });
  };

  const handleSaveOrder = (newOrder: BakeryOrder) => {
    unmarkOrderAsDeleted(newOrder.id, newOrder.folio);
    setOrders(prev => {
      const updated = [newOrder, ...prev.filter(o => o.id !== newOrder.id)];
      saveOrders(updated);
      return updated;
    });
    saveOrderToFirestore(newOrder).catch(console.warn);
    syncWithCloud({ orders: [newOrder] });
  };

  const handleUpdateOrder = (updatedOrder: BakeryOrder) => {
    setOrders(prev => {
      const updated = prev.map(o => (o.id === updatedOrder.id ? updatedOrder : o));
      saveOrders(updated);
      return updated;
    });
    saveOrderToFirestore(updatedOrder).catch(console.warn);
    syncWithCloud({ orders: [updatedOrder] });
  };

  const handleDeleteOrder = (orderId: string) => {
    const orderToDelete = orders.find(o => o.id === orderId) || loadOrders().find(o => o.id === orderId);
    const deletedKeys = orderToDelete?.folio ? [orderToDelete.id, orderToDelete.folio] : [orderId];
    if (orderToDelete) {
      markOrderAsDeleted(orderToDelete.id, orderToDelete.folio);
    } else {
      markOrderAsDeleted(orderId);
    }
    setOrders(prev => {
      const updated = prev.filter(o => o.id !== orderId && (!orderToDelete?.folio || o.folio !== orderToDelete.folio));
      saveOrders(updated, true);
      return updated;
    });
    deleteOrderFromFirestore(orderId).catch(console.warn);
    notifyCloudDeletion('orders', deletedKeys).catch(() => {});
  };

  const handleToggleItemDone = (orderId: string, itemIdx: number) => {
    let updatedOrderRef: BakeryOrder | null = null;
    setOrders(prev =>
      prev.map(o => {
        if (o.id === orderId) {
          const updatedItems = [...o.items];
          updatedItems[itemIdx] = {
            ...updatedItems[itemIdx],
            done: !updatedItems[itemIdx].done
          };
          updatedOrderRef = {
            ...o,
            items: updatedItems
          };
          return updatedOrderRef;
        }
        return o;
      })
    );
    if (updatedOrderRef) {
      saveOrderToFirestore(updatedOrderRef).catch(console.warn);
      syncWithCloud({ orders: [updatedOrderRef] });
    }
  };

  const handleUpdateOrderStatus = (
    orderId: string,
    status: 'entregado' | 'en_camino',
    collectedAmount: number
  ) => {
    let updatedOrderRef: BakeryOrder | null = null;
    setOrders(prev =>
      prev.map(o => {
        if (o.id === orderId) {
          updatedOrderRef = {
            ...o,
            deliveryStatus: status,
            collectedAmount: (o.collectedAmount || 0) + collectedAmount,
            pendingAmount: status === 'entregado' ? 0 : o.pendingAmount,
            deliveredAt: status === 'entregado' ? new Date().toISOString() : o.deliveredAt
          };
          return updatedOrderRef;
        }
        return o;
      })
    );
    if (updatedOrderRef) {
      saveOrderToFirestore(updatedOrderRef).catch(console.warn);
      syncWithCloud({ orders: [updatedOrderRef] });
    }
  };

  const handleSaveExpense = (newExpense: OperationalExpense) => {
    setOperationalExpenses(prev => {
      const idx = prev.findIndex(e => e.id === newExpense.id);
      let updated: OperationalExpense[];
      if (idx >= 0) {
        updated = [...prev];
        updated[idx] = newExpense;
      } else {
        updated = [newExpense, ...prev];
      }
      saveOperationalExpenses(updated);
      return updated;
    });
    saveOperationalExpenseToFirestore(newExpense).catch(console.warn);
    syncWithCloud({ operationalExpenses: [newExpense] });
  };

  const handleDeleteExpense = (expenseId: string) => {
    markOperationalExpenseAsDeleted(expenseId);
    setOperationalExpenses(prev => {
      const updated = prev.filter(e => e.id !== expenseId);
      saveOperationalExpenses(updated);
      return updated;
    });
    deleteOperationalExpenseFromFirestore(expenseId).catch(console.warn);
    notifyCloudDeletion('operationalExpenses', [expenseId]).catch(() => {});
  };

  const handleSaveSupplierBill = (bill: SupplierBill) => {
    saveSupplierMediaItem(bill).catch(() => {});
    setSupplierBills(prev => {
      const idx = prev.findIndex(b => b.id === bill.id);
      let updated: SupplierBill[];
      if (idx >= 0) {
        updated = [...prev];
        updated[idx] = bill;
      } else {
        updated = [bill, ...prev];
      }
      saveSupplierBills(updated);
      return updated;
    });
    saveSupplierBillToFirestore(bill).catch(console.warn);
    syncWithCloud({ supplierBills: [bill] });
  };

  const handleDeleteSupplierBill = (billId: string) => {
    deleteSupplierMediaItem(billId).catch(() => {});
    markSupplierBillAsDeleted(billId);
    setSupplierBills(prev => {
      const updated = prev.filter(b => b.id !== billId);
      saveSupplierBills(updated);
      return updated;
    });
    deleteSupplierBillFromFirestore(billId).catch(console.warn);
    notifyCloudDeletion('supplierBills', [billId]).catch(() => {});
  };

  const handleSaveVipCustomer = (customer: VipCustomer) => {
    const canonicalId = resolveCanonicalVipCustomerId(customer);
    const normalizedCustomer: VipCustomer = {
      ...customer,
      id: canonicalId,
      updatedAt: customer.updatedAt || new Date().toISOString()
    };
    if (customer.id && customer.id !== canonicalId) {
      markVipCustomerAsDeleted(customer.id);
      deleteVipCustomerFromFirestore(customer.id).catch(() => {});
      notifyCloudDeletion('vipCustomers', [customer.id]).catch(() => {});
    }
    setVipCustomers(prev => {
      const updated = mergeVipCustomers(prev, [normalizedCustomer]);
      saveVipCustomers(updated);
      return updated;
    });
    saveVipCustomerToFirestore(normalizedCustomer).catch(console.warn);
    syncWithCloud({ vipCustomers: [normalizedCustomer] });
  };

  const handleDeleteVipCustomer = (customerId: string) => {
    markVipCustomerAsDeleted(customerId);
    setVipCustomers(prev => {
      const updated = prev.filter(c => c.id !== customerId);
      saveVipCustomers(updated);
      return updated;
    });
    deleteVipCustomerFromFirestore(customerId).catch(console.warn);
    notifyCloudDeletion('vipCustomers', [customerId]).catch(() => {});
  };

  const handleSaveVipOrder = (order: VipOrder) => {
    const canonicalCustomerId = resolveCanonicalVipCustomerId({
      id: order.customerId,
      name: order.customerName
    });
    const normalizedOrder: VipOrder = {
      ...order,
      customerId: canonicalCustomerId,
      updatedAt: order.updatedAt || new Date().toISOString()
    };
    // Si este ID (o el ID determinista previo) estuvo en la lista de borrados, quitarlo de inmediato
    unmarkVipOrderAsDeleted(normalizedOrder.id);
    unmarkVipOrderAsDeleted(`vipo_${normalizedOrder.date}_${canonicalCustomerId}`);

    setVipOrders(prev => {
      // Reemplazar cualquier pedido del mismo día y cliente (canónico) para evitar duplicados o conflictos
      const filtered = prev.filter(o => {
        if (o.id === normalizedOrder.id) return false;
        const oCid = resolveCanonicalVipCustomerId({ id: o.customerId, name: o.customerName });
        return !(o.date === normalizedOrder.date && oCid === canonicalCustomerId);
      });
      const updated = [normalizedOrder, ...filtered];
      saveVipOrders(updated);
      return updated;
    });
    saveVipOrderToFirestore(normalizedOrder).catch(console.warn);
    syncWithCloud({ vipOrders: [normalizedOrder] });
  };

  const handleDeleteVipOrder = (orderId: string) => {
    markVipOrderAsDeleted(orderId);
    setVipOrders(prev => {
      const updated = prev.filter(o => o.id !== orderId);
      saveVipOrders(updated);
      return updated;
    });
    deleteVipOrderFromFirestore(orderId).catch(console.warn);
    notifyCloudDeletion('vipOrders', [orderId]).catch(() => {});
  };

  const handleResetData = () => {
    setSettings(DEFAULT_SETTINGS);
    setProducts(DEFAULT_PRODUCTS);
    setDrivers(DEFAULT_DRIVERS);
    setCustomers(INITIAL_CUSTOMERS);
    setOrders(INITIAL_ORDERS);
    setTickets(INITIAL_TICKETS);
    localStorage.clear();
  };

  const handleClearOrders = () => {
    clearAllOrders();
    setOrders([]);
    syncWithCloud({ orders: [] }).catch(console.error);
  };

  const handleToggleZoom = (delta: number) => {
    setZoomLevel(prev => Math.min(2, Math.max(-1, prev + delta)));
  };

  // Badge counts (memoized to avoid recomputing on unrelated renders)
  const todayStr = getTodayString();
  const { pendingOrdersCount, pendingProductionCount, pendingDeliveriesCount } = useMemo(() => {
    let pendingOrders = 0;
    let pendingProd = 0;
    let pendingDel = 0;
    for (const o of orders) {
      if (o.deliveryDate !== todayStr) continue;
      if (o.deliveryStatus !== 'entregado') {
        pendingOrders++;
        if (o.deliveryType === 'domicilio') pendingDel++;
      }
      for (const item of o.items) {
        if (!item.done) pendingProd++;
      }
    }
    return {
      pendingOrdersCount: pendingOrders,
      pendingProductionCount: pendingProd,
      pendingDeliveriesCount: pendingDel
    };
  }, [orders, todayStr]);

  const zoomStyle = zoomLevel === 1 
    ? { fontSize: '108%' } 
    : zoomLevel === 2 
    ? { fontSize: '116%' } 
    : zoomLevel === -1 
    ? { fontSize: '94%' } 
    : {};

  const branchTickets = useMemo(() => {
    return tickets.filter(t => (t.branch || 'refugio') === activeBranch);
  }, [tickets, activeBranch]);

  // Vista rápida exclusiva para la jefa: ?vista=liquidacion (NO bloquea su celular en modo Socios)
  const [isStandaloneLiquidationMode, setIsStandaloneLiquidationMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const vista = (params.get('vista') || '').toLowerCase();
    const modo = (params.get('modo') || '').toLowerCase();
    const hash = (window.location.hash || '').toLowerCase();
    const pathname = (window.location.pathname || '').toLowerCase().replace(/\/+$/, '');
    const isLiq =
      vista === 'liquidacion' ||
      vista === 'liquidaciones' ||
      modo === 'liquidacion' ||
      hash === '#liquidacion' ||
      pathname === '/liquidacion';
    if (isLiq) {
      const clave = params.get('clave');
      if (clave === '135792' || clave === '13579') {
        try {
          localStorage.removeItem('santafe_device_lock_socios');
          sessionStorage.setItem('santafe_unlocked_admin', 'true');
        } catch {}
      }
    }
    return isLiq;
  });

  const [isStandaloneAutocobroMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const vista = (params.get('vista') || '').toLowerCase();
    const modo = (params.get('modo') || '').toLowerCase();
    const hash = (window.location.hash || '').toLowerCase();
    const pathname = (window.location.pathname || '').toLowerCase().replace(/\/+$/, '');
    const explicitAutocobro =
      vista === 'autocobro' ||
      modo === 'autocobro' ||
      params.get('autocobro') === '1' ||
      hash === '#autocobro' ||
      pathname === '/autocobro';

    if (explicitAutocobro) {
      try {
        localStorage.setItem('santafe_pwa_autocobro_mode', 'true');
      } catch {}
      return true;
    }

    const isInstalledPwa =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: fullscreen)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isInstalledPwa && !vista && !modo && !params.has('salir_socios')) {
      try {
        if (localStorage.getItem('santafe_pwa_autocobro_mode') === 'true') {
          return true;
        }
      } catch {}
    }

    return false;
  });

  const [autocobroLockedBranch] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const urlBranch = (params.get('sucursal') || '').toLowerCase();
    return urlBranch === 'zakia' || urlBranch === 'refugio';
  });

  const [isStandaloneSociosMode, setIsStandaloneSociosMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const LOCK_KEY = 'santafe_device_lock_socios';
    const MOBILE_ADMIN_KEY = 'santafe_mobile_admin_override';
    const params = new URLSearchParams(window.location.search);

    const vista = (params.get('vista') || '').toLowerCase();
    const modo = (params.get('modo') || '').toLowerCase();
    const hash = (window.location.hash || '').toLowerCase();
    const pathname = (window.location.pathname || '').toLowerCase().replace(/\/+$/, '');

    // Si abre ?vista=autocobro, ?vista=liquidacion o app instalada de Autocobro, no entrar al candado de Socios
    const isInstalledPwa =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: fullscreen)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    let isAutocobroPwa = false;
    try {
      isAutocobroPwa = isInstalledPwa && localStorage.getItem('santafe_pwa_autocobro_mode') === 'true';
    } catch {}

    if (
      vista === 'autocobro' ||
      modo === 'autocobro' ||
      params.get('autocobro') === '1' ||
      hash === '#autocobro' ||
      pathname === '/autocobro' ||
      isAutocobroPwa ||
      vista === 'liquidacion' ||
      vista === 'liquidaciones' ||
      modo === 'liquidacion' ||
      hash === '#liquidacion' ||
      pathname === '/liquidacion'
    ) {
      return false;
    }

    // Llave privada de administración para desbloquear SOLO esta sesión del celular de la jefa
    const exitKey = params.get('salir_socios');
    if (exitKey === '135792' || exitKey === '13579') {
      try {
        localStorage.removeItem(LOCK_KEY);
        sessionStorage.setItem(MOBILE_ADMIN_KEY, 'true');
        sessionStorage.setItem('santafe_unlocked_admin', 'true');
      } catch {}
      return false;
    }

    const matchedByUrl =
      vista === 'socios' ||
      modo === 'socios' ||
      params.get('socios') === '1' ||
      hash === '#socios' ||
      pathname === '/socios';

    if (matchedByUrl) {
      try {
        localStorage.setItem(LOCK_KEY, 'true');
        sessionStorage.removeItem(MOBILE_ADMIN_KEY);
      } catch {}
      return true;
    }

    // En cualquier teléfono móvil, mostrar DIRECTO Socios Santa Fe (nunca Mostrador)
    // salvo que la jefa haya desbloqueado explícitamente esta sesión con su clave de administración.
    const ua = navigator.userAgent || '';
    const isPhoneUA = /Android.*Mobile|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    const isNarrowScreen =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 767px)').matches
        : window.innerWidth <= 767;

    if (isPhoneUA || isNarrowScreen) {
      try {
        if (sessionStorage.getItem(MOBILE_ADMIN_KEY) === 'true') {
          return false;
        }
      } catch {}
      return true;
    }

    // Candado persistente en otros dispositivos si abrieron el link de Socios
    try {
      return localStorage.getItem(LOCK_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Limpia claves privadas de la barra de direcciones tras desbloquear vía URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('salir_socios')) {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {}
    } else if (params.has('clave')) {
      try {
        params.delete('clave');
        const nextQuery = params.toString();
        const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      } catch {}
    }
  }, []);

  useEffect(() => {
    if (isStandaloneAutocobroMode) {
      document.title = 'Autocobro · Panadería Santa Fé';
    } else if (isStandaloneLiquidationMode) {
      document.title = 'Liquidación Reparto · Santa Fe';
    } else {
      document.title = isStandaloneSociosMode ? 'Socios Santa Fe' : 'Panadería Santa Fé';
    }
  }, [isStandaloneAutocobroMode, isStandaloneSociosMode, isStandaloneLiquidationMode]);

  const handleExitStandaloneAdmin = (targetTab: 'history' | 'pos' = 'history') => {
    try {
      localStorage.removeItem('santafe_device_lock_socios');
      sessionStorage.setItem('santafe_unlocked_admin', 'true');
      sessionStorage.setItem('santafe_mobile_admin_override', 'true');
    } catch {}
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {}
    }
    setUnlockedAdmin(true);
    setActiveTab(targetTab);
    setIsStandaloneLiquidationMode(false);
    setIsStandaloneSociosMode(false);
  };

  const lazyFallback = (
    <div className="flex items-center justify-center py-16 text-slate-500 font-bold text-sm">
      Cargando módulo...
    </div>
  );

  if (isStandaloneAutocobroMode) {
    return (
      <>
        <Suspense fallback={lazyFallback}>
          <SelfCheckoutKiosk
            branch={activeBranch}
            onChangeBranch={(b) => {
              setActiveBranch(b);
              safeSetItem('santafe_active_branch', b);
            }}
            tickets={tickets}
            onSaveTicket={handleSaveTicket}
            standalone
            lockedBranch={autocobroLockedBranch}
          />
        </Suspense>
        <OfflineIndicator />
      </>
    );
  }

  if (isStandaloneLiquidationMode) {
    return (
      <Suspense fallback={lazyFallback}>
        <SociosPortal
          tickets={tickets}
          orders={orders}
          vipOrders={vipOrders}
          driverCustomers={driverCustomers}
          onRefresh={handleManualSync}
          isRefreshing={isSyncing}
          standalone
          initialView="liquidacion"
          onExitStandaloneAdmin={handleExitStandaloneAdmin}
        />
      </Suspense>
    );
  }

  if (isStandaloneSociosMode) {
    return (
      <Suspense fallback={lazyFallback}>
        <SociosPortal
          tickets={tickets}
          orders={orders}
          vipOrders={vipOrders}
          driverCustomers={driverCustomers}
          onRefresh={handleManualSync}
          isRefreshing={isSyncing}
          standalone
          onExitStandaloneAdmin={handleExitStandaloneAdmin}
        />
      </Suspense>
    );
  }

  return (
    <div 
      className="min-h-screen bg-[#FAF8F6] text-slate-800 flex flex-col selection:bg-[#D95D39] selection:text-white"
      style={zoomStyle}
    >
      {/* Sticky Top Navigation */}
      <Navbar
        activeTab={activeTab}
        activeBranch={activeBranch}
        onSelectTab={handleSelectTabWithSecurity}
        onSelectBranchPos={handleSelectBranchPos}
        settings={settings}
        pendingOrdersCount={pendingOrdersCount}
        pendingProductionCount={pendingProductionCount}
        pendingDeliveriesCount={pendingDeliveriesCount}
        zoomLevel={zoomLevel}
        onToggleZoom={handleToggleZoom}
        firebaseStatus={firebaseStatus}
        onConnectFirebase={handleConnectFirebase}
        onDisconnectFirebase={handleDisconnectFirebase}
        onManualSync={handleManualSync}
        isSyncing={isSyncing}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-2 sm:p-3">
        {activeTab === 'pos' && (
          <PosCounter
            products={products}
            settings={settings}
            customers={customers}
            driverCustomers={driverCustomers}
            tickets={branchTickets}
            branch={activeBranch}
            onSaveTicket={handleSaveTicket}
            onUpdateTicket={handleUpdateTicket}
            onRegisterCustomer={handleRegisterCustomer}
            onSaveOrder={handleSaveOrder}
          />
        )}

        <Suspense fallback={lazyFallback}>
        {activeTab === 'autocobro' && (
          <SelfCheckoutKiosk
            branch={activeBranch}
            onChangeBranch={(b) => {
              setActiveBranch(b);
              safeSetItem('santafe_active_branch', b);
            }}
            tickets={tickets}
            onSaveTicket={handleSaveTicket}
          />
        )}

        {activeTab === 'orders' && (
          <OrdersManager
            orders={orders}
            products={products}
            settings={settings}
            drivers={drivers}
            customers={customers}
            driverCustomers={driverCustomers}
            onSaveOrder={handleSaveOrder}
            onUpdateOrder={handleUpdateOrder}
            onSaveTicket={handleSaveTicket}
            onDeleteTicket={handleDeleteTicket}
            onUpdateCustomer={handleUpdateCustomer}
            onUpdateDriverCustomers={setDriverCustomers}
            onDeleteOrder={handleDeleteOrder}
          />
        )}

        {activeTab === 'baguettes' && (
          <BaguetteOrdersManager
            orders={orders}
            activeBranch={activeBranch}
            settings={settings}
            onSaveOrder={handleSaveOrder}
            onUpdateOrder={handleUpdateOrder}
            onDeleteOrder={handleDeleteOrder}
            onSaveTicket={handleSaveTicket}
          />
        )}

        {activeTab === 'roscas' && (
          <RoscaOrdersManager
            orders={orders}
            activeBranch={activeBranch}
            settings={settings}
            onSaveOrder={handleSaveOrder}
            onUpdateOrder={handleUpdateOrder}
            onDeleteOrder={handleDeleteOrder}
            onSaveTicket={handleSaveTicket}
          />
        )}

        {activeTab === 'vip' && (
          <VipCustomersManager
            vipCustomers={vipCustomers}
            vipOrders={vipOrders}
            settings={settings}
            onSaveCustomer={handleSaveVipCustomer}
            onDeleteCustomer={handleDeleteVipCustomer}
            onSaveOrder={handleSaveVipOrder}
            onDeleteOrder={handleDeleteVipOrder}
            onManualSyncCloud={handleManualSync}
            isSyncingCloud={isSyncing}
          />
        )}

        {activeTab === 'bakers' && (
          <BakersWorkshop
            orders={orders}
            onToggleItemDone={handleToggleItemDone}
          />
        )}

        {activeTab === 'expenses' && (
          <ExpensesManager
            operationalExpenses={operationalExpenses}
            supplierBills={supplierBills}
            tickets={tickets}
            orders={orders}
            onSaveExpense={handleSaveExpense}
            onDeleteExpense={handleDeleteExpense}
            onSaveSupplierBill={handleSaveSupplierBill}
            onDeleteSupplierBill={handleDeleteSupplierBill}
          />
        )}

        {activeTab === 'loyalty' && (
          <LoyaltyManager
            customers={customers}
            settings={settings}
            onRegisterCustomer={handleRegisterCustomer}
            onUpdateCustomer={handleUpdateCustomer}
          />
        )}

        {activeTab === 'analytics' && (
          <ProductionAnalytics
            tickets={tickets}
            branch={activeBranch}
          />
        )}

        {activeTab === 'history' && (
          <SalesHistory
            tickets={tickets}
            branch={activeBranch}
            orders={orders}
            vipOrders={vipOrders}
            drivers={drivers}
            driverCustomers={driverCustomers}
            operationalExpenses={operationalExpenses}
            supplierBills={supplierBills}
            settings={settings}
            onDeleteTicket={handleDeleteTicket}
            onUpdateOrder={handleUpdateOrder}
            onClearOrders={handleClearOrders}
          />
        )}

        {activeTab === 'admin' && (
          <AdminSettings
            settings={settings}
            products={products}
            drivers={drivers}
            driverCustomers={driverCustomers}
            onSaveSettings={setSettings}
            onSaveProducts={setProducts}
            onSaveDrivers={setDrivers}
            onSaveDriverCustomers={setDriverCustomers}
            onResetData={handleResetData}
          />
        )}

        {activeTab === 'socios' && (
          <div className="-m-2 sm:-m-3">
            <SociosPortal
              tickets={tickets}
              orders={orders}
              vipOrders={vipOrders}
              driverCustomers={driverCustomers}
              onRefresh={handleManualSync}
              isRefreshing={isSyncing}
            />
          </div>
        )}
        </Suspense>
      </main>

      {/* Footer in Natural Tones theme (oculto en Autocobro para mantener vista única sin scroll) */}
      {activeTab !== 'autocobro' && (
      <footer className="py-3 px-4 sm:px-8 text-xs bg-[#FFF5F0] border-t border-[#E5E1DA] text-slate-600 no-print">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <span className="font-serif italic font-bold text-[#D95D39] text-sm">Santa Fé</span>
            <span className="text-slate-400">•</span>
            <span className="text-slate-600 font-medium">
              {settings.address} • Tel: {settings.phone}
            </span>
          </div>
          <div className="flex items-center space-x-4">
            <div className="flex items-center">
              <div className="w-2 h-2 bg-emerald-500 rounded-full mr-1.5 animate-pulse"></div>
              <span className="text-[11px] font-bold text-slate-600 tracking-wide">TICKETS TÉRMICOS OK</span>
            </div>
            <div className="flex items-center">
              <div className="w-2 h-2 bg-emerald-500 rounded-full mr-1.5"></div>
              <span className="text-[11px] font-bold text-slate-600 tracking-wide">WHATSAPP / CAJA OK</span>
            </div>
          </div>
        </div>
      </footer>
      )}

      {/* Password Protection Modal for Branches (refugio / zakia) and Admin Modules (13579) */}
      <PasswordProtectionModal
        isOpen={passwordModalConfig.isOpen}
        targetTitle={passwordModalConfig.targetTitle}
        targetSubtitle={passwordModalConfig.targetSubtitle}
        expectedPassword={passwordModalConfig.expectedPassword}
        badgeText={passwordModalConfig.badgeText}
        badgeColor={passwordModalConfig.badgeColor}
        onSuccess={passwordModalConfig.onSuccessAction}
        onCancel={() => setPasswordModalConfig(prev => ({ ...prev, isOpen: false }))}
      />

      {/* Non-blocking Real-Time Pusher Event Toast */}
      {pusherToast && (
        <div
          key={pusherToast.id}
          className="fixed bottom-4 right-4 z-50 max-w-sm bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl border border-emerald-400/50 flex items-start gap-3 animate-in fade-in slide-in-from-bottom-3 duration-200 no-print"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 mt-1 shrink-0 animate-pulse" />
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-black uppercase tracking-wider text-emerald-300">
              Pusher en Tiempo Real
            </div>
            <div className="text-xs text-slate-100 break-words mt-0.5">
              {pusherToast.message}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPusherToast(null)}
            className="text-slate-400 hover:text-white text-xs font-bold px-1 cursor-pointer"
            aria-label="Cerrar notificación"
          >
            ✕
          </button>
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
