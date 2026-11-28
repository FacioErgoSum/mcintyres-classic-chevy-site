import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { allPartsAsGuessed } from '@/lib/catalog';
import { AREAS } from '@/lib/areas';
import { BODIES } from '@/lib/fitment';
import { loadReviews } from '@/lib/reviews';
import ReviewGame, { type ReviewItem } from '@/components/ReviewGame';

// Dad's fitment check: every Tri-Five part, one at a time. Only on your own computer.
export const metadata: Metadata = { title: 'Fitment check', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function ReviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  const parts = await allPartsAsGuessed();
  const order = new Map<string, number>(AREAS.map((a, i) => [a.id, i]));
  const items: ReviewItem[] = parts
    .map((p) => ({
      handle: p.handle,
      title: p.title,
      name: p.name,
      partNumber: p.partNumber,
      price: p.price,
      images: p.images.slice(0, 8).map((i) => ({ large: i.large, original: i.original })),
      facts: p.facts.filter((f) => /Years|Placement|Note/.test(f.label)),
      mcintyreMade: p.mcintyreMade,
      guess: { fit: Object.fromEntries(p.fitment.years.map((y) => [y, p.fitment.bodies])), areas: p.areas },
    }))
    // similar parts side by side: by area of the car, then by name
    .sort((a, b) => (order.get(a.guess.areas[0]) ?? 99) - (order.get(b.guess.areas[0]) ?? 99) || a.title.localeCompare(b.title));

  return (
    <ReviewGame
      items={items}
      initialReviews={loadReviews()}
      bodies={BODIES.map((b) => ({ id: b.id, name: b.name, note: b.note }))}
      areas={AREAS.map((a) => ({ id: a.id, name: a.name }))}
    />
  );
}
