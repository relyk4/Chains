import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { putBackSay, takeLocked, withoutLocked } from '../src/model/putBack';
import type { Item, Plan } from '../src/model/types';
import { lockedChange } from '../../shared/locks';

const start = () => norm({ title: 'P', items: [{ id: 'o1', type: 'obj', name: 'Goal' }, { id: 'f1', type: 'feat', parent: 'o1', name: 'Work' },
  { id: 't1', type: 'task', parent: 'f1', name: 'Build', owner: 'Jo' }, { id: 't2', type: 'task', parent: 'f1', name: 'Guide', deps: [{ id: 't1' }] }] })!;
/** The plan as saved and after each edit. */
const after = (...edits: ((S: Plan) => void)[]) => edits.reduce<Plan[]>((l, f) => { const S = structuredClone(l.at(-1)!); f(S); return [...l, S] }, [start()]);
const run = (steps: Plan[], locks: string[]) => withoutLocked(steps.map(s => JSON.stringify(s)), locks);
const put = (steps: Plan[], locks: string[]) => run(steps, locks).S;
const item = (S: Plan, id: string) => S.items.find(i => i.id === id)!;
const add = (id: string, at: number) => (S: Plan) => { S.items.splice(at, 0, { ...structuredClone(item(S, 't2')), id, name: id }) };
const done = (S: Plan) => { Object.assign(item(S, 't1'), { status: 'done', startedOn: '2030-01-07', doneOn: '2030-01-07' }) };

describe('withoutLocked (#829)', () => {
  test('puts the locked edit back whole, with the dates it stamped and the item it added, and keeps the others', () => {
    const S = put(after(S => { item(S, 't2').name = 'Guide v2' }, S => { done(S); add('t1b', 3)(S) }, S => { item(S, 't1').name = 'Build it'; S.title = 'Q' }, add('t3', 4)), ['status']);
    expect(item(S, 't1')).toMatchObject({ name: 'Build it', status: 'todo', startedOn: '', doneOn: '' });
    expect([S.title, item(S, 't2').name, S.items.map(i => i.id)]).toEqual(['Q', 'Guide v2', ['o1', 'f1', 't1', 't3', 't2']]);
  });
  test('a deletion a lock refuses comes back in its place, through a later edit', () => {
    const S = put(after(S => { S.items = S.items.filter(i => i.id !== 't1'); item(S, 't2').deps = [] }, S => { item(S, 't2').name = 'Guide v2' }), ['links']);
    expect([S.items.map(i => i.id), item(S, 't2').name, item(S, 't2').deps.map(d => d.id)]).toEqual([['o1', 'f1', 't1', 't2'], 'Guide v2', ['t1']]);
  });
  test('nothing locked touched: every edit stays; an edit that needs one put back: none does', () => {
    const steps = after(S => { item(S, 't2').name = 'Guide v2' }, done);
    expect(put(steps, ['owner'])).toEqual(steps[2]!);
    // t1 moved into a feature whose owner the lock refuses: it has nowhere to go without it.
    const S = put(after(S => { S.items.push({ ...structuredClone(item(S, 'f1')), id: 'f2', name: 'More', owner: 'Al' }) }, S => { item(S, 't1').parent = 'f2' }), ['owner']);
    expect(S).toEqual(start());
  });
  test('a release edit a lock refuses comes back whole: deleted, it stays with its details; added, it goes; later edits stay', () => {
    const rels = (S: Plan) => { S.releases = [{ id: 'r1', name: 'Alpha', target: 'x', status: 'planned', notes: 'Keep me', due: '2030-02-01', gate: null }, { id: 'r2', name: 'Beta', target: '', status: 'planned', notes: '', due: '', gate: null }]; item(S, 't1').rel = 'r1' };
    const base = after(rels)[1]!, go = (...edits: ((S: Plan) => void)[]) => edits.reduce<Plan[]>((l, f) => { const S = structuredClone(l.at(-1)!); f(S); return [...l, S] }, [base]);
    const S = put(go(S => { S.releases = S.releases.filter(r => r.id !== 'r1'); item(S, 't1').rel = '' }, S => { S.releases[0]!.name = 'Beta 2' }), ['release']);
    expect([S.releases.map(r => [r.id, r.name, r.notes]), item(S, 't1').rel]).toEqual([[['r1', 'Alpha', 'Keep me'], ['r2', 'Beta 2', '']], 'r1']);
    const T = put(go(S => { S.releases.push({ ...S.releases[1]!, id: 'r3', name: 'New' }); item(S, 't2').rel = 'r3' }, S => { S.releases[0]!.name = 'Alpha 2' }), ['release']);
    expect([T.releases.map(r => r.name), item(T, 't2').rel]).toEqual([['Alpha 2', 'Beta'], base.items.find(i => i.id === 't2')!.rel]);
    // t1 left r1 (refused), then r1 was removed: t1 is in it again, so it stays.
    const U = put(go(S => { item(S, 't1').rel = 'r2' }, S => { S.releases = S.releases.filter(r => r.id !== 'r1') }), ['release']);
    expect([U.releases.map(r => r.id), item(U, 't1').rel]).toEqual([['r1', 'r2'], 'r1']);
  });
  test('an edit to what a refused one changed goes with it: no to-do task keeps a done date', () => {
    const r = run(after(done, S => { item(S, 't1').doneOn = '2030-01-08' }, S => { S.title = 'Q' }), ['status']);
    expect([item(r.S, 't1').status, item(r.S, 't1').doneOn, r.S.title, r.back, r.built]).toEqual(['todo', '', 'Q', [1, 2], 1]);
  });
  test('an item put back keeps its place when the one before it is then deleted', () => {
    const three = after(add('t3', 4), add('t4', 5))[2]!, cut = (id: string) => (S: Plan) => { S.items = S.items.filter(i => i.id !== id) };
    const b = structuredClone(three); cut('t3')(b); item(b, 't4').status = 'done'; const c = structuredClone(b); cut('t2')(c);
    expect(put([three, b, c], ['status']).items.map(i => i.id)).toEqual(['o1', 'f1', 't1', 't3', 't4']);
  });
  test('edits each allowed that add up to a refused one all go: an item removed, then added again without its owner', () => {
    const r = run(after(S => { S.items = S.items.filter(i => i.id !== 't1'); item(S, 't2').deps = [] }, S => { S.items.push({ ...structuredClone(item(start(), 't1')), owner: '' }) }), ['owner']);
    expect([r.S, r.all]).toEqual([start(), true]);
    expect(putBackSay(r)).toBe('Owner is locked on this plan: only its managers can change it, so all your unsaved changes were put back.');
  });
  test('Keep mine over a copy whose locked field was changed too takes that field from it, and keeps the rest', () => {
    const [, theirs] = after(S => { item(S, 't2').owner = 'Al'; item(S, 't2').name = 'Theirs'; S.releases.push({ id: 'r9', name: 'New', target: '', status: 'planned', notes: '', due: '', gate: null }); item(S, 't1').rel = 'r9' });
    const [, mine] = after(S => { item(S, 't2').name = 'Guide v2' });
    const S = takeLocked(mine!, theirs!, ['owner', 'release'])!;
    expect([item(S, 't2').owner, item(S, 't2').name, item(S, 't1').rel, S.releases.map(r => r.id)]).toEqual(['Al', 'Guide v2', 'r9', ['r9']]);
  });
  test('the view stays as it is now', () => {
    const S = put(after(S => { S.view = 'board'; item(S, 'f1').collapsed = true; item(S, 't1').owner = 'Al' }), ['owner']);
    expect([S.view, item(S, 'f1').collapsed, item(S, 't1').owner]).toEqual(['board', true, 'Jo']);
  });
  test('the message names every lock and how much went back', () => {
    const own = (S: Plan) => { item(S, 't2').owner = 'Al' }, name = (S: Plan) => { S.title = 'Q' }, say = (locks: string[], ...e: ((S: Plan) => void)[]) => putBackSay(run(after(...e), locks));
    expect(say(['owner'], own, name)).toBe('Owner is locked on this plan: only its managers can change it, so that change was put back.');
    expect(say(['owner', 'status'], own, done, name)).toBe('Status and Owner are locked on this plan: only its managers can change them, so those 2 changes were put back.');
    expect(say(['owner', 'status'], own, done)).toBe('Status and Owner are locked on this plan: only its managers can change them, so all your unsaved changes were put back.');
    expect(say(['status'], done, S => { item(S, 't1').doneOn = '2030-01-08' }, name)).toBe('Status is locked on this plan: only its managers can change it, so that change was put back, with 1 later change that builds on it.');
  });
});

