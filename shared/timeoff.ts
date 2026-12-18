// Time off types per day (#207, DECISIONS 76), for the server and the page. An entry (a person's days off from `start`
// to `end`) gives each working day in it a type: OOO, away for part of the day from one time to another (the person is
// still in that day); PTO, a whole day of paid time off; or Holiday, a whole day from the person's holidays. Weekends
// and the team's holidays in the range have no type. Times are wall-clock "HH:MM" in the server's time zone, like
// dates (DECISIONS 60), in 15-minute steps. Pure functions, no I/O.
import { dayNum, isoDay, weekday } from "./dates";

export type DayType = "ooo" | "pto" | "holiday";
export const DAY_TYPES: readonly DayType[] = ["ooo", "pto", "holiday"];
/** One working day of an entry; `from` and `to` only for OOO; `half` only for PTO (#202): a morning or an afternoon
 * off, 4 h and half a day. */
export interface DaySpec { day: string; type: DayType; from?: string; to?: string; half?: Half }
export type Half = "am" | "pm";

/** The working day a part-day OOO is measured against: from 9 AM to 5 PM. */
export const WORK_FROM = "09:00", WORK_TO = "17:00";
/** The default times a new OOO day gets. */
export const OOO_FROM = "13:00", OOO_TO = "15:00";

/** "HH:MM" on a 15-minute step as minutes after midnight, "24:00" included as the end of the day; else null. */
export function timeMin(s: unknown): number | null {
  if (typeof s !== "string" || !/^\d{2}:\d{2}$/.test(s)) return null;
  const h = +s.slice(0, 2), m = +s.slice(3);
  if (m % 15 || m > 45 || h > 24 || (h === 24 && m)) return null;
  return h * 60 + m;
}

/** Minutes after midnight as "HH:MM". */
export const minTime = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** Hours from `from` to `to`, e.g. 2.5. */
export const hoursOf = (from: string, to: string) => ((timeMin(to) ?? 0) - (timeMin(from) ?? 0)) / 60;

const clock = (s: string) => { const n = timeMin(s)!, h = Math.floor(n / 60) % 24, m = n % 60; return { h: h % 12 || 12, m, pm: h >= 12 } };
/** "1:30 PM". */
export function fmtTime(s: string): string {
  const c = clock(s);
  return `${c.h}${c.m ? ":" + String(c.m).padStart(2, "0") : ":00"} ${c.pm ? "PM" : "AM"}`;
}
/** The short form on a pill: "1–3:30", "9–10", "10–12". */
export function shortSpan(from: string, to: string): string {
  const one = (s: string) => { const c = clock(s); return `${c.h}${c.m ? ":" + String(c.m).padStart(2, "0") : ""}` };
  return `${one(from)}–${one(to)}`;
}
/** "1:00 PM to 3:30 PM". */
export const longSpan = (from: string, to: string) => `${fmtTime(from)} to ${fmtTime(to)}`;
/** Does an OOO from `from` to `to` cover the whole working day? */
export const fullDay = (from: string, to: string) => timeMin(from)! <= timeMin(WORK_FROM)! && timeMin(to)! >= timeMin(WORK_TO)!;

/** The working days from `start` to `end`: weekdays not in `hol`. */
export function workingDays(start: string, end: string, hol: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let n = dayNum(start)!, z = dayNum(end)!; n <= z; n++) {
    const d = isoDay(n);
    if (weekday(n) < 5 && !hol.has(d)) out.push(d);
  }
  return out;
}

/** Each working day of an entry from `start` to `end` with its type. `stored`: the days saved with it, or null for an
 * entry saved before types (#207), whose working days are all `legacy` (Out of office → PTO, Floating holiday →
 * Holiday). A working day `stored` doesn't list (a resize, or a holiday turned off since) takes the type and times of
 * the nearest day it does, the earlier one on a tie, as a whole day (a half, #202, stays on its own day); stored days
 * that are no longer working days drop out. */
export function entryDays(start: string, end: string, stored: readonly DaySpec[] | null, legacy: DayType, hol: ReadonlySet<string>): DaySpec[] {
  const work = workingDays(start, end, hol);
  if (!stored) return work.map(day => ({ day, type: legacy }));
  const by = new Map(stored.map(s => [s.day, s]));
  const nums = stored.map(s => dayNum(s.day)!);
  return work.map(day => {
    const own = by.get(day);
    if (own) return copy(own, day);
    const s = nearest(dayNum(day)!);
    return s ? copy({ ...s, half: undefined }, day) : { day, type: legacy };
  });
  function nearest(n: number): DaySpec | undefined {
    let best = -1;
    for (let i = 0; i < nums.length; i++) if (best < 0 || Math.abs(nums[i]! - n) < Math.abs(nums[best]! - n) || (Math.abs(nums[i]! - n) === Math.abs(nums[best]! - n) && nums[i]! < nums[best]!)) best = i;
    return best < 0 ? undefined : stored![best];
  }
}

const copy = (s: DaySpec, day: string): DaySpec =>
  s.type === "ooo" ? { day, type: "ooo", from: s.from, to: s.to } : s.type === "pto" && s.half ? { day, type: "pto", half: s.half } : { day, type: s.type };

