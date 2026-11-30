'use client';
import Link from 'next/link';
import { Fragment, useMemo, useState } from 'react';
import type { AdminPart } from '@/lib/admin-catalog';
import { MIN_MARGIN, ageDays, freshness, marginOf, offRetail, pct, usd } from '@/lib/margins';
import Fresh from './Fresh';
import { SHIP_NAME } from '@/lib/ship-names';
import PartEditor from './PartEditor';

type SortKey = 'name' | 'price' | 'cost' | 'margin' | 'marginPct' | 'off' | 'priceAge' | 'stockAge' | 'stock';
const FILTERS = {
  all: { label: 'All', test: () => true },
  low: { label: `Under ${pct(MIN_MARGIN, 0)} margin`, test: (p: AdminPart) => { const m = marginOf(p.price, p.cost); return !!m && m.pct < MIN_MARGIN - 0.0005; } },
  nocost: { label: 'No cost on file', test: (p: AdminPart) => p.cost == null },
  locked: { label: 'Set by hand', test: (p: AdminPart) => p.locked },
  discounted: { label: 'Under GS retail', test: (p: AdminPart) => (offRetail(p.price, p.gsRetail) ?? 0) > 0.0005 },
  staleStock: { label: 'Stock out of date', test: (p: AdminPart) => p.supplier !== 'mcintyre' && freshness('stock', p.stock.checkedAt) !== 'fresh' },
  out: { label: 'Out of stock', test: (p: AdminPart) => p.stock.status === 'out' },
  hidden: { label: 'Hidden', test: (p: AdminPart) => !p.published },
} as const;
type FilterKey = keyof typeof FILTERS;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export default function PriceTable({ parts: initial }: { parts: AdminPart[] }) {
  const [parts, setParts] = useState(initial);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'marginPct', dir: 1 });
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(100);

  const summary = useMemo(() => {
    const live = parts.filter((p) => p.published);
    const margins = live.map((p) => marginOf(p.price, p.cost)).filter((m): m is NonNullable<typeof m> => !!m);
    const stockDates = live.filter((p) => p.supplier !== 'mcintyre').map((p) => p.stock.checkedAt).filter((d): d is string => !!d).sort();
    const priceDates = live.filter((p) => p.supplier !== 'mcintyre').map((p) => p.scrapedAt).filter((d): d is string => !!d).sort();
    return {
      live: live.length,
      avgPct: avg(margins.map((m) => m.pct)),
      low: live.filter(FILTERS.low.test).length,
      discounted: live.filter(FILTERS.discounted.test).length,
      locked: live.filter((p) => p.locked).length,
      out: live.filter((p) => p.stock.status === 'out').length,
      oldestStock: stockDates[0] ?? null,
      newestStock: stockDates[stockDates.length - 1] ?? null,
      oldestPrice: priceDates[0] ?? null,
    };
  }, [parts]);

  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const value = (p: AdminPart): number | string => {
      const m = marginOf(p.price, p.cost);
      switch (sort.key) {
        case 'name': return p.name.toLowerCase();
        case 'price': return p.price ?? -1;
        case 'cost': return p.cost ?? -1;
        case 'margin': return m?.dollars ?? -1e9;
        case 'marginPct': return m?.pct ?? -1e9;
        case 'off': return offRetail(p.price, p.gsRetail) ?? -1e9;
        case 'priceAge': return ageDays(p.scrapedAt) ?? 1e9;
        case 'stockAge': return ageDays(p.stock.checkedAt) ?? 1e9;
        case 'stock': return p.stock.status === 'out' ? -1 : p.stock.qty ?? 1e9;
      }
    };
    return parts
      .filter(FILTERS[filter].test)
      .filter((p) => words.every((w) => `${p.name} ${p.partNumber ?? ''} ${p.handle}`.toLowerCase().includes(w)))
      .sort((a, b) => {
        const x = value(a), y = value(b);
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
  }, [parts, q, filter, sort]);

  const th = (key: SortKey, label: string, right = true) => (
    <th scope="col" className={`whitespace-nowrap px-2 py-2 ${right ? 'text-right' : 'text-left'}`} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="font-bold underline-offset-2 hover:underline" onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : 1 }))}>
        {label}
        {sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Parts on the site', String(summary.live)],
          ['Average margin', pct(summary.avgPct)],
          [`Under ${pct(MIN_MARGIN, 0)} margin`, String(summary.low)],
          ['Priced under GS retail', String(summary.discounted)],
          ['Prices set by hand', String(summary.locked)],
          ['Out of stock', String(summary.out)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-ivory p-3">
            <dt className="text-sm font-bold uppercase tracking-wide text-onyx/65">{label}</dt>
            <dd className="text-2xl font-bold">{value}</dd>
          </div>
        ))}
        <div className="rounded-xl bg-ivory p-3">
          <dt className="text-sm font-bold uppercase tracking-wide text-onyx/65">Stock last checked</dt>
          <dd className="text-lg"><Fresh kind="stock" at={summary.oldestStock} /></dd>
        </div>
        <div className="rounded-xl bg-ivory p-3">
          <dt className="text-sm font-bold uppercase tracking-wide text-onyx/65">GS prices last read</dt>
          <dd className="text-lg"><Fresh kind="price" at={summary.oldestPrice} /></dd>
        </div>
      </dl>

      <div className="space-y-3">
        <label htmlFor="admin-q" className="sr-only">Search parts</label>
        <input id="admin-q" type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(100); }} placeholder="Search name or part number" className="w-full rounded-xl border-[3px] border-onyx px-4 py-3 text-lg" />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {(Object.keys(FILTERS) as FilterKey[]).map((k) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setLimit(100); }}
              className={`rounded-full border-2 px-3 py-1 text-base font-bold ${filter === k ? 'border-brand bg-brand text-white' : 'border-onyx/30 bg-white hover:bg-brand-light'}`}>
              {FILTERS[k].label} <span className="opacity-75">({parts.filter(FILTERS[k].test).length})</span>
            </button>
          ))}
        </div>
      </div>

      <div className="-mx-4 overflow-x-auto sm:mx-0">
        <table className="w-full min-w-[900px] border-collapse text-base">
          <thead className="border-b-[3px] border-onyx">
            <tr>
              {th('name', 'Part', false)}
              {th('price', 'Our price')}
              {th('cost', 'Cost')}
              <th scope="col" className="px-2 py-2 text-right">GS retail</th>
              {th('off', 'Under GS')}
              {th('margin', 'Margin $')}
              {th('marginPct', 'Margin %')}
              {th('priceAge', 'GS price read')}
              {th('stock', 'Stock')}
              {th('stockAge', 'Stock checked')}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((p) => {
              const m = marginOf(p.price, p.cost);
              const off = offRetail(p.price, p.gsRetail);
              const low = !!m && m.pct < MIN_MARGIN - 0.0005;
              return (
                <Fragment key={p.handle}>
                  <tr className={`border-b border-onyx/15 ${open === p.handle ? 'bg-brand-light/50' : 'hover:bg-ivory'}`}>
                    <td className="max-w-[22rem] px-2 py-2">
                      <button type="button" className="text-left font-bold text-brand hover:underline" aria-expanded={open === p.handle} onClick={() => setOpen(open === p.handle ? null : p.handle)}>
                        {p.name}
                      </button>
                      <div className="text-sm text-onyx/65">
                        {p.partNumber || '—'} · {SHIP_NAME[p.ship]}
                        {p.supplier === 'mcintyre' && ' · McIntyre-Made'}
                        {p.locked && ' · 🔒 set by hand'}
                        {!p.published && ' · hidden'}
                        {' · '}
                        <Link href={`/parts/${p.handle}`} target="_blank">view</Link>
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right font-bold">{usd(p.price)}</td>
                    <td className="px-2 py-2 text-right">{usd(p.cost)}</td>
                    <td className="px-2 py-2 text-right">{usd(p.gsRetail)}</td>
                    <td className={`px-2 py-2 text-right ${off != null && off < -0.0005 ? 'font-bold text-matador' : ''}`}>{off == null ? '—' : Math.abs(off) < 0.0005 ? 'same' : pct(off)}</td>
                    <td className={`px-2 py-2 text-right ${m && m.dollars < 0 ? 'font-bold text-matador' : ''}`}>{usd(m?.dollars)}</td>
                    <td className={`px-2 py-2 text-right font-bold ${low ? 'text-matador' : 'text-brand'}`}>{pct(m?.pct)}</td>
                    <td className="px-2 py-2 text-right">{p.supplier === 'mcintyre' ? '—' : <Fresh kind="price" at={p.scrapedAt} />}</td>
                    <td className="px-2 py-2 text-right whitespace-nowrap">{p.stock.status == null ? '—' : p.stock.status === 'out' ? <strong className="text-matador">Out</strong> : p.stock.qty === 10 && /10\+/.test(p.stock.text || '') ? '10+' : p.stock.qty}</td>
                    <td className="px-2 py-2 text-right">{p.supplier === 'mcintyre' ? '—' : <Fresh kind="stock" at={p.stock.checkedAt} />}</td>
                  </tr>
                  {open === p.handle && (
                    <tr className="border-b-[3px] border-brand bg-brand-light/30">
                      <td colSpan={10} className="px-2 py-4">
                        <PartEditor part={p} onChange={(next) => setParts((all) => all.map((x) => (x.handle === next.handle ? next : x)))} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-base">
        Showing {Math.min(limit, rows.length)} of {rows.length}.{' '}
        {rows.length > limit && (
          <button type="button" className="font-bold text-brand underline" onClick={() => setLimit((l) => l + 200)}>Show more</button>
        )}
      </p>
    </div>
  );
}
