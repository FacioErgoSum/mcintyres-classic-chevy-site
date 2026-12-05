import type { Order, OrderLine } from './orders';
import { orderNumber } from './order-number';

// Golden Star's website checkout keeps rejecting our addresses, so Nick asked
// (Nov 24 2026) for orders by email instead: name, ship-to address, phone,
// part numbers with quantities, and a PO number. Golden Star charges the card
// on file. This writes that email so it only needs a look and a Send.
//
// Change who it goes to in Netlify: GOLDEN_STAR_ORDER_EMAIL (default Nick),
// GOLDEN_STAR_ORDER_CC (default Dad's g3chevyparts), GOLDEN_STAR_ORDER_FROM
// (the Gmail account the Gmail button opens, default macgeoffrey123).

export const GS_TO = () => process.env.GOLDEN_STAR_ORDER_EMAIL || 'nicholas@goldenstarauto.com';
export const GS_CC = () => process.env.GOLDEN_STAR_ORDER_CC ?? 'g3chevyparts@gmail.com';
export const GS_FROM = () => process.env.GOLDEN_STAR_ORDER_FROM || 'macgeoffrey123@gmail.com';
const SIGNATURE = 'Geoff M.\nMcIntyre’s Classic Chevy';

/** +19138509669 → (913) 850-9669; anything else is left as given. */
export function prettyPhone(p: string | undefined): string {
  const d = (p || '').replace(/\D/g, '');
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : p || 'not given';
}

export type SupplierEmail = { to: string; cc: string; subject: string; body: string; gmailUrl: string; mailtoUrl: string };

export function goldenStarLines(order: Order): OrderLine[] {
  return order.lines.filter((l) => l.kind === 'part' && l.supplier === 'golden_star');
}

/** The order email for Golden Star, or null when nothing in the order comes from them. */
/** `payment` replaces the "charge the card on file" line, e.g. to use another card for one order. */
export function goldenStarEmail(order: Order, opts: { payment?: string } = {}): SupplierEmail | null {
  const lines = goldenStarLines(order);
  if (!lines.length) return null;
  const a = order.shipTo.address;
  const po = orderNumber(order.id);
  const freight = lines.some((l) => l.freight);

  const body = [
    'Hi Nick,',
    '',
    `Here’s a new drop-ship order${freight ? ' (it has a freight part, so it’ll go by truck)' : ''}.${opts.payment ? '' : ' Please charge it to the card on file.'}`,
    ...(opts.payment ? ['', opts.payment] : []),
    '',
    `PO number: ${po}`,
    '',
    'Ship to:',
    order.shipTo.name,
    a.line1,
    ...(a.line2 ? [a.line2] : []),
    `${a.city}, ${a.state} ${a.zip}`,
    `Phone: ${prettyPhone(order.customer.phone)}`,
    '',
    'Parts:',
    ...lines.map((l) => `${l.qty} x ${l.partNumber || 'NO PART #'} – ${l.name.replace(/[’']/g, "'")}`),
    '',
    'Please send the tracking number when it ships. Thanks!',
    '',
    SIGNATURE,
  ].join('\n');

  const subject = `Drop-ship order, PO ${po}: ${order.shipTo.name}, ${a.city}, ${a.state}`;
  const to = GS_TO();
  const cc = GS_CC();
  const q = (o: Record<string, string>) =>
    Object.entries(o)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&');
  return {
    to,
    cc,
    subject,
    body,
    gmailUrl: `https://mail.google.com/mail/?${q({ authuser: GS_FROM(), view: 'cm', fs: '1', to, cc, su: subject, body })}`,
    mailtoUrl: `mailto:${to}?${q({ cc, subject, body })}`,
  };
}
