import 'server-only';
import { supabaseAdmin } from './supabase/server';
import type { Order } from './orders';

// Saves a paid order so the customer can see it (and its tracking) in their
// account. Safe to run twice for the same order (Stripe sometimes retries).
// Never throws: the order email matters more than this.
export async function saveOrder(order: Order): Promise<void> {
  const db = supabaseAdmin();
  if (!db) {
    console.warn(`Order ${order.id}: not saved for the account page (SUPABASE_SECRET_KEY is not set).`);
    return;
  }
  try {
    // Copy today's cost of each part onto the order, so its margin stays right
    // after prices change.
    const handles = order.lines.filter((l) => l.kind === 'part' && l.handle).map((l) => l.handle!);
    if (handles.length) {
      const { data } = await db.from('products').select('handle, cost').in('handle', handles);
      const cost = new Map((data || []).map((r: { handle: string; cost: number | null }) => [r.handle, r.cost == null ? null : Number(r.cost)]));
      for (const l of order.lines) if (l.handle && cost.has(l.handle)) l.unitCost = cost.get(l.handle);
    }
    const orderRow: Record<string, unknown> = {
      id: order.id,
      user_id: order.userId ?? null,
      email: order.customer.email ?? null,
      created_at: order.created.toISOString(),
      customer_name: order.customer.name || null,
      phone: order.customer.phone ?? null,
      ship_to: order.shipTo,
      shipping_label: order.shippingLabel,
      items_total: order.totals.items,
      shipping_total: order.totals.shipping,
      tax_total: order.totals.tax,
      total: order.totals.total,
      live: order.live,
      ...(order.stripeFee != null ? { stripe_fee: order.stripeFee } : {}),
    };
    const itemRows: Record<string, unknown>[] = order.lines.map((l) => ({
      order_id: order.id,
      handle: l.handle ?? null,
      name: l.name,
      part_number: l.partNumber ?? null,
      qty: l.qty,
      unit_price: l.unit,
      kind: l.kind,
      supplier: l.supplier ?? null,
      unit_cost: l.unitCost ?? null,
    }));
    // Before supabase/2026-12-order-margins.sql is run, the cost columns don't
    // exist: save the order without them rather than not at all.
    const noCostCols = (m: string) => /stripe_fee|unit_cost|column/i.test(m);
    let { error } = await db.from('orders').upsert(orderRow, { onConflict: 'id', ignoreDuplicates: false });
    if (error && noCostCols(error.message)) {
      console.warn('Order margins: run supabase/2026-12-order-margins.sql');
      delete orderRow.stripe_fee;
      ({ error } = await db.from('orders').upsert(orderRow, { onConflict: 'id', ignoreDuplicates: false }));
    }
    if (error) throw new Error(error.message);
    await db.from('order_items').delete().eq('order_id', order.id);
    let { error: e2 } = await db.from('order_items').insert(itemRows);
    if (e2 && noCostCols(e2.message)) {
      for (const r of itemRows) delete r.unit_cost;
      ({ error: e2 } = await db.from('order_items').insert(itemRows));
    }
    if (e2) throw new Error(e2.message);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`Order ${order.id}: couldn’t save for the account page: ${msg}${/relation|does not exist/.test(msg) ? ' (run supabase/accounts.sql, then supabase/2026-12-order-margins.sql)' : ''}`);
  }
}
