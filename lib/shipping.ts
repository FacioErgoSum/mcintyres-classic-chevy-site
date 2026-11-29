// Shipping rules. Shipping is worked out from the customer's address on the
// checkout page and shown only there (in Stripe's order summary), never on part pages.
// Change the numbers here; checkout and the shipping policy page read them.

// Ground (boxed) parts: first part, then each part after it, counting quantities (Dad, Nov 2026).
export const GROUND_FIRST_USD = 25;
export const EXTRA_PART_USD = 3;
// Golden Star's packing fee, shown to customers as "Handling". Ground orders with
// warehouse parts only; freight prices already cover it (Dad, Nov 2026).
export const HANDLING_USD = 10;

// Truck freight for any order with a big panel: flat per order, priced by the
// state it's going to (Dad, Nov 2026). Zone 1 is the minimum.
export const FREIGHT_ZONES: { zone: 1 | 2 | 3; usd: number; states: string[] }[] = [
  { zone: 1, usd: 275, states: ['CO', 'NM', 'KS', 'OK', 'TX', 'MO', 'AR', 'LA', 'IL', 'OH', 'KY', 'TN', 'NC', 'SC', 'GA', 'AL', 'MS'] },
  { zone: 2, usd: 325, states: ['CA', 'NV', 'ID', 'AZ', 'NE', 'SD', 'MN', 'IA', 'WI', 'IN', 'MI', 'PA', 'WV', 'FL', 'VA', 'MD', 'DC'] },
  { zone: 3, usd: 450, states: ['WA', 'OR', 'MT', 'WY', 'UT', 'ND', 'NY', 'DE', 'NJ', 'CT', 'RI', 'MA', 'NH', 'VT', 'ME'] },
];
export function freightZone(state: string | null | undefined) {
  const s = (state || '').toUpperCase().trim();
  return FREIGHT_ZONES.find((z) => z.states.includes(s)) || null;
}

const BIG = /floor pan|trunk floor|cargo floor|quarter panel|hood|fender|door shell|door skin|bumper|body shell|frame assembly|roof panel|tailgate|trunk lid|firewall|front end|sheet metal kit|radiator support|inner quarter panel complete|deck filler|rocker panel|wheelhouse|toe board|dash panel/i;
const SMALL = /bracket|patch|molding|moulding|clip|hinge|latch|gasket|retainer|emblem|script|bezel|handle|louver|splash|guard|bullet|insert|rod|plate|tool|hardware|cover|extension tube|support bar|filler neck|strap|nut|bolt/i;

// Golden Star labels every part in its description: "Available Shipping: Ground",
// "Freight" or "Oversized Ground". Their label decides; only truck freight costs
// the freight rate. Oversized ground (door skins and the like) still goes in a box.
export function shippingLabel(description: string | null | undefined): 'freight' | 'ground' | null {
  const m = (description || '').match(/Available Shipping:?\s*(oversized\s+ground|ground|freight)/i);
  if (!m) return null;
  return /^freight/i.test(m[1]) ? 'freight' : 'ground';
}

export function needsFreight(title: string, price: number, description?: string | null): boolean {
  const label = shippingLabel(description);
  if (label) return label === 'freight';
  // No label (rare): only big, expensive panels go by truck.
  if (price >= 400) return true;
  return price >= 200 && BIG.test(title) && !SMALL.test(title);
}

// Merch ships separately from parts:
// - Small merch (pins, keychains, decals, patches) goes out from Scranton in a
//   mailer. It rides free when the order also has parts.
// - Printed merch (shirts, totes, posters): Printful's live rate for the address
//   (lib/printful.ts). These flat amounts are used only if Printful can't be asked.
export const MERCH_MAILER_USD = 5; // small merch only, no parts in the order
export const INTL_MAILER_USD = 18; // ESTIMATE: small merch mailed outside the US; check USPS First-Class Package International
export const PRINTFUL_FALLBACK_USD = 6;
export const INTL_PRINTFUL_FALLBACK_USD = 15;

export type ShippingLine = { label: string; amount: number };
// One part line in an order. goldenStar: ships from Golden Star (pays their packing fee).
export type ShipPart = { freight: boolean; qty: number; goldenStar: boolean };

// The whole order, once the address is known.
// printedUsd: Printful's rate for the printed merch (null = use the flat fallback).
export function shippingForOrder(o: {
  parts: ShipPart[];
  mailerMerch: number;
  printedMerch: number;
  printedUsd?: number | null;
  country: string;
  state?: string | null;
}): { lines: ShippingLine[]; amount: number; label: string } | { error: string } {
  const lines: ShippingLine[] = [];
  const international = o.country.toUpperCase() !== 'US';
  const count = o.parts.reduce((s, p) => s + Math.max(1, p.qty), 0);
  if (count > 0) {
    if (o.parts.some((p) => p.freight)) {
      const z = freightZone(o.state);
      if (international || !z) return { error: 'Parts and panels ship only to the 48 contiguous states and Washington, DC.' };
      lines.push({ label: `Freight shipping (zone ${z.zone})`, amount: z.usd });
    } else {
      lines.push({ label: 'Ground shipping', amount: GROUND_FIRST_USD });
      if (count > 1) lines.push({ label: `${count - 1} more ${count - 1 === 1 ? 'part' : 'parts'}`, amount: (count - 1) * EXTRA_PART_USD });
      if (o.parts.some((p) => p.goldenStar)) lines.push({ label: 'Handling', amount: HANDLING_USD });
    }
  } else if (o.mailerMerch > 0) {
    lines.push({ label: 'Merch shipping', amount: international ? INTL_MAILER_USD : MERCH_MAILER_USD });
  }
  if (o.printedMerch > 0) {
    const amount = o.printedUsd ?? (international ? INTL_PRINTFUL_FALLBACK_USD : PRINTFUL_FALLBACK_USD);
    lines.push({ label: count || o.mailerMerch ? 'Printed merch shipping' : 'Merch shipping', amount });
  }
  const amount = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  // Stripe shows one shipping line, so its name carries the breakdown.
  const label = lines.length > 1 ? lines.map((l) => `${l.label} ${usd(l.amount)}`).join(' + ') : lines[0]?.label || 'Shipping';
  return { lines, amount, label };
}

function usd(n: number) {
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}
