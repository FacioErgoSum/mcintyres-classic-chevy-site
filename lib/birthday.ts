// A car's "birthday": the day it most likely left the assembly line, worked out
// from its serial number. Safe in the browser and on the server.
//
// Chevrolet recorded the last serial number each plant built each month. A car's
// place between two month-ends, spread over that month's working days, gives
// its day:
//   daily rate  r = (this month's last serial − last month's) / working days
//   work day    k = ⌈(serial − last month's last serial) / r⌉
// Working days skip Sundays, Saturdays and the paid holidays below. Expect about
// ±3 days; October '56 includes start-up, so it's rougher.
//
// Only 1957 is covered: the published '55 and '56 tables look partly estimated.
// Source: TriFive Chevys, "VIN Production Dates for 1955 to 1957"
// (BIRTHDAY_SOURCE below), traced by TriFive.com members to GM memos.

export const BIRTHDAY_SOURCE = {
  title: 'VIN Production Dates for 1955 to 1957',
  publisher: 'TriFive Chevys',
  url: 'https://www.trifivechevys.com/docs/modelSeriesBreakdownFor1955to1957.pdf',
};

// Months covered, in order: October 1956 through September 1957.
const MONTHS: [number, number][] = [
  [1956, 10], [1956, 11], [1956, 12], [1957, 1], [1957, 2], [1957, 3],
  [1957, 4], [1957, 5], [1957, 6], [1957, 7], [1957, 8], [1957, 9],
];

// Last serial number built at each plant at the end of each month above.
// 1957 serials start at 100001 at every plant.
const MONTH_ENDS: Record<string, number[]> = {
  A: [109975, 123334, 134658, 147302, 157412, 167797, 177537, 186371, 194669, 205220, 216865, 221901],
  B: [113415, 129992, 146079, 163799, 177013, 190262, 204671, 218431, 232956, 247406, 261484, 267216],
  F: [116099, 136560, 153666, 172756, 188348, 203457, 220038, 236822, 253147, 269792, 286307, 292707],
  J: [116121, 135983, 152981, 171706, 186991, 203233, 220579, 237087, 252716, 270606, 288302, 295426],
  K: [107857, 117842, 126446, 135581, 143729, 152191, 161144, 169617, 177782, 186716, 195651, 199286],
  L: [108265, 119506, 128782, 139132, 148533, 158450, 168938, 178561, 187493, 197711, 207961, 212803],
  N: [113148, 128666, 141442, 155751, 166686, 178423, 190881, 204489, 216992, 231294, 244514, 250266],
  O: [106254, 114912, 122499, 130611, 137028, 143363, 148688, 153655, 158331, 163772, 169131, 171442],
  S: [117100, 137257, 155520, 174862, 193283, 213219, 231331, 249081, 266025, 285908, 306039, 314393],
  T: [117678, 140847, 160765, 181777, 197837, 213104, 230922, 248339, 267447, 285521, 303140, 310198],
};

// Days the line didn't run besides weekends: Thanksgiving, Christmas, New Year's,
// Memorial Day, Independence Day, Labor Day.
const HOLIDAYS = new Set(['1956-11-22', '1956-12-25', '1957-01-01', '1957-05-30', '1957-07-04', '1957-09-02']);

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function workDays(y: number, m: number): number[] {
  const out: number[] = [];
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = 1; d <= n; d++) {
    const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (w !== 0 && w !== 6 && !HOLIDAYS.has(iso(y, m, d))) out.push(d);
  }
  return out;
}

export type Birthday = {
  date: string; // 'YYYY-MM-DD'
  number: number; // the car's number at its plant that model year (15,299 = the 15,299th built there)
};

/** The estimated build day for a 1957 serial number like VC57S115299, or null. */
export function carBirthday(serial: string | null | undefined): Birthday | null {
  const m = (serial || '').toUpperCase().replace(/[\s.\-–]/g, '').match(/^V?[ABCD]57([ABFJKLNOST])([0-9O]{6})$/);
  if (!m) return null;
  const ends = MONTH_ENDS[m[1]];
  const s = Number(m[2].replace(/O/g, '0'));
  const i = ends.findIndex((e) => s <= e);
  if (s < 100001 || i < 0) return null;
  const prev = i ? ends[i - 1] : 100000;
  const [y, mo] = MONTHS[i];
  const days = workDays(y, mo);
  const rate = (ends[i] - prev) / days.length;
  const k = Math.min(Math.max(Math.ceil((s - prev) / rate), 1), days.length);
  return { date: iso(y, mo, days[k - 1]), number: s - 100000 };
}

const parse = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** "Monday, October 29, 1956" */
export const birthdayLong = (date: string) =>
  parse(date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Whole years old on the given day (today by default). */
export function ageOn(date: string, today = new Date()): number {
  const b = parse(date);
  let age = today.getFullYear() - b.getUTCFullYear();
  if (today.getMonth() < b.getUTCMonth() || (today.getMonth() === b.getUTCMonth() && today.getDate() < b.getUTCDate())) age--;
  return age;
}

/** True on the car's birthday (by the viewer's own calendar). */
export function isBirthday(date: string, today = new Date()): boolean {
  const b = parse(date);
  return today.getMonth() === b.getUTCMonth() && today.getDate() === b.getUTCDate();
}

/** "70th" */
export function ordinal(n: number): string {
  const t = n % 100;
  const s = t >= 11 && t <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s}`;
}

/** A yearly, all-day calendar event, as the text of an .ics file. */
export function birthdayIcs(date: string, title: string, note: string, url?: string): string {
  const d = date.replace(/-/g, '');
  const next = parse(date);
  next.setUTCDate(next.getUTCDate() + 1);
  const end = next.toISOString().slice(0, 10).replace(/-/g, '');
  const esc = (t: string) => t.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//McIntyre’s Classic Chevy//Car birthday//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:car-${d}-${Math.random().toString(36).slice(2)}@mcintyresclassicchevy.com`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${end}`,
    'RRULE:FREQ=YEARLY',
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(note)}`,
    ...(url ? [`URL:${url}`] : []),
    'TRANSP:TRANSPARENT',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

/** Google Calendar "add event" link for the same yearly event. */
export function birthdayGoogleUrl(date: string, title: string, note: string): string {
  const d = date.replace(/-/g, '');
  const next = parse(date);
  next.setUTCDate(next.getUTCDate() + 1);
  const end = next.toISOString().slice(0, 10).replace(/-/g, '');
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${d}/${end}`, details: note, recur: 'RRULE:FREQ=YEARLY' });
  return `https://calendar.google.com/calendar/render?${q}`;
}
