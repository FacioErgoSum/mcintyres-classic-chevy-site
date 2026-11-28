import { NextResponse } from 'next/server';
import { allPartsAsGuessed } from '@/lib/catalog';
import { cleanReview, saveReview } from '@/lib/reviews';

// Saves one answer from the /review page into data/fitment-review.json.
// Only while running on your own computer (npm run dev): a deployed site can't write files.
export async function POST(req: Request) {
  if (process.env.NODE_ENV === 'production') return NextResponse.json({ error: 'Reviews are saved only on your own computer (npm run dev).' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { handle?: string; review?: unknown } | null;
  if (!body?.handle) return NextResponse.json({ error: 'No part given.' }, { status: 400 });
  const part = (await allPartsAsGuessed()).find((p) => p.handle === body.handle);
  if (!part) return NextResponse.json({ error: 'That part is not in the Tri-Five catalog.' }, { status: 404 });
  if (body.review === null) {
    saveReview(part.handle, null);
    return NextResponse.json({ ok: true, review: null });
  }
  const review = cleanReview(body.review, part.title);
  if (typeof review === 'string') return NextResponse.json({ error: review }, { status: 400 });
  saveReview(part.handle, review);
  return NextResponse.json({ ok: true, review });
}
