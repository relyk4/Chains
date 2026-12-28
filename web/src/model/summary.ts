// The plan summary's figures (map.js renderStats): tasks by state, done of total, and the problems that need attention
// with their counts and words. The summary bar shows them; the AI's plan_problems and plan_progress (#718) give the
// same answers. Pure.
import { extProgress, lateHeld, msProgress, taskCounts } from './compute';
import { pl } from './core';
import { isLate } from './grpDates';
import type { Computed } from './types';

/** One problem: key (the focus it highlights), class, count, chip word (blocked, late and at risk only), full words,
 * tooltip, and the count that decides whether it shows. */
export type Problem = [string, string, number, string, string, string, number];

export interface Summary {
  /** Tasks per state (taskState()). */
  c: Record<string, number>;
  /** Tasks, tasks done, percent done (99 until every one is). */
  n: number; nd: number; pct: number;
  /** Milestones reached; externals delivered. */
  mr: number; xd: number;
  /** Every problem, in the summary's order; those with a zero last field don't show. */
  probs: Problem[];
}

const s = (x: number, one: string, many: string) => x === 1 ? one : many;

export function planSummary(C: Computed): Summary {
  // Blocked, held up, milestones and externals count as everywhere else (#595); c keeps only the states some task is in.
  const { held: down, ...tc } = taskCounts(C), c: Record<string, number> = Object.fromEntries(Object.entries(tc).filter(([, v]) => v));
  const nodes = [...C.mss, ...C.exts, ...C.order], mr = msProgress(C).done;
  const all = [...nodes, ...C.feats].flatMap(n => C.own(n)), bl = all.filter(l => l.st === 'blocked').length, nw = Object.keys(C.warn).length;
  const dfl = nodes.map(n => C.df[n.id] || {}), nl = nodes.filter(n => isLate(C, n)).length, no = dfl.filter(f => f.od).length, nr = dfl.filter(f => f.rk).length;
  const lh = nodes.filter(n => lateHeld(C, n.id) && !isLate(C, n)).length;
  const xd = extProgress(C).done, xo = C.exts.filter(x => !C.done(x.id)), xbad = xo.some(x => C.df[x.id]?.od || C.df[x.id]?.rk);
  const n = C.order.length, nd = c.done || 0, pct = n ? Math.min(nd < n ? 99 : 100, Math.round(nd / n * 100)) : 0;
  // Blocked shows when only held-up work is left, late when only work held up by overdue items is.
  const probs: Problem[] = [
    ['blocked', 'a-red', c.blocked || 0, 'blocked', `blocked${down ? ` · ${down} held up` : ''}`, 'Blocked tasks and the tasks held up behind them', (c.blocked || 0) + down],
    ['late', 'a-late', nl, 'late', `late${no ? ` · ${no} overdue` : ''}${lh ? ` · ${lh} held up` : ''}`, 'Late or overdue items and the ones held up by overdue work', nl + lh],
    ['risk', 'a-risk', nr, 'at risk', 'at risk', 'Items at risk of missing their date', nr],
    ['warn', 'a-red', nw, '', s(nw, 'link conflict', 'link conflicts'), 'Tasks whose status breaks a link: started or finished before what they wait on', nw],
    ['bklink', 'a-red', bl, '', 'blocked ' + s(bl, 'link', 'links'), `${bl} of ${pl(all.length, 'link')} marked blocked`, bl],
    ['ext', 'a-late', xbad ? xo.length : 0, '', `${s(xo.length, 'external item', 'external items')} not delivered`, 'External items not yet delivered, some overdue or at risk, and the work that waits on them', xbad ? xo.length : 0],
  ];
  return { c, n, nd, pct, mr, xd, probs };
}
