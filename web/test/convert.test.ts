// Changing an item's type (#565, decision 254): what goes is said, what stays is kept, and the plan stays whole. Also copying one, and
// moving a row past the end of its group.
import { expect, test } from 'bun:test';
import { compute } from '../src/model/compute';
import { convertPlan, duplicate } from '../src/model/convert';
import { link, mk, norm } from '../src/model/core';
import { placeItem, stepOut } from '../src/model/items';
import { syncApply, type SyncRec } from '../src/model/sync';
import type { Item, ItemType, Plan } from '../src/model/types';

const it = (id: string, type: ItemType, parent: string | null, x: Partial<Item> = {}): Item => ({ ...mk(id, type, parent, id), ...x });
const base = (more: Item[] = [], x: Record<string, Partial<Item>> = {}) => norm({ releases: [{ id: 'r', name: 'R' }], prio: ['a'], items: [
  it('o', 'obj', null), it('f', 'feat', 'o'), it('a', 'task', 'f'), it('b', 'task', 'f', { deps: [link('a', 'FS')] }), it('g', 'feat', 'o'), it('c', 'task', 'g'), it('p', 'obj', null), ...more,
].map(n => ({ ...n, ...x[n.id] })) } as unknown as Plan)!;
const conv = (S: Plan, id: string, to: ItemType) => { const C = compute(S), c = convertPlan(S, C, id, to); if ('no' in c) throw new Error(c.no); c.run(S, C); return c };
/** The same plan linked to a tracker, and a pull into it. */
const synced = (more: Item[] = [], x: Record<string, Partial<Item>> = {}) => ({ ...base(more, x), sync: { int: 'jira', scope: 'project = T' } });
const rec = (key: string, title: string, type: string, x: Partial<SyncRec> = {}): SyncRec => ({ key, title, type, status: '', status_category: 'todo', assignee: 'New', due: '', ...x } as SyncRec);
const pull = (S: Plan, ...records: SyncRec[]) => syncApply(S, { label: 'Jira', owns: ['name', 'owner'], records });
const by = (S: Plan, id: string) => S.items.find(n => n.id === id)!;
/** The plan as stored and loaded again is the same plan: nothing left on an item that its kind has no place for. */
const whole = (S: Plan) => { const back = norm(JSON.parse(JSON.stringify(S)))!; expect(back.items).toEqual(S.items); return back };

