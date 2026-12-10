// Release forecast (#412): a release's remaining work week by week, from the change log replayed through history.ts
// (no second history store), and when it finishes at its recent pace: the work it completed over its last whole weeks.
// Pure, so the numbers are tested without a page.
import { dayNum, isoDay, weekday } from '../../../shared/dates';
import type { BurnUnit } from './burndown';
import { statesAt, type LogRow } from './history';
import type { Item } from './types';

/** Whole weeks the chart shows before this one, and how many of the latest the pace is taken over. */
export const FC_WEEKS = 12, PACE_WEEKS = 6;
/** The furthest a projection is drawn: past this the pace is too slow to call it a date. */
const MAX_WEEKS = 104;

/** One moment: the end of the week starting `week` (the last: today), with the release's remaining and done work. */
export interface FcPoint { week: string; at: string; remaining: number; done: number }
export interface Forecast {
  unit: BurnUnit; points: FcPoint[];
  /** Work completed per week over the last PACE_WEEKS whole weeks; 0 when none was. */
  pace: number;
  /** The projected finish day (YYYY-MM-DD): today when nothing is left, null when the pace can't reach it. */
  finish: string | null;
}

/** The forecast for the tasks `ids` as of `today` (YYYY-MM-DD). rows: the change log back to the first week shown;
 * base: a version's items from before then. dayStart: when a day starts (tests pass UTC). */
export function forecast(ids: ReadonlySet<string>, items: readonly Item[], rows: readonly LogRow[], today: string, unit: BurnUnit,
  dayStart: (day: string) => number, base: readonly Item[] = []): Forecast {
  const t = dayNum(today)!, mon = t - weekday(t);
  // The ends of the last FC_WEEKS whole weeks (next Monday's start), then the end of today.
  const weeks = Array.from({ length: FC_WEEKS }, (_, i) => mon - (FC_WEEKS - i) * 7);
  const at = [...weeks.map(w => dayStart(isoDay(w + 7))), dayStart(isoDay(t + 1))];
  const points = statesAt(items, rows, at, base).map((m, k): FcPoint => {
    let remaining = 0, done = 0;
    for (const id of ids) {
      const s = m.get(id);
      if (!s || s.type !== 'task') continue;
      const v = unit === 'sp' ? s.sp ?? 0 : 1;
      if (s.status === 'done') done += v; else remaining += v;
    }
    return { week: isoDay(k < FC_WEEKS ? weeks[k]! : mon), at: isoDay(k < FC_WEEKS ? weeks[k]! + 6 : t), remaining, done };
  });
  const last = points[FC_WEEKS - 1]!, first = points[FC_WEEKS - 1 - PACE_WEEKS]!, now = points[FC_WEEKS]!;
  const pace = Math.max(0, last.done - first.done) / PACE_WEEKS;
  const weeksLeft = now.remaining ? (pace > 0 ? now.remaining / pace : Infinity) : 0;
  return { unit, points, pace, finish: weeksLeft <= MAX_WEEKS ? isoDay(t + Math.ceil(weeksLeft * 7)) : null };
}

/** The unit a release is best counted in: story points once any of its tasks has some, else tasks. */
export const burnUnit = (ts: readonly Item[]): BurnUnit => (ts.some(t => (t.sp ?? 0) > 0) ? 'sp' : 'count');

/** The weeks worth charting: from the first with any work in the release (before it, its tasks weren't in it or didn't
 * exist, and a run of zeros would read as work suddenly appearing). Empty under two such points: nothing to draw. */
export function charted(f: Forecast): FcPoint[] {
  const s = f.points.findIndex(p => p.remaining + p.done > 0);
  return s < 0 || f.points.length - s < 2 ? [] : f.points.slice(s);
}
