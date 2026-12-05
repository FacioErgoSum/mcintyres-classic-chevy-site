import 'server-only';
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { fitmentFromTitle, fits, type Fitment } from './fitment';
import { areasFor, type AreaId } from './areas';
import { shipClass } from './shipping';
import { fixLine, lineFromCategories } from './lines';
import { shortYears } from './years';
import { stockFor, type Stock } from './stock';
import { loadReviews, reviewFitment, type Review, type Reviews } from './reviews';
import { matchesSearch, parseSearch, rankParts, suggestFrom, vocabularyOf } from './search';
import { fixSpelling } from './spelling';
import { retitle } from './retitle';

export type Photo = { thumb: string; large: string; original: string };

export type Part = {
  handle: string;
  partNumber: string | null;
  name: string; // plain name when Dad has written one, otherwise the title (with ’55 years)
  /** The supplier's title with spelling fixed and, after Dad's review, its body styles and years made to match his fitment. */
  title: string;
  /** The supplier's title exactly as they wrote it (search still finds their wording). */
  supplierTitle: string;
  /** Other part numbers it's sold under, e.g. Golden Star's number for a part Dad makes. */
  altPartNumbers?: string[];
  description: string;
  facts: { label: string; value: string }[]; // short spec lines such as Placement or Dimensions
  price: number;
  images: Photo[]; // each photo: small copy for lists, large copy for the part page, original as fallback
  areas: AreaId[];
  fitment: Fitment;
  line: string; // 'tri-five' or a Golden Star section such as 'impala'
  triFive: boolean;
  mcintyreMade: boolean;
  freight: boolean;
  /** Ground part that goes in a long or bulky box (oversize ground shipping). */
  long: boolean;
  /** Complete bodies: freight is quoted per order, so they can't be bought online. */
  quoteOnly: boolean;
  stock: Stock; // Golden Star's stock and the most a customer can order
  /** Dad checked the fitment on /review: 'approved' (the guess was right) or 'corrected'. */
  reviewed?: Review['status'];
  /** Dad's fitment note for customers, shown under “Fits”. */
  fitNote?: string;
};

// Complete bodies ship by special truck freight that Golden Star quotes per order
// ("Freight - Need special quote"), so the flat freight rate can't cover them.
export const isQuoteOnly = (title: string, cats: string[]) =>
  cats.some((c) => c.startsWith('/body-shells')) || /body shell|body skel/i.test(title);

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const LOCAL = process.env.LOCAL_PRODUCTS_JSON;
const BUCKET = 'product-images';

type Row = {
  handle: string;
  supplier_id: string;
  part_number: string | null;
  title: string;
  plain_name: string | null;
  description: string | null;
  our_description: string | null;
  retail_price: number | null;
  available: boolean | null;
  vehicle_line?: string | null;
  stock_status?: string | null;
  stock_qty?: number | null;
  product_images: { position: number; source_url: string | null; storage_path: string | null }[];
  product_categories: { category_path: string }[];
};

const BASE_COLUMNS =
  'handle, supplier_id, part_number, title, plain_name, description, our_description, retail_price, available, vehicle_line, product_images(position, source_url, storage_path), product_categories(category_path)';
// Stock columns come from the scraper's supabase/2026-11-stock.sql. Until that's
// been run, the site reads without them and sells every part as before.
let hasStockColumns = true;
const columns = () => (hasStockColumns ? BASE_COLUMNS.replace('vehicle_line, ', 'vehicle_line, stock_status, stock_qty, ') : BASE_COLUMNS);
// Runs a query, and once more without the stock columns if they don't exist yet.
async function withColumns<T extends { error: { message: string } | null }>(run: (cols: string) => PromiseLike<T>): Promise<T> {
  const res = await run(columns());
  if (res.error && hasStockColumns && /stock_/.test(res.error.message)) {
    hasStockColumns = false;
    console.warn('Supabase has no stock columns yet (run golden-star-scraper/supabase/2026-11-stock.sql); selling without stock limits.');
    return run(columns());
  }
  return res;
}

