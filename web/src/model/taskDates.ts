// A task's Target (startBy → due) and Actual (startedOn → doneOn) dates side by side (#562): how far each actual date is
// off its target, in the words the editor's chips and summary, the Gantt's tooltip and the reports share. Pure.
import { workdays } from '../../../shared/dates';
import { days, dn, fd } from './core';
import type { Item } from './types';

/** Days an actual date is after its target (negative: early); null when either is missing. */
export const offBy = (actual: number | null, target: number | null): number | null => actual === null || target === null ? null : actual - target;
/** An offset as a chip's text: "+2 days" (late), "1 day early", "on time"; '' for none. */
export const offTxt = (d: number | null): string => d === null ? '' : d > 0 ? '+' + days(d) : d < 0 ? days(-d) + ' early' : 'on time';
/** An offset in a sentence: "2 days late", "1 day early", "on time". */
const offWord = (d: number) => d > 0 ? days(d) + ' late' : d < 0 ? days(-d) + ' early' : 'on time';

/** A task's actual dates against its target ones in a line, as of day T: "Started 2 days late. 3 days left to the target
 * end.", "Finished 1 day early, 7 working days (planned 9)."; '' before it starts. Late starts and overdue work are flags
 * of their own. Working days are Monday to Friday. */
export function actualSay(t: Pick<Item, 'status' | 'startBy' | 'due' | 'startedOn' | 'doneOn'>, T: number): string {
  const sb = dn(t.startBy), due = dn(t.due), sd = dn(t.startedOn), dd = t.status === 'done' ? dn(t.doneOn) : null;
  if (dd !== null) {
    const off = offBy(dd, due), took = sd !== null && sd <= dd ? workdays(t.startedOn, t.doneOn) : null, plan = sb !== null && due !== null && sb <= due ? workdays(t.startBy, t.due) : null;
    return `Finished ${off === null ? fd(dd) : offWord(off)}` + (took === null ? '' : `, ${took} working ${took === 1 ? 'day' : 'days'}${plan === null ? '' : ` (planned ${plan})`}`) + '.';
  }
  if (sd === null) return '';
  const off = offBy(sd, sb), left = due === null || t.status === 'done' ? null : due - T;
  return `Started ${off === null ? fd(sd) : offWord(off)}.` + (left === null || left < 0 ? '' : left === 0 ? ' The target end is today.' : ` ${days(left)} left to the target end.`);
}
