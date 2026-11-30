// Shipping rules. Shipping is worked out from the customer's address on the
// checkout page and shown only there (in Stripe's order summary), never on part pages.
// Change the numbers here; checkout and the shipping policy page read them.
//
// The numbers come from Golden Star's real charges on our past orders
// (golden-star-scraper/data/gs-order-shipping.csv). Their $10 packing fee is
// built into every parts price below, so customers see one shipping line.

// Ground (boxed) parts: first part, then each part after it, counting quantities.
// Golden Star charged us about $20-26 + $10 packing for small and medium boxes.
export const GROUND_FIRST_USD = 35;
export const EXTRA_PART_USD = 3;
// Parts Dad makes ship from Scranton, so Golden Star's packing fee doesn't apply.
export const PACKING_FEE_USD = 10;

// Long or bulky boxes (over about 4 ft, or Golden Star's "Oversized Ground"):
// one-piece bumpers, complete grilles, long trim, running boards, door skins,
// tailgates, fuel tanks. Carriers charge these by box size plus a long-box fee.
// A pair of C10 running boards cost us $82 to Kansas (Mar 2026). ESTIMATE: check
// these two numbers against the next few long-part receipts.
export const LONG_FIRST_USD = 85;
export const EXTRA_LONG_USD = 15;

// Truck freight for any order with a big panel, priced by the state it's going
// to. Golden Star charged us $235 for one crate to Kansas or Georgia, $260 for a
// bigger crate, and $460 for two quarter panels to Maine.
// The zone prices are Golden Star's own zones: raise them if receipts say so, never lower them.
export const FREIGHT_ZONES: { zone: 1 | 2 | 3; usd: number; states: string[] }[] = [
  { zone: 1, usd: 275, states: ['CO', 'NM', 'KS', 'OK', 'TX', 'MO', 'AR', 'LA', 'IL', 'OH', 'KY', 'TN', 'NC', 'SC', 'GA', 'AL', 'MS'] },
  { zone: 2, usd: 325, states: ['CA', 'NV', 'ID', 'AZ', 'NE', 'SD', 'MN', 'IA', 'WI', 'IN', 'MI', 'PA', 'WV', 'FL', 'VA', 'MD', 'DC'] },
  { zone: 3, usd: 450, states: ['WA', 'OR', 'MT', 'WY', 'UT', 'ND', 'NY', 'DE', 'NJ', 'CT', 'RI', 'MA', 'NH', 'VT', 'ME'] },
];
// A second freight panel makes a bigger crate: Golden Star charged $100-125 more
// for two quarter panels, or for two floor pans and two trunk floors. Every
// 4 freight panels after the first adds one more step. Smaller parts ride free.
export const EXTRA_CRATE_USD = 110;
export const PANELS_PER_CRATE_STEP = 4;
export function freightZone(state: string | null | undefined) {
  const s = (state || '').toUpperCase().trim();
  return FREIGHT_ZONES.find((z) => z.states.includes(s)) || null;
}

const BIG = /floor pan|trunk floor|cargo floor|quarter panel|hood|fender|door shell|door skin|bumper|body shell|frame assembly|roof panel|tailgate|trunk lid|firewall|front end|sheet metal kit|radiator support|inner quarter panel complete|deck filler|rocker panel|wheelhouse|toe board|dash panel/i;
const SMALL = /bracket|patch|molding|moulding|clip|hinge|latch|gasket|retainer|emblem|script|bezel|handle|louver|splash|guard|bullet|insert|rod|plate|tool|hardware|cover|extension tube|support bar|filler neck|strap|nut|bolt/i;

// Parts Golden Star sends by ground that still go in a long or bulky box.
const NOT_LONG = /bracket|brace|bolt|screw|clip|nut\b|stud|spacer|shim|bumper guard|guards?\b|bullet|bumperette|filler|grommet|rubber|pad\b|cushion|seal|gasket|emblem|badge|script|insert|retainer|hinge|latch|striker|handle|knob|backing plate|end cap|cap\b|support|reinforcement|patch|section|speaker|vent window|vent cover|air vent|cowl vent|cowl side|dash|garnish|joint|connector|weatherstrip|corner|cover|splash|extension (tube|panel|rear)|wheelhouse extension|cable|alignment|vee\b|sending unit|strap|short|inner (door|quarter)|gas tank door/i;
const LONG = new RegExp(
  [
    'bumper', // one-piece bumpers and bumper sets
    'grill?e', // complete grilles
    'running board|runner board|bed ?side|bed rail',
    'rocker panel(?! moulding| molding)',
    'frame rail',
    'tail ?gate|trunk lid|deck lid|door skin|inner fender|wheelhouse',
    'fuel tank|gas tank',
    'header panel|valance',
    '(quarter panel|fender|door|rocker|body|side|belt|eyebrow) (side )?(molding|moulding)s?',
    '(molding|moulding|trim)s? (set|kit)',
    'spear|paint divider',
  ].join('|'),
  'i',
);
const LONG_EXTRA = /quarter panel molding long|grille complete|complete grille/i;
// Pieces as wide as the car (about 4-5 ft), checked before NOT_LONG because many
// of their names say "support", "brace" or "filler".
const WIDE = new RegExp(
  [
    'toe ?board,? (1|one) piece|complete toe ?board',
    'dash panel|instrument panel',
    '(lower |inner upper |upper )?cowl panel(?! side)',
    'deck filler panel|package tray',
    'radiator support(?! side)',
    'front panel filler|bumper filler panel|grille to bumper filler',
    'hood bar(?! extension)',
    'header bow|cross bow',
    'trunk floor crossmember|cross sill|rear cross rail',
    'tail panel(?! brace)|tail pan$',
    'bed front panel',
    'roof (panel )?brace kit|roof rails|roof frame',
    'drip rail',
    'long (center )?floor (pan )?brace|floor (pan )?brace,? (center|front|rear) long|center floor pan brace',
    'full length',
    'a pillar w/ ?cowl side panel',
    'wheel ?house extended width tub',
    'seat back assembly',
  ].join('|'),
  'i',
);
const NOT_WIDE = /patch|section|bracket|bolt|clip|screw|corner|repair kit|hood bumper|rubber|insert|gusset|hold down|mounting|inner brace|center brace|cross bar|drip rail support|extension|top panel|center filler|to radiator support|(tail|cowl) panel,? (lh|rh)\b/i;

