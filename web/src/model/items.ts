// Item structure edits from actions.js (placeItem, del, move, prioMove's target), pure: they edit S in place and are
// called inside mutate(). Golden-tested against the classic actions.js.
import { isoDay } from '../../../shared/dates';
import { compute, groupOf, groupRows, inTop, prioPut, ROOT, rowOrder, rowsVisible } from './compute';
import { dn } from './core';
import type { Computed, Item, ItemType, Plan } from './types';

/** Moves an item's target start and end (startBy, due) by n days, as the bulk bar's Shift does; an external that
 * follows another plan (xref) keeps its dates. */
export function shiftItem(it: Item, n: number) {
  if (it.xref) return;
  for (const f of ['startBy', 'due'] as const) { const d = dn(it[f]); if (d !== null) it[f] = isoDay(d + n) }
}

/** Puts item id under parent p (null: top level), just before or after sibling ref, or last when ref is null. Only
 * S.items order and the item's parent change, and what was placed right after it (#175) moves up a row. */
export function placeItem(S: Plan, C: Computed, id: string, p: string | null, ref: string | null, after?: boolean) {
  if (ref === id) return; const it = C.map[id]!; unanchor(S, it); S.items.splice(S.items.indexOf(it), 1); it.parent = p || null;
  S.items.splice(ref ? S.items.indexOf(C.map[ref]!) + (after ? 1 : 0) : S.items.length, 0, it);
}
/** Before x leaves its row (#175): a milestone or external placed right after it follows x's row above instead. */
function unanchor(S: Plan, x: Item) {
  const g = groupOf(x); if (g === null || !S.items.some(n => n.after === x.id)) return;
  const R = rowOrder(S.items.filter(n => groupOf(n) === g), g, S.items.find(n => n.id === g)?.type), a = R[R.indexOf(x) - 1]?.id ?? '';
  for (const n of S.items) if (n.after === x.id && groupOf(n) === g) n.after = a;
}
const rowsIn = (C: Computed, id: string, g: string | null) => g === null ? (C.isM(id) ? C.mss : C.exts).filter(inTop) : groupRows(C, g);
/** The rows a milestone or external can sit among in group g (#175), without it: groupRows(), or for null its top section. */
export const markRows = (C: Computed, id: string, g: string | null) => rowsIn(C, id, g).filter(n => n.id !== id);
/** Where a milestone or external shows: its group (groupOf) and its index among markRows(). */
export const markAt = (C: Computed, id: string) => { const g = groupOf(C.map[id]!); return { g, k: rowsIn(C, id, g).indexOf(C.map[id]!) } };
/** Where index k of rows R (a group's rows, or a top section's) puts a new row: "between 1.2.1 and 1.2.2", "first in
 * 1.2", "after 3". root: R are the rows between objectives; gn names the group. */
export function spotPh(C: Computed, R: Item[], k: number, root: boolean, gn: string) {
  const a = R[k - 1], b = R[k];
  if (a && b) return `between ${C.lbl[a.id]} and ${C.lbl[b.id]}`;
  return root ? (a ? `after ${C.lbl[a.id]}` : b ? `before ${C.lbl[b.id]}` : 'between objectives') : a ? `last in ${gn}` : b ? `first in ${gn}` : `in ${gn}`;
}
/** Shows milestone or external id at index k of group g's rows (markRows), opening what hides it (#175). Only where its
 * row shows changes: its parent and `after` (S.items order only in its top section, so its code stays). The end of an
 * objective or feature with nothing else there stays without `after`, so it stays last as rows are added. */
export function placeMark(S: Plan, C: Computed, id: string, g: string | null, k: number) {
  const it = C.map[id]!, R = markRows(C, id, g); k = Math.max(0, Math.min(R.length, k));
  if (g === null) placeItem(S, C, id, null, (R[k] || R[R.length - 1])?.id ?? null, k >= R.length); else unanchor(S, it);
  delete it.after;
  if (g !== null) {
    it.parent = g === ROOT ? null : g;
    if (g === ROOT || k < R.length || R.some(n => C.isP(n.id) && n.after === undefined)) { const a = R[k - 1]?.id ?? '', nx = R[k]; it.after = a; if (nx && C.isP(nx.id) && nx.after === a) nx.after = id }
  }
  if (g === null) { if (it.type === 'ms') S.msCollapsed = false; else S.extCollapsed = false }
  for (let a = g && g !== ROOT ? C.map[g] : undefined; a; a = C.map[a.parent!]) a.collapsed = false;
}
/** The items task, feature, milestone or external it can go in, in plan order: a task's features, a feature's objectives;
 * for a milestone or external ("Show under") its top section (''), between objectives (ROOT), any objective or feature. */
