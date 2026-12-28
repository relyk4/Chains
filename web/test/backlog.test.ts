// The Backlog view (#377): which tasks it lists, its sections, and where a move puts a task (model/backlog.ts).
import { describe, expect, test } from 'bun:test';
import { backlogAdd, backlogPlace, backlogSame, backlogSections, backlogTasks, rankPlace, UNPLANNED } from '../src/model/backlog';
import { recalc } from '../src/model/compute';
import { norm } from '../src/model/core';
import type { Plan, ViewCtx } from '../src/model/types';

const V: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'backlog', relHide: null, relPage: null };
const it = (id: string, o: Record<string, unknown> = {}) => ({ id, type: 'task', parent: 'f', name: id, ...o });
const plan = () => norm({ prio: ['c', 'a'], items: [
  { id: 'o', type: 'obj', parent: null, name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F' },
  it('a', { sprint: 'S1', sp: 3 }), it('b', { sp: 2 }), it('c', { sprint: 'S1', sp: 5 }), it('d', { status: 'done' }), it('e', { sprint: 'Old' }),
] })!;
const C = (S: Plan) => recalc(S, V).C;
const ids = (xs: { id: string }[]) => xs.map(x => x.id);

describe('backlogTasks', () => {
  test('unfinished tasks, ranked first by rank, then plan order', () => {
    expect(ids(backlogTasks(C(plan())))).toEqual(['c', 'a', 'b', 'e']);
  });
});

describe('backlogSections', () => {
  test('upcoming sprints (empty ones too), then other sprints tasks name, then Unplanned; SP held to capacity', () => {
    const s = backlogSections(backlogTasks(C(plan())), { upcoming: ['S1', 'S2'], avail: { S1: 6 } });
    expect(s.map(x => [x.sprint, ids(x.tasks), x.sp, x.cap])).toEqual([['S1', ['c', 'a'], 8, 6], ['S2', [], 0, null], ['Old', ['e'], 0, null], [UNPLANNED, ['b'], 2, null]]);
  });
  test('without a Calendar: the sprints tasks name, then Unplanned', () => {
    expect(backlogSections(backlogTasks(C(plan())), null).map(x => x.sprint)).toEqual(['S1', 'Old', UNPLANNED]);
  });
});

describe('the current sprint (#742)', () => {
  const S = norm({ prio: ['d'], items: [
    { id: 'o', type: 'obj', parent: null, name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F' },
    it('a', { sprint: 'S1', sp: 3 }), it('b', { sprint: 'S1', sp: 2, status: 'doing' }), it('c', { sprint: 'S1', sp: 5, status: 'blocked' }),
    it('d', { sprint: 'S1', sp: 8, status: 'done' }), it('e', { sprint: 'S1' }), it('g', { sprint: 'S2', sp: 1, status: 'done' }), it('h', { status: 'done' }),
  ] })!, c = C(S);
  test('its done tasks are listed, those of other sprints and of none are not', () => {
    expect(ids(backlogTasks(c, 'S1'))).toEqual(['d', 'a', 'b', 'c', 'e']);
    expect(ids(backlogTasks(c, null))).toEqual(['a', 'b', 'c', 'e']);
  });
  test('points by status, blocked within in progress, and how many are not estimated', () => {
    const s = backlogSections(backlogTasks(c, 'S1'), { upcoming: ['S1', 'S2'], avail: {} });
    expect(s[0]).toMatchObject({ sp: 18, by: { todo: 3, doing: 7, blocked: 5, done: 8 }, unest: 1 });
    expect(s[1]).toMatchObject({ sp: 0, unest: 0, tasks: [] });
  });
});

describe('sections under a filter (#744)', () => {
  const s = () => backlogSections(backlogTasks(C(plan()), null, true), { upcoming: ['S1', 'S2'], avail: { S1: 6 } }, new Set(['a']));
  test('show the filter\'s tasks but keep the whole sprint\'s points, so it still reads over capacity', () => {
    expect(s().map(x => [x.sprint, ids(x.tasks), x.n, x.shownSp, x.sp])).toEqual([['S1', ['a'], 2, 3, 8], ['S2', [], 0, 0, 0], ['Old', [], 1, 0, 0], [UNPLANNED, [], 1, 0, 2]]);
    expect(s()[0]!.sp > s()[0]!.cap!).toBe(true);
  });
});

describe('backlogAdd', () => {
  const add = (to: string) => { const S = plan(), c = C(S), n = norm({ items: [it('n')] })!.items[0]!; n.parent = 'f'; backlogAdd(S, c, backlogTasks(c), n, to); return S };
  test('a new task joins the section, ranked last in it', () => {
    const S = add('S1');
    expect(S.items.find(i => i.id === 'n')!.sprint).toBe('S1');
    expect(S.prio).toEqual(['c', 'a', 'n']);
    expect(ids(backlogSections(backlogTasks(C(S)), null)[0]!.tasks)).toEqual(['c', 'a', 'n']);
  });
  test('last below tasks nobody ranked, and below those a filter hides', () => {
    const S = norm({ prio: ['a'], items: [{ id: 'o', type: 'obj', parent: null, name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F' }, it('a', { sprint: 'S1', owner: 'Jo' }), it('b', { sprint: 'S1' }), it('c', { sprint: 'S1' })] })!;
    const c = recalc(S, { ...V, flt: { hide: [], compact: true, owners: ['Jo'] } }).C, n = norm({ items: [it('n')] })!.items[0]!; n.parent = 'f';
    expect(ids(backlogTasks(c))).toEqual(['a']);
    backlogAdd(S, c, backlogTasks(c, null, true), n, 'S1');
    expect(ids(backlogTasks(C(S)))).toEqual(['a', 'b', 'c', 'n']);
  });
  test('in the Backlog it has no sprint', () => { expect(add(UNPLANNED).items.find(i => i.id === 'n')!.sprint).toBeUndefined() });
});

describe('backlogPlace', () => {
  const place = (id: string, to: string, before: string | null) => { const S = plan(), c = C(S); backlogPlace(S, c, backlogTasks(c), id, to, before); return S };
  test('within a section: reranks', () => {
    expect(place('a', 'S1', 'c').prio).toEqual(['a', 'c']);
    expect(place('c', 'S1', null).prio).toEqual(['a', 'c']);
  });
  test('across sections: sets the sprint, and ranks the tasks above it so it lands where dropped', () => {
    const S = place('b', 'S1', 'a');
    expect(S.items.find(i => i.id === 'b')!.sprint).toBe('S1');
    expect(S.prio).toEqual(['c', 'b', 'a']);
    const T = place('e', UNPLANNED, null);
    expect(T.items.find(i => i.id === 'e')!.sprint).toBeUndefined();
    expect(T.prio).toEqual(['c', 'a', 'b', 'e']);
  });
  test('to a section\'s end: last in it, after its ranked tasks and its unranked ones', () => {
    const S = place('e', 'S1', null);
    expect(S.items.find(i => i.id === 'e')!.sprint).toBe('S1');
    expect(S.prio).toEqual(['c', 'a', 'e']);
    expect(place('b', 'Old', null).prio).toEqual(['c', 'a', 'e', 'b']);
  });
  test('a drop where it already is changes nothing', () => {
    const list = backlogTasks(C(plan()));
    expect(backlogSame(list, 'c', 'S1', 'a')).toBe(true);
    expect(backlogSame(list, 'a', 'S1', null)).toBe(true);
    expect(backlogSame(list, 'a', 'S1', 'c')).toBe(false);
    expect(backlogSame(list, 'b', 'S1', null)).toBe(false);
  });
  test('to the top of a section with no ranked tasks: ranked last of all', () => {
    expect(place('a', UNPLANNED, 'b').prio).toEqual(['c', 'a']);
  });
});

describe('rankPlace', () => {
  test('ranks the tasks above the drop too, so it lands where dropped, at the end too', () => {
    const S = plan(), c = C(S);
    rankPlace(S, c, ['c', 'a', 'b'], 'e', 'b');
    expect(S.prio).toEqual(['c', 'a', 'e']);
    const T = plan();
    rankPlace(T, C(T), ['c', 'a', 'b'], 'e', null);
    expect(T.prio).toEqual(['c', 'a', 'b', 'e']);
    const U = plan();
    rankPlace(U, C(U), ['c', 'a'], 'b', 'c');
    expect(U.prio).toEqual(['b', 'c', 'a']);
  });
});
