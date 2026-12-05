import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { orderFromSession, sendToPrintful } from '@/lib/orders';
import { orderEmail, sendOrderEmail } from '@/lib/order-email';
import { saveOrder } from '@/lib/order-store';
import { stillForSale } from '@/lib/reserved';
import { shippingForOrder } from '@/lib/shipping';
import { partsCanShipTo } from '@/lib/destinations';
import { orderNumber } from '@/lib/order-email';

// Stripe calls this right after a customer pays.
// 1. Printed merch goes to Printful.
// 2. You get an email with the ship-to address, a ready-to-send order email for
//    Nick at Golden Star, and what ships from Scranton.
// 3. The order is saved with its costs and Stripe's fee for /admin/orders.
//
// Setup: Stripe Dashboard → Developers → Webhooks → Add endpoint
//   URL: https://<your site>/api/stripe-webhook
//   Event: checkout.session.completed
// Then put its signing secret (whsec_…) in Netlify as STRIPE_WEBHOOK_SECRET.

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const key = process.env.STRIPE_SECRET_KEY;
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!key || !secret) {
    console.error('Stripe webhook: STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET is missing');
    return NextResponse.json({ error: 'not configured' }, { status: 500 });
  }
  const stripe = new Stripe(key);

  // The signature proves the message really came from Stripe.
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await req.text(), req.headers.get('stripe-signature') || '', secret);
  } catch (e) {
    console.error('Stripe webhook: bad signature', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'bad signature' }, { status: 400 });
  }

  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') {
    return NextResponse.json({ ignored: event.type });
  }
  const session = event.data.object as Stripe.Checkout.Session;
  if (session.payment_status !== 'paid') return NextResponse.json({ waiting: session.payment_status });

  try {
    const order = await orderFromSession(stripe, session.id);

    // Parts only go to the lower 48 + DC. Stripe can't block states, so a parts
    // order to Alaska, Hawaii, APO/FPO or a territory is refunded here, before
    // anything is ordered from Golden Star or Printful.
    const a = order.shipTo.address;
    if (order.lines.some((l) => l.kind === 'part') && !partsCanShipTo(a.country, a.state)) {
      return await refundUnshippable(stripe, order);
    }
    // Two customers can pay for the last few of a part at nearly the same time.
    // Check again now, and warn in the email before anything is ordered.
    const gsParts = order.lines.filter((l) => l.kind === 'part' && l.supplier === 'golden_star' && l.handle);
    const left = await stillForSale(gsParts.map((l) => l.handle!), { live: order.live, exceptOrder: order.id });
    const stockWarnings = gsParts
      .filter((l) => left.has(l.handle!) && l.qty > left.get(l.handle!)!)
      .map((l) => `${l.name}${l.partNumber ? ` (${l.partNumber})` : ''}: ordered ${l.qty}, but only ${left.get(l.handle!)} looked available. Check Golden Star has them before ordering, and refund the customer in Stripe if not.`);
    // Shipping is priced on our server from the address. If a checkout somehow got
    // paid without it (or for less), say so before anything is ordered.
    const partLines = order.lines.filter((l) => l.kind === 'part');
    if (partLines.length) {
      const expected = shippingForOrder({
        parts: partLines.map((l) => ({ freight: !!l.freight, long: !!l.long, qty: l.qty, goldenStar: l.supplier !== 'mcintyre' })),
        mailerMerch: 0,
        printedMerch: 0,
        country: a.country,
        state: a.state,
      });
      if (!('error' in expected) && order.totals.shipping + 0.01 < expected.amount) {
        stockWarnings.push(`Shipping: the customer paid $${order.totals.shipping.toFixed(2)}, but parts to ${a.state || a.country} should be at least $${expected.amount.toFixed(2)} (${expected.label}). Check before ordering.`);
      }
    }
    order.stripeFee = await stripeFee(stripe, order.paymentIntent);
    await saveOrder(order); // for the customer's account page and /admin/orders; never blocks the email
    const printful = await sendToPrintful(order);
    await sendOrderEmail(orderEmail(order, printful, stockWarnings));
    console.log(`Order ${order.id}: emailed; Printful ${printful.status}`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    // A 500 makes Stripe try again later (Printful ignores the repeat).
    console.error('Stripe webhook: order handling failed', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'order handling failed' }, { status: 500 });
  }
}

