// A save refused for a field lock (#829): the lock arrived while the page had edits of its own. The edits that touch a
// locked field are put back and the others kept, so what is left can be saved. Pure; state/store.ts calls it.
//
// The rule (decision 213): an edit is put back whole or kept whole. It is put back when it touches a locked field, or
// when it builds on one put back before it: it changes something that one changed, uses something that one added, or
// removes something that one had stopped using. So what the kept edits changed and what the others changed never
// overlap, and the kept ones can be done again, in order, on the plan as last saved.
import { LOCKS, lockedChange, lockedChanges, lockedSay } from '../../../shared/locks';
import { VIEW_KEYS } from '../../../shared/plan';
import { norm, pl } from './core';
import type { Item, Plan } from './types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const VIEW = new Set<string>(VIEW_KEYS);

/** A list whose entries each have an id of their own (items, releases, decisions, links) or are one (prio, labels), by
 * id; a missing list is an empty one. null: not such a list, so it changes as a whole. */
function byId(v: unknown): Map<string, unknown> | null {
  if (v === undefined) return new Map();
  if (!Array.isArray(v)) return null;
  const m = new Map<string, unknown>();
  for (const x of v as unknown[]) { const id = isObj(x) ? x.id : x; if (typeof id !== 'string' || m.has(id)) return null; m.set(id, x) }
  return m;
}
const lists = (a: unknown, b: unknown) => { const x = byId(a), y = byId(b); return x && y && (a || b) ? [x, y] as const : null };
/** Whether the entries `a` and `b` share come in another order. */
const moved = (a: Map<string, unknown>, b: Map<string, unknown>) => !eq([...a.keys()].filter(k => b.has(k)), [...b.keys()].filter(k => a.has(k)));
/** The fields of either that differ, without view state: that is no edit, and stays as it is now. */
const fields = (a: Obj, b: Obj, path: string) => [...new Set([...Object.keys(a), ...Object.keys(b)])]
  .filter(k => !eq(a[k], b[k]) && !(path === '' ? VIEW.has(k) : k === 'collapsed' && /^\/items\/[^/]*$/.test(path)));

/** What an edit did: where (as paths, /items/t1/name), the ids of things it added and removed, and every text that was
 * there before and is there after, which is how a use of an id is seen. */
class Did {
  at = new Set<string>(); made = new Set<string>(); gone = new Set<string>(); was = new Set<string>(); now = new Set<string>();
  // Every path above one in `at`.
  private above = new Set<string>();
  touch(path: string) { this.at.add(path); for (let p = path; (p = p.slice(0, p.lastIndexOf('/'))) !== '';) this.above.add(p) }
  add(o: Did) { for (const p of o.at) this.touch(p); for (const k of ['made', 'gone', 'was', 'now'] as const) for (const x of o[k]) this[k].add(x) }
  /** Whether this edit builds on `o`, what the edits put back so far did. */
  buildsOn(o: Did) {
    const meets = (a: Set<string>, b: Set<string>) => [...a].some(x => b.has(x));
    return meets(this.at, o.at) || meets(this.at, o.above) || meets(this.above, o.at) || meets(this.now, o.made) || meets(this.gone, o.was);
  }
}
function texts(v: unknown, to: Set<string>) {
  if (typeof v === 'string') { if (v) to.add(v) } else if (Array.isArray(v)) for (const x of v) texts(x, to);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) { to.add(k); texts(x, to) }
}
/** Notes in `d` what differs between `a` and `b`. inside: within a list's entry, whose own lists (an item's links) name
 * things rather than hold them. */
function look(d: Did, a: unknown, b: unknown, path = '', inside = false) {
  if (eq(a, b)) return;
  const l = lists(a, b);
  if (l) {
    const [x, y] = l;
    for (const [id, v] of x) if (y.has(id)) look(d, v, y.get(id), `${path}/${id}`, true); else { d.touch(`${path}/${id}`); texts(v, d.was); if (!inside && isObj(v)) d.gone.add(id) }
    for (const [id, v] of y) if (!x.has(id)) { d.touch(`${path}/${id}`); texts(v, d.now); if (!inside && isObj(v)) d.made.add(id) }
    if (moved(x, y)) d.touch(`${path}/#order`);
  } else if (isObj(a) && isObj(b)) {
    for (const k of fields(a, b, path)) { if (!(k in a)) d.now.add(k); if (!(k in b)) d.was.add(k); look(d, a[k], b[k], `${path}/${k}`, inside) }
  } else { d.touch(path); texts(a, d.was); texts(b, d.now) }
}

/** `to` with what the edit from `a` to `b` did done to it. */
function redo(to: unknown, a: unknown, b: unknown, path = ''): unknown {
  if (eq(a, b)) return to;
  const l = lists(a, b), t = l && byId(to);
  if (l && t) {
    const [x, y] = l, kept = [...t.keys()].filter(id => y.has(id) || !x.has(id)), order = moved(x, y), ids = order ? [...y.keys()].filter(id => t.has(id)) : kept.slice();
    // Each of `from` not there yet, after the nearest one before it that is.
    const place = (from: readonly string[], want: (id: string) => boolean) => from.forEach((id, n) => {
      if (!want(id) || ids.includes(id)) return;
      let p = n - 1; while (p >= 0 && !ids.includes(from[p]!)) p--;
      ids.splice(p < 0 ? 0 : ids.indexOf(from[p]!) + 1, 0, id);
    });
    // Moved: in the edit's order, and a removal put back where it was.
    if (order) place(kept, id => !y.has(id));
    place([...y.keys()], id => !x.has(id));
    const r = ids.map(id => (!y.has(id) ? t.get(id) : x.has(id) ? redo(t.get(id), x.get(id), y.get(id), `${path}/${id}`) : y.get(id)));
    return r.length || b !== undefined ? r : undefined;
  }
  if (!isObj(a) || !isObj(b) || !isObj(to)) return b;
  const r: Obj = { ...to };
  for (const k of fields(a, b, path)) { const v = redo(to[k], a[k], b[k], `${path}/${k}`); if (v === undefined) Reflect.deleteProperty(r, k); else r[k] = v }
  return r;
}

