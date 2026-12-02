// Searching the catalog: matching what people type to the supplier's wording, and
// ranking the part they mean first. Covers Tri-Five parts and every other car
// (Tri-Fives rank first). Safe in the browser; lib/catalog.ts runs it over the catalog.
import type { Fitment } from './fitment';

/** What search needs to know about a part. */
export type Searchable = {
  name: string;
  title: string;
  /** The supplier's own title, before our spelling and fitment fixes, so their wording still finds it. */
  supplierTitle?: string;
  partNumber: string | null;
  /** Other part numbers it's known by (e.g. Golden Star's number for a part we make). */
  altPartNumbers?: string[];
  fitment: Fitment;
  stock?: { status: string };
  /** Tri-Five part: its years come from fitment (with Dad's answers); other cars' from the title. */
  triFive?: boolean;
};

// Joins words that people write more than one way, so a search and a title always
// meet in the same spelling: "head light" / "headlight", "floorpan" / "floor pan".
export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\b(tail|head|back\s*up|parking|dome|dash|courtesy|marker)\s*(?:lights?|lamps?|lites?)\b/g, (_, a: string) => `${a.replace(/\s+/g, '')}light`)
    .replace(/\btailight/g, 'taillight')
    .replace(/\bfloorpan/g, 'floor pan')
    .replace(/\bfloor\s*boards?\b/g, 'floor pan')
    .replace(/\btrunk\s*pans?\b/g, 'trunk floor')
    .replace(/\bgrill\b/g, 'grille')
    .replace(/\bmoulding/g, 'molding')
    .replace(/\bmldg\b/g, 'molding')
    .replace(/\bweather\s*strip/g, 'weatherstrip')
    .replace(/\bdoor\s*skin/g, 'door skin')
    .replace(/\btail\s*gate/g, 'tailgate')
    .replace(/\b(?:radiator\s+)?core\s+support/g, 'radiator support')
    .replace(/\bwheel\s*(?:wells?|tubs?)\b/g, 'wheelhouse')
    .replace(/\bwheel\s*house/g, 'wheelhouse')
    .replace(/\bgas\s+tank/g, 'fuel tank')
    .replace(/\bbel[\s-]*air\b/g, 'bel air')
    .replace(/\btwo[\s-]*ten\b/g, '210')
    .replace(/\bone[\s-]*fifty\b/g, '150')
    .replace(/\bassy\b/g, 'assembly')
    .replace(/\bpiller/g, 'pillar');
}

// A word in a search that the supplier calls something else. Any one of the list counts.
export const SYNONYMS: Record<string, string[]> = {
  emblem: ['emblem', 'script', 'vee', 'badge', 'crest', 'rocket'],
  badge: ['badge', 'emblem', 'script', 'crest'],
  script: ['script', 'emblem'],
  ornament: ['ornament', 'rocket', 'emblem'],
  logo: ['emblem', 'script', 'crest'],
  bezel: ['bezel', 'ring'],
  weatherstrip: ['weatherstrip', 'seal'],
  seal: ['seal', 'weatherstrip', 'gasket'],
  trim: ['trim', 'molding', 'spear'],
  molding: ['molding', 'trim', 'spear'],
  sill: ['sill', 'scuff'],
  scuff: ['scuff', 'sill'],
  spear: ['spear', 'molding'],
  fin: ['fin'],
  carpet: ['carpet', 'mat'],
  gas: ['gas', 'fuel'],
  fuel: ['fuel', 'gas'],
  // Other cars: what people call them vs. how Golden Star titles them
  truck: ['truck', 'pickup', 'p/u', 'c10', 'c-10', 'k10', 'c20', 'suburban', 'blazer', 'c/k'],
  pickup: ['pickup', 'truck', 'p/u', 'c10', 'c-10', 'k10'],
  nova: ['nova', 'chevy ii'],
  mopar: ['dodge', 'plymouth', 'chrysler'],
  vw: ['volkswagen', 'vw'],
  volkswagen: ['volkswagen', 'vw'],
  benz: ['benz', 'mercedes'],
  mercedes: ['mercedes', 'benz'],
  tank: ['tank'],
};