// Golden Star's copy repeats the title and advertises Golden Star; keep the facts.
function cleanDescription(text: string, title: string): string {
  let t = text.replace(/\s+/g, ' ').trim();
  while (t.toLowerCase().startsWith(title.toLowerCase())) t = t.slice(title.length).trim();
  return t
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !/golden star|at the price you want|we are proud to offer/i.test(s))
    .map((s) => s.replace(/Available Shipping:?\s*(oversized\s+ground|ground|freight)\s*/i, ''))
    .join(' ')
    .trim();
}

// Golden Star's descriptions are a flattened spec list wrapped in sales copy:
//   "<title> by Golden Star Auto. If your old … Information: Fender Brace Backed by a
//    limited warranty Years: 1970, 1971 Placement: Left Hand - Driver's Side Available
//    Shipping: Ground Over the years your original … at the price you want!"
// Keep the facts, drop the labels and the sales copy.
const LABELS = /(Information|PLEASE NOTE|Month and Years|Years|Placement|Color|[A-Z][\w ]{0,30}?Dimensions|Available Shipping|Installation video)\s*:/g;

function spanYears(list: string): string {
  const ys = (list.match(/\b(19|20)\d\d\b/g) || []).map(Number);
  if (!ys.length) return list.trim();
  const run = ys.every((y, i) => i === 0 || y === ys[i - 1] + 1);
  const short = (y: number) => `’${String(y).slice(-2)}`;
  return ys.length > 1 && run ? `${short(ys[0])}–${short(ys[ys.length - 1])}` : ys.map(short).join(', ');
}

function parseGoldenStar(text: string, title: string): { description: string; facts: Part['facts'] } | null {
  const t = text.replace(/\s+/g, ' ');
  const start = t.search(/Information\s*:/);
  if (start < 0) return null;
  const end = t.indexOf('Over the years your original', start);
  const body = t.slice(start, end < 0 ? undefined : end).replace(/Backed by a limited warranty\.?/gi, ' ');
  const parts: { label: string; value: string }[] = [];
  const marks = [...body.matchAll(LABELS)];
  marks.forEach((m, i) => {
    const from = m.index! + m[0].length;
    const to = i + 1 < marks.length ? marks[i + 1].index! : body.length;
    parts.push({ label: m[1].trim(), value: body.slice(from, to).trim() });
  });
  const get = (re: RegExp) => parts.find((p) => re.test(p.label))?.value || '';
  const facts: Part['facts'] = [];
  const placement = get(/^Placement$/);
  if (placement && !/per product specifications/i.test(placement)) facts.push({ label: 'Placement', value: placement });
  for (const d of parts.filter((p) => /Dimensions$/.test(p.label) && p.value)) facts.push({ label: d.label, value: d.value });
  const color = get(/^Color$/);
  if (color) facts.push({ label: 'Color', value: color });
  const years = get(/Years$/);
  if (years) facts.push({ label: 'Years', value: spanYears(years) });
  const note = get(/^PLEASE NOTE$/)
    .split(/(?<=[.!?])\s+/)
    .filter((x) => x && !/golden star|call or email us/i.test(x))
    .join(' ');
  if (note) facts.push({ label: 'Note', value: note });
  let description = get(/^Information$/);
  if (description.toLowerCase() === title.toLowerCase()) description = '';
  return { description, facts };
}

// Golden Star's photos live on Shopify's image server, which resizes on request.
function shopifySized(url: string, width: number) {
  if (!/cdn\.shopify\.com/.test(url)) return url;
  return url + (url.includes('?') ? '&' : '?') + `width=${width}`;
}

/**
 * The picture Facebook, texts and other sites show when someone shares a part's link.
 * They show JPEGs most reliably, so use Golden Star's original JPEG (resized by Shopify)
 * when there is one, and the large WebP copy otherwise.
 */