const read = (s: string) => JSON.parse(s) as Plan;
/** What was put back. S: the plan without it. locks: the names of the locked groups it touched. back: the steps put back
 * (1 is the first edit), of which `built` only built on another. all: every unsaved edit was. */
export interface PutBack { S: Plan; locks: string[]; back: number[]; built: number; all: boolean }
/** The plan as it is now without the edits `locks` refuse, by the rule above. `steps`: the plan's JSON as last saved,
 * before each edit since, and now. */
export function withoutLocked(steps: readonly string[], locks: readonly string[]): PutBack {
  const base = read(steps[0]!), last = read(steps.at(-1)!), gone = new Did(), names = new Set<string>(), back: number[] = [];
  let out = base, built = 0, edits = 0;
  for (let n = 1, a = base; n < steps.length; n++) {
    const b = read(steps[n]!), did = new Did(), hit = lockedChanges(a, b, locks);
    look(did, a, b);
    if (did.at.size) edits++;
    if (hit.length || did.buildsOn(gone)) { gone.add(did); back.push(n); if (!hit.length) built++; for (const h of hit) names.add(h) }
    else out = redo(out, a, b) as Plan;
    a = b;
  }
  const named = () => LOCKS.map(l => l[1]).filter(n => names.has(n));
  const collapsed = new Map(last.items.map(i => [i.id, i.collapsed]));
  const viewed = (p: Plan) => norm({ ...p, ...Object.fromEntries(VIEW_KEYS.map(k => [k, last[k]])), items: p.items.map(i => ({ ...i, collapsed: collapsed.get(i.id) ?? i.collapsed })) });
  if (!back.length && !lockedChange(base, last, locks)) return { S: last, locks: [], back, built, all: false };
  const S = viewed(out);
  // Edits that are each allowed can add up to one that isn't: an item removed, then added again without its locked owner.
  if (S && !lockedChange(base, S, locks)) return { S, locks: named(), back, built, all: edits > 1 && back.length === edits };
  for (const h of lockedChanges(base, out, locks)) names.add(h);
  return { S: viewed(base) ?? base, locks: named(), back: steps.slice(1).map((_, n) => n + 1), built: 0, all: true };
}

/** `mine`, to be saved over `theirs` (Keep mine), with the fields `locks` cover as `theirs` has them: someone else may have
 * changed those too, and only they could (#829). What those fields name comes along when `mine` lacks it: a release, an
 * item. An item only `mine` has with a locked field set was deleted there, so it goes, with what is under it. null: it
 * still wouldn't be allowed. */
export function takeLocked(mine: Plan, theirs: Plan, locks: readonly string[]): Plan | null {
  const keys: readonly string[] = LOCKS.filter(l => locks.includes(l[0])).flatMap(l => l[2]), whole = locks.includes('structure');
  // What goes with a status: its dates and the plan's own status.
  const more = ['st', 'startedOn', 'doneOn', 'blocker'], their = new Map(theirs.items.map(i => [i.id, i])), own = new Map(mine.items.map(i => [i.id, i]));
  const items = new Map<string, Item>();
  for (const i of whole ? theirs.items : mine.items) {
    const m = own.get(i.id), t = their.get(i.id);
    if (!m || !t) { if (t || !lockedChange({ items: [] }, { items: [m] }, locks)) items.set(i.id, i); continue }
    const o = { ...m } as unknown as Obj, from = t as unknown as Obj;
    for (const k of keys.includes('status') && m.status !== t.status ? [...keys, ...more] : keys) if (from[k] === undefined) Reflect.deleteProperty(o, k); else o[k] = from[k];
    items.set(i.id, o as unknown as Item);
  }
  // Until nothing more comes along or goes: their items that are named, then what is left without its parent.
  for (let n = -1; n !== items.size;) {
    n = items.size;
    for (const i of [...items.values()]) for (const id of [i.parent, ...i.deps.map(l => l.id)]) { const t = id && !items.has(id) && !own.has(id) && their.get(id); if (t) items.set(t.id, t) }
  }
  for (let n = -1; n !== items.size;) { n = items.size; for (const i of [...items.values()]) if (i.parent && !items.has(i.parent)) items.delete(i.id) }
  const list = [...items.values()].map(i => ({ ...i, deps: i.deps.filter(l => items.has(l.id)) })), rels = new Set(mine.releases.map(r => r.id)), used = new Set(list.map(i => i.rel));
  const S = norm({ ...mine, items: list, releases: [...mine.releases, ...theirs.releases.filter(r => !rels.has(r.id) && used.has(r.id))] });
  return S && !lockedChange(theirs, S, locks) ? S : null;
}

/** What the page says after it. */
export function putBackSay(r: PutBack): string {
  const m = r.back.length - r.built, on = r.built ? `, with ${pl(r.built, 'later change')} that ${r.built === 1 ? 'builds' : 'build'} on ${m === 1 ? 'it' : 'them'}` : '';
  return `${lockedSay(...r.locks)}, so ${r.all ? 'all your unsaved changes were put back' : m === 1 ? 'that change was put back' + on : `those ${m} changes were put back${on}`}.`;
}
