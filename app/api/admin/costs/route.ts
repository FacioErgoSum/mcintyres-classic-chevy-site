import { NextResponse } from 'next/server';
import { currentAdmin } from '@/lib/admin';
import { adminCosts } from '@/lib/admin-catalog';

export const dynamic = 'force-dynamic';

// { handles: [...] } -> { costs: { handle: { cost, price } } }, for admins only.
// Everyone else gets a plain 404, and the fine print never shows.
export async function POST(req: Request) {
  if (!(await currentAdmin())) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { handles?: unknown } | null;
  const handles = Array.isArray(body?.handles) ? body.handles.filter((h): h is string => typeof h === 'string' && h.length < 300).slice(0, 1000) : [];
  return NextResponse.json({ costs: handles.length ? await adminCosts(handles) : {} }, { headers: { 'Cache-Control': 'private, no-store' } });
}