test('a task made a milestone says every value it loses, and keeps the rest', () => {
  const S = base([], { a: { status: 'doing', startBy: '2030-01-02', due: '2030-01-09', startedOn: '2030-01-03', sp: 3, est: 8, owner: 'Jo', key: 'K-1', rel: 'r', notes: 'n', blocker: 'Vendor' } });
  const c = conv(S, 'a', 'ms'), a = by(S, 'a');
  expect(c.lost.length).toBe(7);
  for (const w of ['status (In progress)', 'Target start Jan 2', 'Actual start Jan 3', '3 story points', 'Estimate 8h', 'Priority 1', 'Vendor']) expect(c.lost.join('|')).toContain(w);
  expect([a.type, a.parent, a.status, a.due, a.owner, a.key, a.rel, a.notes, a.startBy, a.startedOn, a.sp, a.est, S.prio.includes('a')]).toEqual(['ms', 'f', 'todo', '2030-01-09', 'Jo', 'K-1', 'r', 'n', '', '', undefined, undefined, false]);
  expect(by(S, 'b').deps.map(l => l.id)).toEqual(['a']);
  whole(S);
});
test('Done, Reached and Delivered carry over, and an external\'s ticket is the item\'s', () => {
  const S = base([], { a: { status: 'done', doneOn: '2030-01-09', key: 'K-1' } });
  expect(conv(S, 'a', 'ext').lost.filter(l => l.includes('status'))).toEqual([]);
  expect([by(S, 'a').status, by(S, 'a').doneOn, by(S, 'a').ref, by(S, 'a').key]).toEqual(['delivered', '2030-01-09', 'K-1', '']);
  conv(S, 'a', 'task'); expect([by(S, 'a').status, by(S, 'a').doneOn, by(S, 'a').key, by(S, 'a').ref, by(S, 'a').parent]).toEqual(['done', '2030-01-09', 'K-1', '', 'f']);
  whole(S);
});
test('a feature made an objective keeps its tasks, their release and their links in a feature of the same name', () => {
  const S = base([], { f: { rel: 'r', pi: 'PI 1', deps: [link('c', 'FS')] } }), step = compute(S).step['a'];
  const c = conv(S, 'f', 'obj'), C = compute(S), nf = by(S, by(S, 'a').parent!);
  expect(c.lost).toEqual([]);
  expect([by(S, 'f').type, by(S, 'f').parent, nf.type, nf.parent, nf.name, nf.rel, nf.pi, by(S, 'b').parent]).toEqual(['obj', null, 'feat', 'f', 'f', 'r', 'PI 1', nf.id]);
  expect([C.relOf['a'], C.step['a']]).toEqual(['r', step]);
  expect(C.kids['root']!.map(n => n.id)).toEqual(['o', 'f', 'p']);
  whole(S);
});
test('an objective made a feature goes in the objective before it, its features after it', () => {
  const S = base([it('h', 'feat', 'p'), it('d', 'task', 'h')]); conv(S, 'p', 'feat');
  expect(compute(S).kids['o']!.map(n => n.id)).toEqual(['f', 'g', 'p', 'h']); expect(by(S, 'd').parent).toBe('h'); whole(S);
});
test('a task made a feature drops the links from what waited on it, and says which', () => {
  const S = base(), c = conv(S, 'a', 'feat');
  expect(c.lost.find(l => l.includes('waits on it'))).toContain('1.1.2'); expect(by(S, 'b').deps).toEqual([]);
  expect(compute(S).kids['o']!.map(n => n.id)).toEqual(['f', 'a', 'g']); whole(S);
});
test('a kind that can\'t hold what\'s inside it is refused, as is one with nowhere to go or that follows another plan', () => {
  const S = base([it('x', 'ext', null, { xref: { plan: 'q', item: 'i' } })]), C = compute(S), no = (id: string, to: ItemType) => { const c = convertPlan(S, C, id, to); return 'no' in c ? c.no : '' };
  expect(no('f', 'task')).toContain('2 tasks'); expect(no('o', 'ms')).toContain('2 features'); expect(no('x', 'task')).toContain('another plan');
  const T = norm({ items: [it('o', 'obj', null)] } as unknown as Plan)!, c = convertPlan(T, compute(T), 'o', 'feat'); expect('no' in c && c.no).toContain('Add another objective');
});
test('a release is kept: a task\'s from its feature becomes its own, and an item without one stays without', () => {
  for (const to of ['ms', 'ext', 'feat', 'obj'] as const) { const S = base([], { f: { rel: 'r' } }); conv(S, 'a', to); expect(by(S, 'a').rel).toBe('r'); whole(S) }
  const T = base([it('m', 'ms', 'f')], { f: { rel: 'r' } }); conv(T, 'm', 'task'); expect([by(T, 'm').rel, compute(T).relOf['m'] || '']).toEqual(['-', '']); whole(T);
  const U = base([], { f: { rel: 'r' }, a: { rel: '-' } }); conv(U, 'a', 'ms'); expect(by(U, 'a').rel).toBe('');
});
test('a copy of an external that follows another plan doesn\'t take that plan\'s date with it', () => {
  const S = base([it('x', 'ext', null, { due: '2031-07-07', xref: { plan: 'q', item: 'i' } }), it('y', 'ext', null, { due: '2031-07-08' })]);
  const x = by(S, duplicate(S, compute(S), 'x')), y = by(S, duplicate(S, compute(S), 'y')); expect([x.due, x.xref, y.due]).toEqual(['', undefined, '2031-07-08']);
});
test('a pull leaves a ticket the plan has as another type alone, says so, and puts what is new under it where it is', () => {
  for (const to of ['ms', 'ext', 'feat', 'obj'] as const) {
    const S = synced([], { a: { key: 'T-1' } }); conv(S, 'a', to); const was = JSON.stringify(S.items), r = pull(S, rec('T-1', 'Renamed', 'Story'));
    expect(JSON.stringify(S.items)).toBe(was); expect(r.say.join(' ')).toContain('T-1 is in this plan as another type of item');
  }
  const S = synced([], { f: { key: 'E-1' } }); conv(S, 'f', 'obj'); const n = S.items.length; pull(S, rec('E-1', 'Epic', 'Epic'), rec('T-9', 'Fresh', 'Story', { parent_key: 'E-1' }));
  const t = S.items.find(i => i.key === 'T-9')!; expect(S.items.length).toBe(n + 1); expect([by(S, t.parent!).type, by(S, t.parent!).parent]).toEqual(['feat', 'f']); whole(S);
});
test('a feature made an objective hands its ticket to the new feature with its tasks, and the pull carries on there', () => {
  const S = synced([], { f: { key: 'E-1', name: 'Epic', due: '2030-05-01', notes: 'n' }, a: { key: 'T-1' } }), c = conv(S, 'f', 'obj'), n = S.items.length;
  const h = by(S, by(S, 'a').parent!); expect(c.say.join('|')).toContain('takes its ticket E-1'); expect([h.type, h.parent, h.key, h.due, h.notes, by(S, 'f').key, by(S, 'f').due]).toEqual(['feat', 'f', 'E-1', '2030-05-01', 'n', '', '2030-05-01']); whole(S);
  const r = pull(S, rec('E-1', 'Epic', 'Epic'), rec('T-1', 'a', 'Story', { parent_key: 'E-1' }), rec('T-9', 'Fresh', 'Story', { parent_key: 'E-1' }));
  expect([r.taken, S.items.length, S.items.filter(i => i.key === 'E-1').map(i => i.id), S.items.find(i => i.key === 'T-9')!.parent]).toEqual([[], n + 1, [h.id], h.id]); whole(S);
  // Without tasks it keeps the ticket, also from a feature of the epic's name.
  const E = synced([it('e', 'feat', 'o', { key: 'E-2', name: 'Epic' })]); conv(E, 'e', 'obj'); E.items.push(it('e2', 'feat', 'e', { name: 'Epic' }));
  expect(pull(E, rec('E-2', 'Epic', 'Epic')).taken).toEqual(['E-2']); expect(E.items.filter(i => i.key === 'E-2').map(i => i.id)).toEqual(['e']);
});
test('a pull never gives a retyped item\'s ticket to another item of the same name', () => {
  const S = synced([it('a2', 'task', 'f', { name: 'a' })], { a: { key: 'T-1' }, f: { key: 'E-1' } }); conv(S, 'a', 'ms'); whole(S);
  const r = pull(whole(S), rec('E-1', 'f', 'Epic'), rec('T-1', 'a', 'Story', { parent_key: 'E-1' })); expect(r.taken).toEqual(['T-1']);
  pull(S, rec('E-1', 'f', 'Epic'), rec('T-1', 'a', 'Story', { parent_key: 'E-1' })); expect(S.items.filter(i => i.key === 'T-1').map(i => i.id)).toEqual(['a']);
});
test('an external that only names a ticket holds nothing back from a pull', () => {
  const S = synced([it('x', 'ext', null, { ref: 'E-5' })]), n = S.items.length, r = pull(S, rec('E-5', 'Five', 'Epic'), rec('T-51', 'one', 'Story', { parent_key: 'E-5' }), rec('T-52', 'two', 'Story', { parent_key: 'E-5' }));
  const e = S.items.find(i => i.key === 'E-5')!; expect([r.taken, r.homeless, e.type]).toEqual([[], [], 'feat']); expect(['T-51', 'T-52'].map(k => S.items.find(i => i.key === k)!.parent)).toEqual([e.id, e.id]); expect(S.items.length).toBeGreaterThanOrEqual(n + 3);
  conv(S, 'x', 'ms'); const m = S.items.length; pull(S, rec('E-5', 'Five', 'Epic')); expect(S.items.length).toBe(m);
});
test('a milestone made an external keeps its place in the group', () => {
  const S = base([it('m', 'ms', 'f', { after: 'a' })]); conv(S, 'm', 'ext');
  expect([by(S, 'm').type, by(S, 'm').parent, by(S, 'm').after]).toEqual(['ext', 'f', 'a']); whole(S);
});
test('a copied feature brings its tasks, links between them point at the copies, and it is new work', () => {
  const S = base([], { a: { status: 'done', doneOn: '2030-01-02', key: 'K', logged: 3, est: 4 }, b: { deps: [link('a', 'FS'), link('c', 'FS')] } }), id = duplicate(S, compute(S), 'f'), C = compute(S);
  expect(C.kids['o']!.map(n => n.id)).toEqual(['f', id, 'g']);
  const [a2, b2] = C.kids[id]!; expect(a2 && [a2.name, a2.status, a2.doneOn, a2.key, a2.logged, a2.est]).toEqual(['a', 'todo', '', '', undefined, 4]);
  expect(b2!.deps.map(l => l.id)).toEqual([a2!.id, 'c']); expect(by(S, 'a').status).toBe('done'); whole(S);
});
test('past its group\'s end a task goes first in the next feature, or last in the one before', () => {
  const S = base(), C = compute(S), dn = stepOut(C, 'b', 1)!, up = stepOut(C, 'c', -1)!;
  expect([dn, up, stepOut(C, 'a', -1), stepOut(C, 'o', 1)]).toEqual([{ p: 'g', ref: 'c', after: false }, { p: 'f', ref: 'b', after: true }, null, null]);
  placeItem(S, C, 'b', dn.p, dn.ref, dn.after); expect(compute(S).kids['g']!.map(n => n.id)).toEqual(['b', 'c']);
});
