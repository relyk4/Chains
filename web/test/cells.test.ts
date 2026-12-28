// Writing Grid cells from text (#565, model/cells.ts): what a paste, fill or clear puts in, what it refuses and says, and
// that nothing else in the plan changes.
import { expect, test } from 'bun:test';
import { blockText, parseBlock, planBlock, putPlan, toText, type Put } from '../src/model/cells';
import { compute } from '../src/model/compute';
import { link, mk, norm } from '../src/model/core';
import type { Item, ItemType, Plan } from '../src/model/types';
import { cpu } from './cpu';

const it = (id: string, type: ItemType, parent: string | null, x: Partial<Item> = {}): Item => ({ ...mk(id, type, parent, id.toUpperCase()), ...x });
const plan = (items: Item[], x: Partial<Plan> = {}) => norm({ releases: [{ id: 'r1', name: 'Fall' }], items, ...x } as unknown as Plan)!;
const S = () => plan([it('o', 'obj', null), it('f', 'feat', 'o'), it('g', 'feat', 'o'), it('a', 'task', 'f'), it('b', 'task', 'f', { startBy: '2030-01-10', due: '2030-02-10' }), it('c', 'task', 'f'), it('d', 'task', 'f'), it('m', 'ms', null)]);
const put = (id: string, k: string, t: string): Put => ({ id, k, t });
const by = (S: Plan, id: string) => S.items.find(i => i.id === id)!;
const run = (S: Plan, ...cells: Put[]) => { const r = planBlock(S, cells, undefined); return { ...r, S: r.S ?? S } };

test('a block survives the clipboard, with tabs, lines and quotes inside its cells', () => {
  const b = [['a', 'two\nlines', ''], ['tab\there', 'say "hi"', 'x']];
  expect(parseBlock(blockText(b))).toEqual(b); expect(parseBlock('5" pipe\t"open\r\nx\ty\r\n')).toEqual([['5" pipe', '"open'], ['x', 'y']]);
});
test('copied text a spreadsheet would run as a formula is guarded, and pastes back as it was', () => {
  const b = [['=1+1', '-2', '@SUM(A1)', '- a note', '+x']]; expect(blockText(b)).toBe("'=1+1\t-2\t'@SUM(A1)\t- a note\t'+x"); expect(parseBlock(blockText(b))).toEqual(b);
});
test('names go in as the ids they stand for, and read back the same', () => {
  const r = run(S(), put('a', 'status', 'done'), put('a', 'rel', 'fall'), put('a', 'parent', '1.2 G'), put('m', 'status', 'Reached')), a = by(r.S, 'a');
  expect([r.done, r.no, a.status, a.rel, a.parent, by(r.S, 'm').status]).toEqual([4, [], 'done', 'r1', 'g', 'done']);
  const C = compute(S()); expect(['parent', 'kind', 'rel'].map(k => toText(S(), C, C.map['b']!, k))).toEqual(['1.1 F', 'Task', '']);
});
test('cells that need each other go in whichever way round they were pasted', () => {
  const r = run(S(), put('b', 'startBy', '2030-05-01'), put('b', 'due', '2030-06-01'), put('a', 'doneOn', '2020-03-02'), put('a', 'startedOn', '2020-03-01'), put('a', 'status', 'Done')), a = by(r.S, 'a'), b = by(r.S, 'b');
  expect([r.no, r.done]).toEqual([[], 5]); expect([b.startBy, b.due, a.status, a.startedOn, a.doneOn]).toEqual(['2030-05-01', '2030-06-01', 'done', '2020-03-01', '2020-03-02']);
});
test('what can\'t go in is named with why, and the plan passed in is untouched', () => {
  const s = S(), was = JSON.stringify(s), why = (id: string, k: string, t: string) => planBlock(s, [put(id, k, t)], undefined).no[0]?.why ?? '';
  expect(why('a', 'sp', '1.3')).toContain('halves'); expect(why('a', 'due', 'someday')).not.toBe(''); expect(why('b', 'due', '2029-01-01')).toContain('before target start');
  expect(why('a', 'status', 'Nope')).toContain('Nope'); expect(why('a', 'rel', 'Nope')).toContain('Nope'); expect(why('a', 'parent', '1')).toContain("can't go in");
  expect(why('a', 'kind', 'Milestone')).toContain('Type'); expect(why('f', 'status', 'Done')).toContain('worked out'); expect(why('m', 'startBy', '2030-01-01')).not.toBe(''); expect(why('m', 'startBy', '')).toBe('');
  for (const k of ['name', 'status', 'kind', 'parent']) expect(why('a', k, '')).toContain("can't be blank"); expect(why('m', 'parent', '')).toContain("can't be blank");
  expect(why('gone', 'owner', 'x')).toContain('gone'); expect(JSON.stringify(s)).toBe(was);
});
test('a change of capitals only goes in; a list still takes any case', () => {
  const r = run(plan([it('o', 'obj', null), it('f', 'feat', 'o'), it('a', 'task', 'f', { owner: 'Owna', labels: ['api'], status: 'doing' })]), put('a', 'owner', 'OWNA'), put('a', 'name', 'a'), put('a', 'labels', 'API'), put('a', 'status', 'IN PROGRESS')), a = by(r.S, 'a');
  expect([a.owner, a.name, a.labels, a.status, r.done]).toEqual(['OWNA', 'a', ['API'], 'doing', 4]);
});
test('a pasted column of dates is read one way, and month first is said when it could be either', () => {
  const two = (x: string, y: string) => { const r = run(S(), put('a', 'due', x), put('c', 'due', y)); return [by(r.S, 'a').due, by(r.S, 'c').due, r.notes.join(), r.no.length] };
  expect(two('05/02/2030', '13/02/2030')).toEqual(['2030-02-05', '2030-02-13', '', 0]);
  expect(two('05/02/2030', '02/13/2030')).toEqual(['2030-05-02', '2030-02-13', '', 0]);
  expect(two('05/02/2030', '06/02/2030')).toEqual(['2030-05-02', '2030-06-02', '05/02/2030 was read month first, as was the rest of its column.', 0]);
  expect(two('13/02/2030', '02/14/2030')).toEqual(['2030-02-13', '', '', 1]);
});

