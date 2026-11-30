import 'server-only';
import { supabaseAdmin } from './supabase/server';
import { shipClass, type ShipClass } from './shipping';
import { shortYears } from './years';
import { isQuoteOnly } from './catalog';

// Admin-only reads and writes of the products table, with the secret key.
// Never import this from a page a customer can see without checking currentAdmin() first.

export type AdminPart = {
  handle: string;
  partNumber: string | null;
  name: string;
  supplier: string; // 'golden_star', 'mcintyre', ...
  line: string; // 'tri-five' or another vehicle line
  published: boolean;
  price: number | null; // what we charge
  cost: number | null; // what we pay (Golden Star dealer price, or Dad's cost for McIntyre-Made)
  gsRetail: number | null; // Golden Star's public price when last scraped
  locked: boolean; // hand-set price: `npm run upload` leaves it alone
  freight: boolean;
  ship: ShipClass; // freight, long (oversize ground) or ground
  shell: boolean; // complete body shell: cost + 5% instead of 15%
  scrapedAt: string | null; // when Golden Star's price was last read
  updatedAt: string | null; // when the row was last changed (upload or edit)
  stock: { status: string | null; qty: number | null; text: string | null; checkedAt: string | null };
};

type Row = {
  handle: string;
  supplier_id: string;
  part_number: string | null;
  title: string;
  plain_name: string | null;
  description?: string | null;
  vehicle_line: string | null;
  is_published: boolean | null;
  retail_price: number | null;
  supplier_retail_price: number | null;
  cost: number | null;
  price_locked: boolean | null;
  scraped_at: string | null;
  updated_at: string | null;
  stock_status: string | null;
  stock_qty: number | null;
  stock_text: string | null;
  stock_checked_at: string | null;
  product_categories?: { category_path: string }[];
};

const COLUMNS =
  'handle, supplier_id, part_number, title, plain_name, description, vehicle_line, is_published, retail_price, supplier_retail_price, cost, price_locked, scraped_at, updated_at, stock_status, stock_qty, stock_text, stock_checked_at, product_categories(category_path)';

const num = (v: unknown) => (v == null || v === '' ? null : Number(v));

function toAdmin(r: Row): AdminPart {
  const price = num(r.retail_price);
  return {
    handle: r.handle,
    partNumber: r.part_number,
    name: shortYears(r.plain_name || r.title),
    supplier: r.supplier_id,
    line: r.supplier_id === 'mcintyre' ? 'tri-five' : r.vehicle_line || 'tri-five',
    published: !!r.is_published,
    price,
    cost: num(r.cost),
    gsRetail: num(r.supplier_retail_price),
    locked: !!r.price_locked,
    ...(() => {
      const ship: ShipClass = r.supplier_id === 'mcintyre' ? 'ground' : shipClass(r.title, price ?? 0, r.description);
      return { ship, freight: ship === 'freight' };
    })(),
    shell: isQuoteOnly(r.title, (r.product_categories || []).map((c) => c.category_path)),
    scrapedAt: r.scraped_at,
    updatedAt: r.updated_at,
    stock: { status: r.stock_status, qty: r.stock_qty, text: r.stock_text, checkedAt: r.stock_checked_at },
  };
}

function db() {
  const sb = supabaseAdmin();
  if (!sb) throw new Error('SUPABASE_SECRET_KEY is not set: the admin pages need it.');
  return sb;
}

/** Every Tri-Five part (published or hidden) and McIntyre-Made part. */
export async function adminTriFive(): Promise<AdminPart[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db()
      .from('products')
      .select(COLUMNS)
      .or('vehicle_line.eq.tri-five,vehicle_line.is.null,supplier_id.eq.mcintyre')
      .order('title')
      .range(from, from + 999);
    if (error) throw new Error(`Supabase: ${error.message}`);
    rows.push(...(data as unknown as Row[]));
    if (!data || data.length < 1000) break;
  }
  return rows.map(toAdmin);
}

/** Other makes are ~10,000 parts, so they're searched rather than listed. */
export async function adminSearchOther(q: string, limit = 200): Promise<AdminPart[]> {
  const term = q.replace(/[,()%*\\]/g, ' ').trim();
  if (!term) return [];
  const { data, error } = await db()
    .from('products')
    .select(COLUMNS)
    .not('vehicle_line', 'is', null)
    .neq('vehicle_line', 'tri-five')
    .or(`title.ilike.%${term}%,part_number.ilike.%${term}%`)
    .order('title')
    .limit(limit);
  if (error) throw new Error(`Supabase: ${error.message}`);
  return (data as unknown as Row[]).map(toAdmin);
}

export async function adminPart(handle: string): Promise<AdminPart | null> {
  const { data, error } = await db().from('products').select(COLUMNS).eq('handle', handle).maybeSingle();
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data ? toAdmin(data as unknown as Row) : null;
}

/** Sets our price by hand and locks it so the next `npm run upload` keeps it. */
export async function setPrice(handle: string, price: number) {
  const { error } = await db()
    .from('products')
    .update({ retail_price: price, price_locked: true, updated_at: new Date().toISOString() })
    .eq('handle', handle);
  if (error) throw new Error(`Supabase: ${error.message}`);
}

/** Hands the price back to pricing.js: the next `npm run upload` resets it. */
export async function unlockPrice(handle: string) {
  const { error } = await db().from('products').update({ price_locked: false, updated_at: new Date().toISOString() }).eq('handle', handle);
  if (error) throw new Error(`Supabase: ${error.message}`);
}

/**
 * Stock set by hand (e.g. Golden Star said on the phone it's out). It counts as a
 * fresh stock check, and the next `npm run stock` replaces it.
 */
export async function setStock(handle: string, qty: number) {
  const n = Math.max(0, Math.floor(qty));
  const { error } = await db()
    .from('products')
    .update({
      stock_status: n > 0 ? 'in' : 'out',
      stock_qty: n,
      stock_text: n > 0 ? `${n} in stock (set by hand)` : 'Out of stock (set by hand)',
      stock_checked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(), // tells cached catalogs on other servers to reload
    })
    .eq('handle', handle);
  if (error) throw new Error(`Supabase: ${error.message}`);
}

/** Cost and current price for a batch of parts, for the fine print in part lists. */
export async function adminCosts(handles: string[]): Promise<Record<string, { cost: number | null; price: number | null }>> {
  const out: Record<string, { cost: number | null; price: number | null }> = {};
  for (let i = 0; i < handles.length; i += 200) {
    const { data, error } = await db().from('products').select('handle, cost, retail_price').in('handle', handles.slice(i, i + 200));
    if (error) throw new Error(`Supabase: ${error.message}`);
    for (const r of (data || []) as { handle: string; cost: number | null; retail_price: number | null }[]) {
      out[r.handle] = { cost: num(r.cost), price: num(r.retail_price) };
    }
  }
  return out;
}
