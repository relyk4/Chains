// The Backlog view (#377): which tasks it lists, its sections, and where a move puts a task (model/backlog.ts).
import { describe, expect, test } from 'bun:test';
import { backlogPlace, backlogSame, backlogSections, backlogTasks, rankPlace, UNPLANNED } from '../src/model/backlog';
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
    expect(T.prio).toEqual(['c', 'a', 'e']);
  });
  test('to a section\'s end: only the moved task is ranked, after the section\'s last ranked one', () => {
    const S = place('e', 'S1', null);
    expect(S.items.find(i => i.id === 'e')!.sprint).toBe('S1');
    expect(S.prio).toEqual(['c', 'a', 'e']);
    expect(place('b', 'Old', null).prio).toEqual(['c', 'a', 'b']);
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
  test('ranks the tasks above the drop too, so it lands where dropped; at the end only it, after the last ranked', () => {
    const S = plan(), c = C(S);
    rankPlace(S, c, ['c', 'a', 'b'], 'e', 'b');
    expect(S.prio).toEqual(['c', 'a', 'e']);
    const T = plan();
    rankPlace(T, C(T), ['c', 'a', 'b'], 'e', null);
    expect(T.prio).toEqual(['c', 'a', 'e']);
    const U = plan();
    rankPlace(U, C(U), ['c', 'a'], 'b', 'c');
    expect(U.prio).toEqual(['b', 'c', 'a']);
  });
});
