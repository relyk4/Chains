// A save refused for a field lock (#829): the lock arrived while the page had edits of its own. The edits that touch a
// locked field are put back and the others kept, so what is left can be saved. Pure; state/store.ts calls it.
import { lockedChange } from '../../../shared/locks';
import { norm } from './core';
import type { Item, Plan } from './types';

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Copies onto `to` what differs between `a` and `b`, apart from `skip`. */
function carry<T extends object>(to: T, a: T, b: T, skip?: keyof T) {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)] as (keyof T)[])) {
    if (k === skip || eq(a[k], b[k])) continue;
    if (k in b) to[k] = b[k]; else Reflect.deleteProperty(to, k);
  }
}
/** What the edit from `a` to `b` did, done to `to`: fields changed, items added, removed and moved. */
function redo(to: Plan, a: Plan, b: Plan): Plan {
  carry(to, a, b, 'items');
  const was = new Map(a.items.map(i => [i.id, i])), now = new Set(b.items.map(i => i.id)), mine = new Map(to.items.map(i => [i.id, i])), items: Item[] = [];
  for (const i of b.items) {
    const old = was.get(i.id), at = mine.get(i.id);
    if (at) { if (old) carry(at, old, i); items.push(at) } else if (!old) items.push(i);
  }
  // Items a put-back edit had deleted: still here, each after the one it followed.
  to.items.forEach((i, n) => { if (!was.has(i.id) && !now.has(i.id)) items.splice(n ? items.indexOf(to.items[n - 1]!) + 1 : 0, 0, i) });
  to.items = items;
  return to;
}

/** The plan as it is now without the edits `locks` refuse. `steps`: the plan as last saved, before each edit since, and
 * now. An edit is put back whole, with what it set off (a done date, a rule's action, the next copy of a repeating task).
 * When what is left can't stand without it (an item moved under a feature that was put back), every unsaved edit goes.
 * The steps are used up. */
export function withoutLocked(steps: readonly Plan[], locks: readonly string[]): Plan {
  const saved = JSON.stringify(steps[0]);
  let out = steps[0]!, whole = true;
  for (let n = 1; n < steps.length; n++) {
    const a = steps[n - 1]!, b = steps[n]!;
    if (lockedChange(a, b, locks)) { if (whole) { out = structuredClone(a); whole = false } } else out = whole ? b : redo(out, a, structuredClone(b));
  }
  const base = JSON.parse(saved) as Plan, ids = new Set(out.items.map(i => i.id));
  for (const i of out.items) i.deps = i.deps.filter(l => ids.has(l.id));
  const left = out.items.every(i => !i.parent || ids.has(i.parent)) ? norm(out) : null;
  return left && !lockedChange(base, left, locks) ? left : base;
}
