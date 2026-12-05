// Margin and freshness math for the admin views. Safe in the browser.
// CARD_FEE, MARKUP and SHELL_OFF_RETAIL match golden-star-scraper/pricing.js: keep them the same.

export const CARD_FEE = 0.03; // Stripe's cut of the selling price (roughly)
export const MARKUP = 0.18; // pricing.js: our price = cost + 18% (was 15% until Nov 29 2026)
export const SHELL_OFF_RETAIL = 0.05; // complete body shells: 5% under Golden Star's price
// An 18% markup keeps about 12% after card fees; flag anything under 10%.
export const MIN_MARGIN = 0.1;

// Stripe's standard US card price, used until an order's real fee is known.
export const STRIPE_PCT = 0.029;
export const STRIPE_FIXED = 0.3;
export const stripeFeeEstimate = (total: number) => Math.round((total * STRIPE_PCT + STRIPE_FIXED) * 100) / 100;

// Share of each order's margin that goes back into the business (stock, ads,
// tools, the warehouse fund). What's left is profit. Change it here.
export const REINVEST_SHARE = 0.5;

const endIn95 = (n: number) => Math.max(0.95, Math.ceil(n) - 0.05);
/** The price pricing.js would set: cost + 18% (shells: 5% under Golden Star), ending in .95, never above Golden Star. */
export function rulePrice(cost: number | null, gsRetail: number | null, shell: boolean): number | null {
  if (shell) return gsRetail == null ? null : Math.min(gsRetail, endIn95(gsRetail * (1 - SHELL_OFF_RETAIL)));
  if (cost == null) return null;
  const p = endIn95(cost * (1 + MARKUP));
  return gsRetail != null && p > gsRetail ? gsRetail : p;
}

export type Margin = { dollars: number; pct: number };

/** What we keep on one part after card fees and the part's cost, before shipping. */
export function marginOf(price: number | null | undefined, cost: number | null | undefined): Margin | null {
  if (price == null || cost == null || price <= 0) return null;
  const dollars = price * (1 - CARD_FEE) - cost;
  return { dollars, pct: dollars / price };
}

/** How far under Golden Star's retail we sell (0.1 = 10% under). */
export function offRetail(price: number | null | undefined, retail: number | null | undefined): number | null {
  if (price == null || retail == null || retail <= 0) return null;
  return 1 - price / retail;
}

export type Freshness = 'fresh' | 'aging' | 'stale' | 'never';

// Stock moves fast (README: check every night or two). Prices move slowly.
const LIMITS = { stock: { aging: 2, stale: 5 }, price: { aging: 8, stale: 30 } };

export function ageDays(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? (now - t) / 864e5 : null;
}

export function freshness(kind: 'stock' | 'price', iso: string | null | undefined, now = Date.now()): Freshness {
  const d = ageDays(iso, now);
  if (d == null) return 'never';
  return d >= LIMITS[kind].stale ? 'stale' : d >= LIMITS[kind].aging ? 'aging' : 'fresh';
}

export function ageLabel(iso: string | null | undefined, now = Date.now()): string {
  const d = ageDays(iso, now);
  if (d == null) return 'never';
  const h = d * 24;
  if (h < 1) return 'just now';
  if (h < 24) return `${Math.floor(h)} hr ago`;
  const days = Math.floor(d);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

export const pct = (n: number | null | undefined, digits = 1) => (n == null ? '—' : `${(n * 100).toFixed(digits)}%`);
export const usd = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
