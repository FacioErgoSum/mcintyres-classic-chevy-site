// Which Tri-Five cars a part fits, read from its title.
// Golden Star titles are consistent enough to work out year and body style,
// e.g. "1955-1957 Chevy 2 & 4 Door Sedan Complete Floor Pan With Braces".
// When a title names no body style, the part is treated as fitting all of them.

export const YEARS = [1955, 1956, 1957] as const;
export type Year = (typeof YEARS)[number];

export const BODIES = [
  { id: '2-door-sedan', name: '2-door sedan', note: '150, 210, Del Ray, Bel Air' },
  { id: '4-door-sedan', name: '4-door sedan', note: '150, 210, Bel Air' },
  { id: '2-door-hardtop', name: '2-door hardtop', note: 'Sport Coupe' },
  { id: '4-door-hardtop', name: '4-door hardtop', note: '1956 and 1957 only' },
  { id: 'convertible', name: 'Convertible', note: 'Bel Air' },
  // 'wagon' is the 4-door wagon: it was the only wagon id before the 2-door wagon got its own (Nov 2026).
  { id: '2-door-wagon', name: '2-door wagon', note: 'Handyman' },
  { id: 'wagon', name: '4-door wagon', note: 'Townsman, Beauville' },
  { id: 'nomad', name: 'Nomad', note: '2-door sport wagon' },
  { id: 'sedan-delivery', name: 'Sedan delivery', note: '' },
] as const;
export type BodyId = (typeof BODIES)[number]['id'];

const ALL_TWO_DOOR: BodyId[] = ['2-door-sedan', '2-door-hardtop', 'convertible', 'nomad', 'sedan-delivery', '2-door-wagon'];
const ALL_FOUR_DOOR: BodyId[] = ['4-door-sedan', '4-door-hardtop', 'wagon'];
// "Passenger car" / "non-wagon": everything with a trunk.
const PASSENGER: BodyId[] = ['2-door-sedan', '4-door-sedan', '2-door-hardtop', '4-door-hardtop', 'convertible'];
const CARGO: BodyId[] = ['2-door-wagon', 'wagon', 'nomad', 'sedan-delivery'];

// Parts that only exist on a 2-door sedan. A 4-door sedan's quarter panel has the
// rear door cut into it (no quarter window), and its doors are sold as front/rear,
// so Golden Star's plain "Sedan" on these parts means the 2-door.
const TWO_DOOR_SEDAN_PART = /quarter (panel|window|glass)|inner quarter|door (skin|shell|jamb)|half pillar|body shell/;
// Panels that only passenger cars have; a wagon, Nomad or sedan delivery uses its own.
const PASSENGER_PART = /\btrunk\b|tail pan|quarter panel (section|skin|patch)|quarter to trunk/;

// bodies [] = fits every body style. byYear, when set, gives each year its own body styles
// (from Dad's review: e.g. every ’55, but only ’56 and ’57 convertibles); years and bodies
// are then the combined lists.
export type Fitment = { years: Year[]; bodies: BodyId[]; byYear?: Partial<Record<Year, BodyId[]>> };

/** Body styles made in a year: no 4-door hardtop in 1955. */
export const bodiesForYear = (y: number): BodyId[] => BODIES.map((b) => b.id).filter((b) => !(y === 1955 && b === '4-door-hardtop'));

/**
 * Fitment from a year-by-year list ({1955: [], 1956: ['convertible']}). A year that's missing
 * doesn't fit; [] or every body style made that year means all body styles.
 */
export function fitmentByYear(byYear: Partial<Record<number, string[]>>): Fitment {
  const out: Partial<Record<Year, BodyId[]>> = {};
  for (const y of YEARS) {
    const list = byYear[y];
    if (!list) continue;
    const valid = bodiesForYear(y);
    const picked = valid.filter((b) => list.includes(b));
    if (list.length && !picked.length) continue; // e.g. only a ’55 4-door hardtop, which wasn't made
    out[y] = !list.length || picked.length === valid.length ? [] : picked;
  }
  const years = YEARS.filter((y) => out[y]);
  const lists = years.map((y) => out[y]!);
  const bodies = lists.some((l) => !l.length) ? [] : BODIES.map((b) => b.id).filter((id) => lists.some((l) => l.includes(id)));
  const allSame = lists.every((l) => l.length === lists[0].length && l.every((b) => lists[0].includes(b)));
  return allSame ? { years, bodies: lists[0] ?? [] } : { years, bodies, byYear: out };
}

export function yearsFromTitle(title: string): Year[] {
  const range = title.match(/\b(?:19)?(5\d)\s*-\s*(?:19)?(5\d)\b/);
  let years: number[] = [];
  if (range) {
    for (let y = Number(range[1]); y <= Number(range[2]); y++) years.push(1900 + y);
  } else {
    years = [...title.matchAll(/\b19(5\d)\b/g)].map((m) => 1900 + Number(m[1]));
  }
  const tri = years.filter((y): y is Year => (YEARS as readonly number[]).includes(y));
  return tri.length ? [...new Set(tri)] : [...YEARS];
}

