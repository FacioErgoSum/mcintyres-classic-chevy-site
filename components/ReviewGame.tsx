'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bodiesForYear, describeFitment, fitmentByYear } from '@/lib/fitment';

// Dad's fitment check. One part at a time: if the site has it right, press Correct;
// if not, fix the years, body styles or area and press Save. Every answer is written
// to data/fitment-review.json, which the site uses instead of its guess.

// fit: the years a part fits, each with its body styles ([] = all body styles that year)
type Fit = { fit: Record<string, string[]>; areas: string[] };
type Review = Fit & { status: 'approved' | 'corrected'; notTriFive?: boolean; notes?: string; siteNote?: string; by?: string; at: string; title: string };
export type ReviewItem = {
  handle: string;
  title: string;
  name: string;
  partNumber: string | null;
  price: number;
  images: { large: string; original: string }[];
  facts: { label: string; value: string }[];
  mcintyreMade: boolean;
  guess: Fit;
};
// cells: every year and body style it fits, as "1956:convertible"
type Draft = { cells: string[]; areas: string[]; notTriFive: boolean; notes: string; siteNote: string };
type Filter = 'todo' | 'all' | 'approved' | 'corrected';

const YEARS = [1955, 1956, 1957];
const same = (a: (string | number)[], b: (string | number)[]) => a.length === b.length && a.every((x) => b.includes(x));

const cell = (y: number, b: string) => `${y}:${b}`;
const toCells = (fit: Record<string, string[]>) =>
  Object.entries(fit).flatMap(([y, list]) => bodiesForYear(Number(y)).filter((b) => !list.length || list.includes(b)).map((b) => cell(Number(y), b)));
const fromCells = (cells: string[]) => {
  const fit: Record<string, string[]> = {};
  for (const c of cells) { const [y, b] = c.split(':'); (fit[y] ??= []).push(b); }
  return fit;
};

function draftFrom(item: ReviewItem, r?: Review): Draft {
  const f = r ?? item.guess;
  return { cells: toCells(f.fit), areas: [...f.areas], notTriFive: !!r?.notTriFive, notes: r?.notes ?? '', siteNote: r?.siteNote ?? '' };
}