/** `days` moved by `k` days, each keeping its type and times. */
export const shiftDays = (days: readonly DaySpec[], k: number): DaySpec[] => days.map(s => copy(s, isoDay(dayNum(s.day)! + k)));

/** The whole days off among `days`: PTO and Holiday. Part-day OOO isn't a day off. */
export const daysOff = (days: readonly DaySpec[]) => days.filter(s => s.type !== "ooo");

/** How much of a day off a day is: 1 for PTO and Holiday, 0.5 for half-day PTO (#202), 0 for part-day OOO. */
export const dayWeight = (s: DaySpec) => (s.type === "ooo" ? 0 : s.half ? 0.5 : 1);

/** Days off among `days`, halves counted as 0.5. */
export const offCount = (days: readonly DaySpec[]) => days.reduce((n, s) => n + dayWeight(s), 0);

/** What an entry uses: PTO days (halves as 0.5), Holiday days and hours of part-day OOO. */
export function tally(days: readonly DaySpec[]): { pto: number; holiday: number; oooHours: number } {
  let pto = 0, holiday = 0, oooHours = 0;
  for (const s of days) {
    if (s.type === "pto") pto += dayWeight(s);
    else if (s.type === "holiday") holiday++;
    else oooHours += hoursOf(s.from!, s.to!);
  }
  return { pto, holiday, oooHours };
}

/** A month's days off (#567): PTO days (halves as 0.5), Holiday-type days and federal holidays not worked. `booked`:
 * the PTO and Holiday among them after today; a federal holiday is fixed, so it is never booked. */
export interface MonthOff { pto: number; holiday: number; federal: number; booked: number }
/** A day in a month's breakdown: a day off, a federal holiday or a part-day OOO (listed, not counted). */
export interface OffDay { day: string; type: DayType | "federal"; half?: Half }

/** Each month of `year`: its days off and the days behind them, from the time off days `days` (those outside the year
 * are left out) and the federal holidays `federal` the person didn't work. Weekends never count: neither list has them. */
export function monthsOff(year: number, days: readonly DaySpec[], federal: readonly string[], today: string): (MonthOff & { days: OffDay[] })[] {
  const out = Array.from({ length: 12 }, () => ({ pto: 0, holiday: 0, federal: 0, booked: 0, days: [] as OffDay[] }));
  const at = (d: string) => (d.startsWith(`${year}-`) ? out[+d.slice(5, 7) - 1] : undefined);
  for (const s of days) {
    const m = at(s.day);
    if (!m) continue;
    m.days.push(s.half ? { day: s.day, type: s.type, half: s.half } : { day: s.day, type: s.type });
    if (s.type === "ooo") continue;
    m[s.type] += dayWeight(s);
    if (s.day > today) m.booked += dayWeight(s);
  }
  for (const d of federal) { const m = at(d); if (m) { m.federal++; m.days.push({ day: d, type: "federal" }) } }
  for (const m of out) m.days.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return out;
}

/** The days off in `m`, federal holidays counted or not. */
export const offIn = (m: MonthOff, fed: boolean) => m.pto + m.holiday + (fed ? m.federal : 0);

/** Months added up, month by month: the team's row. */
export const addMonths = (rows: readonly (readonly MonthOff[])[]): MonthOff[] =>
  Array.from({ length: 12 }, (_, i) => rows.reduce((t, r) => ({ pto: t.pto + r[i]!.pto, holiday: t.holiday + r[i]!.holiday, federal: t.federal + r[i]!.federal, booked: t.booked + r[i]!.booked }),
    { pto: 0, holiday: 0, federal: 0, booked: 0 }));

/** Why `days` can't be saved for an entry from `start` to `end` with working days `work`, or '' when they can: each
 * is a working day in the range, listed once, of a known type; OOO has a from before its to, PTO and Holiday no times,
 * and only PTO may be a half ("am" or "pm"). */
export function badDays(days: unknown, work: readonly string[]): string {
  if (!Array.isArray(days)) return "days must be a list";
  const ok = new Set(work), seen = new Set<string>();
  for (const s of days as unknown[]) {
    if (!s || typeof s !== "object") return "each day must be {day, type}";
    const { day, type, from, to, half } = s as Record<string, unknown>;
    if (typeof day !== "string" || dayNum(day) === null) return "day must be a date, YYYY-MM-DD";
    if (!ok.has(day)) return `${day} isn't a working day of this entry`;
    if (seen.has(day)) return `${day} is listed twice`;
    seen.add(day);
    if (type !== "ooo" && type !== "pto" && type !== "holiday") return 'type must be "ooo", "pto" or "holiday"';
    if (type === "ooo") {
      const a = timeMin(from), b = timeMin(to);
      if (a === null || b === null || a >= 24 * 60) return "OOO needs a from and a to time, HH:MM in 15-minute steps";
      if (a >= b) return "OOO's from must be before its to";
    } else if (from !== undefined || to !== undefined) {
      return `${type === "pto" ? "PTO" : "Holiday"} is a whole day, with no times`;
    }
    if (half !== undefined && (type !== "pto" || (half !== "am" && half !== "pm"))) return type === "pto" ? 'half must be "am" or "pm"' : "Only PTO can be a half day";
  }
  return "";
}

/** `days` as stored: only the fields each type has. */
export const cleanDays = (days: readonly DaySpec[]): DaySpec[] => days.map(s => copy(s, s.day));