export function shareImage(p: Part): string | undefined {
  const photo = p.images[0];
  if (!photo) return undefined;
  if (/cdn\.shopify\.com/.test(photo.original)) return shopifySized(photo.original, 1200);
  if (/\.(jpe?g|png)(\?|$)/i.test(photo.original)) return photo.original;
  // our own photos kept with the site: a JPEG copy is made at build time (scripts/merch-thumbs.mjs)
  if (/^\/photos\/parts\/.*-large\.webp$/i.test(photo.original)) return photo.original.replace(/-large\.webp$/i, '-share.jpg');
  return photo.large;
}

function toPart(r: Row): Part | null {
  if (r.retail_price == null || r.retail_price <= 0) return null;
  const images: Photo[] = [...(r.product_images || [])]
    .sort((a, b) => a.position - b.position)
    .flatMap((i): Photo[] => {
      if (i.storage_path && URL) {
        // copies made by the scraper's `npm run sizes`: 1.jpg -> 1-thumb.webp, 1-large.webp.
        // The full-size original stays on Golden Star's image server.
        const base = `${URL}/storage/v1/object/public/${BUCKET}/`;
        const stem = i.storage_path.replace(/\.\w+$/, '');
        return [{ thumb: `${base}${stem}-thumb.webp`, large: `${base}${stem}-large.webp`, original: i.source_url || base + i.storage_path }];
      }
      const u = i.source_url;
      if (!u) return [];
      // our own photos kept with the site: /photos/parts/name-1-large.webp (+ -thumb.webp)
      if (u.startsWith('/')) return [{ thumb: u.replace('-large.', '-thumb.'), large: u, original: u }];
      return [{ thumb: shopifySized(u, 400), large: shopifySized(u, 1400), original: u }];
    });
  const cats = (r.product_categories || []).map((c) => c.category_path);
  const line = r.supplier_id === 'mcintyre' ? 'tri-five' : r.vehicle_line ? fixLine(r.vehicle_line, r.title) : lineFromCategories(cats, r.title);
  const triFive = line === 'tri-five';
  // Customers see the title with the supplier's typos fixed; fitment, areas and
  // shipping below still read the supplier's own title.
  const title = fixSpelling(r.title);
  const about = describe(r);
  return {
    handle: r.handle,
    partNumber: r.part_number,
    name: shortYears(r.plain_name || title),
    title,
    supplierTitle: r.title,
    ...(ALT_PART_NUMBERS[r.handle] ? { altPartNumbers: ALT_PART_NUMBERS[r.handle] } : {}),
    description: fixSpelling(about.description),
    facts: about.facts.map((f) => ({ ...f, value: fixSpelling(f.value) })),
    price: Number(r.retail_price),
    images,
    areas: triFive ? areasFor(cats, r.title) : [],
    fitment: fitmentFromTitle(r.title),
    line,
    triFive,
    mcintyreMade: r.supplier_id === 'mcintyre',
    ...shipFlags(r),
    quoteOnly: isQuoteOnly(r.title, cats),
    stock: stockFor(r.stock_status, r.stock_qty, r.supplier_id === 'mcintyre'),
  };
}

// Part numbers a part is also known by. Golden Star resells Dad's patch panels under
// their own numbers, so someone searching Golden Star's number finds ours.
const ALT_PART_NUMBERS: Record<string, string[]> = {
  'mcintyre-lower-inner-quarter-patch-lh': ['QP13-551LL'],
  'mcintyre-lower-inner-quarter-patch-rh': ['QP13-551LR'],
};

function shipFlags(r: Row): { freight: boolean; long: boolean } {
  if (r.supplier_id === 'mcintyre') return { freight: false, long: false };
  const c = shipClass(r.title, Number(r.retail_price), r.description);
  return { freight: c === 'freight', long: c === 'long' };
}

