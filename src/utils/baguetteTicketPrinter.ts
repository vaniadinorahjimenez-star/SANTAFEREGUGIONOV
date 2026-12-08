import { BakeryOrder, BranchId, Settings } from '../types';

export interface BaguetteFlavorTotal {
  flavor: string;
  quantity: number;
}

export interface BaguetteSlotProduction {
  hour: string;
  hourLabel: string;
  totalPieces: number;
  refugioPieces: number;
  zakiaPieces: number;
  ordersCount: number;
  flavors: BaguetteFlavorTotal[];
}

export interface BakerBaguetteTicketPayload {
  dateStr: string;
  dateFormatted: string;
  scopeLabel: string; // e.g. 'EL REFUGIO', 'ZAKIA', 'EL REFUGIO + ZAKIA'
  hourFilterLabel?: string; // e.g. '12:00 PM' or 'TODO EL DÍA'
  totalPieces: number;
  totalOrders: number;
  flavorTotals: BaguetteFlavorTotal[];
  slotBreakdown: BaguetteSlotProduction[];
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatHourLabel12(hour24: string): string {
  const [hStr, mStr = '00'] = (hour24 || '08:00').split(':');
  const h = parseInt(hStr, 10);
  if (isNaN(h)) return hour24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr.padStart(2, '0')} ${suffix}`;
}

export const BAGUETTE_UNIT_PRICE = 50;

export function getBranchDisplayName(branch?: BranchId): string {
  return branch === 'zakia' ? 'Zakia' : 'El Refugio';
}

export function formatBaguetteOrderNumber(num: number | undefined): string {
  const n = Math.max(1, Math.floor(Number(num) || 1));
  return String(n).padStart(5, '0');
}

function formatFriendlyDateTicket(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return dateStr || '';
  const days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const months = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
  ];
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  return `${days[dt.getDay()]} ${d} de ${months[m - 1]} ${y}`;
}

function printHtmlViaHiddenIframe(iframeId: string, htmlContent: string): boolean {
  try {
    let iframe = document.getElementById(iframeId) as HTMLIFrameElement | null;
    if (iframe) iframe.remove();

    iframe = document.createElement('iframe');
    iframe.id = iframeId;
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    iframe.style.zIndex = '-9999';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document || iframe.contentDocument;
    if (!doc) {
      window.print();
      return true;
    }

    doc.open();
    doc.write(htmlContent);
    doc.close();

    setTimeout(() => {
      try {
        iframe?.contentWindow?.focus();
        iframe?.contentWindow?.print();
        setTimeout(() => {
          try {
            iframe?.remove();
          } catch {
            // ignore cleanup errors
          }
        }, 2500);
      } catch {
        window.print();
      }
    }, 150);

    return true;
  } catch (err) {
    console.error('Error printing baguette ticket:', err);
    window.print();
    return false;
  }
}

/**
 * Imprime el ticket consolidado de producción de baguettes para los panaderos
 * (totales acumulados por sabor + desglose por horario de horneado).
 */
export function printBakerBaguetteTicket(
  payload: BakerBaguetteTicketPayload,
  settings: Settings
): boolean {
  const is58mm = settings.ticketPaperWidth === '58mm';
  const pageWidth = is58mm ? '58mm' : '80mm';
  const bodyWidth = is58mm ? '52mm' : '72mm';
  const baseFontSize = is58mm ? '11px' : '12px';
  const nowStr = new Date().toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  const flavorsHtml = payload.flavorTotals
    .map(
      f => `
      <div class="flavor-row">
        <span class="flavor-name">${escapeHtml(f.flavor)}</span>
        <span class="flavor-qty">${f.quantity}</span>
      </div>`
    )
    .join('');

  const slotsHtml = payload.slotBreakdown
    .map(slot => {
      const slotFlavors = slot.flavors
        .map(f => `${f.quantity} ${escapeHtml(f.flavor)}`)
        .join(' · ');
      const branchLine =
        slot.refugioPieces > 0 && slot.zakiaPieces > 0
          ? `<div class="slot-sub">Refugio: ${slot.refugioPieces} | Zakia: ${slot.zakiaPieces}</div>`
          : '';
      return `
        <div class="slot-block">
          <div class="slot-head">
            <span>${escapeHtml(slot.hourLabel)} (${slot.ordersCount} ped.)</span>
            <span>${slot.totalPieces} pzs</span>
          </div>
          <div class="slot-flavors">${slotFlavors}</div>
          ${branchLine}
        </div>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Ticket Panaderos - Baguettes ${escapeHtml(payload.dateStr)}</title>
  <style>
    @page { size: ${pageWidth} auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: ${bodyWidth};
      margin: 0 auto;
      padding: 6px 4px 14px;
      font-family: 'Courier New', Courier, monospace;
      color: #000;
      font-size: ${baseFontSize};
      line-height: 1.3;
    }
    .center { text-align: center; }
    .bold { font-weight: 900; }
    .divider { border-bottom: 2px dashed #000; margin: 6px 0; }
    .thin-divider { border-bottom: 1px dashed #000; margin: 5px 0; }
    .title { font-size: ${is58mm ? '13px' : '15px'}; font-weight: 900; letter-spacing: 0.4px; }
    .meta { font-size: 10.5px; margin-top: 2px; }
    .section-title {
      font-size: 11px;
      font-weight: 900;
      text-transform: uppercase;
      background: #000;
      color: #fff;
      padding: 3px 5px;
      text-align: center;
      margin: 6px 0 5px;
    }
    .flavor-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 3px 0;
      border-bottom: 1px dotted #666;
      font-size: ${is58mm ? '12px' : '13px'};
    }
    .flavor-name { font-weight: 700; padding-right: 6px; }
    .flavor-qty { font-weight: 900; font-size: ${is58mm ? '14px' : '15px'}; white-space: nowrap; }
    .grand-total {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      font-size: ${is58mm ? '14px' : '16px'};
      font-weight: 900;
      padding: 5px 0 2px;
    }
    .slot-block {
      padding: 4px 0;
      border-bottom: 1px dashed #666;
    }
    .slot-head {
      display: flex;
      justify-content: space-between;
      font-weight: 900;
      font-size: 11.5px;
    }
    .slot-flavors {
      font-size: 10.5px;
      margin-top: 2px;
    }
    .slot-sub {
      font-size: 10px;
      font-weight: 700;
      margin-top: 1px;
    }
  </style>
</head>
<body>
  <div class="center">
    <div class="bold" style="font-size: 13px;">${escapeHtml(settings.bakeryName || 'Panadería Santa Fé')}</div>
    <div class="title" style="margin-top: 3px;">PRODUCCIÓN BAGUETTES</div>
    <div class="meta bold">CENTRO: ${escapeHtml(payload.scopeLabel)}</div>
    <div class="meta">FECHA: ${escapeHtml(payload.dateFormatted)}</div>
    ${payload.hourFilterLabel ? `<div class="meta bold">HORARIO: ${escapeHtml(payload.hourFilterLabel)}</div>` : ''}
    <div class="meta">Impreso: ${escapeHtml(nowStr)} · ${payload.totalOrders} pedidos</div>
  </div>

  <div class="section-title">TOTAL A PRODUCIR POR SABOR</div>
  ${flavorsHtml || '<div class="center">Sin baguettes programadas</div>'}

  <div class="divider"></div>
  <div class="grand-total">
    <span>TOTAL BAGUETTES:</span>
    <span>${payload.totalPieces} pzs</span>
  </div>

  ${
    payload.slotBreakdown.length > 0
      ? `
    <div class="section-title">DESGLOSE POR HORARIO</div>
    ${slotsHtml}
  `
      : ''
  }

  <div class="divider"></div>
  <div class="center" style="font-size: 10px;">
    Hornos independientes · El Refugio: 140/hr · Zakia: 100/hr
  </div>
</body>
</html>`;

  return printHtmlViaHiddenIframe('baguette-baker-ticket-frame', html);
}

/**
 * Imprime el comprobante individual del cliente con su número de pedido (00001+),
 * horario de recolección, teléfono de Panadería El Refugio y mensaje de felices fiestas.
 */
export function printCustomerBaguetteTicket(
  order: BakeryOrder,
  settings: Settings
): boolean {
  const is58mm = settings.ticketPaperWidth === '58mm';
  const pageWidth = is58mm ? '58mm' : '80mm';
  const bodyWidth = is58mm ? '52mm' : '72mm';
  const orderNum = order.baguetteOrderNumber || 1;
  const orderNumFormatted = formatBaguetteOrderNumber(orderNum);
  const activeItems = (order.items || []).filter(it => (Number(it.quantity) || 0) > 0);
  const totalPieces = activeItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
  const totalAmount = activeItems.reduce((acc, it) => {
    const qty = Number(it.quantity) || 0;
    const unit = Number(it.unitPrice) > 0 ? Number(it.unitPrice) : BAGUETTE_UNIT_PRICE;
    return acc + qty * unit;
  }, 0);
  const branchLabel = getBranchDisplayName(order.branch);
  const hourLabel = formatHourLabel12(order.deliveryTime);
  const dateLabel = formatFriendlyDateTicket(order.deliveryDate);
  const refugioPhone = (settings.phone || '442 816 3291').trim();

  const itemsHtml = activeItems
    .map(it => {
      const qty = Number(it.quantity) || 0;
      const unit = Number(it.unitPrice) > 0 ? Number(it.unitPrice) : BAGUETTE_UNIT_PRICE;
      const lineTotal = qty * unit;
      return `
      <div class="row">
        <span>${qty}x ${escapeHtml(it.name)}</span>
        <span class="bold">$${lineTotal.toFixed(2)}</span>
      </div>`;
    })
    .join('');

  const paymentMethodLabel =
    order.paidMethod === 'tarjeta' || order.paidMethod === 'mercadopago'
      ? 'TARJETA'
      : order.paidMethod === 'transferencia'
        ? 'TRANSFERENCIA'
        : 'EFECTIVO';
  const isPaid = order.paymentStatus === 'pagado';
  const paymentBadgeHtml = isPaid
    ? `<div style="border:1.5px solid #000; padding:3px 4px; margin-top:5px; text-align:center; font-size:11px; font-weight:900;">
         *** PAGADO (${escapeHtml(paymentMethodLabel)}) ***
         ${order.paidReference ? `<div style="font-size:9.5px; font-weight:700;">Ref: ${escapeHtml(order.paidReference)}</div>` : ''}
       </div>`
    : `<div style="margin-top:4px; text-align:center; font-size:10.5px; font-weight:900;">
         PAGO PENDIENTE AL RECOGER
       </div>`;

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Pedido Baguettes #${orderNumFormatted}</title>
  <style>
    @page { size: ${pageWidth} auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: ${bodyWidth};
      margin: 0 auto;
      padding: 6px 4px 16px;
      font-family: 'Courier New', Courier, monospace;
      color: #000;
      font-size: ${is58mm ? '11px' : '12px'};
      line-height: 1.35;
    }
    .center { text-align: center; }
    .bold { font-weight: 900; }
    .divider { border-bottom: 2px dashed #000; margin: 6px 0; }
    .order-box {
      border: 2px solid #000;
      padding: 6px 5px;
      text-align: center;
      margin: 6px 0;
    }
    .order-num { font-size: ${is58mm ? '20px' : '22px'}; font-weight: 900; letter-spacing: 1px; margin: 2px 0; }
    .order-hour { font-size: ${is58mm ? '15px' : '17px'}; font-weight: 900; margin-top: 3px; }
    .order-date { font-size: 10.5px; font-weight: 700; margin-top: 2px; }
    .row { display: flex; justify-content: space-between; padding: 2.5px 0; border-bottom: 1px dotted #777; gap: 6px; }
    .pieces-row { display: flex; justify-content: space-between; font-size: 12px; font-weight: 900; padding-top: 5px; }
    .total { display: flex; justify-content: space-between; font-size: ${is58mm ? '16px' : '18px'}; font-weight: 900; padding-top: 4px; border-top: 2px solid #000; margin-top: 4px; }
    .reminder-box {
      border: 1.5px dashed #000;
      padding: 5px;
      margin-top: 6px;
      text-align: center;
      font-size: 10.5px;
      font-weight: 700;
    }
    .holidays {
      margin-top: 6px;
      text-align: center;
      font-size: 11px;
      font-weight: 900;
    }
  </style>
</head>
<body>
  <div class="center">
    <div class="bold" style="font-size: 13px;">${escapeHtml(settings.bakeryName || 'Panadería Santa Fé')}</div>
    <div style="font-size: 11px;">Sucursal: ${escapeHtml(branchLabel)}</div>
    <div class="bold" style="font-size: 11px; margin-top: 2px;">Tel. El Refugio: ${escapeHtml(refugioPhone)}</div>
  </div>

  <div class="order-box">
    <div style="font-size: 10px; font-weight: 700;">PEDIDO DE BAGUETTES</div>
    <div class="order-num">PEDIDO #${orderNumFormatted}</div>
    <div class="order-hour">HORA: ${escapeHtml(hourLabel)}</div>
    <div class="order-date">${escapeHtml(dateLabel)}</div>
  </div>

  <div><span class="bold">Cliente:</span> ${escapeHtml(order.customerName)}</div>
  ${order.customerPhone ? `<div><span class="bold">Tel. cliente:</span> ${escapeHtml(order.customerPhone)}</div>` : ''}

  <div class="divider"></div>
  <div style="font-size: 10px; text-align: right; margin-bottom: 2px;">($${BAGUETTE_UNIT_PRICE}.00 c/u)</div>
  ${itemsHtml}
  <div class="pieces-row">
    <span>TOTAL PIEZAS:</span>
    <span>${totalPieces} pzs</span>
  </div>
  <div class="total">
    <span>TOTAL:</span>
    <span>$${totalAmount.toFixed(2)}</span>
  </div>
  ${paymentBadgeHtml}
  ${
    order.notes
      ? `<div class="divider"></div><div style="font-size: 10.5px;"><span class="bold">Nota:</span> ${escapeHtml(order.notes)}</div>`
      : ''
  }

  <div class="reminder-box">
    Por favor, pase a recoger su pedido a tiempo en el horario indicado.
    <div style="font-weight: 700; margin-top: 3px;">Presente su #${orderNumFormatted} al recoger.</div>
  </div>

  <div class="holidays">
    ¡Gracias por su preferencia y felices fiestas!
  </div>
</body>
</html>`;

  return printHtmlViaHiddenIframe('baguette-customer-ticket-frame', html);
}

/**
 * Construye texto limpio para enviar el resumen de producción a panaderos por WhatsApp o portapapeles.
 */
export function buildBakerBaguetteText(payload: BakerBaguetteTicketPayload): string {
  const lines: string[] = [
    `*PRODUCCIÓN DE BAGUETTES - PANADERÍA SANTA FÉ*`,
    `Centro: ${payload.scopeLabel}`,
    `Fecha: ${payload.dateFormatted}`,
    payload.hourFilterLabel ? `Horario: ${payload.hourFilterLabel}` : '',
    `Pedidos: ${payload.totalOrders} | Total: ${payload.totalPieces} baguettes`,
    `--------------------------------`,
    `*TOTAL POR SABOR:*`,
    ...payload.flavorTotals.map(f => `• ${f.flavor}: ${f.quantity} pzs`),
  ].filter(Boolean);

  if (payload.slotBreakdown.length > 0) {
    lines.push(`--------------------------------`);
    lines.push(`*POR HORARIO DE ENTREGA:*`);
    payload.slotBreakdown.forEach(slot => {
      const fStr = slot.flavors.map(f => `${f.quantity} ${f.flavor}`).join(', ');
      lines.push(`• ${slot.hourLabel} (${slot.totalPieces} pzs): ${fStr}`);
    });
  }

  return lines.join('\n');
}
