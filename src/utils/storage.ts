import {
  BreadProduct,
  SaleTicket,
  Customer,
  BakeryOrder,
  Settings,
  Driver,
  DriverCustomer,
  ProductionSheetRow,
  CashOutflowItem,
  ShiftCutRecord,
  OperationalExpense,
  SupplierBill,
  RecurringExpenseTemplate,
  SupplierBankInfo,
  VipCustomer,
  VipOrder,
  VipBreadItem,
  VipOrderItem,
  BranchId,
  DeliveryRunMetadata,
  DeliveryShift,
  DriverDaySettlement,
  CashDayAuditRecord,
  DeliveryClientIssue,
  DeliveryClientBreadItem
} from '../types';
import { REAL_BAKERY_CATALOG, CatalogBreadItem } from '../data/bakeryCatalog';
import { safeSetItem, safeGetItem } from './safeStorage';

export const DEFAULT_SETTINGS: Settings = {
  bakeryName: 'Panaderia Santa Fé el refugio',
  slogan: 'Pan calientito y tradicional.',
  phone: '442 816 3291',
  address: '7:00 am a 10:00 pm',
  ticketFooter: '¡Gracias por su preferencia! Vuelva pronto.',
  loyaltyPointsPerPesos: 20, // $20 pesos = 1 punto
  loyaltyValuePerPoint: 1, // 1 punto = $1 peso
  quickPrices: [5, 6.5, 8, 13, 15, 18, 20, 25, 30, 35],
  pinAdmin: '135792',
  adminPin: '135792',
  taxRate: 0,
  ticketPaperWidth: '58mm',
  mpDeviceId: 'N950NCD500070018',
  mpTerminalName: 'Terminal Mercado Pago Point'
};

