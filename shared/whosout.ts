// "Who's out" (#206): the next ten working days and who has whole days off in them, for the sidebar's Calendar tooltip
// and the top of Capacity. Pure functions, no I/O; the server gathers the days (server/ooo.ts).
import { dayNum, isoDay, weekday } from "./dates";

/** How many working days ahead "the next two weeks" are. */
const WINDOW_DAYS = 10;

/** The next `n` working days from `today` on (today included when it is one): weekdays not in `hol`. */
export function workWindow(today: string, hol: ReadonlySet<string>, n = WINDOW_DAYS): string[] {
  const out: string[] = [];
  for (let d = dayNum(today)!; out.length < n; d++) if (weekday(d) < 5 && !hol.has(isoDay(d))) out.push(isoDay(d));
  return out;
}

/** One stretch of days off: first and last day and the working days in it. */
export interface Span { start: string; end: string; days: number }

/** `off` (days, any order) as stretches over the working days `work`: days next to each other in `work` join, so a
 * weekend or holiday between two days off doesn't split them. Days not in `work` are left out. */
export function spans(off: Iterable<string>, work: readonly string[]): Span[] {
  const at = new Map(work.map((d, i) => [d, i])), idx = [...new Set(off)].map(d => at.get(d)).filter((i): i is number => i !== undefined).sort((a, b) => a - b);
  const out: Span[] = [];
  let prev = -2;
  for (const i of idx) {
    const last = out[out.length - 1];
    if (last && i === prev + 1) { last.end = work[i]!; last.days++ }
    else out.push({ start: work[i]!, end: work[i]!, days: 1 });
    prev = i;
  }
  return out;
}
