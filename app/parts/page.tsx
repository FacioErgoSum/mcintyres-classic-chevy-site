import Link from 'next/link';
import type { Metadata } from 'next';
import { findOtherParts, findParts, searchAllParts, suggestSearch } from '@/lib/catalog';
import { BODIES } from '@/lib/fitment';
import { areaName } from '@/lib/areas';
import PartRow from '@/components/PartRow';
import { RememberList } from '@/components/BackLink';
import TrackOnLoad from '@/components/TrackOnLoad';

export const metadata: Metadata = { title: 'Parts' };

const PAGE = 30;
type SP = Promise<{ q?: string; year?: string; body?: string; area?: string; show?: string; exact?: string }>;

export default async function PartsPage({ searchParams }: { searchParams: SP }) {
  const { q: typed, year, body, area, show, exact } = await searchParams;
  const yearNum = year ? Number(year) : undefined;
  // The search bar searches every part (Tri-Fives first). Inside the parts finder
  // (a car or an area picked) it stays on Tri-Five parts for that car.
  const everyCar = !!typed?.trim() && !year && !body && !area;
  const find = (text?: string) => (everyCar ? searchAllParts(text || '') : findParts({ q: text, year: yearNum, body, area }));
  let q = typed;
  let parts = await find(q);
  // Nothing found: try fixing a typo ("headight" → "headlight") and show those instead.
  let corrected: string | null = null;
  if (typed && !parts.length && !exact) {
    const suggestion = await suggestSearch(typed);
    const fixed = suggestion ? await find(suggestion) : [];
    if (fixed.length) {
      corrected = suggestion;
      q = suggestion!;
      parts = fixed;
    }
  }
  const limit = Math.max(PAGE, Number(show) || PAGE);
  const shown = parts.slice(0, limit);
  const others = q && !everyCar ? (await findOtherParts({ q, limit: 1 }).catch(() => ({ total: 0 }))).total : 0;
  const triCount = everyCar ? parts.filter((p) => p.triFive).length : parts.length;

  const bodyName = BODIES.find((b) => b.id === body)?.name.toLowerCase();
  const car = [yearNum ? `’${String(yearNum).slice(-2)}` : undefined, bodyName].filter(Boolean).join(' ');
  const heading = area ? areaName(area) : q ? `Results for “${q}”` : car ? 'Parts that fit' : 'Search parts';

  const keep = (extra: Record<string, string>) =>
    '?' + new URLSearchParams(Object.entries({ q, year, body, area, ...extra }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div className="space-y-6">
      <RememberList />
      {typed && <TrackOnLoad name="search" data={{ q: typed.trim().toLowerCase().slice(0, 80), results: parts.length, triFive: triCount, corrected: !!corrected, filtered: !!(year || body || area) }} />}
      <h1>{heading}</h1>
      {corrected && (
        <p className="text-lg rounded-lg bg-ivory p-4">
          No parts match “{typed}”. Showing results for <strong>{corrected}</strong>.{' '}
          <Link href={keep({ q: typed!, exact: '1' })}>Search for “{typed}” instead</Link>
        </p>
      )}
      {car && (
        <p className="text-xl">
          For your <strong>{car}</strong> Chevy. <Link href="/planner">Start over with a different car</Link>
        </p>
      )}

      {(year || body || area) && (
      <form action="/parts" method="get" role="search" className="space-y-3 max-w-xl">
        <label htmlFor="q" className="label">Search these parts</label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input id="q" name="q" defaultValue={q} placeholder="For example: floor pan, or FP13-552" className="field" />
          {year && <input type="hidden" name="year" value={year} />}
          {body && <input type="hidden" name="body" value={body} />}
          {area && <input type="hidden" name="area" value={area} />}
          <button className="btn-main sm:w-48" type="submit">Search</button>
        </div>
      </form>
      )}

      <p className="text-lg font-bold" aria-live="polite">
        {parts.length === 0 ? 'No parts match.' : parts.length === 1 ? '1 part' : `${parts.length.toLocaleString()} parts`}
        {everyCar && triCount > 0 && triCount < parts.length && (
          <span className="font-normal"> ({triCount.toLocaleString()} for ’55–’57 Chevys, listed first)</span>
        )}
      </p>

      {parts.length === 0 && (
        <div className="space-y-3 text-lg">
          <p>Try fewer words, or search the part number from your old part.</p>
          <p>Still can’t find it? <Link href="/ask">Send us a photo</Link> and we’ll find it for you.</p>
        </div>
      )}

      <ul className="space-y-4">
        {shown.map((p) => <PartRow key={p.handle} part={p} />)}
      </ul>

      {others > 0 && (
        <p className="text-lg rounded-lg bg-ivory p-4">
          {others.toLocaleString()} {others === 1 ? 'part' : 'parts'} for other cars also {others === 1 ? 'matches' : 'match'} “{q}”.{' '}
          <Link href={`/other?q=${encodeURIComponent(q!)}`}>See non-Tri-Five parts</Link>
        </p>
      )}

      {parts.length > shown.length && (
        <Link href={keep({ show: String(limit + PAGE) })} scroll={false} className="btn-plain">
          Show {Math.min(PAGE, parts.length - shown.length)} more parts
        </Link>
      )}
    </div>
  );
}
