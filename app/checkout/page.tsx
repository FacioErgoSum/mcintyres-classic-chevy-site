'use client';
// Checkout on our own page: Stripe's address and card fields (Checkout Elements).
// Shipping depends on the address (freight zones, Printful's live rate), so when
// the address is complete we ask our server to price it (app/api/checkout/shipping)
// and Stripe's summary updates. Prices and shipping are always set on the server.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { loadStripe, type Appearance, type StripeAddressElementChangeEvent } from '@stripe/stripe-js';
import { CheckoutElementsProvider, PaymentElement, ShippingAddressElement, useCheckoutElements } from '@stripe/react-stripe-js/checkout';
import { cartLines } from '@/lib/cart';

const pk = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = pk ? loadStripe(pk) : null;
const taxOn = process.env.NEXT_PUBLIC_STRIPE_TAX === 'on';

const appearance: Appearance = {
  theme: 'stripe',
  variables: {
    colorPrimary: '#1D582E',
    colorText: '#1D1F22',
    colorDanger: '#A81E2A',
    fontFamily: 'system-ui, sans-serif',
    fontSizeBase: '18px',
    borderRadius: '8px',
  },
};

export default function CheckoutPage() {
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [empty, setEmpty] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // React runs effects twice in development
    started.current = true;
    const items = cartLines().map((l) => ({ handle: l.handle, qty: l.qty }));
    if (!items.length) return setEmpty(true);
    if (!stripePromise) {
      console.error('Checkout: NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing from .env.local (restart the site after adding it)');
      return setError('Online checkout isn’t set up yet. Please send us a message instead.');
    }
    fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok || !d.clientSecret) throw new Error(d.error || 'Checkout is not available right now.');
        setSecret(d.clientSecret);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Checkout is not available right now.'));
  }, []);

  if (empty) {
    return (
      <div className="space-y-6">
        <h1>Your cart is empty</h1>
        <Link href="/planner" className="btn-main">Find parts for my car</Link>
      </div>
    );
  }
  return (
    <div className="space-y-8">
      <Link href="/cart" className="text-lg">Back to your cart</Link>
      <h1>Checkout</h1>
      {error ? (
        <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-4 text-lg max-w-xl">
          {error} <Link href="/cart">Back to your cart</Link>
        </p>
      ) : !secret ? (
        <p className="text-lg">Opening secure checkout…</p>
      ) : (
        <CheckoutElementsProvider stripe={stripePromise} options={{ clientSecret: secret, elementsOptions: { appearance } }}>
          <Pay />
        </CheckoutElementsProvider>
      )}
    </div>
  );
}

