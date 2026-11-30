// When Dad's fitment (from /review) disagrees with the body styles or years in the
// supplier's title, the title would tell customers the wrong thing, e.g. "Hardtop/Sedan
// Front Long Floor Pan Brace" when it also fits wagons. This rewrites the part of the
// title that names the cars, from Dad's answer, so the name and the "Fits" line agree.
// Safe in the browser.
import { BODIES, YEARS, bodiesForYear, type BodyId, type Fitment, type Year } from './fitment';

// Every body style the fitment covers in any of its years.
function bodiesOf(f: Fitment): Set<BodyId> {
  const out = new Set<BodyId>();
  for (const y of f.years) {
    const list = f.byYear ? f.byYear[y] ?? [] : f.bodies;
    (list.length ? list : bodiesForYear(y)).forEach((b) => out.add(b));
  }
  return out;
}

const same = <T,>(a: Set<T>, b: Set<T>) => a.size === b.size && [...a].every((x) => b.has(x));

// The words in a title that name the cars: "2 & 4 Door Sedan", "Hardtop/Convertible",
// "Nomad/Wagon/Sedan Delivery", "All 2 Door", "Car & Wagon".
// "Door" only counts after a number ("2 Door", "2 & 4 Door"), so "Door Skin" keeps its "Door".
const BODY_WORD = String.raw`(?:(?:2|4|two|four)(?:\s*&\s*(?:2|4))?\s*-?\s*(?:doors?|dr)\b|sedan\s+delivery|sedans?|sedna|hardtops?|h\/?t|convertibles?|conv|station\s+wagons?|wagons?|nomads?|cars?|all(?:\s+models|\s+body\s+styles?)?|non-?wagon|passenger(?:\s+cars?)?|handyman|beauville|townsman)`;
// Years, make, then any series names ("Bel Air/210/150", "Two-Ten Series") before the body words.
const LEAD = String.raw`(?:19)?\d\d(?:\s*-\s*(?:19)?\d\d)?\s+(?:Chevy|Chevrolet)\s+(?:(?:bel\s*air|210|150|one-fifty|two-ten|del\s*ray)(?:\s+series)?(?:\s*[/,]\s*|\s+))*`;
const SPAN = new RegExp(String.raw`^(${LEAD})((?:${BODY_WORD}(?:\s*[/&,]\s*|\s+(?:&|and)\s+|\s+))*${BODY_WORD})(?=[\s/,]|$)`, 'i');
// "(Except Convertible)", "Except Wagon", "Excludes Nomad" at the end
const EXCEPT = /\s*\(?\b(?:except|excludes?|excluding|exc|ex)\b[^)]*\)?\s*$/i;
// "(Except Nomad/Wagon)" in the middle
const EXCEPT_INSIDE = /\s*\((?:except|excludes?|excluding|exc|ex)\b[^)]*\)/gi;
const YEARS_AT_START = /^(?:19)?(\d\d)(?:\s*-\s*(?:19)?(\d\d))?/;