/** Whether the tasks wait on each other in a circle. */
const loops = (S: Plan) => { const C = compute(S), on = new Set<string>(), ok = new Set<string>(); const go = (id: string): boolean => { if (ok.has(id)) return false; if (on.has(id)) return true; on.add(id); const l = (C.succ[id] ?? []).some(go); on.delete(id); ok.add(id); return l }; return S.items.some(i => go(i.id)) };
test('a pasted link is to the item its code named, though rows moved in the same paste, and never makes a loop', () => {
  // 1.1.4 is D when pasted; once A has moved away, D is 1.1.3.
  const r = run(S(), put('a', 'parent', '1.2 G'), put('b', 'deps', '1.1.4'), put('d', 'deps', '1.1.2'));
  expect(by(r.S, 'a').parent).toBe('g'); expect(by(r.S, 'b').deps.map(l => l.id)).toEqual(['d']); expect(by(r.S, 'd').deps).toEqual([]);
  expect(r.no.map(n => [n.id, n.k])).toEqual([['d', 'deps']]); expect(r.no[0]!.why).toContain('loop'); expect(loops(r.S)).toBe(false);
  // A link refused keeps the ones it had, which the others are checked against.
  const T = S(); by(T, 'c').deps = [link('a', 'FS')]; const t = run(T, put('c', 'deps', '1.1.3'), put('a', 'deps', '1.1.3'));
  expect(t.no.map(n => n.id).sort()).toEqual(['a', 'c']); expect(by(t.S, 'c').deps.map(l => l.id)).toEqual(['a']); expect(loops(t.S)).toBe(false);
  // Moved into a feature that waits on it.
  const U = plan([it('o', 'obj', null), it('f', 'feat', 'o'), it('a', 'task', 'f'), it('g', 'feat', 'o', { deps: [link('a', 'FS')] }), it('b', 'task', 'g')]), u = run(U, put('a', 'parent', '1.2'));
  expect([u.done, by(u.S, 'a').parent]).toEqual([0, 'f']);
  // Only that one is refused, not those moved with it.
  const V = S(); by(V, 'g').deps = [link('a', 'FS')]; const v = run(V, put('a', 'parent', '1.2'), put('b', 'parent', '1.2'), put('c', 'parent', '1.2'));
  expect([v.done, v.no.map(n => n.id), ...['a', 'b', 'c'].map(x => by(v.S, x).parent)]).toEqual([2, ['a'], 'f', 'g', 'g']); expect(loops(v.S)).toBe(false);
});
test('priorities and steps pasted together land as asked', () => {
  const r = run(S(), put('a', 'prio', '2'), put('b', 'prio', '1'), put('c', 'step', '3'), put('d', 'step', '2')), C = compute(r.S);
  expect([r.S.prio, C.step['c'], C.step['d'], r.done]).toEqual([['b', 'a'], 3, 2, 4]);
});
test('500 rows moved in a plan of 1,000 tasks take a moment, not seconds', () => {
  const s = plan([it('o', 'obj', null), it('f', 'feat', 'o'), it('g', 'feat', 'o'), ...Array.from({ length: 1000 }, (_, i) => it('t' + i, 'task', 'f'))]);
  const n0 = cpu(), r = run(s, ...Array.from({ length: 500 }, (_, i) => put('t' + i * 2, 'parent', '1.2 G'))), ms = cpu() - n0;
  expect(r.done).toBe(500); expect(compute(r.S).kids['g']!.map(t => t.id)).toEqual(Array.from({ length: 500 }, (_, i) => 't' + i * 2)); expect(ms).toBeLessThan(2500);
});

