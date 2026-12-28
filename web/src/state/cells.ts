// The Grid's cell edits (#565): one cell, one value for several rows, or a pasted, filled or cleared block. Each is one
// mutate(), so one Undo; cells that can't take their value stay as they are, and a toast names them.
import { statuses } from '../model/statuses';
import { asKind, cellWrite, planBlock, putPlan, type No, type Put } from '../model/cells';
import { gcol } from '../model/gridCols';
import { cellMode } from '../model/gridEdit';
import { moveGate, moveSteps, moveTo, unpinSteps } from './items';
import { mutate, newestToast, store, toast } from './store';

const people = () => store.get().ownerOut?.people;
/** Writes one cell; false when the value can't go in (a toast says why). */
export function putCell(id: string, k: string, v: string): boolean {
  const { S, C } = store.get().plan, it = C.map[id]; if (!it) return false;
  const w = cellWrite(S, C, it, k, v, people());
  if (w && 'no' in w) { toast(w.no + '.'); return false }
  if (w) mutate(w.run);
  return true;
}
/** A typed step (#506): blank unpins. */
export function setStep(ids: readonly string[], v: string) {
  const { C } = store.get().plan, t = v.trim(), id = ids[0]!;
  if (t && !/^\d+$/.test(t)) { toast('Step is a whole number, or blank for auto.'); return false }
  if (!t) { if (ids.length > 1) unpinSteps(ids); else (C.isP(id) ? moveGate : moveTo)(id, C.minOf(id)); return true }
  moveSteps(ids, Math.min(+t, C.N + 1)); return true;
}
/** Runs an edit, and adds more to the message it gives (rows left out). */
export function alsoSay<T>(more: readonly string[], run: () => T): T {
  const was = newestToast(store.get().toasts), r = run(), t = newestToast(store.get().toasts);
  if (more.length && t && t !== was) toast(`${t.msg} ${more.join(' ')}`, t.act);
  return r;
}
/** The first refused cell and why, and how many more. */
const nameList = (no: readonly No[]) => {
  const { S, C } = store.get().plan, x = no[0]!;
  return `${C.lbl[x.id] ? `${C.lbl[x.id]} ${gcol(S, x.k)?.l ?? ''}: ` : ''}${x.why}${no.length > 1 ? ` (and ${no.length - 1} more)` : ''}.`;
};
/** Writes a block of cells in one edit, and says how many took their value and which didn't, with why. word: what was done
 * to them; more: what else to say (rows left out). A block a field lock refuses changes nothing, and the lock's message stays. */
export function putBlock(cells: readonly Put[], word: string, more: readonly string[] = []): boolean {
  const { S, done, no, notes } = planBlock(store.get().plan.S, cells, people());
  if (S && !mutate((P, C) => { putPlan(P, C, S); return true })) return false;
  const said = [done ? `${done} ${done === 1 ? 'cell' : 'cells'} ${word}.` : S || no.length ? '' : `Nothing to be ${word} there.`, no.length ? `Not ${word}: ${nameList(no)}` : '', ...done ? notes : [], ...more].filter(Boolean).join(' ');
  if (said) toast(said);
  return done > 0;
}
/** One value for every row in ids that has the field; from: the row it was given in, whose kind a status is of. */
export function putMany(ids: readonly string[], from: string, k: string, v: string, more: readonly string[]): boolean {
  const { S, C } = store.get().plan, src = C.map[from]!, L = statuses(S);
  return putBlock(ids.flatMap(id => {
    const it = C.map[id]; if (!it || cellMode(it.type, k) !== 'edit') return [];
    if (k !== 'status' || it.type === src.type) return [{ id, k, v }];
    return src.type === 'task' ? [{ id, k, v: asKind(it, L.find(s => s.id === v)?.cat ?? v) }] : [];
  }), 'changed', more);
}
/** Clears a block's cells; the ones that can't be blank stay, and are named. */
export const clearCells = (cells: readonly { id: string; k: string }[]) => putBlock(cells.map(c => ({ ...c, t: '' })), 'cleared');