function describe(r: Row): { description: string; facts: Part['facts'] } {
  if (r.our_description) return { description: shortYears(r.our_description), facts: [] };
  if (r.supplier_id === 'mcintyre') return { description: shortYears(r.description || ''), facts: [] };
  const parsed = parseGoldenStar(r.description || '', r.title);
  if (parsed) return { description: shortYears(parsed.description), facts: parsed.facts };
  return { description: shortYears(cleanDescription(r.description || '', r.title)), facts: [] };
}

const db = () => createClient(URL!, KEY!, { auth: { persistSession: false } });

// ---------- Tri-Five: the whole line is kept in memory (about 800 parts) ----------

async function triFiveFromSupabase(): Promise<Part[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    let res: { data: unknown[] | null; error: { message: string } | null } = await withColumns((cols) =>
      db()
        .from('products')
        .select(cols)
        .eq('is_published', true)
        .or('vehicle_line.eq.tri-five,vehicle_line.is.null')
        .order('title')
        .range(from, from + 999),
    );
    if (res.error && /vehicle_line/.test(res.error.message)) {
      // supabase/2026-11-full-catalog.sql hasn't been run yet: everything is Tri-Five
      res = await db().from('products').select(BASE_COLUMNS.replace('vehicle_line, ', '')).eq('is_published', true).order('title').range(from, from + 999);
    }
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    rows.push(...(res.data as unknown as Row[]));
    if (!res.data || res.data.length < 1000) break;
  }
  return rows.map(toPart).filter((p): p is Part => !!p && p.triFive);
}

// Local development without Supabase: read the scraper's products.json.
let localRows: Row[] | null = null;
function localAll(): Row[] {
  if (localRows) return localRows;
  const raw = JSON.parse(fs.readFileSync(LOCAL!, 'utf8')) as Record<string, any>;
  const rows: Row[] = Object.values(raw).map((p: any) => ({
    handle: p.handle,
    supplier_id: 'golden_star',
    part_number: p.part_number,
    title: p.title,
    plain_name: null,
    description: p.description,
    our_description: null,
    retail_price: p.price,
    available: p.available,
    vehicle_line: lineFromCategories(p.categories || [], p.title),
    product_images: (p.images || []).map((u: string, i: number) => ({ position: i + 1, source_url: u, storage_path: null })),
    product_categories: (p.categories || []).map((c: string) => ({ category_path: c })),
  }));
  const ours = (handle: string, title: string, plain: string, price: number, description: string): Row => ({
    handle, supplier_id: 'mcintyre', part_number: null, title, plain_name: plain, description, our_description: null,
    retail_price: price, available: true, vehicle_line: 'tri-five', product_images: [],
    product_categories: [{ category_path: '/tri-five/Body-Components/Quarter-Panels' }],
  });
  const patch = 'Made in USA by McIntyre’s Classic Chevy. 18 ga. laser-cut steel. Fits all ’55–’57 2-door models except convertible. If you are replacing the floor, you probably need these.';
  rows.unshift(
    ours('mcintyre-lower-inner-quarter-patch-lh', '1955-1957 Chevy 2 Door Sedan/Wagon/Nomad/Sedan Delivery/Hardtop Lower Inner Quarter Patch, LH (Except Convertible)', 'Lower inner quarter patch panel, left (driver side)', 60, patch),
    ours('mcintyre-lower-inner-quarter-patch-rh', '1955-1957 Chevy 2 Door Sedan/Wagon/Nomad/Sedan Delivery/Hardtop Lower Inner Quarter Patch, RH (Except Convertible)', 'Lower inner quarter patch panel, right (passenger side)', 60, patch),
    { ...ours('mcintyre-convertible-rear-seat-back-bracket', '1955-1957 Chevy Convertible Rear Seat Back Brackets, Pair', 'Convertible rear seat back brackets (pair)', 45, 'Made in USA by McIntyre’s. Sold as a pair. Weld to the floor of ’55–’57 convertibles.'), product_categories: [{ category_path: '/tri-five/Interior/Seat-Related' }],
      product_images: [1, 2].map((n) => ({ position: n, source_url: `/photos/parts/convertible-seat-back-brackets-${n}-large.webp`, storage_path: null })) },
  );
  return (localRows = rows);
}

