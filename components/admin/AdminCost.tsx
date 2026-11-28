'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { marginOf, pct, usd } from '@/lib/margins';

// Fine print under a part's price in lists: our cost and margin, for admins only.
// Every row on a page asks at once, so the requests are batched into one call, and
// once the server says "not an admin" nothing more is asked for until the page reloads.

type Cost = { cost: number | null; price: number | null };
const cache = new Map<string, Cost | null>();
let queue: { handle: string; done: (c: Cost | null) => void }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let admin: Promise<boolean> | null = null; // null = not checked yet

function signedIn(): Promise<boolean> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return Promise.resolve(false);
  return supabaseBrowser()
    .auth.getSession()
    .then(({ data }) => !!data.session)
    .catch(() => false);
}

async function flush() {
  timer = null;
  const batch = queue;
  queue = [];
  const handles = [...new Set(batch.map((b) => b.handle))];
  let costs: Record<string, Cost> = {};
  try {
    const res = await fetch('/api/admin/costs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handles }), cache: 'no-store' });
    if (res.status === 404) admin = Promise.resolve(false);
    else if (res.ok) costs = (await res.json()).costs || {};
  } catch {}
  for (const h of handles) cache.set(h, costs[h] ?? null);
  for (const b of batch) b.done(cache.get(b.handle) ?? null);
}

function load(handle: string): Promise<Cost | null> {
  if (cache.has(handle)) return Promise.resolve(cache.get(handle)!);
  admin ??= signedIn();
  return admin.then(
    (ok) =>
      ok
        ? new Promise<Cost | null>((done) => {
            queue.push({ handle, done });
            timer ??= setTimeout(flush, 30);
          })
        : null,
  );
}

export default function AdminCost({ handle, price }: { handle: string; price: number }) {
  const [c, setC] = useState<Cost | null>(null);
  useEffect(() => {
    let live = true;
    load(handle).then((v) => live && setC(v));
    return () => {
      live = false;
    };
  }, [handle]);
  if (!c || c.cost == null) return null;
  const m = marginOf(c.price ?? price, c.cost);
  return (
    <span className="block text-sm text-onyx/60" title="Only admins see this">
      Cost {usd(c.cost)}
      {m && (
        <>
          {' · '}
          <span className={m.pct < 0.1 - 0.0005 ? 'font-bold text-matador' : ''}>
            margin {usd(m.dollars)} ({pct(m.pct, 0)})
          </span>
        </>
      )}
    </span>
  );
}
