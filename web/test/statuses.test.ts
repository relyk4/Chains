// Custom statuses per plan (#389): the stored list, a task's status within its category, the Board, filters, import.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { ALL, boardLanes, boardTasks, colCounts } from '../src/model/board';
import { DEF_ST, normStatuses, putSt, setStatuses, statuses, stOf, type PStatus } from '../src/model/statuses';
import { syncPending } from '../src/model/sync';
import { csv } from '../src/model/export';
import { buildImport, impApply } from '../src/model/import';
import type { Flt, ViewCtx } from '../src/model/types';

const V = (flt: Partial<Flt> = {}): ViewCtx => ({ sel: null, selRel: null, focus: null, flt: { hide: [], compact: true, ...flt }, view: 'board', relHide: null, relPage: null });
const OWN: PStatus[] = [{ id: 'todo', name: 'Backlog', cat: 'todo' }, { id: 'doing', name: 'Doing', cat: 'doing' }, { id: 'rev', name: 'In review', cat: 'doing' }, { id: 'blocked', name: 'Blocked', cat: 'blocked' }, { id: 'done', name: 'Done', cat: 'done' }];
const S = () => norm({ title: 'P', statuses: OWN, items: [
  { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
  { id: 'a', type: 'task', name: 'A', parent: 'f', status: 'doing', st: 'rev' },
  { id: 'b', type: 'task', name: 'B', parent: 'f', status: 'doing' },
  { id: 'c', type: 'task', name: 'C', parent: 'f', status: 'done', st: 'rev' },
] })!;

describe('custom statuses', () => {
  test('an old plan has the four defaults and stores nothing; the defaults themselves store nothing', () => {
    const P = norm({ items: [{ id: 't', type: 'task', name: 'T', status: 'doing', st: 'x' }] })!;
    expect(P.statuses).toBeUndefined();
    expect(statuses(P)).toBe(DEF_ST);
    expect('st' in P.items[0]!).toBe(false);
    expect(normStatuses(DEF_ST, String)).toBeUndefined();
  });
  test('norm drops bad and duplicate entries and adds a missing category back', () => {
    const L = normStatuses([{ id: 'a', name: 'Open', cat: 'todo' }, { id: 'b', name: ' open ', cat: 'doing' }, { id: 'c', name: '', cat: 'done' }, { id: 'd', name: 'Bad', cat: 'nope' }], String)!;
    expect(L.map(s => [s.name, s.cat])).toEqual([['Open', 'todo'], ['In progress', 'doing'], ['Blocked', 'blocked'], ['Done', 'done']]);
  });
  test('a task keeps st only inside its category, and the first of a category is stored as nothing', () => {
    const P = S(), it = (id: string) => P.items.find(i => i.id === id)!, L = statuses(P);
    expect([it('a').st, stOf(L, it('a')).name, stOf(L, it('b')).name, 'st' in it('c')]).toEqual(['rev', 'In review', 'Doing', false]);
    expect(putSt(L, it('a'), 'doing')).toBe('doing');
    expect('st' in it('a')).toBe(false);
    putSt(L, it('b'), 'rev');
    expect([it('b').status, it('b').st]).toEqual(['doing', 'rev']);
  });
  test('the Board has a column per status in their order, and the filter takes them', () => {
    const P = S(), L = statuses(P), { C } = recalc(P, V()), lanes = boardLanes(C, boardTasks(C, ALL), 'none', L);
    expect(colCounts(lanes, L)).toEqual({ todo: 0, doing: 1, rev: 1, blocked: 0, done: 1 });
    const F = recalc(P, V({ sts: ['rev'] })).C;
    expect(F.order.filter(t => F.fs!.has(t.id)).map(t => t.id)).toEqual(['a']);
  });
  test('the CSV says the status by name', () => {
    const P = S(), { C } = recalc(P, V());
    expect(csv(P, C).split('\n').find(l => l.includes(',A,'))).toContain(',In review,');
  });
  test('import picks the status whose name the row gives, within the category it maps to', () => {
    const P = S(), b = buildImport({ m: { name: 0, status: 1, key: 2 }, head: ['Summary', 'Status', 'Issue key'], rows: [['N', 'In Review', 'K-1'], ['M', 'In Progress', 'K-2']], place: { obj: { name: 'O' }, feat: { name: 'F' } } });
    impApply(P, b);
    const k = (x: string) => P.items.find(i => i.key === x)!;
    expect([k('K-1').status, k('K-1').st, k('K-2').status, 'st' in k('K-2')]).toEqual(['doing', 'rev', 'doing', false]);
  });
  test('reordering moves no task; a changed category takes its tasks; a removed status\'s go to their category\'s first', () => {
    const P = S(), it = (id: string) => P.items.find(i => i.id === id)!, by = (id: string) => OWN.find(s => s.id === id)!;
    setStatuses(P, [by('todo'), by('rev'), by('doing'), by('blocked'), by('done')]);
    expect([stOf(statuses(P), it('a')).name, stOf(statuses(P), it('b')).name]).toEqual(['In review', 'Doing']);
    setStatuses(P, [by('todo'), { ...by('rev'), cat: 'blocked' }, by('doing'), by('blocked'), by('done')]);
    expect([it('a').status, stOf(statuses(P), it('a')).name]).toEqual(['blocked', 'In review']);
    setStatuses(P, [by('todo'), by('doing'), by('blocked'), by('done')]);
    expect([it('a').status, 'st' in it('a')]).toEqual(['blocked', false]);
  });
  test('Send flags a status change by name only when Jira\'s status is another of the plan\'s', () => {
    const P = S(); P.items.find(i => i.id === 'a')!.key = 'K-1';
    const rec = (status: string) => ({ key: 'K-1', title: 'A', type: 'Story', status, status_category: 'doing', assignee: '', due: '', start: '', done: '', parent_key: '', blocks: [], labels: [], release: '' });
    expect(syncPending(P, { records: [rec('Doing')] }, false).changes[0]).toMatchObject({ status: 'doing', status_name: 'In review' });
    expect(syncPending(P, { records: [rec('Code review')] }, false).changes).toEqual([]);
  });
});
