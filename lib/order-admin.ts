import 'server-only';
import { supabaseAdmin } from './supabase/server';
import { REINVEST_SHARE, stripeFeeEstimate } from './margins';
import { orderNumber } from './order-number';

// Orders with their money worked out, for /admin/orders. Admin only: check
// currentAdmin() before calling anything here.
//
// For each order:
//   kept      = total paid − sales tax (it's the state's)
//   costs     = what the supplier billed us (typed in from the invoice), or until
//               then item costs + the shipping the customer paid (our shipping
//               prices are built from Golden Star's real charges)
//   margin    = kept − Stripe's fee − costs
//   reinvest  = REINVEST_SHARE of a positive margin
//   profit    = margin − reinvest

export type AdminOrderItem = { name: string; partNumber: string | null; qty: number; unit: number; unitCost: number | null; kind: string | null; supplier: string | null };

export type AdminOrder = {
  id: string;
  number: string;
  created: string;
  status: string;
  customer: string;
  shipToState: string;
  live: boolean;
  note: string | null;
  items: AdminOrderItem[];
  paid: { items: number; shipping: number; tax: number; total: number };
  stripeFee: number;
  stripeFeeEstimated: boolean;
  costs: number;
  costsEstimated: boolean;
  costsIncomplete: boolean; // some item has no known cost (e.g. Printful merch)
  supplierBilled: number | null;
  margin: number;
  marginPct: number; // of what we kept
  reinvest: number;
  profit: number;
};

export type OrderTotals = { count: number; revenue: number; fees: number; costs: number; margin: number; marginPct: number; reinvest: number; profit: number; estimated: number };

const n = (v: unknown) => (v == null || v === '' ? null : Number(v));
const r2 = (x: number) => Math.round(x * 100) / 100;

type Row = {
  id: string;
  created_at: string;
  status: string | null;
  customer_name: string | null;
  ship_to: { name?: string; address?: { state?: string } } | null;
  items_total: number | null;
  shipping_total: number | null;
  tax_total: number | null;
  total: number | null;
  live: boolean;
  stripe_fee?: number | null;
  supplier_billed?: number | null;
  admin_note?: string | null;
  order_items: { name: string; part_number: string | null; qty: number; unit_price: number; unit_cost?: number | null; kind: string | null; supplier: string | null; handle: string | null }[];
};

export function orderMoney(row: Row, costByHandle: Map<string, number> = new Map()): AdminOrder {
  const paid = { items: n(row.items_total) ?? 0, shipping: n(row.shipping_total) ?? 0, tax: n(row.tax_total) ?? 0, total: n(row.total) ?? 0 };
  const items: AdminOrderItem[] = row.order_items.map((i) => ({
    name: i.name,
    partNumber: i.part_number,
    qty: i.qty,
    unit: Number(i.unit_price),
    unitCost: n(i.unit_cost) ?? (i.handle ? costByHandle.get(i.handle) ?? null : null),
    kind: i.kind,
    supplier: i.supplier,
  }));
  const fee = n(row.stripe_fee);
  const stripeFee = fee ?? stripeFeeEstimate(paid.total);
  const billed = n(row.supplier_billed);
  const costsIncomplete = billed == null && items.some((i) => i.unitCost == null);
  const costs = billed ?? r2(items.reduce((s, i) => s + (i.unitCost ?? 0) * i.qty, 0) + paid.shipping);
  const margin = r2(paid.total - paid.tax - stripeFee - costs);
  const reinvest = r2(Math.max(0, margin) * REINVEST_SHARE);
  return {
    id: row.id,
    number: orderNumber(row.id),
    created: row.created_at,
    status: row.status || 'paid',
    customer: row.ship_to?.name || row.customer_name || '—',
    shipToState: row.ship_to?.address?.state || '',
    live: row.live,
    note: row.admin_note ?? null,
    items,
    paid,
    stripeFee,
    stripeFeeEstimated: fee == null,
    costs,
    costsEstimated: billed == null,
    costsIncomplete,
    supplierBilled: billed,
    margin,
    marginPct: paid.total - paid.tax > 0 ? margin / (paid.total - paid.tax) : 0,
    reinvest,
    profit: r2(margin - reinvest),
  };
}

export function totalsOf(orders: AdminOrder[]): OrderTotals {
  const counted = orders.filter((o) => o.status !== 'cancelled');
  const sum = (f: (o: AdminOrder) => number) => r2(counted.reduce((s, o) => s + f(o), 0));
  const revenue = sum((o) => o.paid.total - o.paid.tax);
  const margin = sum((o) => o.margin);
  return {
    count: counted.length,
    revenue,
    fees: sum((o) => o.stripeFee),
    costs: sum((o) => o.costs),
    margin,
    marginPct: revenue > 0 ? margin / revenue : 0,
    reinvest: sum((o) => o.reinvest),
    profit: sum((o) => o.profit),
    estimated: counted.filter((o) => o.costsEstimated || o.stripeFeeEstimated).length,
  };
}

export async function adminOrders({ test = false } = {}): Promise<{ orders: AdminOrder[]; error?: string }> {
  const db = supabaseAdmin();
  if (!db) return { orders: [], error: 'SUPABASE_SECRET_KEY is not set.' };
  const full = '*, order_items(name, part_number, qty, unit_price, unit_cost, kind, supplier, handle)';
  let res = await db.from('orders').select(full).eq('live', !test).order('created_at', { ascending: false }).limit(500);
  let migrated = true;
  if (res.error && /unit_cost/.test(res.error.message)) {
    // supabase/2026-12-order-margins.sql not run yet: costs come from today's prices.
    migrated = false;
    res = await db.from('orders').select('*, order_items(name, part_number, qty, unit_price, kind, supplier, handle)').eq('live', !test).order('created_at', { ascending: false }).limit(500);
  }
  if (res.error) return { orders: [], error: res.error.message };
  const rows = (res.data || []) as Row[];

  // Items saved before costs were recorded: use the part's cost today.
  const need = [...new Set(rows.flatMap((r) => r.order_items.filter((i) => i.unit_cost == null && i.handle && i.kind === 'part').map((i) => i.handle!)))];
  const costByHandle = new Map<string, number>();
  if (need.length) {
    const { data } = await db.from('products').select('handle, cost').in('handle', need);
    for (const p of (data || []) as { handle: string; cost: number | null }[]) if (p.cost != null) costByHandle.set(p.handle, Number(p.cost));
  }
  return { orders: rows.map((r) => orderMoney(r, costByHandle)), error: migrated ? undefined : 'Run supabase/2026-12-order-margins.sql in Supabase to record costs, Stripe fees and invoice totals.' };
}

const STATUSES = ['paid', 'ordered', 'shipped', 'delivered', 'cancelled'] as const;
export type OrderStatus = (typeof STATUSES)[number];
export const isStatus = (s: unknown): s is OrderStatus => typeof s === 'string' && (STATUSES as readonly string[]).includes(s);
export { STATUSES };

export async function updateOrder(id: string, patch: { status?: OrderStatus; supplierBilled?: number | null; note?: string | null }) {
  const db = supabaseAdmin();
  if (!db) throw new Error('SUPABASE_SECRET_KEY is not set.');
  const row: Record<string, unknown> = {};
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.supplierBilled !== undefined) row.supplier_billed = patch.supplierBilled;
  if (patch.note !== undefined) row.admin_note = patch.note;
  const { error } = await db.from('orders').update(row).eq('id', id);
  if (error) throw new Error(/supplier_billed|admin_note/.test(error.message) ? 'Run supabase/2026-12-order-margins.sql in Supabase first.' : error.message);
}
