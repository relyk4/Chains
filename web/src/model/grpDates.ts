// Objectives' and features' own Start and Due (#557), stored in the items' startBy and due, beside the span their tasks
// roll up to, and the late and at-risk flags they give. calc() fills C.gd; the views read it through these helpers.
import { days, dn, fd, fr, pl } from './core';
import type { Computed, GrpDates, Item } from './types';

/** An open task ending this many days or fewer before its objective's or feature's Due puts it at risk. */
export const GRP_WARN = 7;
/** Objectives and features: the items whose own Start and Due these are. */
export const isGrp = (it: Pick<Item, 'type'>) => it.type === 'obj' || it.type === 'feat';
/** The editor's, Grid's and every other place's word when Due would come before Start. */
export const GRP_ORDER = "Due can't be before Start.";

/** Each objective's and feature's dates and flags, as of day T. tasks: tasksUnder(), so an objective's are its features'. */
export function grpCalc(items: readonly Item[], T: number, tasks: (it: Item) => Item[]): Record<string, GrpDates> {
  const out: Record<string, GrpDates> = {};
  for (const it of items) {
    if (!isGrp(it)) continue;
    const ts = tasks(it), sb = dn(it.startBy), due = dn(it.due);
    let from: number | null = null, to: number | null = null;
    for (const t of ts) {
      const s = dn(t.startedOn) ?? dn(t.startBy), e = t.status === 'done' ? dn(t.doneOn) : dn(t.due);
      if (s !== null && (from === null || s < from)) from = s;
      if (e !== null && (to === null || e > to)) to = e;
    }
    const done = ts.length > 0 && ts.every(t => t.status === 'done'), g: GrpDates = { sb, due, from, to, done };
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

/** Late: past its Due while not done, or its tasks run past it. */
export const grpLate = (g: GrpDates | undefined) => !!(g && (g.od || g.run));
/** At risk, and not late. */
export const grpRisk = (g: GrpDates | undefined) => !!g?.rk;
/** Has a Start or Due of its own. */
export const grpSet = (g: GrpDates | undefined) => !!g && (g.sb !== null || g.due !== null);

/** The tasks' span in words: "tasks run Mar 3 – Apr 14", "tasks run to Apr 14"; '' when no task has a date. */
export function spanTxt(g: GrpDates): string {
  if (g.from !== null && g.to !== null) return `tasks run ${g.from === g.to ? 'on ' + fd(g.from) : fr(Math.min(g.from, g.to), Math.max(g.from, g.to))}`;
  return g.to !== null ? `tasks run to ${fd(g.to)}` : g.from !== null ? `tasks start ${fd(g.from)}` : '';
}
/** Its own dates and the tasks' together: "Start Mar 1 · Due Mar 31 · tasks run Mar 3 – Apr 14"; sep joins them. */
export function grpSay(g: GrpDates, sep = ' · '): string {
  return [g.sb !== null ? 'Start ' + fd(g.sb) : '', g.due !== null ? 'Due ' + fd(g.due) : '', spanTxt(g)].filter(Boolean).join(sep);
}
/** Its flag in words, as the Grid download's Date flag column and the reports write it; '' for none. */
export function grpFlagT(C: Pick<Computed, 'lbl'>, g: GrpDates | undefined): string {
  if (!g) return '';
  if (g.od) return `Overdue ${days(g.od)}`;
  if (g.run) return `Tasks run ${days(g.run)} past its due date`;
  if (g.rk) return `At risk: ${g.rk.map(id => C.lbl[id]).join(', ')} ${g.rk.length === 1 ? 'is' : 'are'} due within ${pl(GRP_WARN, 'day')} of its due date`;
  return '';
}

/** Whether Start and Due (YYYY-MM-DD or '') are in order: either blank, or Due on or after Start. */
export const grpOrderOk = (sb: string, due: string) => !sb || !due || due >= sb;
/** Sets an objective's or feature's Start (startBy) or Due to v (YYYY-MM-DD or ''); false, changing nothing, when Due
 * would then come before Start. Call inside mutate() or soft(). */
export function setGrpDate(it: Item, f: 'startBy' | 'due', v: string): boolean {
  if (!grpOrderOk(f === 'startBy' ? v : it.startBy, f === 'due' ? v : it.due)) return false;
  it[f] = v; return true;
}