export default function ReviewGame({
  items,
  initialReviews,
  bodies,
  areas,
}: {
  items: ReviewItem[];
  initialReviews: Record<string, Review>;
  bodies: { id: string; name: string; note: string }[];
  areas: { id: string; name: string }[];
}) {
  const [reviews, setReviews] = useState(initialReviews);
  const [filter, setFilter] = useState<Filter>('todo');
  const [areaFilter, setAreaFilter] = useState('');
  const [search, setSearch] = useState('');
  const [handle, setHandle] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [photo, setPhoto] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [streak, setStreak] = useState(0);
  const [by, setBy] = useState('Dad');
  const page = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { const saved = localStorage.getItem('review-by'); if (saved) setBy(saved); } catch { /* private window */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem('review-by', by); } catch { /* private window */ }
  }, [by]);

  const areaName = useCallback((id: string) => areas.find((a) => a.id === id)?.name ?? id, [areas]);

  const list = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((it) => {
      const r = reviews[it.handle];
      if (filter === 'todo' && r) return false;
      if (filter === 'approved' && r?.status !== 'approved') return false;
      if (filter === 'corrected' && r?.status !== 'corrected') return false;
      const itAreas = r?.areas ?? it.guess.areas;
      if (areaFilter === 'none' ? itAreas.length > 0 : areaFilter && !itAreas.includes(areaFilter)) return false;
      const hay = `${it.title} ${it.partNumber ?? ''} ${it.handle}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [items, reviews, filter, areaFilter, search]);

  // Keep the current part while it's still in the list; otherwise show the first one.
  const index = Math.max(0, list.findIndex((it) => it.handle === handle));
  const item = list[index] as ReviewItem | undefined;
  const review = item ? reviews[item.handle] : undefined;

  useEffect(() => {
    if (!item) { setDraft(null); return; }
    if (item.handle !== handle) setHandle(item.handle);
    setDraft(draftFrom(item, reviews[item.handle]));
    setPhoto(0);
    page.current?.scrollTo({ top: 0 }); // each new part starts at the top
    setMessage((m) => (m?.kind === 'error' ? null : m));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.handle]);

  // what the site says right now: Dad's answer if there is one, otherwise the guess from the title
  const current: Draft | null = item ? draftFrom(item, review) : null;
  const changed = !!(draft && current) && (
    !same(draft.cells, current.cells) || !same(draft.areas, current.areas) ||
    draft.notTriFive !== current.notTriFive || draft.notes.trim() !== current.notes.trim() || draft.siteNote.trim() !== current.siteNote.trim()
  );
  // changed from the title's guess (decides approved vs corrected)
  const guessCells = useMemo(() => (item ? toCells(item.guess.fit) : []), [item]);
  const differsFromGuess = !!(draft && item) && (!same(draft.cells, guessCells) || !same(draft.areas, item.guess.areas) || draft.notTriFive);
  const problem = !draft || draft.notTriFive ? null : !draft.cells.length ? 'Pick at least one year and body style.' : null;

  const go = useCallback((step: number) => {
    if (!list.length) return;
    const next = list[(index + step + list.length) % list.length];
    setHandle(next.handle);
  }, [list, index]);

  const save = useCallback(async () => {
    if (!item || !draft || saving || problem) return;
    setSaving(true);
    // where to go next: in "To check", the saved part drops out of the list, so the next one slides in
    const nextHandle = list[index + 1]?.handle ?? list[0]?.handle ?? null;
    const status = differsFromGuess ? 'corrected' : 'approved';
    try {
      const res = await fetch('/api/review', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ handle: item.handle, review: { fit: fromCells(draft.cells), areas: draft.areas, notTriFive: draft.notTriFive, notes: draft.notes, siteNote: draft.siteNote, status, by } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save');
      setReviews((r) => ({ ...r, [item.handle]: data.review }));
      setStreak((s) => s + 1);
      setMessage({ kind: 'ok', text: status === 'approved' ? `✓ Approved: ${item.name}` : `✎ Saved correction: ${item.name}` });
      setHandle(nextHandle);
    } catch (e) {
      setMessage({ kind: 'error', text: `Not saved: ${(e as Error).message}. Is npm run dev still running?` });
    } finally {
      setSaving(false);
    }
  }, [item, draft, saving, problem, list, index, differsFromGuess, by]);

  const clearReview = useCallback(async () => {
    if (!item || !review) return;
    const res = await fetch('/api/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ handle: item.handle, review: null }) });
    if (!res.ok) { setMessage({ kind: 'error', text: 'Could not clear that answer.' }); return; }
    setReviews((r) => { const n = { ...r }; delete n[item.handle]; return n; });
    setDraft(draftFrom(item));
    setMessage({ kind: 'ok', text: `Cleared the answer for ${item.name}; the site uses its guess again.` });
  }, [item, review]);

  const toggleArea = (id: string) =>
    setDraft((d) => d && { ...d, areas: d.areas.includes(id) ? d.areas.filter((x) => x !== id) : [...d.areas, id] });
  // turn a group of cells on, or off when they're all on already
  const toggleCells = (group: string[]) =>
    setDraft((d) => {
      if (!d || !group.length) return d;
      const allOn = group.every((c) => d.cells.includes(c));
      return { ...d, cells: allOn ? d.cells.filter((c) => !group.includes(c)) : [...new Set([...d.cells, ...group])] };
    });
  const yearCells = (y: number) => bodiesForYear(y).map((b) => cell(y, b));
  const bodyCells = (b: string) => YEARS.filter((y) => bodiesForYear(y).includes(b as never)).map((y) => cell(y, b));

  // Keyboard: 1 2 3 years, A or Enter save, S or → skip, ← back
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input[type=text], input[type=search], textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '1' || e.key === '2' || e.key === '3') { toggleCells(yearCells(YEARS[Number(e.key) - 1])); e.preventDefault(); }
      else if (e.key === 'a' || e.key === 'A' || e.key === 'Enter') { if (t.tagName !== 'BUTTON' || e.key !== 'Enter') { save(); e.preventDefault(); } }
      else if (e.key === 's' || e.key === 'S' || e.key === 'ArrowRight') { go(1); e.preventDefault(); }
      else if (e.key === 'ArrowLeft') { go(-1); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save, go]);

  const total = items.length;
  const done = items.filter((it) => reviews[it.handle]).length;
  const approved = items.filter((it) => reviews[it.handle]?.status === 'approved').length;
  const corrected = done - approved;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const summary = (f: Draft) =>
    f.notTriFive
      ? 'Not a Tri-Five part (hidden from the catalog)'
      : `${f.cells.length ? describeFitment(fitmentByYear(fromCells(f.cells))).replace(/ Chevrolet,?/g, '') : 'No cars picked'} · ${f.areas.length ? f.areas.map(areaName).join(', ') : 'no area'}`;

  // a choice that differs from the title's guess gets a gold ring, so you can see what Dad changed
  const chip = (on: boolean, wasGuess: boolean) =>
    `inline-flex items-center gap-2 rounded-lg border-2 px-3 py-2 text-base font-bold cursor-pointer select-none transition-colors ${
      on ? 'bg-brand border-brand text-white' : 'bg-white border-onyx/25 text-onyx hover:border-brand'
    } ${on !== wasGuess ? 'ring-4 ring-[#E8A317]/70' : ''}`;

  return (
    <div ref={page} className="fixed inset-0 z-50 overflow-auto bg-ivory text-onyx">
      {/* top bar: progress, filters, search */}
      <div className="sticky top-0 z-10 bg-brand-dark text-white shadow-lg">
        <div className="mx-auto max-w-7xl px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="font-script text-3xl leading-none">Fitment Check</div>
          <div className="flex-1 min-w-[220px]">
            <div className="flex justify-between text-sm font-bold">
              <span>{done} of {total} checked ({pct}%)</span>
              <span>✓ {approved} right · ✎ {corrected} fixed{streak > 1 ? ` · 🔥 ${streak} this session` : ''}</span>
            </div>
            <div className="mt-1 h-3 rounded-full bg-white/20 overflow-hidden">
              <div className="h-full bg-[#E8A317] transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <label className="text-sm font-bold flex items-center gap-2">
            Checked by
            <input type="text" value={by} onChange={(e) => setBy(e.target.value)} className="w-24 rounded-md px-2 py-1 text-onyx text-sm" />
          </label>
          <a href="/" className="text-white text-sm">Back to the site</a>
        </div>
        <div className="mx-auto max-w-7xl px-4 pb-3 flex flex-wrap items-center gap-2">
          {([['todo', `To check (${total - done})`], ['all', `All (${total})`], ['approved', `Approved (${approved})`], ['corrected', `Fixed (${corrected})`]] as [Filter, string][]).map(([f, label]) => (
            <button key={f} type="button" onClick={() => setFilter(f)}
              className={`rounded-full px-4 py-1.5 text-sm font-bold ${filter === f ? 'bg-white text-brand-dark' : 'bg-white/15 text-white hover:bg-white/25'}`}>
              {label}
            </button>
          ))}
          <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} className="rounded-full px-3 py-1.5 text-sm text-onyx">
            <option value="">Every area</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value="none">No area yet</option>
          </select>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a part or part number"
            className="rounded-full px-4 py-1.5 text-sm text-onyx w-full sm:w-64" />
        </div>
      </div>

      {!item || !draft || !current ? (
        <div className="mx-auto max-w-xl px-4 py-24 text-center space-y-4">
          <div className="text-6xl">🏁</div>
          <h1>{filter === 'todo' && !search && !areaFilter ? 'Every part has been checked!' : 'No parts here.'}</h1>
          <p className="text-lg">Answers are saved in <code>data/fitment-review.json</code>. Commit that file and deploy, and the site uses them.</p>
          {filter === 'todo' && <button type="button" className="btn-buy" onClick={() => setFilter('all')}>Look through all parts</button>}
        </div>
      ) : (
        <div className="mx-auto max-w-7xl px-4 py-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          {/* photos */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-sm font-bold text-onyx/70">
              <span>Part {index + 1} of {list.length}</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => go(-1)} className="rounded-lg bg-white border border-onyx/20 px-3 py-1 hover:border-brand">← Back</button>
                <button type="button" onClick={() => go(1)} className="rounded-lg bg-white border border-onyx/20 px-3 py-1 hover:border-brand">Skip →</button>
              </span>
            </div>
            <div className="aspect-square rounded-2xl bg-white border border-onyx/15 overflow-hidden flex items-center justify-center">
              {item.images[photo] ? (
                <a href={item.images[photo].original} target="_blank" rel="noreferrer" title="Open the full-size photo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.images[photo].large} alt={item.title} className="max-h-full max-w-full object-contain"
                    onError={(e) => { const img = e.currentTarget; if (img.src !== item.images[photo].original) img.src = item.images[photo].original; }} />
                </a>
              ) : (
                <span className="text-onyx/50 text-lg">No photo</span>
              )}
            </div>
            {item.images.length > 1 && (
              <div className="flex gap-2 flex-wrap">
                {item.images.map((im, i) => (
                  <button key={i} type="button" onClick={() => setPhoto(i)}
                    className={`h-16 w-16 rounded-lg overflow-hidden border-2 bg-white ${i === photo ? 'border-brand' : 'border-transparent'}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={im.large} alt="" className="h-full w-full object-contain" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* the questions */}
          <div className="space-y-5">
            <div className="space-y-1">
              <div className="flex flex-wrap gap-2 text-sm font-bold">
                {item.partNumber && <span className="rounded bg-white border border-onyx/20 px-2 py-0.5">#{item.partNumber}</span>}
                <span className="rounded bg-white border border-onyx/20 px-2 py-0.5">${item.price.toFixed(2)}</span>
                {item.mcintyreMade && <span className="rounded bg-matador text-white px-2 py-0.5">McIntyre Made</span>}
                {review && <span className={`rounded px-2 py-0.5 text-white ${review.status === 'approved' ? 'bg-brand' : 'bg-[#B7791F]'}`}>
                  {review.status === 'approved' ? '✓ Approved' : '✎ Fixed'}{review.by ? ` by ${review.by}` : ''} {new Date(review.at).toLocaleDateString()}
                </span>}
              </div>
              <h1 className="text-2xl">{item.title}</h1>
              {item.facts.map((f) => <p key={f.label} className="text-sm"><strong>Supplier’s {f.label.toLowerCase()}:</strong> {f.value}</p>)}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {!item.mcintyreMade && (
                  // same address the order emails use: Golden Star's store, by the part's handle
                  <a href={`https://goldenstarauto.site/products/${encodeURIComponent(item.handle)}`} target="_blank" rel="noreferrer"
                    className="rounded-lg bg-white border-2 border-brand px-3 py-1.5 text-sm font-bold no-underline text-brand-dark hover:bg-brand hover:text-white">
                    Open on Golden Star ↗
                  </a>
                )}
                <a href={`/parts/${item.handle}`} target="_blank" rel="noreferrer" className="text-sm">Open the part’s page on our site ↗</a>
              </div>
            </div>

            <div className="rounded-xl bg-white border-2 border-onyx/15 p-4">
              <div className="text-sm font-bold uppercase tracking-wide text-onyx/60">{review ? 'The site uses Dad’s answer' : 'The site currently thinks'}</div>
              <div className="text-lg font-bold">{summary(current)}</div>
              {review?.notes && <div className="mt-1 text-sm">📝 {review.notes}</div>}
              {review?.siteNote && <div className="mt-1 text-sm">💬 Customers see: {review.siteNote}</div>}
              {review && (!same(current.cells, guessCells) || !same(review.areas, item.guess.areas)) && (
                <div className="mt-1 text-sm text-onyx/60">Guess from the title was: {summary(draftFrom(item))}</div>
              )}
            </div>

            <fieldset className="space-y-2">
              <legend className="font-bold text-lg">Fits these cars <span className="text-sm font-normal text-onyx/60">(tap a year or a body style to fill its whole column or row; keys 1, 2, 3 for years)</span></legend>
              <div className="rounded-xl bg-white border-2 border-onyx/15 overflow-hidden">
                <table className="w-full text-base">
                  <thead>
                    <tr className="bg-onyx/5">
                      <th className="text-left px-3 py-2 font-bold">Body style</th>
                      {YEARS.map((y) => {
                        const group = yearCells(y);
                        const on = group.filter((c) => draft.cells.includes(c)).length;
                        return (
                          <th key={y} className="px-1 py-2 w-[22%]">
                            <button type="button" onClick={() => toggleCells(group)}
                              className={`w-full rounded-lg border-2 px-2 py-2 text-lg font-bold ${on === group.length ? 'bg-brand border-brand text-white' : on ? 'bg-brand-light border-brand text-brand-dark' : 'bg-white border-onyx/25'}`}>
                              {y}
                              <span className="block text-xs font-normal">{on === group.length ? 'all styles' : on ? `${on} style${on > 1 ? 's' : ''}` : 'doesn’t fit'}</span>
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {bodies.map((b) => (
                      <tr key={b.id} className="border-t border-onyx/10">
                        <th className="text-left px-3 py-1 font-normal">
                          <button type="button" onClick={() => toggleCells(bodyCells(b.id))} className="text-left font-bold hover:text-brand" title={`${b.note ? b.note + '. ' : ''}Tap to switch every year`}>
                            {b.name}
                          </button>
                        </th>
                        {YEARS.map((y) => {
                          const c = cell(y, b.id);
                          if (!bodiesForYear(y).includes(b.id as never)) return <td key={y} className="text-center text-onyx/40 text-sm">not made</td>;
                          const on = draft.cells.includes(c);
                          const wasGuess = guessCells.includes(c);
                          return (
                            <td key={y} className="px-1 py-1 text-center">
                              <label className={`mx-auto flex h-11 w-full max-w-[110px] items-center justify-center rounded-lg border-2 cursor-pointer text-xl font-bold select-none ${on ? 'bg-brand border-brand text-white' : 'bg-white border-onyx/20 text-onyx/30 hover:border-brand'} ${on !== wasGuess ? 'ring-4 ring-[#E8A317]/70' : ''}`}>
                                <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleCells([c])} aria-label={`${y} ${b.name}`} />
                                {on ? '✓' : '·'}
                              </label>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="font-bold text-lg">Area of the car <span className="text-sm font-normal text-onyx/60">(where the planner lists it)</span></legend>
              <div className="flex flex-wrap gap-2">
                {areas.map((a) => {
                  const on = draft.areas.includes(a.id);
                  return (
                    <label key={a.id} className={chip(on, item.guess.areas.includes(a.id))}>
                      <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleArea(a.id)} />
                      {on ? '✓ ' : ''}{a.name}
                    </label>
                  );
                })}
              </div>
              {!draft.areas.length && <p className="text-sm text-onyx/70">No area: the part still shows in searches, but not under an area in the planner.</p>}
            </fieldset>

            <label className={`flex items-center gap-3 rounded-xl border-2 p-3 cursor-pointer ${draft.notTriFive ? 'border-matador bg-matador/10' : 'border-onyx/15 bg-white'}`}>
              <input type="checkbox" className="h-5 w-5 accent-[#A81E2A]" checked={draft.notTriFive} onChange={(e) => setDraft({ ...draft, notTriFive: e.target.checked })} />
              <span><strong>Not a Tri-Five part.</strong> Hide it from the ’55–’57 catalog.</span>
            </label>

            <label className="block space-y-1">
              <span className="font-bold text-lg">Dad’s notes <span className="text-sm font-normal text-onyx/60">(just for us: anything worth knowing: fit issues, what else you need, what it’s called in the shop)</span></span>
              <textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} rows={3}
                className="w-full rounded-xl border-2 border-onyx/20 p-3 bg-white" placeholder="e.g. Fits ’55–’56 only; the ’57 bracket is different" />
            </label>

            <label className="block space-y-1">
              <span className="font-bold text-lg">Note for customers <span className="text-sm font-normal text-onyx/60">(shown on the part’s page under “Fits”)</span></span>
              <textarea value={draft.siteNote} onChange={(e) => setDraft({ ...draft, siteNote: e.target.value })} rows={2}
                className="w-full rounded-xl border-2 border-onyx/20 p-3 bg-white" placeholder="e.g. Must be modified to fit 4-door body styles." />
            </label>

            <div className="sticky bottom-0 -mx-4 px-4 py-3 bg-ivory/95 backdrop-blur border-t border-onyx/10 flex flex-wrap items-center gap-3">
              {review && !changed ? (
                <button type="button" onClick={() => go(1)} className="btn bg-brand text-white flex-1">Already saved. Next part →</button>
              ) : (
                <button type="button" onClick={save} disabled={saving || !!problem}
                  className={`btn flex-1 text-white disabled:opacity-50 ${changed ? 'bg-[#B7791F] hover:bg-[#975A16]' : 'bg-brand hover:bg-brand-dark'}`}>
                  {saving ? 'Saving…' : changed ? '✎ Update: save the fix (Enter)' : '✓ Correct: approve (A)'}
                </button>
              )}
              {changed && <button type="button" onClick={() => setDraft(current)} className="btn bg-white border-2 border-onyx/20 text-onyx">Undo changes</button>}
              {review && !changed && <button type="button" onClick={clearReview} className="text-sm underline text-onyx/70">Clear this answer</button>}
              {problem && <p className="w-full text-matador font-bold">{problem}</p>}
              {message && <p role="status" className={`w-full text-sm font-bold ${message.kind === 'error' ? 'text-matador' : 'text-brand-dark'}`}>{message.text}</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