/** Words for a set of body styles, the way parts catalogs write them ("2 Door Sedan/Hardtop/Wagon"). */
export function bodyWords(bodies: Set<BodyId>, years: Year[]): string {
  const has = (b: BodyId) => bodies.has(b);
  const all = new Set(years.flatMap((y) => bodiesForYear(y)));
  if ([...all].every(has)) return '';
  const missing = [...all].filter((b) => !has(b));
  const groups: { door?: '2' | '4'; noun: string }[] = [];
  if (has('2-door-sedan') && has('4-door-sedan')) groups.push({ noun: 'Sedan' });
  else if (has('2-door-sedan')) groups.push({ door: '2', noun: 'Sedan' });
  else if (has('4-door-sedan')) groups.push({ door: '4', noun: 'Sedan' });
  const fourHtMade = years.some((y) => y >= 1956);
  if (has('2-door-hardtop') && (has('4-door-hardtop') || !fourHtMade)) groups.push({ noun: 'Hardtop' });
  else if (has('2-door-hardtop')) groups.push({ door: '2', noun: 'Hardtop' });
  else if (has('4-door-hardtop')) groups.push({ door: '4', noun: 'Hardtop' });
  if (has('convertible')) groups.push({ noun: 'Convertible' });
  if (has('2-door-wagon') && has('wagon')) groups.push({ noun: 'Wagon' });
  else if (has('2-door-wagon')) groups.push({ door: '2', noun: 'Wagon' });
  else if (has('wagon')) groups.push({ door: '4', noun: 'Wagon' });
  if (has('nomad')) groups.push({ noun: 'Nomad' });
  if (has('sedan-delivery')) groups.push({ noun: 'Sedan Delivery' });

  // Nearly everything: say what it doesn't fit.
  if (groups.length >= 5 && missing.length <= 2) {
    const names = bodyWords(new Set(missing), years) || missing.map((b) => BODIES.find((x) => x.id === b)!.name).join(' & ');
    return `All Except ${names.replace(/\//g, ' & ')}`;
  }
  // One door count for the whole list when the doors agree: "2 Door Sedan/Hardtop/Wagon".
  const doors = new Set(groups.map((g) => g.door).filter(Boolean));
  const twoDoorOnly = [...bodies].every((b) => ['2-door-sedan', '2-door-hardtop', 'convertible', '2-door-wagon', 'nomad', 'sedan-delivery'].includes(b));
  const fourDoorOnly = [...bodies].every((b) => ['4-door-sedan', '4-door-hardtop', 'wagon'].includes(b));
  if (doors.size === 1 && (twoDoorOnly || fourDoorOnly)) {
    return `${[...doors][0]} Door ${groups.map((g) => g.noun).join('/')}`;
  }
  return groups.map((g) => (g.door ? `${g.door} Door ${g.noun}` : g.noun)).join('/');
}

function yearWords(years: Year[]): string {
  if (years.length === YEARS.length) return '1955-1957';
  if (years.length === 1) return String(years[0]);
  const run = years.every((y, i) => i === 0 || y === years[i - 1] + 1);
  return run ? `${years[0]}-${years[years.length - 1]}` : years.join(' & ');
}

/**
 * The supplier's title, rewritten where it disagrees with Dad's fitment.
 * Returns the title unchanged when they agree (or when the title can't be read).
 */
export function retitle(title: string, guessed: Fitment, dad: Fitment): string {
  if (!dad.years.length) return title;
  const yearsDiffer = !same(new Set(guessed.years), new Set(dad.years));
  const bodiesDiffer = !same(bodiesOf(guessed), bodiesOf(dad));
  if (!yearsDiffer && !bodiesDiffer) return title;

  let t = title;
  // Only a range inside ’55–’57: "1955-1960" also covers cars Dad didn't check, so it stays.
  const ys = t.match(YEARS_AT_START);
  const inTriFive = ys && [ys[1], ys[2] ?? ys[1]].every((y) => Number(y) >= 55 && Number(y) <= 57);
  if (!inTriFive) return title; // Dad's answer only covers the ’55–’57 cars
  if (yearsDiffer) t = t.replace(YEARS_AT_START, yearWords(dad.years));
  if (bodiesDiffer) {
    const words = bodyWords(bodiesOf(dad), dad.years);
    t = t.replace(EXCEPT, '').replace(EXCEPT_INSIDE, '');
    const m = t.match(SPAN);
    if (m) {
      t = m[1] + (words ? words + ' ' : '') + t.slice(m[0].length).replace(/^\s*[-/,]?\s*/, '');
    } else {
      const lead = t.match(new RegExp(`^(${LEAD})`, 'i'));
      if (lead && words) t = lead[1] + words + ' ' + t.slice(lead[0].length);
    }
  }
  return t.replace(/\s{2,}/g, ' ').trim();
}
