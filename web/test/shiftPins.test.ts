// Moving a feature's tasks together (#565): each lands d steps on, unless its links stop it.
import { expect, test } from 'bun:test';
import { compute } from '../src/model/compute';
import { link, mk, norm } from '../src/model/core';
import { shiftPins } from '../src/model/items';
import type { Item, Plan } from '../src/model/types';

const task = (id: string, deps: string[] = [], x: Partial<Item> = {}) => ({ ...mk(id, 'task', 'f', id), deps: deps.map(d => link(d, 'FS')), ...x });
const plan = (...ts: Item[]) => norm({ items: [mk('o', 'obj', null, 'O'), mk('f', 'feat', 'o', 'F'), mk('g', 'feat', 'o', 'G'), ...ts] } as unknown as Plan)!;
const steps = (S: Plan, d: number, ids: string[]) => {
  const C = compute(S), to = shiftPins(S, C, ids, d);
  const A = compute({ ...S, items: S.items.map(n => to.has(n.id) ? { ...n, earliest: to.get(n.id)!.pin } : n) });
  return { got: ids.map(id => A.step[id]), pins: ids.map(id => to.get(id)!.pin) };
};
test('a chain moves later together, pinning only the task at its head', () => {
  const S = plan(task('a'), task('b', ['a']), task('c', ['b']));
  expect(steps(S, 1, ['a', 'b', 'c'])).toEqual({ got: [2, 3, 4], pins: [2, null, null] });
});
test('a pinned chain moves earlier together', () => {
  const S = plan(task('a', [], { earliest: 3 }), task('b', ['a']), task('c', [], { earliest: 5 }));
  expect(steps(S, -1, ['a', 'b', 'c'])).toEqual({ got: [2, 3, 4], pins: [2, null, 4] });
});
test('a task that waits on something outside the group stops at its earliest step', () => {
  const S = plan({ ...task('x', [], { earliest: 2 }), parent: 'g' }, task('a', ['x']), task('b', [], { earliest: 5 }));
  expect(steps(S, -1, ['a', 'b']).got).toEqual([3, 4]);
});
test('tasks linked start to start at the same step move together', () => {
  const S = plan(task('a', [], { earliest: 3 }), { ...task('b'), deps: [link('a', 'SS')] });
  expect(steps(S, -1, ['b', 'a']).got).toEqual([2, 2]);
});
