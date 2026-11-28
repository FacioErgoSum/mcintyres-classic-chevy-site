'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { AdminPart } from '@/lib/admin-catalog';
import { supabaseBrowser } from '@/lib/supabase/client';
import PartEditor from './PartEditor';

// Shown on a part page only to admins (ADMIN_EMAILS). The page itself stays cached
// for customers; this asks the server after it loads, and only if someone is signed in.
export default function AdminPartPanel({ handle }: { handle: string }) {
  const [part, setPart] = useState<AdminPart | null>(null);

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return;
    let live = true;
    supabaseBrowser()
      .auth.getSession()
      .then(({ data }) => {
        if (!data.session) return null;
        return fetch(`/api/admin/part?handle=${encodeURIComponent(handle)}`, { cache: 'no-store' });
      })
      .then((res) => (res && res.ok ? res.json() : null))
      .then((json) => live && json?.part && setPart(json.part))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [handle]);

  if (!part) return null;
  return (
    <section aria-label="Admin: price and margin" className="space-y-4 rounded-xl border-[3px] border-dashed border-matador bg-ivory p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl">Admin: price & margin</h2>
        <Link href="/admin/prices" className="text-base font-bold">
          All prices →
        </Link>
      </div>
      <p className="text-sm text-onyx/70">Only you see this box. Customers see the page as usual.</p>
      <PartEditor part={part} />
    </section>
  );
}
