// Auto-schedule suggestion (#408): estimates, one task at a time per owner, links, weekends and days out.
import { describe, expect, test } from 'bun:test';
import { dn, fdy, norm } from '../src/model/core';
import { planCalc } from '../src/model/compute';
import { applySchedule, suggestSchedule } from '../src/model/schedule';
import type { Plan } from '../src/model/types';

const plan = (): Plan => norm({ title: 'P', items: [
  { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
  { id: 'a', type: 'task', name: 'A', parent: 'f', owner: 'Mo', sp: 3 },
  { id: 'b', type: 'task', name: 'B', parent: 'f', owner: 'mo', sp: 2, deps: [{ id: 'a', type: 'FS' }] },
  { id: 'c', type: 'task', name: 'C', parent: 'f', owner: 'Sam', sp: 1, deps: [{ id: 'a', type: 'SS' }] },
  { id: 'd', type: 'task', name: 'D', parent: 'f', owner: 'Mo', sp: 4, due: '2027-03-20', startBy: '2027-03-15' },
  { id: 'e', type: 'task', name: 'E', parent: 'f', owner: 'Mo', status: 'done', due: '2027-02-01' },
  { id: 'g', type: 'task', name: 'G', parent: 'f', deps: [{ id: 'm', type: 'FS' }] },
  { id: 'm', type: 'ms', name: 'M', due: '2027-03-09' },
] })!;

describe('suggestSchedule', () => {
  test('places open tasks by estimate, owner, links, weekends and days out', () => {
    const S = plan(), C = planCalc(S);
    const out = new Set([dn('2027-03-01')!]);
    const r = suggestSchedule(C, { today: dn('2027-03-01')!, spPerDay: 1, outFor: t => (t.owner === 'Sam' ? out : new Set()) });
    const got = Object.fromEntries(r.changes.map(c => [c.id, `${c.startBy[1]} ${c.due[1]}`]));
    // d waits for Mo's earlier tasks and the weekend; done e isn't moved
    expect(got).toEqual({ a: '2027-03-01 2027-03-03', b: '2027-03-04 2027-03-05', c: '2027-03-02 2027-03-02', d: '2027-03-08 2027-03-11', g: '2027-03-10 2027-03-10' });
    expect([r.finish, r.was, r.guessed]).toEqual([dn('2027-03-11'), dn('2027-03-20'), 1]);
    applySchedule(S, r.changes);
    expect(S.items.find(t => t.id === 'b')!.due).toBe('2027-03-05');
  });

  test('skips team holidays and books work in progress onto its owner first', () => {
    const S = plan(), d = S.items.find(t => t.id === 'd')!;
    d.status = 'doing'; d.startedOn = '2027-03-01';
    const r = suggestSchedule(planCalc(S), { today: dn('2027-03-01')!, spPerDay: 1, holidayChanges: { add: [{ date: '2027-03-02', name: 'Team day' }] } });
    const got = Object.fromEntries(r.changes.map(c => [c.id, `${c.startBy[1]} ${c.due[1]}`]));
    expect([got.d, got.a]).toEqual(['2027-03-01 2027-03-05', '2027-03-08 2027-03-10']);
  });

  test('skips the federal holidays without a sign-in: New Year\'s Day and MLK Day 2027 (#593)', () => {
    const S = norm({ title: 'P', items: [
      { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
      { id: 'a', type: 'task', name: 'A', parent: 'f', owner: 'Mo', sp: 5 },
      { id: 'b', type: 'task', name: 'B', parent: 'f', owner: 'Sam', sp: 1, deps: [{ id: 'a', type: 'SS' }], startBy: '2027-01-01' },
      { id: 'c', type: 'task', name: 'C', parent: 'f', owner: 'Mo', sp: 7 },
    ] })!;
    const r = suggestSchedule(planCalc(S), { today: dn('2026-12-31')!, spPerDay: 1 });
    const got = Object.fromEntries(r.changes.map(c => [c.id, `${c.startBy[1]} ${c.due[1]}`]));
    // a: Dec 31, Jan 4-7 (Jan 1 is off); c: Jan 8 to Jan 19, Jan 18 off; b would start Dec 31 anyway, not Jan 1
    expect(got).toEqual({ a: '2026-12-31 2027-01-07', b: '2026-12-31 2026-12-31', c: '2027-01-08 2027-01-19' });
    // an admin turning New Year's Day off makes it a working day again
    const on = suggestSchedule(planCalc(S), { today: dn('2026-12-31')!, spPerDay: 1, holidayChanges: { off: ['2027-01-01'] } });
    expect(on.changes.find(c => c.id === 'a')!.due[1]).toBe('2027-01-06');
  });

  test('more SP per day shortens tasks', () => {
    const S = plan(), r = suggestSchedule(planCalc(S), { today: dn('2027-03-01')!, spPerDay: 3 });
    expect(r.changes.find(c => c.id === 'a')!.due[1]).toBe('2027-03-01');
  });
});

test('a date in another year than today says its year (#831)', () => {
  const now = dn('2026-12-22')!;
  expect(fdy(dn('2026-12-30')!, now)).toBe('Dec 30');
  expect(fdy(dn('2028-02-02')!, now)).toBe('Feb 2, 2028');
});
