// Turning an item into another kind (#565, decision 254), and copying one. convertPlan() says what the change drops and
// what moves, for the confirm; its run() makes it, inside mutate(). Nothing is dropped that it doesn't say.
import { compute, groupOf, groupRows, inTop, ROOT, tasksUnder } from './compute';
import { statusDef } from '../../../shared/plan';
import { dn, fd, KIND, mk, nid } from './core';
import { markRows, placeItem, placeMark } from './items';
import { statuses, stOf } from './statuses';
import { hrs, TIME_KEYS, TIME_LBL } from './time';
import type { Computed, Item, ItemType, Plan } from './types';

export type Conv = { no: string } | {
  /** What the item loses, each in words. */
  lost: string[];
  /** What else happens to it and the items in it. */
  say: string[];
  run: (S: Plan, C: Computed) => void;
};

const n1 = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const mark = (t: ItemType) => t === 'ms' || t === 'ext', grp = (t: ItemType) => t === 'obj' || t === 'feat';
/** A status as another kind's: Done, Reached and Delivered are the same thing; the rest go to the nearest. */
const STAT: Record<string, string> = { delivered: 'done', blocked: 'blocked' }, XSTAT: Record<string, string> = { doing: 'committed', done: 'delivered', blocked: 'blocked' };
function statusAs(it: Item, to: ItemType): string {
  const cat = it.type === 'ext' ? STAT[it.status] ?? 'todo' : it.status;
  return grp(to) ? 'todo' : to === 'ext' ? XSTAT[cat] ?? 'pending' : to === 'ms' ? (cat === 'done' ? 'done' : 'todo') : cat;
}

