import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { currentAdmin } from '@/lib/admin';
import { adminPart, setPrice, setStock, unlockPrice } from '@/lib/admin-catalog';
import { forgetCachedParts } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

// Admin edits to one part:
//   { handle, price: 123.95 }  sets our price and locks it (upload won't overwrite it)
//   { handle, unlock: true }   hands the price back to pricing.js on the next upload
//   { handle, stockQty: 0 }    sets Golden Star's stock by hand (0 = out of stock)
export async function POST(req: Request) {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = (await req.json().catch(() => null)) as { handle?: unknown; price?: unknown; unlock?: unknown; stockQty?: unknown } | null;
  const handle = typeof body?.handle === 'string' ? body.handle : '';
  if (!handle || !(await adminPart(handle))) return NextResponse.json({ error: 'No such part' }, { status: 404 });

  try {
    if (body?.price !== undefined) {
      const price = Math.round(Number(body.price) * 100) / 100;
      if (!Number.isFinite(price) || price < 0.5 || price > 100000) {
        return NextResponse.json({ error: 'Enter a price between $0.50 and $100,000.' }, { status: 400 });
      }
      await setPrice(handle, price);
    } else if (body?.unlock === true) {
      await unlockPrice(handle);
    } else if (body?.stockQty !== undefined) {
      const qty = Number(body.stockQty);
      if (!Number.isInteger(qty) || qty < 0 || qty > 9999) return NextResponse.json({ error: 'Enter a whole number of parts, 0 or more.' }, { status: 400 });
      await setStock(handle, qty);
    } else {
      return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Saving failed.' }, { status: 500 });
  }

  console.log(`[admin] ${admin.email} changed ${handle}: ${JSON.stringify({ price: body?.price, unlock: body?.unlock, stockQty: body?.stockQty })}`);
  forgetCachedParts();
  revalidatePath(`/parts/${handle}`);
  revalidatePath('/parts');
  revalidatePath('/mcintyre-made');
  revalidatePath('/');
  return NextResponse.json({ part: await adminPart(handle) });
}
