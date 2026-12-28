// The Grid's row edits (#565): move under another parent, change type, duplicate. Each is one mutate() however many items
// it takes; a type change that drops anything asks first (surfaces/TypeDialog.tsx).
import { compute } from '../model/compute';
import { convertPlan, duplicate, type Conv } from '../model/convert';
import { KIND } from '../model/core';
import { moveSib, parentNow, parentsOf, placeItem, setParent, stepOut } from '../model/items';
import type { Computed, Item, ItemType, Plan } from '../model/types';
import { cell } from './cell';
import { move } from './items';
import { mutate, setView, store, toast } from './store';

const now = () => store.get().plan;
/** The type change waiting for its confirm, and the item whose Name cell the Grid opens next. */
export const typeAsk = cell<{ ids: string[]; to: ItemType; more: string } | null>(null);
export const nameNext = cell<string | null>(null);

/** Moves items to the end of parent p (parentsOf()), in one edit; the ones that can't go there stay. */
export function moveUnder(ids: readonly string[], p: string) {
  const { C } = now(), go = ids.filter(id => { const it = C.map[id]; return it && parentsOf(C, it.type).some(x => x.id === p) && parentNow(it) !== p });
  if (!go.length) return;
  mutate(S => { for (const id of go) setParent(S, compute(S), id, p) });
}
/** Alt+Up and Down: past the row's neighbour of its kind, or out of its group's end into the parent before or after. */
export function stepRow(id: string, dir: number) {
  const { S, C } = now(), it = C.map[id]; if (!it) return;
  if (C.isP(id) || moveSib(S, C, id, dir)) { move(id, dir); return }
  const to = stepOut(C, id, dir); if (!to) return;
  // A field lock's message stays when it refuses the move (#421).
  if (!mutate((S, C) => { placeItem(S, C, id, to.p, to.ref, to.after); C.map[to.p]!.collapsed = false; return true })) return;
  toast(`Moved to ${C.lbl[to.p]} ${C.map[to.p]!.name}.`);
}
export function duplicateAll(ids: readonly string[]) {
  const made = mutate(S => {
    // An item inside another one picked is copied with it.
    const C = compute(S), inside = (n: Item | undefined): boolean => { for (let p = C.map[n!.parent!]; p; p = C.map[p.parent!]) if (ids.includes(p.id)) return true; return false };
    return ids.filter(id => C.map[id] && !inside(C.map[id])).map(id => duplicate(S, compute(S), id));
  });
  if (made?.length) { const { C } = now(); toast(made.length === 1 ? `Copied as ${C.lbl[made[0]!]} ${C.map[made[0]!]!.name}.` : `${made.length} copies made.`) }
  return made ?? [];
}
/** Duplicate for several rows: the copies are selected in place of them, unless a field lock refused. */
export const copyRows = (ids: readonly string[]) => { const made = duplicateAll(ids); if (made.length) setView({ msel: made }) };

/** What changing each item to a type drops and moves, or why it can't, one after another as run() does it. */
export function typePlan(S0: Plan, ids: readonly string[], to: ItemType): { id: string; name: string; c: Conv }[] {
  const S = ids.length > 1 ? structuredClone(S0) : S0; let C: Computed = compute(S);
  const at = compute(S0);
  return ids.filter(id => C.map[id] && C.map[id].type !== to).map(id => {
    const c = convertPlan(S, C, id, to);
    if (ids.length > 1 && !('no' in c)) { c.run(S, C); C = compute(S) }
    return { id, name: `${at.lbl[id]} ${at.map[id]!.name || 'Untitled'}`, c };
  });
}
export function setTypes(ids: readonly string[], to: ItemType) {
  mutate(S => { for (const id of ids) { const C = compute(S); if (!C.map[id]) continue; const c = convertPlan(S, C, id, to); if (!('no' in c)) c.run(S, C) } });
  const { C } = now(), done = ids.filter(id => C.map[id]?.type === to);
  if (done.length) toast(done.length === 1 ? `${C.lbl[done[0]!]} is ${/^[aeio]/i.test(KIND[to]) ? 'an' : 'a'} ${KIND[to].toLowerCase()} now.` : `${done.length} items changed to ${KIND[to].toLowerCase()}.`);
}
/** Changes items to a type: at once when nothing is lost or moved, else after a confirm that lists it. more:
 * what else the confirm says (rows left out). */
export function askType(ids: readonly string[], to: ItemType, more = '') {
  const p = typePlan(now().S, ids, to); if (!p.length) return;
  if (p.length === 1 && 'no' in p[0]!.c) { toast(p[0]!.c.no + '.'); return }
  if (p.every(x => !('no' in x.c) && !x.c.lost.length && !x.c.say.length)) setTypes(ids, to);
  else typeAsk.set({ ids: [...ids], to, more });
}