// Dad's answers from /review (data/fitment-review.json) replace the guess from the title.
function applyReview(p: Part, r: Review | undefined): Part {
  if (!r) return p;
  const notTri = !!r.notTriFive;
  const fix = (text: string) =>
    (r.rename || []).reduce((t, w) => t.replace(new RegExp(w.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'gi'), w.to), text);
  const fitment = reviewFitment(r);
  // A title that names different cars than Dad's answer is reworded to match it.
  // A name Dad wrote himself (plain_name) is left alone.
  const fromTitle = p.name === shortYears(p.title);
  const title = notTri ? p.title : retitle(p.title, p.fitment, fitment);
  return {
    ...p,
    title,
    name: fix(fromTitle ? shortYears(title) : p.name),
    description: fix(p.description),
    facts: p.facts.map((f) => ({ ...f, value: fix(f.value) })),
    ...(r.siteNote ? { fitNote: r.siteNote } : {}),
    fitment,
    areas: notTri ? [] : r.areas,
    line: notTri ? (p.line === 'tri-five' ? 'other' : p.line) : 'tri-five',
    triFive: !notTri,
    reviewed: r.status,
  };
}

// The catalog is kept in memory for a while so pages load fast. Two things keep it
// from going stale after an admin edit:
// - It lives on globalThis: Next bundles every page and API route separately, so a
//   plain module variable would be a separate copy in each, and clearing it in the
//   admin save route wouldn't clear the one the category pages read.
// - Every few seconds it asks Supabase when a product last changed, so other server
//   instances (Netlify runs several) pick up the edit too.
type CatalogCache = {
  cache: { at: number; stamp: string | null; parts: Part[] } | null;
  reviewed: { from: Part[]; reviews: Reviews; parts: Part[] } | null;
  checkedAt: number;
  /** Every other car's parts, for search (about 10,600). Refreshed with the Tri-Five list. */
  others?: { stamp: string | null; parts: Part[]; loading?: Promise<Part[]> } | null;
  /** Tri-Five + others together, and their words for typo fixes. */
  everything?: { tri: Part[]; others: Part[]; parts: Part[]; words: Map<string, number> } | null;
};
const shared: CatalogCache = ((globalThis as unknown as { __mcintyresCatalog?: CatalogCache }).__mcintyresCatalog ??= {
  cache: null,
  reviewed: null,
  checkedAt: 0,
});
const TTL_MS = 10 * 60 * 1000;
const CHECK_MS = 5 * 1000;

/** Drops this server's copy of the catalog, so an admin's price or stock edit shows on the next page load. */
export function forgetCachedParts() {
  shared.cache = null;
  shared.reviewed = null;
  shared.others = null;
  shared.everything = null;
}

/** When any product last changed (null when it can't be asked). */
async function lastChange(): Promise<string | null> {
  if (!URL || !KEY) return null;
  try {
    const { data, error } = await db().from('products').select('updated_at').order('updated_at', { ascending: false, nullsFirst: false }).limit(1);
    if (error) return null;
    return (data?.[0] as { updated_at?: string } | undefined)?.updated_at ?? null;
  } catch {
    return null;
  }
}

/** Every published Tri-Five part (the site's focus), with Dad's fitment answers. */
export async function allParts(): Promise<Part[]> {
  const guessed = await allPartsAsGuessed();
  const reviews = loadReviews();
  const r = shared.reviewed;
  if (r?.from === guessed && r.reviews === reviews) return r.parts;
  const parts = guessed.map((p) => applyReview(p, reviews[p.handle])).filter((p) => p.triFive);
  shared.reviewed = { from: guessed, reviews, parts };
  return parts;
}

