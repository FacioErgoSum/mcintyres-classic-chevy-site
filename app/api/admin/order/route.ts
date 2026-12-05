import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { currentAdmin } from '@/lib/admin';
import { isStatus, updateOrder } from '@/lib/order-admin';

export const dynamic = 'force-dynamic';

// Admin edits to one order:
//   { id, status: 'ordered' }        paid / ordered / shipped / delivered / cancelled
//   { id, supplierBilled: 181.85 }   what Golden Star's invoice came to (null clears it)
//   { id, note: '…' }
export async function POST(req: Request) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { id?: unknown; status?: unknown; supplierBilled?: unknown; note?: unknown } | null;
  const id = typeof body?.id === 'string' && /^cs_(live|test)_\w+$/.test(body.id) ? body.id : '';
  if (!id) return NextResponse.json({ error: 'No such order' }, { status: 404 });

  const patch: Parameters<typeof updateOrder>[1] = {};
  if (body?.status !== undefined) {
    if (!isStatus(body.status)) return NextResponse.json({ error: 'Unknown status.' }, { status: 400 });
    patch.status = body.status;
  }
  if (body?.supplierBilled !== undefined) {
    if (body.supplierBilled === null || body.supplierBilled === '') patch.supplierBilled = null;
    else {
      const v = Math.round(Number(body.supplierBilled) * 100) / 100;
      if (!Number.isFinite(v) || v < 0 || v > 100000) return NextResponse.json({ error: 'Enter an amount between $0 and $100,000.' }, { status: 400 });
      patch.supplierBilled = v;
    }
  }
  if (body?.note !== undefined) patch.note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 1000) : null;
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });

  try {
    await updateOrder(id, patch);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Saving failed.' }, { status: 500 });
  }
  console.log(`[admin] ${admin.email} changed order ${id}: ${JSON.stringify(patch)}`);
  revalidatePath('/admin/orders');
  return NextResponse.json({ ok: true });
}