export function convertPlan(S: Plan, C: Computed, id: string, to: ItemType): Conv {
  const it = C.map[id]!, from = it.type, L = C.lbl[id]!;
  if (from === to) return { lost: [], say: [], run: () => {} };
  if (it.xref) return { no: `${L} follows an item in another plan. Stop following it first` };
  const kids = C.kids[id] || [], ts = kids.filter(n => n.type === 'task'), fs = kids.filter(n => n.type === 'feat'), marks = kids.filter(n => mark(n.type));
  if (!grp(to) && (fs.length || ts.length)) return { no: `${KIND[to]}s can't hold other items. Move ${L}'s ${fs.length ? n1(fs.length, 'feature') : n1(ts.length, 'task')} somewhere else first`.replace('dependencys', 'dependencies') };

  // Where it goes.
  const objs = (C.kids.root || []).filter(n => n.type === 'obj'), up = (t: ItemType) => { let n: Item | undefined = it.parent ? C.map[it.parent] : undefined; while (n && n.type !== t) n = C.map[n.parent!]; return n };
  const obj = up('obj'), near = <T extends Item>(xs: T[], after: number) => xs.filter(x => S.items.indexOf(x) < after).at(-1) ?? xs[0];
  const at = S.items.indexOf(it);
  let home: Item | undefined;
  if (to === 'feat') {
    home = obj ?? near(objs.filter(o => o !== it), at);
    if (!home) return { no: 'Features go inside an objective. Add another objective first' };
  } else if (to === 'task') {
    const all = objs.flatMap(o => (C.kids[o.id] || []).filter(n => n.type === 'feat' && n !== it)), own = obj ? all.filter(f => f.parent === obj.id) : [];
    home = up('feat') ?? near(own.length ? own : all, at);
    if (!home) return { no: 'Tasks go inside a feature. Add another feature first' };
  }

  // A feature with tasks becomes an objective holding them in a feature, which keeps what only a feature has.
  const heir = from === 'feat' && to === 'obj' && ts.length > 0;
  // What it loses: every value the new kind has no field for.
  const lost: string[] = [], drop: (keyof Item)[] = [], day = (v: string) => fd(dn(v)!);
  const cut = (k: keyof Item, on: boolean, say: string) => { if (on && it[k] !== undefined && it[k] !== '' && it[k] !== null) { lost.push(say); drop.push(k) } };
  const st = statusAs(it, to), isT = from === 'task';
  const stName = isT ? stOf(statuses(S), it).name : it.status, back = grp(to) ? statusDef(from) : statusAs({ ...it, type: to, status: st }, from);
  if (!grp(from) && back !== it.status || isT && it.st) lost.push(grp(to) ? `Its status (${stName}): it comes from its tasks` : `Its status (${stName}) becomes the nearest a ${KIND[to].toLowerCase()} has`);
  cut('startBy', to === 'ms', `Target start ${it.startBy && day(it.startBy)}`);
  cut('startedOn', to !== 'task', `Actual start ${it.startedOn && day(it.startedOn)}`);
  cut('doneOn', to !== 'task' && to !== 'ext', `Actual end ${it.doneOn && day(it.doneOn)}`);
  if (to === 'obj' && !heir && it.deps.length) lost.push(n1(it.deps.length, 'link') + ' to what it waits on');
  const into = grp(to) ? S.items.filter(n => n.deps.some(l => l.id === id)) : [];
  if (into.length) lost.push(`${n1(into.length, 'link')} from what waits on it (${into.map(n => C.lbl[n.id]).join(', ')})`);
  const noPs = to === 'obj' && !heir || to === 'ext'; cut('pi', noPs, `PI ${it.pi}`); cut('sprint', noPs, `Sprint ${it.sprint}`);
  cut('sp', to !== 'task', n1(it.sp ?? 0, 'story point'));
  for (const k of TIME_KEYS) cut(k, to !== 'task', `${TIME_LBL[k]} ${it[k] !== undefined && hrs(it[k])}`);
  if (C.rank[id] && to !== 'task') lost.push(`Priority ${C.rank[id]}`);
  cut('repeat', to !== 'task', 'Its repeat');
  cut('blocker', to !== 'task' && !!it.blocker.trim(), `External blocker "${it.blocker.trim()}"`);
  if (it.earliest || it.gate) lost.push('Its pinned step');
  cut('team', to !== 'task' && to !== 'ext', `Team ${it.team}`);
  cut('target', to !== 'ms', `Target note "${it.target}"`);
  cut('color', to !== 'feat' && !heir, 'Its colour');
  if (it.rel === '-' && to !== 'task') lost.push('Its No release setting');

  const say: string[] = [];
  if (home && home.id !== it.parent) say.push(`It goes in ${C.lbl[home.id]} ${home.name}`);
  if (to === 'obj') say.push(obj ? `It goes after ${C.lbl[obj.id]} ${obj.name}` : 'It goes after the last objective');
  if (heir) say.push(`Its ${n1(ts.length, 'task')} ${ts.length === 1 ? 'goes' : 'go'} in a new feature inside it with the same name, release, links, PI, sprint and colour`);
  if (heir && it.key.trim()) say.push(`The new feature takes its ticket ${it.key.trim()} too, with a copy of its owner, dates, notes and custom fields`);
  if (from === 'obj' && to === 'feat' && fs.length) say.push(`Its ${n1(fs.length, 'feature')} ${fs.length === 1 ? 'goes' : 'go'} in ${C.lbl[home!.id]} too, after it`);
  if (!grp(to) && marks.length) say.push(`${marks.map(m => C.lbl[m.id]).join(', ')} ${marks.length === 1 ? 'goes' : 'go'} back to the top section`);

  // A release a task took from its feature is its own as another kind, which takes none; and an item without one that becomes
  // a task keeps having none, whatever its feature has.
  const homeRel = home && to === 'task' ? home.rel : '', rel = isT ? (it.rel || C.relOf[id] || '') : to === 'task' && !it.rel && homeRel ? '-' : it.rel;
  const run = (S: Plan, C: Computed) => {
    const was = { rel: it.rel, deps: it.deps, color: it.color, ...(it.pi ? { pi: it.pi } : {}), ...(it.sprint ? { sprint: it.sprint } : {}) };
    // Its row among its group's, for a milestone or external, which keeps its place.
    const g = groupOf(it), k = g === null ? 0 : groupRows(C, g).indexOf(it);
    if (to === 'obj') placeItem(S, C, id, null, (obj ?? objs.at(-1))?.id ?? null, true);
    else if (to === 'feat') { const f = up('feat'); placeItem(S, C, id, home!.id, f?.id ?? null, true) }
    else if (to === 'task') { if (home!.id !== it.parent) placeItem(S, C, id, home!.id, null) }
    it.type = to; it.rel = rel; it.collapsed = false; it.earliest = null; it.gate = null;
    if (isT || to === 'task') { delete it.st; delete it.synced?.blocked }
    // A pull leaves the ticket it had to it. One that only names a ticket, as an external does, was never a pull's.
    if (S.sync && (grp(from) || isT) && it.key.trim()) (it.synced ??= {}).ticket = it.key.trim();
    if (it.synced && !Object.keys(it.synced).length) delete it.synced;
    it.status = st; if (grp(to)) it.status = 'todo';
    for (const f of drop) { if (typeof it[f] === 'string' && !['pi', 'sprint', 'repeat'].includes(f)) (it as unknown as Record<string, unknown>)[f] = ''; else delete (it as unknown as Record<string, unknown>)[f] }
    if (to !== 'task') { delete it.repeat; delete it.repeatDay; delete it.repeatStartDay; S.prio = S.prio.filter(x => x !== id); if (it.rel === '-') it.rel = '' }
    // An external's ticket is its own field.
    if (to === 'ext') { it.ref = it.key; it.key = '' } else if (from === 'ext') { it.key = it.ref; it.ref = '' }
    if (to === 'obj') it.deps = [];
    if (grp(to)) for (const n of S.items) if (n.deps.some(l => l.id === id)) n.deps = n.deps.filter(l => l.id !== id);
    if (!mark(to)) delete it.after;
    if (heir) {
      const f: Item = { ...mk(nid(), 'feat', id, it.name), ...was };
      // A tracker's epic is a feature, so the ticket stays with the tasks, and what a pull compares goes with it.
      if (it.key.trim()) {
        const { key, url, owner, ownerId, startBy, due, notes, custom, synced } = it;
        Object.assign(f, structuredClone({ key, owner, startBy, due, notes, ...(url ? { url } : {}), ...(ownerId ? { ownerId } : {}), ...(custom ? { custom } : {}), ...(synced ? { synced } : {}) }));
        it.key = ''; if (it.url) it.url = ''; delete it.synced;
      }
      it.color = ''; delete it.pi; delete it.sprint;
      S.items.splice(S.items.indexOf(it) + 1, 0, f); for (const n of [...ts, ...marks]) n.parent = f.id;
    }
    if (from === 'obj' && to === 'feat') { let prev = id; for (const f of fs) { const C2 = compute(S); placeItem(S, C2, f.id, home!.id, prev, true); prev = f.id } for (const m of marks) delete m.after }
    if (!grp(to)) for (const m of marks) { m.parent = null; delete m.after }
    if (mark(to)) {
      if (grp(from) || isT) it.parent = g === ROOT ? null : g;
      delete it.after; const C2 = compute(S);
      placeMark(S, C2, id, g, g === null ? S.items.filter(n => n.type === to && inTop(n) && n !== it).length : Math.min(k, markRows(C2, id, g).length));
    }
    for (let a: Item | undefined = it.parent ? C.map[it.parent] : undefined; a; a = C.map[a.parent!]) a.collapsed = false;
  };
  return { lost, say, run };
}