// Formato oficial de producción diaria / semanal (3 Hojas de Panadería Santa Fé)
export const DEFAULT_PRODUCTION_SHEET: ProductionSheetRow[] = [
  // ===================== CATEGORÍA 1: SALADO (HOJA 1) =====================
  { id: 'ps_1', category: 'Salado', breadName: 'PAN BLANCO', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_2', category: 'Salado', breadName: 'CHAPATA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_3', category: 'Salado', breadName: 'BAG. HIERBAS', lun: '✓', mar: '', mier: '✓', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_4', category: 'Salado', breadName: 'BAG. AJO', lun: '✓', mar: '', mier: '✓', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_5', category: 'Salado', breadName: 'BAG. PARMESANO', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_6', category: 'Salado', breadName: 'BAG. AJO C/ CHILE', lun: '✓', mar: '', mier: '✓', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_7', category: 'Salado', breadName: 'BAG. AJONJOLÍ', lun: '✓', mar: '', mier: '✓', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_8', category: 'Salado', breadName: 'FENDÚ', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_9', category: 'Salado', breadName: 'TELERA ZAJADA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_10', category: 'Salado', breadName: 'PANINIS', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_11', category: 'Salado', breadName: 'PAMBAZOS', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_12', category: 'Salado', breadName: 'BOLILLOTE', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_13', category: 'Salado', breadName: 'TELEROTA NORMAL', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_14', category: 'Salado', breadName: 'BIROTE TAPATÍO 1', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_15', category: 'Salado', breadName: 'BIROTE TAPATÍO 1.5', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_16', category: 'Salado', breadName: 'TELERA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_17', category: 'Salado', breadName: 'BAGUETTIN', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_18', category: 'Salado', breadName: 'CHAPATA C SEMILLA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },

  // ===================== CATEGORÍA 2: PAN DULCE / BIZCOCHO (HOJAS 1 Y 2) =====================
  { id: 'ps_19', category: 'Pan Dulce / Bizcocho', breadName: 'CONCHA VAINILLA', lun: 'NO', mar: '4 CH', mier: '4 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_20', category: 'Pan Dulce / Bizcocho', breadName: 'CONCHA CHOCO', lun: 'NO', mar: 'NO', mier: '3 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_21', category: 'Pan Dulce / Bizcocho', breadName: 'CONCHA GOUR', lun: '3 CH', mar: '3 CH', mier: '3 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_22', category: 'Pan Dulce / Bizcocho', breadName: 'CONCHA NUEZ', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_23', category: 'Pan Dulce / Bizcocho', breadName: 'NOVIA', lun: 'NO', mar: 'Si', mier: 'NO', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_24', category: 'Pan Dulce / Bizcocho', breadName: 'MANTECONCHA', lun: 'NO', mar: '1/2', mier: 'Si', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_25', category: 'Pan Dulce / Bizcocho', breadName: 'DONA', lun: '3 CH', mar: '3 CH', mier: '3 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_26', category: 'Pan Dulce / Bizcocho', breadName: 'HOJALDRA', lun: 'Si', mar: '', mier: 'Si', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_27', category: 'Pan Dulce / Bizcocho', breadName: 'REBANADA', lun: 'Si', mar: 'Si', mier: 'Si', juev: '', vier: '', sab: '', dom: '' },
  // Danés (incluido en Bizcochos)
  { id: 'ps_28', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'CUERNITO', lun: '3 CH', mar: '2 CH', mier: '4 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_29', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'CHOCOLATIN', lun: '1 CH', mar: '2 CH', mier: '3 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_30', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'PEINETA ZARZAMORA', lun: '8 PZ', mar: '10 PZ', mier: '10 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_31', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'PIERNA', lun: '1 y 1', mar: 'Blanca', mier: '1/2 y 1/2', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_32', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'BARQUILLO', lun: 'Si', mar: 'NO', mier: 'NO', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_33', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'ROLLO Q. CREMA', lun: 'NO', mar: '12 PZ', mier: '10 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_34', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'ROLLO DE HIGO', lun: '6 PZ', mar: '6 PZ', mier: '6 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_35', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'NIDO DE ARROZ', lun: 'NO', mar: 'NO', mier: 'Si', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_36', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'MOÑO', lun: 'NO', mar: 'Si', mier: 'Poco', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_37', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'BIGOTE DE CAJETA', lun: 'NO', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_38', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'BIGOTE NUEZ COCOA', lun: 'NO', mar: '6 PZ', mier: '6 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_39', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'ROL DE CANELA', lun: '10 PZ', mar: 'NO', mier: '8 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_40', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'ROL DE HIGO', lun: '10 PZ', mar: '10 PZ', mier: '8 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_41', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'ROL DE AVELLANA', lun: '10 PZ', mar: '15 PZ', mier: '12 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_42', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'BIGOTE AVELLANA', lun: '8 PZ', mar: '6 PZ', mier: '8 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_43', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'TRENZA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_44', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'PAN DE FERIA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_45', category: 'Pan Dulce / Bizcocho', subgroup: 'Danés', breadName: 'CUERNO MANCHEGO', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },

  // ===================== CATEGORÍA 3: FEITE Y BATIDOS (HOJAS 2 Y 3) =====================
  { id: 'ps_46', category: 'Feite y Batidos', breadName: 'OJO DE CONCHA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_47', category: 'Feite y Batidos', breadName: 'OJO DE PANCHA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_48', category: 'Feite y Batidos', breadName: 'CAMPECHANA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_49', category: 'Feite y Batidos', breadName: 'OREJA', lun: 'Si', mar: 'Si', mier: '4 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_50', category: 'Feite y Batidos', breadName: 'SACRISTÁN', lun: 'Si', mar: 'NO', mier: '2 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_51', category: 'Feite y Batidos', breadName: 'ABANICO', lun: 'Si', mar: 'Si', mier: '3 CH', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_52', category: 'Feite y Batidos', breadName: 'CUADRO COCO', lun: 'Si', mar: 'Si', mier: 'NO', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_53', category: 'Feite y Batidos', breadName: 'BROCA', lun: 'NO', mar: 'NO', mier: 'NO', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_54', category: 'Feite y Batidos', breadName: 'BANDERILLA', lun: 'NO', mar: 'NO', mier: 'Si', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_55', category: 'Feite y Batidos', breadName: 'PASTEL / STRUDELL CHOCOLATE', lun: '15 PZ', mar: '15 PZ', mier: '15 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_56', category: 'Feite y Batidos', breadName: 'STRUDELL FRESA', lun: '15 PZ', mar: '15 PZ', mier: '15 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_57', category: 'Feite y Batidos', breadName: 'STRUDELL PIÑA', lun: '15 PZ', mar: '15 PZ', mier: '15 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_58', category: 'Feite y Batidos', breadName: 'STRUDELL PASTELERA', lun: '', mar: '', mier: '15 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_59', category: 'Feite y Batidos', breadName: 'STRUDELL MANZANA', lun: '10 PZ', mar: 'NO', mier: 'NO', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_60', category: 'Feite y Batidos', breadName: 'EMPANADA PIÑA', lun: '', mar: '', mier: '6 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_61', category: 'Feite y Batidos', breadName: 'EMPANADA ARROZ', lun: '', mar: '8 PZ', mier: '6 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_62', category: 'Feite y Batidos', breadName: 'EMPANADA HIGO', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_63', category: 'Feite y Batidos', breadName: 'EMPANADA AVELLANA', lun: '', mar: '6 PZ', mier: '6 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_64', category: 'Feite y Batidos', breadName: 'EMPANADA MANZANA', lun: '', mar: '6 PZ', mier: '6 PZ', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_65', category: 'Feite y Batidos', breadName: 'CUBILETE QUESO', lun: '1 placa', mar: '1 placa', mier: '1 placa', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_66', category: 'Feite y Batidos', breadName: 'CUBILETE FRESA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_67', category: 'Feite y Batidos', breadName: 'CUBILETE PIÑA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_68', category: 'Feite y Batidos', breadName: 'CUBILETE Q. C/ NUEZ', lun: '1/2', mar: '1/2', mier: '1/2', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_69', category: 'Feite y Batidos', breadName: 'PAN DE ELOTE', lun: '1/2', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_70', category: 'Feite y Batidos', breadName: 'BERRINCHES', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_71', category: 'Feite y Batidos', breadName: 'MANTECADA', lun: '1/2', mar: 'NO', mier: '1 Placa', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_72', category: 'Feite y Batidos', breadName: 'MANTECADA CHOCO', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_73', category: 'Feite y Batidos', breadName: 'CHINO', lun: 'N/P/CO/CH', mar: 'N/P/CO/CH', mier: 'N/P/CO/CH', juev: 'N/P/CO/CH', vier: 'N/P/CO/CH', sab: 'N/P/CO/CH', dom: 'N/P/CO/CH' },
  { id: 'ps_74', category: 'Feite y Batidos', breadName: 'PANQUECITO', lun: 'N/P/CO/CH', mar: 'N/P/CO/CH', mier: 'N/P/CO/CH', juev: 'N/P/CO/CH', vier: 'N/P/CO/CH', sab: 'N/P/CO/CH', dom: 'N/P/CO/CH' },
  { id: 'ps_75', category: 'Feite y Batidos', breadName: 'ROSCA', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_76', category: 'Feite y Batidos', breadName: 'PANQUÉ CHICO', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_77', category: 'Feite y Batidos', breadName: 'PANQUÉ GDE', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_78', category: 'Feite y Batidos', breadName: 'PINGÜINOS', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
  { id: 'ps_79', category: 'Feite y Batidos', breadName: 'GARIBALDI', lun: '', mar: '', mier: '', juev: '', vier: '', sab: '', dom: '' },
];

export const DEFAULT_PRODUCTS: BreadProduct[] = [
  { id: 'p4_pref', name: 'Pan Preferente $4', price: 4, category: 'Pan Dulce Tradicional' },
  { id: 'p5', name: 'Bolillo / Telera Chica $5', price: 5, category: 'Bolillo y Telera', isQuickPreset: true },
  { id: 'p5_5_pref', name: 'Pan Preferente $5.50', price: 5.5, category: 'Pan Dulce Tradicional' },
  { id: 'p6_pref', name: 'Pan Preferente $6', price: 6, category: 'Pan Dulce Tradicional' },
  { id: 'p6_5', name: 'Pan Especial / Telera $6.50', price: 6.5, category: 'Bolillo y Telera', isQuickPreset: true },
  { id: 'p7_pref', name: 'Pan Preferente $7', price: 7, category: 'Pan Dulce Tradicional' },
  { id: 'p7_5_pref', name: 'Pan Preferente $7.50', price: 7.5, category: 'Pan Dulce Tradicional' },
  { id: 'p8', name: 'Dona Mini $8', price: 8, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p9_pref', name: 'Pan Preferente $9', price: 9, category: 'Pan Dulce Tradicional' },
  { id: 'p10_pref', name: 'Pan Preferente $10', price: 10, category: 'Pan Dulce Tradicional' },
  { id: 'p11_pref', name: 'Pan Preferente $11', price: 11, category: 'Pan Dulce Tradicional' },
  { id: 'p12', name: 'Dona / Pan Dulce $12', price: 12, category: 'Pan Dulce Tradicional', isQuickPreset: false },
  { id: 'p12_5_pref', name: 'Pan Fino Preferente $12.50', price: 12.5, category: 'Pan Dulce Tradicional' },
  { id: 'p13', name: 'Dona / Pan Dulce $13', price: 13, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p13_pref', name: 'Pan Preferente $13', price: 13, category: 'Pan Dulce Tradicional' },
  { id: 'p15', name: 'Concha / Pan Fino $15', price: 15, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p16_pref', name: 'Pan Preferente $16', price: 16, category: 'Pan Dulce Tradicional' },
  { id: 'p18', name: 'Cuerno de Mantequilla $18', price: 18, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p20', name: 'Oreja / Empanada $20', price: 20, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p25', name: 'Panqué Individual $25', price: 25, category: 'Panqués y Galletas', isQuickPreset: true },
  { id: 'p30', name: 'Pan Relleno / Especial $30', price: 30, category: 'Panqués y Galletas', isQuickPreset: true },
  { id: 'p35_bread', name: 'Panqué Grande / Especial $35', price: 35, category: 'Panqués y Galletas', isQuickPreset: true },
  // Companion & Dairy
  { id: 'p_leche_grande_35', name: 'Leche Grande $35', price: 35, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_lechitas_18', name: 'Lechita $18', price: 18, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_choco_abuelita_tab_30', name: 'Chocolate Abuelita Tabletilla $30', price: 30, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_choco_abuelita_tab_60', name: 'Chocolate Abuelita Tableta $60', price: 60, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_choco_abuelita_caja_180', name: 'Chocolate Abuelita Caja $180', price: 180, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_gelatina_20', name: 'Gelatina', price: 20, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_arroz_leche_25', name: 'Arroz con Leche', price: 25, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_pastel_65', name: 'Pastel $65', price: 65, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_pastel_35', name: 'Pastel $35', price: 35, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_pastel_25', name: 'Pastel $25', price: 25, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_galletas_35', name: 'Galletas $35', price: 35, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_galletas_50', name: 'Galletas $50', price: 50, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_galletas_65', name: 'Galletas $65', price: 65, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_baguette_50', name: 'Baguette $50', price: 50, category: 'Bolillo y Telera', isQuickPreset: true },
  { id: 'p_domo_25', name: 'Charola / Domo $25', price: 25, category: 'Lácteos y Acompañamientos', isQuickPreset: false },
  { id: 'p_cafe_130', name: 'Café $130', price: 130, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_cafe_capuccino_chico_35', name: 'Capuccino Chico $35', price: 35, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_cafe_capuccino_grande_45', name: 'Capuccino Grande $45', price: 45, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_cafe_americano_chico_30', name: 'Americano Chico $30', price: 30, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_cafe_americano_grande_35', name: 'Americano Grande $35', price: 35, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_miel_170', name: 'Miel $170', price: 170, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_nata', name: 'Nata $90', price: 90, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_cajeta_130', name: 'Cajeta $130', price: 130, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_rosca_55', name: 'Rosca Cajita $55', price: 55, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p_rosca_50', name: 'Rosca Bolsita $50', price: 50, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p_mono_rosca_120', name: 'Moño Rosca $120', price: 120, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p_esfera_35', name: 'Esfera $35', price: 35, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p_dona_junior_15', name: 'Dona Junior $15', price: 15, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p_dona_especial_20', name: 'Dona Especial $20', price: 20, category: 'Pan Dulce Tradicional', isQuickPreset: true },
  { id: 'p_queso', name: 'Queso de Rancho', price: 150, category: 'Lácteos y Acompañamientos', isQuickPreset: false },
  { id: 'p_granola_160', name: 'Granola Artesanal $160', price: 160, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_paleta_40', name: 'Paleta de Hielo $40', price: 40, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_paleta_45', name: 'Paleta de Hielo $45', price: 45, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p_paleta_50', name: 'Paleta de Hielo $50', price: 50, category: 'Lácteos y Acompañamientos', isQuickPreset: true },
  { id: 'p100', name: 'Pastel Individual / Tarta Frutas', price: 100, category: 'Pasteles y Tartas', isQuickPreset: false },
  // Extra catalog items
  { id: 'p_concha_choco', name: 'Concha Especial Chocolate', price: 15, category: 'Pan Dulce Tradicional' },
  { id: 'p_ojo_buey', name: 'Ojo de Buey', price: 12, category: 'Pan Dulce Tradicional' },
  { id: 'p_beso', name: 'Beso de Mermelada', price: 14, category: 'Pan Dulce Tradicional' },
  { id: 'p_polvoron', name: 'Polvorón Tricolor', price: 12, category: 'Panqués y Galletas' },
  { id: 'p_trenza', name: 'Trenza de Canela y Nuez', price: 22, category: 'Pan Dulce Tradicional' },
  { id: 'p_teleras_paq', name: 'Paquete de 10 Teleras', price: 75, category: 'Bolillo y Telera' },
  { id: 'p_pastel_fresa', name: 'Pastel Tres Leches con Fresa', price: 280, category: 'Pasteles y Tartas' },
  { id: 'p_empanadas_docena', name: 'Docena de Empanadas Mixtas', price: 190, category: 'Bocadillos y Empanadas' },
];

export const DEFAULT_DRIVERS: Driver[] = [
  {
    id: 'osvaldo',
    name: 'Osvaldo Morales',
    phone: '442 816 3291',
    vehicle: 'Motocicleta Itálika 125 (Placa SF-442)',
    pin: '1111',
    avatarColor: 'bg-blue-500',
    assignedCustomers: ['Esperanza', 'Paola', 'Vicky', 'Star Medica']
  },
  {
    id: 'simon',
    name: 'Simón Gómez',
    phone: '442 765 4321',
    vehicle: 'Motocicleta Vento 150 (Placa SF-881)',
    pin: '2222',
    avatarColor: 'bg-emerald-500',
    assignedCustomers: [
      'Cremeria Angeles 1',
      'Cremeria Angeles 2',
      'Chopi',
      'Ana pozo',
      'Super Rivera',
      'Aby',
      'Liz',
      'San José',
      'Miriam pozo',
      'Super'
    ]
  }
];

export const DEFAULT_DRIVER_CUSTOMERS: DriverCustomer[] = [
  // ==================== SIMÓN (14 Clientes de Reparto) ====================
  {
    id: 'dc_sim_sanjose',
    name: 'Abarrotes "san jose"',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_pollo',
    name: 'Abarrotes el pollo',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_aby',
    name: 'Cremeria aby',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_angeles1',
    name: 'Cremeria angeles "1"',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_angeles2',
    name: 'Cremeria angeles "2"',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_liz',
    name: 'Cremeria liz',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_miriam',
    name: 'Miriam pozo',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce trad', unitPrice: 8.50 },
      { breadName: 'Dulce rell', unitPrice: 13.00 },
      { breadName: 'Cubilete', unitPrice: 16.00 },
      { breadName: 'Mil hojas', unitPrice: 22.00 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_anapozo',
    name: 'Ana pozo san francisco',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce trad', unitPrice: 8.50 },
      { breadName: 'Dulce rell', unitPrice: 13.00 },
      { breadName: 'Concha', unitPrice: 10.00 },
      { breadName: 'Cubilete', unitPrice: 16.00 },
      { breadName: 'Cubilete c/nuez', unitPrice: 18.00 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_hopewash',
    name: 'Hope wash',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Cuernito normal para rellenar', unitPrice: 10.80 },
      { breadName: 'Bagel natural', unitPrice: 10.00 },
      { breadName: 'Bagel con queso', unitPrice: 12.00 },
      { breadName: 'Chapata natural para sandwich de 18 cm.', unitPrice: 13.00 },
      { breadName: 'Chapata con queso para sandwich de 18 cm.', unitPrice: 15.00 },
      { breadName: 'Pan baguet de 18 cm.', unitPrice: 6.50 },
      { breadName: 'Pan baguet de 25 cm.', unitPrice: 18.00 },
      { breadName: 'Pan baguet de 50 cm.', unitPrice: 40.00 },
      { breadName: 'Pan dulce miniatura tradicional de 40g', unitPrice: 8.64 },
      { breadName: 'Pan dulce miniatura especial/relleno de 40g', unitPrice: 10.80 },
      { breadName: 'Pan de caja (natural, multigrano, centeno)', unitPrice: 64.80 },
      { breadName: 'Pan de caja brioche', unitPrice: 75.60 },
      { breadName: 'Filón masa madre natural', unitPrice: 50.00 },
      { breadName: 'Pan dulce tradicional de 80/90 gms', unitPrice: 10.80 },
      { breadName: 'Pan dulce relleno 100/120gms', unitPrice: 16.20 },
      { breadName: 'Mini bolillo', unitPrice: 3.50 },
      { breadName: 'Bolillo normal', unitPrice: 5.00 },
      { breadName: 'Telera', unitPrice: 5.50 },
      { breadName: 'Pan para pambazos', unitPrice: 5.00 },
      { breadName: 'Bollo para hamburguesa', unitPrice: 9.00 },
      { breadName: 'Croissant natural', unitPrice: 19.44 },
      { breadName: 'Bollo de servicio mini con queso crema', unitPrice: 8.64 },
      { breadName: 'Bollo de servicio mini natural', unitPrice: 6.00 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_superrivera',
    name: 'Súper rivera',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_tavio',
    name: 'Tortas tavio',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Telera', unitPrice: 7.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_chopi',
    name: 'Chopi',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_ladra',
    name: 'La Dra',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_cabrera',
    name: 'Cabrera',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_sim_simon',
    name: 'Simón',
    driverId: 'simon',
    customerType: 'reparto',
    items: [
      { breadName: 'Pambazo', unitPrice: 6.00 },
      { breadName: 'Pambazo mini', unitPrice: 4.50 },
      { breadName: 'Baguette gde', unitPrice: 40.00 },
      { breadName: 'Baguette chico', unitPrice: 15.00 },
      { breadName: 'Galletas', unitPrice: 45.00 },
      { breadName: 'Roscas', unitPrice: 45.00 },
      { breadName: 'Rosca bolsa', unitPrice: 40.00 }
    ]
  },

  // ==================== OSVALDO (9 Clientes de Reparto) ====================
  {
    id: 'dc_osv_zancudo',
    name: 'El Zancudo',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_osv_calero',
    name: 'Esperanza "el calero"',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_osv_lupita',
    name: 'Miscelanea "lupita"',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_osv_paola',
    name: 'Paola miscelanea',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_osv_carrorojo',
    name: 'Tortas el carro rojo',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Telera', unitPrice: 7.50 },
      { breadName: 'Pan Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_osv_vicky',
    name: 'Vicky',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00 },
      { breadName: 'Dulce', unitPrice: 8.50 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_osv_starmedica',
    name: 'Star medica',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Pan para Comedor / Hospital', unitPrice: 0.00 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_osv_campogolf',
    name: 'Campo de Golf',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Pan para Restaurante', unitPrice: 0.00 },
      { breadName: 'Bolillo', unitPrice: 0.00 },
      { breadName: 'Rosca', unitPrice: 45.00 }
    ]
  },
  {
    id: 'dc_osv_osvaldo',
    name: 'Osvaldo',
    driverId: 'osvaldo',
    customerType: 'reparto',
    items: [
      { breadName: 'Pambazo', unitPrice: 6.00 },
      { breadName: 'Pambazo mini', unitPrice: 4.50 },
      { breadName: 'Baguette gde', unitPrice: 40.00 },
      { breadName: 'Baguette chico', unitPrice: 15.00 },
      { breadName: 'Galletas', unitPrice: 45.00 },
      { breadName: 'Roscas', unitPrice: 45.00 },
      { breadName: 'Rosca bolsa', unitPrice: 40.00 }
    ]
  },

  // ==================== PIDE Y RECOGE EN TIENDA ====================
  { id: 'dc_pk_1', name: 'Trascos', driverId: 'tienda', customerType: 'recoger_tienda', items: [{ breadName: 'Pan tradicional', unitPrice: 10.00 }] },
  { id: 'dc_pk_2', name: 'Magda', driverId: 'tienda', customerType: 'recoger_tienda', items: [{ breadName: 'Pan dulce', unitPrice: 12.00 }] },
  { id: 'dc_pk_3', name: 'Bollos David', driverId: 'tienda', customerType: 'recoger_tienda', items: [{ breadName: 'Bollos hamburguesa', unitPrice: 9.00 }] },
  { id: 'dc_pk_4', name: 'Deliz', driverId: 'tienda', customerType: 'recoger_tienda', items: [{ breadName: 'Baguette y especial', unitPrice: 15.00 }] }
];

// Formatea cualquier objeto Date a YYYY-MM-DD en zona horaria LOCAL (evita desfase UTC)
export function formatLocalDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Desplaza una fecha YYYY-MM-DD por N días en hora local segura (mediodía)
export function shiftLocalDate(dateStr: string, deltaDays: number): string {
  try {
    const clean = (dateStr || '').trim().slice(0, 10);
    const parts = clean.split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const day = parseInt(parts[2], 10);
      const d = new Date(y, m, day, 12, 0, 0);
      d.setDate(d.getDate() + deltaDays);
      return formatLocalDate(d);
    }
  } catch {
    // fallback
  }
  const d = new Date();
  d.setDate(d.getDate() + deltaDays);
  return formatLocalDate(d);
}

// Helper to get today's date formatted as YYYY-MM-DD (local)
export function getTodayString(): string {
  return formatLocalDate(new Date());
}

// Helper to get yesterday's date formatted as YYYY-MM-DD (local)
export function getYesterdayString(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return formatLocalDate(d);
}

// Helper to get tomorrow's date formatted as YYYY-MM-DD (local)
export function getTomorrowString(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return formatLocalDate(d);
}

export function getNowTimeString(includeSeconds = true): string {
  const now = new Date();
  if (includeSeconds) {
    return now.toTimeString().slice(0, 8); // "HH:MM:SS"
  }
  return now.toTimeString().slice(0, 5); // "HH:MM"
}

// Convertir hora tipo "02:30 PM" o "14:30" a minutos del día
export function parseTimeToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const str = timeStr.trim().toUpperCase();
  const isPM = str.includes('PM') || str.includes('P.M.');
  const isAM = str.includes('AM') || str.includes('A.M.');
  
  const clean = str.replace(/[^0-9:]/g, '');
  const parts = clean.split(':');
  let h = parseInt(parts[0] || '0', 10);
  const m = parseInt(parts[1] || '0', 10);
  
  if (isPM && h < 12) h += 12;
  if (isAM && h === 12) h = 0;
  
  return h * 60 + m;
}

// Determina el turno por horario estándar:
// Turno 1: 06:50 AM (410 mins) a 15:00 HRS (900 mins)
// Turno 2: 15:01 HRS (901 mins) a 22:10 HRS (1330 mins)
export function getTicketShiftByTime(timeStr: string): 'turno1' | 'turno2' {
  const mins = parseTimeToMinutes(timeStr);
  if (mins >= 410 && mins <= 900) {
    return 'turno1';
  }
  if (mins > 900 && mins <= 1330) {
    return 'turno2';
  }
  if (mins < 410) {
    return 'turno1';
  }
  return 'turno2';
}

// Resuelve el turno de un ticket: respeta el shift manual registrado primero, con respaldo por hora
export function resolveTicketShift(ticket: { shift?: 'turno1' | 'turno2'; time?: string }): 'turno1' | 'turno2' {
  if (ticket.shift === 'turno1' || ticket.shift === 'turno2') {
    return ticket.shift;
  }
  return getTicketShiftByTime(ticket.time || '');
}

export const INITIAL_CUSTOMERS: Customer[] = [
  { id: 'c1', name: 'Doña Carmen Ramírez', phone: '5511223344', points: 35, totalSpent: 700, visitsCount: 14, lastVisit: getTodayString() },
  { id: 'c2', name: 'Sr. Roberto Vargas', phone: '5522334455', points: 60, totalSpent: 1200, visitsCount: 8, lastVisit: getTodayString() },
  { id: 'c3', name: 'Dra. María Elena Garza', phone: '5533445566', points: 15, totalSpent: 300, visitsCount: 3, lastVisit: getTodayString() },
  { id: 'c4', name: 'Ing. Gabriel Torres', phone: '5544556677', points: 45, totalSpent: 900, visitsCount: 11, lastVisit: getTodayString() },
  { id: 'c5', name: 'Lucía Mendoza (Cafetería)', phone: '5555667788', points: 120, totalSpent: 2400, visitsCount: 20, lastVisit: getTodayString() },
];

export const INITIAL_ORDERS: BakeryOrder[] = [];

export const INITIAL_TICKETS: SaleTicket[] = [
  {
    id: 't-1001',
    folio: 'T-001001',
    timestamp: new Date(Date.now() - 3600000 * 4).toISOString(),
    date: getTodayString(),
    time: '08:30',
    items: [
      { id: 'i1', name: 'Pan Dulce $10', price: 10, quantity: 5, total: 50 },
      { id: 'i2', name: 'Bolillo $8', price: 8, quantity: 10, total: 80 },
    ],
    subtotal: 130,
    discount: 0,
    total: 130,
    paymentMethod: 'efectivo',
    amountPaid: 150,
    change: 20,
    customerName: 'Doña Carmen Ramírez',
    customerPhone: '5511223344',
    pointsEarned: 6,
    pointsRedeemed: 0,
    cashier: 'Mostrador 1'
  },
  {
    id: 't-1002',
    folio: 'T-001002',
    timestamp: new Date(Date.now() - 3600000 * 3).toISOString(),
    date: getTodayString(),
    time: '09:45',
    items: [
      { id: 'i3', name: 'Pastel 3 Leches $150', price: 150, quantity: 1, total: 150 },
      { id: 'i4', name: 'Cuerno $18', price: 18, quantity: 4, total: 72 },
    ],
    subtotal: 222,
    discount: 10,
    total: 212,
    paymentMethod: 'tarjeta',
    amountPaid: 212,
    change: 0,
    customerName: 'Sr. Roberto Vargas',
    customerPhone: '5522334455',
    pointsEarned: 10,
    pointsRedeemed: 10,
    cashier: 'Mostrador 1'
  },
  {
    id: 't-1003',
    folio: 'T-001003',
    timestamp: new Date(Date.now() - 3600000 * 2).toISOString(),
    date: getTodayString(),
    time: '11:15',
    items: [
      { id: 'i5', name: 'Pan Dulce $12', price: 12, quantity: 6, total: 72 },
      { id: 'i6', name: 'Orejas $20', price: 20, quantity: 3, total: 60 },
    ],
    subtotal: 132,
    discount: 0,
    total: 132,
    paymentMethod: 'efectivo',
    amountPaid: 200,
    change: 68,
    pointsEarned: 6,
    pointsRedeemed: 0,
    cashier: 'Mostrador 1'
  },
  {
    id: 't-1004',
    folio: 'T-001004',
    timestamp: new Date(Date.now() - 3600000 * 1).toISOString(),
    date: getTodayString(),
    time: '12:40',
    items: [
      { id: 'i7', name: 'Rosca Mediana $90', price: 90, quantity: 1, total: 90 },
      { id: 'i8', name: 'Panqué Nuez $25', price: 25, quantity: 2, total: 50 },
    ],
    subtotal: 140,
    discount: 0,
    total: 140,
    paymentMethod: 'tarjeta',
    amountPaid: 140,
    change: 0,
    customerName: 'Dra. María Elena Garza',
    customerPhone: '5533445566',
    pointsEarned: 7,
    pointsRedeemed: 0,
    cashier: 'Mostrador 1'
  }
];

// Storage keys
export const STORAGE_KEYS = {
  SETTINGS: 'santafe_settings_v1',
  PRODUCTS: 'santafe_products_v1',
  TICKETS: 'santafe_tickets_v1',
  CUSTOMERS: 'santafe_customers_v1',
  ORDERS: 'santafe_orders_v1',
  DRIVERS: 'santafe_drivers_v1',
  DRIVER_CUSTOMERS: 'santafe_driver_customers_v1',
  PRODUCTION_SHEET: 'santafe_production_sheet_v1',
  NEXT_TICKET_NUM: 'santafe_next_ticket_num_v1',
  NEXT_ORDER_NUM: 'santafe_next_order_num_v1',
  OUTFLOWS: 'santafe_outflows_v1',
  SHIFT_CUTS: 'santafe_shift_cuts_v1',
  NEXT_CUT_NUM: 'santafe_next_cut_num_v1',
  MASTER_CATALOG: 'santafe_master_catalog_v2',
  OPERATIONAL_EXPENSES: 'santafe_operational_expenses_v1',
  SUPPLIER_BILLS: 'santafe_supplier_bills_v1',
  SUPPLIER_BANK_PROFILES: 'santafe_supplier_bank_profiles_v1',
  VIP_CUSTOMERS: 'santafe_vip_customers_v1',
  VIP_ORDERS: 'santafe_vip_orders_v1',
  DRIVER_SETTLEMENTS: 'santafe_driver_settlements_v1'
};

export function loadMasterCatalog(): CatalogBreadItem[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.MASTER_CATALOG);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.error('Error loading master catalog', e);
  }
  return REAL_BAKERY_CATALOG;
}

export function saveMasterCatalog(catalog: CatalogBreadItem[]): void {
  safeSetItem(STORAGE_KEYS.MASTER_CATALOG, JSON.stringify(catalog));
}

export function loadProductionSheet(): ProductionSheetRow[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.PRODUCTION_SHEET);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.error('Error loading production sheet', e);
  }
  return DEFAULT_PRODUCTION_SHEET;
}

export function saveProductionSheet(rows: ProductionSheetRow[]): void {
  safeSetItem(STORAGE_KEYS.PRODUCTION_SHEET, JSON.stringify(rows));
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Migrate old default address/name/slogan if still present
      if (!parsed.bakeryName || parsed.bakeryName === 'Panadería Santa Fé' || parsed.bakeryName.includes('"El Refugio"')) {
        parsed.bakeryName = DEFAULT_SETTINGS.bakeryName;
      }
      if (!parsed.slogan || parsed.slogan.includes('Abierto') || parsed.slogan.includes('Tradición Artesanal')) {
        parsed.slogan = DEFAULT_SETTINGS.slogan;
      }
      if (!parsed.address || parsed.address.includes('Campo Real') || parsed.address.includes('Hidalgo')) {
        parsed.address = DEFAULT_SETTINGS.address;
      }
      if (!parsed.phone || parsed.phone.includes('1234')) {
        parsed.phone = DEFAULT_SETTINGS.phone;
      }
      if (parsed.quickPrices && Array.isArray(parsed.quickPrices)) {
        const originalSnapshot = JSON.stringify(parsed.quickPrices);
        const migratedPrices = parsed.quickPrices
          .map((p: number) => {
            const num = Number(p);
            return Math.abs(num - 12) < 0.001 ? 13 : num;
          })
          .filter((num: number) => !isNaN(num) && num > 0 && !(num >= 90 && num <= 100));
        if (!migratedPrices.includes(8)) {
          migratedPrices.push(8);
        }
        parsed.quickPrices = Array.from(new Set<number>(migratedPrices)).sort((a, b) => a - b);
        if (JSON.stringify(parsed.quickPrices) !== originalSnapshot) {
          try {
            safeSetItem(STORAGE_KEYS.SETTINGS, JSON.stringify(parsed));
          } catch {
            // ignore
          }
        }
      }
      const merged = { ...DEFAULT_SETTINGS, ...parsed };
      if (!merged.mpDeviceId || merged.mpDeviceId.trim() === '') {
        merged.mpDeviceId = 'N950NCD500070018';
      }
      return merged;
    }
  } catch (e) {
    console.error('Error loading settings', e);
  }
  return DEFAULT_SETTINGS;
}

export function saveSettings(settings: Settings): void {
  safeSetItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
}

export function loadProducts(): BreadProduct[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.PRODUCTS);
    if (raw) {
      let stored: BreadProduct[] = JSON.parse(raw);
      const existingIds = new Set(stored.map(p => p.id));
      let updated = false;
      DEFAULT_PRODUCTS.forEach(dp => {
        if (!existingIds.has(dp.id)) {
          stored.push(dp);
          updated = true;
        }
      });
      // Asegurar que el producto p8 sea Dona Mini $8
      const p8Product = stored.find(p => p.id === 'p8');
      if (p8Product && !p8Product.name.toLowerCase().includes('dona mini')) {
        p8Product.name = 'Dona Mini $8';
        p8Product.category = 'Pan Dulce Tradicional';
        p8Product.isQuickPreset = true;
        updated = true;
      }
      // Actualizar catálogo de Roscas: Rosca Bolsita $50 y Rosca Cajita $55 (reemplaza Rosca $53)
      const rosca50 = stored.find(p => p.id === 'p_rosca_50');
      if (rosca50 && rosca50.name !== 'Rosca Bolsita $50') {
        rosca50.name = 'Rosca Bolsita $50';
        rosca50.price = 50;
        updated = true;
      }
      const rosca53Idx = stored.findIndex(p => p.id === 'p_rosca_53');
      if (rosca53Idx >= 0) {
        stored.splice(rosca53Idx, 1);
        updated = true;
      }
      if (updated) {
        safeSetItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(stored));
      }
      return stored;
    }
  } catch (e) {
    console.error('Error loading products', e);
  }
  return DEFAULT_PRODUCTS;
}

export function saveProducts(products: BreadProduct[]): void {
  safeSetItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
}

/**
 * Helper para combinar / fusionar listas de Tickets sin perder absolutamente ningún ticket ni venta.
 * Garantiza que ventas que ocurren en el mismo minuto o con segundos de diferencia nunca se sobrescriban.
 * Preserva cobros con tarjeta, folios y detalles de productos.
 */
export function mergeTickets(existing: SaleTicket[], incoming: SaleTicket[]): SaleTicket[] {
  const deleted = getDeletedTicketIds();
  const map = new Map<string, SaleTicket>();

  const getTicketKey = (t: SaleTicket): string => {
    // Si tiene un ID único válido, es la clave primaria inequívoca
    if (t.id && String(t.id).trim() !== '') {
      return `id:${String(t.id).trim()}`;
    }
    // Si tiene un folio único válido, usarlo como clave secundaria
    if (t.folio && String(t.folio).trim() !== '') {
      return `folio:${String(t.folio).trim()}`;
    }
    // Si no tiene ni ID ni folio (ticket antiguo o malformado), asignar ID único para JAMÁS fusionarlo ni perderlo
    const genId = `ticket-${t.timestamp ? new Date(t.timestamp).getTime() : Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    t.id = genId;
    return `id:${genId}`;
  };

  for (const t of existing || []) {
    if (!t) continue;
    if ((t.id && deleted.has(t.id)) || (t.folio && deleted.has(t.folio))) continue;
    const key = getTicketKey(t);
    map.set(key, t);
  }

  for (const t of incoming || []) {
    if (!t) continue;
    if ((t.id && deleted.has(t.id)) || (t.folio && deleted.has(t.folio))) continue;
    const key = getTicketKey(t);
    if (map.has(key)) {
      const prev = map.get(key)!;
      map.set(key, {
        ...prev,
        ...t,
        paymentMethod: t.paymentMethod || prev.paymentMethod,
        cardTerminal: t.cardTerminal || prev.cardTerminal,
        cardAuthCode: t.cardAuthCode || prev.cardAuthCode,
        cardLast4: t.cardLast4 || prev.cardLast4,
        cardReference: t.cardReference || prev.cardReference,
      });
    } else {
      map.set(key, t);
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const timeA = a.timestamp ? new Date(a.timestamp).getTime() : (a.date ? new Date(`${a.date}T${a.time || '00:00:00'}`).getTime() : 0);
    const timeB = b.timestamp ? new Date(b.timestamp).getTime() : (b.date ? new Date(`${b.date}T${b.time || '00:00:00'}`).getTime() : 0);
    const validA = isNaN(timeA) ? 0 : timeA;
    const validB = isNaN(timeB) ? 0 : timeB;
    if (validA !== validB) return validB - validA;
    return (b.folio || b.id || '').localeCompare(a.folio || a.id || '');
  });
}

export const DELETED_ORDERS_KEY = 'santafe_deleted_orders_ids_v1';
export const DELETED_TICKETS_KEY = 'santafe_deleted_tickets_ids_v1';
export const DELETED_EXPENSES_KEY = 'santafe_deleted_expenses_ids_v1';
export const DELETED_BILLS_KEY = 'santafe_deleted_bills_ids_v1';
export const DELETED_VIP_CUSTOMERS_KEY = 'santafe_deleted_vip_customers_ids_v1';
export const DELETED_VIP_ORDERS_KEY = 'santafe_deleted_vip_orders_ids_v1';
export const DELETED_OUTFLOWS_KEY = 'santafe_deleted_outflows_ids_v1';
export const DELETED_DRIVER_CUSTOMERS_KEY = 'santafe_deleted_driver_customers_ids_v1';
export const DELETED_SHIFT_CUTS_KEY = 'santafe_deleted_shift_cuts_ids_v1';

function getDeletedSet(storageKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch {
    // ignore
  }
  return new Set();
}

function addDeletedToSet(storageKey: string, ids: Array<string | undefined>): void {
  try {
    const set = getDeletedSet(storageKey);
    ids.forEach((id) => {
      if (id && String(id).trim() !== '') set.add(String(id).trim());
    });
    const arr = Array.from(set);
    // Limitar a últimos 1000 IDs para no saturar localStorage
    const trimmed = arr.length > 1000 ? arr.slice(arr.length - 1000) : arr;
    safeSetItem(storageKey, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

export function getDeletedOrderIds(): Set<string> {
  return getDeletedSet(DELETED_ORDERS_KEY);
}

export function markOrderAsDeleted(orderId: string, folio?: string): void {
  addDeletedToSet(DELETED_ORDERS_KEY, [orderId, folio]);
}

export function unmarkOrderAsDeleted(orderId?: string, folio?: string): void {
  try {
    const set = getDeletedSet(DELETED_ORDERS_KEY);
    let changed = false;
    if (orderId && set.delete(orderId)) changed = true;
    if (folio && set.delete(folio)) changed = true;
    if (changed) {
      safeSetItem(DELETED_ORDERS_KEY, JSON.stringify(Array.from(set)));
    }
  } catch {
    // ignore
  }
}

export function getDeletedTicketIds(): Set<string> {
  return getDeletedSet(DELETED_TICKETS_KEY);
}

export function markTicketAsDeleted(ticketId: string, folio?: string): void {
  addDeletedToSet(DELETED_TICKETS_KEY, [ticketId, folio]);
}

export function getDeletedOperationalExpenseIds(): Set<string> {
  return getDeletedSet(DELETED_EXPENSES_KEY);
}

export function markOperationalExpenseAsDeleted(expenseId: string): void {
  addDeletedToSet(DELETED_EXPENSES_KEY, [expenseId]);
}

export function getDeletedSupplierBillIds(): Set<string> {
  return getDeletedSet(DELETED_BILLS_KEY);
}

export function markSupplierBillAsDeleted(billId: string): void {
  addDeletedToSet(DELETED_BILLS_KEY, [billId]);
}

export function getDeletedVipCustomerIds(): Set<string> {
  return getDeletedSet(DELETED_VIP_CUSTOMERS_KEY);
}

export function markVipCustomerAsDeleted(customerId: string): void {
  addDeletedToSet(DELETED_VIP_CUSTOMERS_KEY, [customerId]);
}

function removeDeletedFromSet(storageKey: string, ids: Array<string | undefined>): void {
  try {
    const set = getDeletedSet(storageKey);
    let changed = false;
    ids.forEach((id) => {
      const clean = id ? String(id).trim() : '';
      if (clean && set.has(clean)) {
        set.delete(clean);
        changed = true;
      }
    });
    if (changed) {
      safeSetItem(storageKey, JSON.stringify(Array.from(set)));
    }
  } catch {
    // ignore
  }
}

export function getDeletedVipOrderIds(): Set<string> {
  return getDeletedSet(DELETED_VIP_ORDERS_KEY);
}

export function markVipOrderAsDeleted(orderId: string): void {
  addDeletedToSet(DELETED_VIP_ORDERS_KEY, [orderId]);
}

export function unmarkVipOrderAsDeleted(orderId: string): void {
  removeDeletedFromSet(DELETED_VIP_ORDERS_KEY, [orderId]);
}

export function getDeletedOutflowIds(): Set<string> {
  return getDeletedSet(DELETED_OUTFLOWS_KEY);
}

export function markOutflowAsDeleted(outflowId: string): void {
  addDeletedToSet(DELETED_OUTFLOWS_KEY, [outflowId]);
}

export function getDeletedDriverCustomerIds(): Set<string> {
  return getDeletedSet(DELETED_DRIVER_CUSTOMERS_KEY);
}

export function markDriverCustomerAsDeleted(customerId: string): void {
  addDeletedToSet(DELETED_DRIVER_CUSTOMERS_KEY, [customerId]);
}

export function getDeletedShiftCutIds(): Set<string> {
  return getDeletedSet(DELETED_SHIFT_CUTS_KEY);
}

export function markShiftCutAsDeleted(cutId?: string, folio?: string): void {
  addDeletedToSet(DELETED_SHIFT_CUTS_KEY, [cutId, folio]);
}

/**
 * Helper para combinar / fusionar Pedidos sin perder cobros ni adelantos.
 */
export function mergeOrders(existing: BakeryOrder[], incoming: BakeryOrder[]): BakeryOrder[] {
  const deleted = getDeletedOrderIds();
  const map = new Map<string, BakeryOrder>();
  for (const o of existing || []) {
    if (o && (o.id || o.folio)) {
      if (deleted.has(o.id) || (o.folio && deleted.has(o.folio))) continue;
      map.set(o.id || o.folio, o);
    }
  }
  for (const o of incoming || []) {
    if (!o) continue;
    const key = o.id || o.folio;
    if (!key) continue;
    if (deleted.has(o.id) || (o.folio && deleted.has(o.folio))) continue;
    if (map.has(key)) {
      const prev = map.get(key)!;
      const deliveryStatus = (o.deliveryStatus === 'entregado' || prev.deliveryStatus === 'entregado')
        ? 'entregado'
        : (o.deliveryStatus || prev.deliveryStatus);
      const paymentStatus = (o.paymentStatus === 'pagado' || prev.paymentStatus === 'pagado')
        ? 'pagado'
        : (o.paymentStatus || prev.paymentStatus);
      
      const collectedAmount = Math.max(o.collectedAmount || 0, prev.collectedAmount || 0);
      const deposit = Math.max(o.deposit || 0, prev.deposit || 0);
      const effectiveTotal = o.total !== undefined ? o.total : prev.total;
      const pendingAmount = paymentStatus === 'pagado' 
        ? 0 
        : (o.pendingAmount !== undefined ? o.pendingAmount : Math.max(0, effectiveTotal - deposit - collectedAmount));

      map.set(key, {
        ...prev,
        ...o,
        deliveryStatus,
        paymentStatus,
        collectedAmount,
        deposit,
        pendingAmount: Math.max(0, pendingAmount),
        deliveredAt: o.deliveredAt || prev.deliveredAt
      });
    } else {
      map.set(key, o);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const dateA = a.deliveryDate || a.createdAt || '';
    const dateB = b.deliveryDate || b.createdAt || '';
    return dateB.localeCompare(dateA);
  });
}

/**
 * Helper para combinar Cortes de Turno
 */
export function mergeShiftCuts(existing: ShiftCutRecord[], incoming: ShiftCutRecord[]): ShiftCutRecord[] {
  const deleted = getDeletedShiftCutIds();
  const map = new Map<string, ShiftCutRecord>();
  for (const c of existing || []) {
    if (!c) continue;
    if ((c.id && deleted.has(c.id)) || (c.folio && deleted.has(c.folio))) continue;
    const key = c.id || c.folio || `${c.date}_${c.shiftName}`;
    map.set(key, c);
  }
  for (const c of incoming || []) {
    if (!c) continue;
    if ((c.id && deleted.has(c.id)) || (c.folio && deleted.has(c.folio))) continue;
    const key = c.id || c.folio || `${c.date}_${c.shiftName}`;
    map.set(key, { ...(map.get(key) || {}), ...c });
  }
  return Array.from(map.values()).sort((a, b) => {
    const timeA = new Date(a.createdAt || `${a.date}T${a.time || '00:00'}`).getTime();
    const timeB = new Date(b.createdAt || `${b.date}T${b.time || '00:00'}`).getTime();
    return timeB - timeA;
  });
}

/**
 * Helper para combinar Salidas de Dinero
 */
export function mergeOutflows(existing: CashOutflowItem[], incoming: CashOutflowItem[]): CashOutflowItem[] {
  const deleted = getDeletedOutflowIds();
  const map = new Map<string, CashOutflowItem>();
  for (const o of existing || []) {
    if (o?.id && !deleted.has(o.id)) map.set(o.id, o);
  }
  for (const o of incoming || []) {
    if (o?.id && !deleted.has(o.id)) map.set(o.id, { ...(map.get(o.id) || {}), ...o });
  }
  return Array.from(map.values()).sort((a, b) => {
    return (b.time || '').localeCompare(a.time || '');
  });
}

/**
 * Helper para combinar Clientes
 */
export function mergeCustomers(existing: Customer[], incoming: Customer[]): Customer[] {
  const map = new Map<string, Customer>();
  for (const c of existing || []) {
    if (!c) continue;
    const key = c.phone || c.id;
    if (key) map.set(key, c);
  }
  for (const c of incoming || []) {
    if (!c) continue;
    const key = c.phone || c.id;
    if (!key) continue;
    if (map.has(key)) {
      const prev = map.get(key)!;
      map.set(key, {
        ...prev,
        ...c,
        points: Math.max(c.points || 0, prev.points || 0),
        totalSpent: Math.max(c.totalSpent || 0, prev.totalSpent || 0),
        visitsCount: Math.max(c.visitsCount || 0, prev.visitsCount || 0)
      });
    } else {
      map.set(key, c);
    }
  }
  return Array.from(map.values());
}

export function loadTickets(): SaleTicket[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.TICKETS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        // Garantizar que cada ticket cargado tenga un ID único y no haya duplicados
        const map = new Map<string, SaleTicket>();
        parsed.forEach((t, idx) => {
          if (!t) return;
          const id = t.id && String(t.id).trim() !== '' 
            ? String(t.id).trim() 
            : `ticket-${t.date || 'd'}-${t.folio || idx}`;
          const folio = t.folio && String(t.folio).trim() !== ''
            ? String(t.folio).trim()
            : `T-${String(1000 + idx).padStart(6, '0')}`;
          const cleanTicket = {
            ...t,
            id,
            folio
          };
          if (!map.has(id)) {
            map.set(id, cleanTicket);
          }
        });
        return Array.from(map.values());
      }
    }
  } catch (e) {
    console.error('Error loading tickets', e);
  }
  return INITIAL_TICKETS;
}

/**
 * Guarda tickets COMBINANDO (merging) con los existentes en vez de sobrescribirlos
 */
export function saveTickets(tickets: SaleTicket[], forceOverwrite: boolean = false): void {
  try {
    if (forceOverwrite) {
      safeSetItem(STORAGE_KEYS.TICKETS, JSON.stringify(tickets));
      return;
    }
    const current = loadTickets();
    const merged = mergeTickets(current, tickets);
    safeSetItem(STORAGE_KEYS.TICKETS, JSON.stringify(merged));
  } catch (e) {
    console.error('Error guardando tickets combinados', e);
    try {
      safeSetItem(STORAGE_KEYS.TICKETS, JSON.stringify(tickets));
    } catch {}
  }
}

export function loadCustomers(): Customer[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.CUSTOMERS);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Error loading customers', e);
  }
  return INITIAL_CUSTOMERS;
}

/**
 * Guarda clientes COMBINANDO con los existentes
 */
export function saveCustomers(customers: Customer[], forceOverwrite: boolean = false): void {
  try {
    if (forceOverwrite) {
      safeSetItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(customers));
      return;
    }
    const current = loadCustomers();
    const merged = mergeCustomers(current, customers);
    safeSetItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(merged));
  } catch (e) {
    try {
      safeSetItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(customers));
    } catch {}
  }
}

export function loadOrders(): BakeryOrder[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.ORDERS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const deleted = getDeletedOrderIds();
        return parsed.filter((o: BakeryOrder) => 
          o && (o.id || o.folio) &&
          !deleted.has(o.id) &&
          !(o.folio && deleted.has(o.folio))
        );
      }
    }
  } catch (e) {
    console.error('Error loading orders', e);
  }
  return [];
}

export function clearAllOrders(): void {
  try {
    safeSetItem(STORAGE_KEYS.ORDERS, JSON.stringify([]));
  } catch (e) {
    console.error('Error clearing orders', e);
  }
}

/**
 * Guarda pedidos. Por defecto sobreescribe (forceOverwrite = true) para asegurar
 * que las eliminaciones sean 100% reales y no revivan pedidos borrados.
 */
export function saveOrders(orders: BakeryOrder[], forceOverwrite: boolean = true): void {
  try {
    if (forceOverwrite) {
      safeSetItem(STORAGE_KEYS.ORDERS, JSON.stringify(orders));
      return;
    }
    const current = loadOrders();
    const merged = mergeOrders(current, orders);
    safeSetItem(STORAGE_KEYS.ORDERS, JSON.stringify(merged));
  } catch (e) {
    console.error('Error guardando pedidos', e);
    try {
      safeSetItem(STORAGE_KEYS.ORDERS, JSON.stringify(orders));
    } catch {}
  }
}

/**
 * Elimina permanentemente un pedido en almacenamiento local y registra su lápida (tombstone)
 * para evitar que sincronizaciones en segundo plano lo revivan.
 */
export function deleteOrderLocally(orderId: string, folio?: string): BakeryOrder[] {
  markOrderAsDeleted(orderId, folio);
  const current = loadOrders();
  const updated = current.filter(o => o.id !== orderId && (!folio || o.folio !== folio));
  saveOrders(updated, true);
  return updated;
}

export function loadDrivers(): Driver[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.DRIVERS);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Error loading drivers', e);
  }
  return DEFAULT_DRIVERS;
}

export function saveDrivers(drivers: Driver[]): void {
  safeSetItem(STORAGE_KEYS.DRIVERS, JSON.stringify(drivers));
}

export const DAILY_DELIVERY_PREFIX = 'santafe_daily_delivery_';
export const DELETED_DELIVERIES_KEY = 'santafe_deleted_deliveries_v1';
export const DRIVER_CUSTOMER_ALIASES_KEY = 'santafe_driver_customer_aliases_v1';

export function getDriverCustomerAliasMap(): Record<string, string> {
  try {
    const raw = safeGetItem(DRIVER_CUSTOMER_ALIASES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
    }
  } catch {}
  return {};
}

export function saveDriverCustomerAliasMap(aliases: Record<string, string>): void {
  try {
    const current = getDriverCustomerAliasMap();
    const merged: Record<string, string> = { ...current };
    for (const [oldId, canonId] of Object.entries(aliases || {})) {
      if (oldId && canonId && oldId !== canonId) {
        merged[oldId] = canonId;
      }
    }
    // Resolver cadenas transitivas (A -> B -> C => A -> C)
    for (const key of Object.keys(merged)) {
      let target = merged[key];
      let guard = 0;
      while (merged[target] && merged[target] !== target && guard < 10) {
        target = merged[target];
        guard++;
      }
      merged[key] = target;
    }
    safeSetItem(DRIVER_CUSTOMER_ALIASES_KEY, JSON.stringify(merged));
  } catch {}
}

export function getAliasesForCanonicalDriverCustomer(canonicalId: string): string[] {
  const map = getDriverCustomerAliasMap();
  const list: string[] = [];
  for (const [oldId, targetId] of Object.entries(map)) {
    if (targetId === canonicalId && oldId !== canonicalId) {
      list.push(oldId);
    }
  }
  return list;
}

export function resolveDeliveryClientKeyAlias(
  rawKey: string,
  extraAliases?: Record<string, string>
): string {
  if (!rawKey) return rawKey;
  const aliases = extraAliases ? { ...getDriverCustomerAliasMap(), ...extraAliases } : getDriverCustomerAliasMap();
  const runIdx = rawKey.indexOf('__run_');
  const baseId = runIdx >= 0 ? rawKey.slice(0, runIdx) : rawKey;
  const suffix = runIdx >= 0 ? rawKey.slice(runIdx) : '';
  const mappedBase = aliases[baseId] || baseId;
  return `${mappedBase}${suffix}`;
}

export function getDeletedDeliveryMap(): Record<string, number> {
  try {
    const raw = safeGetItem(DELETED_DELIVERIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const fallbackTs = Date.now() - 60_000;
        const obj: Record<string, number> = {};
        parsed.forEach(k => {
          if (typeof k === 'string' && k) obj[k] = fallbackTs;
        });
        return obj;
      }
      if (parsed && typeof parsed === 'object') {
        const obj: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (k) obj[k] = typeof v === 'number' && !isNaN(v) ? v : Date.now() - 60_000;
        }
        return obj;
      }
    }
  } catch {}
  return {};
}

export function getDeletedDeliveryKeys(): Set<string> {
  return new Set(Object.keys(getDeletedDeliveryMap()));
}

export function markDeliveryAsDeleted(dateStr: string, shift: 'madrugada' | 'manana' | 'tarde', clientId: string): void {
  try {
    const map = getDeletedDeliveryMap();
    const now = Date.now();
    map[`${dateStr}_${shift}_${clientId}`] = now;
    const canonicalKey = resolveDeliveryClientKeyAlias(clientId);
    if (canonicalKey !== clientId) {
      map[`${dateStr}_${shift}_${canonicalKey}`] = now;
    }
    safeSetItem(DELETED_DELIVERIES_KEY, JSON.stringify(map));
  } catch {}
}

export function unmarkDeliveryAsDeleted(dateStr: string, shift: 'madrugada' | 'manana' | 'tarde', clientId: string): void {
  try {
    const map = getDeletedDeliveryMap();
    const key = `${dateStr}_${shift}_${clientId}`;
    const canonicalKey = `${dateStr}_${shift}_${resolveDeliveryClientKeyAlias(clientId)}`;
    let changed = false;
    if (key in map) {
      delete map[key];
      changed = true;
    }
    if (canonicalKey in map) {
      delete map[canonicalKey];
      changed = true;
    }
    if (changed) {
      safeSetItem(DELETED_DELIVERIES_KEY, JSON.stringify(map));
    }
  } catch {}
}

export function isDeliveryMarkedDeleted(dateStr: string, shift: 'madrugada' | 'manana' | 'tarde', clientId: string): boolean {
  const map = getDeletedDeliveryMap();
  const canonicalKey = resolveDeliveryClientKeyAlias(clientId);
  return `${dateStr}_${shift}_${clientId}` in map || `${dateStr}_${shift}_${canonicalKey}` in map;
}

export function getDailyDeliverySheet(
  dateStr: string,
  shift: 'madrugada' | 'manana' | 'tarde' = 'manana'
): Record<string, { [breadName: string]: number }> {
  try {
    const key = shift === 'tarde'
      ? `${DAILY_DELIVERY_PREFIX}${dateStr}_tarde`
      : shift === 'madrugada'
      ? `${DAILY_DELIVERY_PREFIX}${dateStr}_madrugada`
      : `${DAILY_DELIVERY_PREFIX}${dateStr}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, { [breadName: string]: number }>;
      const deletedMap = getDeletedDeliveryMap();
      const filtered: Record<string, { [breadName: string]: number }> = {};
      for (const [rawClientId, breads] of Object.entries(parsed || {})) {
        const clientId = resolveDeliveryClientKeyAlias(rawClientId);
        // Respetar estrictamente las eliminaciones locales (nunca revivir clientes borrados)
        if (
          `${dateStr}_${shift}_${rawClientId}` in deletedMap ||
          `${dateStr}_${shift}_${clientId}` in deletedMap
        ) {
          continue;
        }
        if (!filtered[clientId]) {
          filtered[clientId] = { ...(breads || {}) };
        } else {
          for (const [bName, q] of Object.entries(breads || {})) {
            const numQ = Number(q) || 0;
            if (numQ > 0) {
              filtered[clientId][bName] = Math.max(Number(filtered[clientId][bName] || 0), numQ);
            }
          }
        }
      }
      return filtered;
    }
  } catch (e) {
    console.error('Error loading daily delivery sheet', e);
  }
  return {};
}

export function mergeDailyDeliverySheets(
  local: Record<string, { [breadName: string]: number }>,
  remote: Record<string, { [breadName: string]: number }>,
  dateStr?: string,
  shift?: 'madrugada' | 'manana' | 'tarde',
  remoteUpdatedAt?: string
): Record<string, { [breadName: string]: number }> {
  const deletedMap = getDeletedDeliveryMap();
  const remoteTs = remoteUpdatedAt ? new Date(remoteUpdatedAt).getTime() : 0;
  const merged: Record<string, { [breadName: string]: number }> = {};

  for (const [rawClientId, breads] of Object.entries(local || {})) {
    const clientId = resolveDeliveryClientKeyAlias(rawClientId);
    if (
      dateStr &&
      shift &&
      (`${dateStr}_${shift}_${rawClientId}` in deletedMap || `${dateStr}_${shift}_${clientId}` in deletedMap)
    ) {
      continue;
    }
    if (!merged[clientId]) {
      merged[clientId] = { ...(breads || {}) };
    } else {
      merged[clientId] = { ...merged[clientId], ...(breads || {}) };
    }
  }

  for (const [rawClientId, breads] of Object.entries(remote || {})) {
    const clientId = resolveDeliveryClientKeyAlias(rawClientId);
    const hasActiveBreads = Object.values(breads || {}).some(q => Number(q) > 0);
    if (dateStr && shift) {
      const delTs = Math.max(
        deletedMap[`${dateStr}_${shift}_${rawClientId}`] || 0,
        deletedMap[`${dateStr}_${shift}_${clientId}`] || 0
      );
      if (delTs > 0) {
        // Solo permitir que un snapshot remoto reviva un pedido borrado si fue editado DESPUÉS del borrado (> 5s)
        if (!hasActiveBreads || !remoteTs || remoteTs <= delTs + 5000) {
          continue;
        }
        unmarkDeliveryAsDeleted(dateStr, shift, rawClientId);
        unmarkDeliveryAsDeleted(dateStr, shift, clientId);
      }
    }
    if (!hasActiveBreads && !merged[clientId]) continue;
    if (!merged[clientId]) {
      merged[clientId] = { ...(breads || {}) };
    } else {
      merged[clientId] = { ...merged[clientId], ...(breads || {}) };
    }
  }
  return merged;
}

export function saveDailyDeliverySheet(
  dateStr: string,
  data: Record<string, { [breadName: string]: number }>,
  shift: 'madrugada' | 'manana' | 'tarde' = 'manana'
): void {
  try {
    const key = shift === 'tarde' 
      ? `${DAILY_DELIVERY_PREFIX}${dateStr}_tarde` 
      : shift === 'madrugada'
      ? `${DAILY_DELIVERY_PREFIX}${dateStr}_madrugada`
      : `${DAILY_DELIVERY_PREFIX}${dateStr}`;
    safeSetItem(key, JSON.stringify(data));
  } catch (e) {
    console.error('Error saving daily delivery sheet', e);
  }
}

export const DELIVERY_RUN_META_PREFIX = 'santafe_delivery_run_meta_';

export function loadDeliveryRunMeta(
  dateStr: string,
  shift: 'madrugada' | 'manana' | 'tarde' = 'manana'
): Record<string, DeliveryRunMetadata> {
  try {
    const key = `${DELIVERY_RUN_META_PREFIX}${dateStr}_${shift}`;
    const raw = safeGetItem(key);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Error loading delivery run meta', e);
  }
  return {};
}

export function saveDeliveryRunMeta(
  dateStr: string,
  shift: 'madrugada' | 'manana' | 'tarde',
  meta: Record<string, DeliveryRunMetadata>
): void {
  try {
    const key = `${DELIVERY_RUN_META_PREFIX}${dateStr}_${shift}`;
    safeSetItem(key, JSON.stringify(meta));
  } catch (e) {
    console.error('Error saving delivery run meta', e);
  }
}

export function getDailyDeliveryPiecesCount(
  dateStr: string,
  shift: 'madrugada' | 'manana' | 'tarde'
): number {
  const data = getDailyDeliverySheet(dateStr, shift);
  let total = 0;
  Object.values(data).forEach(clientObj => {
    Object.values(clientObj || {}).forEach(q => {
      total += (q || 0);
    });
  });
  return total;
}

function normalizeDeliveryBreadKey(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getDeliveryBreadCategory(raw: string): 'dulce_trad' | 'dulce_rell' | 'bolillo' | 'telera' | 'rosca' | null {
  const n = normalizeDeliveryBreadKey(raw);
  if (!n) return null;
  if (
    n === 'dulce' ||
    n === 'pan dulce' ||
    n === 'pan de dulce' ||
    n === 'dulce trad' ||
    n === 'dulce tradicional' ||
    n === 'pan dulce trad' ||
    n === 'pan dulce tradicional'
  ) {
    return 'dulce_trad';
  }
  if (
    n === 'dulce rell' ||
    n === 'dulce relleno' ||
    n === 'pan dulce rell' ||
    n === 'pan dulce relleno'
  ) {
    return 'dulce_rell';
  }
  if (n === 'bolillo' || n === 'bolillos') return 'bolillo';
  if (n === 'telera' || n === 'teleras') return 'telera';
  if (n === 'rosca' || n === 'roscas') return 'rosca';
  return null;
}

export function isInstitutionalZeroPriceClient(c: Pick<DriverCustomer, 'id' | 'name'>): boolean {
  const lowerName = normalizeDeliveryBreadKey(c.name || '');
  return (
    c.id === 'dc_osv_starmedica' ||
    c.id === 'dc_osv_campogolf' ||
    lowerName.includes('star medica') ||
    lowerName.includes('campo de golf')
  );
}

function findMatchingDefaultDriverCustomer(c: Pick<DriverCustomer, 'id' | 'name'>): DriverCustomer | undefined {
  const byId = DEFAULT_DRIVER_CUSTOMERS.find(dc => dc.id === c.id);
  if (byId) return byId;
  const targetName = normalizeDeliveryBreadKey(c.name || '');
  if (!targetName) return undefined;
  return DEFAULT_DRIVER_CUSTOMERS.find(dc => normalizeDeliveryBreadKey(dc.name) === targetName);
}

/**
 * Resuelve el precio unitario real de un pan guardado en la hoja diaria de reparto.
 * Evita que "Dulce" / "Pan de dulce" aparezca en $0.00 cuando el nombre varía o se perdió el precio
 * en el perfil del cliente, respetando precios de tickets emitidos y clientes institucionales ($0).
 */
export function resolveDeliveryBreadUnitPrice(
  client: Pick<DriverCustomer, 'id' | 'name' | 'driverId' | 'customerType' | 'items'>,
  breadName: string,
  clientItems?: DeliveryClientBreadItem[],
  ticketItems?: Array<{ name: string; price?: number; unitPrice?: number }>
): number {
  const targetNorm = normalizeDeliveryBreadKey(breadName);
  const targetCat = getDeliveryBreadCategory(breadName);
  const list = Array.isArray(clientItems) ? clientItems : (Array.isArray(client.items) ? client.items : []);

  const matchInList = (
    itemsList: Array<{ breadName?: string; name?: string; unitPrice?: number; price?: number }>
  ): number | null => {
    // 1. Coincidencia exacta normalizada con precio > 0
    for (const it of itemsList) {
      const itName = it.breadName ?? it.name ?? '';
      const price = Number(it.unitPrice ?? it.price ?? 0);
      if (price > 0 && normalizeDeliveryBreadKey(itName) === targetNorm) {
        return price;
      }
    }
    // 2. Coincidencia por categoría equivalente (ej. "Dulce" <-> "Pan de dulce" <-> "Dulce trad")
    if (targetCat) {
      for (const it of itemsList) {
        const itName = it.breadName ?? it.name ?? '';
        const price = Number(it.unitPrice ?? it.price ?? 0);
        if (price > 0 && getDeliveryBreadCategory(itName) === targetCat) {
          return price;
        }
      }
    }
    return null;
  };

  // Prioridad 1: Precio configurado en el cliente actual (> 0)
  const fromClient = matchInList(list);
  if (fromClient !== null) return fromClient;

  // Prioridad 2: Precio exacto registrado en el ticket de reparto emitido ese día
  if (Array.isArray(ticketItems) && ticketItems.length > 0) {
    const fromTicket = matchInList(ticketItems);
    if (fromTicket !== null) return fromTicket;
  }

  // Prioridad 3: Tarifa oficial en DEFAULT_DRIVER_CUSTOMERS para ese cliente
  const defaultCust = findMatchingDefaultDriverCustomer(client);
  if (defaultCust?.items) {
    const fromDefault = matchInList(defaultCust.items);
    if (fromDefault !== null) return fromDefault;
  }

  // Prioridad 4: Respaldo estándar de reparto (nunca sobreescribe clientes institucionales $0)
  if (!isInstitutionalZeroPriceClient(client) && targetCat) {
    if (targetCat === 'dulce_trad') return 8.50;
    if (targetCat === 'dulce_rell') return 13.00;
    if (targetCat === 'bolillo') return 4.00;
    if (targetCat === 'rosca') return 45.00;
  }

  return 0;
}

export function getNormalizedDriverCustomerItems(c: DriverCustomer): DeliveryClientBreadItem[] {
  const institutionalZero = isInstitutionalZeroPriceClient(c);
  const defaultCust = findMatchingDefaultDriverCustomer(c);

  const base: DeliveryClientBreadItem[] = Array.isArray(c.items) && c.items.length > 0
    ? c.items.map(it => {
        const price = Number(it.unitPrice || 0);
        if (price <= 0 && !institutionalZero) {
          const recovered = resolveDeliveryBreadUnitPrice(
            c,
            it.breadName,
            defaultCust?.items || []
          );
          if (recovered > 0) {
            return { ...it, unitPrice: recovered };
          }
        }
        return { ...it };
      })
    : [
        { breadName: 'Bolillo', unitPrice: 4.00 },
        { breadName: 'Dulce', unitPrice: 8.50 }
      ];

  const lowerName = normalizeDeliveryBreadKey(c.name || '');
  const isCampoGolf = c.id === 'dc_osv_campogolf' || lowerName.includes('campo de golf');
  if (isCampoGolf && !base.some(it => (it.breadName || '').toLowerCase().includes('bolillo'))) {
    base.push({ breadName: 'Bolillo', unitPrice: 0.00 });
  }

  const isMiriamPozo = c.id === 'dc_sim_miriam' || (lowerName.includes('miriam') && lowerName.includes('pozo'));
  if (
    isMiriamPozo &&
    !base.some(it => (it.breadName || '').toLowerCase().replace(/\s+/g, '').includes('milhojas'))
  ) {
    base.push({ breadName: 'Mil hojas', unitPrice: 22.00 });
  }

  // Proteger Pan Dulce para Tortas el carro rojo (evita que sincronizaciones antiguas lo borren)
  const isCarroRojo = c.id === 'dc_osv_carrorojo' || lowerName.includes('carro rojo');
  if (
    isCarroRojo &&
    !base.some(it => getDeliveryBreadCategory(it.breadName) === 'dulce_trad' || normalizeDeliveryBreadKey(it.breadName).includes('dulce'))
  ) {
    const roscaIdx = base.findIndex(it => normalizeDeliveryBreadKey(it.breadName).includes('rosca'));
    const panDulceItem = { breadName: 'Pan Dulce', unitPrice: 8.50 };
    if (roscaIdx >= 0) {
      base.splice(roscaIdx, 0, panDulceItem);
    } else {
      base.push(panDulceItem);
    }
  }

  const isRepartoClient =
    c.driverId === 'osvaldo' ||
    c.driverId === 'simon' ||
    c.customerType === 'reparto';
  if (isRepartoClient && !base.some(it => (it.breadName || '').toLowerCase().includes('rosca'))) {
    base.push({ breadName: 'Rosca', unitPrice: 45.00 });
  }

  // Deduplicar panes idénticos conservando el precio > 0
  const deduped: DeliveryClientBreadItem[] = [];
  const seenKeys = new Map<string, number>();
  for (const it of base) {
    const cleanName = (it.breadName || '').trim();
    if (!cleanName) continue;
    const normKey = normalizeDeliveryBreadKey(cleanName);
    const existingIdx = seenKeys.get(normKey);
    if (existingIdx === undefined) {
      seenKeys.set(normKey, deduped.length);
      deduped.push({ breadName: cleanName, unitPrice: Number(it.unitPrice) || 0 });
    } else if (Number(it.unitPrice) > 0 && Number(deduped[existingIdx].unitPrice) <= 0) {
      deduped[existingIdx] = { ...deduped[existingIdx], unitPrice: Number(it.unitPrice) };
    }
  }

  return deduped;
}

export function normalizeDriverCustomerItems(c: DriverCustomer): DriverCustomer {
  return {
    ...c,
    items: getNormalizedDriverCustomerItems(c)
  };
}

// =========================================================================
// HOMOLOGACIÓN Y DEDUPLICACIÓN DE CLIENTES DE REPARTO (CERO PÉRDIDA DE DATOS)
// Nota: Cremeria angeles "1" y Cremeria angeles "2" son clientes DISTINTOS.
// =========================================================================

const DEFAULT_DRIVER_CUSTOMER_MAP = new Map(DEFAULT_DRIVER_CUSTOMERS.map(c => [c.id, c]));
const CANONICAL_DRIVER_CUSTOMER_IDS = new Set(DEFAULT_DRIVER_CUSTOMERS.map(c => c.id));

export function normalizeDriverCustomerNameKey(name?: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(miselanea|micelanea|miscelania|misc)\b/g, 'miscelanea')
    .replace(/\bcrem\b/g, 'cremeria')
    .replace(/\babarr\b/g, 'abarrotes')
    .replace(/\bsan fco\b/g, 'san francisco')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveCanonicalDriverCustomerId(c: { id?: string; name?: string }): string {
  const id = String(c?.id || '').trim();
  if (CANONICAL_DRIVER_CUSTOMER_IDS.has(id)) return id;

  const norm = normalizeDriverCustomerNameKey(c?.name);
  if (!norm) return id;

  // Regla estricta: Cremeria angeles "1" y Cremeria angeles "2" SIEMPRE son distintos
  if (norm.includes('angeles')) {
    if (/(?:^|\s)(?:no\s+|num\s+|suc\s+)?1(?:\s|$)/.test(norm)) return 'dc_sim_angeles1';
    if (/(?:^|\s)(?:no\s+|num\s+|suc\s+)?2(?:\s|$)/.test(norm)) return 'dc_sim_angeles2';
  }

  // Paola miscelanea / Paola
  if (
    norm === 'paola' ||
    norm === 'paola miscelanea' ||
    norm === 'miscelanea paola' ||
    (norm.includes('paola') && norm.includes('miscelanea'))
  ) {
    return 'dc_osv_paola';
  }

  // Miriam pozo
  if (
    norm === 'miriam pozo' ||
    norm === 'pozo miriam' ||
    norm === 'miriam' ||
    (norm.includes('miriam') && norm.includes('pozo'))
  ) {
    return 'dc_sim_miriam';
  }

  // Cabrera
  if (
    norm === 'cabrera' ||
    norm === 'abarrotes cabrera' ||
    norm === 'cremeria cabrera' ||
    norm === 'miscelanea cabrera' ||
    norm === 'tienda cabrera'
  ) {
    return 'dc_sim_cabrera';
  }

  // Ana pozo / Ana pozo san francisco
  if (
    norm === 'ana pozo' ||
    norm === 'ana pozo san francisco' ||
    (norm.includes('ana') && norm.includes('pozo'))
  ) {
    return 'dc_sim_anapozo';
  }

  // Esperanza / Esperanza "el calero"
  if (
    norm === 'esperanza' ||
    norm === 'esperanza el calero' ||
    norm === 'esperanza calero' ||
    norm === 'el calero' ||
    norm === 'calero' ||
    (norm.includes('esperanza') && norm.includes('calero'))
  ) {
    return 'dc_osv_calero';
  }

  // Tortas el carro rojo
  if (
    norm === 'carro rojo' ||
    norm === 'el carro rojo' ||
    norm === 'tortas carro rojo' ||
    norm === 'tortas el carro rojo' ||
    norm.includes('carro rojo')
  ) {
    return 'dc_osv_carrorojo';
  }

  // Otros clientes base de Simón / Osvaldo / Tienda
  if (norm === 'san jose' || norm === 'abarrotes san jose' || norm === 'tienda san jose' || norm === 'miscelanea san jose') {
    return 'dc_sim_sanjose';
  }
  if (norm === 'el pollo' || norm === 'pollo' || norm === 'abarrotes el pollo' || norm === 'abarrotes pollo') {
    return 'dc_sim_pollo';
  }
  if (norm === 'aby' || norm === 'cremeria aby' || norm === 'abi' || norm === 'cremeria abi') {
    return 'dc_sim_aby';
  }
  if (norm === 'liz' || norm === 'cremeria liz' || norm === 'lis' || norm === 'cremeria lis') {
    return 'dc_sim_liz';
  }
  if (norm === 'hope wash' || norm === 'hopewash' || norm.includes('hope wash')) {
    return 'dc_sim_hopewash';
  }
  if (norm === 'super rivera' || norm === 'rivera') {
    return 'dc_sim_superrivera';
  }
  if (norm === 'tavio' || norm === 'tortas tavio') {
    return 'dc_sim_tavio';
  }
  if (norm === 'chopi' || norm === 'chopy' || norm === 'el chopi') {
    return 'dc_sim_chopi';
  }
  if (norm === 'la dra' || norm === 'dra' || norm === 'la doctora' || norm === 'doctora') {
    return 'dc_sim_ladra';
  }
  if (norm === 'zancudo' || norm === 'el zancudo') {
    return 'dc_osv_zancudo';
  }
  if (norm === 'lupita' || norm === 'miscelanea lupita' || norm === 'tienda lupita' || norm === 'abarrotes lupita') {
    return 'dc_osv_lupita';
  }
  if (norm === 'vicky' || norm === 'viky' || norm === 'viki' || norm === 'miscelanea vicky') {
    return 'dc_osv_vicky';
  }
  if (norm.includes('star medica') || norm === 'starmedica') {
    return 'dc_osv_starmedica';
  }
  if (norm.includes('campo de golf') || norm === 'campo golf') {
    return 'dc_osv_campogolf';
  }
  if (norm === 'simon' || norm === '1 simon') return 'dc_sim_simon';
  if (norm === 'osvaldo' || norm === '2 osvaldo') return 'dc_osv_osvaldo';
  if (norm === 'trascos' || norm === 'tarascos') return 'dc_pk_1';
  if (norm === 'magda') return 'dc_pk_2';
  if (norm === 'bollos david' || norm === 'bollo david') return 'dc_pk_3';
  if (norm === 'deliz') return 'dc_pk_4';

  // Si ya hay un alias guardado previamente para este ID, respetarlo
  const savedAliases = getDriverCustomerAliasMap();
  if (id && savedAliases[id]) return savedAliases[id];

  return id;
}

export function mergeDriverCustomerBreadItems(
  baseItems: DeliveryClientBreadItem[] = [],
  extraItems: DeliveryClientBreadItem[] = []
): DeliveryClientBreadItem[] {
  const result: DeliveryClientBreadItem[] = [];
  const normIdx = new Map<string, number>();
  const catIdx = new Map<string, number>();

  const addOrMerge = (it: DeliveryClientBreadItem) => {
    const cleanName = (it?.breadName || '').trim();
    if (!cleanName) return;
    const price = Number(it.unitPrice) || 0;
    const norm = normalizeDeliveryBreadKey(cleanName);
    const cat = getDeliveryBreadCategory(cleanName);

    let idx = normIdx.get(norm);
    if (idx === undefined && cat) {
      // Evitar duplicar "Dulce" y "Pan Dulce" en el mismo cliente
      idx = catIdx.get(cat);
    }

    if (idx === undefined) {
      const nextIndex = result.length;
      result.push({ breadName: cleanName, unitPrice: price });
      normIdx.set(norm, nextIndex);
      if (cat) catIdx.set(cat, nextIndex);
    } else {
      const prev = result[idx];
      result[idx] = {
        breadName: prev.breadName,
        unitPrice: price > 0 ? price : prev.unitPrice
      };
    }
  };

  for (const it of baseItems || []) addOrMerge(it);
  for (const it of extraItems || []) addOrMerge(it);
  return result;
}

function combineDriverCustomerRecords(
  prev: DriverCustomer | undefined,
  incoming: DriverCustomer,
  canonicalId: string
): DriverCustomer {
  const def = DEFAULT_DRIVER_CUSTOMER_MAP.get(canonicalId);
  if (!prev) {
    const baseName = def ? def.name : (incoming.name === 'Tarascos' ? 'Trascos' : incoming.name);
    const initialItems = def
      ? mergeDriverCustomerBreadItems(
          Array.isArray(incoming.items) && incoming.items.length > 0 ? incoming.items : def.items || [],
          def.items || []
        )
      : (incoming.items || []);
    return normalizeDriverCustomerItems({
      ...(def || {}),
      ...incoming,
      id: canonicalId,
      name: baseName,
      items: initialItems
    });
  }

  const prevTs = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
  const incTs = incoming.updatedAt ? new Date(incoming.updatedAt).getTime() : 0;
  const isSameId = prev.id === incoming.id;

  // Si es una edición explícita más reciente del mismo cliente, respetar sus items editados;
  // si proviene de sincronización sin timestamp o fusión de duplicados, UNIR los panes para nunca perder ninguno (ej. Pan Dulce de Carro Rojo)
  let combinedItems: DeliveryClientBreadItem[];
  if (isSameId && incTs > prevTs && Array.isArray(incoming.items) && incoming.items.length > 0) {
    combinedItems = incoming.items;
  } else if (isSameId && prevTs > incTs && Array.isArray(prev.items) && prev.items.length > 0) {
    combinedItems = prev.items;
  } else {
    combinedItems = mergeDriverCustomerBreadItems(
      prev.items || [],
      incoming.items || []
    );
  }

  const chosenDriver =
    isSameId && incTs > prevTs
      ? incoming.driverId
      : (def ? (prev.driverId || def.driverId) : (prev.driverId || incoming.driverId));

  const chosenName = def
    ? def.name
    : (isSameId && incTs > prevTs && incoming.name?.trim()
        ? incoming.name.trim()
        : (prev.name?.trim().length >= (incoming.name?.trim().length || 0) ? prev.name : incoming.name));

  return normalizeDriverCustomerItems({
    ...prev,
    ...incoming,
    id: canonicalId,
    name: chosenName === 'Tarascos' ? 'Trascos' : chosenName,
    driverId: chosenDriver,
    phone: (incTs >= prevTs ? incoming.phone : prev.phone) || prev.phone || incoming.phone,
    address: (incTs >= prevTs ? incoming.address : prev.address) || prev.address || incoming.address,
    notes: (incTs >= prevTs ? incoming.notes : prev.notes) || prev.notes || incoming.notes,
    items: combinedItems,
    updatedAt: incTs >= prevTs ? (incoming.updatedAt || prev.updatedAt) : prev.updatedAt
  });
}

export function migrateLocalDailyDeliveriesForAliases(
  aliasMap: Record<string, string>
): Array<{ date: string; shift: 'madrugada' | 'manana' | 'tarde'; quantities: Record<string, Record<string, number>>; deletedClientIds: string[] }> {
  const entries = Object.entries(aliasMap || {}).filter(([o, c]) => o && c && o !== c);
  if (entries.length === 0) return [];
  const migratedSheets: Array<{
    date: string;
    shift: 'madrugada' | 'manana' | 'tarde';
    quantities: Record<string, Record<string, number>>;
    deletedClientIds: string[];
  }> = [];

  try {
    const deliveryKeys: string[] = [];
    const runMetaKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith(DAILY_DELIVERY_PREFIX)) deliveryKeys.push(k);
      else if (k.startsWith(DELIVERY_RUN_META_PREFIX)) runMetaKeys.push(k);
    }

    for (const storageKey of deliveryKeys) {
      const raw = localStorage.getItem(storageKey);
      if (!raw) continue;
      let parsed: Record<string, Record<string, number>>;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object') continue;

      let sheetChanged = false;
      const nextSheet: Record<string, Record<string, number>> = {};
      const removedOldKeys: string[] = [];

      // Primero copiar claves que ya son canónicas
      for (const [k, breads] of Object.entries(parsed)) {
        const mappedKey = resolveDeliveryClientKeyAlias(k, aliasMap);
        if (mappedKey === k) {
          nextSheet[k] = { ...(breads || {}) };
        }
      }

      // Luego migrar claves antiguas sin perder piezas
      for (const [k, breads] of Object.entries(parsed)) {
        const mappedKey = resolveDeliveryClientKeyAlias(k, aliasMap);
        if (mappedKey === k) continue;
        sheetChanged = true;
        removedOldKeys.push(k);

        const activeEntries = Object.entries(breads || {}).filter(([, q]) => Number(q) > 0);
        if (activeEntries.length === 0) continue;

        if (!nextSheet[mappedKey] || !Object.values(nextSheet[mappedKey]).some(q => Number(q) > 0)) {
          nextSheet[mappedKey] = { ...(breads || {}) };
        } else {
          // Si el cliente canónico ya tenía piezas ese mismo día/turno, fusionar panes sin solapamiento
          // y si hay mismo pan con piezas en ambos, sumar para conservar el total exacto sin pérdida
          const mergedBreads = { ...nextSheet[mappedKey] };
          for (const [bName, qty] of activeEntries) {
            mergedBreads[bName] = (Number(mergedBreads[bName]) || 0) + Number(qty);
          }
          nextSheet[mappedKey] = mergedBreads;
        }
      }

      if (sheetChanged) {
        safeSetItem(storageKey, JSON.stringify(nextSheet));
        const suffix = storageKey.slice(DAILY_DELIVERY_PREFIX.length);
        let date = suffix;
        let shift: 'madrugada' | 'manana' | 'tarde' = 'manana';
        if (suffix.endsWith('_tarde')) {
          date = suffix.slice(0, -'_tarde'.length);
          shift = 'tarde';
        } else if (suffix.endsWith('_madrugada')) {
          date = suffix.slice(0, -'_madrugada'.length);
          shift = 'madrugada';
        }
        migratedSheets.push({
          date,
          shift,
          quantities: nextSheet,
          deletedClientIds: removedOldKeys
        });
      }
    }

    for (const metaKey of runMetaKeys) {
      const raw = localStorage.getItem(metaKey);
      if (!raw) continue;
      let parsed: Record<string, DeliveryRunMetadata>;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object') continue;
      let metaChanged = false;
      const nextMeta: Record<string, DeliveryRunMetadata> = {};
      for (const [k, meta] of Object.entries(parsed)) {
        const mappedKey = resolveDeliveryClientKeyAlias(k, aliasMap);
        const mappedClientId = aliasMap[meta?.clientId] || meta?.clientId;
        if (mappedKey !== k || mappedClientId !== meta?.clientId) {
          metaChanged = true;
        }
        if (!nextMeta[mappedKey]) {
          nextMeta[mappedKey] = {
            ...meta,
            key: mappedKey,
            clientId: mappedClientId
          };
        }
      }
      if (metaChanged) {
        safeSetItem(metaKey, JSON.stringify(nextMeta));
      }
    }
  } catch (e) {
    console.warn('Error migrando hojas de reparto por alias:', e);
  }

  return migratedSheets;
}