// ---------------------------------------------------------------- random pastes
/** Which pasted column may change which stored field. A status stamps its dates; a mark's place is held by the one before it. */
const FROM: Record<string, string[]> = { name: ['name'], owner: ['owner'], ownerId: ['owner'], status: ['status'], st: ['status'], startedOn: ['startedOn', 'status'], doneOn: ['doneOn', 'status'], startBy: ['startBy'], due: ['due'], deps: ['deps'], parent: ['parent'], earliest: ['step'], gate: ['step'], sp: ['sp'], est: ['est'], labels: ['labels'], rel: ['rel'], key: ['key'], ref: ['key'], notes: ['notes'] };
const rand = (seed: number) => () => { seed = seed * 1664525 + 1013904223 >>> 0; return seed / 2 ** 32 };
test('random pastes change only the cells they name, make no loops, and account for every cell', () => {
  const COLS = ['name', 'owner', 'status', 'startBy', 'due', 'startedOn', 'doneOn', 'deps', 'parent', 'step', 'prio', 'sp', 'est', 'labels', 'rel', 'key', 'notes', 'kind'];
  let wrote = 0, refused = 0;
  for (let n = 0; n < 250; n++) {
    const R = rand(n + 1), one = <T,>(xs: readonly T[]) => xs[Math.floor(R() * xs.length)]!, items: Item[] = [];
    for (let o = 0; o < 2; o++) { items.push(it('o' + o, 'obj', null)); for (let f = 0; f < 2; f++) { items.push(it(`f${o}${f}`, 'feat', 'o' + o)); for (let t = 0; t < 3; t++) items.push(it(`t${o}${f}${t}`, 'task', `f${o}${f}`, { owner: one(['', 'Ann', 'Bo']), status: one(['todo', 'doing']), sp: one([1, 2]) })) } }
    items.push(it('m0', 'ms', null), it('x0', 'ext', null, { status: 'pending' }));
    // Links only backwards, so the plan starts without a loop.
    const ts = items.filter(i => i.type === 'task'); ts.forEach((t, i) => { if (i && R() < 0.5) t.deps = [link(ts[Math.floor(R() * i)]!.id, 'FS')] });
    const s = plan(items, { prio: ts.filter(() => R() < 0.4).map(t => t.id) }), C = compute(s), code = () => C.lbl[one(s.items).id]!;
    const cells = new Map<string, Put>();
    for (let i = 0; i < 2 + R() * 14; i++) {
      const k = one(COLS), id = one(s.items).id, day = () => `203${Math.floor(R() * 3)}-0${1 + Math.floor(R() * 9)}-1${Math.floor(R() * 9)}`;
      const t = R() < 0.1 ? '' : k === 'status' ? one(['Done', 'to do', 'In progress', 'Reached', 'Nope']) : k === 'parent' ? code() : k === 'deps' ? one([code(), `${code()} SS+1, ${code()}`]) : ['startBy', 'due', 'startedOn', 'doneOn'].includes(k) ? one([day(), '3/4/2030', '14/4/2030', 'soon']) : ['step', 'prio', 'sp', 'est'].includes(k) ? one(['1', '2', '5', '-1', 'x']) : k === 'rel' ? one(['fall', 'Winter']) : one(['Ann', 'new, words', '=x']);
      cells.set(id + k, put(id, k, t));
    }
    const was = JSON.stringify(s), r = planBlock(s, [...cells.values()], undefined); expect(JSON.stringify(s)).toBe(was);
    wrote += r.done; refused += r.no.length;
    const no = new Set(r.no.map(x => x.id + x.k)), took = (id: string, k: string) => cells.has(id + k) && !no.has(id + k); if (!r.S) continue;
    expect(r.S.items.map(i => i.id).sort()).toEqual(s.items.map(i => i.id).sort());
    for (const b of s.items) {
      const a = by(r.S, b.id) as unknown as Record<string, unknown>, o = b as unknown as Record<string, unknown>;
      for (const f of new Set([...Object.keys(a), ...Object.keys(o)])) if (JSON.stringify(a[f]) !== JSON.stringify(o[f]) && f !== 'collapsed' && f !== 'after' && !(FROM[f] ?? []).some(k => took(b.id, k))) throw new Error(`paste ${n}: ${b.id} ${f} changed from ${JSON.stringify(o[f])} to ${JSON.stringify(a[f])} with no cell that says so`);
    }
    const rest = (p: Plan) => p.prio.filter(id => !took(id, 'prio')); expect(rest(r.S)).toEqual(rest(s)); expect(loops(r.S)).toBe(false);
    // What is applied is what was checked, and it loads again as it is.
    const live = structuredClone(s); putPlan(live, compute(live), r.S); expect(live.items).toEqual(r.S.items); expect(norm(JSON.parse(JSON.stringify(live)))!.items).toEqual(live.items);
  }
  expect(wrote).toBeGreaterThan(300); expect(refused).toBeGreaterThan(300);
}, 60000);
