'use client';
// Checkout on our own page. The address form is ours (so browser autofill works
// and every required field says so); the card fields are Stripe's (Checkout Elements).
// "Use this address" asks our server to price shipping (app/api/checkout/shipping),
// which saves the address on the Stripe session. Prices and shipping are always
// set on the server.
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { loadStripe, type Appearance } from '@stripe/stripe-js';
import { CheckoutElementsProvider, PaymentElement, useCheckoutElements } from '@stripe/react-stripe-js/checkout';
import { cartLines } from '@/lib/cart';
import { PARTS_STATES, US_STATES, checkPartsAddress, countryName } from '@/lib/destinations';
import { track } from '@/lib/track';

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

type Address = { line1: string; line2: string; city: string; state: string; postal_code: string; country: string };
type Saved = { name: string; phone: string; address: Address };

export default function CheckoutPage() {
  const [secret, setSecret] = useState('');
  const [taxOn, setTaxOn] = useState(false);
  const [hasParts, setHasParts] = useState(false);
  const [countries, setCountries] = useState<string[]>(['US']);
  const [prefill, setPrefill] = useState<Saved | null>(null);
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
        setHasParts(d.parts === true);
        if (Array.isArray(d.countries) && d.countries.length) setCountries(d.countries);
        if (d.saved?.address?.line1) setPrefill(d.saved);
        setSecret(d.clientSecret);
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : 'Checkout is not available right now.';
        track('checkout-error', { step: 'load', message: msg.slice(0, 100) });
        setError(msg);
      });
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
          <Pay taxOn={taxOn} hasParts={hasParts} countries={countries} prefill={prefill} />
        </CheckoutElementsProvider>
      )}
    </div>
  );
}

const blank: Saved = { name: '', phone: '', address: { line1: '', line2: '', city: '', state: '', postal_code: '', country: 'US' } };

/** What's missing or wrong, by field. Empty when the address is ready to use. */
function check(v: Saved, hasParts: boolean): Record<string, string> {
  const e: Record<string, string> = {};
  const us = v.address.country === 'US';
  if (!v.name.trim()) e.name = 'Enter your full name.';
  if (!v.address.line1.trim()) e.line1 = 'Enter your street address.';
  if (!v.address.city.trim()) e.city = 'Enter your city.';
  if (us && !v.address.state) e.state = 'Pick your state.';
  if (us ? !/^\d{5}(-?\d{4})?$/.test(v.address.postal_code.trim()) : !v.address.postal_code.trim() && v.address.country !== 'IE')
    e.postal_code = us ? 'Enter your 5-digit ZIP code.' : 'Enter your postal code.';
  else if (us && hasParts && v.address.state) {
    // Same check the server makes: the ZIP code has to be in the state picked.
    const where = checkPartsAddress(v.address.state, v.address.postal_code);
    if ('error' in where) e.postal_code = where.error;
  }
  const digits = v.phone.replace(/\D/g, '');
  if (us ? !(digits.length === 10 || (digits.length === 11 && digits[0] === '1')) : digits.length < 6)
    e.phone = us ? 'Enter a 10-digit phone number. The freight company calls it to set up delivery.' : 'Enter a phone number.';
  return e;
}

/** Phone in the +15551234567 form Stripe expects. */
function e164(phone: string, country: string) {
  const d = phone.replace(/\D/g, '');
  if (phone.trim().startsWith('+')) return '+' + d;
  if (country === 'US') return '+' + (d.length === 10 ? '1' + d : d);
  return phone.trim();
}