export function homologateDriverCustomers(
  customers: DriverCustomer[]
): {
  customers: DriverCustomer[];
  removedIds: string[];
  aliasMap: Record<string, string>;
} {
  const deleted = getDeletedDriverCustomerIds();
  const byId = new Map<string, DriverCustomer>();
  const customNameToCanonId = new Map<string, string>();
  const aliasMap: Record<string, string> = {};
  const removedIds = new Set<string>();

  for (const raw of customers || []) {
    if (!raw || !raw.id) continue;
    const rawNormName = normalizeDriverCustomerNameKey(raw.name);
    // Cliente retirado por dirección ("Roscas y Galletas" / "Galletas y Roscas") y registro previo vacío de SIMON
    if (
      raw.id === 'dc_simon_1795626918160' ||
      raw.id === 'dc_simon_1797351090633' ||
      rawNormName === 'roscas y galletas' ||
      rawNormName === 'galletas y roscas'
    ) {
      removedIds.add(raw.id);
      continue;
    }
    const preCanonId = resolveCanonicalDriverCustomerId(raw);
    // Si el ID canónico fue borrado explícitamente, saltar
    if (deleted.has(preCanonId)) continue;
    // Si el ID original era un duplicado ya borrado, aún así migrar sus datos si no existe el canónico? No, ignorar los borrados salvo si es nuevo
    if (deleted.has(raw.id) && preCanonId === raw.id) continue;

    let finalId = preCanonId;
    if (!CANONICAL_DRIVER_CUSTOMER_IDS.has(preCanonId)) {
      const normName = normalizeDriverCustomerNameKey(raw.name);
      if (normName) {
        const existingCanonForName = customNameToCanonId.get(normName);
        if (existingCanonForName) {
          finalId = existingCanonForName;
        } else {
          customNameToCanonId.set(normName, preCanonId);
        }
      }
    }

    if (raw.id !== finalId) {
      aliasMap[raw.id] = finalId;
      removedIds.add(raw.id);
    }

    const merged = combineDriverCustomerRecords(byId.get(finalId), raw, finalId);
    byId.set(finalId, merged);
  }

  if (Object.keys(aliasMap).length > 0) {
    saveDriverCustomerAliasMap(aliasMap);
    removedIds.forEach(id => markDriverCustomerAsDeleted(id));
  }

  return {
    customers: Array.from(byId.values()),
    removedIds: Array.from(removedIds),
    aliasMap
  };
}

