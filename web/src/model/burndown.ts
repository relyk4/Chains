// Sprint burndown and burnup (#378): a sprint's tasks (those whose sprint field names it) day by day, from the item
// history replayed through the change log (history.ts). Each point is the end of a working day; the first is the
// sprint's first morning, so work done or added on day one already shows. Pure, so the numbers are tested without a page.
import { dayNum, isoDay, weekday } from '../../../shared/dates';
import { statesAt, type ItemState, type LogRow } from './history';
import type { Item } from './types';

export type BurnUnit = 'sp' | 'count';

/** One moment: day is the working day it ends (the first point: the day the sprint starts, before any work). */
export interface BurnPoint { day: string; scope: number; done: number; remaining: number }
/** A task that joined the sprint after it started: the day it joined, and its SP then. */
export interface BurnAdded { id: string; name: string; day: string; sp: number }

export interface Burn {
  sprint: string; start: string; end: string; unit: BurnUnit;
  /** Every working day of the sprint, in order; the ideal line runs from the starting scope to 0 across them. */
  days: string[];
  /** The start, then the end of each working day up to today (or the sprint's end); empty for a sprint not started. */
  points: BurnPoint[];
  added: BurnAdded[];
}

/** Working days (Mon–Fri) from start to end, inclusive. */
function workingDays(start: string, end: string): string[] {
  const a = dayNum(start), b = dayNum(end), out: string[] = [];
  if (a === null || b === null) return out;
  for (let d = a; d <= b; d++) if (weekday(d) < 5) out.push(isoDay(d));
  return out;
}

/** The epoch second a day starts at, in the page's time zone. */
export const localStart = (day: string) => new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)).getTime() / 1000;

/** The burndown of the sprint `s` as of `today` (YYYY-MM-DD). rows: the change log back to at least the sprint's
 * first morning; base: the items of a version from before then. dayStart: when a day starts (tests pass UTC). */
export function burndown(s: { name: string; start: string; end: string }, items: readonly Item[], rows: readonly LogRow[], today: string,
  unit: BurnUnit = 'sp', base: readonly Item[] = [], dayStart: (day: string) => number = localStart): Burn {
  const days = workingDays(s.start, s.end), b: Burn = { sprint: s.name, start: s.start, end: s.end, unit, days, points: [], added: [] };
  if (!days.length || days[0]! > today) return b;
  const past = days.filter(d => d <= today), next = (d: string) => isoDay(dayNum(d)! + 1);
  const at = [dayStart(days[0]!), ...past.map(d => dayStart(next(d)))], states = statesAt(items, rows, at, base);
  const size = (x: ItemState) => (unit === 'sp' ? x.sp ?? 0 : 1);
  const seen = new Set<string>();
  states.forEach((m, k) => {
    let scope = 0, done = 0;
    for (const x of m.values()) {
      if (x.type !== 'task' || x.sprint !== s.name) continue;
      scope += size(x);
      if (x.status === 'done') done += size(x);
      if (k === 0) seen.add(x.id);
      else if (!seen.has(x.id)) { seen.add(x.id); b.added.push({ id: x.id, name: x.name, day: past[k - 1]!, sp: x.sp ?? 0 }) }
    }
    b.points.push({ day: k === 0 ? days[0]! : past[k - 1]!, scope, done, remaining: scope - done });
  });
  return b;
}

/** The ideal remaining on each working day's end: the starting scope falling evenly to 0 on the last day. */
export function idealLine(b: Burn): number[] {
  const from = b.points[0]?.scope ?? 0, n = b.days.length;
  return b.days.map((_, i) => from * (1 - (i + 1) / n));
}