function bodiesIn(text: string): BodyId[] {
  let t = ' ' + text.toLowerCase().replace(/[^a-z0-9&/ ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const out = new Set<BodyId>();
  const two = /(2|two)\s*(dr|door)/;
  const four = /(4|four)\s*(dr|door)/;
  const both = /2\s*&\s*4\s*(dr|door)/;

  // "Non-Wagon Cars", "Passenger Car" (but not "9 Passenger Wagon")
  if (/non wagon|passenger cars?\b/.test(t)) {
    PASSENGER.forEach((b) => out.add(b));
    t = t.replace(/non wagon|passenger cars?\b/g, ' ');
  }

  if (/nomad/.test(t)) out.add('nomad');
  if (/sedan delivery|\bdelivery\b|sd delv/.test(t)) out.add('sedan-delivery');
  // "2 & 4 Door Wagon" or plain "Wagon": both. "2 Door Wagon" or "Handyman": the 2-door only.
  if (/wagon|handyman/.test(t)) {
    const w = t.replace(/nomad/g, ' ');
    const twoW = /(2|two)\s*(dr|door)\s*(station\s*)?wagon|handyman/.test(w);
    const fourW = /(4|four)\s*(dr|door)\s*(station\s*)?wagon|townsman|beauville/.test(w);
    if (both.test(w) || (!twoW && !fourW && /wagon/.test(w))) { out.add('2-door-wagon'); out.add('wagon'); }
    else {
      if (twoW) out.add('2-door-wagon');
      if (fourW) out.add('wagon');
    }
  }
  if (/conv(ertible)?\b/.test(t)) out.add('convertible');

  // hardtops
  // "ht" must be its own word: "light" and "right" end in ht too.
  if (/hardtop|\bh\/?t\b/.test(t)) {
    const fourHt = /(4|four)\s*(dr|door)\s*hardtop/.test(t);
    const twoHt = /(2|two)\s*(dr|door)\s*hardtop/.test(t) || both.test(t);
    if (fourHt) out.add('4-door-hardtop');
    if (twoHt || !fourHt) out.add('2-door-hardtop');
  }

  // sedans (not "sedan delivery")
  const sedanText = t.replace(/sedan delivery/g, '');
  if (/sedan|sedna/.test(sedanText)) {
    if (both.test(sedanText)) { out.add('2-door-sedan'); out.add('4-door-sedan'); }
    else if (/(4|four)\s*(dr|door)\s*(sedan|sedna)/.test(sedanText)) out.add('4-door-sedan');
    else if (/(2|two)\s*(dr|door)\s*(sedan|sedna)/.test(sedanText)) out.add('2-door-sedan');
    else {
      out.add('2-door-sedan');
      if (!TWO_DOOR_SEDAN_PART.test(t)) out.add('4-door-sedan');
    }
  }

  // only a door count, no body style
  if (!out.size) {
    if (both.test(t)) return [];
    if (two.test(t)) ALL_TWO_DOOR.forEach((b) => out.add(b));
    else if (four.test(t)) ALL_FOUR_DOOR.forEach((b) => out.add(b));
    // quarter-panel trim and trunk parts named only "2 Door": not the wagons
    if (out.size && /quarter|\btrunk\b/.test(t)) CARGO.forEach((b) => out.delete(b));
  }
  return [...out];
}

export function fitmentFromTitle(title: string): Fitment {
  const years = yearsFromTitle(title);
  const lower = title.toLowerCase();
  const cut = lower.search(/\bexclud|\bexcept\b|\bex\b/);
  let bodies = bodiesIn(cut >= 0 ? title.slice(0, cut) : title);
  if (cut >= 0) {
    const excluded = bodiesIn(title.slice(cut));
    if (excluded.includes('wagon') || excluded.includes('2-door-wagon')) excluded.push('nomad'); // a Nomad takes wagon parts
    if (!bodies.length) bodies = BODIES.map((b) => b.id).filter((b) => !excluded.includes(b));
    else bodies = bodies.filter((b) => !excluded.includes(b));
  }
  if (/\ball (models|body styles)\b|\ball\b(?! 2)/i.test(title) && bodies.length === 0) bodies = [];
  // No body style named, but it's a trunk or quarter-panel section: passenger cars only.
  else if (!bodies.length && PASSENGER_PART.test(lower) && !/wagon|nomad|deliver|tailgate|liftgate/.test(lower)) bodies = [...PASSENGER];
  // 4-door hardtops only existed in 1956-57
  if (bodies.includes('4-door-hardtop') && !years.some((y) => y >= 1956)) bodies = bodies.filter((b) => b !== '4-door-hardtop');
  return { years, bodies };
}

export function fits(f: Fitment, year?: number, body?: string): boolean {
  if (year && !f.years.includes(year as Year)) return false;
  if (body && f.byYear) {
    return (year ? [year as Year] : f.years).some((y) => { const l = f.byYear![y]; return !!l && (!l.length || l.includes(body as BodyId)); });
  }
  if (body && f.bodies.length && !f.bodies.includes(body as BodyId)) return false;
  return true;
}

export function describeFitment(f: Fitment): string {
  if (f.byYear) {
    // group years that share the same body styles: "’55 Chevrolet, all body styles; ’56 and ’57 Chevrolet convertible"
    const groups: { years: Year[]; bodies: BodyId[] }[] = [];
    for (const y of f.years) {
      const l = f.byYear[y] ?? [];
      const g = groups.find((x) => x.bodies.length === l.length && x.bodies.every((b) => l.includes(b)));
      if (g) g.years.push(y); else groups.push({ years: [y], bodies: l });
    }
    return groups.map((g) => describeFitment(g)).join('; ');
  }
  const yrs = f.years.length === 3 ? '’55, ’56 and ’57' : f.years.map((y) => `’${String(y).slice(-2)}`).join(' and ');
  if (!f.bodies.length) return `${yrs} Chevrolet, all body styles`;
  const names = BODIES.filter((b) => f.bodies.includes(b.id)).map((b) => (b.id === 'nomad' ? b.name : b.name.toLowerCase()));
  const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0];
  return `${yrs} Chevrolet ${list}`;
}