export function loadDriverCustomers(): DriverCustomer[] {
  const deleted = getDeletedDriverCustomerIds();
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DRIVER_CUSTOMERS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const hom = homologateDriverCustomers(parsed);
        if (Object.keys(hom.aliasMap).length > 0) {
          migrateLocalDailyDeliveriesForAliases(hom.aliasMap);
        }

        const customerMap = new Map<string, DriverCustomer>();
        hom.customers.forEach(c => customerMap.set(c.id, c));

        const hasHopeWash = Array.from(customerMap.values()).some((c: DriverCustomer) => c.name.toLowerCase().includes('hope wash'));
        const hasItemsArray = Array.from(customerMap.values()).some((c: DriverCustomer) => Array.isArray(c.items) && c.items.length > 0);
        const hasLaDra = customerMap.has('dc_sim_ladra') || Array.from(customerMap.values()).some((c: DriverCustomer) => c.name.toLowerCase().includes('la dra'));
        const hasSimonClient = customerMap.has('dc_sim_simon') || deleted.has('dc_sim_simon');
        const hasOsvaldoClient = customerMap.has('dc_osv_osvaldo') || deleted.has('dc_osv_osvaldo');

        if (!hasHopeWash || !hasItemsArray || !hasLaDra || !hasSimonClient || !hasOsvaldoClient) {
          DEFAULT_DRIVER_CUSTOMERS.forEach((dc: DriverCustomer) => {
            if (!customerMap.has(dc.id) && !deleted.has(dc.id)) {
              customerMap.set(dc.id, normalizeDriverCustomerItems(dc));
            }
          });
        }

        const result = Array.from(customerMap.values()).map(c => normalizeDriverCustomerItems(c));
        const nextRaw = JSON.stringify(result);
        if (nextRaw !== raw) {
          saveDriverCustomers(result);
        }
        return result;
      }
    }
  } catch (e) {
    console.error('Error loading driver customers', e);
  }
  const normalizedDefaults = DEFAULT_DRIVER_CUSTOMERS
    .filter(c => !deleted.has(c.id))
    .map(c => normalizeDriverCustomerItems(c));
  saveDriverCustomers(normalizedDefaults);
  return normalizedDefaults;
}

