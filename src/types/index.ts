export type BreadCategory = 
  | 'Salado'
  | 'Pan Dulce / Bizcocho'
  | 'Feite y Batidos'
  | 'Lácteos y Acompañamientos'
  | 'Pan Dulce Tradicional'
  | 'Bolillo y Telera'
  | 'Pasteles y Tartas'
  | 'Roscas y Especiales'
  | 'Panqués y Galletas'
  | 'Bocadillos y Empanadas';

export interface ProductionSheetRow {
  id: string;
  category: 'Salado' | 'Pan Dulce / Bizcocho' | 'Feite y Batidos';
  breadName: string;
  subgroup?: string; // e.g. "Danés"
  suggestedPrice?: number;
  lun: string;
  mar: string;
  mier: string;
  juev: string;
  vier: string;
  sab: string;
  dom: string;
}

export interface BreadProduct {
  id: string;
  name: string;
  price: number;
  category: BreadCategory;
  isQuickPreset?: boolean;
}

export interface TicketItem {
  id: string;
  productId?: string;
  name: string;
  price: number;
  quantity: number;
  total: number;
}

export type BranchId = 'refugio' | 'zakia';

export interface SaleTicket {
  id: string;
  folio: string;
  branch?: BranchId; // 'refugio' (default) | 'zakia'
  timestamp: string; // ISO string
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  items: TicketItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: 'efectivo' | 'tarjeta';
  cardTerminal?: 'mercadopago' | 'clip' | 'zettle' | 'terminal_bancaria' | 'otro';
  cardAuthCode?: string;
  cardReference?: string;
  cardLast4?: string;
  amountPaid: number;
  change: number;
  customerName?: string;
  customerPhone?: string;
  pointsEarned: number;
  pointsRedeemed: number;
  isSpecialDiscount?: boolean;
  specialDiscount?: number;
  cashier: string;
  shift?: 'turno1' | 'turno2';
  driverId?: string;
  driverName?: string;
  isDelivery?: boolean;
  deliveryShift?: 'madrugada' | 'manana' | 'tarde';
  deliveryDate?: string;
  deliveryStatus?: 'cargado' | 'entregado' | 'liquidado';
}

export type DeliveryShift = 'madrugada' | 'manana' | 'tarde';

export interface Customer {
  id: string;
  name: string;
  phone: string;
  points: number; // 1 point = 1 peso
  totalSpent: number;
  visitsCount: number;
  lastVisit: string;
}

export interface OrderItem {
  breadId: string;
  name: string;
  category: string;
  quantity: number;
  unitPrice: number;
  total: number;
  unit?: 'PZ' | 'CH' | 'KG';
  itemType?: 'Normal' | 'Mini';
  done?: boolean;
}

export interface BakeryOrder {
  id: string;
  folio: string;
  customerName: string;
  customerPhone: string;
  deliveryType: 'tienda_venta' | 'reparto' | 'recoger_tienda' | 'tienda' | 'domicilio';
  orderChannel?: 'venta_tienda' | 'reparto' | 'recoger_tienda';
  address?: string;
  deliveryDate: string; // YYYY-MM-DD
  deliveryTime: string; // HH:MM
  items: OrderItem[];
  total: number;
  deposit: number; // anticipo
  pendingAmount: number; // saldo pendiente
  paymentStatus: 'pendiente' | 'anticipo' | 'pagado';
  assignedDriverId: 'osvaldo' | 'simon' | 'ninguno';
  deliveryStatus: 'pendiente' | 'en_camino' | 'entregado';
  notes?: string;
  createdAt: string;
  coordinates?: {
    lat: number;
    lng: number;
  };
  collectedAmount?: number;
  deliveredAt?: string;
  // Campos de Crédito a Fin de Mes y Facturación / Contabilidad
  isMonthlyCredit?: boolean; // Cliente con pago a fin de mes / Crédito comercial
  requiresInvoice?: boolean; // ¿Requiere factura fiscal?
  invoiceStatus?: 'no_requerida' | 'pendiente' | 'facturado' | 'emitida' | 'cancelada'; // Estado de facturación
  invoiceFolio?: string; // Folio de Factura (ej. FAC-2024-88) o UUID SAT
  rfc?: string; // RFC para timbrado
  businessName?: string; // Razón Social del cliente / empresa
  cfdiUse?: string; // Uso de CFDI (ej. G03 - Gastos en general)
  paidDate?: string; // Fecha en que se liquidó
  paidMethod?: 'efectivo' | 'transferencia' | 'tarjeta' | 'mercadopago' | 'cheque'; // Método de cobro liquidado
  paidReference?: string; // Referencia bancaria o folio de pago
  accountingNotes?: string; // Notas de la contadora
  origin?: 'mostrador' | 'pedido_directo' | 'pedidos_baguettes' | 'pedidos_roscas';
  branch?: BranchId;
  baguetteOrderNumber?: number;
  roscaOrderNumber?: number;
}

