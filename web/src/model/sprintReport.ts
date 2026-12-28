// The sprint report and Complete sprint (#381). The report compares the plan when the sprint started (the newest
// version saved before its first morning) with the plan at its end (the newest version before the morning after its
// last day; the plan now while it runs), through comparePlans(), for the items whose sprint names it. Pure.
import { inSprint } from './burndown';
import { planCalc } from './compute';
import { comparePlans } from './compare';
import { pl } from './core';
import { round1 } from './velocity';
import type { Computed, Item, Plan } from './types';

/** One item in the report: what it is, its SP then, and a word on how it came or went. */
export interface SprintRow { id: string; name: string; type: Item['type']; sp: number; note: string }
export interface SprintReport { done: SprintRow[]; notDone: SprintRow[]; added: SprintRow[]; removed: SprintRow[] }

const row = (n: Item, note = ''): SprintRow => ({ id: n.id, name: n.name || 'Untitled', type: n.type, sp: n.sp ?? 0, note });

/** The report for sprint `name`, from the plan at its start (B; null with no version that early) to its end (N). */
export function sprintReport(name: string, B: Plan | null, N: Plan, bc?: Computed, nc?: Computed): SprintReport {
  const CN = nc ?? planCalc(N), before = B ? B.items.filter(n => inSprint(n, name)) : [];
  const kinds = new Map(B ? comparePlans(B, N, bc ?? planCalc(B), CN).items.map(d => [d.id, d.kind]) : []);
  const was = new Set(before.map(n => n.id)), now = N.items.filter(n => inSprint(n, name)), isNow = new Set(now.map(n => n.id));
  return {
    done: now.filter(n => CN.done(n.id)).map(n => row(n)),
    notDone: now.filter(n => !CN.done(n.id)).map(n => row(n, n.status === 'blocked' ? 'Blocked' : n.status === 'doing' ? 'In progress' : '')),
    added: B ? now.filter(n => !was.has(n.id)).map(n => row(n, kinds.get(n.id) === 'added' ? 'New' : 'Moved in')) : [],
    removed: before.filter(n => !isNow.has(n.id)).map(n => row(n, kinds.get(n.id) === 'removed' ? 'Deleted' : 'Moved out')),
  };
}

/** A version's plan with its items' sprints under the names they have now, for a sprint renamed since (#746). */
export function underNow(P: Plan, now: (name: string) => string): Plan {
  return P.items.some(n => n.sprint && now(n.sprint) !== n.sprint) ? { ...P, items: P.items.map(n => (n.sprint ? { ...n, sprint: now(n.sprint) } : n)) } : P;
}

/** "18 tasks done (35 SP) · 6 not done (14 SP)": a sprint's items as Complete sprint sums them up. */
export function completeText(done: SprintRow[], left: SprintRow[]): string {
  const sp = (l: SprintRow[]) => { const n = round1(l.reduce((s, r) => s + r.sp, 0)); return n ? ` (${n} SP)` : '' };
  return `${pl(done.length, [...done, ...left].some(r => r.type !== 'task') ? 'item' : 'task')} done${sp(done)} · ${left.length} not done${sp(left)}`;
}

/** Every item that names sprint `name`, done or not, goes to sprint `to`, or out of any sprint with null (#746). Returns
 * how many moved. Mutates S: call it inside mutate(), so the move is one Undo step. */
export function emptySprint(S: Plan, name: string, to: string | null): number {
  let n = 0;
  for (const it of S.items) if (it.sprint === name) { if (to) it.sprint = to; else delete it.sprint; n++ }
  return n;
}

/** Complete sprint: the sprint's unfinished items move to sprint `to`, or out of any sprint with null. Returns how many
 * moved. Mutates S: call it inside mutate(), so the move is one Undo step. */
export function completeSprint(S: Plan, C: Computed, name: string, to: string | null): number {
  let n = 0;
  for (const it of S.items) {
    if (!inSprint(it, name) || C.done(it.id)) continue;
    if (to) it.sprint = to;
    else delete it.sprint;
    n++;
  }
  return n;
}