// Words that describe the car, not the part. They help rank results but aren't required
// ("56 bel air fender" finds a '56 fender even when its title doesn't say Bel Air).
export const SOFT = new Set(['chevy', 'chevrolet', 'chev', 'car', 'cars', 'for', 'the', 'a', 'an', 'my', 'of', 'and', 'bel', 'air', '150', '210', 'tri', 'five', 'trifive', 'tri-five', 'del', 'ray', 'delray']);
// Series names. A search for one ranks parts made for another series lower.
// (A Nomad is a Bel Air, so it isn't one of them.)
const SERIES = ['bel air', '210', '150', 'del ray'];
// Words that can follow the part's name without making it a different part:
// "Quarter Panel LH", "Quarter Panel w/Trim Holes". Any other word means it's a piece
// of that part ("Quarter Panel Section", "Hood Latch").
const STILL_THE_PART = new Set(['lh', 'rh', 'pair', 'set', 'each', 'w', 'with', 'without', 'wo', 'no', 'not', 'complete', 'assembly', 'full', 'original', 'style', 'type', 'for', 'and', 'only', 'left', 'right', 'front', 'rear', 'upper', 'lower', 'inner', 'outer', 'chrome', 'stainless', 'gold', 'black', 'painted', 'primed', 'smooth', 'smoothie', 'v8', '6', 'cylinder', 'show', 'quality', 'exact', 'reproduction', 'oe', 'oem', 'by', 'in', 'kit']);

// "pans" → "pan", "assemblies" → "assembly"; titles are matched by substring, so "pan" still finds "pans".
export function singular(w: string): string {
  if (w.length <= 3 || /\d/.test(w) || /ss$/.test(w)) return w;
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
  if (/(sh|ch|x)es$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

const wordsOf = (q?: string) => (q || '').toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9.\-/&]/g, '')).filter(Boolean);

export type Search = { words: string[]; soft: string[]; years: number[]; series: string[] };

