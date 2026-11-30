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
  const [taxOn, setTaxOn] = useState(false);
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
        setTaxOn(d.tax === true);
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
          <Pay taxOn={taxOn} />
        </CheckoutElementsProvider>
      )}
    </div>
  );
}

type Saved = { name: string; address: StripeAddressElementChangeEvent['value']['address']; phone: string };

function Pay({ taxOn }: { taxOn: boolean }) {
  const state = useCheckoutElements();
  const [email, setEmail] = useState('');
  const [shipError, setShipError] = useState('');
  const [quoting, setQuoting] = useState(false);
  // The address form is open while the customer types. "Use this address" prices
  // shipping on our server and saves the address on the Stripe session; then the
  // form closes and shows the saved address. It has to be closed (unmounted)
  // before paying: with permissions.update_shipping_details = 'server_only',
  // Stripe refuses confirm() while the shipping address form is on the page.
  const [editing, setEditing] = useState(true);
  const [draft, setDraft] = useState<{ value: Saved; complete: boolean } | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');

  if (state.type === 'loading') return <p className="text-lg">Opening secure checkout…</p>;
  if (state.type === 'error') return <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-4 text-lg max-w-xl">{state.error.message}</p>;
  const c = state.checkout;

  function onAddress(e: StripeAddressElementChangeEvent) {
    setShipError('');
    setDraft({ value: { name: e.value.name, address: e.value.address, phone: e.value.phone || '' }, complete: e.complete });
  }

  async function useAddress() {
    if (!draft?.complete || quoting) return;
    const shipping = { name: draft.value.name, address: draft.value.address };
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
      setSaved(draft.value);
      setEditing(false); // unmounts the address form so confirm() is allowed
    } catch (err) {
      setShipError(err instanceof Error ? err.message : 'We couldn’t work out shipping for that address.');
    }
    setQuoting(false);
  }

  async function pay() {
    if (editing || !saved) return;
    setPayError('');
    setPaying(true);
    try {
      if (!c.email) {
        const r = await c.updateEmail(email.trim());
        if (r.type === 'error') throw new Error(r.error.message);
      }
      // On success Stripe goes on to /checkout/success.
      const r = await c.confirm({ phoneNumber: saved.phone || undefined });
      if (r.type === 'error') throw new Error(r.error.message);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Payment didn’t go through. Please try again.');
      setPaying(false);
    }
  }

  // Our shipping name reads "Ground shipping" or, with merch, "Ground shipping $41 + Printed merch shipping $6".
  const shipParts = (c.shipping?.shippingOption.displayName || '').split(' + ').map((p) => p.match(/^(.*) (\$[\d.,]+)$/)).filter(Boolean) as RegExpMatchArray[];
  const priced = !!c.shipping && !editing && !quoting;
  const ready = priced && !shipError;
  const a = saved?.address;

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
          {priced && c.shipping ? (
            shipParts.length > 1 ? (
              shipParts.map((m) => <div key={m[1]} className="flex justify-between gap-4"><dt>{m[1]}</dt><dd>{m[2]}</dd></div>)
            ) : (
              <div className="flex justify-between gap-4"><dt>{shipParts[0]?.[1] || c.shipping.shippingOption.displayName || 'Shipping'}</dt><dd>{c.total.shippingRate.amount}</dd></div>
            )
          ) : (
            <div className="flex justify-between gap-4"><dt>Shipping and handling</dt><dd className="text-onyx/70">{quoting ? 'Working it out…' : 'After your address'}</dd></div>
          )}
          {taxOn && (
            <div className="flex justify-between gap-4"><dt>Tax</dt><dd>{priced && c.tax.status === 'ready' ? c.total.taxExclusive.amount : <span className="text-onyx/70">After your address</span>}</dd></div>
          )}
          <div className="flex justify-between gap-4 font-bold text-2xl border-t-[3px] border-onyx pt-2"><dt>Total</dt><dd>{c.total.total.amount}</dd></div>
        </dl>
      </aside>

      <div className="space-y-8 max-w-xl">
        {c.email ? (
          <div className="space-y-2">
            <h2 className="text-xl">Email</h2>
            <p className="text-lg">{c.email}</p>
          </div>
        ) : (
          <label className="block space-y-2">
            <span className="block text-xl sm:text-2xl font-bold">Email</span>
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="block w-full rounded-lg border-[3px] border-onyx/30 bg-white px-3 py-2 text-lg" />
          </label>
        )}

        <section className="space-y-3">
          <h2 className="text-xl">Shipping address</h2>
          {editing ? (
            <>
              <ShippingAddressElement options={{ fields: { phone: 'always' } }} onChange={onAddress} />
              {shipError && <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-3 text-lg">{shipError}</p>}
              <button type="button" className="btn-main text-lg" disabled={!draft?.complete || quoting} onClick={useAddress}>
                {quoting ? 'Working out shipping…' : 'Use this address'}
              </button>
            </>
          ) : (
            a && saved && (
              <div className="rounded-lg border-[3px] border-onyx/15 p-4 text-lg space-y-3">
                <p>
                  <strong>{saved.name}</strong><br />
                  {a.line1}{a.line2 ? `, ${a.line2}` : ''}<br />
                  {a.city}, {a.state} {a.postal_code}
                  {saved.phone && <><br />{saved.phone}</>}
                </p>
                <button type="button" className="btn-plain text-lg" disabled={paying} onClick={() => { setPayError(''); setEditing(true); }}>
                  Change address
                </button>
              </div>
            )
          )}
        </section>

        <section className="space-y-2">
          <h2 className="text-xl">Payment</h2>
          <PaymentElement />
        </section>

        {payError && <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-4 text-lg">{payError}</p>}
        <button type="button" className="btn-buy text-xl sm:min-w-[18rem]" disabled={!ready || paying} onClick={pay}>
          {paying ? 'Paying…' : ready ? `Pay ${c.total.total.amount}` : 'Confirm your address first'}
        </button>
      </div>
    </div>
  );
}