/** Every Tri-Five part with fitment as guessed from its title (before Dad's answers). For /review. */
export async function allPartsAsGuessed(): Promise<Part[]> {
  const c = shared.cache;
  if (c && Date.now() - c.at < TTL_MS) {
    if (Date.now() - shared.checkedAt < CHECK_MS) return c.parts;
    shared.checkedAt = Date.now();
    const stamp = await lastChange();
    if (stamp === c.stamp) return c.parts;
  }
  const stamp = await lastChange();
  let parts: Part[];
  if (URL && KEY) parts = await triFiveFromSupabase();
  else if (LOCAL) parts = localAll().map(toPart).filter((p): p is Part => !!p && p.triFive);
  else throw new Error('No catalog: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env');
  shared.cache = { at: Date.now(), stamp, parts };
  shared.checkedAt = Date.now();
  return parts;
}

/** Any published part, Tri-Five or not. */
export async function getPart(handle: string): Promise<Part | null> {
  const tri = (await allParts()).find((p) => p.handle === handle);
  if (tri) return tri;
  const review = loadReviews()[handle];
  if (URL && KEY) {
    const { data } = await withColumns((cols) => db().from('products').select(cols).eq('is_published', true).eq('handle', handle).maybeSingle());
    const p = data ? toPart(data as unknown as Row) : null;
    return p && applyReview(p, review);
  }
  if (LOCAL) {
    const r = localAll().find((x) => x.handle === handle);
    const p = r ? toPart(r) : null;
    return p && applyReview(p, review);
  }
  return null;
}

export type Filter = { year?: number; body?: string; area?: string; q?: string };

const wordsOf = (q?: string) => (q || '').toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9.\-/&]/g, '')).filter(Boolean);

// ---------- Search (lib/search.ts) ----------

// What a list or search result needs; descriptions are left out to keep 10,000+ parts light.
const listColumns = (cols: string) => cols.replace('description, our_description, ', '');

/** Every published part for other cars (not Tri-Five), for search. Kept in memory like the Tri-Five list. */
async function otherPartsForSearch(): Promise<Part[]> {
  const tri = await allPartsAsGuessed(); // also refreshes shared.cache.stamp when something changed
  const stamp = shared.cache?.stamp ?? null;
  const o = shared.others;
  if (o && o.stamp === stamp && !o.loading) return o.parts;
  if (o?.loading) return o.loading;
  const loading = (async () => {
    let parts: Part[] = [];
    if (URL && KEY) {
      // 1,000 rows per request (Supabase's limit): the first one also gives the total, the rest load side by side.
      const pageOf = (from: number, count?: 'exact') =>
        withColumns((cols) =>
          db().from('products').select(listColumns(cols), count ? { count } : undefined)
            .eq('is_published', true).not('vehicle_line', 'is', null).neq('vehicle_line', 'tri-five')
            .order('handle').range(from, from + 999),
        );
      const first = await pageOf(0, 'exact');
      if (first.error) {
        if (/vehicle_line/.test(first.error.message)) return [];
        throw new Error(`Supabase: ${first.error.message}`);
      }
      const rows = [...((first.data || []) as unknown as Row[])];
      const total = first.count ?? rows.length;
      const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / 1000) - 1) }, (_, i) => pageOf((i + 1) * 1000)));
      for (const r of rest) {
        if (r.error) throw new Error(`Supabase: ${r.error.message}`);
        rows.push(...((r.data || []) as unknown as Row[]));
      }
      parts = rows.map(toPart).filter((p): p is Part => !!p && !p.triFive);
    } else if (LOCAL) {
      parts = localAll().map(toPart).filter((p): p is Part => !!p && !p.triFive);
    }
    // Parts Dad marked "not a Tri-Five" on /review live in this list too.
    const reviews = loadReviews();
    const moved = tri.filter((p) => reviews[p.handle]?.notTriFive).map((p) => applyReview(p, reviews[p.handle]));
    return [...parts, ...moved];
  })();
  shared.others = { stamp, parts: o?.parts ?? [], loading };
  try {
    const parts = await loading;
    shared.others = { stamp, parts };
    return parts;
  } catch (e) {
    shared.others = null;
    throw e;
  }
}

