// A task's Target (startBy → due) and Actual (startedOn → doneOn) dates side by side (#562): how far each actual date is
// off its target, in the words the editor's chips and summary, the Gantt's tooltip and the reports share. Pure.
import { workdays } from '../../../shared/dates';
import { days, dn, fd } from './core';
import { GRP_ORDER } from './grpDates';
import type { Item } from './types';

/** A task's or external's four dates, by their item field. */
export type DateKey = 'startBy' | 'due' | 'startedOn' | 'doneOn';

/**
 * Why a task's or external's date `k` can't be the typed day `v` (#612), saying what it can be; '' when it can, and
 * for blank (clearing) or any other kind of item. An end never comes before its start, target or actual (the same rule
 * as objectives and features, GRP_ORDER). An actual date isn't after today, and follows the status, as setting the
 * status fills it in: a task that hasn't started has no actual start, only a done task has an actual end and only a
 * delivered external a delivered date.
 */
export function itemDateWhy(it: Pick<Item, 'type' | 'status' | 'startBy' | 'due' | 'startedOn' | 'doneOn'>, k: DateKey, v: string, today: string): string {
  if (!v || (it.type !== 'task' && it.type !== 'ext')) return '';
  if (k === 'startBy') return it.due && v > it.due ? GRP_ORDER : '';
  if (k === 'due') return it.startBy && v < it.startBy ? GRP_ORDER : '';
  if (it.type === 'ext') {
    if (k !== 'doneOn') return '';
    if (it.status !== 'delivered') return 'Only a delivered external item has a delivered date: set its status to Delivered first.';
  } else if (k === 'startedOn' ? it.status === 'todo' : it.status !== 'done') {
    return k === 'startedOn' ? 'A task that hasn\'t started has no actual start: set its status to In progress first.'
      : 'Only a done task has an actual end: set its status to Done first.';
  }
  if (v > today) return `An actual date can't be after today (${today}).`;
  if (it.type === 'task' && (k === 'startedOn' ? it.doneOn && v > it.doneOn : it.startedOn && v < it.startedOn)) return "Actual end can't be before actual start.";
  return '';
}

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
