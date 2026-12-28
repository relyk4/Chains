// What deletions took out of a list and may put back, one at a time and in any order (a message's Undo): where each one
// was among the others, those deleted too included, and the links between two that are both gone.
import { replacedVia } from './core';
import type { Decision, Plan } from './types';

type Named = { id: string };

/** Puts x back beside its neighbours in `order`: before the nearest that followed it, else after the nearest before it. */
export function putIn<T extends Named>(xs: T[], x: T, order: readonly string[]) {
  const was = order.indexOf(x.id), at = new Map(xs.map((y, i) => [y.id, i]));
  let i = -1;
  for (let k = was + 1; was >= 0 && i < 0 && k < order.length; k++) i = at.get(order[k]!) ?? -1;
  for (let k = was - 1; i < 0 && k >= 0; k--) { const b = at.get(order[k]!); if (b !== undefined) i = b + 1 }
  xs.splice(i < 0 ? xs.length : i, 0, x);
}

/** What one deletion needs to be undone: the list's order with the ids deleted earlier in it, and the links it cut. */
export interface Cut<L> { order: readonly string[]; links: readonly L[] }
/** Follows the deletions in one list. Call it as one happens: the list's ids before it, the ids it takes, and the links it
 * cuts. A link to something deleted earlier is no longer in the plan, so it is added from memory: whichever of the two
 * comes back last brings it. scope: the plan or board the list is in; another one starts over. */
export function trail<L = never>(ends: (l: L) => readonly string[] = () => []) {
  let on: string | undefined, order: readonly string[] = [], lost: L[] = [];
  return (scope: string, ids: readonly string[], gone: readonly string[], links: readonly L[] = []): Cut<L> => {
    if (scope !== on) { on = scope; order = []; lost = [] }
    const here = new Set(ids), all = ids.map(id => ({ id }));
    for (const id of order) if (!here.has(id)) putIn(all, { id }, order);
    order = all.map(x => x.id);
    // Both ends are back, so the plan says whether they are linked.
    lost = lost.filter(l => !ends(l).every(x => here.has(x)));
    const cut = [...links, ...lost.filter(l => ends(l).some(x => gone.includes(x)))];
    lost.push(...links);
    return { order, links: cut };
  };
}

/** `from` was superseded by `by`. */
export interface Replaced { from: string; by: string }
/** The replacements a decision is part of, which its deletion cuts. */
export const replacements = (ds: readonly Decision[], id: string): Replaced[] =>
  ds.flatMap(d => d.supersededBy && (d.id === id || d.supersededBy === id) ? [{ from: d.id, by: d.supersededBy }] : []);
/** Puts a deleted decision back, with its replacements whose other end is there and names no other since. */
export function restoreDecision(S: Plan, was: Decision, cut: Cut<Replaced>) {
  const xs = S.decisions ??= [], has = new Set(S.items.map(t => t.id)), d: Decision = { ...was, items: was.items.filter(x => has.has(x)) };
  delete d.supersededBy;
  putIn(xs, d, cut.order);
  for (const { from, by } of cut.links) {
    const f = xs.find(x => x.id === from);
    if (f?.status === 'superseded' && !f.supersededBy && xs.some(x => x.id === by) && !replacedVia(xs, from).has(by)) f.supersededBy = by;
  }
}
