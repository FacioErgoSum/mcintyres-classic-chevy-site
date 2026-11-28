import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { currentAdmin } from '@/lib/admin';
import { adminSearchOther, adminTriFive } from '@/lib/admin-catalog';
import { CARD_FEE, MIN_MARGIN, pct } from '@/lib/margins';
import PriceTable from '@/components/admin/PriceTable';

// Prices, costs, margins and how old the price and stock numbers are.
// Only for the emails in ADMIN_EMAILS; everyone else gets the normal 404.
export const metadata: Metadata = { title: 'Prices & margins', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

type SP = Promise<{ view?: string; q?: string }>;

export default async function AdminPricesPage({ searchParams }: { searchParams: SP }) {
  if (!(await currentAdmin())) notFound();
  const { view, q = '' } = await searchParams;
  const other = view === 'other';
  const parts = other ? await adminSearchOther(q) : await adminTriFive();

  const tab = (on: boolean) => `rounded-xl px-4 py-2 text-lg font-bold no-underline ${on ? 'bg-brand text-white hover:text-white' : 'border-[3px] border-onyx text-onyx hover:bg-brand-light hover:text-onyx'}`;

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <h1>Prices &amp; margins</h1>
        <p className="max-w-[70ch] text-lg">
          Margin is what we keep after the part’s cost and about {pct(CARD_FEE, 0)} in card fees, before shipping. Click a part to change
          its price or stock. A price you set is locked, so the next <code>npm run upload</code> won’t change it.
        </p>
        <details className="max-w-[70ch] rounded-xl bg-ivory p-4 text-base">
          <summary className="cursor-pointer font-bold">How prices are set (golden-star-scraper/pricing.js)</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Cost is our Golden Star dealer price. Without one, it’s an estimate: 77% of retail on Tri-Five, 86% on other makes.</li>
            <li>Tri-Five small parts (ground): Golden Star’s retail price, no discount, because each small order also pays GS’s $10 packing fee.</li>
            <li>Tri-Five big panels (freight): 10% under Golden Star, but never under a {pct(MIN_MARGIN, 0)} margin.</li>
            <li>Other makes: Golden Star’s retail. Never more than Golden Star charges. Prices end in .95.</li>
          </ul>
          <p className="mt-2">
            Refresh stock (about an hour): <code>npm run stock</code>. Refresh Golden Star prices: <code>npm run scrape</code>, then{' '}
            <code>npm run pricing</code> and <code>npm run upload</code>.
          </p>
        </details>
      </div>

      <nav className="flex flex-wrap gap-3" aria-label="Which parts">
        <Link href="/admin/prices" className={tab(!other)}>Tri-Five &amp; McIntyre-Made</Link>
        <Link href="/admin/prices?view=other" className={tab(other)}>Other makes</Link>
      </nav>

      {other && (
        <form className="flex flex-wrap gap-2" action="/admin/prices">
          <input type="hidden" name="view" value="other" />
          <label htmlFor="other-q" className="sr-only">Search other makes</label>
          <input id="other-q" name="q" defaultValue={q} placeholder="Search other makes by name or part number" className="min-w-0 flex-1 rounded-xl border-[3px] border-onyx px-4 py-3 text-lg" />
          <button className="btn-main !w-auto">Search</button>
        </form>
      )}

      {other && !q ? (
        <p className="text-lg">Other makes are about 10,000 parts, so search for the ones you want. Their costs are mostly estimates until we have dealer prices for them.</p>
      ) : (
        <PriceTable key={`${view}-${q}`} parts={parts} />
      )}
    </div>
  );
}