// Golden Star labels every part in its description: "Available Shipping: Ground",
// "Freight" or "Oversized Ground". Their label decides freight. Their "Ground"
// label is too loose for long parts, so those are picked out by name.
export function shippingLabel(description: string | null | undefined): 'freight' | 'oversized' | 'ground' | null {
  const m = (description || '').match(/Available Shipping:?\s*(oversized\s+ground|ground|freight)/i);
  if (!m) return null;
  return /^freight/i.test(m[1]) ? 'freight' : /^oversized/i.test(m[1]) ? 'oversized' : 'ground';
}

export type ShipClass = 'freight' | 'long' | 'ground';

// Checked by Dad (Nov 2026): these go in an oversize box whatever else their names say.
const DAD_LONG = new RegExp(
  [
    'torsion rods?',
    'seat bottom spring', // bench seat springs, not bucket seats
    'seat back brace structure|arm rest structure',
    'a[- ]?pill[ae]r repair kit',
    'bed step(?! hanger)',
    'windshield.*garnish',
    'top mount assembly',
    'seat track set$', // both sides together
    'tail light assembly pair',
  ].join('|'),
  'i',
);

const looksLong = (title: string) =>
  DAD_LONG.test(title) ||
  LONG_EXTRA.test(title) || (WIDE.test(title) && !NOT_WIDE.test(title)) || (LONG.test(title) && !NOT_LONG.test(title));

export function shipClass(title: string, price: number, description?: string | null): ShipClass {
  const label = shippingLabel(description);
  if (label === 'freight') return 'freight';
  if (label === 'oversized') return 'long';
  if (label === 'ground') return looksLong(title) ? 'long' : 'ground';
  // No label (rare). Golden Star billed us extra later on both unlabeled parts
  // we've ordered, so lean bigger: big expensive panels go by truck, and anything
  // that sounds big or costs $200+ goes in the long-box class.
  if (price >= 400 && BIG.test(title) && !SMALL.test(title) && !looksLong(title)) return 'freight';
  if (looksLong(title) || (BIG.test(title) && !SMALL.test(title)) || price >= 200) return 'long';
  return 'ground';
}

export function needsFreight(title: string, price: number, description?: string | null): boolean {
  return shipClass(title, price, description) === 'freight';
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
// long: ground part that goes in a long or bulky box.
export type ShipPart = { freight: boolean; long?: boolean; qty: number; goldenStar: boolean };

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
  const qty = (p: ShipPart) => Math.max(1, p.qty);
  const count = o.parts.reduce((s, p) => s + qty(p), 0);
  if (count > 0) {
    // Parts are one line: Golden Star's packing fee is built in.
    const freightPanels = o.parts.filter((p) => p.freight).reduce((s, p) => s + qty(p), 0);
    if (freightPanels > 0) {
      const z = freightZone(o.state);
      if (international || !z) return { error: 'Parts and panels ship only to the 48 contiguous states and Washington, DC.' };
      const steps = Math.ceil((freightPanels - 1) / PANELS_PER_CRATE_STEP);
      lines.push({ label: `Freight shipping (zone ${z.zone})`, amount: z.usd + steps * EXTRA_CRATE_USD });
    } else {
      const long = o.parts.filter((p) => p.long).reduce((s, p) => s + qty(p), 0);
      const fromGoldenStar = o.parts.some((p) => p.goldenStar);
      const amount = long
        ? LONG_FIRST_USD + (long - 1) * EXTRA_LONG_USD + (count - long) * EXTRA_PART_USD - (fromGoldenStar ? 0 : PACKING_FEE_USD)
        : GROUND_FIRST_USD + (count - 1) * EXTRA_PART_USD - (fromGoldenStar ? 0 : PACKING_FEE_USD);
      lines.push({ label: long ? 'Oversize ground shipping' : 'Ground shipping', amount });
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
