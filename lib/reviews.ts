import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import bundled from '@/data/fitment-review.json';
import { fitmentByYear, type BodyId, type Fitment, type Year } from './fitment';
import { AREAS, type AreaId } from './areas';

// Dad's answers from the /review page: which cars each part really fits and where
// it goes on the car. They are saved in data/fitment-review.json (commit it with
// the site) and take the place of the guess worked out from the supplier's title.

export type Review = {
  status: 'approved' | 'corrected'; // approved: the guess was right; corrected: Dad changed it
  /** Years the part fits, each with its body styles ([] = all body styles that year). */
  fit: Partial<Record<Year, BodyId[]>>;
  areas: AreaId[];
  notTriFive?: boolean; // doesn't fit a ’55–’57 car: kept out of the Tri-Five catalog
  notes?: string; // anything Dad knows about the part (just for us)
  siteNote?: string; // a fitment note shown to customers under “Fits”
  /** Word fixes in the part's name and description, e.g. Bel Air → 150/210 (case doesn't matter). */
  rename?: { from: string; to: string }[];
  by?: string;
  at: string; // when it was saved
  title: string; // the supplier's title at the time, in case it changes later
};
export type Reviews = Record<string, Review>;

export const REVIEW_FILE = path.join(process.cwd(), 'data', 'fitment-review.json');

// The first answers were saved as one years list and one body styles list for all of them.
type Saved = Omit<Review, 'fit'> & { fit?: Review['fit']; years?: Year[]; bodies?: BodyId[] };
function upgrade(raw: unknown): Reviews {
  const out: Reviews = {};
  for (const [handle, r] of Object.entries((raw || {}) as Record<string, Saved>)) {
    const { years, bodies, ...rest } = r;
    out[handle] = { ...rest, fit: r.fit ?? Object.fromEntries((years || []).map((y) => [y, bodies || []])) };
  }
  return out;
}
let bundledReviews: Reviews | null = null;

/** The site's fitment from a review. */
export const reviewFitment = (r: Review): Fitment => fitmentByYear(r.fit);

// While developing, read the file itself so new answers show up at once.
// A deployed site uses the copy built into it.
let disk: { mtime: number; reviews: Reviews } | null = null;
export function loadReviews(): Reviews {
  if (process.env.NODE_ENV === 'production') return (bundledReviews ??= upgrade(bundled));
  try {
    const mtime = fs.statSync(REVIEW_FILE).mtimeMs;
    if (disk?.mtime !== mtime) disk = { mtime, reviews: upgrade(JSON.parse(fs.readFileSync(REVIEW_FILE, 'utf8'))) };
    return disk.reviews;
  } catch {
    return {};
  }
}


/** Checks an answer sent from the review page; returns the clean review or an error message. */
export function cleanReview(input: unknown, title: string): Review | string {
  const r = input as Partial<Review>;
  if (!r || (r.status !== 'approved' && r.status !== 'corrected')) return 'status must be approved or corrected';
  if (r.notTriFive) r.fit = {}; // doesn't fit any ’55–’57, so no years or body styles
  if (!r.fit || typeof r.fit !== 'object') return 'no fitment given';
  // normalized: site order, and every body style made that year saved as [] (all)
  const f = fitmentByYear(r.fit as Record<number, string[]>);
  if (!f.years.length && !r.notTriFive) return 'pick at least one year';
  const fit = Object.fromEntries(f.years.map((y) => [y, f.byYear ? f.byYear[y]! : f.bodies])) as Review['fit'];
  const areas = AREAS.map((a) => a.id).filter((id) => (r.areas || []).includes(id)) as AreaId[];
  const out: Review = { status: r.status, fit, areas, at: new Date().toISOString(), title };
  if (r.notTriFive) out.notTriFive = true;
  const notes = (r.notes || '').trim().slice(0, 2000);
  if (notes) out.notes = notes;
  const siteNote = (r.siteNote || '').trim().slice(0, 500);
  if (siteNote) out.siteNote = siteNote;
  const by = (r.by || '').trim().slice(0, 40);
  if (by) out.by = by;
  return out;
}

/** Saves (or with null, removes) one part's review. Development only. */
export function saveReview(handle: string, review: Review | null): Reviews {
  let all: Reviews = {};
  try { all = upgrade(JSON.parse(fs.readFileSync(REVIEW_FILE, 'utf8'))); } catch { /* first save */ }
  // word fixes are made in the file, not on the review page: keep them
  if (review && all[handle]?.rename && !review.rename) review = { ...review, rename: all[handle].rename };
  if (review) all[handle] = review;
  else delete all[handle];
  const sorted = Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]]));
  fs.mkdirSync(path.dirname(REVIEW_FILE), { recursive: true });
  const tmp = REVIEW_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(sorted, null, 2) + '\n');
  fs.renameSync(tmp, REVIEW_FILE);
  return sorted;
}
