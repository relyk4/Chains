// Repeating sprints (#203): a team's sprint cadence and the sprints it makes, the date maths the server and the page
// share. Sprint k (from 0) starts `weeks` weeks after sprint k−1, on the cadence's weekday, and ends on the last weekday
// before the next one starts, so two never share a day. Its name is the pattern with {n} as first_n + k.
import { dayNum, isoDay, weekday } from "./dates";

export interface Cadence {
  /** Sprint length in weeks, 1 to 4. */
  weeks: number;
  /** The first sprint's first day; its weekday is every sprint's. */
  first: string;
  /** The name with {n} where the number goes: "Sprint {n}". */
  pattern: string;
  /** The first sprint's number. */
  first_n: number;
  /** How many sprints that haven't started to keep made ahead. */
  ahead: number;
}
interface Slot { name: string; start: string; end: string }

export const CADENCE_WEEKS = [1, 2, 3, 4] as const;
export const MAX_AHEAD = 6;

/** The name of sprint number n. */
const slotName = (pattern: string, n: number) => pattern.replaceAll("{n}", String(n));

/** Sprint k's days: from first + k × weeks, to the last weekday before sprint k+1 (the day before when that is one). */
export function slotAt(c: Cadence, k: number): Slot {
  const len = c.weeks * 7, start = dayNum(c.first)! + k * len;
  let end = start + len - 1;
  while (end > start && weekday(end) > 4) end--;
  return { name: slotName(c.pattern, c.first_n + k), start: isoDay(start), end: isoDay(end) };
}

/** The sprints the cadence wants on `today`: the one running now (if any) and the next `ahead` that haven't started.
 * None before the first sprint's start. */
export function slotsFor(c: Cadence, today: string): Slot[] {
  const t = dayNum(today)!, len = c.weeks * 7;
  const out: Slot[] = [];
  for (let k = Math.max(0, Math.floor((t - dayNum(c.first)!) / len)), ahead = 0; ahead < c.ahead; k++) {
    const s = slotAt(c, k);
    if (s.end < today) continue;
    if (s.start > today) ahead++;
    out.push(s);
  }
  return out;
}
