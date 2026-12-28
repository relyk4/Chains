// Sprint burndown and burnup (#378): a sprint's tasks (those whose sprint field names it) day by day, from the item
// history replayed through the change log (history.ts). Each point is the end of a working day. The first day is
// sprint planning, so the scope at its end is the baseline: what joins on day one isn't "added", and the ideal line
// starts there. Pure, so the numbers are tested without a page.
import { dayNum, isoDay, weekday } from '../../../shared/dates';
import type { Closed } from '../../../shared/sprintstate';
import { statesAt, type ItemState, type LogRow } from './history';
import type { Item } from './types';

export type BurnUnit = 'sp' | 'count';
/** How a unit reads after a number. */
export const UNIT_NAME: Record<BurnUnit, string> = { sp: 'SP', count: 'tasks' };

/** One moment: the end of working day `day`. */
export interface BurnPoint { day: string; scope: number; done: number; remaining: number }
/** A task that joined the sprint after its first day: the day it joined, and its SP then. */
export interface BurnAdded { id: string; name: string; day: string; sp: number }

/** Counts in sprint `name`: a task or milestone whose sprint field names it (norm() keeps a sprint on no other kind). */
export const inSprint = (n: { type: string; sprint?: string }, name: string) => n.sprint === name && (n.type === 'task' || n.type === 'ms');

export interface Burn {
  sprint: string; start: string; end: string; unit: BurnUnit;
  /** Every working day of the sprint, in order; the ideal line runs from the first day's scope to 0 across them. */
  days: string[];
  /** The end of each working day up to today (or the sprint's end); empty for a sprint not started. */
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

/** The burndown of the sprint `s` as of `today` (YYYY-MM-DD). rows: the change log back to at least the end of the
 * sprint's first day; base: the items of a version from before the sprint. dayStart: when a day starts (tests pass UTC). */
export function burndown(s: Closed & { name: string }, items: readonly Item[], rows: readonly LogRow[], today: string,
  unit: BurnUnit = 'sp', base: readonly Item[] = [], dayStart: (day: string) => number = localStart): Burn {
  // Active past its end (#745), it burns on to today, and closed late, to the day it closed; its end and the ideal line
  // stay where they were planned.
  const shut = s.state === 'closed' && s.closed ? s.closed : null, over = shut === null ? s.state === 'active' ? today : s.end : new Date(shut * 1000).toLocaleDateString('en-CA');
  const days = workingDays(s.start, over > s.end ? over : s.end), b: Burn = { sprint: s.name, start: s.start, end: s.end, unit, days, points: [], added: [] };
  if (!days.length || days[0]! > today) return b;
  const past = days.filter(d => d <= today);
  // The day someone closed it counts up to then, as in the sprint report: what moved out after isn't the sprint's.
  const till = s.closed_by ? shut ?? Infinity : Infinity;
  const states = statesAt(items, rows, past.map(d => Math.min(dayStart(isoDay(dayNum(d)! + 1)), till)), base);
  const size = (x: ItemState) => (unit === 'sp' ? x.sp ?? 0 : 1);
  const seen = new Set<string>();
  states.forEach((m, k) => {
    let scope = 0, done = 0;
    for (const x of m.values()) {
      if (x.type !== 'task' || !inSprint(x, s.name)) continue;
      scope += size(x);
      if (x.status === 'done') done += size(x);
      if (k === 0) seen.add(x.id);
      else if (!seen.has(x.id)) { seen.add(x.id); b.added.push({ id: x.id, name: x.name, day: past[k]!, sp: x.sp ?? 0 }) }
    }
    b.points.push({ day: past[k]!, scope, done, remaining: scope - done });
  });
  return b;
}

/** The ideal remaining at the end of each working day: the first day's scope falling evenly to 0 on the sprint's last day,
 * and 0 on any after it. */
export function idealLine(b: Burn): number[] {
  const from = b.points[0]?.scope ?? 0, n = b.days.filter(d => d <= b.end).length;
  return b.days.map((_, i) => (n > 1 ? from * Math.max(0, 1 - i / (n - 1)) : 0));
}
