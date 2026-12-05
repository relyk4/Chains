// PI planning on the Team tab (#227): which PI or sprint is planned, the day columns under the sprint bands, and the
// tallies, from the server's capacity tables.
import { describe, expect, test } from 'bun:test';
import { bands, defaultPi, diff, piTotal, planDays, planOf, tally } from '../src/model/plan';

const sprint = (id: number, start: string, end: string, pi_id: number | null) => ({ id, name: `Sprint ${id}`, start, end, pi_id });
const S = [sprint(1, '2027-01-04', '2027-01-15', 1), sprint(2, '2027-01-18', '2027-01-29', 1), sprint(3, '2027-02-01', '2027-02-12', null)];
const pi = (id: number, start: string | null, end: string | null, ids: number[]) => ({ id, name: `PI ${id}`, start, end, sprint_ids: ids, ip_sprint_id: null });
const P = [pi(1, '2027-01-04', '2027-01-29', [1, 2]), pi(2, null, null, [])];

describe('planOf', () => {
  test('the default PI is the one today is in, else the next, else the last; empty PIs never', () => {
    expect(defaultPi(P, '2027-01-20')?.id).toBe(1);
    expect(defaultPi(P, '2026-12-01')?.id).toBe(1);
    expect(defaultPi(P, '2027-06-01')?.id).toBe(1);
    expect(defaultPi([P[1]!], '2027-01-20')).toBeNull();
  });
  test('PI zoom shows the PI\'s sprints and dates', () => {
    const p = planOf(S, P, { zoom: 'pi', pi: null, sprint: null }, '2027-01-20')!;
    expect([p.zoom, p.pi?.id, p.sprints.map(s => s.id), p.from, p.to]).toEqual(['pi', 1, [1, 2], '2027-01-04', '2027-01-29']);
  });
  test('sprint zoom works for a sprint with no PI, and PI zoom falls back to it with no PIs', () => {
    expect(planOf(S, P, { zoom: 'sprint', pi: null, sprint: 3 }, '2027-01-20')).toMatchObject({ zoom: 'sprint', pi: null, from: '2027-02-01', to: '2027-02-12' });
    expect(planOf(S, [], { zoom: 'pi', pi: null, sprint: null }, '2027-02-03')).toMatchObject({ zoom: 'sprint', sprints: [S[2]] });
    expect(planOf([], [], { zoom: 'pi', pi: null, sprint: null }, '2027-02-03')).toBeNull();
    expect(planOf(S, P, { zoom: 'month', pi: 1, sprint: null }, '2027-02-03')).toBeNull();
  });
});

describe('columns', () => {
  test('weekends are left out unless asked for, and the bands span their sprint\'s columns', () => {
    const d = planDays('2027-01-04', '2027-01-29', false);
    expect(d.length).toBe(20);
    expect(planDays('2027-01-04', '2027-01-29', true).length).toBe(26);
    expect(bands(d, S.slice(0, 2)).map(b => [b.sprint?.id ?? null, b.cols])).toEqual([[1, 10], [2, 10]]);
    // a gap between sprints is a band of its own
    expect(bands(planDays('2027-01-04', '2027-02-12', false), [S[0]!, S[2]!]).map(b => [b.sprint?.id ?? null, b.cols])).toEqual([[1, 10], [null, 10], [3, 10]]);
  });
});

describe('tallies', () => {
  const row = (person_id: number, planned_sp: number | null, available_sp: number | null, flag: '' | 'open' | 'ack' = '') => ({ person_id, planned_sp, available_sp, flag });
  const T = [
    { sprint: { id: 1 }, rows: [row(1, 8, 5, 'open'), row(2, 10, 10)], totals: { planned_sp: 18, available_sp: 15, flagged: 1 } },
    { sprint: { id: 2 }, rows: [row(1, 8, 8), row(2, null, null)], totals: { planned_sp: 8, available_sp: 8, flagged: 0 } },
  ];
  test('a person\'s tally sums their sprints, and the PI total the sprints\' totals', () => {
    expect(tally(T, 1)).toEqual({ planned: 16, available: 13 });
    expect(tally(T, 2)).toEqual({ planned: 10, available: 10 });
    expect(tally(T, 9)).toEqual({ planned: 0, available: 0 });
    expect(piTotal(T)).toEqual({ planned: 26, available: 23, flagged: 1 });
    expect([diff(-3), diff(2), diff(0)]).toEqual(['−3', '+2', '±0']);
  });
});