export interface DeliveryClientBreadItem {
  breadName: string;
  unitPrice: number;
}

export interface DriverCustomer {
  id: string;
  name: string;
  driverId: 'osvaldo' | 'simon' | 'tienda';
  customerType?: 'reparto' | 'recoger_tienda';
  phone?: string;
  address?: string;
  notes?: string;
  defaultPayment?: 'credito' | 'contado';
  priceListKey?: string;
  customPriceOverrides?: Record<string, number>;
  items?: DeliveryClientBreadItem[];
  updatedAt?: string;
}

export interface DeliveryRunMetadata {
  key: string;
  clientId: string;
  clientName: string;
  deliveryNumber: number;
  time: string;
  timestamp: string;
  previousTime?: string;
  previousPieces?: number;
  previousAmount?: number;
}

export interface Driver {
  id: 'osvaldo' | 'simon';
  name: string;
  phone: string;
  vehicle: string;
  pin: string;
  avatarColor: string;
  assignedCustomers?: string[];
}

export interface CashOutflowItem {
  id: string;
  concept: string; // e.g. "Pago Harinera", "Gas", "Proveedor Huevo", "Bolsas", etc.
  amount: number;
  time: string; // Auto-recorded time
  recipient?: string;
  notes?: string;
  date?: string; // YYYY-MM-DD
  shiftCode?: 'turno1' | 'turno2' | 'completo' | string;
  shiftName?: string;
  branch?: BranchId; // 'refugio' (default) | 'zakia'
  createdAt?: string;
}

export interface NonBreadItemSummary {
  name: string;
  quantity: number;
  total: number;
}

export interface ShiftCutRecord {
  id: string;
  folio: string;
  branch?: BranchId; // 'refugio' (default) | 'zakia'
  date: string; // YYYY-MM-DD
  time: string; // Auto-recorded time
  cashierName: string; // Name of cashier / person on duty
  shiftName: 'Turno 1 (Mañana)' | 'Turno 2 (Tarde)' | 'Turno Completo' | string;
  initialCash: number; // Fondo inicial de caja
  totalGrossSales: number; // Ventas totales
  totalCashSales: number; // Ventas en efectivo
  totalCardSales: number; // Ventas con tarjeta
  rawCardTerminalTotal?: number; // Lectura total acumulada en terminal bancaria en Turno 2 antes de restar T1
  shift1CardDeduction?: number; // Venta con tarjeta del Turno 1 descontada para el cierre del Turno 2
  systemGrossSales?: number; // Total de venta registrado en tickets del sistema
  systemCashSales?: number; // Efectivo registrado en tickets
  systemCardSales?: number; // Tarjeta registrada en tickets
  isCardManualOverride?: boolean; // Indica si el monto con tarjeta fue ingresado manualmente
  totalBreadSales?: number; // Venta de Pan ($)
  totalNonBreadSales?: number; // Venta de Otros / No Pan ($)
  breadPieces?: number; // Piezas de pan
  nonBreadPieces?: number; // Piezas / unidades de otros productos
  nonBreadItems?: NonBreadItemSummary[]; // Desglose itemizado de productos no pan registrados (ej. paletas, quesos)
  totalPieces: number; // Piezas totales
  ticketsCount: number; // Total tickets
  outflows: CashOutflowItem[]; // Salidas / Pagos a proveedores
  totalOutflows: number; // Suma de salidas
  expectedCashInDrawer: number; // Efectivo total esperado en el cajón: (initialCash + totalCashSales - totalOutflows)
  nextShiftCash?: number; // Fondo que se deja en caja para el siguiente turno (por default $1,000)
  cashToDeliver?: number; // Efectivo neto a retirar / entregar al patrón o sobre (lo que quedó para la bolsita)
  expectedInBag?: number; // Lo que tenía que ponerse en bolsita según ventas en efectivo menos salidas
  actualInBag?: number; // Lo que realmente quedó contado para la bolsita
  bagDifference?: number; // Diferencia del cuadre de bolsita: actualInBag - expectedInBag
  actualCashInDrawer?: number; // Conteo real físico de dinero
  difference?: number; // Sobrante / Faltante
  nextShiftBillsBreakdown?: { [denom: number]: number }; // Desglose de billetes que se dejan para sig. turno
  drawerCashBreakdown?: { [denom: number]: number }; // Desglose por billetes y monedas contados de lo que quedó
  notes?: string;
  createdAt: string;
}