export function parentsOf(C: Computed, t: ItemType, ms = t === 'ms'): { id: string; lvl: number; name: string }[] {
  const objs = (C.kids.root || []).filter(n => n.type === 'obj'), nm = (n: Item) => `${C.lbl[n.id]} ${n.name || 'Untitled'}`, fs = (o: Item) => (C.kids[o.id] || []).filter(n => n.type === 'feat');
  if (t === 'obj') return [];
  if (t === 'feat') return objs.map(o => ({ id: o.id, lvl: 0, name: nm(o) }));
  if (t === 'task') return objs.flatMap(fs).map(f => ({ id: f.id, lvl: 0, name: nm(f) }));
  return [{ id: '', lvl: 0, name: `${ms ? 'Milestones' : 'External dependencies'} section (top)` }, { id: ROOT, lvl: 0, name: 'Between objectives' }, ...objs.flatMap(o => [{ id: o.id, lvl: 0, name: nm(o) }, ...fs(o).map(f => ({ id: f.id, lvl: 1, name: nm(f) }))])];
}
/** The parents every one of these items can go in: none when their kinds differ, other than milestones and externals. */
export function parentsOfAll(C: Computed, ids: readonly string[]) {
  const ts = [...new Set(ids.flatMap(id => C.map[id]?.type ?? []))], t = ts[0]; if (!t || ts.length > 1 && !ts.every(x => x === 'ms' || x === 'ext')) return [];
  return parentsOf(C, t).map(p => p.id === '' && ts.length > 1 ? { ...p, name: 'Their sections (top)' } : p);
}
/** The one of parentsOf() an item is in now. */
export const parentNow = (it: Item) => it.type === 'ms' || it.type === 'ext' ? groupOf(it) ?? '' : it.parent ?? '';
/** Puts an item last in group p (one of parentsOf()), and opens it. A milestone or external going back to its top
 * section keeps its order there (#175). */
export function setParent(S: Plan, C: Computed, id: string, p: string) {
  const it = C.map[id]!;
  if (it.type === 'ms' || it.type === 'ext') {
    const g = p === '' ? null : p, at = S.items.indexOf(it);
    placeMark(S, C, id, g, g === null ? S.items.filter((n, i) => n.type === it.type && inTop(n) && i < at).length : markRows(C, id, g).length); return;
  }
  placeItem(S, C, id, p, null);
  for (let a = C.map[p]; a; a = C.map[a.parent!]) a.collapsed = false;
}
/** Where Move up (-1) or down (1) puts a task or feature from the end of its group: last in the parent before, first in the
 * one after (#565); null past the plan's ends. */
