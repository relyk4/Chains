// Dates and working days for the server and the page: one copy, so a number on screen is the number stored
// (DECISIONS 60). Dates are plain days, YYYY-MM-DD; inside, a day is its UTC day number (days since 1970-01-01), so
// no local time zone can move it. Pure functions, no I/O.

const DAY_MS = 864e5;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Short month names, January first. */
export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A YYYY-MM-DD day as "Mar 7", with no year: only where the year stands beside it, as in a calendar's cells. */
export const bareDay = (d: string): string => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}`;
/** A YYYY-MM-DD day with its year whichever it is: "Mar 7, 2028". */
export const yearDay = (d: string): string => `${bareDay(d)}, ${d.slice(0, 4)}`;
/** A YYYY-MM-DD day as every date is written (#611): "Mar 7" in the current year, "Mar 7, 2028" in any other. */
export const monDay = (d: string): string => (+d.slice(0, 4) === new Date().getFullYear() ? bareDay(d) : yearDay(d));
/** The two ends of a range that always says its year: once, at the end, unless they differ. */
export const yearPair = (a: string, b: string): [string, string] => [a.slice(0, 4) === b.slice(0, 4) ? bareDay(a) : yearDay(a), yearDay(b)];
/** The two ends of a range, to join with a dash or "to": one year is said once, at the end, and only when it isn't the
 * current one; a range over New Year has both. */
export const dayPair = (a: string, b: string): [string, string] => (a.slice(0, 4) === b.slice(0, 4) ? [bareDay(a), monDay(b)] : yearPair(a, b));
/** The same rule for an instant (seconds) that toLocaleString() writes: the option that adds its year, or none. */
export const yearOpt = (sec: number): { year?: "numeric" } => (new Date(sec * 1000).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" });
/** The room a chart leaves per date label on an axis that has `px` for "Mar 7": over twice that
 * with years, so the last label, which ends at the edge, stays clear of the one before it. */
export const labelRoom = (px: number, ...ds: string[]): number => (ds.some(d => monDay(d).length > 6) ? px * 2.2 : px);

/** A YYYY-MM-DD day as its day number, or null when it isn't one (Feb 31 and month 13 included). */
export function dayNum(s: string): number | null {
  if (!ISO.test(s)) return null;
  const y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
  const n = ymdNum(y, m, d);
  return isoDay(n) === s ? n : null;
}

/** A day number as YYYY-MM-DD. */
export const isoDay = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** Year, month (1-12) and day as a day number; out-of-range parts roll over as Date.UTC does. */
export const ymdNum = (y: number, m: number, d: number): number => Math.round(Date.UTC(y, m - 1, d) / DAY_MS);

/** Monday 0 … Sunday 6. */
export const weekday = (n: number): number => (new Date(n * DAY_MS).getUTCDay() + 6) % 7;

function need(s: string): number {
  const n = dayNum(s);
  if (n === null) throw new Error(`Not a date: ${JSON.stringify(s)} (expected YYYY-MM-DD)`);
  return n;
}

export interface Holiday { date: string; name: string }

/** Admin changes to the federal list: observed dates turned off, and extra days off. */
export interface HolidayOverrides { off?: readonly string[]; add?: readonly Holiday[] }

/** The n-th (1-based) given weekday (Monday 0) of a month; n = -1 is the last one. */
function nth(y: number, m: number, wd: number, n: number): number {
  if (n < 0) {
    const last = ymdNum(y, m + 1, 0);
    return last - ((weekday(last) - wd + 7) % 7);
  }
  const first = ymdNum(y, m, 1);
  return first + ((wd - weekday(first) + 7) % 7) + (n - 1) * 7;
}

/** A fixed-date holiday's observed day: Saturday moves to the Friday before, Sunday to the Monday after. */
function shift(n: number): number {
  const w = weekday(n);
  return w === 5 ? n - 1 : w === 6 ? n + 1 : n;
}

/** The 11 US federal holidays observed in `year`, by date. New Year's Day of the next year counts here when it is
 * observed on Dec 31; this year's, observed on the Dec 31 before, does not. */
export function observed(year: number): Holiday[] {
  const fixed = (m: number, d: number, name: string, y = year): [number, string] => [shift(ymdNum(y, m, d)), name];
  const all: [number, string][] = [
    fixed(1, 1, "New Year's Day"),
    [nth(year, 1, 0, 3), "Martin Luther King Jr. Day"],
    [nth(year, 2, 0, 3), "Washington's Birthday"],
    [nth(year, 5, 0, -1), "Memorial Day"],
    fixed(6, 19, "Juneteenth"),
    fixed(7, 4, "Independence Day"),
    [nth(year, 9, 0, 1), "Labor Day"],
    [nth(year, 10, 0, 2), "Columbus Day"],
    fixed(11, 11, "Veterans Day"),
    [nth(year, 11, 3, 4), "Thanksgiving Day"],
    fixed(12, 25, "Christmas Day"),
    fixed(1, 1, "New Year's Day", year + 1),
  ];
  const lo = ymdNum(year, 1, 1), hi = ymdNum(year, 12, 31);
  return all.filter(([n]) => n >= lo && n <= hi).sort((a, b) => a[0] - b[0]).map(([n, name]) => ({ date: isoDay(n), name }));
}

/** The team's holidays in `year`: the observed federal ones minus those turned off, plus the added days, by date. */
export function holidays(year: number, overrides: HolidayOverrides = {}): Holiday[] {
  const off = new Set(overrides.off ?? []);
  const out = new Map<string, Holiday>();
  for (const h of observed(year)) if (!off.has(h.date)) out.set(h.date, h);
  for (const h of overrides.add ?? []) {
    need(h.date);
    if (h.date.startsWith(`${year}-`)) out.set(h.date, h);
  }
  return [...out.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The team's holiday dates from `from` to `to` (both included), across years. */
export function holidayDates(from: string, to: string, overrides: HolidayOverrides = {}): Set<string> {
  const out = new Set<string>();
  for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
    for (const h of holidays(y, overrides)) if (h.date >= from && h.date <= to) out.add(h.date);
  }
  return out;
}

type Days = ReadonlySet<string> | readonly string[];
const asSet = (h: Days): ReadonlySet<string> => (h instanceof Set ? h : new Set(h));

/** Monday to Friday and not one of `holidays`. */
export function isWorkday(date: string, holidays: Days = []): boolean {
  return weekday(need(date)) < 5 && !asSet(holidays).has(date);
}

/** Working days from `from` to `to`, both included; 0 when `to` is before `from`. */
export function workdays(from: string, to: string, holidays: Days = []): number {
  const a = need(from), b = need(to), h = asSet(holidays);
  if (b < a) return 0;
  const span = b - a + 1, full = Math.floor(span / 7);
  let n = full * 5;
  for (let d = a + full * 7; d <= b; d++) if (weekday(d) < 5) n++;
  for (const s of h) {
    const d = dayNum(s);
    if (d !== null && d >= a && d <= b && weekday(d) < 5) n--;
  }
  return n;
}

/** A person's time off, both ends included. */
interface DayRange { from: string; to: string }

/** How many working days of the time off in `blocks` fall from `from` to `to` (both included). A day covered by
 * two blocks counts once. */
export function oooDays(blocks: readonly DayRange[], from: string, to: string, holidays: Days = []): number {
  const a = need(from), b = need(to), h = asSet(holidays), seen = new Set<number>();
  for (const blk of blocks) {
    for (let d = Math.max(a, need(blk.from)), e = Math.min(b, need(blk.to)); d <= e; d++) {
      if (weekday(d) < 5 && !h.has(isoDay(d))) seen.add(d);
    }
  }
  return seen.size;
}

/** Whether `tz` is a time zone this runtime knows (an IANA name such as America/New_York, or UTC). */
export function isTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Today's date in time zone `tz` (this runtime's own when omitted), at instant `at`. */
export function today(tz?: string, at: Date = new Date()): string {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const part = (t: string) => p.find(x => x.type === t)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Semi-monthly pay days in `year` (#210): the 15th and the last day of each month, 24 in order. */
export function payDays(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => [isoDay(ymdNum(year, i + 1, 15)), isoDay(ymdNum(year, i + 2, 0))]).flat();
}
