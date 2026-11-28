import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getPart } from '@/lib/catalog';
import { shippingForOrder } from '@/lib/shipping';
import { getMerchLine, merchImageFor } from '@/lib/merch';
import { currentUser } from '@/lib/supabase/server';
import { stillForSale } from '@/lib/reserved';
import { RETURN_DAYS } from '@/lib/policy';
import { MERCH_COUNTRIES, type Region } from '@/lib/destinations';

// Builds a Stripe Checkout page. Prices always come from the catalog on the
// server, never from the browser.
export async function POST(req: Request) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    console.error('Stripe checkout failed: STRIPE_SECRET_KEY is missing from .env.local (restart the site after adding it)');
    return NextResponse.json({ error: 'Online checkout isn’t set up yet: the Stripe key is missing. Please send us a message instead.' }, { status: 503 });
  }
  if (!/^sk_(test|live)_/.test(key)) {
    console.error('Stripe checkout failed: STRIPE_SECRET_KEY should start with sk_test_ or sk_live_ (the publishable pk_ key will not work here)');
    return NextResponse.json({ error: 'Checkout isn’t set up correctly: use the Stripe secret key (sk_test_…), not the publishable key.' }, { status: 503 });
  }

  let body: { items?: { handle: string; qty: number }[]; destination?: { region?: Region; country?: string } };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Your cart could not be read.' }, { status: 400 });
  }
  // The same part twice counts as one line, so two lines can't add up past the stock limit.
  const merged = new Map<string, number>();
  for (const i of body.items || []) {
    if (!i || typeof i.handle !== 'string' || !Number.isInteger(i.qty) || i.qty <= 0 || i.qty > 50) continue;
    merged.set(i.handle, (merged.get(i.handle) || 0) + i.qty);
  }
  const items = [...merged].map(([handle, qty]) => ({ handle, qty })).slice(0, 40);
  if (items.some((i) => i.qty > 50)) return NextResponse.json({ error: 'That’s more than we can sell in one order. Please send us a message for a bulk order.' }, { status: 400 });
  if (!items.length) return NextResponse.json({ error: 'Your cart is empty.' }, { status: 400 });

  // Every line carries what the order email needs (in Stripe's metadata), so
  // the email and the Golden Star / Printful orders never depend on the browser.
  type Line = {
    qty: number;
    name: string;
    price: number;
    image?: string;
    description?: string;
    meta: Record<string, string>;
    freight: boolean;
    goldenStar?: boolean;
    group: 'part' | 'mailer' | 'printed';
  };
  const lines: Line[] = [];
  // The site's address; tolerate it being set without https:// or with a trailing slash.
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || '').trim();
  const site = raw ? (/^https?:\/\//.test(raw) ? raw : `https://${raw}`).replace(/\/+$/, '') : new URL(req.url).origin;
  const abs = (u?: string) => (!u ? undefined : u.startsWith('/') ? site + u : u);

  for (const i of items) {
    if (i.handle.startsWith('merch:')) {
      const m = await getMerchLine(i.handle);
      if (!m) return NextResponse.json({ error: 'An item in your cart is no longer for sale. Remove it and try again.' }, { status: 400 });
      if (m.item.fulfillment === 'printed' && !m.option?.printful_sync_variant_id && m.item.options.length) {
        console.error(`Merch ${i.handle} has no Printful sync variant id; the order will need to be placed by hand.`);
      }
      lines.push({
        qty: i.qty,
        name: m.name,
        price: m.price,
        image: abs(merchImageFor(m.item, m.option)),
        meta: {
          kind: m.item.fulfillment,
          key: m.key,
          printful_sync_variant_id: String(m.option?.printful_sync_variant_id ?? ''),
        },
        freight: false,
        group: m.item.fulfillment,
      });
      continue;
    }
    const part = await getPart(i.handle);
    if (!part) return NextResponse.json({ error: 'A part in your cart is no longer for sale. Remove it and try again.' }, { status: 400 });
    if (part.quoteOnly) return NextResponse.json({ error: `${part.name} ships by special freight, so we quote it by hand. Remove it from your cart and send us a message for a quote.` }, { status: 409 });
    if (part.stock.maxQty === 0) return NextResponse.json({ error: `${part.name} is out of stock right now. Remove it and try again.` }, { status: 409 });
    if (i.qty > part.stock.maxQty) return NextResponse.json({ error: `We can only promise ${part.stock.maxQty} of ${part.name} right now. Lower the number and try again.` }, { status: 409 });
    lines.push({
      qty: i.qty,
      name: part.name,
      price: part.price,
      image: abs(part.images[0]?.original),
      description: part.partNumber ? `Part number ${part.partNumber}` : undefined,
      meta: {
        kind: 'part',
        handle: part.handle,
        supplier: part.mcintyreMade ? 'mcintyre' : 'golden_star',
        stock: part.stock.status === 'in' ? String(part.stock.qty) : part.stock.status,
        part_number: part.partNumber ?? '',
        freight: part.freight ? 'yes' : 'no',
      },
      freight: part.freight,
      goldenStar: !part.mcintyreMade,
      group: 'part',
    });
  }

  // Count what's been sold here since Golden Star's stock was last read.
  const left = await stillForSale(
    lines.filter((l) => l.group === 'part' && l.goldenStar).map((l) => l.meta.handle),
    { live: key.startsWith('sk_live_') },
  );
  for (const l of lines) {
    const n = l.group === 'part' ? left.get(l.meta.handle) : undefined;
    if (n === undefined || l.qty <= n) continue;
    return NextResponse.json(
      { error: n === 0 ? `${l.name} just sold out. Remove it and try again.` : `We can only promise ${n} of ${l.name} right now. Lower the number and try again.` },
      { status: 409 },
    );
  }

  // Where it's going (chosen in the cart). Parts: lower 48 + DC only, and the
  // webhook refunds a parts order that still ends up with another address.
  const hasParts = lines.some((l) => l.group === 'part');
  const region: Region = body.destination?.region === 'intl' || body.destination?.region === 'us-other' ? body.destination.region : 'us48';
  const country = region === 'intl' ? String(body.destination?.country || '').toUpperCase() : 'US';
  if (hasParts && region !== 'us48') {
    return NextResponse.json({ error: 'Parts and panels ship only to the 48 contiguous states and DC. Remove the parts to buy merch, or send us a message.' }, { status: 400 });
  }
  if (region === 'intl' && !MERCH_COUNTRIES.includes(country)) {
    return NextResponse.json({ error: 'Choose the country your order is going to.' }, { status: 400 });
  }
  type Country = Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry;

  const ship = shippingForOrder({
    parts: lines.filter((l) => l.group === 'part').map((l) => ({ freight: l.freight, qty: l.qty, goldenStar: !!l.goldenStar })),
    mailerMerch: lines.filter((l) => l.group === 'mailer').length,
    printedMerch: lines.filter((l) => l.group === 'printed').length,
    international: region === 'intl',
  });
  const stripe = new Stripe(key);
  // Signed-in customers get the order in their account; guests check out as before.
  const user = await currentUser().catch(() => null);

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      ...(user ? { client_reference_id: user.id, ...(user.email ? { customer_email: user.email } : {}) } : {}),
      line_items: lines.map((l) => ({
        quantity: l.qty,
        price_data: {
          currency: 'usd',
          unit_amount: Math.round(l.price * 100),
          product_data: {
            name: l.name,
            description: l.description,
            images: l.image ? [l.image] : [],
            metadata: l.meta,
          },
        },
      })),
      // Stripe can't limit states, only countries: the cart and the webhook handle AK/HI/APO for parts.
      shipping_address_collection: { allowed_countries: [country as Country] },
      shipping_options: [
        { shipping_rate_data: { display_name: ship.label.slice(0, 100), type: 'fixed_amount', fixed_amount: { amount: Math.round(ship.amount * 100), currency: 'usd' } } },
      ],
      phone_number_collection: { enabled: true }, // freight carriers call before delivery
      custom_text: {
        ...(hasParts ? { shipping_address: { message: 'Parts ship only to the 48 contiguous states and DC (no Alaska, Hawaii or APO/FPO). Orders to other addresses are refunded.' } } : {}),
        submit: { message: `Freight: please check every box before you sign for it. Returns within ${RETURN_DAYS} days of ordering. Full policy: ${site}/shipping-returns` },
      },
      ...(process.env.STRIPE_TAX === 'on' ? { automatic_tax: { enabled: true } } : {}),
      metadata: { shipping: ship.lines.map((s) => `${s.label} $${s.amount}`).join(', '), destination: region === 'intl' ? country : region },
      success_url: `${site}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/checkout/cancelled`,
    });
  } catch (err) {
    // Shows up in the terminal running the site, and in the cart page's red box.
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Stripe checkout failed:', msg);
    return NextResponse.json({ error: `Checkout couldn’t start: ${msg}` }, { status: 502 });
  }

  return NextResponse.json({ url: session.url });
}
