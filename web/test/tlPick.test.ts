// Connecting tasks from the timeline (#564, model/tlPick.ts): each tick, untick and switch writes the plan's real
// links, and what can't be connected says why.
import { describe, expect, test } from 'bun:test';
import { link, norm } from '../src/model/core';
import { planCalc } from '../src/model/compute';
import { markLocked, markTasks, markWhy, setMark } from '../src/model/tlPick';
import type { Plan } from '../src/model/types';

const plan = (over: Record<string, object> = {}): Plan => norm({ title: 'P', items: [
  { id: 'm', type: 'ms', name: 'M' }, { id: 'x', type: 'ext', name: 'X' }, { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
  ...['a', 'b', 'c'].map(id => ({ id, type: 'task', name: id, parent: 'f' }))].map(i => ({ ...i, ...over[i.id] })) })!;
const deps = (S: Plan, id: string) => S.items.find(i => i.id === id)!.deps;
const at = (S: Plan, id: string) => S.items.find(i => i.id === id)!;

describe('setMark', () => {
  test('a milestone\'s tick adds the task to what it requires, unticking takes only that one off', () => {
    const S = plan({ m: { deps: [link('b')] } });
    setMark(S, at(S, 'm'), 'a', 'FS');
    expect(deps(S, 'm')).toEqual([link('b'), link('a')]);
    expect(deps(S, 'a')).toEqual([]);
    setMark(S, at(S, 'm'), 'b', null);
    expect(deps(S, 'm')).toEqual([link('a')]);
  });
  test('an external\'s tick, Finish, Start and untick write the task\'s own link on it', () => {
    const S = plan(), x = at(S, 'x');
    for (const [type, want] of [['FS', [link('x', 'FS')]], ['FF', [link('x', 'FF')]], ['FS', [link('x', 'FS')]], [null, []]] as const) { setMark(S, x, 'a', type); expect(deps(S, 'a')).toEqual([...want]) }
    expect(deps(S, 'x')).toEqual([]);
  });
  test('switching a link\'s type keeps its blocked state, lag and note', () => {
    const S = plan({ a: { deps: [link('x', 'FS', 2, 'blocked', 'why')] } });
    setMark(S, at(S, 'x'), 'a', 'FF');
    expect(deps(S, 'a')).toEqual([link('x', 'FF', 2, 'blocked', 'why')]);
  });
});

describe('markTasks', () => {
  const why = (S: Plan, m: string, t: string) => { const C = planCalc(S); return markWhy(C, markTasks(C, C.map[m]!)(C.map[t]!)) };
  test('refuses a loop, through other items too, both ways', () => {
    // b waits on a, which waits on the milestone; the external waits on b, which waits on a.
    const S = plan({ a: { deps: [link('m')] }, b: { deps: [link('a')] }, x: { deps: [link('b')] } });
    expect(['a', 'b', 'c'].map(t => why(S, 'm', t))).toEqual(['would create a loop', 'would create a loop', '']);
    expect(['a', 'b', 'c'].map(t => why(S, 'x', t))).toEqual(['would create a loop', 'would create a loop', '']);
  });
  test('a link set on the feature shows on each task, to change there; a task\'s own link comes first', () => {
    const S = plan({ f: { deps: [link('x')] }, b: { deps: [link('x', 'FF')] } }), C = planCalc(S), of = markTasks(C, C.map.x!);
    expect(why(S, 'x', 'a')).toBe('set on feature 1.1');
    expect(of(C.map.b!)).toMatchObject({ via: null, l: { type: 'FF' } });
    expect(why(S, 'x', 'b')).toBe('');
  });
  test('a followed external\'s connections are locked, saying why', () => {
    const S = plan({ x: { xref: { plan: 'p2', item: 't' } } });
    expect(markLocked(at(S, 'x'))).toContain('Follows an item in another plan');
    expect(markLocked(at(S, 'm'))).toBe('');
  });
});
