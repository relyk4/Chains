// Velocity (#107): what the Capacity tab's velocity section shows, from each sprint's totals as the server sends them
// (planned, available after OOO per #106, completed, and how many people have completed SP entered). Pure, so the
// numbers are tested without a page.
import { activeSprint, hasEnded, stateOf, type Stated } from '../../../shared/sprintstate';

interface SprintTotals extends Stated { name: string; totals: { planned_sp: number; available_sp: number; completed_sp: number; completed_n: number } }

/** Sprints the chart shows at most; the average looks at the last AVG_OF. */
const CHART_SPRINTS = 8;
export const AVG_OF = 3;

interface Velocity<S extends SprintTotals> {
  /** The ended sprints the chart shows, oldest first (up to CHART_SPRINTS), entered or not. */
  shown: S[];
  /** Average completed SP of the last AVG_OF ended sprints with completed SP entered; null with none. */
  average: number | null;
  /** Completed ÷ available SP over those sprints; null when nothing was available. */
  ratio: number | null;
  /** How many sprints the average is over (fewer than AVG_OF early on). */
  over: number;
  /** The sprint to plan against the average: the next one not started yet, else the one in progress. */
  next: S | null;
  /** next is the sprint in progress (there is none after it yet). */
  current: boolean;
}

/** One decimal at most: 47.666… → 47.7, 48 → 48. */
export const round1 = (n: number) => Math.round(n * 10) / 10;

/** Has anyone's completed SP been entered for this sprint? Until then it is left out of the average. */
export const entered = (s: SprintTotals) => s.totals.completed_n > 0;

/** Velocity over `sprints` (in date order) as of `today` (YYYY-MM-DD). A sprint counts once it has ended and someone's
 * completed SP is in. */
export function velocity<S extends SprintTotals>(sprints: readonly S[], today: string): Velocity<S> {
  const ended = sprints.filter(s => hasEnded(s, today)), last = ended.filter(entered).slice(-AVG_OF);
  const done = last.reduce((n, s) => n + s.totals.completed_sp, 0), avail = last.reduce((n, s) => n + s.totals.available_sp, 0);
  const upcoming = sprints.find(s => stateOf(s, today) === 'planned'), current = activeSprint(sprints, today);
  return {
    shown: ended.slice(-CHART_SPRINTS),
    average: last.length ? round1(done / last.length) : null,
    ratio: avail > 0 && last.length ? done / avail : null,
    over: last.length,
    next: upcoming ?? current ?? null,
    current: !upcoming && !!current,
  };
}

/** A round step for the chart's scale: 1, 2 or 5 times a power of ten, giving about `lines` gridlines up to `max`. */
export function niceStep(max: number, lines = 4): number {
  if (max <= 0) return 1;
  const raw = max / lines, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/** A sprint's label under its bars, at most `chars` long: "Sprint 14" becomes "#14"; a longer name is cut in the middle,
 * keeping a short last word (usually the number that tells sprints apart): "Platform hardening 6" → "Platfor… 6". */
export function chartLabel(name: string, chars: number): string {
  const short = name.replace(/^Sprint\s+/i, '#');
  if (short.length <= chars) return short;
  const tail = /\s(\S{1,4})$/.exec(short)?.[1] ?? '', room = chars - 1 - (tail ? tail.length + 1 : 0);
  return room < 1 ? short.slice(0, Math.max(1, chars - 1)) + '…' : short.slice(0, room).trimEnd() + '…' + (tail ? ' ' + tail : '');
}
