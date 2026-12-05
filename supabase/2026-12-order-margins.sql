-- Run once in the Supabase SQL editor (after accounts.sql).
-- Adds what /admin/orders needs to show margin and profit per order.

-- What we paid for each item, copied from products.cost when the order is saved,
-- so later price changes don't rewrite old margins.
alter table order_items add column if not exists unit_cost numeric;

-- Stripe's real fee (filled in by the webhook). Blank = estimated at 2.9% + 30¢.
alter table orders add column if not exists stripe_fee numeric;
-- What Golden Star / Printful actually billed us for the whole order (parts +
-- shipping + any adjustment). Typed on /admin/orders once the invoice comes in.
-- Blank = estimated from item costs plus the shipping the customer paid.
alter table orders add column if not exists supplier_billed numeric;
alter table orders add column if not exists admin_note text;

-- Fill in item costs for orders saved before this column existed.
update order_items oi
set unit_cost = p.cost
from products p
where oi.unit_cost is null and oi.kind = 'part' and oi.handle = p.handle and p.cost is not null;
