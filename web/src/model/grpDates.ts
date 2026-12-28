// Objectives' and features' own Target start and Target end (#557, #562), stored in the items' startBy and due, beside
// the span their tasks roll up to, their worked-out Actual start and end, and the late and at-risk flags they give.
// calc() fills C.gd; the views read it through these helpers.
import { days, dn, fd, fdPair, fr, pl } from './core';
import type { Computed, GrpDates, Item } from './types';

/** An open task ending this many days or fewer before its objective's or feature's target end puts it at risk. */
export const GRP_WARN = 7;
/** Objectives and features: the items whose own target start and end these are. */
export const isGrp = (it: Pick<Item, 'type'>) => it.type === 'obj' || it.type === 'feat';
/** The editor's, Grid's and every other place's word when the target end would come before the target start. */
export const GRP_ORDER = "Target end can't be before target start.";

/** Each objective's and feature's dates and flags, as of day T. tasks: tasksUnder(), so an objective's are its features'. */
export function grpCalc(items: readonly Item[], T: number, tasks: (it: Item) => Item[]): Record<string, GrpDates> {
  const out: Record<string, GrpDates> = {};
  for (const it of items) {
    if (!isGrp(it)) continue;
    const ts = tasks(it), sb = dn(it.startBy), due = dn(it.due);
    let from: number | null = null, to: number | null = null, afrom: number | null = null, ato: number | null = null;
    for (const t of ts) {
      const a = dn(t.startedOn), z = t.status === 'done' ? dn(t.doneOn) : null, s = a ?? dn(t.startBy), e = t.status === 'done' ? z : dn(t.due);
      if (s !== null && (from === null || s < from)) from = s;
      if (e !== null && (to === null || e > to)) to = e;
      if (a !== null && (afrom === null || a < afrom)) afrom = a;
      if (z !== null && (ato === null || z > ato)) ato = z;
    }
    const done = ts.length > 0 && ts.every(t => t.status === 'done'), g: GrpDates = { sb, due, from, to, afrom, ato: done ? ato : null, done };
    if (due !== null) {
      if (done) { if (to !== null && to > due) g.fl = to - due }
      else {
        if (T > due) g.od = T - due;
        if (to !== null && to > due) g.run = to - due;
        if (!g.od && !g.run) { const rk = ts.filter(t => { const e = t.status === 'done' ? null : dn(t.due); return e !== null && e >= due - GRP_WARN }).map(t => t.id); if (rk.length) g.rk = rk }
      }
    }
    out[it.id] = g;
  }
  return out;
}

/** Late: past its target end while not done, or its tasks run past it. */
export const grpLate = (g: GrpDates | undefined) => !!(g && (g.od || g.run));
/** Late (#591), one meaning everywhere: a task, milestone or external item that started late or is overdue (C.df's ls
 * and od), or an objective or feature by its own target end (grpLate). Work only held up by overdue work isn't late:
 * it's held up (compute.ts lateHeld()). */
export const isLate = (C: Computed, it: Item) => { const f = C.df[it.id]; return !!(f?.ls || f?.od) || grpLate(C.gd?.[it.id]) };
/** At risk, and not late. */
export const grpRisk = (g: GrpDates | undefined) => !!g?.rk;
/** Has a target start or end of its own. */
export const grpSet = (g: GrpDates | undefined) => !!g && (g.sb !== null || g.due !== null);

/** The tasks' span in words: "tasks run Mar 3 – Apr 14", "tasks run to Apr 14"; '' when no task has a date. */
export function spanTxt(g: GrpDates): string {
  if (g.from !== null && g.to !== null) return `tasks run ${g.from === g.to ? 'on ' + fd(g.from) : fr(Math.min(g.from, g.to), Math.max(g.from, g.to))}`;
  return g.to !== null ? `tasks run to ${fd(g.to)}` : g.from !== null ? `tasks start ${fd(g.from)}` : '';
}
/** Its worked-out Actual end: the date once every task is done, "In progress" while one is open after a start, '' else. */
export const grpEnd = (g: GrpDates): string => g.ato !== null ? fd(g.ato) : g.afrom !== null && !g.done ? 'In progress' : '';
/** Its worked-out Actual dates in words: "Actual: Mar 4 → Mar 20", "Actual: started Mar 4, in progress"; '' for none. */
export function grpActTxt(g: GrpDates): string {
  if (g.afrom === null) return g.ato !== null ? 'Actual: ended ' + fd(g.ato) : '';
  return 'Actual: ' + (g.ato !== null ? fdPair(g.afrom, g.ato).join(' → ') : `started ${fd(g.afrom)}, ${g.done ? 'no end date' : 'in progress'}`);
}
/** Its own dates, its actual ones and the tasks' span together: "Target start Mar 1 · Target end Mar 31 · Actual:
 * started Mar 3, in progress · tasks run Mar 3 – Apr 14"; sep joins them. */
export function grpSay(g: GrpDates, sep = ' · '): string {
  return [g.sb !== null ? 'Target start ' + fd(g.sb) : '', g.due !== null ? 'Target end ' + fd(g.due) : '', grpActTxt(g), spanTxt(g)].filter(Boolean).join(sep);
}
/** Its flag in words, as the Grid download's Date flag column and the reports write it; '' for none. */
export function grpFlagT(C: Pick<Computed, 'lbl'>, g: GrpDates | undefined): string {
  if (!g) return '';
  if (g.od) return `Overdue ${days(g.od)}`;
  if (g.run) return `Tasks run ${days(g.run)} past its target end`;
  if (g.rk) return `At risk: ${g.rk.map(id => C.lbl[id]).join(', ')} ${g.rk.length === 1 ? 'ends' : 'end'} within ${pl(GRP_WARN, 'day')} of its target end`;
  return '';
}

/** Whether a target start and end (YYYY-MM-DD or '') are in order: either blank, or the end on or after the start. */
export const grpOrderOk = (sb: string, due: string) => !sb || !due || due >= sb;
/** Sets an objective's or feature's target start (startBy) or end (due) to v (YYYY-MM-DD or ''); false, changing
 * nothing, when the end would then come before the start. Call inside mutate() or soft(). */
export function setGrpDate(it: Item, f: 'startBy' | 'due', v: string): boolean {
  if (!grpOrderOk(f === 'startBy' ? v : it.startBy, f === 'due' ? v : it.due)) return false;
  it[f] = v; return true;
}