/** Tri-Five parts plus every other car's, for the search bar. */
async function everything(): Promise<{ parts: Part[]; words: Map<string, number> }> {
  const tri = await allParts();
  let others: Part[] = [];
  try {
    others = await otherPartsForSearch();
  } catch (e) {
    console.error('Search: other cars’ parts could not be loaded; searching Tri-Five parts only.', e);
  }
  const e = shared.everything;
  if (e && e.tri === tri && e.others === others) return e;
  const parts = [...tri, ...others];
  const next = { tri, others, parts, words: vocabularyOf(parts) };
  shared.everything = next;
  return next;
}

/**
 * A corrected search when a word looks like a typo ("headight" → "headlight"), or null.
 * Only words the catalog doesn't contain are changed; numbers and part numbers never are.
 */
export async function suggestSearch(q: string): Promise<string | null> {
  return suggestFrom((await everything()).words, q);
}

/** Tri-Five parts matching the planner or a search, best match first. */
export async function findParts({ year, body, area, q }: Filter): Promise<Part[]> {
  const search = parseSearch(q);
  const searching = search.words.length > 0 || search.years.length > 0;
  const found = (await allParts()).filter((p) => {
    if (!fits(p.fitment, year, body)) return false;
    if (area && !p.areas.includes(area as AreaId)) return false;
    if (searching && !matchesSearch(p, search)) return false;
    return true;
  });
  if (!search.words.length) return found;
  return rankParts(found, search);
}

/**
 * The search bar: every part, Tri-Five or not, best match first (Tri-Fives rank first).
 * "1974 rocker" finds parts titled 1973-1987; "’69 camaro quarter" finds 1967-1969 ones.
 */
export async function searchAllParts(q: string, line?: string): Promise<Part[]> {
  const search = parseSearch(q);
  if (!search.words.length && !search.years.length) return [];
  const { parts } = await everything();
  const found = parts.filter((p) => (!line || p.line === line) && matchesSearch(p, search));
  return search.words.length ? rankParts(found, search) : found;
}

// ---------- Non Tri-Five: looked up from the database on request ----------

/** Non Tri-Five parts, optionally in one vehicle line and/or matching a search. */
export async function findOtherParts({ line, q, limit = 30 }: { line?: string; q?: string; limit?: number }): Promise<{ parts: Part[]; total: number }> {
  // A search uses the same search as the search bar, limited to other cars.
  if (q && (parseSearch(q).words.length || parseSearch(q).years.length)) {
    const found = (await searchAllParts(q, line)).filter((p) => !p.triFive);
    return { parts: found.slice(0, limit), total: found.length };
  }
  const words = wordsOf(q);
  if (URL && KEY) {
    const { data, count, error } = await withColumns((cols) => {
      let query = db().from('products').select(cols, { count: 'exact' }).eq('is_published', true).not('vehicle_line', 'is', null).neq('vehicle_line', 'tri-five');
      if (line) query = query.eq('vehicle_line', line);
      for (const w of words) query = query.or(`title.ilike.%${w}%,part_number.ilike.%${w}%`);
      return query.order('title').range(0, limit - 1);
    });
    if (error) {
      if (/vehicle_line/.test(error.message)) return { parts: [], total: 0 }; // full catalog not loaded yet
      throw new Error(`Supabase: ${error.message}`);
    }
    return { parts: (data as unknown as Row[]).map(toPart).filter((p): p is Part => !!p), total: count ?? 0 };
  }
  if (LOCAL) {
    const all = localAll()
      .filter((r) => r.vehicle_line !== 'tri-five' && (!line || r.vehicle_line === line))
      .filter((r) => !words.length || words.every((w) => `${r.title} ${r.part_number ?? ''}`.toLowerCase().includes(w)))
      .sort((a, b) => a.title.localeCompare(b.title));
    return { parts: all.slice(0, limit).map(toPart).filter((p): p is Part => !!p), total: all.length };
  }
  return { parts: [], total: 0 };
}

export const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
