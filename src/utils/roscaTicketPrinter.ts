import { BakeryOrder, BranchId, Settings } from '../types';

export type RoscaSizeId = 'mini' | 'chica' | 'mediana' | 'grande' | 'jumbo';

export interface RoscaSizeOption {
  id: RoscaSizeId;
  label: string;
  servings: string;
  traditionalPrice: number;
  filledPrice: number | null; // Mini no lleva relleno (N/A)
}

export const ROSCA_SIZES: RoscaSizeOption[] = [
  { id: 'mini', label: 'Mini', servings: '2 personas', traditionalPrice: 50, filledPrice: null },
  { id: 'chica', label: 'Chica', servings: '8 personas', traditionalPrice: 250, filledPrice: 360 },
  { id: 'mediana', label: 'Mediana', servings: '15 personas', traditionalPrice: 330, filledPrice: 480 },
  { id: 'grande', label: 'Grande', servings: '22 personas', traditionalPrice: 390, filledPrice: 600 },
  { id: 'jumbo', label: 'Jumbo', servings: '30 personas', traditionalPrice: 480, filledPrice: 750 }
];

export const ROSCA_FILLINGS = [
  'Avellana',
  'Higo',
  'Zarzamora c/queso crema',
  'Cajeta c/nuez',
  'Guayaba c/queso crema'
] as const;

export type RoscaFilling = (typeof ROSCA_FILLINGS)[number];

export const ROSCA_EXTRA_FILLING_PRICE = 100;
export const ROSCA_MAX_PER_HOUR = 50;

export const ROSCA_BRANCH_CAPACITY: Record<BranchId, number> = {
  refugio: ROSCA_MAX_PER_HOUR,
  zakia: ROSCA_MAX_PER_HOUR
};

export function getRoscaSizeById(sizeId: RoscaSizeId): RoscaSizeOption {
  return ROSCA_SIZES.find(s => s.id === sizeId) || ROSCA_SIZES[1];
}

export function getRoscaUnitPrice(
  sizeId: RoscaSizeId,
  isFilled: boolean,
  hasExtraFilling: boolean
): number {
  const size = getRoscaSizeById(sizeId);
  if (!isFilled || size.filledPrice === null) {
    return size.traditionalPrice;
  }
  return size.filledPrice + (hasExtraFilling ? ROSCA_EXTRA_FILLING_PRICE : 0);
}

export function buildRoscaItemName(
  sizeId: RoscaSizeId,
  isFilled: boolean,
  filling?: string,
  hasExtraFilling?: boolean
): string {
  const size = getRoscaSizeById(sizeId);
  if (!isFilled || size.filledPrice === null) {
    return `${size.label} Tradicional`;
  }
  const cleanFilling = (filling || ROSCA_FILLINGS[0]).trim();
  return hasExtraFilling
    ? `${size.label} Rellena · ${cleanFilling} (+Relleno Extra)`
    : `${size.label} Rellena · ${cleanFilling}`;
}

export function buildRoscaItemKey(
  sizeId: RoscaSizeId,
  isFilled: boolean,
  filling?: string,
  hasExtraFilling?: boolean
): string {
  const size = getRoscaSizeById(sizeId);
  if (!isFilled || size.filledPrice === null) {
    return `${size.id}__trad`;
  }
  const cleanFilling = (filling || ROSCA_FILLINGS[0]).trim();
  return `${size.id}__rel__${cleanFilling}__${hasExtraFilling ? 'extra' : 'std'}`;
}

const escapeHtml = (unsafe: string) =>
  String(unsafe || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

export const formatRoscaOrderNumber = (num: number): string => {
  const safe = Number.isFinite(num) && num > 0 ? Math.floor(num) : 1;
  return String(safe).padStart(5, '0');
};

export const formatHourLabel12 = (hour24: string): string => {
  const [hStr, mStr = '00'] = (hour24 || '08:00').split(':');
  const h = Number(hStr);
  if (Number.isNaN(h)) return hour24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
};

export const formatDateEsLong = (dateStr: string): string => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
};