// A model year someone typed: "1974", "74" or "’74" (apostrophes are dropped before this).
// Two digits from 28 up mean the 1900s; smaller numbers are left alone ("2 door").
function typedYear(t: string): number | null {
  let m = t.match(/^(19\d\d|20[0-2]\d)$/);
  if (m) return Number(m[1]);
  m = t.match(/^(\d\d)$/);
  if (m && Number(m[1]) >= 28) return 1900 + Number(m[1]);
  return null;
}
// "73-87" or "1973-1987" typed as one word: every year in between.
function typedRange(t: string): number[] | null {
  const m = t.match(/^(\d{2}|\d{4})-(\d{2}|\d{4})$/);
  if (!m) return null;
  const a = typedYear(m[1]);
  let b = typedYear(m[2]);
  if (a && b && b < a && m[2].length === 2) b = Math.floor(a / 100) * 100 + Number(m[2]);
  if (!a || !b || b < a || b - a > 40) return null;
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/**
 * The model years a title names: "1973-1987 Chevy C10" → 1973 to 1987,
 * "1967-72 Camaro" → 1967 to 1972, "1965, 1966 Impala" → 1965 and 1966.
 */
export function modelYearsOf(title: string): number[] {
  const out = new Set<number>();
  const t = title.replace(/[–—]/g, '-');
  const ranged = t.replace(/\b(19\d\d|20[0-2]\d)\s*-\s*(19\d\d|20[0-2]\d|\d\d)\b/g, (_m, a: string, b: string) => {
    const from = Number(a);
    let to = b.length === 2 ? Math.floor(from / 100) * 100 + Number(b) : Number(b);
    if (to < from) to += 100;
    if (to - from <= 60) for (let y = from; y <= to; y++) out.add(y);
    return ' ';
  });
  for (const m of ranged.matchAll(/\b(19\d\d|20[0-2]\d)\b/g)) out.add(Number(m[1]));
  return [...out];
}

export function parseSearch(q?: string): Search {
  const norm = normalizeSearchText(q || '');
  const all = wordsOf(norm);
  const years: number[] = [];
  const words: string[] = [];
  const soft: string[] = [];
  for (const raw of all) {
    const range = typedRange(raw);
    if (range) { years.push(...range); continue; }
    const y = typedYear(raw);
    if (y) { years.push(y); continue; }
    const w = singular(raw);
    (SOFT.has(raw) ? soft : words).push(w);
  }
  const series = SERIES.filter((s) => new RegExp(`\\b${s}\\b`).test(norm));
  // Only car words ("bel air"): then they are the search.
  if (!words.length && soft.length) return { words: soft, soft: [], years, series };
  return { words, soft, years, series };
}

const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Worked out once per part and kept: the catalog has about 11,000 parts and every search reads them all.
type Prepared = { hay: string; pns: string[]; years: number[] };
const prepared = new WeakMap<Searchable, Prepared>();
function prep(p: Searchable): Prepared {
  let x = prepared.get(p);
  if (!x) {
    x = {
      hay: normalizeSearchText(`${p.name} ${p.title} ${p.supplierTitle ?? ''} ${p.partNumber ?? ''} ${(p.altPartNumbers || []).join(' ')}`),
      pns: [p.partNumber, ...(p.altPartNumbers || [])].filter(Boolean).map((n) => compact(n!)),
      years: p.triFive !== false && p.fitment.years.length ? [...p.fitment.years] : modelYearsOf(p.supplierTitle ?? p.title),
    };
    prepared.set(p, x);
  }
  return x;
}
const numbersOf = (p: Searchable) => prep(p).pns;

function matchesWord(hay: string, pns: string[], w: string): boolean {
  if (hay.includes(w)) return true;
  // Part numbers with or without the dash or space: FP13-551L, FP13551L, FP13 551L
  if (/\d/.test(w) && pns.some((pn) => pn.includes(compact(w)))) return true;
  return (SYNONYMS[w] || []).some((s) => hay.includes(s));
}

export function matchesSearch(p: Searchable, s: Search): boolean {
  const { hay, pns, years } = prep(p);
  if (s.years.length && !s.years.some((y) => years.includes(y))) return false;
  return s.words.every((w) => matchesWord(hay, pns, w));
}

// Words that make a title a different kind of part than the one searched for
// when they come right after it: "Fender Emblem", "Quarter Panel Molding", "Hood Hinge".
const ACCESSORY = /^(to|emblems?|scripts?|ornaments?|badges?|decals?|letters?|moldings?|mouldings?|trim|spears?|clips?|brackets?|braces?|kits?|aprons?|extensions?|bolts?|screws?|nuts?|gaskets?|seals?|weatherstrips?|latch(es)?|hinges?|patch(es)?|sections?|supports?|reinforcements?|fillers?|retainers?|grommets?|spacers?|plugs?|covers?|inserts?|liners?|bezels?|lens(es)?|bumpers?|pads?|stops?|springs?|cables?|rods?|handles?|knobs?|locks?|strikers?|channels?|runners?|regulators?|tracks?|guides?|shims?|hardware|insulation|mounting|mount|backing)$/;
// Words for the car's body, not the part ("1956 quarter sedan").
const BODY_WORD = /^(sedan|hardtop|convertible|wagon|nomad|coupe|door|delivery|pickup|truck|car|cars)$/;
const SMALL_BITS = /\b(braces?|brackets?|patch(es)?|sections?|supports?|clips?|extensions?|reinforcements?|gaskets?|seals?|plugs?|hardware|bolts?|screws?|retainers?|shims?|grommets?|spacers?|block off)\b/i;
const word = (w: string) => new RegExp(`\\b${esc(w)}(s|es)?\\b`);

/**
 * How well a part matches a search, so the part people mean comes first:
 * - a part number typed in full beats everything
 * - the exact phrase beats the words apart, whole words beat parts of words
 *   ("pan" in "panel"), and the supplier's other word for it ("script" for "emblem") counts a little less
 * - the main panel beats its braces and patches unless those were searched for
 * - a search naming a series ("bel air") ranks that series first and other series last
 */
export function searchScore(p: Searchable, s: Search): number {
  const words = [...s.words, ...s.soft];
  // "2 Door" and "4 Door" describe the car, not the part
  const text = normalizeSearchText(`${p.name} ${p.title}`).replace(/\b\d\s*-?\s*(door|dr)s?\b/g, ' ');
  const pns = numbersOf(p);
  const typed = compact(s.words.join(''));
  let score = 0;
  if (typed && pns.includes(typed)) score += 1000;
  else if (s.words.some((w) => w.length > 3 && /\d/.test(w) && pns.some((pn) => pn.startsWith(compact(w))))) score += 300;

  const phrase = s.words.join(' ');
  if (s.words.length > 1 && new RegExp(`\\b${esc(phrase)}(s|es)?\\b`).test(text)) score += 100;
  for (const w of s.words) {
    if (word(w).test(text)) score += 20;
    else if ((SYNONYMS[w] || []).some((x) => word(x).test(text))) score += 12;
    else if (new RegExp(`\\b${esc(w)}`).test(text)) score += 5;
  }
  for (const w of s.soft) if (word(w).test(text)) score += 4;

  // Series: "bel air emblem" puts Bel Air parts first and 150/210-only parts last.
  if (s.series.length) {
    const named = SERIES.filter((x) => new RegExp(`\\b${x}\\b`).test(text));
    if (s.series.some((x) => named.includes(x))) score += 30;
    else if (named.length) score -= 40;
  }

  // "Kit with Factory Style Hood" or "Hood Latch" are not the hood itself
  const title = normalizeSearchText(p.title).replace(/\b\d\s*-?\s*(door|dr)s?\b/g, ' ').replace(/\s*\(.*?\)\s*/g, ' ').replace(/[,\s]+(lh|rh|pair|set|each)\s*$/i, '').trim();
  const head = s.words[0];
  if (head) {
    const at = title.search(new RegExp(`\\b${esc(head)}`));
    const joiner = title.search(/\b(with|w\/|incl|for|to|fits?|inside|behind|under)\b/);
    if (joiner >= 0 && at > joiner) score -= 25;
    if (word(s.words[s.words.length - 1]).test(title) && new RegExp(`\\b${esc(s.words[s.words.length - 1])}(s|es)?$`).test(title)) score += 10;
    // "Quarter Panel Section", "Hood Latch": a piece of the part, not the part itself.
    // Checked after the whole search and after each part word in it ("quarter" in
    // "Sedan Quarter Window Regulator"); body-style words like "sedan" don't count.
    // "Panel" is skipped over, so "Quarter Panel Molding" is a molding.
    const anchors = [...(s.words.length > 1 ? [s.words.join(' ')] : []), ...s.words.filter((w) => !BODY_WORD.test(w))];
    let worst = 0;
    for (const a of anchors) {
      const after = title.match(new RegExp(`\\b${esc(a)}(?:s|es)?\\s+(?:[&+]\\s+)?(?:panels?\\s+)?(?:\\d+\\s+)*([a-z]+)`));
      if (!after || STILL_THE_PART.has(after[1]) || s.soft.includes(after[1]) || s.words.includes(singular(after[1]))) continue;
      // "Fender Emblem", "Rocker Panel Molding": a different kind of part altogether, below every real match
      worst = Math.min(worst, ACCESSORY.test(after[1]) ? -110 : -20);
    }
    score += worst;
  }
  // Only the part's own name counts, not what comes with it ("Grille Complete With Chrome Brace").
  const small = SMALL_BITS.exec(p.title.split(/\b(?:with|w\/|incl)\b/i)[0]);
  if (small && !words.some((w) => small[0].toLowerCase().startsWith(w))) score -= 30;
  // We're a Tri-Five shop: their parts come first, then other Chevy and GM parts.
  if (p.triFive) score += 200;
  else if (/\b(chevy|chevrolet|gmc|gm)\b/i.test(p.supplierTitle ?? p.title)) score += 3;
  return score;
}

/** Best match first; among equal matches, parts in stock, then the shorter (more basic) name. */
export function rankParts<T extends Searchable>(parts: T[], s: Search): T[] {
  const scores = new Map(parts.map((p) => [p, searchScore(p, s)]));
  const out = (p: T) => (p.stock?.status === 'out' ? 1 : 0);
  return [...parts].sort((a, b) => scores.get(b)! - scores.get(a)! || out(a) - out(b) || a.name.length - b.name.length || a.title.localeCompare(b.title));
}

// ---------- Did you mean: fixing small typos in a search ----------

/** Every word in the catalog's names, with how often it appears (common words win ties). */
export function vocabularyOf(parts: Searchable[]): Map<string, number> {
  const words = new Map<string, number>();
  for (const p of parts) {
    for (const w of normalizeSearchText(`${p.name} ${p.title}`).split(/[^a-z]+/)) {
      if (w.length >= 3) words.set(w, (words.get(w) || 0) + 1);
    }
  }
  for (const w of Object.keys(SYNONYMS)) words.set(w, words.get(w) || 1);
  return words;
}

// Letters changed, added, dropped or swapped ("qaurter" → "quarter" is 1).
function typoDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/**
 * A corrected search when a word looks like a typo ("headight" → "headlight"), or null.
 * Only words the catalog doesn't contain are changed; numbers and part numbers never are.
 */
export function suggestFrom(words: Map<string, number>, q: string): string | null {
  const known = [...words.keys()];
  let changed = false;
  const out = normalizeSearchText(q)
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const w = token.replace(/[^a-z]/g, '');
      if (w.length < 4 || /\d/.test(token) || SOFT.has(w) || words.has(w) || words.has(singular(w))) return token;
      if (known.some((k) => k.includes(w))) return token; // part of a word, e.g. "bump"
      const max = w.length <= 5 ? 1 : 2;
      let best: { word: string; dist: number; count: number } | null = null;
      for (const k of known) {
        const dist = typoDistance(w, k, max);
        if (dist > max) continue;
        const count = words.get(k)!;
        if (!best || dist < best.dist || (dist === best.dist && count > best.count)) best = { word: k, dist, count };
      }
      if (!best) return token;
      changed = true;
      return best.word;
    });
  return changed ? out.join(' ') : null;
}