export interface Settings {
  bakeryName: string;
  slogan: string;
  phone: string;
  address: string;
  ticketFooter: string;
  loyaltyPointsPerPesos: number; // e.g. 20 (every 20 pesos gives 1 point)
  loyaltyValuePerPoint: number; // 1 point = 1 peso
  quickPrices: number[];
  pinAdmin: string;
  adminPin?: string;
  taxRate: number; // 0 for bakeries usually
  ticketPaperWidth?: '58mm' | '80mm'; // Default 58mm standard compact thermal paper
  mpDeviceId?: string; // Terminal Mercado Pago Point Device ID (default 'N950NCD500070018')
  mpTerminalName?: string;
  mpPublicKey?: string;
  mpAccessToken?: string;
  mpClientId?: string;
  mpClientSecret?: string;
}

export interface ZettleDeviceInfo {
  id: string;
  name: string;
  connected: boolean;
  batteryLevel?: number; // e.g. 85%
  lastConnected?: string;
  deviceType?: 'Zettle Reader 2' | 'Zettle Terminal' | 'Zettle Reader 1' | 'Terminal Bluetooth POS';
}

export interface ZettlePaymentSession {
  amount: number;
  folio: string;
  status: 'idle' | 'connecting' | 'awaiting_card' | 'processing' | 'approved' | 'declined' | 'cancelled';
  authCode?: string;
  reference?: string;
  last4?: string;
  errorMessage?: string;
}

export type ExpenseCategory = 
  | 'nomina' // Mano de Obra y Cargas
  | 'materia_prima' // Harinas (Dialpa), levaduras, huevo, mantequilla, cremas
  | 'renta' // Renta de local comercial
  | 'servicios' // Gas LP hornos, Luz trifásica, Agua
  | 'reparto_gasolina' // Gasolinas para rutas de reparto (Simón y Osvaldo)
  | 'mantenimiento' // Maquinaria, hornos, mantenimiento general
  | 'impuestos_fiscal' // IMSS/Infonavit patronal, Contabilidad, Impuestos
  | 'otros'; // Insumos de limpieza, empaque, fumigación

export type ExpenseFrequency = 'semanal' | 'quincenal' | 'mensual' | 'unico';

export interface SupplierBankInfo {
  id: string; // e.g., `${branch}_${templateId || normalizedKey}`
  branch?: 'refugio' | 'zakia';
  templateId?: string;
  supplierName: string;
  beneficiaryName: string; // Nombre del titular / beneficiario
  bankName: string; // Banco
  accountNumber: string; // Número de cuenta
  clabe: string; // CLABE interbancaria
  updatedAt?: string;
  customTemplate?: RecurringExpenseTemplate; // Respaldo sincronizado de proveedor/gasto adicional recurrente
  customTemplateDeleted?: boolean; // Marca si el usuario eliminó explícitamente este proveedor adicional
}