/** Stripe's fee on this payment, in dollars, or undefined if Stripe hasn't settled it yet. */
async function stripeFee(stripe: Stripe, paymentIntent: string | undefined): Promise<number | undefined> {
  if (!paymentIntent) return undefined;
  try {
    const pi = await stripe.paymentIntents.retrieve(paymentIntent, { expand: ['latest_charge.balance_transaction'] });
    const charge = pi.latest_charge;
    const bt = charge && typeof charge !== 'string' ? charge.balance_transaction : null;
    return bt && typeof bt !== 'string' ? bt.fee / 100 : undefined;
  } catch (e) {
    console.warn('Stripe fee lookup failed:', e instanceof Error ? e.message : e);
    return undefined;
  }
}

async function refundUnshippable(stripe: Stripe, order: Awaited<ReturnType<typeof orderFromSession>>) {
  const a = order.shipTo.address;
  const where = `${a.city}, ${a.state} ${a.zip}${a.country !== 'US' ? `, ${a.country}` : ''}`;
  if (order.paymentIntent) {
    // The idempotency key makes a repeated webhook a no-op instead of a second refund.
    await stripe.refunds.create({ payment_intent: order.paymentIntent, reason: 'requested_by_customer', metadata: { why: 'parts can’t ship to this address' } }, { idempotencyKey: `no-ship-${order.id}` });
  }
  const num = orderNumber(order.id);
  const esc = (t: string | undefined) => (t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const lines = order.lines.map((l) => `${l.qty} × ${l.name}`).join('\n');
  console.log(`Order ${order.id}: refunded, parts can't ship to ${where}`);
  // Tell the shop, then the customer. A failed email never undoes the refund.
  await sendOrderEmail({
    subject: `Refunded order ${num}: parts can’t ship to ${a.state || a.country}`,
    text: `Order ${num} from ${order.customer.name} <${order.customer.email}> was refunded automatically ($${order.totals.total.toFixed(2)}), because it had parts going to ${where}. Parts only ship to the 48 contiguous states and DC.\n\n${lines}\n\nNothing was ordered from Golden Star or Printful.`,
    html: `<p>Order <strong>${num}</strong> from ${esc(order.customer.name)} &lt;${esc(order.customer.email)}&gt; was <strong>refunded automatically</strong> ($${order.totals.total.toFixed(2)}), because it had parts going to ${esc(where)}. Parts only ship to the 48 contiguous states and DC.</p><pre>${esc(lines)}</pre><p>Nothing was ordered from Golden Star or Printful.</p>`,
  }).catch((e) => console.error('Refund email to the shop failed:', e instanceof Error ? e.message : e));
  if (order.customer.email) {
    const msg = `Hi ${order.customer.name.split(' ')[0] || 'there'},\n\nThanks for your order (${num}). We're sorry: we can only ship parts to the 48 contiguous states and Washington, DC, and this order was going to ${where}. We've refunded your full payment of $${order.totals.total.toFixed(2)}; it should show on your card in 5 to 10 days.\n\nIf you'd like, reply to this email and we'll see whether we can quote shipping to you another way.\n\nMcIntyre's Classic Chevy`;
    await sendOrderEmail({
      to: order.customer.email,
      replyTo: (process.env.ORDER_EMAIL_TO || '').split(',')[0]?.trim() || undefined,
      subject: `Your McIntyre’s order ${num} was refunded`,
      text: msg,
      html: msg.split('\n\n').map((p) => `<p>${esc(p)}</p>`).join(''),
    }).catch((e) => console.error('Refund email to the customer failed:', e instanceof Error ? e.message : e));
  }
  return NextResponse.json({ refunded: true });
}