export const getBranchDisplayName = (branch?: BranchId | 'todas'): string => {
  if (branch === 'todas') return 'El Refugio + Zakia';
  return branch === 'zakia' ? 'Zakia' : 'El Refugio';
};

export interface BakerRoscaSlotSummary {
  hour24: string;
  hourLabel: string;
  totalPieces: number;
  orderCount: number;
  itemsByName: Record<string, number>;
}

export interface BakerRoscaTicketPayload {
  date: string;
  branchScope: BranchId | 'todas';
  slots: BakerRoscaSlotSummary[];
  totalsByName: Record<string, number>;
  totalsBySize: Record<string, number>;
  grandTotalPieces: number;
  grandTotalOrders: number;
}

const sortRoscaVariantNames = (names: string[]): string[] => {
  const sizeOrder: Record<string, number> = {
    Mini: 0,
    Chica: 1,
    Mediana: 2,
    Grande: 3,
    Jumbo: 4
  };
  return [...names].sort((a, b) => {
    const aSize = Object.keys(sizeOrder).find(k => a.startsWith(k)) || '';
    const bSize = Object.keys(sizeOrder).find(k => b.startsWith(k)) || '';
    const sa = aSize ? sizeOrder[aSize] : 99;
    const sb = bSize ? sizeOrder[bSize] : 99;
    if (sa !== sb) return sa - sb;
    const aTrad = a.includes('Tradicional') ? 0 : 1;
    const bTrad = b.includes('Tradicional') ? 0 : 1;
    if (aTrad !== bTrad) return aTrad - bTrad;
    return a.localeCompare(b, 'es-MX');
  });
};

const runThermalPrint = (html: string): boolean => {
  const existingFrame = document.getElementById('rosca-thermal-print-frame');
  if (existingFrame && existingFrame.parentNode) {
    existingFrame.parentNode.removeChild(existingFrame);
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'rosca-thermal-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.opacity = '0';
  iframe.style.border = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!iframeDoc) return false;

  iframeDoc.open();
  iframeDoc.write(html);
  iframeDoc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error('Error al imprimir ticket de roscas:', err);
    }
  };

  setTimeout(triggerPrint, 280);
  setTimeout(() => {
    const frameToRemove = document.getElementById('rosca-thermal-print-frame');
    if (frameToRemove && frameToRemove.parentNode) {
      frameToRemove.parentNode.removeChild(frameToRemove);
    }
  }, 60000);

  return true;
};

/**
 * Construye el texto plano para WhatsApp o portapapeles del ticket para panaderos.
 * Muestra cada horario con el total de roscas y el desglose exacto por tamaño, relleno y relleno extra,
 * más el resumen por tamaño y el GRAN TOTAL DEL DÍA al final.
 */
export const buildBakerRoscaText = (payload: BakerRoscaTicketPayload): string => {
  const branchLabel = getBranchDisplayName(payload.branchScope);
  const dateLabel = formatDateEsLong(payload.date);
  const lines: string[] = [
    `👑 HORNEADO DE ROSCAS DE REYES — PANADEROS`,
    `Panadería Santa Fé · ${branchLabel}`,
    `Fecha: ${dateLabel}`,
    `--------------------------------`,
    ``
  ];

  const activeSlots = payload.slots.filter(s => s.totalPieces > 0);
  if (activeSlots.length === 0) {
    lines.push('Sin roscas programadas para esta fecha.');
  } else {
    activeSlots.forEach(slot => {
      lines.push(
        `⏰ ${slot.hourLabel}  →  ${slot.totalPieces} ${slot.totalPieces === 1 ? 'ROSCA' : 'ROSCAS'} (${slot.orderCount} ${slot.orderCount === 1 ? 'ped.' : 'peds.'})`
      );
      const variants = sortRoscaVariantNames(
        Object.keys(slot.itemsByName).filter(k => (slot.itemsByName[k] || 0) > 0)
      );
      variants.forEach(variant => {
        lines.push(`   • ${variant}: ${slot.itemsByName[variant]}`);
      });
      lines.push('');
    });
  }

  lines.push(`================================`);
  lines.push(`RESUMEN POR TAMAÑO (DÍA):`);
  ROSCA_SIZES.forEach(sz => {
    const qty = payload.totalsBySize[sz.label] || 0;
    if (qty > 0) {
      lines.push(`  • ${sz.label} (${sz.servings}): ${qty}`);
    }
  });
  lines.push(``);
  lines.push(`GRAN TOTAL DEL DÍA (DETALLE):`);
  const allVariants = sortRoscaVariantNames(
    Object.keys(payload.totalsByName).filter(k => (payload.totalsByName[k] || 0) > 0)
  );
  allVariants.forEach(variant => {
    lines.push(`  • ${variant}: ${payload.totalsByName[variant]}`);
  });
  lines.push(`--------------------------------`);
  lines.push(`TOTAL ROSCAS: ${payload.grandTotalPieces}`);
  lines.push(`TOTAL PEDIDOS: ${payload.grandTotalOrders}`);

  return lines.join('\n');
};