export function mergeDriverCustomers(existing: DriverCustomer[], incoming: DriverCustomer[]): DriverCustomer[] {
  const combined = [...(existing || []), ...(incoming || [])];
  const hom = homologateDriverCustomers(combined);
  if (Object.keys(hom.aliasMap).length > 0) {
    migrateLocalDailyDeliveriesForAliases(hom.aliasMap);
  }
  return hom.customers;
}

export function saveDriverCustomers(customers: DriverCustomer[]): void {
  safeSetItem(STORAGE_KEYS.DRIVER_CUSTOMERS, JSON.stringify(customers));
}

export function getNextTicketFolio(existingTickets?: SaleTicket[], branch: BranchId = 'refugio'): string {
  const isZakia = branch === 'zakia';
  const prefix = isZakia ? 'Z-' : 'T-';
  const storageKey = isZakia ? 'santafe_next_ticket_num_zakia' : STORAGE_KEYS.NEXT_TICKET_NUM;
  let num = isZakia ? 101 : 1005;
  try {
    const current = safeGetItem(storageKey);
    if (current) {
      const parsed = parseInt(current, 10);
      if (!isNaN(parsed) && parsed > 0) {
        num = parsed;
      }
    }
  } catch {
    // fallback
  }

  // Verificar con los tickets existentes de la sucursal para nunca repetir un folio
  try {
    const checkList = existingTickets || loadTickets();
    if (Array.isArray(checkList) && checkList.length > 0) {
      for (const t of checkList) {
        if (!t || typeof t.folio !== 'string') continue;
        const tBranch = t.branch || 'refugio';
        if (tBranch !== (isZakia ? 'zakia' : 'refugio')) continue;

        if (t.folio.startsWith(prefix)) {
          const folioNum = parseInt(t.folio.replace(prefix, ''), 10);
          if (!isNaN(folioNum) && folioNum >= num) {
            num = folioNum + 1;
          }
        }
      }
    }
  } catch {
    // ignore
  }

  safeSetItem(storageKey, (num + 1).toString());
  return `${prefix}${String(num).padStart(6, '0')}`;
}

export function getNextOrderFolio(): string {
  let num = 106;
  try {
    const current = safeGetItem(STORAGE_KEYS.NEXT_ORDER_NUM);
    if (current) {
      num = parseInt(current, 10);
    }
  } catch {
    // fallback
  }
  safeSetItem(STORAGE_KEYS.NEXT_ORDER_NUM, (num + 1).toString());
  return `PED-${String(num).padStart(4, '0')}`;
}

export function getNextShiftCutFolio(branch: BranchId = 'refugio'): string {
  const isZakia = branch === 'zakia';
  const storageKey = isZakia ? 'santafe_next_cut_num_zakia' : 'santafe_next_cut_num_refugio';
  const prefix = isZakia ? 'CORTE-Z' : 'CORTE-R';
  let num = 101;
  try {
    const current = safeGetItem(storageKey) || (!isZakia ? safeGetItem(STORAGE_KEYS.NEXT_CUT_NUM) : null);
    if (current) {
      num = parseInt(current, 10);
    }
  } catch {
    // fallback
  }
  safeSetItem(storageKey, (num + 1).toString());
  return `${prefix}-${String(num).padStart(4, '0')}`;
}

export function loadOutflows(): CashOutflowItem[] {
  const deleted = getDeletedOutflowIds();
  try {
    const raw = safeGetItem(STORAGE_KEYS.OUTFLOWS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((o: CashOutflowItem) => o && o.id && !deleted.has(o.id));
      }
    }
  } catch (e) {
    console.error('Error loading outflows', e);
  }
  return [];
}

/**
 * Guarda salidas COMBINANDO con las existentes
 */
export function saveOutflows(outflows: CashOutflowItem[], forceOverwrite: boolean = false): void {
  try {
    if (forceOverwrite) {
      safeSetItem(STORAGE_KEYS.OUTFLOWS, JSON.stringify(outflows));
      return;
    }
    const current = loadOutflows();
    const merged = mergeOutflows(current, outflows);
    safeSetItem(STORAGE_KEYS.OUTFLOWS, JSON.stringify(merged));
  } catch (e) {
    try {
      safeSetItem(STORAGE_KEYS.OUTFLOWS, JSON.stringify(outflows));
    } catch {}
  }
}

export function loadShiftCuts(): ShiftCutRecord[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.SHIFT_CUTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const deleted = getDeletedShiftCutIds();
        if (deleted.size === 0) return parsed;
        return parsed.filter(
          (c: ShiftCutRecord) =>
            c && !(c.id && deleted.has(c.id)) && !(c.folio && deleted.has(c.folio))
        );
      }
    }
  } catch (e) {
    console.error('Error loading shift cuts', e);
  }
  return [];
}

/**
 * Guarda cortes COMBINANDO con los existentes en vez de sobrescribirlos
 */
export function saveShiftCuts(cuts: ShiftCutRecord[], forceOverwrite: boolean = false): void {
  try {
    if (forceOverwrite) {
      safeSetItem(STORAGE_KEYS.SHIFT_CUTS, JSON.stringify(cuts));
    } else {
      const current = loadShiftCuts();
      const merged = mergeShiftCuts(current, cuts);
      safeSetItem(STORAGE_KEYS.SHIFT_CUTS, JSON.stringify(merged));
    }
  } catch (e) {
    try {
      safeSetItem(STORAGE_KEYS.SHIFT_CUTS, JSON.stringify(cuts));
    } catch {}
  }
  try {
    window.dispatchEvent(new CustomEvent('shiftCutsUpdated'));
  } catch (_) {}
}

/**
 * Elimina un corte de turno localmente y lo marca en tombstone para que no reaparezca al sincronizar
 */
export function deleteShiftCutLocal(cut: Pick<ShiftCutRecord, 'id' | 'folio'>): ShiftCutRecord[] {
  markShiftCutAsDeleted(cut.id, cut.folio);
  const current = loadShiftCuts();
  const filtered = current.filter((c) => {
    if (!c) return false;
    if (cut.id && c.id === cut.id) return false;
    if (cut.folio && c.folio === cut.folio) return false;
    return true;
  });
  saveShiftCuts(filtered, true);
  return filtered;
}

// Generate formatted WhatsApp message for Shift Cut
export function generateShiftCutWhatsAppMessage(cut: ShiftCutRecord, settings: Settings, isBlindAudit: boolean = false): string {
  const outflowsText = cut.outflows && cut.outflows.length > 0
    ? cut.outflows.map(o => `  • ${o.concept}: -$${o.amount}.00 (${o.time || ''})`).join('\n')
    : '  (Sin salidas registradas)';

  const expectedBag = cut.expectedInBag !== undefined 
    ? cut.expectedInBag 
    : (cut.totalCashSales - cut.totalOutflows);
  const actualBag = cut.actualInBag !== undefined 
    ? cut.actualInBag 
    : (cut.actualCashInDrawer ?? cut.cashToDeliver ?? expectedBag);
  const bagDiff = cut.bagDifference !== undefined 
    ? cut.bagDifference 
    : (cut.difference || (actualBag - expectedBag));

  let text = `🥖 *${settings.bakeryName}* 🥖\n`;
  if (isBlindAudit) {
    text += `📋 *ENTREGA DE TURNO (CONTEO CIEGO):* ${cut.folio}\n`;
  } else {
    text += `📊 *CORTE DE CAJA / TURNO:* ${cut.folio}\n`;
  }
  text += `👤 *Cajero(a):* ${cut.cashierName}\n`;
  text += `🕒 *Turno:* ${cut.shiftName}\n`;
  text += `📅 *Fecha:* ${cut.date} | *Hora:* ${cut.time}\n`;
  text += `================================\n`;
  if (isBlindAudit) {
    text += `💰 *DECLARACIÓN DE EFECTIVO Y SALIDAS (CONTEO CIEGO):*\n`;
    text += `• Pago con Tarjeta en Terminal: $${cut.totalCardSales}.00\n`;
    if (cut.totalOutflows > 0) {
      text += `• (-) Salidas Pagadas: -$${cut.totalOutflows}.00\n`;
    }
    text += `--------------------------------\n`;
    text += `💵 *EFECTIVO CONTADO EN CAJA:* *$${actualBag}.00*\n`;
    text += `🔒 _(El cuadre contra ventas, faltantes o sobrantes se analiza exclusivamente en Historial)_\n`;
  } else {
    text += `💰 *CRUCE DE BOLSITA (TENÍA QUE PONERSE VS REALMENTE QUEDÓ):*\n`;
    text += `• Total Ventas Sistema: *$${cut.totalGrossSales}.00*\n`;
    text += `• Pago con Tarjeta: $${cut.totalCardSales}.00${cut.isCardManualOverride ? ' (Manual)' : ''}\n`;
    if (cut.shift1CardDeduction && cut.shift1CardDeduction > 0) {
      const rawTerm = cut.rawCardTerminalTotal || (cut.totalCardSales + cut.shift1CardDeduction);
      text += `   _(Terminal: $${rawTerm}.00 - T1: $${cut.shift1CardDeduction}.00 = Neto T2: $${cut.totalCardSales}.00)_\n`;
    }
    text += `• Ventas en Efectivo: +$${cut.totalCashSales}.00\n`;
    text += `• (-) Salidas Pagadas: -$${cut.totalOutflows}.00\n`;
    text += `• Fondo Cambio en Caja: $${cut.nextShiftCash !== undefined ? cut.nextShiftCash : 1000}.00\n`;
    text += `--------------------------------\n`;
    text += `📦 *1. Tenía que ponerse en bolsita:* $${expectedBag}.00\n`;
    text += `💵 *2. Realmente quedó (contado):* $${actualBag}.00\n`;
    if (bagDiff === 0) {
      text += `⚖️ *3. Cruce / Diferencia bolsita:* ✅ CUADRADA ($0.00)\n`;
    } else if (bagDiff > 0) {
      text += `⚖️ *3. Cruce / Diferencia bolsita:* 🟢 SOBRANTE: +$${bagDiff}.00\n`;
    } else {
      text += `⚖️ *3. Cruce / Diferencia bolsita:* 🔴 FALTANTE: -$${Math.abs(bagDiff)}.00\n`;
    }
    text += `👉 *TOTAL A ENTREGAR EN BOLSITA: $${actualBag}.00*\n`;
    text += `ℹ️ _(Quedan $${cut.nextShiftCash !== undefined ? cut.nextShiftCash : 1000}.00 en el cajón para cambio)_\n`;
  }
  text += `================================\n`;
  text += `🍞 *DESGLOSE DE LO VENDIDO:*\n`;
  text += `• Venta de Pan: $${cut.totalBreadSales !== undefined ? cut.totalBreadSales : cut.totalGrossSales}.00 (${cut.breadPieces || 0} pzs)\n`;
  text += `• No Pan / Otros: $${cut.totalNonBreadSales || 0}.00 (${cut.nonBreadPieces || 0} arts)\n`;
  if (cut.nonBreadItems && cut.nonBreadItems.length > 0) {
    cut.nonBreadItems.forEach(item => {
      text += `    • ${item.name} (${item.quantity} pz): $${item.total}.00\n`;
    });
  }
  text += `• Total Piezas: ${cut.totalPieces} pzs | Tickets: ${cut.ticketsCount}\n`;
  text += `--------------------------------\n`;
  text += `📤 *DETALLE DE SALIDAS / PAGOS:*\n`;
  text += `${outflowsText}\n`;
  text += `• Total Salidas: *-$${cut.totalOutflows}.00*\n`;

  if (cut.nextShiftBillsBreakdown && Object.values(cut.nextShiftBillsBreakdown).some(v => Number(v) > 0)) {
    text += `--------------------------------\n`;
    text += `💵 *Billetes Cambio en Caja:*\n`;
    Object.entries(cut.nextShiftBillsBreakdown)
      .filter(([_, count]) => Number(count) > 0)
      .forEach(([denom, count]) => {
        text += `  • ${count} x $${denom} = $${Number(denom) * Number(count)}.00\n`;
      });
  }

  if (cut.notes) {
    text += `--------------------------------\n`;
    text += `📝 Observaciones: ${cut.notes}\n`;
  }
  text += `\n_${settings.ticketFooter}_`;

  return encodeURIComponent(text);
}

// Generate formatted WhatsApp message for Ticket
export function generateTicketWhatsAppMessage(ticket: SaleTicket, settings: Settings, customerPointsBalance?: number): string {
  const itemsText = ticket.items
    .map(it => `• ${it.quantity}x $${it.price} = $${it.total} pesos (${it.name})`)
    .join('\n');

  let text = `🥖 *${settings.bakeryName}* 🥖\n`;
  text += `_${settings.slogan}_\n`;
  text += `📍 ${settings.address}\n`;
  text += `📞 Tel: ${settings.phone}\n`;
  text += `--------------------------------\n`;
  text += `🧾 *TICKET:* ${ticket.folio}\n`;
  text += `📅 Fecha: ${ticket.date}  🕒 Hora: ${ticket.time}\n`;
  if (ticket.customerName) {
    text += `👤 Cliente: ${ticket.customerName}\n`;
  }
  text += `--------------------------------\n`;
  text += `*DETALLE DE COMPRA:*\n`;
  text += `${itemsText}\n`;
  text += `--------------------------------\n`;
  text += `Subtotal: $${ticket.subtotal.toFixed(2)}\n`;
  if (ticket.discount > 0) {
    const descLabel = ticket.pointsRedeemed && ticket.pointsRedeemed > 0 
      ? 'Descuento (Puntos)' 
      : 'Descuento Especial (10%)';
    text += `${descLabel}: -$${ticket.discount.toFixed(2)}\n`;
  }
  text += `*TOTAL PAGADO: $${ticket.total.toFixed(2)}*\n`;
  text += `Método: ${ticket.paymentMethod === 'efectivo' ? '💵 Efectivo' : '💳 Tarjeta'}\n`;
  if (ticket.paymentMethod === 'efectivo' && ticket.amountPaid > 0) {
    text += `Pagó con: $${ticket.amountPaid}.00 | Cambio: $${ticket.change}.00\n`;
  }
  text += `--------------------------------\n`;
  text += `⭐ *PUNTOS DE LEALTAD:*\n`;
  text += `+ Puntos ganados hoy: +${ticket.pointsEarned} pts ($${ticket.pointsEarned} pesos)\n`;
  if (customerPointsBalance !== undefined) {
    text += `🪙 Saldo actual disponible: *${customerPointsBalance} puntos ($${customerPointsBalance} pesos)*\n`;
  }
  text += `\n_${settings.ticketFooter}_\n`;

  return encodeURIComponent(text);
}

// Generate formatted WhatsApp message for Bakery Order
export function generateOrderWhatsAppMessage(order: BakeryOrder, settings: Settings): string {
  const itemsText = order.items
    .map(it => `• ${it.quantity}x ${it.name} ($${it.unitPrice} c/u) = $${it.total}`)
    .join('\n');

  let text = `🥖 *${settings.bakeryName} - CONFIRMACIÓN DE PEDIDO* 🥖\n`;
  text += `--------------------------------\n`;
  text += `📋 *FOLIO:* ${order.folio}\n`;
  text += `👤 Cliente: ${order.customerName}\n`;
  text += `📅 *Fecha de Entrega:* ${order.deliveryDate}\n`;
  text += `⏰ *Hora Estimada:* ${order.deliveryTime}\n`;
  text += `📍 *Modalidad:* ${order.deliveryType === 'domicilio' ? `🛵 Entrega a Domicilio: ${order.address}` : '🏬 Pide y Recoge en Tienda'}\n`;
  text += `--------------------------------\n`;
  text += `*PRODUCTOS SOLICITADOS:*\n`;
  text += `${itemsText}\n`;
  text += `--------------------------------\n`;
  text += `*TOTAL DEL PEDIDO: $${order.total}.00*\n`;
  text += `Anticipo recibido: $${order.deposit}.00\n`;
  text += `*SALDO PENDIENTE A LIQUIDAR: $${order.pendingAmount}.00*\n`;
  if (order.notes) {
    text += `📝 *Nota:* ${order.notes}\n`;
  }
  text += `\n_${settings.ticketFooter}_`;

  return encodeURIComponent(text);
}

// ==========================================
// MÓDULO DE GASTOS OPERATIVOS Y PROVEEDORES (EL REFUGIO Y ZAKIA)
// ==========================================

