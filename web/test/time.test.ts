// Time tracking (#401): hours on tasks, kept by norm(), worked-out remaining time and rollups.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { planCalc, tasksUnder } from '../src/model/compute';
import { leftOf, parseHrs, rollup, sumTxt, timeSum } from '../src/model/time';
import type { Item } from '../src/model/types';

const S = norm({ releases: [{ id: 'r', name: 'R1' }], items: [
  { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F', rel: 'r', est: 9 }, { id: 'a', type: 'task', parent: 'f', name: 'A', est: 10, logged: 4 },
  { id: 'b', type: 'task', parent: 'f', name: 'B', est: 6, logged: 1, left: 8 }, { id: 'c', type: 'task', parent: 'f', name: 'C', status: 'done', est: 3, logged: 5 },
  { id: 'd', type: 'task', parent: 'f', name: 'D' }, { id: 'e', type: 'task', parent: 'f', name: 'E', est: -1, logged: 'x', left: 1e9 }] })!;
const it = (id: string) => S.items.find(i => i.id === id)!;

describe('time tracking', () => {
  test('norm keeps valid hours on tasks only; old plans have none', () => {
    expect([it('a').est, it('a').logged, it('a').left]).toEqual([10, 4, undefined]);
    expect(['est', 'logged', 'left'].some(k => k in it('e'))).toBe(false);
    expect('est' in it('f')).toBe(false);
    expect(norm({ items: [{ id: 't', type: 'task', est: 1.23456 }] })!.items[0]!.est).toBe(1.23);
  });
  test('remaining: as set, else estimate less logged, never below 0, none once done', () => {
    expect([leftOf(it('a')), leftOf(it('b')), leftOf(it('c')), leftOf(it('d'))]).toEqual([6, 8, 0, undefined]);
    expect(leftOf({ ...it('a'), logged: 15 } as Item)).toBe(0);
  });
  test('a feature and its release roll up their tasks', () => {
    const C = planCalc(S), f = timeSum(tasksUnder(C, it('f'))), r = timeSum(C.rel[0]!.ts);
    expect(f).toEqual({ est: 19, logged: 10, left: 14, n: 3 });
    expect(r).toEqual(f);
    expect(rollup(C, it('f'))).toEqual(f); expect(rollup(C, it('f'))).toBe(rollup(C, it('f')));
    expect(rollup(C, it('o'))).toEqual(f);
    expect(sumTxt(f)).toBe('19h estimated, 10h logged, 14h remaining');
    expect(sumTxt(timeSum([it('d')]))).toBe('');
  });
  test('typed hours', () => {
    expect(['6', ' 1.5h ', '2 hours', '', '-1', 'abc', '1e9', '0x10', '1e2', ' .5', '5.'].map(parseHrs)).toEqual([6, 1.5, 2, '', null, null, null, null, null, null, null]);
  });
});
