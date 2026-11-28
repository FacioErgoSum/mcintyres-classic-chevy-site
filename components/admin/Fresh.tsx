import { ageLabel, freshness } from '@/lib/margins';

const STYLE = {
  fresh: 'bg-brand-light text-brand-dark',
  aging: 'bg-amber-100 text-amber-900 border border-amber-400',
  stale: 'bg-matador/10 text-matador-dark border border-matador',
  never: 'bg-onyx/10 text-onyx/70',
} as const;

/** "4 days ago" in green, amber or red depending on how out of date it is. */
export default function Fresh({ kind, at, now }: { kind: 'stock' | 'price'; at: string | null; now?: number }) {
  const f = freshness(kind, at, now);
  return (
    <span title={at ? new Date(at).toLocaleString() : 'Never checked'} className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-sm font-bold ${STYLE[f]}`}>
      {ageLabel(at, now)}
    </span>
  );
}
