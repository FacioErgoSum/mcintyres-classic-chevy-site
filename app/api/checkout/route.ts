import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getPart } from '@/lib/catalog';
import { getMerchLine, merchImageFor } from '@/lib/merch';
import { currentUser, supabaseServer } from '@/lib/supabase/server';
import { stillForSale } from '@/lib/reserved';
import { MERCH_COUNTRIES } from '@/lib/destinations';

// Starts a Stripe checkout for the checkout page on this site (Stripe's address
// and card fields, ui_mode 'elements'). Prices always come from the catalog on the
// server, never from the browser. Shipping is added once the customer types their
// address: see app/api/checkout/shipping.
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

  let body: { items?: { handle: string; qty: number }[] };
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
        long: part.long ? 'yes' : 'no',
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

  // Parts only go to the lower 48 + DC: the US here, and the shipping step turns
  // away Alaska, Hawaii, APO/FPO and territories. Merch can go anywhere.
  const hasParts = lines.some((l) => l.group === 'part');
  type Country = Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry;
  const countries = (hasParts ? ['US'] : ['US', ...MERCH_COUNTRIES.filter((c) => c !== 'US')]) as Country[];

  // Sales tax: Stripe Tax works it out from the shipping address, but only in
  // states registered under Tax > Registrations in the Stripe dashboard.
  const taxOn = process.env.STRIPE_TAX === 'on';
  if (!taxOn) console.warn('Checkout: STRIPE_TAX is not "on", so no sales tax is being charged.');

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
          ...(taxOn ? { tax_behavior: 'exclusive' as const } : {}),
          product_data: {
            name: l.name,
            description: l.description,
            images: l.image ? [l.image] : [],
            metadata: l.meta,
          },
        },
      })),
      ui_mode: 'elements',
      shipping_address_collection: { allowed_countries: countries },
      // Shipping is priced on our server from the address (freight zones, Printful).
      permissions: { update_shipping_details: 'server_only' },
      phone_number_collection: { enabled: true }, // freight carriers call before delivery
      ...(taxOn ? { automatic_tax: { enabled: true } } : {}),
      return_url: `${site}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    });
  } catch (err) {
    // Shows up in the terminal running the site, and in the cart page's red box.
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Stripe checkout failed:', msg);
    return NextResponse.json({ error: `Checkout couldn’t start: ${msg}` }, { status: 502 });
  }

  // Signed-in customers get the address from their last order filled in.
  // (Every paid order already keeps its address in the orders table.)
  let saved: { name: string; phone: string; address: Record<string, string> } | null = null;
  if (user) {
    try {
      const { data } = await (await supabaseServer())
        .from('orders')
        .select('customer_name, phone, ship_to')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const a = data?.ship_to?.address;
      if (a?.line1) {
        saved = {
          name: data!.ship_to.name || data!.customer_name || '',
          phone: data!.phone || '',
          address: { line1: a.line1, line2: a.line2 || '', city: a.city || '', state: a.state || '', postal_code: a.zip || '', country: a.country || 'US' },
        };
      }
    } catch (e) {
      console.error('Checkout: could not read the saved address:', e instanceof Error ? e.message : e);
    }
  }

  // parts: the page leaves Alaska and Hawaii out of the State list.
  return NextResponse.json({ clientSecret: session.client_secret, tax: taxOn, countries, parts: hasParts, saved });
}