/** Copies item id with everything in it, right after it: links between the copied items point at the copies, links to
 * others stay. A copy is new work, so it starts over: not started, no actual dates, logged hours, ticket or pinned step.
 * Returns the copy's id. Call inside mutate(). */
export function duplicate(S: Plan, C: Computed, id: string): string {
  const it = C.map[id]!, under = [it], ids = new Map([[id, nid()]]);
  for (let i = 0; i < under.length; i++) for (const n of S.items) if (n.parent === under[i]!.id) { under.push(n); ids.set(n.id, nid()) }
  const copies = S.items.filter(n => ids.has(n.id)).map(n => {
    const c: Item = { ...structuredClone(n), id: ids.get(n.id)!, status: statusDef(n.type), startedOn: '', doneOn: '', blocker: '', key: '', ref: '', url: '', earliest: null, gate: null };
    delete c.st; delete c.synced; delete c.logged; delete c.left;
    // A followed date is the other plan's, for the people who can open it (shared/xref.ts): the copy, which follows nothing, starts without it.
    if (c.xref) { c.due = ''; delete c.xref }
    if (n !== it) c.parent = ids.get(n.parent!)!;
    if (c.after) c.after = ids.get(c.after) ?? c.after;
    if (c.check) c.check = c.check.map(x => ({ id: x.id, t: x.t }));
    c.deps = c.deps.map(l => ({ ...l, id: ids.get(l.id) ?? l.id }));
    return c;
  });
  const root = copies.find(c => c.id === ids.get(id))!; root.name = (it.name || 'Untitled') + ' (copy)';
  S.items.push(...copies);
  if (mark(it.type)) { const g = groupOf(it), k = (g === null ? S.items.filter(n => n.type === it.type && inTop(n)) : groupRows(C, g)).indexOf(it); delete root.after; placeMark(S, compute(S), root.id, g, k + 1) }
  else placeItem(S, compute(S), root.id, it.parent, id, true);
  return root.id;
}
/** How many tasks a copy or delete of it takes along, for its label. */
export const withTasks = (C: Computed, it: Item) => { const n = grp(it.type) ? tasksUnder(C, it).length : 0; return n ? ` with ${n1(n, 'task')}` : '' };
