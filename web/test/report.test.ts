// The Status report (#332): buildReport() over a small plan, one change at a time, and the default "since" version.
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { mk, norm } from '../src/model/core';
import { buildReport, decHeads, defaultSince } from '../src/model/report';
import type { Item, Plan } from '../src/model/types';

const dep = (id: string) => ({ id, type: 'FS' as const, lag: 0, st: 'auto' as const, note: '' });
function plan(): Plan {
  const items: Item[] = [
    mk('o', 'obj', null, 'Objective'), mk('f', 'feat', 'o', 'Feature'),
    mk('a', 'task', 'f', 'A', { owner: 'Ann', due: '2030-03-02' }),
    mk('b', 'task', 'f', 'B', { deps: [dep('a')], status: 'doing' }),
    mk('m', 'ms', null, 'Gate', { deps: [dep('b')], due: '2030-04-01' }),
    mk('x', 'ext', null, 'Vendor feed', { due: '2030-03-20' }),
  ];
  return norm({ title: 'T', cal: { asof: '2030-03-10' }, items })!;
}
const clone = (S: Plan) => norm(JSON.parse(JSON.stringify(S)))!;
const it = (S: Plan, id: string) => S.items.find(i => i.id === id)!;
const OFF = { raid: false, dec: false };

// The plans here are of 2030, so in that year their dates are written without it (#611).
beforeAll(() => { setSystemTime(new Date(2030, 0, 2, 12)) }); afterAll(() => { setSystemTime() });
describe('buildReport (#332)', () => {
  test('progress counts tasks, milestones and externals; nothing changed lists nothing', () => {
    const S = plan(), r = buildReport(S, clone(S), OFF);
    expect(r.progress).toEqual({ tasks: 2, done: 0, doing: 1, blocked: 0, todo: 1, pct: 0, ms: 1, msDone: 0, ext: 1, extDone: 0 });
    expect([r.finished, r.slipped, r.added, r.removed]).toEqual([[], [], [], []]);
    expect(r.asof).toBe('2030-03-10');
    expect(r.raid).toBeUndefined();
    expect(r.decisions).toBeUndefined();
  });

  test('finished, added and removed since the baseline', () => {
    const B = plan(), N = clone(B);
    it(N, 'b').status = 'done'; it(N, 'b').doneOn = '2030-03-09';
    N.items = N.items.filter(i => i.id !== 'x');
    N.items.push(mk('c', 'task', 'f', 'C'));
    const r = buildReport(B, N, OFF);
    expect(r.finished.map(x => [x.id, x.note])).toEqual([['b', 'Done Mar 9'], ['m', 'Reached']]);
    expect(r.added.map(x => [x.id, x.label, x.note])).toEqual([['c', '1.1.3', 'Task']]);
    expect(r.removed.map(x => [x.id, x.name])).toEqual([['x', 'Vendor feed']]);
    expect(r.progress).toMatchObject({ tasks: 3, done: 1, pct: 33 });
  });

  test('slipped: a later step or a later due date, not an earlier one', () => {
    const B = plan(), N = clone(B);
    N.items.push(mk('c', 'task', 'f', 'C'));
    it(N, 'a').deps.push(dep('c'));
    it(N, 'm').due = '2030-04-08';
    const r = buildReport(B, N, OFF), by = Object.fromEntries(r.slipped.map(x => [x.id, x.note]));
    expect(by.a).toBe('Step 1 to 2 (+1)');
    expect(by.m).toBe('Step 2 to 3 (+1); Due Apr 1 to Apr 8');
    const back = buildReport(N, B, OFF);
    expect(back.slipped).toEqual([]);
  });

  test('milestones and externals late or at risk use the plan flags', () => {
    const B = plan(), N = clone(B);
    it(N, 'm').due = '2030-03-05';
    it(N, 'x').status = 'atrisk';
    const r = buildReport(B, N, OFF);
    expect(r.milestones.map(x => [x.id, x.note])).toEqual([['m', 'Overdue 5 days; due Mar 5']]);
    expect(r.externals.map(x => [x.id, x.note])).toEqual([['x', 'At risk (their call); due Mar 20']]);
  });

  test('late objectives and features by their own Due, with their dates; undated ones are not listed (#557)', () => {
    const B = plan(), N = clone(B);
    expect(buildReport(B, N, OFF).groups).toEqual([]);
    it(N, 'f').due = '2030-03-05'; it(N, 'f').startBy = '2030-03-01';
    expect(buildReport(B, N, OFF).groups!.map(x => [x.id, x.note])).toEqual([['f', 'Overdue 5 days; Target start Mar 1, Target end Mar 5, tasks run to Mar 2']]);
  });

  test('RAID and decisions only while their modules are on', () => {
    const B = plan(), N = clone(B);
    B.raid = [{ id: 'r0', type: 'risk', title: 'Old', owner: '', due: '', impact: '', likelihood: '', status: 'open', notes: '', items: [] }];
    N.raid = [B.raid[0]!, { id: 'r1', type: 'issue', title: 'Late kit', owner: 'Bo', due: '2030-03-01', impact: '', likelihood: '', status: 'open', notes: '', items: [] },
      { id: 'r2', type: 'risk', title: 'Closed', owner: '', due: '', impact: '', likelihood: '', status: 'closed', notes: '', items: [] }];
    B.decisions = [{ id: 'd0', title: 'Was proposed', date: '', by: '', decision: '', why: '', options: '', status: 'proposed', items: [] }];
    N.decisions = [{ ...B.decisions[0]!, status: 'decided', date: '2030-03-08', decision: 'Go' },
      { id: 'd1', title: 'Still open', date: '', by: '', decision: '', why: '', options: '', status: 'proposed', items: [] }];
    const r = buildReport(B, N, { raid: true, dec: true });
    expect(r.raid).toMatchObject({ open: 2, added: 1, overdue: 1 });
    expect(r.raid!.rows.map(x => [x.id, x.label, x.note])).toEqual([['r0', 'Risk', ''], ['r1', 'Issue', 'New; Overdue, due Mar 1']]);
    expect(r.decisions!.map(x => [x.id, x.label, x.note])).toEqual([['d0', 'Mar 8', 'Go']]);
    expect(decHeads(r.decisions!)[0]).toBe('Date');
    // A report saved before #638 holds the status first and the date with the text.
    expect(decHeads([{ ...r.decisions![0]!, label: 'Decided', note: 'Mar 8: Go' }])[0]).toBe('Status');
    expect(buildReport(B, N, OFF).raid).toBeUndefined();
  });

  test('the result is plain data, so a saved copy reads back the same', () => {
    const B = plan(), N = clone(B); it(N, 'a').status = 'done';
    const r = buildReport(B, N, { raid: true, dec: true });
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});

describe('defaultSince (#332)', () => {
  const now = 100 * 86400, vs = [{ id: 5, ts: now - 3600 }, { id: 4, ts: now - 6 * 86400 }, { id: 3, ts: now - 8 * 86400 }, { id: 2, ts: now - 30 * 86400 }];
  test('the last report\'s version while it is listed', () => expect(defaultSince(vs, 4, now)).toBe(4));
  test('else the newest a week old or more', () => expect(defaultSince(vs, 99, now)).toBe(3));
  test('else the oldest; none without versions', () => {
    expect(defaultSince(vs.slice(0, 2), null, now)).toBe(4);
    expect(defaultSince([], null, now)).toBeNull();
  });
});
