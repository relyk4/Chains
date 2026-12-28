// The Grid's cell edits (#565): one cell, one value for several rows, or a pasted, filled or cleared block. Each is one
// mutate(), so one Undo; cells that can't take their value stay as they are, and a toast names them.
import { statuses } from '../model/statuses';
import { asKind, cellWrite, tryCells, type Put } from '../model/cells';
import { gcol } from '../model/gridCols';
import { cellMode } from '../model/gridEdit';
import type { Computed, Plan } from '../model/types';
import { moveGate, moveSteps, moveTo, unpinSteps } from './items';
import { mutate, store, toast } from './store';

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
const nameList = (no: readonly { id: string; k: string; why: string }[]) => {
  const { S, C } = store.get().plan, x = no[0]!;
  return `${C.lbl[x.id]} ${gcol(S, x.k)?.l}: ${x.why}${no.length > 1 ? ` (and ${no.length - 1} more)` : ''}.`;
};
/** One value for every row in ids that has the field; from: the row it was given in, whose kind a status is of. */
export function putMany(ids: readonly string[], from: string, k: string, v: string): boolean {
  const { S, C } = store.get().plan, no: { id: string; k: string; why: string }[] = [], runs: ((S: Plan, C: Computed) => void)[] = [];
  const src = C.map[from]!, L = statuses(S); let same = 0;
  for (const id of ids) {
    const it = C.map[id]; if (!it || cellMode(it.type, k) !== 'edit') continue;
    const val = k !== 'status' || it.type === src.type ? v : src.type === 'task' ? asKind(it, L.find(s => s.id === v)?.cat ?? v) : null;
    if (val === null) continue;
    const w = cellWrite(S, C, it, k, val, people());
    if (!w) same++; else if ('no' in w) no.push({ id, k, why: w.no }); else runs.push(w.run);
  }
  if (runs.length) mutate((S, C) => { for (const r of runs) r(S, C) });
  if (no.length) toast(runs.length + same ? `Set for ${runs.length + same}. Not for ${nameList(no)}` : nameList(no));
  return runs.length + same > 0;
}
/** Pasted or filled cells; word: what was done, for the toast; over: cells past the Grid's edge. */
export function putBlock(cells: readonly Put[], word: string, over = 0) {
  const { ok, no } = tryCells(store.get().plan.S, cells, people());
  if (ok.length) mutate((S, C) => { for (const c of ok) { const w = cellWrite(S, C, C.map[c.id]!, c.k, c.v, people()); if (w && 'run' in w) w.run(S, C) } });
  const said = [no.length ? `Not ${word} ${nameList(no)}` : '', over ? `${over} past the Grid's edge left out.` : ''].filter(Boolean).join(' ');
  if (said) toast(ok.length ? `${ok.length} ${ok.length === 1 ? 'cell' : 'cells'} ${word}. ${said}` : said);
}
/** Clears cells; names, types, parents and statuses can't be blank, so they stay. */
export const clearCells = (cells: readonly { id: string; k: string }[]) => putBlock(cells.filter(c => !['name', 'status', 'kind', 'parent'].includes(c.k) && cellMode(store.get().plan.C.map[c.id]!.type, c.k) === 'edit').map(c => ({ ...c, t: '' })), 'cleared');