function Pay({ taxOn, hasParts, countries, prefill }: { taxOn: boolean; hasParts: boolean; countries: string[]; prefill: Saved | null }) {
  const state = useCheckoutElements();
  const [email, setEmail] = useState('');
  const [form, setForm] = useState<Saved>(() =>
    prefill && countries.includes(prefill.address.country) ? { ...blank, ...prefill, address: { ...blank.address, ...prefill.address } } : blank,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [shipError, setShipError] = useState('');
  const [quoting, setQuoting] = useState(false);
  // Open while the customer types; closed once shipping is priced for this address.
  const [editing, setEditing] = useState(true);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  if (state.type === 'loading') return <p className="text-lg">Opening secure checkout…</p>;
  if (state.type === 'error') return <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-4 text-lg max-w-xl">{state.error.message}</p>;
  const c = state.checkout;

  const set = (key: keyof Address | 'name' | 'phone', value: string) => {
    setShipError('');
    setErrors((old) => {
      if (!old[key]) return old;
      const rest = { ...old };
      delete rest[key];
      return rest;
    });
    setForm((f) => (key === 'name' || key === 'phone' ? { ...f, [key]: value } : { ...f, address: { ...f.address, [key]: value } }));
  };

  async function submitAddress(ev: FormEvent) {
    ev.preventDefault();
    if (quoting) return;
    const found = check(form, hasParts);
    setErrors(found);
    if (Object.keys(found).length) {
      track('address-incomplete', { fields: Object.keys(found).join(', ') });
      // Put the cursor in the first field that needs fixing.
      const first = Object.keys(found)[0];
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    const a = form.address;
    const shipping = {
      name: form.name.trim(),
      address: { line1: a.line1.trim(), line2: a.line2.trim() || null, city: a.city.trim(), state: a.state, postal_code: a.postal_code.trim(), country: a.country },
    };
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
      setSaved(form);
      setEditing(false);
      track('shipping-entered', { country: a.country });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'We couldn’t work out shipping for that address.';
      track('checkout-error', { step: 'shipping', message: msg.slice(0, 100) });
      setShipError(msg);
    }
    setQuoting(false);
  }

  async function pay() {
    if (editing || !saved) return;
    setPayError('');
    setPaying(true);
    track('pay-click');
    try {
      if (!c.email) {
        const r = await c.updateEmail(email.trim());
        if (r.type === 'error') throw new Error(r.error.message);
      }
      // On success Stripe goes on to /checkout/success.
      const r = await c.confirm({ phoneNumber: e164(saved.phone, saved.address.country) });
      if (r.type === 'error') throw new Error(r.error.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Payment didn’t go through. Please try again.';
      track('checkout-error', { step: 'payment', message: msg.slice(0, 100) });
      setPayError(msg);
      setPaying(false);
    }
  }

  // Our shipping name reads "Ground shipping" or, with merch, "Ground shipping $41 + Printed merch shipping $6".
  const shipParts = (c.shipping?.shippingOption.displayName || '').split(' + ').map((p) => p.match(/^(.*) (\$[\d.,]+)$/)).filter(Boolean) as RegExpMatchArray[];
  const priced = !!c.shipping && !editing && !quoting;
  const ready = priced && !shipError;
  const us = form.address.country === 'US';
  const a = saved?.address;

  const field = (key: keyof Address | 'name' | 'phone', label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => {
    const value = key === 'name' || key === 'phone' ? form[key] : form.address[key];
    return (
      <label className="block space-y-1 text-lg">
        <span>{label}</span>
        <input
          name={key}
          value={value}
          onChange={(e) => set(key, e.target.value)}
          aria-invalid={!!errors[key]}
          aria-describedby={errors[key] ? `${key}-error` : undefined}
          className={`field text-lg ${errors[key] ? 'border-matador' : ''}`}
          {...props}
        />
        {errors[key] && <span id={`${key}-error`} className="block text-base text-matador font-bold">{errors[key]}</span>}
      </label>
    );
  };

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
            <input type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="field text-lg" />
          </label>
        )}

        <section className="space-y-3">
          <h2 className="text-xl">Shipping address</h2>
          {editing ? (
            <form ref={formRef} onSubmit={submitAddress} noValidate className="space-y-4" autoComplete="on">
              {field('name', 'Full name', { autoComplete: 'shipping name', required: true })}
              {countries.length > 1 && (
                <label className="block space-y-1 text-lg">
                  <span>Country</span>
                  <select name="country" autoComplete="shipping country" value={form.address.country} onChange={(e) => set('country', e.target.value)} className="field text-lg">
                    {countries.map((code) => <option key={code} value={code}>{countryName(code)}</option>)}
                  </select>
                </label>
              )}
              {field('line1', 'Street address', { autoComplete: 'shipping address-line1', required: true })}
              {field('line2', 'Apartment, suite, etc. (optional)', { autoComplete: 'shipping address-line2' })}
              {field('city', 'City', { autoComplete: 'shipping address-level2', required: true })}
              <div className="grid grid-cols-2 gap-4">
                {us ? (
                  <label className="block space-y-1 text-lg">
                    <span>State</span>
                    <select
                      name="state"
                      autoComplete="shipping address-level1"
                      value={form.address.state}
                      onChange={(e) => set('state', e.target.value)}
                      aria-invalid={!!errors.state}
                      aria-describedby={errors.state ? 'state-error' : undefined}
                      className={`field text-lg ${errors.state ? 'border-matador' : ''}`}
                    >
                      <option value="">Pick one</option>
                      {(hasParts ? PARTS_STATES : US_STATES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                    </select>
                    {errors.state && <span id="state-error" className="block text-base text-matador font-bold">{errors.state}</span>}
                  </label>
                ) : (
                  field('state', 'State or province', { autoComplete: 'shipping address-level1' })
                )}
                {field('postal_code', us ? 'ZIP code' : 'Postal code', { autoComplete: 'shipping postal-code', inputMode: us ? 'numeric' : 'text', required: true })}
              </div>
              {field('phone', 'Phone', { type: 'tel', autoComplete: 'shipping tel', inputMode: 'tel', required: true })}
              {shipError && <p role="alert" className="rounded-lg bg-matador/10 border-[3px] border-matador p-3 text-lg">{shipError}</p>}
              <button type="submit" className="btn-main text-lg" disabled={quoting}>
                {quoting ? 'Working out shipping…' : 'Use this address'}
              </button>
            </form>
          ) : (
            a && saved && (
              <div className="rounded-lg border-[3px] border-onyx/15 p-4 text-lg space-y-3">
                <p>
                  <strong>{saved.name}</strong><br />
                  {a.line1}{a.line2 ? `, ${a.line2}` : ''}<br />
                  {a.city}{a.state ? `, ${a.state}` : ''} {a.postal_code}
                  {a.country !== 'US' && <><br />{countryName(a.country)}</>}
                  <br />{saved.phone}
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
