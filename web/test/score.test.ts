// Prioritisation scores (#388): the stored setting, each model's formula, and Rank by score (model/score.ts).
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { allCols, gcol } from '../src/model/gridCols';
import { rankByScore, scoreOf, scoreStart } from '../src/model/score';
import type { Plan } from '../src/model/types';

const fields = [{ id: 'r', name: 'Reach', type: 'number' }, { id: 'i', name: 'impact', type: 'number' }, { id: 'c', name: 'Confidence', type: 'number' }, { id: 't', name: 'Notes', type: 'text' }];
const task = (id: string, custom: Record<string, number>, o: Record<string, unknown> = {}) => ({ id, type: 'task', parent: 'f', name: id, custom, ...o });
const plan = (score: unknown, prio: string[] = ['b', 'a']) => norm({ fields, score, prio, items: [
  { id: 'o', type: 'obj', parent: null, name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F' },
  task('a', { r: 100, i: 2, c: 50 }, { sp: 5 }), task('b', { r: 10, i: 1, c: 100 }, { sp: 2 }), task('c', { r: 1000, i: 3, c: 80 }, { sp: 0 }),
  task('d', { r: 1000, i: 3, c: 100 }, { sp: 1, status: 'done' }), task('e', {}),
] })!;
const S = plan({ model: 'rice', f: { reach: 'r', impact: 'i', confidence: 'c', effort: 'sp' } });
const sc = (P: Plan, id: string) => scoreOf(P, P.items.find(i => i.id === id)!);

describe('normScore', () => {
  test('no model or an unknown one: none, and old plans unchanged', () => {
    expect(plan(undefined).score).toBeUndefined();
    expect(plan({ model: 'moscow' }).score).toBeUndefined();
  });
  test('sources only for number fields the plan has, or story points', () => {
    expect(plan({ model: 'rice', f: { reach: 'r', impact: 't', confidence: 'gone', effort: 'sp', junk: 'r' } }).score).toEqual({ model: 'rice', f: { reach: 'r', effort: 'sp' } });
    expect(plan({ model: 'custom', w: { r: 2, i: 0, t: 3, c: 'x' } }).score).toEqual({ model: 'custom', w: { r: 2 } });
  });
});

describe('scoreOf', () => {
  test('RICE: reach × impact × confidence % ÷ effort; null with a factor unset or no effort', () => {
    expect(sc(S, 'a')).toBe(20);
    expect(sc(S, 'b')).toBe(5);
    expect(sc(S, 'c')).toBeNull();
    expect(sc(S, 'e')).toBeNull();
  });
  test('WSJF: (value + time + risk) ÷ size', () => {
    const W = plan({ model: 'wsjf', f: { value: 'r', time: 'i', risk: 'c', size: 'sp' } });
    expect(sc(W, 'b')).toBe(55.5);
  });
  test('weighted: the sum over the weighted fields with a value', () => {
    const W = plan({ model: 'custom', w: { i: 2, c: -0.5 } });
    expect(sc(W, 'a')).toBe(-21);
    expect(sc(W, 'e')).toBeNull();
  });
});

test('scoreStart matches factors to fields by name, effort to story points', () => {
  expect(scoreStart(S, 'rice')).toEqual({ model: 'rice', f: { reach: 'r', impact: 'i', confidence: 'c', effort: 'sp' } });
  expect(scoreStart(S, 'wsjf')).toEqual({ model: 'wsjf', f: { size: 'sp' } });
});

test('rankByScore: unfinished scored tasks highest first, then the rest of the list as it was', () => {
  expect(rankByScore(plan({ model: 'rice', f: { reach: 'r', impact: 'i', confidence: 'c', effort: 'sp' } }, ['e', 'b', 'd']), {})).toEqual(['a', 'b', 'e', 'd']);
});

test('the Grid offers a Score column only with a model', () => {
  expect(gcol(S, 'score')?.l).toBe('Score');
  expect(gcol(plan(undefined), 'score')).toBeUndefined();
  expect(allCols(plan(undefined)).some(c => c.k === 'score')).toBe(false);
});