/**
 * Imprime un ticket térmico largo para los panaderos con el programa completo de horneado
 * de Roscas de Reyes por hora, desglose por tamaño/relleno/extra y GRAN TOTAL al final.
 */
export const printBakerRoscaTicket = (
  payload: BakerRoscaTicketPayload,
  settings: Settings
): boolean => {
  const is58mm = settings.ticketPaperWidth === '58mm';
  const paperWidthMm = is58mm ? 58 : 80;
  const contentWidthMm = is58mm ? 48 : 72;
  const branchLabel = getBranchDisplayName(payload.branchScope);
  const dateLabel = formatDateEsLong(payload.date);
  const nowStr = new Date().toLocaleString('es-MX', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  const activeSlots = payload.slots.filter(s => s.totalPieces > 0);

  const slotsHtml = activeSlots
    .map(slot => {
      const variants = sortRoscaVariantNames(
        Object.keys(slot.itemsByName).filter(k => (slot.itemsByName[k] || 0) > 0)
      );
      const rowsHtml = variants
        .map(variant => {
          const qty = slot.itemsByName[variant] || 0;
          return `
            <div class="variant-row">
              <span class="variant-name">${escapeHtml(variant)}</span>
              <span class="variant-qty">${qty}</span>
            </div>
          `;
        })
        .join('');

      return `
        <div class="slot-block">
          <div class="slot-header">
            <span class="slot-hour">${escapeHtml(slot.hourLabel)}</span>
            <span class="slot-total">${slot.totalPieces} ${slot.totalPieces === 1 ? 'rosca' : 'roscas'}</span>
          </div>
          <div class="slot-sub">${slot.orderCount} ${slot.orderCount === 1 ? 'pedido' : 'pedidos'} en este horario</div>
          <div class="variant-list">
            ${rowsHtml}
          </div>
        </div>
      `;
    })
    .join('');

  const sizeTotalsHtml = ROSCA_SIZES.filter(sz => (payload.totalsBySize[sz.label] || 0) > 0)
    .map(sz => {
      const qty = payload.totalsBySize[sz.label] || 0;
      return `
        <div class="grand-variant-row">
          <span>${escapeHtml(sz.label)} (${escapeHtml(sz.servings)})</span>
          <span class="bold">${qty}</span>
        </div>
      `;
    })
    .join('');

  const allVariants = sortRoscaVariantNames(
    Object.keys(payload.totalsByName).filter(k => (payload.totalsByName[k] || 0) > 0)
  );
  const grandTotalVariantsHtml = allVariants
    .map(variant => {
      const qty = payload.totalsByName[variant] || 0;
      return `
        <div class="grand-variant-row">
          <span>${escapeHtml(variant)}</span>
          <span class="bold">${qty}</span>
        </div>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Panaderos Roscas · ${escapeHtml(payload.date)}</title>
  <style>
    @page {
      size: ${paperWidthMm}mm auto;
      margin: 0mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${is58mm ? '11px' : '12px'};
      line-height: 1.3;
      width: ${paperWidthMm}mm;
    }
    .ticket {
      width: ${contentWidthMm}mm;
      margin: 0 auto;
      padding: 2mm 1mm 10mm 1mm;
    }
    .center { text-align: center; }
    .bold { font-weight: 900; }
    .store {
      font-size: ${is58mm ? '13px' : '15px'};
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .banner {
      margin: 5px 0 4px 0;
      padding: 4px 3px;
      border: 2px solid #000;
      text-align: center;
      font-weight: 900;
      font-size: ${is58mm ? '12px' : '14px'};
      letter-spacing: 0.4px;
      text-transform: uppercase;
    }
    .meta {
      font-size: ${is58mm ? '10px' : '11px'};
      margin-bottom: 4px;
    }
    .hr-dashed {
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    .hr-double {
      border-top: 2px solid #000;
      border-bottom: 1px solid #000;
      height: 3px;
      margin: 8px 0;
    }
    .slot-block {
      margin-bottom: 8px;
      padding-bottom: 6px;
      border-bottom: 1px dashed #000;
    }
    .slot-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      background: #000;
      color: #fff;
      padding: 3px 5px;
      font-weight: 900;
      font-size: ${is58mm ? '12px' : '14px'};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .slot-hour {
      letter-spacing: 0.3px;
    }
    .slot-total {
      font-size: ${is58mm ? '12px' : '14px'};
    }
    .slot-sub {
      font-size: ${is58mm ? '9px' : '10px'};
      margin: 2px 0 4px 2px;
      font-weight: 700;
    }
    .variant-list {
      padding-left: 2px;
    }
    .variant-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px;
      padding: 2px 2px;
      border-bottom: 1px dotted #999;
      font-size: ${is58mm ? '10.5px' : '11.5px'};
    }
    .variant-row:last-child {
      border-bottom: none;
    }
    .variant-name {
      font-weight: 700;
      word-break: break-word;
    }
    .variant-qty {
      font-weight: 900;
      font-size: ${is58mm ? '13px' : '14px'};
      min-width: 24px;
      text-align: right;
      flex-shrink: 0;
    }
    .grand-title {
      text-align: center;
      font-weight: 900;
      font-size: ${is58mm ? '12px' : '14px'};
      text-transform: uppercase;
      margin-bottom: 5px;
      letter-spacing: 0.4px;
    }
    .sub-section-title {
      font-weight: 900;
      font-size: ${is58mm ? '10.5px' : '11.5px'};
      text-transform: uppercase;
      margin: 5px 0 3px 0;
      border-bottom: 1px solid #000;
      padding-bottom: 1px;
    }
    .grand-variant-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px;
      padding: 2px 0;
      font-size: ${is58mm ? '10.5px' : '11.5px'};
      border-bottom: 1px dotted #888;
    }
    .grand-total-box {
      margin-top: 7px;
      padding: 6px 4px;
      border: 2px solid #000;
      text-align: center;
    }
    .grand-total-label {
      font-size: ${is58mm ? '10px' : '11px'};
      font-weight: 900;
      text-transform: uppercase;
    }
    .grand-total-number {
      font-size: ${is58mm ? '22px' : '26px'};
      font-weight: 900;
      line-height: 1.1;
      margin: 2px 0;
    }
    .grand-total-orders {
      font-size: ${is58mm ? '10px' : '11px'};
      font-weight: 700;
    }
    .footer {
      margin-top: 8px;
      text-align: center;
      font-size: ${is58mm ? '9px' : '10px'};
    }
  </style>
</head>
<body>
  <div class="ticket">
    <div class="center store">${escapeHtml(settings.bakeryName || 'PANADERÍA SANTA FÉ')}</div>
    <div class="banner">HORNEADO ROSCAS<br/>TICKET PANADEROS</div>
    <div class="meta center">
      <div><strong>Sucursal:</strong> ${escapeHtml(branchLabel)}</div>
      <div style="text-transform: capitalize;"><strong>Fecha:</strong> ${escapeHtml(dateLabel)}</div>
      <div>Impreso: ${escapeHtml(nowStr)}</div>
    </div>
    <div class="hr-double"></div>

    ${slotsHtml || '<div class="center" style="padding: 8px 0;">Sin roscas programadas</div>'}

    <div class="hr-double"></div>
    <div class="grand-title">GRAN TOTAL DEL DÍA</div>

    ${sizeTotalsHtml ? `<div class="sub-section-title">Por Tamaño</div>${sizeTotalsHtml}` : ''}

    <div class="sub-section-title">Desglose Completo</div>
    ${grandTotalVariantsHtml || '<div class="center">Sin roscas programadas</div>'}

    <div class="grand-total-box">
      <div class="grand-total-label">TOTAL DE ROSCAS</div>
      <div class="grand-total-number">${payload.grandTotalPieces}</div>
      <div class="grand-total-orders">En ${payload.grandTotalOrders} ${payload.grandTotalOrders === 1 ? 'pedido' : 'pedidos'} · ${activeSlots.length} ${activeSlots.length === 1 ? 'horario' : 'horarios'}</div>
    </div>

    <div class="footer">
      <div>Máx. 50 roscas/hr por sucursal</div>
      <div>Verificar relleno y relleno extra antes de empacar</div>
    </div>
  </div>
</body>
</html>`;

  return runThermalPrint(html);
};

/**
 * Imprime el ticket individual de un Pedido de Roscas de Reyes para el cliente
 * con su número de orden (#00001+), horario, sucursal, desglose con precios,
 * total y estado de pago.
 */
export const printCustomerRoscaTicket = (
  order: BakeryOrder,
  settings: Settings
): boolean => {
  const is58mm = settings.ticketPaperWidth === '58mm';
  const paperWidthMm = is58mm ? 58 : 80;
  const contentWidthMm = is58mm ? 48 : 72;

  const orderNum = order.roscaOrderNumber || 1;
  const orderNumStr = formatRoscaOrderNumber(orderNum);
  const branchLabel = getBranchDisplayName(order.branch || 'refugio');
  const dateLabel = formatDateEsLong(order.deliveryDate || '');
  const hourLabel = formatHourLabel12(order.deliveryTime || '08:00');
  const totalPieces = (order.items || []).reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
  const isPaid = order.paymentStatus === 'pagado';
  const paidMethodLabel =
    order.paidMethod === 'tarjeta' || order.paidMethod === 'mercadopago'
      ? 'Tarjeta'
      : order.paidMethod === 'transferencia'
      ? 'Transferencia'
      : 'Efectivo';

  const itemsHtml = (order.items || [])
    .filter(it => (Number(it.quantity) || 0) > 0)
    .map(it => {
      const qty = Number(it.quantity) || 0;
      const unitPrice = Number(it.unitPrice) || 0;
      const lineSub = Number(it.total) || qty * unitPrice;
      return `
        <div class="item-block">
          <div class="item-row">
            <span class="item-name">${qty}x ${escapeHtml(it.name)}</span>
            <span class="item-sub">$${lineSub.toFixed(0)}</span>
          </div>
          <div class="item-unit">$${unitPrice.toFixed(0)} c/u</div>
        </div>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Pedido Rosca #${orderNumStr}</title>
  <style>
    @page {
      size: ${paperWidthMm}mm auto;
      margin: 0mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${is58mm ? '11px' : '12px'};
      line-height: 1.3;
      width: ${paperWidthMm}mm;
    }
    .ticket {
      width: ${contentWidthMm}mm;
      margin: 0 auto;
      padding: 2mm 1mm 10mm 1mm;
    }
    .center { text-align: center; }
    .bold { font-weight: 900; }
    .store {
      font-size: ${is58mm ? '13px' : '15px'};
      font-weight: 900;
      text-transform: uppercase;
    }
    .order-box {
      margin: 6px 0;
      padding: 5px 4px;
      border: 2px solid #000;
      text-align: center;
    }
    .order-title {
      font-size: ${is58mm ? '10px' : '11px'};
      font-weight: 900;
      text-transform: uppercase;
    }
    .order-num {
      font-size: ${is58mm ? '22px' : '26px'};
      font-weight: 900;
      letter-spacing: 1px;
      line-height: 1.1;
    }
    .pickup-box {
      background: #000;
      color: #fff;
      padding: 4px 5px;
      text-align: center;
      font-weight: 900;
      font-size: ${is58mm ? '11px' : '12px'};
      margin: 5px 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .hr-dashed {
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    .info-line {
      font-size: ${is58mm ? '10.5px' : '11.5px'};
      margin-bottom: 2px;
      word-break: break-word;
    }
    .item-block {
      padding: 3px 0;
      border-bottom: 1px dotted #aaa;
    }
    .item-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px;
      font-size: ${is58mm ? '10.5px' : '11.5px'};
    }
    .item-name {
      font-weight: 700;
      word-break: break-word;
    }
    .item-sub {
      font-weight: 900;
      flex-shrink: 0;
    }
    .item-unit {
      font-size: ${is58mm ? '9px' : '10px'};
      color: #333;
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      font-size: ${is58mm ? '14px' : '16px'};
      font-weight: 900;
      margin-top: 5px;
    }
    .status-badge {
      margin: 6px 0;
      padding: 4px;
      border: 2px solid #000;
      text-align: center;
      font-weight: 900;
      font-size: ${is58mm ? '11px' : '12px'};
      text-transform: uppercase;
    }
    .footer {
      margin-top: 7px;
      text-align: center;
      font-size: ${is58mm ? '9.5px' : '10.5px'};
    }
  </style>
</head>
<body>
  <div class="ticket">
    <div class="center store">${escapeHtml(settings.bakeryName || 'PANADERÍA SANTA FÉ')}</div>
    <div class="center" style="font-size: 10px;">Sucursal ${escapeHtml(branchLabel)}</div>

    <div class="order-box">
      <div class="order-title">PEDIDO DE ROSCA DE REYES</div>
      <div class="order-num">#${orderNumStr}</div>
    </div>

    <div class="pickup-box">
      RECOGER: ${escapeHtml(hourLabel)}<br/>
      <span style="font-size: 10px; text-transform: capitalize;">${escapeHtml(dateLabel)}</span>
    </div>

    <div class="info-line"><strong>Cliente:</strong> ${escapeHtml(order.customerName || 'Cliente')}</div>
    ${order.customerPhone ? `<div class="info-line"><strong>Tel:</strong> ${escapeHtml(order.customerPhone)}</div>` : ''}
    ${order.notes ? `<div class="info-line"><strong>Nota:</strong> ${escapeHtml(order.notes)}</div>` : ''}

    <div class="hr-dashed"></div>
    <div class="bold" style="margin-bottom: 3px;">DETALLE (${totalPieces} ${totalPieces === 1 ? 'rosca' : 'roscas'}):</div>
    ${itemsHtml}
    <div class="hr-dashed"></div>

    <div class="total-row">
      <span>TOTAL</span>
      <span>$${(Number(order.total) || 0).toFixed(2)}</span>
    </div>

    <div class="status-badge">
      ${isPaid ? `✓ PAGADO (${escapeHtml(paidMethodLabel)})` : 'PENDIENTE DE PAGO AL RECOGER'}
    </div>

    <div class="footer">
      <div><strong>Presenta este ticket al recoger tu Rosca.</strong></div>
      <div>Te pedimos pasar puntual en tu horario asignado.</div>
      ${order.branch !== 'zakia' ? '<div>Tel. El Refugio: 442 645 3521</div>' : ''}
      <div style="margin-top: 4px;">¡Gracias por tu preferencia y Feliz Día de Reyes!</div>
    </div>
  </div>
</body>
</html>`;

  return runThermalPrint(html);
};
