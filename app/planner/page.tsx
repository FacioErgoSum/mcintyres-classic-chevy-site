import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { BODIES, YEARS } from '@/lib/fitment';
import { AREAS } from '@/lib/areas';
import { findParts } from '@/lib/catalog';
import ChoiceTile from '@/components/ChoiceTile';
import VinLookup from '@/components/VinLookup';
import MyCars from '@/components/MyCars';
import ART from '@/lib/planner-art.json';
import { ev } from '@/lib/track';

// Pictures from public/planner/ (see art/planner/README.md). A step switches to
// picture tiles as soon as one of its pictures exists; until then it's the plain list.
const art = (name: string): string | undefined => (ART as Record<string, string>)[name];

export const metadata: Metadata = { title: 'Find parts for my car' };

type SP = Promise<{ year?: string; body?: string; area?: string }>;

const qs = (o: Record<string, string | undefined>) =>
  '?' + new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][]).toString();

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-6">
      <p className="text-lg font-bold text-brand-dark">Step {n} of 3</p>
      <h1>{title}</h1>
      {children}
    </section>
  );
}

export default async function Planner({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;

  // Only ’55, ’56 and ’57 (or “any”), and only body styles and areas we know.
  // Anything else from an old link or a typo shows the step before it instead of a dead end.
  // (No redirect here: Netlify keeps the query on a redirect to a bare path, so
  // ?year=1958 → /planner came back as /planner?year=1958 forever.)
  const year = sp.year && (sp.year === 'any' || (YEARS as readonly number[]).includes(Number(sp.year))) ? sp.year : undefined;
  const okBody = sp.body && (sp.body === 'any' || (BODIES.some((b) => b.id === sp.body) && !(sp.body === '4-door-hardtop' && year === '1955')));
  const body = year && okBody ? sp.body : undefined;
  const area = body && sp.area && (sp.area === 'all' || AREAS.some((a) => a.id === sp.area)) ? sp.area : undefined;

  if (!year) {
    if (YEARS.some((y) => art(`year-${y}`))) {
      return (
        <Step n={1} title="What year is your car?">
          <MyCars />
          <ul className="grid gap-4 sm:grid-cols-3">
            {YEARS.map((y) => (
              <li key={y}><ChoiceTile href={qs({ year: String(y) })} event={ev('planner-step', { step: 'year', pick: y })} title={`’${String(y).slice(-2)} Chevy`} art={art(`year-${y}`)} shape="car" /></li>
            ))}
          </ul>
          <VinLookup />
          <p className="max-w-xl"><Link className="btn-main" href={qs({ year: 'any' })} {...ev('planner-step', { step: 'year', pick: 'any' })}>Search parts for all three years</Link></p>
        </Step>
      );
    }
    return (
      <Step n={1} title="What year is your car?">
        <MyCars />
        <ul className="grid gap-4 max-w-lg">
          {YEARS.map((y) => (
            <li key={y}><Link className="choice" href={qs({ year: String(y) })} {...ev('planner-step', { step: 'year', pick: y })}><span className="choice-title text-2xl">’{String(y).slice(-2)}</span></Link></li>
          ))}
        </ul>
        <VinLookup />
        <p className="max-w-xl"><Link className="btn-main" href={qs({ year: 'any' })} {...ev('planner-step', { step: 'year', pick: 'any' })}>Search parts for all three years</Link></p>
      </Step>
    );
  }

  const yearNum = year === 'any' ? undefined : Number(year);
  const yearText = yearNum ? `’${String(yearNum).slice(-2)}` : '’55–’57';

  if (!body) {
    const bodies = BODIES.filter((b) => !(b.id === '4-door-hardtop' && yearNum === 1955));
    // A picture for this year if there is one (body-nomad-1957), else the general one (body-nomad).
    const bodyArt = (id: string) => (yearNum && art(`body-${id}-${yearNum}`)) || art(`body-${id}`);
    if (bodies.some((b) => bodyArt(b.id))) {
      return (
        <Step n={2} title={`What kind of ${yearText} Chevy is it?`}>
          <ul className="grid gap-4 sm:grid-cols-2">
            {bodies.map((b) => (
              <li key={b.id}><ChoiceTile href={qs({ year, body: b.id })} event={ev('planner-step', { step: 'body', pick: b.id, year })} title={b.name} note={b.note || undefined} art={bodyArt(b.id)} shape="car" /></li>
            ))}
          </ul>
          <p className="max-w-lg"><Link className="choice" href={qs({ year, body: 'any' })} {...ev('planner-step', { step: 'body', pick: 'any', year })}><span className="choice-title">I’m not sure</span><span className="choice-note">Show parts for every body style</span></Link></p>
          <VinLookup />
          <p><Link href="/planner">Change the year</Link></p>
        </Step>
      );
    }
    return (
      <Step n={2} title={`What kind of ${yearText} Chevy is it?`}>
        <ul className="grid gap-4 max-w-lg">
          {bodies.map((b) => (
            <li key={b.id}>
              <Link className="choice" href={qs({ year, body: b.id })} {...ev('planner-step', { step: 'body', pick: b.id, year })}>
                <span className="choice-title">{b.name}</span>
                {b.note && <span className="choice-note">{b.note}</span>}
              </Link>
            </li>
          ))}
          <li><Link className="choice" href={qs({ year, body: 'any' })} {...ev('planner-step', { step: 'body', pick: 'any', year })}><span className="choice-title">I’m not sure</span><span className="choice-note">Show parts for every body style</span></Link></li>
        </ul>
        <VinLookup />
        <p><Link href="/planner">Change the year</Link></p>
      </Step>
    );
  }

  const bodyId = body === 'any' ? undefined : body;
  const bodyName = BODIES.find((b) => b.id === bodyId)?.name.toLowerCase() ?? 'Chevy';

  if (!area) {
    const fitting = await findParts({ year: yearNum, body: bodyId });
    const shown = AREAS.map((a) => ({ a, n: fitting.filter((p) => p.areas.includes(a.id)).length })).filter((x) => x.n);
    if (shown.some(({ a }) => art(`area-${a.id}`))) {
      return (
        <Step n={3} title="What part of the car are you working on?">
          <p className="text-xl">Your car: <strong>{yearText} {bodyName}</strong>. <Link href={qs({ year })}>Change</Link></p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            {shown.map(({ a, n }) => (
              <li key={a.id}><ChoiceTile href={qs({ year, body, area: a.id })} event={ev('planner-step', { step: 'area', pick: a.id, year, body })} title={a.name} note={`${n} ${n === 1 ? 'part' : 'parts'}`} art={art(`area-${a.id}`) ?? fitting.find((p) => p.areas.includes(a.id) && p.images[0])?.images[0].large} shape="part" /></li>
            ))}
          </ul>
          <p className="max-w-lg"><Link className="choice" href={qs({ year, body, area: 'all' })} {...ev('planner-step', { step: 'area', pick: 'all', year, body })}><span className="choice-title">Show me everything</span><span className="choice-note">All {fitting.length} parts that fit this car</span></Link></p>
        </Step>
      );
    }
    return (
      <Step n={3} title="What part of the car are you working on?">
        <p className="text-xl">Your car: <strong>{yearText} {bodyName}</strong>. <Link href={qs({ year })}>Change</Link></p>
        <ul className="grid gap-4 max-w-xl">
          {AREAS.map((a) => {
            const n = fitting.filter((p) => p.areas.includes(a.id)).length;
            if (!n) return null;
            return (
              <li key={a.id}>
                <Link className="choice" href={qs({ year, body, area: a.id })} {...ev('planner-step', { step: 'area', pick: a.id, year, body })}>
                  <span className="choice-title">{a.name}</span>
                  <span className="choice-note">{a.hint}. {n} {n === 1 ? 'part' : 'parts'}.</span>
                </Link>
              </li>
            );
          })}
          <li><Link className="choice" href={qs({ year, body, area: 'all' })} {...ev('planner-step', { step: 'area', pick: 'all', year, body })}><span className="choice-title">Show me everything</span><span className="choice-note">All {fitting.length} parts that fit this car</span></Link></li>
        </ul>
      </Step>
    );
  }

  // Always give the redirect a query of its own, or Netlify carries this page's query over.
  const q = qs({ year: yearNum ? String(yearNum) : undefined, body: bodyId, area: area === 'all' ? undefined : area });
  redirect('/parts' + (q === '?' ? '?all=1' : q));
}
