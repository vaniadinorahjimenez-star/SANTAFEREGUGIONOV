export type OutflowCategoryId =
  | 'prestamos'
  | 'taxis'
  | 'insumos'
  | 'nomina'
  | 'empaque'
  | 'proveedores'
  | 'servicios'
  | 'gasolina'
  | 'limpieza'
  | 'comida'
  | 'retiros'
  | 'otros';

export interface OutflowCategoryMeta {
  id: OutflowCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  barClass: string;
  badgeClass: string;
  cardActiveClass: string;
  dotClass: string;
}

export const OUTFLOW_CATEGORIES: Record<OutflowCategoryId, OutflowCategoryMeta> = {
  prestamos: {
    id: 'prestamos',
    label: 'Préstamos y Vales',
    shortLabel: 'Préstamos',
    description: 'Préstamos, vales, adelantos y anticipos a personal',
    barClass: 'bg-amber-500',
    badgeClass: 'bg-amber-100 text-amber-950 border-amber-300',
    cardActiveClass: 'bg-amber-50 border-amber-400 ring-1 ring-amber-300',
    dotClass: 'bg-amber-500'
  },
  taxis: {
    id: 'taxis',
    label: 'Taxis, Uber y Transporte',
    shortLabel: 'Taxis / Uber',
    description: 'Taxis, Uber, DiDi, pasajes, fletes y envíos',
    barClass: 'bg-sky-500',
    badgeClass: 'bg-sky-100 text-sky-950 border-sky-300',
    cardActiveClass: 'bg-sky-50 border-sky-400 ring-1 ring-sky-300',
    dotClass: 'bg-sky-500'
  },
  insumos: {
    id: 'insumos',
    label: 'Insumos y Compras',
    shortLabel: 'Insumos',
    description: 'Harina, huevo, leche, lácteos, café, hielo, súper y mandados',
    barClass: 'bg-orange-500',
    badgeClass: 'bg-orange-100 text-orange-950 border-orange-300',
    cardActiveClass: 'bg-orange-50 border-orange-400 ring-1 ring-orange-300',
    dotClass: 'bg-orange-500'
  },
  nomina: {
    id: 'nomina',
    label: 'Nómina, Turnos y Sueldos',
    shortLabel: 'Nómina',
    description: 'Sueldos, rayas, turnos extra, suplencias y comisiones',
    barClass: 'bg-indigo-500',
    badgeClass: 'bg-indigo-100 text-indigo-950 border-indigo-300',
    cardActiveClass: 'bg-indigo-50 border-indigo-400 ring-1 ring-indigo-300',
    dotClass: 'bg-indigo-500'
  },
  proveedores: {
    id: 'proveedores',
    label: 'Proveedores y Facturas',
    shortLabel: 'Proveedores',
    description: 'Pagos directos a proveedores, repartidores y facturas',
    barClass: 'bg-violet-500',
    badgeClass: 'bg-violet-100 text-violet-950 border-violet-300',
    cardActiveClass: 'bg-violet-50 border-violet-400 ring-1 ring-violet-300',
    dotClass: 'bg-violet-500'
  },
  empaque: {
    id: 'empaque',
    label: 'Bolsas, Cajas y Empaque',
    shortLabel: 'Empaque',
    description: 'Bolsas, domos, cajas, vasos, servilletas y rollos térmicos',
    barClass: 'bg-teal-500',
    badgeClass: 'bg-teal-100 text-teal-950 border-teal-300',
    cardActiveClass: 'bg-teal-50 border-teal-400 ring-1 ring-teal-300',
    dotClass: 'bg-teal-500'
  },
  servicios: {
    id: 'servicios',
    label: 'Servicios (Gas, Luz, Renta)',
    shortLabel: 'Servicios',
    description: 'Gas LP, CFE, agua, internet, recargas, basura y renta',
    barClass: 'bg-cyan-600',
    badgeClass: 'bg-cyan-100 text-cyan-950 border-cyan-300',
    cardActiveClass: 'bg-cyan-50 border-cyan-400 ring-1 ring-cyan-300',
    dotClass: 'bg-cyan-600'
  },
  gasolina: {
    id: 'gasolina',
    label: 'Gasolina y Vehículos',
    shortLabel: 'Gasolina',
    description: 'Gasolina, diésel, refacciones, taller y lavado de unidad',
    barClass: 'bg-slate-600',
    badgeClass: 'bg-slate-200 text-slate-900 border-slate-300',
    cardActiveClass: 'bg-slate-100 border-slate-400 ring-1 ring-slate-300',
    dotClass: 'bg-slate-600'
  },
  limpieza: {
    id: 'limpieza',
    label: 'Limpieza y Mantenimiento',
    shortLabel: 'Limpieza / Mant.',
    description: 'Cloro, jabón, desechables de higiene, técnicos y ferretería',
    barClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-100 text-emerald-950 border-emerald-300',
    cardActiveClass: 'bg-emerald-50 border-emerald-400 ring-1 ring-emerald-300',
    dotClass: 'bg-emerald-500'
  },
  comida: {
    id: 'comida',
    label: 'Comida y Desayunos',
    shortLabel: 'Comida',
    description: 'Comidas, desayunos, tacos y refrigerios del equipo',
    barClass: 'bg-pink-500',
    badgeClass: 'bg-pink-100 text-pink-950 border-pink-300',
    cardActiveClass: 'bg-pink-50 border-pink-400 ring-1 ring-pink-300',
    dotClass: 'bg-pink-500'
  },
  retiros: {
    id: 'retiros',
    label: 'Retiros, Banco y Cambio',
    shortLabel: 'Retiros / Cambio',
    description: 'Retiros de dueño/socia, depósitos, banco y morralla',
    barClass: 'bg-purple-500',
    badgeClass: 'bg-purple-100 text-purple-950 border-purple-300',
    cardActiveClass: 'bg-purple-50 border-purple-400 ring-1 ring-purple-300',
    dotClass: 'bg-purple-500'
  },
  otros: {
    id: 'otros',
    label: 'Otros / Varios',
    shortLabel: 'Otros',
    description: 'Conceptos generales que no pertenecen a un rubro específico',
    barClass: 'bg-zinc-400',
    badgeClass: 'bg-zinc-100 text-zinc-800 border-zinc-300',
    cardActiveClass: 'bg-zinc-100 border-zinc-400 ring-1 ring-zinc-300',
    dotClass: 'bg-zinc-400'
  }
};