export function stepOut(C: Computed, id: string, dir: number): { p: string; ref: string | null; after: boolean } | null {
  const it = C.map[id]!, ps = parentsOf(C, it.type), to = it.type === 'task' || it.type === 'feat' ? ps[ps.findIndex(x => x.id === it.parent) + dir] : undefined; if (!to) return null;
  const ks = (C.kids[to.id] || []).filter(n => n.type === it.type), k = dir > 0 ? ks[0] : ks[ks.length - 1];
  return { p: to.id, ref: k?.id ?? null, after: dir < 0 };
}
/** What deleting id removes, and the milestones and externals shown under it that go back to their top section. */
export function delPlan(S: Plan, id: string) {
  const gone = new Set([id]), back = new Set<Item>(); let ch = true;
  while (ch) { ch = false; for (const i of S.items) if (i.parent && gone.has(i.parent) && !gone.has(i.id)) { if (i.type === 'ms' || i.type === 'ext') back.add(i); else { gone.add(i.id); ch = true } } }
  return { gone, back: [...back] };
}
export function delApply(S: Plan, gone: Set<string>, back: Item[]) {
  const ms = back.some(i => i.type === 'ms'), xs = back.some(i => i.type === 'ext');
  for (const x of S.items.filter(i => gone.has(i.id))) unanchor(S, x);
  back.forEach(i => { i.parent = null; delete i.after }); if (ms) S.msCollapsed = false; if (xs) S.extCollapsed = false;
  S.items = S.items.filter(i => !gone.has(i.id)); S.items.forEach(i => i.deps = i.deps.filter(l => !gone.has(l.id))); S.prio = S.prio.filter(x => !gone.has(x));
  for (const d of [...S.decisions ?? [], ...S.raid ?? []]) if (d.items.some(x => gone.has(x))) d.items = d.items.filter(x => !gone.has(x));
}
/** The sibling a Move up (-1) or down (1) passes, or null at the end. */
export function moveSib(S: Plan, C: Computed, id: string, dir: number) {
  const it = C.map[id]!, sib = S.items.filter(i => i.parent === it.parent && i.type === it.type);
  return sib[sib.indexOf(it) + dir] || null;
}
/** Priority rows: where Move up or down puts the task in S.prio (prioPut's index), or undefined for no move. */
export function prioAt(S: Plan, C: Computed, id: string, dir: number): number | null | undefined {
  const vis = rowsVisible(S, C, { prio: true }).filter(r => r.type === 'task' && C.rank[r.id]).map(r => r.id), p = S.prio.filter(x => C.rank[x]), i = vis.indexOf(id);
  if (!C.rank[id]) return dir > 0 ? undefined : p.length;
  if (i < 0) return undefined;
  if (dir < 0) return i ? p.indexOf(vis[i - 1]!) : undefined;
  return i === vis.length - 1 ? null : p.indexOf(vis[i + 1]!);
}
export { prioPut };
export const gateTxt = (g: number) => g > 0 ? 'the gate after step ' + g : 'the gate before step 1';
export const allowTxt = (mn: number) => mn > 0 ? 'Its links allow ' + gateTxt(mn) : 'Without the pin it would sit at the start';

/** Where a typed step (a task) or gate (a milestone or external) puts item id (#506): the value to store in `earliest`
 * or `gate` (null: auto, at the earliest its links allow), and whether tgt was before that earliest and snapped to it. */
export function stepPin(C: Computed, id: string, tgt: number) {
  const mn = C.minOf(id), at = Math.max(tgt, mn);
  return { at, pin: at > mn ? at : null, snap: tgt < mn };
}
/** stepPin for each task, milestone and external in ids that isn't followed from another plan; the rest are left out.
 * Each is measured against the earliest its links allow once the others have moved too (#592): a task that waits on
 * another one moved to tgt snaps after it. One pass is enough, since that lands every item where it ends up. */
export function stepPins(S: Plan, C: Computed, ids: readonly string[], tgt: number) {
  const out = new Map<string, ReturnType<typeof stepPin>>();
  for (const id of ids) { const n = C.map[id]; if (n && !n.xref && (n.type === 'task' || C.isP(id))) out.set(id, stepPin(C, id, tgt)) }
  if (out.size < 2) return out;
  const A = compute({ ...S, items: S.items.map(n => { const p = out.get(n.id); return !p ? n : n.type === 'task' ? { ...n, earliest: p.pin } : { ...n, gate: p.pin } }) });
  for (const id of out.keys()) out.set(id, stepPin(A, id, tgt));
  return out;
}
/** Each task's pin when a group of them moves d steps together (#565). Taken in step order, each measured with the ones
 * before it already moved, until nothing changes; a task that waits on something outside the group stops at its earliest. */
export function shiftPins(S: Plan, C: Computed, ids: readonly string[], d: number) {
  const out = new Map<string, ReturnType<typeof stepPin>>(), order = [...ids].filter(id => C.map[id]?.type === 'task').sort((a, b) => C.step[a]! - C.step[b]!);
  for (let n = 0; n <= order.length; n++) {
    const A = n ? compute({ ...S, items: S.items.map(x => { const p = out.get(x.id); return p ? { ...x, earliest: p.pin } : x }) }) : C;
    let same = n > 0;
    for (const id of order) { const p = stepPin(A, id, Math.max(1, C.step[id]! + d)); if (out.get(id)?.pin !== p.pin) same = false; out.set(id, p) }
    if (same) break;
  }
  return out;
}
/** What a step pins: a task's `earliest`, a milestone's or external's `gate`. */
export const pinOf = (C: Computed, n: Item) => n.type === 'task' ? (n.earliest && n.earliest > C.minOf(n.id) ? n.earliest : null) : n.gate || null;