function Pay() {
  const state = useCheckoutElements();
  const [email, setEmail] = useState('');
  const [shipError, setShipError] = useState('');
  const [quoting, setQuoting] = useState(false);
  // True while the address on screen isn't the one shipping was priced for
  // (being edited, or waiting to be priced). Paying then would charge the old
  // shipping and ship to the old address, so the Pay button waits.
  const [stale, setStale] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');
  const phone = useRef('');
  const lastAddress = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0); // only the newest address's answer counts

  if (state.type === 'loading') return <p className="text-lg">Opening secure checkout…</p>;
  if (state.type === 'error') return <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-4 text-lg max-w-xl">{state.error.message}</p>;
  const c = state.checkout;

  // Price shipping once the address is complete (and again if it changes).
  function onAddress(e: StripeAddressElementChangeEvent) {
    phone.current = e.value.phone || '';
    if (timer.current) clearTimeout(timer.current);
    const mine = ++seq.current;
    const shipping = { name: e.value.name, address: e.value.address };
    const key = JSON.stringify(shipping);
    if (key === lastAddress.current) {
      setStale(false);
      return setQuoting(false);
    }
    setStale(true);
    if (!e.complete) return setQuoting(false);
    setQuoting(true);
    timer.current = setTimeout(async () => {
      lastAddress.current = key;
      setShipError('');
      setQuoting(true);
      try {
        const r = await c.runServerUpdate(async () => {
          const res = await fetch('/api/checkout/shipping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: c.id, shipping }) });
          const d = await res.json();
          if (!res.ok || d.error) throw new Error(d.error || 'We couldn’t work out shipping for that address.');
          return d;
        });
        if (r.type === 'error') throw new Error(r.error.message);
        if (mine === seq.current) setStale(false);
      } catch (err) {
        if (mine !== seq.current) return; // a newer address is already being priced
        lastAddress.current = '';
        setShipError(err instanceof Error ? err.message : 'We couldn’t work out shipping for that address.');
      }
      if (mine === seq.current) setQuoting(false);
    }, 500);
  }

  async function pay() {
    setPayError('');
    setPaying(true);
    try {
      if (!c.email) {
        const r = await c.updateEmail(email.trim());
        if (r.type === 'error') throw new Error(r.error.message);
      }
      // On success Stripe goes on to /checkout/success.
      const r = await c.confirm({ phoneNumber: phone.current || undefined });
      if (r.type === 'error') throw new Error(r.error.message);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Payment didn’t go through. Please try again.');
      setPaying(false);
    }
  }

  // Our shipping name reads "Ground shipping" or, with merch, "Ground shipping $41 + Printed merch shipping $6".
  const shipParts = (c.shipping?.shippingOption.displayName || '').split(' + ').map((p) => p.match(/^(.*) (\$[\d.,]+)$/)).filter(Boolean) as RegExpMatchArray[];
  const ready = !!c.shipping && !quoting && !shipError && !stale;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_24rem] lg:items-start">
      <aside className="space-y-3 rounded-xl border-[3px] border-onyx/15 p-5 lg:order-2" aria-label="Order summary">
        <h2 className="text-xl">Your order</h2>
        <ul className="space-y-2 text-lg">
          {c.lineItems.map((li) => (
            <li key={li.id} className="flex justify-between gap-4">
              <span>{li.name}{li.quantity > 1 && ` × ${li.quantity}`}</span>
              <span>{li.total.amount}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 text-lg border-t-[3px] border-onyx/15 pt-3">
          <div className="flex justify-between gap-4"><dt>Subtotal</dt><dd>{c.total.subtotal.amount}</dd></div>
          {c.shipping && !quoting && !stale ? (
            shipParts.length > 1 ? (
              shipParts.map((m) => <div key={m[1]} className="flex justify-between gap-4"><dt>{m[1]}</dt><dd>{m[2]}</dd></div>)
            ) : (
              <div className="flex justify-between gap-4"><dt>{shipParts[0]?.[1] || c.shipping.shippingOption.displayName || 'Shipping'}</dt><dd>{c.total.shippingRate.amount}</dd></div>
            )
          ) : (
            <div className="flex justify-between gap-4"><dt>Shipping and handling</dt><dd className="text-onyx/70">{quoting ? 'Working it out…' : stale && c.shipping ? 'Finish your address' : 'Enter your address'}</dd></div>
          )}
          {taxOn && (
            <div className="flex justify-between gap-4"><dt>Tax</dt><dd>{c.tax.status === 'ready' ? c.total.taxExclusive.amount : <span className="text-onyx/70">After your address</span>}</dd></div>
          )}
          <div className="flex justify-between gap-4 font-bold text-2xl border-t-[3px] border-onyx pt-2"><dt>Total</dt><dd>{c.total.total.amount}</dd></div>
        </dl>
      </aside>

      <div className="space-y-8 max-w-xl">
        <section className="space-y-2">
          <h2 className="text-xl">Email</h2>
          {c.email ? (
            <p className="text-lg">Your receipt goes to <strong>{c.email}</strong>.</p>
          ) : (
            <label className="block space-y-1 text-lg">
              <span>For your receipt and tracking</span>
              <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="block w-full rounded-lg border-[3px] border-onyx/30 bg-white px-3 py-2 text-lg" />
            </label>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="text-xl">Shipping address</h2>
          <p className="text-base text-onyx/80">Freight companies call before they deliver, so please include a phone number. Parts and panels ship only to the 48 contiguous states and Washington, DC.</p>
          <ShippingAddressElement options={{ fields: { phone: 'always' } }} onChange={onAddress} />
          {shipError && <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-3 text-lg">{shipError}</p>}
        </section>

        <section className="space-y-2">
          <h2 className="text-xl">Payment</h2>
          <PaymentElement />
        </section>

        {payError && <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-4 text-lg">{payError}</p>}
        <button type="button" className="btn-buy text-xl sm:min-w-[18rem]" disabled={!ready || paying} onClick={pay}>
          {paying ? 'Paying…' : ready ? `Pay ${c.total.total.amount}` : 'Enter your address first'}
        </button>
        <p className="text-lg">
          Freight orders: please check every box before you sign for it. <Link href="/shipping-returns">Shipping and returns</Link>
        </p>
      </div>
    </div>
  );
}
