// Suggesting the next sprint, and a renamed sprint in filters, the burndown's history and the sprint report (#746).
import { describe, expect, test } from 'bun:test';
import { renameInQuery } from '../../shared/search';
import { sprintNow, statesAt, type LogRow } from '../src/model/history';
import { nextSprint } from '../src/model/nextSprint';
import { emptySprint, underNow } from '../src/model/sprintReport';
import { renameInPlan } from '../src/model/sprintNames';
import { mk } from '../src/model/core';
import type { Plan } from '../src/model/types';

const S = (name: string, start: string, end: string) => ({ name, start, end });

describe('nextSprint', () => {
  test('follows the last: the next number, as long, from the day after it', () => {
    expect(nextSprint([S('27.2.3', '2027-01-06', '2027-01-19')], '2027-01-11')).toEqual(S('27.2.4', '2027-01-20', '2027-02-02'));
    expect(nextSprint([S('Sprint 9', '2027-01-04', '2027-01-10')], '2027-01-05')).toEqual(S('Sprint 10', '2027-01-11', '2027-01-17'));
  });
  test('ending on a Friday, the next starts on the Monday', () => {
    expect(nextSprint([S('S09', '2027-01-04', '2027-01-15')], '2027-01-05')).toEqual(S('S10', '2027-01-18', '2027-01-29'));
  });
  test('after a gap it starts today, not in the past', () => {
    expect(nextSprint([S('Sprint 3', '2026-06-01', '2026-06-12')], '2027-01-13')).toMatchObject({ name: 'Sprint 4', start: '2027-01-13', end: '2027-01-24' });
  });
  test('with no sprint yet, or a name with no number, it is Sprint 1, or the first one free', () => {
    expect(nextSprint([], '2027-01-13')).toEqual(S('Sprint 1', '2027-01-18', '2027-01-29'));
    expect(nextSprint([S('Sprint 1', '2026-12-01', '2026-12-11'), S('Hardening', '2027-01-04', '2027-01-15')], '2027-01-05').name).toBe('Sprint 2');
  });
});

test('a renamed sprint is renamed in queries by its whole name only', () => {
  const r = (q: string) => renameInQuery(q, new Map([['Sprint 1', '27.1']]));
  expect(r('sprint:"sprint 1" OR (NOT Sprint:"Sprint 10") "sprint:sprint 1"')).toBe('sprint:"27.1" OR (NOT Sprint:"Sprint 10") "sprint:sprint 1"');
  expect(renameInQuery('late sprint:S1', new Map([['s1', 'S 2']]))).toBe('late sprint:"S 2"');
  // One that would no longer run stays.
  const long = 'sprint:S1 ' + 'x'.repeat(185);
  expect(renameInQuery(long, new Map([['S1', 'A much longer name']]))).toBe(long);
});

test('sprints renumbered together move together, everywhere a plan names one', () => {
  const data = { items: [{ sprint: 'S5' }, { sprint: 'S6' }, { sprint: 'S9' }], filters: [{ q: 'sprint:S5 OR sprint:S6' }], gridViews: [{ filt: { sprint: ['S6', 'S5'] } }],
    roadmap: { entries: [{ label: 'S6', short: 'S5' }] } };
  expect([...renameInPlan(data, new Map([['S5', 'S6'], ['S6', 'S7'], ['S1', 'S2']]))].sort()).toEqual(['S5', 'S6']);
  expect(data).toEqual({ items: [{ sprint: 'S6' }, { sprint: 'S7' }, { sprint: 'S9' }], filters: [{ q: 'sprint:"S6" OR sprint:"S7"' }], gridViews: [{ filt: { sprint: ['S7', 'S6'] } }],
    roadmap: { entries: [{ label: 'S7', short: 'S6' }] } });
});

describe('history across a rename', () => {
  let n = 100;
  const row = (ts: number, field: string, old: string, nw: string, id = 't'): LogRow => ({ id: n--, ts, item_id: id, item_type: id === 't' ? 'task' : 'plan', item_name: '', field, old, new: nw });
  // Newest first: S2 became S3 at 50; the task joined S1 at 10 and S1 became S2 at 30.
  const rows = [row(50, 'Sprint renamed', 'S2', 'S3', 'plan'), row(30, 'Sprint renamed', 'S1', 'S2', 'plan'), row(10, 'Sprint', '', 'S1')];
  test('the item is in the sprint under its name now throughout, and out of it before it joined', () => {
    const at = statesAt([mk('t', 'task', null, 'T', { sprint: 'S3' })], rows, [5, 20, 40, 60]).map(m => m.get('t')!.sprint);
    expect(at).toEqual(['', 'S3', 'S3', 'S3']);
  });
  test('two sprints that swapped names in one save are told apart before it', () => {
    const swapped = [row(50, 'Sprint renamed', 'A', 'B', 'plan'), row(50, 'Sprint renamed', 'B', 'A', 'plan'), row(10, 'Sprint', '', 'A')];
    expect(statesAt([mk('t', 'task', null, 'T', { sprint: 'B' })], swapped, [5, 20, 60]).map(m => m.get('t')!.sprint)).toEqual(['', 'B', 'B']);
    expect([sprintNow(swapped, 20)('A'), sprintNow(swapped, 20)('B')]).toEqual(['B', 'A']);
  });
  test('an item moved out later is still seen in it before', () => {
    const at = statesAt([mk('t', 'task', null, 'T', { sprint: 'Other' })], [row(60, 'Sprint', 'S3', 'Other'), ...rows], [20, 70]).map(m => m.get('t')!.sprint);
    expect(at).toEqual(['S3', 'Other']);
  });
  test('a version reads under the names now', () => {
    const P = { items: [mk('t', 'task', null, 'T', { sprint: 'S1' }), mk('u', 'task', null, 'U', { sprint: 'Else' })] } as Plan;
    expect(underNow(P, sprintNow(rows, 20)).items.map(i => i.sprint)).toEqual(['S3', 'Else']);
    // Saved after the first rename, S1 is some other sprint's name.
    expect(underNow(P, sprintNow(rows, 40)).items.map(i => i.sprint)).toEqual(['S1', 'Else']);
  });
});

test('emptying a sprint takes every item that names it, done ones too', () => {
  const P = { items: [mk('t', 'task', null, 'T', { sprint: 'A', status: 'done' }), mk('f', 'feat', null, 'F', { sprint: 'A' }), mk('u', 'task', null, 'U', { sprint: 'B' })] } as Plan;
  expect([emptySprint(P, 'A', null), P.items.map(i => i.sprint)]).toEqual([2, [undefined, undefined, 'B']]);
});