export const DEFAULT_EXPENSE_TEMPLATES_REFUGIO: RecurringExpenseTemplate[] = [
  { orderNumber: 1, id: 'exp_1', concept: 'Nómina Operativa Semanal', category: 'nomina', categoryLabel: 'Mano de Obra y Cargas', weeklyAmount: 50000, monthlyAmount: 217143, percent: 35.1, frequency: 'semanal', branch: 'refugio', recipient: 'Personal Operativo', description: 'Nómina completa de producción intensiva, maestros panaderos, reparto y cajas.' },
  { orderNumber: 2, id: 'exp_2', concept: 'Dialpa', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 38000, monthlyAmount: 165029, percent: 26.7, frequency: 'semanal', branch: 'refugio', recipient: 'Dialpa Harinas', description: 'Harinas de alta graduación, polvos y mezclas base de la matriz.' },
  { orderNumber: 3, id: 'exp_3', concept: 'Renta de Local Comercial', category: 'renta', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 8800, monthlyAmount: 38217, percent: 6.2, frequency: 'mensual', branch: 'refugio', recipient: 'Arrendamiento Plaza El Refugio', description: 'Arrendamiento de local matriz con alta afluencia peatonal en El Refugio. Pago único mensual.' },
  { orderNumber: 4, id: 'exp_4', concept: 'Cremeria americana', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 6000, monthlyAmount: 26057, percent: 4.2, frequency: 'semanal', branch: 'refugio', recipient: 'Cremería Americana', description: 'Cremas para batir, bases pasteleras y rellenos lácteos.' },
  { orderNumber: 5, id: 'exp_5', concept: 'Gas LP para Hornos de Panadería', category: 'servicios', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 5000, monthlyAmount: 21714, percent: 3.5, frequency: 'semanal', branch: 'refugio', recipient: 'Gas LP Hornos', description: 'Gas LP industrial para hornos de alta capacidad que alimentan producción propia y reparto.' },
  { orderNumber: 6, id: 'exp_6', concept: 'Mantequilla', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 4200, monthlyAmount: 18240, percent: 3.0, frequency: 'semanal', branch: 'refugio', recipient: 'Distribuidor Mantequilla', description: 'Mantequilla pura de exportación para hojaldre y línea europea.' },
  { orderNumber: 7, id: 'exp_7', concept: 'Huevo', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 4000, monthlyAmount: 17371, percent: 2.8, frequency: 'semanal', branch: 'refugio', recipient: 'Granja Huevo', description: 'Consumo diario de huevo fresco para volumen de pan dulce y salado.' },
  { orderNumber: 8, id: 'exp_8', concept: 'Materia Prima el Trigal', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 3500, monthlyAmount: 15200, percent: 2.5, frequency: 'semanal', branch: 'refugio', recipient: 'El Trigal Repostería', description: 'Frutas en almíbar, azúcares especiales y coberturas de repostería.' },
  { orderNumber: 9, id: 'exp_9', concept: 'Quesos', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 3500, monthlyAmount: 15200, percent: 2.5, frequency: 'semanal', branch: 'refugio', recipient: 'Quesos Querétaro', description: 'Quesos finos para línea gourmet y baguettes.' },
  { orderNumber: 10, id: 'exp_10', concept: 'Gasolinas para Rutas de Reparto', category: 'reparto_gasolina', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 3187, monthlyAmount: 13841, percent: 2.2, frequency: 'semanal', branch: 'refugio', recipient: 'Gasolina Simón y Osvaldo', description: 'Combustible optimizado para rutas de entrega a clientes y cafeterías.' },
  { orderNumber: 11, id: 'exp_11', concept: 'Coca cola y Alpura', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 3000, monthlyAmount: 13029, percent: 2.1, frequency: 'semanal', branch: 'refugio', recipient: 'Coca Cola / Alpura', description: 'Bebidas comerciales complementarias de mostrador.' },
  { orderNumber: 12, id: 'exp_12', concept: 'IMSS e INFONAVIT Patronal', category: 'impuestos_fiscal', categoryLabel: 'Mano de Obra y Cargas', weeklyAmount: 2538, monthlyAmount: 11022, percent: 1.8, frequency: 'mensual', branch: 'refugio', recipient: 'IMSS Patronal', description: 'Cargas sociales y aportaciones patronales de ley.' },
  { orderNumber: 13, id: 'exp_13', concept: 'Mantenimiento General y Maquinaria', category: 'mantenimiento', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 2300, monthlyAmount: 9989, percent: 1.6, trend: 'incremento', trendNote: 'antes $2,000', frequency: 'semanal', branch: 'refugio', recipient: 'Técnico Maquinaria', description: 'Servicio preventivo a vehículos utilitarios, hornos y equipos industriales.' },
  { orderNumber: 14, id: 'exp_14', concept: 'Impuestos y Cargas Fiscales Estimadas', category: 'impuestos_fiscal', categoryLabel: 'Administración y Fiscal', weeklyAmount: 2000, monthlyAmount: 8686, percent: 1.4, frequency: 'mensual', branch: 'refugio', recipient: 'SAT Fiscal', description: 'Obligaciones tributarias mensuales estimadas.' },
  { orderNumber: 15, id: 'exp_15', concept: 'Nata', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 2000, monthlyAmount: 8686, percent: 1.4, frequency: 'semanal', branch: 'refugio', recipient: 'Productor Nata Artesanal', description: 'Nata pura pasteurizada para panes de feria y conchas tradicionales.' },
  { orderNumber: 16, id: 'exp_16', concept: 'Contabilidad', category: 'impuestos_fiscal', categoryLabel: 'Administración y Fiscal', weeklyAmount: 1900, monthlyAmount: 8251, percent: 1.3, frequency: 'mensual', branch: 'refugio', recipient: 'Despacho Contable', description: 'Servicios de auditoría, timbrado fiscal y asesoría financiera.' },
  { orderNumber: 17, id: 'exp_17', concept: 'Luz', category: 'servicios', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 1700, monthlyAmount: 7383, percent: 1.2, frequency: 'mensual', branch: 'refugio', recipient: 'CFE Eléctrica', description: 'Suministro trifásico para cámaras de refrigeración y maquinaria pesada.' },
  { orderNumber: 18, id: 'exp_18', concept: 'Otros (materiales limpieza, compras externas)', category: 'otros', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 500, monthlyAmount: 2171, percent: 0.4, trend: 'bajo', trendNote: 'antes $4,000', frequency: 'semanal', branch: 'refugio', recipient: 'Insumos Limpieza', description: 'Insumos de limpieza profunda, cofias, uniformes e insumos auxiliares.' },
  { orderNumber: 19, id: 'exp_19', concept: 'Fumigación y Control de Plagas', category: 'otros', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 175, monthlyAmount: 760, percent: 0.1, frequency: 'mensual', branch: 'refugio', recipient: 'Control Sanitario COFEPRIS', description: 'Control sanitario estricto con certificación COFEPRIS.' },
  { orderNumber: 20, id: 'exp_20', concept: 'Agua', category: 'servicios', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 0, monthlyAmount: 0, percent: 0.0, frequency: 'mensual', branch: 'refugio', recipient: 'Condominio Plaza', description: 'Servicio incluido en el condominio/plaza comercial.' },
  { orderNumber: 21, id: 'exp_21', concept: 'Mantenimiento plaza', category: 'servicios', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 0, monthlyAmount: 0, percent: 0.0, frequency: 'mensual', branch: 'refugio', recipient: 'Administración Plaza', description: 'Mantenimiento de plaza comercial bonificado / exento.' },
  { orderNumber: 22, id: 'exp_22', concept: 'Papelería, Empaques y Telefonía/Internet', category: 'otros', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 0, monthlyAmount: 0, percent: 0.0, frequency: 'mensual', branch: 'refugio', recipient: 'Empaque y Telefonía', description: 'Empaque para producto final, charolas desechables y enlace digital.' },
  { orderNumber: 23, id: 'exp_23', concept: 'Queso crema', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 0, monthlyAmount: 0, percent: 0.0, trend: 'bajo', trendNote: 'antes $545', frequency: 'semanal', branch: 'refugio', recipient: 'Distribuidor Queso Crema', description: 'Rellenos para panqués, pays y panes artesanales.' }
];

