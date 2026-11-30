import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { freightZone, shippingForOrder } from '@/lib/shipping';
import { checkPartsAddress, partsCanShipTo } from '@/lib/destinations';
import { printfulShippingUsd } from '@/lib/printful';

// The checkout page calls this when the customer finishes typing their address.
// It prices shipping from what's in the Stripe session (never from the browser)
// and puts the address and the one shipping option on the session.
//
// POST { sessionId, shipping: { name, address: { line1, line2, city, state, postal_code, country } } }
// -> { ok: true, label, amount } or { error }

type Addr = { line1?: string | null; line2?: string | null; city?: string | null; state?: string | null; postal_code?: string | null; country?: string | null };

export async function POST(req: Request) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return NextResponse.json({ error: 'Checkout isn’t set up yet.' }, { status: 503 });

  let body: { sessionId?: string; shipping?: { name?: string; address?: Addr } };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'That address could not be read.' }, { status: 400 });
  }
  const id = body.sessionId || '';
  const a = body.shipping?.address || {};
  const name = (body.shipping?.name || '').trim();
  const country = (a.country || '').toUpperCase();
  if (!/^cs_(test|live)_/.test(id)) return NextResponse.json({ error: 'Checkout expired. Go back to your cart and try again.' }, { status: 400 });
  if (!name || !a.line1 || !country) return NextResponse.json({ error: 'Enter your full name and address.' }, { status: 400 });

  const stripe = new Stripe(key);
  try {
    const session = await stripe.checkout.sessions.retrieve(id);
    if (session.status !== 'open') return NextResponse.json({ error: 'This checkout is already finished or expired. Go back to your cart to start again.' }, { status: 409 });
    const items = await stripe.checkout.sessions.listLineItems(id, { limit: 100, expand: ['data.price.product'] });

    const parts: { freight: boolean; long: boolean; qty: number; goldenStar: boolean }[] = [];
    const printed: { syncVariantId?: number; qty: number; unit: number }[] = [];
    let mailer = 0;
    for (const li of items.data) {
      const m = (li.price?.product as Stripe.Product | undefined)?.metadata || {};
      const qty = li.quantity ?? 1;
      if (m.kind === 'printed') printed.push({ syncVariantId: Number(m.printful_sync_variant_id) || undefined, qty, unit: (li.price?.unit_amount ?? 0) / 100 });
      else if (m.kind === 'mailer') mailer++;
      else parts.push({ freight: m.freight === 'yes', long: m.long === 'yes', qty, goldenStar: m.supplier !== 'mcintyre' });
    }

    // Parts: the ZIP code decides where it's really going, so a wrong pick in the
    // State box can't send a panel to Alaska at the Kansas freight price.
    let zoneState = a.state;
    if (parts.length) {
      if (!partsCanShipTo(country, a.state)) {
        return NextResponse.json({ error: 'Parts and panels ship only to the 48 contiguous states and Washington, DC (not Alaska, Hawaii, APO/FPO or US territories).' }, { status: 400 });
      }
      const where = checkPartsAddress(a.state, a.postal_code);
      if ('error' in where) return NextResponse.json({ error: where.error }, { status: 400 });
      // A ZIP code that crosses a state line: freight is priced for the dearer of the two.
      zoneState = where.states.reduce((best, s) => ((freightZone(s)?.usd ?? 0) > (freightZone(best)?.usd ?? 0) ? s : best), where.states[0]);
    }
    const printedUsd = printed.length ? await printfulShippingUsd(printed, { country, state: a.state, city: a.city, zip: a.postal_code, line1: a.line1 }) : null;
    const ship = shippingForOrder({ parts, mailerMerch: mailer, printedMerch: printed.length, printedUsd, country, state: zoneState });
    if ('error' in ship) return NextResponse.json({ error: ship.error }, { status: 400 });

    await stripe.checkout.sessions.update(id, {
      collected_information: {
        shipping_details: {
          name,
          address: {
            line1: a.line1,
            ...(a.line2 ? { line2: a.line2 } : {}),
            city: a.city || '',
            state: a.state || '',
            postal_code: a.postal_code || '',
            country,
          },
        },
      },
      shipping_options: [
        {
          shipping_rate_data: {
            display_name: ship.label.slice(0, 100),
            type: 'fixed_amount',
            fixed_amount: { amount: Math.round(ship.amount * 100), currency: 'usd' },
            // Some states (Kansas among them) tax shipping. Stripe Tax decides per state.
            ...(process.env.STRIPE_TAX === 'on' ? { tax_behavior: 'exclusive' as const, tax_code: 'txcd_92010001' } : {}),
          },
        },
      ],
      metadata: { shipping: ship.lines.map((s) => `${s.label} $${s.amount}`).join(', ').slice(0, 500), printful_rate: printed.length ? (printedUsd == null ? 'flat fallback' : 'live') : '' },
    });
    return NextResponse.json({ ok: true, label: ship.label, amount: ship.amount });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('Checkout shipping failed:', msg);
    return NextResponse.json({ error: 'We couldn’t work out shipping for that address. Check it and try again, or send us a message.' }, { status: 502 });
  }
}
