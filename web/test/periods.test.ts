// Objectives' periods (#370): the periods at each level, the current one and an objective's status.
import { describe, expect, test } from 'bun:test';
import { bvState, currentPeriod, periodsFor } from '../src/model/periods';

const pis = [{ id: 4, name: 'PI 4', start: '2026-01-05', end: '2026-03-27' }, { id: 5, name: 'PI 5', start: '2026-03-30', end: '2026-06-19' }];
const sprints = [{ id: 9, name: 'Sprint 9', start: '2024-12-30', end: '2025-01-10' }, { id: 10, name: 'Sprint 10', start: '2026-07-06', end: '2026-07-17' }];

describe('periodsFor()', () => {
  test('PIs and sprints keep their ids and order', () => {
    expect(periodsFor('pi', pis, sprints, '2026-05-01').map(p => p.key)).toEqual(['pi:4', 'pi:5']);
    expect(periodsFor('sprint', pis, sprints, '2026-05-01').map(p => [p.key, p.name])).toEqual([['sprint:9', 'Sprint 9'], ['sprint:10', 'Sprint 10']]);
  });
  test('quarters and years run from the earliest sprint or last year to next year', () => {
    const q = periodsFor('quarter', pis, sprints, '2026-05-01');
    expect([q[0], q.length, q[q.length - 1]!.key]).toEqual([{ key: 'quarter:2024-Q1', name: 'Q1 2024', start: '2024-01-01', end: '2024-03-31' }, 16, 'quarter:2027-Q4']);
    expect(periodsFor('year', [], [], '2026-05-01').map(p => p.key)).toEqual(['year:2025', 'year:2026', 'year:2027']);
  });
});

describe('currentPeriod()', () => {
  const qs = periodsFor('quarter', [], [], '2026-05-01'), ps = periodsFor('pi', pis, [], '2026-05-01');
  test('the one today falls in, else the next, else the last', () => {
    expect(currentPeriod(qs, '2026-09-30')?.key).toBe('quarter:2026-Q3');
    expect(currentPeriod(ps, '2025-12-01')).toBe(ps[0]);
    expect(currentPeriod(ps, '2027-01-01')).toBe(ps[1]);
  });
});

test('bvState() is open until an actual BV is in', () => {
  expect([bvState(5, null), bvState(5, 5), bvState(5, 7), bvState(5, 2), bvState(5, 0)]).toEqual(['open', 'met', 'met', 'part', 'missed']);
});
