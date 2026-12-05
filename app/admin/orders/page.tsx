import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { currentAdmin } from '@/lib/admin';
import { adminOrders, totalsOf } from '@/lib/order-admin';
import { REINVEST_SHARE, pct, usd } from '@/lib/margins';
import OrderEditor from '@/components/admin/OrderEditor';

// Every order with what we kept: margin after costs and Stripe, then profit
// after the share we put back into the business.
// Only for the emails in ADMIN_EMAILS; everyone else gets the normal 404.
export const metadata: Metadata = { title: 'Orders & profit', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

type SP = Promise<{ test?: string }>;

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Denver', dateStyle: 'medium', timeStyle: 'short' });
const est = (on: boolean) => (on ? <span className="text-onyx/55" title="Estimated until the real number is in"> (est.)</span> : null);

export default async function AdminOrdersPage({ searchParams }: { searchParams: SP }) {
  if (!(await currentAdmin())) notFound();
  const test = (await searchParams).test === '1';
  const { orders, error } = await adminOrders({ test });
  const t = totalsOf(orders);
  const tab = (on: boolean) => `rounded-xl px-4 py-2 text-lg font-bold no-underline ${on ? 'bg-brand text-white hover:text-white' : 'border-[3px] border-onyx text-onyx hover:bg-brand-light hover:text-onyx'}`;

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <h1>Orders &amp; profit</h1>
        <p className="max-w-[70ch] text-lg">
          Margin is what’s left of each order after sales tax, Stripe’s fee and what we pay Golden Star (parts and shipping). We put{' '}
          {pct(REINVEST_SHARE, 0)} of the margin back into the business; the rest is profit.
        </p>
        <details className="max-w-[70ch] rounded-xl bg-ivory p-4 text-base">
          <summary className="cursor-pointer font-bold">Where the numbers come from</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Part costs are our dealer prices on the day the order came in.</li>
            <li>
              Until Golden Star bills us, their shipping is estimated as what the customer paid for shipping. When the invoice comes, type its
              total under the order and the estimate is replaced.
            </li>
            <li>Stripe’s fee is read from Stripe after payment, or estimated at 2.9% + 30¢.</li>
            <li>Cancelled orders don’t count in the totals. The reinvest share is <code>REINVEST_SHARE</code> in <code>lib/margins.ts</code>.</li>
          </ul>
        </details>
      </div>

      <nav className="flex flex-wrap gap-3" aria-label="Admin">
        <Link href="/admin/orders" className={tab(!test)}>Orders</Link>
        <Link href="/admin/orders?test=1" className={tab(test)}>Test orders</Link>
        <Link href="/admin/prices" className={tab(false)}>Prices &amp; margins</Link>
      </nav>

      {error && <p className="rounded-xl border-[3px] border-matador p-4 text-lg font-bold text-matador">{error}</p>}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Orders', String(t.count)],
          ['Sales (less tax)', usd(t.revenue)],
          ['Margin', `${usd(t.margin)} · ${pct(t.marginPct)}`],
          ['Profit', usd(t.profit)],
          ['Paid to suppliers', usd(t.costs)],
          ['Stripe fees', usd(t.fees)],
          ['Reinvested', usd(t.reinvest)],
          ['Still estimated', `${t.estimated} order${t.estimated === 1 ? '' : 's'}`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-ivory p-3">
            <dt className="text-sm font-bold uppercase tracking-wide text-onyx/65">{label}</dt>
            <dd className="text-2xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>

      {!orders.length && !error && <p className="text-lg">No {test ? 'test ' : ''}orders yet.</p>}

      <ol className="space-y-6">
        {orders.map((o) => (
          <li key={o.id} className={`space-y-4 rounded-2xl border-[3px] p-4 sm:p-5 ${o.status === 'cancelled' ? 'border-onyx/25 opacity-70' : 'border-onyx'}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-2xl">
                {o.customer}
                {o.shipToState && <span className="font-normal text-onyx/70">, {o.shipToState}</span>}
              </h2>
              <p className="text-base text-onyx/70">
                {when(o.created)} · Order {o.number}
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-base">
                <thead>
                  <tr className="border-b-2 border-onyx text-left">
                    <th className="py-1 pr-2">Qty</th>
                    <th className="py-1 pr-2">Item</th>
                    <th className="py-1 pr-2 text-right">Sold each</th>
                    <th className="py-1 pr-2 text-right">Cost each</th>
                    <th className="py-1 text-right">Item margin</th>
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((i, k) => {
                    const m = i.unitCost == null ? null : (i.unit - i.unitCost) * i.qty;
                    return (
                      <tr key={k} className="border-b border-onyx/15">
                        <td className="py-1 pr-2">{i.qty}</td>
                        <td className="py-1 pr-2">
                          {i.partNumber && <span className="font-mono text-sm">{i.partNumber} </span>}
                          {i.name}
                        </td>
                        <td className="py-1 pr-2 text-right">{usd(i.unit)}</td>
                        <td className="py-1 pr-2 text-right">{i.unitCost == null ? <span className="text-matador">unknown</span> : usd(i.unitCost)}</td>
                        <td className="py-1 text-right">{m == null ? '—' : usd(m)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-base sm:grid-cols-3 lg:grid-cols-6">
              <div><dt className="text-onyx/65">Customer paid</dt><dd className="font-bold">{usd(o.paid.total)}</dd></div>
              <div><dt className="text-onyx/65">Shipping charged</dt><dd className="font-bold">{usd(o.paid.shipping)}</dd></div>
              <div><dt className="text-onyx/65">Stripe fee</dt><dd className="font-bold">{usd(o.stripeFee)}{est(o.stripeFeeEstimated)}</dd></div>
              <div>
                <dt className="text-onyx/65">Supplier cost</dt>
                <dd className="font-bold">{usd(o.costs)}{est(o.costsEstimated)}{o.costsIncomplete && <span className="text-matador"> + unknown</span>}</dd>
              </div>
              <div>
                <dt className="text-onyx/65">Margin</dt>
                <dd className={`font-bold ${o.margin < 0 ? 'text-matador' : ''}`}>{usd(o.margin)} · {pct(o.marginPct)}</dd>
              </div>
              <div>
                <dt className="text-onyx/65">Profit</dt>
                <dd className="font-bold">{usd(o.profit)} <span className="font-normal text-onyx/65">({usd(o.reinvest)} reinvested)</span></dd>
              </div>
            </dl>

            <OrderEditor id={o.id} status={o.status} supplierBilled={o.supplierBilled} note={o.note} estimate={o.costsEstimated ? o.costs : null} />
          </li>
        ))}
      </ol>
    </div>
  );
}