// Random edits against the rule: what is left is the kept edits, done again on the plan as last saved.
describe('withoutLocked on random edits', () => {
  type Op = (S: Plan) => void;
  const rnd = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
  const base = norm({ title: 'P', releases: ['r1', 'r2', 'r3'].map(id => ({ id, name: id + ' name' })), prio: ['t3', 't1'], decisions: [{ id: 'd1', title: 'D', items: ['t1', 't2'] }],
    items: [{ id: 'o1', type: 'obj', name: 'O' }, ...['f1', 'f2', 'f3'].map(id => ({ id, type: 'feat', parent: 'o1', name: id + ' name' })),
      ...[1, 2, 3, 4, 5, 6].map(n => ({ id: 't' + n, type: 'task', parent: 'f' + (n % 3 + 1), name: 'T' + n, owner: n % 2 ? 'Jo' : '', rel: n % 2 ? 'r' + (n % 3 + 1) : '', deps: n > 3 ? [{ id: 't' + (n - 3) }] : [] }))] })!;
  const drop = (S: Plan, ids: Set<string>) => {
    S.items = S.items.filter(i => !ids.has(i.id)); S.prio = S.prio.filter(x => !ids.has(x));
    for (const i of S.items) i.deps = i.deps.filter(l => !ids.has(l.id));
    for (const d of S.decisions ?? []) d.items = d.items.filter(x => !ids.has(x));
  };
  /** One edit as the page makes it, with its picks made, so it can be done again. */
  function op(S: Plan, r: () => number, n: number): Op {
    const one = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)]!, of = (t: string) => S.items.filter(i => i.type === t).map(i => i.id), it = one(of('task')), other = one(of('task')), f = one(of('feat')), rel = one(S.releases.map(x => x.id));
    const on = (id: string, fn: (i: Item) => void): Op => P => { const i = P.items.find(x => x.id === id); if (i) fn(i) };
    return one<Op>([
      on(it, i => { i.name = 'N' + n }), on(it, i => { i.owner = 'W' + n }), on(it, i => { i.status = 'done'; i.doneOn = '2030-01-07' }), on(it, i => { i.doneOn = `2030-02-${10 + n}` }),
      on(it, i => { i.rel = rel ?? '' }), on(it, i => { i.parent = f }), on(it, i => { if (it !== other && !i.deps.some(l => l.id === other)) i.deps.push({ id: other, type: 'FS', lag: 0, st: 'auto', note: '' }) }),
      P => { P.title = 'Title ' + n }, P => { const x = P.releases.find(y => y.id === rel); if (x) x.name = 'Rel ' + n },
      P => { P.releases = P.releases.filter(x => x.id !== rel); for (const i of P.items) if (i.rel === rel) i.rel = '' },
      P => { P.releases.push({ id: 'r' + (n + 10), name: 'New', target: '', status: 'planned', notes: '', due: '', gate: null }) },
      P => { P.items.push({ ...structuredClone(base.items.find(i => i.id === 't1')!), id: 't' + (n + 10), parent: f, owner: n % 2 ? 'Zed' : '', rel: '', deps: [] }) },
      P => { P.items.push({ ...structuredClone(base.items.find(i => i.id === 'f1')!), id: 'f' + (n + 10), name: 'F' + n, owner: n % 2 ? 'Zed' : '' }) },
      P => drop(P, new Set([it])), P => drop(P, new Set([f, ...P.items.filter(i => i.parent === f).map(i => i.id)])),
    ]);
  }
  // Entries in any order: an addition's place depends on what is around it.
  const plain = (S: Plan) => { const by = <T extends { id: string }>(l: readonly T[]) => [...l].sort((a, b) => a.id < b.id ? -1 : 1); return { ...S, items: by(S.items.map(i => ({ ...i, deps: by(i.deps) }))), releases: by(S.releases) } };

  test('what is left is allowed, holds together, and is just the kept edits', () => {
    let some = 0, all = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const r = rnd(seed), locks = ['status', 'owner', 'release', 'links', 'structure'].filter(() => r() < 0.3), steps = [base], ops: Op[] = [];
      for (let n = 0; n < 7; n++) {
        const S = structuredClone(steps.at(-1)!);
        if (!S.items.some(i => i.type === 'task') || !S.items.some(i => i.type === 'feat')) break;
        const o = op(S, r, n); o(S);
        if (JSON.stringify(S) !== JSON.stringify(steps.at(-1))) { steps.push(S); ops.push(o) }
      }
      const got = run(steps, locks), S = got.S, ids = new Set(S.items.map(i => i.id)), rels = new Set(S.releases.map(x => x.id));
      const want = structuredClone(base); ops.forEach((o, n) => { if (!got.back.includes(n + 1)) o(want) });
      const at = `seed ${seed}, locks ${locks.join()}, put back ${got.back.join()}`;
      expect([at, plain(S)]).toEqual([at, plain(norm(want)!)]);
      expect([at, lockedChange(base, S, locks)]).toEqual([at, null]);
      expect([at, S.items.filter(i => (i.parent && !ids.has(i.parent)) || (i.rel && !rels.has(i.rel)) || i.deps.some(l => !ids.has(l.id))).map(i => i.id)]).toEqual([at, []]);
      // What was there keeps its order.
      const was = base.items.map(i => i.id).filter(id => ids.has(id)); expect([at, S.items.map(i => i.id).filter(id => was.includes(id))]).toEqual([at, was]);
      // Someone else's edits, locked fields included, saved in between: Keep mine still has a plan it may save.
      let theirs = structuredClone(base);
      for (let n = 20; n < 24 && theirs.items.some(i => i.type === 'task') && theirs.items.some(i => i.type === 'feat'); n++) op(theirs, r, n)(theirs);
      theirs = norm(theirs)!;
      const K = takeLocked(S, theirs, locks)!; expect([at, K && lockedChange(theirs, K, locks)]).toEqual([at, null]);
      const kid = new Set(K.items.map(i => i.id)), krel = new Set(K.releases.map(x => x.id));
      expect([at, K.items.filter(i => (i.parent && !kid.has(i.parent)) || (i.rel && !krel.has(i.rel)) || i.deps.some(l => !kid.has(l.id))).map(i => i.id)]).toEqual([at, []]);
      expect([at, K.items.filter(i => S.items.some(m => m.id === i.id && m.name !== i.name)).map(i => i.id)]).toEqual([at, []]);
      if (got.all) all++; else if (got.back.length) some++;
    }
    // Most refused saves keep something.
    expect(some).toBeGreaterThan(all);
  }, 30000);
});
