// Right-click Add › Above or Below a row (#219): where a new task, feature, objective, milestone or external lands next
// to the clicked row, or why it can't go there, and the edit that puts it there. Pure: put() edits S in place inside
// mutate(), with C computed from S once the new item is in it.
import { compute, groupOf, groupRows, inTop, lvlOf, prioPut, recalc, ROOT, rowsVisible } from './compute';
import { mk, nid } from './core';
import { placeMark, spotPh } from './items';
import type { Computed, Item, ItemType, Plan, ViewCtx } from './types';

const NEW: Record<ItemType, string> = { obj: 'New objective', feat: 'New feature', task: 'New task', ms: 'New milestone', ext: 'New external dependency' };
/** A new item of a type, named for it, with no parent. */
export function newItem(type: ItemType): Item {
  const it = mk(nid(), type, null, NEW[type]);
  if (type === 'ext') it.status = 'pending';
  return it;
}

/** Places new item id, already in S.items, with C computed from S. Call inside mutate(). */
export type AddPut = (S: Plan, C: Computed, id: string) => void;
/** Where an option puts its item ("between 1.2.1 and 1.2.2") and how, or why it can't go there. */
type Spot = { put: AddPut; ph: string };
type AddSpot = Spot | { no: string };

/** Puts new task, feature or objective id at index k of group g's rows (groupRows), where it shows: its place among its
 * kind in S.items, and the `after` of the milestones and externals around it (#175), so the rows read as before with it
 * at k. Those at the end with no `after` keep none. Its group and what holds it open. */
function placeRow(S: Plan, C: Computed, id: string, g: string, k: number) {
  const it = C.map[id]!, mark = (n: Item) => C.isP(n.id), D = groupRows(C, g).filter(n => n !== it);
  k = Math.max(0, Math.min(D.length, k)); D.splice(k, 0, it); it.parent = g === ROOT ? null : g;
  const nx = D.slice(k + 1).find(n => !mark(n)), pv = D.slice(0, k).findLast(n => !mark(n));
  S.items.splice(S.items.indexOf(it), 1);
  S.items.splice(nx ? S.items.indexOf(nx) : pv ? S.items.indexOf(pv) + 1 : S.items.length, 0, it);
  const last = D.findLastIndex(n => !mark(n));
  D.forEach((n, j) => { if (!mark(n) || n.after === undefined && j > last) return; const a = D[j - 1]?.id ?? ''; if (n.after !== a) n.after = a });
  for (let p = C.map[g]; p; p = C.map[p.parent!]) p.collapsed = false;
}

/** Where Add › t, Above or Below row id, puts the new item. prio: the map shows priority rows (#73), where only a task
 * can go, next to a task: in its feature and, when it's ranked, in the priority list. */
export function addSpot(C: Computed, id: string, t: ItemType, below: boolean, prio: boolean): AddSpot {
  const n = C.map[id]!, d = below ? 1 : 0, mark = n.type === 'ms' || n.type === 'ext', gn = groupOf(n), gt = gn ? C.map[gn]?.type : undefined;
  const at = (g: string, x: Item) => groupRows(C, g).indexOf(x);
  const row = (g: string, k: number): Spot => ({ put: (S, C, i) => placeRow(S, C, i, g, k), ph: spotPh(C, groupRows(C, g), k, g === ROOT, C.lbl[g] ?? '') });
  if (prio) {
    if (t !== 'task') return { no: 'Switch to Breakdown rows to add this here' };
    if (n.type !== 'task') return { no: 'Right-click a task to add one to the priority list' };
    const r = C.rank[id], s = row(n.parent!, at(n.parent!, n) + d);
    return r ? { put: (S, C, i) => { s.put(S, C, i); prioPut(S, C, i, r - 1 + d) }, ph: `at priority ${r + d}, in ${C.lbl[n.parent!]}` } : s;
  }
  if (t === 'task') {
    if (n.type === 'task') return row(n.parent!, at(n.parent!, n) + d);
    if (n.type === 'feat') return below ? row(id, 0) : { no: `Tasks go inside a feature. Use Below to add one first in ${C.lbl[id]}` };
    if (mark && gt === 'feat') return row(gn!, at(gn!, n) + d);
    return { no: mark ? `Tasks go inside a feature. Show ${C.lbl[id]} under a feature to add one here` : 'Tasks go inside a feature. Right-click a feature or task to add one' };
  }
  if (t === 'feat') {
    if (n.type === 'obj') return below ? row(id, 0) : { no: `Features go inside an objective. Use Below to add one first in ${C.lbl[id]}` };
    if (mark && gt === 'obj') return row(gn!, at(gn!, n) + d);
    const f = n.type === 'feat' ? n : n.type === 'task' ? C.map[n.parent!] : gt === 'feat' ? C.map[gn!] : undefined;
    if (f?.parent) return row(f.parent, at(f.parent, f) + d);
    return { no: `Features go inside an objective. Show ${C.lbl[id]} under an objective to add one here` };
  }
  if (t === 'obj') {
    if (mark && gn === ROOT) return row(ROOT, at(ROOT, n) + d);
    let o: Item | undefined = n; while (o && o.type !== 'obj') o = C.map[o.parent!];
    return o ? row(ROOT, at(ROOT, o) + d) : { no: `Objectives go between objectives. Show ${C.lbl[id]} between objectives to add one here` };
  }
  // A milestone or external: its own row right above or below, in the clicked row's group; right under an open
  // objective or feature, first in it.
  const sec = (x: ItemType) => x === 'ms' ? 'Milestones' : 'External dependencies';
  const own = (g: string | null, k: number): Spot => {
    const R = g === null ? (t === 'ms' ? C.mss : C.exts).filter(inTop) : groupRows(C, g);
    return { put: (S, C, i) => placeMark(S, C, i, g, k), ph: spotPh(C, R, k, g === ROOT, g === null ? sec(t) : C.lbl[g] ?? '') };
  };
  if (gn === null) return n.type === t ? own(null, (t === 'ms' ? C.mss : C.exts).filter(inTop).indexOf(n) + d) : { no: `${sec(t)} can't go in the ${sec(n.type)} section` };
  if (below && (n.type === 'obj' || n.type === 'feat') && !n.collapsed) return own(id, 0);
  return own(gn, at(gn, n) + d);
}

/** Where the new item would show, for the insertion line: the visible rows either side of it and its outline level, or
 * null when it wouldn't show. Tried on a copy of the plan, selected, as the map would draw it. */
export function addPreview(S: Plan, v: ViewCtx, t: ItemType, put: AddPut, prio: boolean) {
  const S2 = structuredClone(S), it = newItem(t); S2.items.push(it); put(S2, compute(S2), it.id);
  const { C } = recalc(S2, { ...v, sel: it.id }), R = rowsVisible(S2, C, { prio }), j = R.findIndex(r => r.id === it.id);
  return j < 0 ? null : { prev: R[j - 1]?.id ?? null, next: R[j + 1]?.id ?? null, lv: prio ? 0 : lvlOf(C, C.map[it.id]!) };
}
