import { NextResponse } from 'next/server';
import { currentAdmin } from '@/lib/admin';
import { adminPart } from '@/lib/admin-catalog';

export const dynamic = 'force-dynamic';

// Cost, margin and freshness for one part, for the admin box on the part page.
// Everyone who isn't an admin gets a plain 404.
export async function GET(req: Request) {
  if (!(await currentAdmin())) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const handle = new URL(req.url).searchParams.get('handle') || '';
  const part = handle ? await adminPart(handle) : null;
  if (!part) return NextResponse.json({ error: 'No such part' }, { status: 404 });
  return NextResponse.json({ part }, { headers: { 'Cache-Control': 'private, no-store' } });
}