export interface SupplierBill {
  id: string;
  supplierName: string; // ej. Dialpa, Cremería Americana, El Trigal, etc.
  category: ExpenseCategory;
  categoryLabel?: string;
  billFolio?: string; // Número de nota o remisión
  templateId?: string; // ID del concepto de la lista del PDF
  orderNumber?: number; // 1 a 23
  receivedDate: string; // YYYY-MM-DD cuando enviaron la cuenta
  dueDate: string; // YYYY-MM-DD (fecha del Viernes de pago)
  amount: number;
  status: 'pendiente' | 'pagado';
  paidDate?: string;
  paidMethod?: 'efectivo' | 'transferencia' | 'cheque';
  paymentFrequency?: 'semanal' | 'mensual'; // Frecuencia con la que se programó
  branch?: 'refugio' | 'zakia'; // Sucursal: El Refugio (Matriz) o Zakia
  notes?: string;
  bankInfo?: {
    beneficiaryName?: string;
    bankName?: string;
    accountNumber?: string;
    clabe?: string;
    updatedAt?: string;
  };
  receiptImageUrl?: string; // Foto de comprobante de pago (base64 comprimida)
  receiptFileName?: string;
  receiptUploadedAt?: string;
  receiptDeletedAt?: string;
  invoiceFolio?: string; // Folio fiscal / número de factura
  invoiceFileUrl?: string; // Archivo de factura (PDF, XML o imagen base64)
  invoiceFileName?: string;
  invoiceUploadedAt?: string;
  invoiceDeletedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface OperationalExpense {
  id: string;
  concept: string; // ej. "Nómina semanal de panaderos", "Renta local El Refugio", "Gas LP hornos"
  category: ExpenseCategory;
  amount: number;
  date: string; // YYYY-MM-DD
  frequency: ExpenseFrequency;
  paymentMethod: 'efectivo' | 'transferencia' | 'cheque';
  recipient?: string;
  supplierBillId?: string; // Si liquidó una cuenta por pagar a proveedor
  branch?: 'refugio' | 'zakia'; // Sucursal: El Refugio o Zakia
  notes?: string;
  createdAt: string;
}

export interface RecurringExpenseTemplate {
  id: string;
  orderNumber: number; // 1 to 23
  concept: string;
  category: ExpenseCategory;
  categoryLabel: string; // "Mano de Obra y Cargas", "Materia Prima e Insumos", "Instalaciones y Servicios", "Operación y Mantenimiento", "Administración y Fiscal"
  weeklyAmount: number;
  monthlyAmount: number;
  percent: number;
  trend?: 'incremento' | 'bajo' | 'estable';
  trendNote?: string;
  recipient: string;
  description: string;
  isCustom?: boolean;
  frequency?: 'semanal' | 'mensual'; // Frecuencia habitual de pago (por ej. renta es mensual completa)
  branch?: 'refugio' | 'zakia'; // Sucursal a la que pertenece la plantilla
}

export interface VipBreadItem {
  breadName: string;
  unitPrice: number;
  category?: string;
}

export interface VipCustomer {
  id: string; // 'vip_bollo_david', 'vip_perrillos_burger', etc.
  name: string; // Nombre del Cliente VIP
  sortOrder?: number;
  phone?: string;
  rfc?: string;
  businessName?: string; // Razón Social para Facturación
  defaultBreadType: string; // Resumen o pan habitual
  defaultAmount?: number; // Monto habitual
  items?: VipBreadItem[]; // Catálogo con precios unitarios estilo Repartos
  requiresInvoice: boolean; // ¿El cliente solicitó o requiere factura?
  notes?: string;
  createdAt: string;
  updatedAt?: string; // Fecha de última modificación (fija el último precio guardado)
}

export interface VipOrderItem {
  breadName: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface VipOrder {
  id: string;
  folio: string;
  date: string; // YYYY-MM-DD
  customerId: string;
  customerName: string;
  customerPhone?: string;
  breadType: string;
  quantities?: Record<string, number>;
  items?: VipOrderItem[];
  totalPieces?: number;
  totalAmount: number; // Monto calculado por piezas o manual
  requiresInvoice: boolean; // Si este pedido requiere factura
  transferReceiptUrl?: string; // Foto de la transferencia bancaria (base64)
  transferReceiptFileName?: string;
  transferReceiptUploadedAt?: string;
  invoiceFolio?: string; // Folio fiscal / número de factura
  invoiceFileUrl?: string; // Archivo legado de la factura (PDF / imagen base64)
  invoiceFileName?: string;
  invoiceUploadedAt?: string;
  invoicePdfUrl?: string; // Archivo PDF de la factura (base64)
  invoicePdfFileName?: string;
  invoicePdfUploadedAt?: string;
  invoiceXmlUrl?: string; // Archivo XML (CFDI) de la factura (base64)
  invoiceXmlFileName?: string;
  invoiceXmlUploadedAt?: string;
  isAudited: boolean; // Cotejado / confirmado
  auditedBy?: string;
  auditedAt?: string;
  paymentStatus: 'pagado' | 'pendiente';
  paymentMethod?: 'transferencia' | 'efectivo' | 'tarjeta' | 'credito';
  paidAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryClientIssue {
  runKey: string;
  clientId: string;
  clientName: string;
  mismatch: boolean;
  comment: string;
  expectedAmount?: number;
  actualAmount?: number;
  updatedAt: string;
}

export interface DriverDaySettlement {
  id: string; // `${date}_${driverId}_${shift}`
  date: string; // YYYY-MM-DD
  driverId: 'osvaldo' | 'simon';
  shift?: DeliveryShift;
  settled: boolean;
  hasMismatch?: boolean;
  deliveredAmount?: number | null;
  comment?: string;
  clientIssues?: Record<string, DeliveryClientIssue>;
  updatedAt: string;
}

export interface CashDayAuditRecord {
  id: string; // `cash_audit_${date}_${branch}`
  date: string; // YYYY-MM-DD
  branch: BranchId; // 'refugio' | 'zakia'
  validated: boolean;
  countedCashOverride?: number | null;
  hasFlag?: boolean;
  comment?: string;
  updatedAt: string;
}