export function normalizeOutflowText(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasAnyWordOrPhrase(haystack: string, patterns: string[]): boolean {
  if (!haystack) return false;
  const padded = ` ${haystack} `;
  for (const raw of patterns) {
    const p = raw.trim();
    if (!p) continue;
    if (p.startsWith('=')) {
      // Exact word boundary match
      const word = p.slice(1);
      if (padded.includes(` ${word} `)) return true;
    } else if (haystack.includes(p)) {
      return true;
    }
  }
  return false;
}

const TAXI_PATTERNS = [
  'taxi',
  'taxy',
  'uber',
  'didi',
  'indrive',
  'in drive',
  'cabify',
  'pasaje',
  'pasajes',
  'camion',
  'transporte',
  'flete',
  'envio',
  'envios',
  'paqueteria',
  'caseta',
  'casetas',
  'estacionamiento',
  'mensajeria',
  'mandadito',
  'mandados moto',
  'moto envio',
  'viaje',
  'traslado',
  'chofer taxi',
  'rappi',
  'didi food'
];

const PRESTAMO_PATTERNS = [
  'prestamo',
  'presta',
  'presto',
  'vale',
  'vales',
  'adelanto',
  'anticipo',
  'a cuenta',
  'descuento nomina',
  'descuento martes',
  'descuento',
  'cuenta de sueldo',
  'cuenta de raya',
  'prest'
];

const NOMINA_PATTERNS = [
  'nomina',
  'sueldo',
  'raya',
  'quincena',
  'turno extra',
  'horas extra',
  'hora extra',
  'tiempo extra',
  'comision',
  'propina',
  'finiquito',
  'aguinaldo',
  'bono',
  'suplencia',
  'cubre turno',
  'cubrio',
  'dia trabajado',
  'dias trabajados',
  'pago turno',
  'pago dia',
  'pago semana',
  'pago de semana',
  'pago personal',
  'pago empleado',
  'pago panadero',
  'pago cajera',
  'pago cajero',
  'pago chofer',
  'pago repartidor',
  'pago ayudante',
  'jornal',
  'honorarios'
];

const GASOLINA_PATTERNS = [
  'gasolina',
  'gaso',
  'diesel',
  'combustible',
  'magna',
  'pemex',
  'llanta',
  'ponchadura',
  'vulcanizadora',
  'mecanico',
  'taller',
  'refaccion',
  'bujia',
  'bateria auto',
  'lavado camioneta',
  'lavado carro',
  'lavado moto',
  'autolavado',
  'verificacion',
  'aceite carro',
  'aceite camioneta',
  'aceite moto',
  'frenos',
  'alineacion'
];

const RETIROS_PATTERNS = [
  'retiro',
  'deposito',
  'banco',
  'santander',
  'bbva',
  'banamex',
  'banorte',
  'hsbc',
  'scotiabank',
  'morralla',
  'cambio caja',
  'para cambio',
  'sencillo',
  'fondo de caja',
  'caja chica',
  'vania',
  'dueno',
  'duena',
  'patron',
  'patrona',
  'socia',
  'socio',
  'jefa',
  'jefe',
  'corte a casa',
  'se lleva',
  'se llevo'
];

const EMPAQUE_PATTERNS = [
  'bolsa',
  'bolsita',
  'caja',
  'domo',
  'charola',
  'vaso',
  'tapa',
  'popote',
  'servilleta',
  'papel estraza',
  'papel encerado',
  'papel aluminio',
  'aluminio',
  'vitafilm',
  'playo',
  'emplaye',
  'etiqueta',
  'rollo termico',
  'rollo ticket',
  'rollos',
  'ticket rollo',
  'cinta',
  'diurex',
  'desechable',
  'empaque',
  'contenedor',
  'portavaso',
  'bolsas'
];

const SERVICIOS_PATTERNS = [
  '=gas',
  'gas lp',
  'gas estacionario',
  'tanque gas',
  'cilindro',
  'recarga gas',
  'luz',
  'cfe',
  'recibo agua',
  'agua potable',
  '=cea',
  'renta',
  'alquiler',
  'internet',
  'telmex',
  'izzi',
  'totalplay',
  'megacable',
  'telefono',
  'recarga cel',
  'recarga telcel',
  'saldo',
  'telcel',
  'basura',
  'recoleccion',
  'fumigacion',
  'contador',
  'contabilidad',
  'licencia',
  'permiso',
  'predial',
  'seguro'
];

const LIMPIEZA_PATTERNS = [
  'limpieza',
  'aseo',
  'jabon',
  'cloro',
  'pinol',
  'fabuloso',
  'detergente',
  'desengrasante',
  'escoba',
  'trapeador',
  'mechudo',
  'fibra',
  'esponja',
  'guante',
  'cofia',
  'cubreboca',
  'sanitizante',
  'papel bano',
  'papel higienico',
  'toalla',
  'sanitas',
  'mantenimiento',
  'reparacion',
  'plomero',
  'electricista',
  'tecnico',
  'horno',
  'refri',
  'refrigerador',
  'congelador',
  'vitrina',
  'ferreteria',
  'foco',
  'lampara',
  'candado',
  'llave',
  'pintura',
  'herramienta',
  'lavanderia',
  'trapos',
  'franela'
];

const COMIDA_PATTERNS = [
  'comida',
  'desayuno',
  'almuerzo',
  'cena',
  'tacos',
  'torta',
  'tortas',
  'gordita',
  'gorditas',
  'lonche',
  'chilaquiles',
  'tamal',
  'pizza',
  'carnitas',
  'barbacoa',
  'pollo rostizado',
  'antojitos',
  'burrito',
  'quesadilla'
];

const PROVEEDORES_PATTERNS = [
  'proveedor',
  'dialpa',
  'bimbo',
  'alpura',
  'lala',
  'coca cola',
  'femsa',
  'pepsi',
  'factura',
  'distribuidora',
  'molino',
  'harinera',
  'embotelladora',
  'lecheros',
  'lechero',
  'huevero',
  'garrafon',
  'garrafones',
  'purificadora',
  'hielera',
  'cremeria proveedor',
  'abono proveedor',
  'pago proveedor',
  'nota proveedor'
];

const INSUMOS_PATTERNS = [
  'harina',
  'huevo',
  'leche',
  'mantequilla',
  'margarina',
  'azucar',
  '=sal',
  'levadura',
  'queso',
  'crema',
  'chocolate',
  'cajeta',
  'mermelada',
  'nutella',
  'philadelphia',
  'jamon',
  'salchicha',
  'tocino',
  'pollo',
  'carne',
  'verdura',
  'fruta',
  'manzana',
  'fresa',
  'platano',
  'limon',
  'naranja',
  'canela',
  'vainilla',
  'aceite',
  'manteca',
  'nuez',
  'almendra',
  'ajonjoli',
  'arandano',
  'pasa',
  'pasas',
  'cafe',
  'cocoa',
  'royal',
  'betun',
  'chantilly',
  'hierbas',
  'oregano',
  'romero',
  'ajo',
  'cebolla',
  'chile',
  'jalapeno',
  'salsa',
  'mayonesa',
  'mostaza',
  'catsup',
  'refresco',
  'coca',
  'jugo',
  'agua',
  'hielo',
  'super',
  'walmart',
  'heb',
  'costco',
  'sams',
  'soriana',
  'aurrera',
  'chedraui',
  'oxxo',
  'abastos',
  'mercado',
  'cremeria',
  'carniceria',
  'fruteria',
  'abarrotes',
  'tiendita',
  'compra',
  'compras',
  'insumo',
  'materia prima',
  'mandado',
  'ingredientes',
  'pan',
  'rosca',
  'ate',
  'acitron',
  'higo',
  'cereza',
  'galleta',
  'granola',
  'yogurt',
  'miel'
];

/**
 * Clasifica y homologa una salida de caja en uno de los rubros principales
 * para responder "¿En dónde se están yendo las salidas?".
 */
export function classifyOutflowCategory(
  concept: string,
  recipient: string = '',
  notes: string = ''
): { categoryId: OutflowCategoryId; isLoanLike: boolean } {
  const conceptNorm = normalizeOutflowText(concept);
  const notesNorm = normalizeOutflowText(notes);
  const recipientNorm = normalizeOutflowText(recipient);
  const primary = `${conceptNorm} ${notesNorm}`.trim();
  const full = `${conceptNorm} ${notesNorm} ${recipientNorm}`.trim();

  // 1) Taxis / Uber / Transporte (prioridad alta porque a veces anotan "Taxi Juan")
  if (hasAnyWordOrPhrase(primary, TAXI_PATTERNS) || hasAnyWordOrPhrase(recipientNorm, ['taxi', 'uber', 'didi'])) {
    return { categoryId: 'taxis', isLoanLike: false };
  }

  // 2) Préstamos / Vales / Adelantos
  if (hasAnyWordOrPhrase(primary, PRESTAMO_PATTERNS)) {
    return { categoryId: 'prestamos', isLoanLike: true };
  }

  // 3) Gasolina y vehículos (antes de servicios para no confundir gasolina con gas LP)
  if (hasAnyWordOrPhrase(primary, GASOLINA_PATTERNS)) {
    return { categoryId: 'gasolina', isLoanLike: false };
  }

  // 4) Nómina / Sueldos / Turnos extra
  if (hasAnyWordOrPhrase(primary, NOMINA_PATTERNS)) {
    return { categoryId: 'nomina', isLoanLike: true };
  }

  // 5) Retiros / Banco / Cambio
  if (hasAnyWordOrPhrase(primary, RETIROS_PATTERNS)) {
    return { categoryId: 'retiros', isLoanLike: false };
  }

  // 6) Comida / Desayunos
  if (hasAnyWordOrPhrase(primary, COMIDA_PATTERNS)) {
    return { categoryId: 'comida', isLoanLike: false };
  }

  // 7) Bolsas, Cajas y Empaque
  if (hasAnyWordOrPhrase(primary, EMPAQUE_PATTERNS)) {
    return { categoryId: 'empaque', isLoanLike: false };
  }

  // 8) Servicios (Gas LP, Luz, Agua, Renta, Internet)
  if (hasAnyWordOrPhrase(primary, SERVICIOS_PATTERNS)) {
    return { categoryId: 'servicios', isLoanLike: false };
  }

  // 9) Limpieza y Mantenimiento
  if (hasAnyWordOrPhrase(primary, LIMPIEZA_PATTERNS)) {
    return { categoryId: 'limpieza', isLoanLike: false };
  }

  // 10) Proveedores y Facturas
  if (hasAnyWordOrPhrase(full, PROVEEDORES_PATTERNS)) {
    return { categoryId: 'proveedores', isLoanLike: false };
  }

  // 11) Insumos y Compras
  if (hasAnyWordOrPhrase(full, INSUMOS_PATTERNS)) {
    return { categoryId: 'insumos', isLoanLike: false };
  }

  // 12) Si tiene nombre de persona en "Recibió" sin coincidir con gastos de operación, suele ser préstamo/vale
  if (recipientNorm) {
    return { categoryId: 'prestamos', isLoanLike: true };
  }

  return { categoryId: 'otros', isLoanLike: false };
}

/**
 * Homologa el concepto repetido para agrupar variaciones de escritura
 * (ej. "taxi", "Taxi ", "Taxis", "taxi noche" → "Taxi / Transporte"; "prestamo juan", "Préstamo Juan" → "Préstamo Juan").
 */
export function buildHomologatedConceptLabel(
  concept: string,
  recipient: string,
  categoryId: OutflowCategoryId
): { key: string; label: string } {
  const normConcept = normalizeOutflowText(concept);
  const normRecipient = normalizeOutflowText(recipient);

  // Casos frecuentes con muchas variaciones de escritura
  if (categoryId === 'taxis') {
    if (normConcept.includes('uber')) return { key: 'cat_taxis_uber', label: 'Uber' };
    if (normConcept.includes('didi')) return { key: 'cat_taxis_didi', label: 'DiDi' };
    if (normConcept.includes('indrive') || normConcept.includes('in drive')) {
      return { key: 'cat_taxis_indrive', label: 'inDrive' };
    }
    if (normConcept.includes('pasaje') || normConcept.includes('camion')) {
      return { key: 'cat_taxis_pasaje', label: 'Pasajes / Camión' };
    }
    if (normConcept.includes('caseta')) return { key: 'cat_taxis_caseta', label: 'Casetas' };
    if (normConcept.includes('estacionamiento')) {
      return { key: 'cat_taxis_estac', label: 'Estacionamiento' };
    }
    if (normConcept.includes('envio') || normConcept.includes('flete') || normConcept.includes('paqueteria')) {
      return { key: 'cat_taxis_envio', label: 'Envíos y Fletes' };
    }
    return { key: 'cat_taxis_taxi', label: 'Taxis' };
  }

  if (categoryId === 'gasolina') {
    if (normConcept.includes('gasolina') || normConcept.includes('gaso') || normConcept.includes('combustible') || normConcept.includes('magna') || normConcept.includes('pemex')) {
      return { key: 'cat_gasolina_fuel', label: 'Gasolina' };
    }
    if (normConcept.includes('diesel')) return { key: 'cat_gasolina_diesel', label: 'Diésel' };
  }

  if (categoryId === 'prestamos') {
    // Si tiene destinatario, agrupar préstamo por persona para ver cuánto lleva cada quien
    if (normRecipient) {
      const cleanName = recipient.trim().replace(/\s+/g, ' ');
      return { key: `cat_prestamo_${normRecipient}`, label: `Préstamo · ${cleanName}` };
    }
    // Quitar prefijo "prestamo de / vale de / adelanto" si quedó nombre en el concepto
    const stripped = normConcept
      .replace(/\b(prestamo|prestamos|vale|vales|adelanto|adelantos|anticipo|anticipos|de|a|para|el|la)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (stripped.length >= 2) {
      const titled = stripped
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      return { key: `cat_prestamo_${stripped}`, label: `Préstamo · ${titled}` };
    }
    return { key: 'cat_prestamo_general', label: 'Préstamos / Vales (sin nombre)' };
  }

  if (categoryId === 'empaque') {
    if (normConcept.includes('bolsa')) return { key: 'cat_empaque_bolsas', label: 'Bolsas' };
    if (normConcept.includes('domo')) return { key: 'cat_empaque_domos', label: 'Domos' };
    if (normConcept.includes('caja')) return { key: 'cat_empaque_cajas', label: 'Cajas' };
    if (normConcept.includes('servilleta')) return { key: 'cat_empaque_servilletas', label: 'Servilletas' };
    if (normConcept.includes('vaso') || normConcept.includes('tapa')) return { key: 'cat_empaque_vasos', label: 'Vasos y Tapas' };
    if (normConcept.includes('rollo')) return { key: 'cat_empaque_rollos', label: 'Rollos Térmicos' };
  }

  if (categoryId === 'insumos') {
    if (normConcept.includes('hielo')) return { key: 'cat_insumo_hielo', label: 'Hielo' };
    if (normConcept.includes('leche')) return { key: 'cat_insumo_leche', label: 'Leche' };
    if (normConcept.includes('huevo')) return { key: 'cat_insumo_huevo', label: 'Huevo' };
    if (normConcept.includes('harina')) return { key: 'cat_insumo_harina', label: 'Harina' };
    if (normConcept.includes('agua')) return { key: 'cat_insumo_agua', label: 'Agua / Garrafones' };
    if (normConcept.includes('cafe')) return { key: 'cat_insumo_cafe', label: 'Café' };
    if (normConcept.includes('mantequilla') || normConcept.includes('margarina')) {
      return { key: 'cat_insumo_mantequilla', label: 'Mantequilla / Margarina' };
    }
    if (normConcept.includes('azucar')) return { key: 'cat_insumo_azucar', label: 'Azúcar' };
    if (normConcept.includes('queso') || normConcept.includes('crema')) {
      return { key: 'cat_insumo_lacteos', label: 'Queso y Crema' };
    }
  }

  if (categoryId === 'servicios') {
    if (normConcept.includes('gas')) return { key: 'cat_serv_gas', label: 'Gas LP' };
    if (normConcept.includes('luz') || normConcept.includes('cfe')) return { key: 'cat_serv_luz', label: 'Luz (CFE)' };
    if (normConcept.includes('internet') || normConcept.includes('telmex') || normConcept.includes('izzi') || normConcept.includes('totalplay')) {
      return { key: 'cat_serv_internet', label: 'Internet / Teléfono' };
    }
    if (normConcept.includes('basura')) return { key: 'cat_serv_basura', label: 'Basura' };
    if (normConcept.includes('recarga') || normConcept.includes('saldo') || normConcept.includes('telcel')) {
      return { key: 'cat_serv_recarga', label: 'Recargas Celular' };
    }
  }

  if (categoryId === 'comida') {
    if (normConcept.includes('desayuno') || normConcept.includes('almuerzo')) {
      return { key: 'cat_comida_desayuno', label: 'Desayunos' };
    }
    if (normConcept.includes('comida') || normConcept.includes('lonche')) {
      return { key: 'cat_comida_comida', label: 'Comida Personal' };
    }
  }

  if (categoryId === 'retiros') {
    if (normConcept.includes('cambio') || normConcept.includes('morralla') || normConcept.includes('sencillo')) {
      return { key: 'cat_retiros_cambio', label: 'Cambio / Morralla' };
    }
    if (normConcept.includes('deposito') || normConcept.includes('banco')) {
      return { key: 'cat_retiros_banco', label: 'Depósito / Banco' };
    }
    if (normConcept.includes('retiro')) {
      return { key: 'cat_retiros_retiro', label: 'Retiro de Caja' };
    }
  }

  // Fallback limpio: normalizar mayúsculas/espacios del concepto original
  const fallbackClean = (concept || 'Salida general').trim().replace(/\s+/g, ' ');
  const titledFallback = fallbackClean.charAt(0).toUpperCase() + fallbackClean.slice(1);
  return {
    key: `raw_${normConcept || 'general'}`,
    label: titledFallback
  };
}