export const DEFAULT_EXPENSE_TEMPLATES_ZAKIA: RecurringExpenseTemplate[] = [
  { orderNumber: 1, id: 'exp_zk_1', concept: 'Nómina Operativa Semanal Zakia', category: 'nomina', categoryLabel: 'Mano de Obra y Cargas', weeklyAmount: 50000, monthlyAmount: 217143, percent: 35.1, frequency: 'semanal', branch: 'zakia', recipient: 'Personal Operativo Zakia', description: 'Nómina completa de panaderos, mostrador y producción sucursal Zakia.' },
  { orderNumber: 2, id: 'exp_zk_2', concept: 'Dialpa Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 38000, monthlyAmount: 165029, percent: 26.7, frequency: 'semanal', branch: 'zakia', recipient: 'Dialpa Harinas', description: 'Harinas de alta graduación y mezclas para sucursal Zakia.' },
  { orderNumber: 3, id: 'exp_zk_3', concept: 'Renta de Local Comercial Zakia', category: 'renta', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 8800, monthlyAmount: 38217, percent: 6.2, frequency: 'mensual', branch: 'zakia', recipient: 'Arrendamiento Plaza Zakia', description: 'Arrendamiento de local comercial sucursal Zakia. Pago único mensual.' },
  { orderNumber: 4, id: 'exp_zk_4', concept: 'Cremeria americana Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 6000, monthlyAmount: 26057, percent: 4.2, frequency: 'semanal', branch: 'zakia', recipient: 'Cremería Americana', description: 'Cremas para batir y bases lácteas sucursal Zakia.' },
  { orderNumber: 5, id: 'exp_zk_5', concept: 'Gas LP Hornos Zakia', category: 'servicios', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 5000, monthlyAmount: 21714, percent: 3.5, frequency: 'semanal', branch: 'zakia', recipient: 'Gas LP Hornos Zakia', description: 'Gas LP industrial para hornos de sucursal Zakia.' },
  { orderNumber: 6, id: 'exp_zk_6', concept: 'Mantequilla Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 4200, monthlyAmount: 18240, percent: 3.0, frequency: 'semanal', branch: 'zakia', recipient: 'Distribuidor Mantequilla', description: 'Mantequilla para línea fina y hojaldre en Zakia.' },
  { orderNumber: 7, id: 'exp_zk_7', concept: 'Huevo Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 4000, monthlyAmount: 17371, percent: 2.8, frequency: 'semanal', branch: 'zakia', recipient: 'Granja Huevo', description: 'Consumo diario de huevo fresco para volumen en Zakia.' },
  { orderNumber: 8, id: 'exp_zk_8', concept: 'Materia Prima el Trigal Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 3500, monthlyAmount: 15200, percent: 2.5, frequency: 'semanal', branch: 'zakia', recipient: 'El Trigal Repostería', description: 'Insumos de repostería y coberturas para Zakia.' },
  { orderNumber: 9, id: 'exp_zk_9', concept: 'Quesos Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 3500, monthlyAmount: 15200, percent: 2.5, frequency: 'semanal', branch: 'zakia', recipient: 'Quesos Querétaro', description: 'Quesos para panadería salada en Zakia.' },
  { orderNumber: 10, id: 'exp_zk_10', concept: 'Gasolinas y Logística Zakia', category: 'reparto_gasolina', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 3187, monthlyAmount: 13841, percent: 2.2, frequency: 'semanal', branch: 'zakia', recipient: 'Gasolina Operación Zakia', description: 'Combustible y movilidad para sucursal Zakia.' },
  { orderNumber: 11, id: 'exp_zk_11', concept: 'Coca cola y Alpura Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 3000, monthlyAmount: 13029, percent: 2.1, frequency: 'semanal', branch: 'zakia', recipient: 'Coca Cola / Alpura', description: 'Bebidas comerciales en mostrador Zakia.' },
  { orderNumber: 12, id: 'exp_zk_12', concept: 'IMSS e INFONAVIT Patronal Zakia', category: 'impuestos_fiscal', categoryLabel: 'Mano de Obra y Cargas', weeklyAmount: 2538, monthlyAmount: 11022, percent: 1.8, frequency: 'mensual', branch: 'zakia', recipient: 'IMSS Patronal', description: 'Cargas patronales de personal en Zakia.' },
  { orderNumber: 13, id: 'exp_zk_13', concept: 'Mantenimiento General Zakia', category: 'mantenimiento', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 2300, monthlyAmount: 9989, percent: 1.6, frequency: 'semanal', branch: 'zakia', recipient: 'Técnico Maquinaria', description: 'Mantenimiento a maquinaria e instalaciones en Zakia.' },
  { orderNumber: 14, id: 'exp_zk_14', concept: 'Impuestos Fiscales Zakia', category: 'impuestos_fiscal', categoryLabel: 'Administración y Fiscal', weeklyAmount: 2000, monthlyAmount: 8686, percent: 1.4, frequency: 'mensual', branch: 'zakia', recipient: 'SAT Fiscal', description: 'Cargas fiscales estimadas sucursal Zakia.' },
  { orderNumber: 15, id: 'exp_zk_15', concept: 'Nata Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 2000, monthlyAmount: 8686, percent: 1.4, frequency: 'semanal', branch: 'zakia', recipient: 'Productor Nata Artesanal', description: 'Nata pura para panes tradicionales en Zakia.' },
  { orderNumber: 16, id: 'exp_zk_16', concept: 'Contabilidad Zakia', category: 'impuestos_fiscal', categoryLabel: 'Administración y Fiscal', weeklyAmount: 1900, monthlyAmount: 8251, percent: 1.3, frequency: 'mensual', branch: 'zakia', recipient: 'Despacho Contable', description: 'Honorarios contables y timbrado sucursal Zakia.' },
  { orderNumber: 17, id: 'exp_zk_17', concept: 'Luz CFE Zakia', category: 'servicios', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 1700, monthlyAmount: 7383, percent: 1.2, frequency: 'mensual', branch: 'zakia', recipient: 'CFE Eléctrica', description: 'Suministro eléctrico en local comercial Zakia.' },
  { orderNumber: 18, id: 'exp_zk_18', concept: 'Insumos Limpieza Zakia', category: 'otros', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 500, monthlyAmount: 2171, percent: 0.4, frequency: 'semanal', branch: 'zakia', recipient: 'Insumos Limpieza', description: 'Limpieza profunda y consumibles en Zakia.' },
  { orderNumber: 19, id: 'exp_zk_19', concept: 'Fumigación y Control Plagas Zakia', category: 'otros', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 175, monthlyAmount: 760, percent: 0.1, frequency: 'mensual', branch: 'zakia', recipient: 'Control Sanitario COFEPRIS', description: 'Certificación sanitaria y fumigación en Zakia.' },
  { orderNumber: 20, id: 'exp_zk_20', concept: 'Agua Zakia', category: 'servicios', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 0, monthlyAmount: 0, percent: 0.0, frequency: 'mensual', branch: 'zakia', recipient: 'Condominio Plaza Zakia', description: 'Servicio de agua incluido en plaza comercial Zakia.' },
  { orderNumber: 21, id: 'exp_zk_21', concept: 'Mantenimiento Plaza Zakia', category: 'servicios', categoryLabel: 'Instalaciones y Servicios', weeklyAmount: 0, monthlyAmount: 0, percent: 0.0, frequency: 'mensual', branch: 'zakia', recipient: 'Administración Plaza Zakia', description: 'Cuota de mantenimiento plaza comercial Zakia.' },
  { orderNumber: 22, id: 'exp_zk_22', concept: 'Papelería y Empaques Zakia', category: 'otros', categoryLabel: 'Operación y Mantenimiento', weeklyAmount: 0, monthlyAmount: 0, percent: 0.0, frequency: 'mensual', branch: 'zakia', recipient: 'Empaque y Telefonía', description: 'Bolsas y empaques para producto en Zakia.' },
  { orderNumber: 23, id: 'exp_zk_23', concept: 'Queso Crema Zakia', category: 'materia_prima', categoryLabel: 'Materia Prima e Insumos', weeklyAmount: 0, monthlyAmount: 0, percent: 0.0, frequency: 'semanal', branch: 'zakia', recipient: 'Distribuidor Queso Crema', description: 'Queso crema para repostería en Zakia.' }
];

export const DEFAULT_EXPENSE_TEMPLATES: RecurringExpenseTemplate[] = DEFAULT_EXPENSE_TEMPLATES_REFUGIO;

export function getDeletedExpenseTemplateKeys(branch: 'refugio' | 'zakia' = 'refugio'): Set<string> {
  try {
    const key = branch === 'zakia' ? 'santafe_deleted_expense_templates_zakia_v1' : 'santafe_deleted_expense_templates_refugio_v1';
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map(String));
    }
  } catch {}
  return new Set();
}

export function markExpenseTemplateAsDeleted(branch: 'refugio' | 'zakia', keys: string[]): void {
  try {
    const storageKey = branch === 'zakia' ? 'santafe_deleted_expense_templates_zakia_v1' : 'santafe_deleted_expense_templates_refugio_v1';
    const existing = getDeletedExpenseTemplateKeys(branch);
    keys.filter(Boolean).forEach(k => existing.add(String(k)));
    safeSetItem(storageKey, JSON.stringify(Array.from(existing)));
  } catch {}
}

export function unmarkExpenseTemplateAsDeleted(branch: 'refugio' | 'zakia', keys: string[]): void {
  try {
    const storageKey = branch === 'zakia' ? 'santafe_deleted_expense_templates_zakia_v1' : 'santafe_deleted_expense_templates_refugio_v1';
    const existing = getDeletedExpenseTemplateKeys(branch);
    let changed = false;
    keys.filter(Boolean).forEach(k => {
      if (existing.delete(String(k))) changed = true;
    });
    if (changed) {
      safeSetItem(storageKey, JSON.stringify(Array.from(existing)));
    }
  } catch {}
}

export function loadExpenseTemplates(branch: 'refugio' | 'zakia' = 'refugio'): RecurringExpenseTemplate[] {
  const defaults = branch === 'zakia' ? DEFAULT_EXPENSE_TEMPLATES_ZAKIA : DEFAULT_EXPENSE_TEMPLATES_REFUGIO;
  try {
    const primaryKey = branch === 'zakia' ? 'santafe_expense_templates_zakia_v1' : 'santafe_expense_templates_v2';
    const fallbackKey = branch === 'refugio' ? 'santafe_expense_templates_refugio_v1' : null;
    const raw = localStorage.getItem(primaryKey) || (fallbackKey ? localStorage.getItem(fallbackKey) : null);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const normalizedSaved = parsed
          .filter((t: any) => t && t.id && t.concept)
          .map((t: RecurringExpenseTemplate) => ({
            ...t,
            branch: t.branch || branch,
            // Por defecto la renta y conceptos mensuales son de pago mensual completo
            frequency: t.frequency || (t.category === 'renta' ? 'mensual' : 'semanal')
          }));
        const existingIds = new Set(normalizedSaved.map(t => t.id));
        const missingDefaults = defaults.filter(d => !existingIds.has(d.id));
        return [...normalizedSaved, ...missingDefaults];
      }
    }
  } catch (e) {
    console.warn('Error loading expense templates', e);
  }
  return defaults;
}

export function saveExpenseTemplates(templates: RecurringExpenseTemplate[], branch: 'refugio' | 'zakia' = 'refugio'): void {
  try {
    const key = branch === 'zakia' ? 'santafe_expense_templates_zakia_v1' : 'santafe_expense_templates_v2';
    safeSetItem(key, JSON.stringify(templates));
    if (branch === 'refugio') {
      safeSetItem('santafe_expense_templates_refugio_v1', JSON.stringify(templates));
    }
  } catch (e) {
    console.error('Error saving expense templates', e);
  }
}

export function getUpcomingFridayString(refDate?: Date | string): string {
  const d = refDate ? (typeof refDate === 'string' && !refDate.includes('T') ? new Date(`${refDate}T12:00:00`) : new Date(refDate)) : new Date();
  if (isNaN(d.getTime())) return getTodayString();
  const day = d.getDay(); // 0 Sunday, 5 Friday
  const diff = (5 - day + 7) % 7;
  d.setDate(d.getDate() + (diff === 0 ? 0 : diff));
  return formatLocalDate(d);
}

export function loadOperationalExpenses(): OperationalExpense[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.OPERATIONAL_EXPENSES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error('Error loading operational expenses', e);
  }
  return [];
}

export function saveOperationalExpenses(expenses: OperationalExpense[], forceOverwrite: boolean = true): void {
  try {
    if (forceOverwrite) {
      safeSetItem(STORAGE_KEYS.OPERATIONAL_EXPENSES, JSON.stringify(expenses));
      return;
    }
    const current = loadOperationalExpenses();
    const merged = mergeOperationalExpenses(current, expenses);
    safeSetItem(STORAGE_KEYS.OPERATIONAL_EXPENSES, JSON.stringify(merged));
  } catch (e) {
    console.error('Error saving operational expenses', e);
    try {
      safeSetItem(STORAGE_KEYS.OPERATIONAL_EXPENSES, JSON.stringify(expenses));
    } catch {}
  }
}

export function mergeOperationalExpenses(existing: OperationalExpense[], incoming: OperationalExpense[]): OperationalExpense[] {
  const deleted = getDeletedOperationalExpenseIds();
  const map = new Map<string, OperationalExpense>();
  for (const e of existing || []) {
    if (e && e.id && !deleted.has(e.id)) map.set(e.id, e);
  }
  for (const e of incoming || []) {
    if (e && e.id && !deleted.has(e.id)) {
      map.set(e.id, { ...(map.get(e.id) || {}), ...e });
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

export function loadSupplierBills(): SupplierBill[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.SUPPLIER_BILLS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error('Error loading supplier bills', e);
  }
  return [];
}

function preserveBillMedia(prev: SupplierBill, b: SupplierBill): Partial<SupplierBill> {
  const toMs = (iso?: string) => {
    if (!iso) return 0;
    const t = new Date(iso).getTime();
    return Number.isFinite(t) ? t : 0;
  };
  const prevTime = toMs(prev.updatedAt);
  const incTime = toMs(b.updatedAt);

  // Recibo / Comprobante
  const prevReceiptUp = Math.max(toMs(prev.receiptUploadedAt), prevTime);
  const incReceiptUp = Math.max(toMs(b.receiptUploadedAt), incTime);
  const prevReceiptDel = toMs(prev.receiptDeletedAt);
  const incReceiptDel = toMs(b.receiptDeletedAt);
  const latestReceiptDel = Math.max(prevReceiptDel, incReceiptDel);

  let receiptImageUrl = b.receiptImageUrl || prev.receiptImageUrl || '';
  let receiptFileName = b.receiptFileName || prev.receiptFileName || '';
  let receiptUploadedAt = b.receiptUploadedAt || prev.receiptUploadedAt || '';
  let receiptDeletedAt = incReceiptDel >= prevReceiptDel ? b.receiptDeletedAt : prev.receiptDeletedAt;

  if (latestReceiptDel > 0 && latestReceiptDel >= Math.max(prevReceiptUp, incReceiptUp)) {
    if ((incReceiptDel >= prevReceiptDel && !b.receiptImageUrl) || (prevReceiptDel > incReceiptDel && !prev.receiptImageUrl)) {
      receiptImageUrl = '';
      receiptFileName = '';
      receiptUploadedAt = '';
    }
  } else if (prev.receiptImageUrl && b.receiptImageUrl && prevReceiptUp > incReceiptUp) {
    receiptImageUrl = prev.receiptImageUrl;
    receiptFileName = prev.receiptFileName || '';
    receiptUploadedAt = prev.receiptUploadedAt || '';
  }

  // Factura PDF/XML
  const prevInvoiceUp = Math.max(toMs(prev.invoiceUploadedAt), prevTime);
  const incInvoiceUp = Math.max(toMs(b.invoiceUploadedAt), incTime);
  const prevInvoiceDel = toMs(prev.invoiceDeletedAt);
  const incInvoiceDel = toMs(b.invoiceDeletedAt);
  const latestInvoiceDel = Math.max(prevInvoiceDel, incInvoiceDel);

  let invoiceFileUrl = b.invoiceFileUrl || prev.invoiceFileUrl || '';
  let invoiceFileName = b.invoiceFileName || prev.invoiceFileName || '';
  let invoiceUploadedAt = b.invoiceUploadedAt || prev.invoiceUploadedAt || '';
  let invoiceDeletedAt = incInvoiceDel >= prevInvoiceDel ? b.invoiceDeletedAt : prev.invoiceDeletedAt;

  if (latestInvoiceDel > 0 && latestInvoiceDel >= Math.max(prevInvoiceUp, incInvoiceUp)) {
    if ((incInvoiceDel >= prevInvoiceDel && !b.invoiceFileUrl) || (prevInvoiceDel > incInvoiceDel && !prev.invoiceFileUrl)) {
      invoiceFileUrl = '';
      invoiceFileName = '';
      invoiceUploadedAt = '';
    }
  } else if (prev.invoiceFileUrl && b.invoiceFileUrl && prevInvoiceUp > incInvoiceUp) {
    invoiceFileUrl = prev.invoiceFileUrl;
    invoiceFileName = prev.invoiceFileName || '';
    invoiceUploadedAt = prev.invoiceUploadedAt || '';
  }

  return {
    receiptImageUrl,
    receiptFileName,
    receiptUploadedAt,
    receiptDeletedAt,
    invoiceFileUrl,
    invoiceFileName,
    invoiceUploadedAt,
    invoiceDeletedAt
  };
}

export function saveSupplierBills(bills: SupplierBill[], forceOverwrite: boolean = true): void {
  try {
    const current = loadSupplierBills();
    if (forceOverwrite) {
      const currentMap = new Map(current.map((c) => [c.id, c]));
      const protectedBills = bills.map((b) => {
        const prev = currentMap.get(b.id);
        return prev ? { ...b, ...preserveBillMedia(prev, b) } : b;
      });
      safeSetItem(STORAGE_KEYS.SUPPLIER_BILLS, JSON.stringify(protectedBills));
      return;
    }
    const merged = mergeSupplierBills(current, bills);
    safeSetItem(STORAGE_KEYS.SUPPLIER_BILLS, JSON.stringify(merged));
  } catch (e) {
    console.error('Error saving supplier bills', e);
    try {
      safeSetItem(STORAGE_KEYS.SUPPLIER_BILLS, JSON.stringify(bills));
    } catch {}
  }
}

export function mergeSupplierBills(existing: SupplierBill[], incoming: SupplierBill[]): SupplierBill[] {
  const deleted = getDeletedSupplierBillIds();
  const map = new Map<string, SupplierBill>();
  for (const b of existing || []) {
    if (b && b.id && !deleted.has(b.id)) map.set(b.id, b);
  }
  for (const b of incoming || []) {
    if (b && b.id && !deleted.has(b.id)) {
      const prev = map.get(b.id);
      if (!prev) {
        map.set(b.id, b);
      } else {
        const prevTime = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
        const incTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        const base = incTime >= prevTime ? { ...prev, ...b } : { ...b, ...prev };
        map.set(b.id, {
          ...base,
          bankInfo: b.bankInfo || prev.bankInfo,
          ...preserveBillMedia(prev, b),
          invoiceFolio: incTime >= prevTime ? (b.invoiceFolio !== undefined ? b.invoiceFolio : prev.invoiceFolio) : (prev.invoiceFolio !== undefined ? prev.invoiceFolio : b.invoiceFolio),
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    // Pendientes primero, ordenados por fecha de viernes
    if (a.status !== b.status) return a.status === 'pendiente' ? -1 : 1;
    return (a.dueDate || '').localeCompare(b.dueDate || '');
  });
}

export function loadSupplierBankProfiles(): SupplierBankInfo[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.SUPPLIER_BANK_PROFILES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error('Error loading supplier bank profiles', e);
  }
  return [];
}

export function saveSupplierBankProfiles(profiles: SupplierBankInfo[], forceOverwrite: boolean = true): void {
  try {
    if (forceOverwrite) {
      safeSetItem(STORAGE_KEYS.SUPPLIER_BANK_PROFILES, JSON.stringify(profiles));
      return;
    }
    const current = loadSupplierBankProfiles();
    const merged = mergeSupplierBankProfiles(current, profiles);
    safeSetItem(STORAGE_KEYS.SUPPLIER_BANK_PROFILES, JSON.stringify(merged));
  } catch (e) {
    console.error('Error saving supplier bank profiles', e);
    try {
      safeSetItem(STORAGE_KEYS.SUPPLIER_BANK_PROFILES, JSON.stringify(profiles));
    } catch {}
  }
}

export function mergeSupplierBankProfiles(existing: SupplierBankInfo[], incoming: SupplierBankInfo[]): SupplierBankInfo[] {
  const map = new Map<string, SupplierBankInfo>();
  for (const p of existing || []) {
    if (p && p.id) map.set(p.id, p);
  }
  for (const p of incoming || []) {
    if (p && p.id) {
      const prev = map.get(p.id);
      if (!prev) {
        map.set(p.id, p);
      } else {
        const prevTime = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
        const incTime = p.updatedAt ? new Date(p.updatedAt).getTime() : 0;
        map.set(p.id, incTime >= prevTime ? { ...prev, ...p } : { ...p, ...prev });
      }
    }
  }
  return Array.from(map.values());
}

const LEGACY_DEFAULT_VIP_IDS = new Set([
  'vip_trascos',
  'vip_magda',
  'vip_bollos_david',
  'vip_deliz'
]);

const VIP_CATALOG_V2_MIGRATION_KEY = 'santafe_vip_catalog_v2_only5';

export const DEFAULT_VIP_CUSTOMERS: VipCustomer[] = [
  {
    id: 'vip_bollo_david',
    name: 'Bollo David',
    sortOrder: 1,
    defaultBreadType: 'Bollo Brioche Chico, Bollo Brioche Mantequilla, Hot Dog Chico',
    requiresInvoice: false,
    items: [
      { breadName: 'Bollo Brioche Chico', unitPrice: 9.00, category: 'Bollos' },
      { breadName: 'Bollo Brioche con Mantequilla', unitPrice: 10.00, category: 'Bollos' },
      { breadName: 'Pan Hot Dog Chico', unitPrice: 6.00, category: 'Hot Dog' }
    ],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'vip_perrillos_burger',
    name: 'Perrillos Burger',
    sortOrder: 2,
    defaultBreadType: 'Bollo $6.00, Pan para Hot Dog $6.00',
    requiresInvoice: false,
    items: [
      { breadName: 'Bollo', unitPrice: 6.00, category: 'Hamburguesa' },
      { breadName: 'Pan para hot dog', unitPrice: 6.00, category: 'Hot Dog' }
    ],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'vip_campo_golf',
    name: 'Campo de Golf',
    sortOrder: 3,
    defaultBreadType: 'Bolillo $4.00, Pan dulce mini $8.64',
    requiresInvoice: false,
    items: [
      { breadName: 'Bolillo', unitPrice: 4.00, category: 'Salado' },
      { breadName: 'Pan dulce mini', unitPrice: 8.64, category: 'Pan Mini' }
    ],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'vip_star_medica',
    name: 'Star Médica',
    sortOrder: 4,
    defaultBreadType: 'Lista Querétaro 2026 (IEPS 8% incluido)',
    requiresInvoice: true,
    businessName: 'Hospitales Star Médica Querétaro',
    notes: 'Lista vigente 01 Enero 2026 · Precios incluyen IEPS 8%',
    items: [
      // Repostería
      { breadName: 'Cubilete de queso', unitPrice: 16.20, category: 'Repostería' },
      { breadName: 'Empanada (Piña, Avellana, Higo)', unitPrice: 16.20, category: 'Repostería' },
      // Pan Dulce Relleno
      { breadName: 'Chocolatín relleno', unitPrice: 15.12, category: 'Pan Dulce Relleno' },
      { breadName: 'Peineta Queso Crema Zarzamora', unitPrice: 15.12, category: 'Pan Dulce Relleno' },
      // Pan Dulce
      { breadName: 'Concha', unitPrice: 10.80, category: 'Pan Dulce' },
      { breadName: 'Cuernito', unitPrice: 10.80, category: 'Pan Dulce' },
      { breadName: 'Ojaldra', unitPrice: 10.80, category: 'Pan Dulce' },
      { breadName: 'Novia', unitPrice: 10.80, category: 'Pan Dulce' },
      { breadName: 'Dona (Choc / Azúcar / Maple / Fresa)', unitPrice: 10.80, category: 'Pan Dulce' },
      { breadName: 'Oreja', unitPrice: 10.80, category: 'Pan Dulce' },
      { breadName: 'Moño', unitPrice: 10.80, category: 'Pan Dulce' },
      { breadName: 'Croissant natural', unitPrice: 20.00, category: 'Pan Dulce' },
      // Europeo
      { breadName: 'Baguette (25 cm)', unitPrice: 18.00, category: 'Europeo' },
      { breadName: 'Baguette Finas hierbas', unitPrice: 18.00, category: 'Europeo' },
      { breadName: 'Baguette Ajo', unitPrice: 18.00, category: 'Europeo' },
      { breadName: 'Baguette Ajonjolí blanco o negro', unitPrice: 18.00, category: 'Europeo' },
      { breadName: 'Chapata tradicional', unitPrice: 13.00, category: 'Europeo' },
      { breadName: 'Chapata mini', unitPrice: 6.00, category: 'Europeo' },
      // Pan Mini
      { breadName: 'Concha mini', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Ojaldra mini', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Cuernito mini', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Oreja mini', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Moño mini', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Dona mini (Choc / Azúc / Maple / Fresa)', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Peineta queso crema / zarz mini', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Chocolatín mini', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Empanada mini (Piña, Avellana, Higo)', unitPrice: 8.64, category: 'Pan Mini' },
      { breadName: 'Croissant mini natural', unitPrice: 7.56, category: 'Pan Mini' },
      // Pan de Caja
      { breadName: 'Pan de Caja Centeno integral', unitPrice: 70.20, category: 'Pan de Caja' },
      { breadName: 'Pan de Caja Artesanal integral', unitPrice: 70.20, category: 'Pan de Caja' },
      { breadName: 'Pan de Caja Blanco', unitPrice: 70.20, category: 'Pan de Caja' },
      // Pan Snack & Otros
      { breadName: 'Bollo p/ hamburguesa (ajo/finas hierbas/ajonjolí)', unitPrice: 9.00, category: 'Pan Snack' },
      { breadName: 'Bagel', unitPrice: 9.00, category: 'Pan Snack' },
      { breadName: 'Bagel Paq 6', unitPrice: 60.00, category: 'Pan Snack' },
      { breadName: 'Bisquet bajo en grasa', unitPrice: 12.00, category: 'Pan Snack' },
      { breadName: 'Bolillo mini', unitPrice: 4.00, category: 'Pan Snack' },
      { breadName: 'Bolillo', unitPrice: 5.00, category: 'Pan Snack' },
      { breadName: 'Telera', unitPrice: 5.50, category: 'Pan Snack' },
      { breadName: 'Baguetin ajonjolí 18 cm', unitPrice: 10.00, category: 'Pan Snack' },
      { breadName: 'Brownie', unitPrice: 27.00, category: 'Pan Snack' },
      { breadName: 'Kg galleta mantequilla', unitPrice: 378.00, category: 'Pan Snack' },
      { breadName: 'Baguett Masa Madre 25 cm (Mín. 20 pzs)', unitPrice: 20.00, category: 'Pan Snack' },
      { breadName: 'Palitos Hierbas Finas 20 cm (Mín. 36 pzs)', unitPrice: 4.00, category: 'Pan Snack' }
    ],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'vip_barra_verde',
    name: 'Barra Verde',
    sortOrder: 5,
    defaultBreadType: 'Chapata $13.00',
    requiresInvoice: false,
    items: [
      { breadName: 'Chapata', unitPrice: 13.00, category: 'Europeo' }
    ],
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

const DEFAULT_VIP_MAP = new Map(DEFAULT_VIP_CUSTOMERS.map(c => [c.id, c]));
const CANONICAL_VIP_IDS = new Set(DEFAULT_VIP_CUSTOMERS.map(c => c.id));

export function normalizeVipNameKey(name?: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function resolveCanonicalVipCustomerId(c: { id?: string; name?: string; businessName?: string }): string {
  const id = String(c?.id || '').trim();
  if (CANONICAL_VIP_IDS.has(id)) return id;

  const normName = normalizeVipNameKey(c?.name);
  const normBiz = normalizeVipNameKey(c?.businessName);
  const normId = normalizeVipNameKey(id);
  const haystack = `${normName} ${normBiz} ${normId}`.trim();

  if (
    normName === 'bollo david' ||
    normName === 'bollos david' ||
    normName === 'david bollo' ||
    (haystack.includes('bollo') && haystack.includes('david'))
  ) {
    return 'vip_bollo_david';
  }
  if (
    normName === 'perrillos burger' ||
    normName === 'perrillo burger' ||
    normName === 'perrillos burguer' ||
    normName === 'perrillos' ||
    haystack.includes('perrillo')
  ) {
    return 'vip_perrillos_burger';
  }
  if (
    normName === 'campo de golf' ||
    normName === 'campo golf' ||
    haystack.includes('campo de golf') ||
    haystack.includes('campo golf')
  ) {
    return 'vip_campo_golf';
  }
  if (
    normName.includes('star medica') ||
    normBiz.includes('star medica') ||
    normId.includes('star medica')
  ) {
    return 'vip_star_medica';
  }
  if (
    normName === 'barra verde' ||
    normId.includes('barra verde') ||
    haystack.includes('barra verde')
  ) {
    return 'vip_barra_verde';
  }

  return id || (normName ? `vip_norm_${normName.replace(/\s+/g, '_')}` : '');
}

function mergeVipBreadItems(baseItems: VipBreadItem[] = [], extraItems: VipBreadItem[] = []): VipBreadItem[] {
  const map = new Map<string, VipBreadItem>();
  for (const it of baseItems) {
    if (!it?.breadName) continue;
    map.set(normalizeVipNameKey(it.breadName), it);
  }
  for (const it of extraItems) {
    if (!it?.breadName) continue;
    const k = normalizeVipNameKey(it.breadName);
    const prev = map.get(k);
    if (!prev) {
      map.set(k, it);
    } else {
      const hasValidPrice = typeof it.unitPrice === 'number' && Number.isFinite(it.unitPrice) && it.unitPrice >= 0;
      map.set(k, {
        ...prev,
        ...it,
        unitPrice: hasValidPrice ? it.unitPrice : prev.unitPrice
      });
    }
  }
  return Array.from(map.values());
}

function getVipCustomerTimestamp(c?: VipCustomer): number {
  if (!c) return 0;
  if (c.updatedAt) {
    const t = Date.parse(c.updatedAt);
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

function enrichVipCustomerWithDefaults(c: VipCustomer): VipCustomer {
  const canonicalId = resolveCanonicalVipCustomerId(c);
  const def = DEFAULT_VIP_MAP.get(canonicalId);
  if (!def) return { ...c, id: canonicalId };

  // Si el usuario ya guardó explícitamente precios/productos (tiene updatedAt y lista de items),
  // respetar EXACTAMENTE sus precios y productos sin que los valores por defecto los sobreescriban.
  const hasExplicitCatalog = Boolean(c.updatedAt) && Array.isArray(c.items) && c.items.length > 0;
  const finalItems = hasExplicitCatalog
    ? c.items!
    : mergeVipBreadItems(def.items || [], Array.isArray(c.items) ? c.items : []);

  return {
    ...def,
    ...c,
    id: def.id,
    name: c.name?.trim() ? c.name : def.name,
    sortOrder: c.sortOrder ?? def.sortOrder,
    businessName: c.businessName || def.businessName,
    notes: c.notes || def.notes,
    items: finalItems
  };
}

function combineVipCustomerRecord(prev: VipCustomer | undefined, incoming: VipCustomer): VipCustomer {
  const canonicalId = resolveCanonicalVipCustomerId(incoming);
  const base = prev ? enrichVipCustomerWithDefaults(prev) : undefined;
  const inc = enrichVipCustomerWithDefaults({ ...incoming, id: canonicalId });
  if (!base) return inc;

  const prevTime = getVipCustomerTimestamp(prev);
  const incTime = getVipCustomerTimestamp(incoming);
  // El registro con updatedAt más reciente SIEMPRE gana en precios y catálogo para que jamás se reviertan
  const newer = incTime >= prevTime ? inc : base;
  const older = incTime >= prevTime ? base : inc;
  const newerHasExplicitTimestamp = Math.max(prevTime, incTime) > 0;

  const mergedItems =
    newerHasExplicitTimestamp && Array.isArray(newer.items) && newer.items.length > 0
      ? newer.items
      : mergeVipBreadItems(older.items || [], newer.items || []);

  return enrichVipCustomerWithDefaults({
    ...older,
    ...newer,
    id: canonicalId,
    phone: newer.phone || older.phone,
    rfc: newer.rfc || older.rfc,
    businessName: newer.businessName || older.businessName,
    notes: newer.notes || older.notes,
    requiresInvoice: newerHasExplicitTimestamp
      ? Boolean(newer.requiresInvoice)
      : Boolean(newer.requiresInvoice || older.requiresInvoice),
    items: mergedItems,
    updatedAt: newer.updatedAt || older.updatedAt
  });
}

function combineSameDayVipOrder(a: VipOrder, b: VipOrder): VipOrder {
  const prevTime = a.updatedAt ? new Date(a.updatedAt).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
  const incTime = b.updatedAt ? new Date(b.updatedAt).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
  const newer = incTime >= prevTime ? b : a;
  const older = incTime >= prevTime ? a : b;

  // Si es el mismo pedido editado O el registro más reciente tiene timestamp estrictamente mayor,
  // SIEMPRE respetar exactamente las cantidades/items editados en `newer` (permite bajar, cambiar o quitar piezas).
  const isSameOrNewerEdit =
    a.id === b.id ||
    incTime !== prevTime;

  let finalQuantities: Record<string, number> | undefined;
  let finalItems: VipOrderItem[] | undefined;
  let totalPieces: number;
  let totalAmount: number;
  let breadType: string;

  if (isSameOrNewerEdit) {
    finalItems = Array.isArray(newer.items) ? newer.items.filter(it => it?.breadName && (it.quantity || 0) > 0) : [];
    const nextQ: Record<string, number> = {};
    if (newer.quantities && typeof newer.quantities === 'object') {
      for (const [bread, qty] of Object.entries(newer.quantities)) {
        const q = Number(qty) || 0;
        if (q > 0) nextQ[bread] = q;
      }
    } else {
      for (const it of finalItems) {
        nextQ[it.breadName] = it.quantity;
      }
    }
    finalQuantities = nextQ;
    totalPieces =
      finalItems.length > 0
        ? finalItems.reduce((s, it) => s + (it.quantity || 0), 0)
        : (typeof newer.totalPieces === 'number' ? newer.totalPieces : 0);
    totalAmount =
      finalItems.length > 0
        ? Math.round(finalItems.reduce((s, it) => s + (it.total || 0), 0) * 100) / 100
        : (typeof newer.totalAmount === 'number' ? newer.totalAmount : 0);
    breadType =
      finalItems.length > 0
        ? finalItems.map(it => `${it.quantity} ${it.breadName}`).join(' · ')
        : (newer.breadType || '');
  } else {
    // Solo cuando son 2 pedidos distintos con exactamente la misma marca de tiempo (migración de duplicados)
    const mergedQuantities: Record<string, number> = { ...(older.quantities || {}) };
    for (const [bread, qty] of Object.entries(newer.quantities || {})) {
      const q = Number(qty) || 0;
      if (q > 0) mergedQuantities[bread] = Math.max(mergedQuantities[bread] || 0, q);
    }
    const itemMap = new Map<string, VipOrderItem>();
    for (const it of older.items || []) {
      if (it?.breadName && it.quantity > 0) itemMap.set(normalizeVipNameKey(it.breadName), it);
    }
    for (const it of newer.items || []) {
      if (it?.breadName && it.quantity > 0) {
        const k = normalizeVipNameKey(it.breadName);
        const existing = itemMap.get(k);
        if (!existing || it.quantity >= existing.quantity) itemMap.set(k, it);
      }
    }
    finalItems = Array.from(itemMap.values());
    finalQuantities = Object.keys(mergedQuantities).length > 0 ? mergedQuantities : (newer.quantities ?? older.quantities);
    totalPieces =
      finalItems.length > 0
        ? finalItems.reduce((s, it) => s + (it.quantity || 0), 0)
        : Math.max(newer.totalPieces || 0, older.totalPieces || 0);
    totalAmount =
      finalItems.length > 0
        ? Math.round(finalItems.reduce((s, it) => s + (it.total || 0), 0) * 100) / 100
        : Math.max(newer.totalAmount || 0, older.totalAmount || 0);
    breadType =
      finalItems.length > 0
        ? finalItems.map(it => `${it.quantity} ${it.breadName}`).join(' · ')
        : newer.breadType || older.breadType;
  }

  return {
    ...older,
    ...newer,
    id: newer.id || older.id || `vipo_${newer.date || older.date}_${newer.customerId}`,
    quantities: finalQuantities,
    items: finalItems,
    totalPieces,
    totalAmount,
    breadType,
    requiresInvoice: Boolean(newer.requiresInvoice || older.requiresInvoice),
    transferReceiptUrl: newer.transferReceiptUrl || older.transferReceiptUrl,
    transferReceiptFileName: newer.transferReceiptFileName || older.transferReceiptFileName,
    transferReceiptUploadedAt: newer.transferReceiptUploadedAt || older.transferReceiptUploadedAt,
    invoiceFolio: newer.invoiceFolio || older.invoiceFolio,
    invoiceFileUrl: newer.invoiceFileUrl || older.invoiceFileUrl,
    invoiceFileName: newer.invoiceFileName || older.invoiceFileName,
    invoiceUploadedAt: newer.invoiceUploadedAt || older.invoiceUploadedAt,
    invoicePdfUrl: newer.invoicePdfUrl || older.invoicePdfUrl,
    invoicePdfFileName: newer.invoicePdfFileName || older.invoicePdfFileName,
    invoicePdfUploadedAt: newer.invoicePdfUploadedAt || older.invoicePdfUploadedAt,
    invoiceXmlUrl: newer.invoiceXmlUrl || older.invoiceXmlUrl,
    invoiceXmlFileName: newer.invoiceXmlFileName || older.invoiceXmlFileName,
    invoiceXmlUploadedAt: newer.invoiceXmlUploadedAt || older.invoiceXmlUploadedAt,
    isAudited: Boolean(newer.isAudited || older.isAudited),
    paymentStatus: newer.paymentStatus || older.paymentStatus || 'pendiente'
  };
}

export function homologateVipDataset(
  rawCustomers: VipCustomer[],
  rawOrders: VipOrder[]
): {
  customers: VipCustomer[];
  orders: VipOrder[];
  removedCustomerIds: string[];
  changed: boolean;
} {
  const deleted = getDeletedVipCustomerIds();
  const removedIds = new Set<string>();
  const customerMap = new Map<string, VipCustomer>();

  // 1. Garantizar los 5 clientes VIP oficiales homologados
  for (const def of DEFAULT_VIP_CUSTOMERS) {
    customerMap.set(def.id, def);
  }

  // 2. Fusionar clientes existentes hacia sus IDs canónicos y recolectar duplicados / sobrantes
  for (const c of rawCustomers || []) {
    if (!c?.id) continue;
    const canonicalId = resolveCanonicalVipCustomerId(c);
    if (CANONICAL_VIP_IDS.has(canonicalId)) {
      if (c.id !== canonicalId) {
        removedIds.add(c.id);
      }
      customerMap.set(canonicalId, combineVipCustomerRecord(customerMap.get(canonicalId), c));
    } else {
      // Cualquier otro cliente fuera de los 5 VIP oficiales o semilla vieja: marcarlo para limpieza si no tiene pedidos únicos
      const hasOrders = (rawOrders || []).some(o => o.customerId === c.id && (o.totalAmount || 0) > 0);
      if (LEGACY_DEFAULT_VIP_IDS.has(c.id) || deleted.has(c.id) || !hasOrders) {
        removedIds.add(c.id);
      } else {
        // Deduplicar incluso si hubiera repetidos externos
        const nameKey = normalizeVipNameKey(c.name) || c.id;
        const existingByName = Array.from(customerMap.values()).find(
          x => normalizeVipNameKey(x.name) === nameKey
        );
        if (existingByName) {
          removedIds.add(c.id);
          customerMap.set(existingByName.id, combineVipCustomerRecord(existingByName, { ...c, id: existingByName.id }));
        } else {
          customerMap.set(c.id, c);
        }
      }
    }
  }

  const customers = Array.from(customerMap.values()).sort(
    (a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || (a.name || '').localeCompare(b.name || '')
  );

  // 3. Remapear pedidos al customerId canónico y unificar pedidos duplicados del mismo día/cliente
  const deletedOrderIds = getDeletedVipOrderIds();
  const orderByDateClient = new Map<string, VipOrder>();
  for (const o of rawOrders || []) {
    if (!o?.id || deletedOrderIds.has(o.id)) continue;
    const canonicalCustomerId = resolveCanonicalVipCustomerId({
      id: o.customerId,
      name: o.customerName
    });
    const canonicalCust = customerMap.get(canonicalCustomerId);
    const normalizedOrder: VipOrder = {
      ...o,
      customerId: canonicalCust ? canonicalCust.id : canonicalCustomerId,
      customerName: canonicalCust ? canonicalCust.name : o.customerName,
      customerPhone: o.customerPhone || canonicalCust?.phone
    };
    const key = `${normalizedOrder.date}_${normalizedOrder.customerId}`;
    const prev = orderByDateClient.get(key);
    if (!prev) {
      orderByDateClient.set(key, normalizedOrder);
    } else {
      orderByDateClient.set(key, combineSameDayVipOrder(prev, normalizedOrder));
    }
  }

  const orders = Array.from(orderByDateClient.values()).sort((a, b) => {
    return (b.date || '').localeCompare(a.date || '') || (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
  });

  removedIds.forEach(id => markVipCustomerAsDeleted(id));

  const changed =
    removedIds.size > 0 ||
    JSON.stringify(customers) !== JSON.stringify(rawCustomers || []) ||
    JSON.stringify(orders) !== JSON.stringify(rawOrders || []);

  return {
    customers,
    orders,
    removedCustomerIds: Array.from(removedIds),
    changed
  };
}

const VIP_HOMOLOGATE_V3_KEY = 'santafe_vip_homologate_5_v3';

export function loadVipCustomers(): VipCustomer[] {
  const isV3Homologated =
    typeof localStorage !== 'undefined' && localStorage.getItem(VIP_HOMOLOGATE_V3_KEY) === 'true';

  try {
    const raw = safeGetItem(STORAGE_KEYS.VIP_CUSTOMERS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const rawOrders = loadVipOrdersRaw();
        const result = homologateVipDataset(parsed as VipCustomer[], rawOrders);
        if (!isV3Homologated || result.changed) {
          safeSetItem(STORAGE_KEYS.VIP_CUSTOMERS, JSON.stringify(result.customers));
          if (rawOrders.length > 0) {
            safeSetItem(STORAGE_KEYS.VIP_ORDERS, JSON.stringify(result.orders));
          }
          try {
            localStorage.setItem(VIP_CATALOG_V2_MIGRATION_KEY, 'true');
            localStorage.setItem(VIP_HOMOLOGATE_V3_KEY, 'true');
          } catch {}
        }
        if (result.customers.length > 0) return result.customers;
      }
    }
  } catch (e) {
    console.error('Error loading VIP customers', e);
  }

  try {
    localStorage.setItem(VIP_CATALOG_V2_MIGRATION_KEY, 'true');
    localStorage.setItem(VIP_HOMOLOGATE_V3_KEY, 'true');
  } catch {}
  const initial = [...DEFAULT_VIP_CUSTOMERS];
  safeSetItem(STORAGE_KEYS.VIP_CUSTOMERS, JSON.stringify(initial));
  return initial;
}

export function saveVipCustomers(customers: VipCustomer[]): void {
  try {
    safeSetItem(STORAGE_KEYS.VIP_CUSTOMERS, JSON.stringify(customers));
  } catch (e) {
    console.error('Error saving VIP customers', e);
  }
}

export function mergeVipCustomers(existing: VipCustomer[], incoming: VipCustomer[]): VipCustomer[] {
  const deleted = getDeletedVipCustomerIds();
  const map = new Map<string, VipCustomer>();
  const nameToKey = new Map<string, string>();

  const ingest = (c: VipCustomer) => {
    if (!c?.id || LEGACY_DEFAULT_VIP_IDS.has(c.id)) return;
    const canonicalId = resolveCanonicalVipCustomerId(c);
    // Los 5 clientes VIP oficiales siempre permanecen homologados y nunca se duplican
    if (!CANONICAL_VIP_IDS.has(canonicalId) && deleted.has(c.id)) return;
    if (c.id !== canonicalId) {
      markVipCustomerAsDeleted(c.id);
    }

    const normName = normalizeVipNameKey(c.name);
    const targetKey = CANONICAL_VIP_IDS.has(canonicalId)
      ? canonicalId
      : (normName && nameToKey.get(normName)) || canonicalId;

    if (normName && !nameToKey.has(normName)) {
      nameToKey.set(normName, targetKey);
    }

    const prev = map.get(targetKey);
    map.set(targetKey, combineVipCustomerRecord(prev, { ...c, id: targetKey }));
  };

  for (const def of DEFAULT_VIP_CUSTOMERS) {
    map.set(def.id, def);
    nameToKey.set(normalizeVipNameKey(def.name), def.id);
  }
  for (const c of existing || []) ingest(c);
  for (const c of incoming || []) ingest(c);

  return Array.from(map.values()).sort(
    (a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || (a.name || '').localeCompare(b.name || '')
  );
}

function loadVipOrdersRaw(): VipOrder[] {
  const deleted = getDeletedVipOrderIds();
  try {
    const raw = safeGetItem(STORAGE_KEYS.VIP_ORDERS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((o: VipOrder) => o?.id && !deleted.has(o.id));
      }
    }
  } catch (e) {
    console.error('Error loading VIP orders', e);
  }
  return [];
}

export function loadVipOrders(): VipOrder[] {
  const raw = loadVipOrdersRaw();
  if (raw.length === 0) return [];
  const custMap = new Map(DEFAULT_VIP_CUSTOMERS.map(c => [c.id, c]));
  const byDateClient = new Map<string, VipOrder>();
  for (const o of raw) {
    const cid = resolveCanonicalVipCustomerId({ id: o.customerId, name: o.customerName });
    const cust = custMap.get(cid);
    const normalized: VipOrder = {
      ...o,
      customerId: cid,
      customerName: cust ? cust.name : o.customerName
    };
    const key = `${normalized.date}_${normalized.customerId}`;
    const prev = byDateClient.get(key);
    byDateClient.set(key, prev ? combineSameDayVipOrder(prev, normalized) : normalized);
  }
  return Array.from(byDateClient.values()).sort((a, b) => {
    return (b.date || '').localeCompare(a.date || '') || (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
  });
}

export function saveVipOrders(orders: VipOrder[]): void {
  try {
    safeSetItem(STORAGE_KEYS.VIP_ORDERS, JSON.stringify(orders));
  } catch (e) {
    console.error('Error saving VIP orders', e);
  }
}

export function mergeVipOrders(existing: VipOrder[], incoming: VipOrder[]): VipOrder[] {
  const deleted = getDeletedVipOrderIds();
  const custMap = new Map(DEFAULT_VIP_CUSTOMERS.map(c => [c.id, c]));
  const map = new Map<string, VipOrder>();

  const ingest = (o: VipOrder) => {
    if (!o?.id || deleted.has(o.id)) return;
    const cid = resolveCanonicalVipCustomerId({ id: o.customerId, name: o.customerName });
    const cust = custMap.get(cid);
    const normalized: VipOrder = {
      ...o,
      customerId: cid,
      customerName: cust ? cust.name : o.customerName
    };
    const key = `${normalized.date}_${normalized.customerId}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, normalized);
    } else {
      map.set(key, combineSameDayVipOrder(prev, normalized));
    }
  };

  for (const o of existing || []) ingest(o);
  for (const o of incoming || []) ingest(o);

  return Array.from(map.values()).sort((a, b) => {
    return (b.date || '').localeCompare(a.date || '') || (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
  });
}

export function loadDriverSettlements(): DriverDaySettlement[] {
  try {
    const raw = safeGetItem(STORAGE_KEYS.DRIVER_SETTLEMENTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error('Error loading driver settlements', e);
  }
  return [];
}

export function saveDriverSettlements(settlements: DriverDaySettlement[]): void {
  try {
    safeSetItem(STORAGE_KEYS.DRIVER_SETTLEMENTS, JSON.stringify(settlements));
  } catch (e) {
    console.error('Error saving driver settlements', e);
  }
}

function normalizeDriverSettlementRecord(s: DriverDaySettlement): DriverDaySettlement {
  const normalized: DriverDaySettlement = {
    id: s.id,
    date: s.date,
    driverId: s.driverId,
    ...(s.shift ? { shift: s.shift } : {}),
    settled: Boolean(s.settled),
    updatedAt: s.updatedAt || new Date().toISOString()
  };
  if (typeof s.hasMismatch === 'boolean') {
    normalized.hasMismatch = s.hasMismatch;
  }
  if (s.deliveredAmount !== undefined && s.deliveredAmount !== null && Number.isFinite(Number(s.deliveredAmount))) {
    normalized.deliveredAmount = Number(s.deliveredAmount);
  } else if (s.deliveredAmount === null) {
    normalized.deliveredAmount = null;
  }
  if (typeof s.comment === 'string') {
    normalized.comment = s.comment;
  }
  if (s.clientIssues && typeof s.clientIssues === 'object' && !Array.isArray(s.clientIssues)) {
    const cleanIssues: Record<string, DeliveryClientIssue> = {};
    for (const [key, issue] of Object.entries(s.clientIssues)) {
      if (!issue || typeof issue !== 'object') continue;
      const comment = typeof issue.comment === 'string' ? issue.comment : '';
      const mismatch = Boolean(issue.mismatch);
      const hasActual = issue.actualAmount !== undefined && issue.actualAmount !== null && Number.isFinite(Number(issue.actualAmount));
      if (!mismatch && !comment.trim() && !hasActual) continue;
      cleanIssues[key] = {
        runKey: String(issue.runKey || key),
        clientId: String(issue.clientId || key.split('__run_')[0] || ''),
        clientName: String(issue.clientName || ''),
        mismatch,
        comment,
        ...(issue.expectedAmount !== undefined && Number.isFinite(Number(issue.expectedAmount))
          ? { expectedAmount: Number(issue.expectedAmount) }
          : {}),
        ...(hasActual ? { actualAmount: Number(issue.actualAmount) } : {}),
        updatedAt: issue.updatedAt || normalized.updatedAt
      };
    }
    if (Object.keys(cleanIssues).length > 0) {
      normalized.clientIssues = cleanIssues;
    }
  }
  return normalized;
}

export function mergeDriverSettlements(
  existing: DriverDaySettlement[],
  incoming: DriverDaySettlement[]
): DriverDaySettlement[] {
  const map = new Map<string, DriverDaySettlement>();
  for (const s of existing || []) {
    if (s?.id && s?.date && (s.driverId === 'osvaldo' || s.driverId === 'simon')) {
      map.set(s.id, normalizeDriverSettlementRecord(s));
    }
  }
  for (const s of incoming || []) {
    if (s?.id && s?.date && (s.driverId === 'osvaldo' || s.driverId === 'simon')) {
      const prev = map.get(s.id);
      const prevTs = prev?.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
      const incTs = s.updatedAt ? new Date(s.updatedAt).getTime() : 0;
      if (!prev || incTs >= prevTs) {
        map.set(s.id, normalizeDriverSettlementRecord(s));
      }
    }
  }
  return Array.from(map.values());
}

export function setDriverDaySettlementLocal(
  date: string,
  driverId: 'osvaldo' | 'simon',
  shift: DeliveryShift,
  settled: boolean
): DriverDaySettlement {
  const id = `${date}_${driverId}_${shift}`;
  const current = loadDriverSettlements();
  const prev = current.find(s => s.id === id);
  const item: DriverDaySettlement = normalizeDriverSettlementRecord({
    ...(prev || {}),
    id,
    date,
    driverId,
    shift,
    settled,
    updatedAt: new Date().toISOString()
  });
  const merged = mergeDriverSettlements(current, [item]);
  saveDriverSettlements(merged);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('driverSettlementsUpdated'));
  }
  return item;
}

export function updateDriverDaySettlementDetailsLocal(
  date: string,
  driverId: 'osvaldo' | 'simon',
  shift: DeliveryShift,
  patch: {
    settled?: boolean;
    hasMismatch?: boolean;
    deliveredAmount?: number | null;
    comment?: string;
    clientIssueUpdate?: {
      runKey: string;
      issue: DeliveryClientIssue | null;
    };
  }
): DriverDaySettlement {
  const id = `${date}_${driverId}_${shift}`;
  const current = loadDriverSettlements();
  const prev = current.find(s => s.id === id);
  const nextClientIssues: Record<string, DeliveryClientIssue> = { ...(prev?.clientIssues || {}) };

  if (patch.clientIssueUpdate) {
    const { runKey, issue } = patch.clientIssueUpdate;
    if (!issue || (!issue.mismatch && !issue.comment.trim() && (issue.actualAmount === undefined || issue.actualAmount === null))) {
      delete nextClientIssues[runKey];
    } else {
      nextClientIssues[runKey] = {
        ...issue,
        runKey,
        updatedAt: new Date().toISOString()
      };
    }
  }

  const item: DriverDaySettlement = normalizeDriverSettlementRecord({
    id,
    date,
    driverId,
    shift,
    settled: patch.settled !== undefined ? patch.settled : Boolean(prev?.settled),
    hasMismatch: patch.hasMismatch !== undefined ? patch.hasMismatch : prev?.hasMismatch,
    deliveredAmount: patch.deliveredAmount !== undefined ? patch.deliveredAmount : prev?.deliveredAmount,
    comment: patch.comment !== undefined ? patch.comment : prev?.comment,
    clientIssues: Object.keys(nextClientIssues).length > 0 ? nextClientIssues : undefined,
    updatedAt: new Date().toISOString()
  });

  const merged = mergeDriverSettlements(current, [item]);
  saveDriverSettlements(merged);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('driverSettlementsUpdated'));
  }
  return item;
}

export function evaluateDriverShiftMismatch(
  settlement: DriverDaySettlement | undefined,
  expectedAmount: number
): {
  hasMismatch: boolean;
  amountDiff: number | null;
  hasAmountMismatch: boolean;
  mismatchedClients: DeliveryClientIssue[];
  commentedClients: DeliveryClientIssue[];
  hasAnyComment: boolean;
} {
  const delivered =
    settlement && settlement.deliveredAmount !== undefined && settlement.deliveredAmount !== null && Number.isFinite(Number(settlement.deliveredAmount))
      ? Number(settlement.deliveredAmount)
      : null;
  const amountDiff = delivered !== null ? delivered - expectedAmount : null;
  const hasAmountMismatch = amountDiff !== null && Math.abs(amountDiff) >= 0.01;
  const issuesList = Object.values(settlement?.clientIssues || {});
  const mismatchedClients = issuesList.filter(i => {
    if (i.mismatch) return true;
    if (
      i.actualAmount !== undefined &&
      i.expectedAmount !== undefined &&
      Math.abs(Number(i.actualAmount) - Number(i.expectedAmount)) >= 0.01
    ) {
      return true;
    }
    return false;
  });
  const commentedClients = issuesList.filter(i => Boolean(i.comment && i.comment.trim().length > 0));
  const hasShiftComment = Boolean(settlement?.comment && settlement.comment.trim().length > 0);
  const hasMismatch = Boolean(settlement?.hasMismatch) || hasAmountMismatch || mismatchedClients.length > 0;
  const hasAnyComment = hasShiftComment || commentedClients.length > 0;
  return {
    hasMismatch,
    amountDiff,
    hasAmountMismatch,
    mismatchedClients,
    commentedClients,
    hasAnyComment
  };
}

const CASH_DAY_AUDITS_STORAGE_KEY = 'bakery_cash_day_audits_v1';

export function loadCashDayAudits(): CashDayAuditRecord[] {
  try {
    const raw = safeGetItem(CASH_DAY_AUDITS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveCashDayAudits(records: CashDayAuditRecord[]): void {
  try {
    safeSetItem(CASH_DAY_AUDITS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore
  }
}

export function mergeCashDayAudits(
  existing: CashDayAuditRecord[],
  incoming: CashDayAuditRecord[]
): CashDayAuditRecord[] {
  const map = new Map<string, CashDayAuditRecord>();
  const put = (rec: CashDayAuditRecord) => {
    if (!rec?.id || !rec?.date) return;
    const prev = map.get(rec.id);
    if (!prev) {
      map.set(rec.id, rec);
      return;
    }
    const prevTs = prev.updatedAt ? Date.parse(prev.updatedAt) || 0 : 0;
    const nextTs = rec.updatedAt ? Date.parse(rec.updatedAt) || 0 : 0;
    map.set(rec.id, nextTs >= prevTs ? { ...prev, ...rec } : { ...rec, ...prev });
  };
  (existing || []).forEach(put);
  (incoming || []).forEach(put);
  return Array.from(map.values()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

export function upsertCashDayAuditLocal(
  date: string,
  branch: 'refugio' | 'zakia',
  patch: {
    validated?: boolean;
    countedCashOverride?: number | null;
    hasFlag?: boolean;
    comment?: string;
  }
): CashDayAuditRecord {
  const id = `cash_audit_${date}_${branch}`;
  const current = loadCashDayAudits();
  const prev = current.find(r => r.id === id);
  const record: CashDayAuditRecord = {
    id,
    date,
    branch,
    validated: patch.validated !== undefined ? patch.validated : Boolean(prev?.validated),
    countedCashOverride:
      patch.countedCashOverride !== undefined
        ? patch.countedCashOverride
        : prev?.countedCashOverride ?? null,
    hasFlag: patch.hasFlag !== undefined ? patch.hasFlag : Boolean(prev?.hasFlag),
    comment: patch.comment !== undefined ? patch.comment : prev?.comment || '',
    updatedAt: new Date().toISOString()
  };
  const merged = mergeCashDayAudits(current, [record]);
  saveCashDayAudits(merged);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('cashDayAuditsUpdated'));
  }
  return record;
}



