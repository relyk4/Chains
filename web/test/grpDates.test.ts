// Objectives' and features' own Start and Due (#557): stored as startBy/due, rolled up from their tasks, flagged in C.gd.
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { dn, mk, norm } from '../src/model/core';
import { planCalc } from '../src/model/compute';
import { GRP_WARN, grpActTxt, grpEnd, grpFlagT, grpLate, grpOrderOk, grpSay, setGrpDate, spanTxt } from '../src/model/grpDates';
import type { Item, Plan } from '../src/model/types';

const ASOF = '2030-03-10';
const plan = (items: Item[]): Plan => norm({ title: 'T', cal: { asof: ASOF }, items })!;
const it = (S: Plan, id: string) => S.items.find(i => i.id === id)!;
const d = (s: string) => dn(s)!;

// The plans here are of 2030, so in that year their dates are written without it (#611).
beforeAll(() => { setSystemTime(new Date(2030, 0, 2, 12)) }); afterAll(() => { setSystemTime() });
describe('norm() (#557)', () => {
  test('keeps an objective\'s and a feature\'s dates, and leaves them blank in an old plan', () => {
    const S = norm({ items: [{ id: 'o', type: 'obj', name: 'O', startBy: '2030-01-01', due: '2030-02-01' }, { id: 'f', type: 'feat', parent: 'o', name: 'F', due: 'soon' }, { id: 'g', type: 'feat', parent: 'o', name: 'Old' }] })!;
    expect([it(S, 'o').startBy, it(S, 'o').due]).toEqual(['2030-01-01', '2030-02-01']);
    expect([it(S, 'f').startBy, it(S, 'f').due]).toEqual(['', '']);
    expect([it(S, 'g').startBy, it(S, 'g').due]).toEqual(['', '']);
  });
});

describe('roll-up (#557)', () => {
  test('no tasks: no span, not done, no flags', () => {
    const C = planCalc(plan([mk('o', 'obj', null, 'O'), mk('f', 'feat', 'o', 'F')]));
    expect(C.gd.f).toEqual({ sb: null, due: null, from: null, to: null, afrom: null, ato: null, done: false });
    expect(spanTxt(C.gd.f!)).toBe('');
  });
  test('partly dated tasks: earliest start (startedOn over startBy), latest end (doneOn when done, else due)', () => {
    const C = planCalc(plan([mk('o', 'obj', null, 'O'), mk('f', 'feat', 'o', 'F'),
      mk('a', 'task', 'f', 'A', { status: 'done', startBy: '2030-03-05', startedOn: '2030-03-02', due: '2030-03-08', doneOn: '2030-03-20' }),
      mk('b', 'task', 'f', 'B', { due: '2030-03-15' }), mk('c', 'task', 'f', 'C')]));
    expect([C.gd.f!.from, C.gd.f!.to, C.gd.f!.done]).toEqual([d('2030-03-02'), d('2030-03-20'), false]);
    expect(spanTxt(C.gd.f!)).toBe('tasks run Mar 2–20');
  });
  test('an objective rolls up over its features\' tasks; done when every one is', () => {
    const C = planCalc(plan([mk('o', 'obj', null, 'O'), mk('f', 'feat', 'o', 'F'), mk('g', 'feat', 'o', 'G'),
      mk('a', 'task', 'f', 'A', { status: 'done', startBy: '2030-01-05', doneOn: '2030-01-09' }),
      mk('b', 'task', 'g', 'B', { status: 'done', startBy: '2030-02-01', doneOn: '2030-04-02' })]));
    expect([C.gd.o!.from, C.gd.o!.to, C.gd.o!.done]).toEqual([d('2030-01-05'), d('2030-04-02'), true]);
  });
});

describe('actual dates (#562)', () => {
  const S = () => plan([mk('o', 'obj', null, 'O'), mk('f', 'feat', 'o', 'F', { startBy: '2030-03-01', due: '2030-03-31' }), mk('g', 'feat', 'o', 'G'),
    mk('a', 'task', 'f', 'A', { status: 'done', startBy: '2030-02-20', startedOn: '2030-03-03', doneOn: '2030-03-12' }),
    mk('b', 'task', 'f', 'B', { status: 'doing', startBy: '2030-03-01', startedOn: '2030-03-05', due: '2030-04-30' }),
    mk('c', 'task', 'g', 'C', { startBy: '2030-03-02', due: '2030-03-09' })]);
  test('while a task is open: actual start is the earliest startedOn (not startBy), no actual end, "In progress"', () => {
    const g = planCalc(S()).gd.f!;
    expect([g.afrom, g.ato, g.from, g.to]).toEqual([d('2030-03-03'), null, d('2030-03-03'), d('2030-04-30')]);
    expect([grpEnd(g), grpActTxt(g)]).toEqual(['In progress', 'Actual: started Mar 3, in progress']);
    expect(grpSay(g)).toBe('Target start Mar 1 · Target end Mar 31 · Actual: started Mar 3, in progress · tasks run Mar 3 – Apr 30');
  });
  test('once every task is done: actual end is the latest doneOn', () => {
    const P = S(); Object.assign(it(P, 'b'), { status: 'done', doneOn: '2030-03-28' });
    const g = planCalc(P).gd.f!;
    expect([g.afrom, g.ato]).toEqual([d('2030-03-03'), d('2030-03-28')]);
    expect([grpEnd(g), grpActTxt(g)]).toEqual(['Mar 28', 'Actual: Mar 3 → Mar 28']);
  });
  test('none started: both empty; an objective takes its features\' tasks', () => {
    const C = planCalc(S()), g = C.gd.g!;
    expect([g.afrom, g.ato, grpEnd(g), grpActTxt(g)]).toEqual([null, null, '', '']);
    expect([C.gd.o!.afrom, C.gd.o!.ato, grpEnd(C.gd.o!)]).toEqual([d('2030-03-03'), null, 'In progress']);
  });
});

describe('flags (#557)', () => {
  const S = () => plan([mk('o', 'obj', null, 'O'), mk('f', 'feat', 'o', 'F', { startBy: '2030-03-01', due: '2030-03-31' }),
    mk('a', 'task', 'f', 'A', { due: '2030-03-20' }), mk('b', 'task', 'f', 'B', { due: '2030-03-26' })]);
  test('an open task due within the warning window before its Due: at risk, not late', () => {
    const C = planCalc(S()), g = C.gd.f!;
    expect(g.rk).toEqual(['b']); expect(grpLate(g)).toBe(false);
    expect(grpFlagT(C, g)).toBe(`At risk: 1.1.2 ends within ${GRP_WARN} days of its target end`);
    expect(grpSay(g)).toBe('Target start Mar 1 · Target end Mar 31 · tasks run to Mar 26');
  });
  test('tasks running past its Due: late, by how many days', () => {
    const P = S(); it(P, 'b').due = '2030-04-14';
    const C = planCalc(P), g = C.gd.f!;
    expect([g.run, g.od, g.rk]).toEqual([14, undefined, undefined]); expect(grpLate(g)).toBe(true);
    expect(grpFlagT(C, g)).toBe('Tasks run 14 days past its target end');
  });
  test('past its Due and not done: overdue; done late: finished after it, not flagged', () => {
    const P = S(); P.cal.asof = '2030-04-02';
    expect(planCalc(P).gd.f!.od).toBe(2);
    for (const t of P.items.filter(i => i.type === 'task')) { t.status = 'done'; t.doneOn = '2030-04-03' }
    const g = planCalc(P).gd.f!;
    expect([g.done, g.od, g.run, g.fl]).toEqual([true, undefined, undefined, 3]); expect(grpLate(g)).toBe(false);
  });
  test('endOf() gives a feature\'s own Due; none without one', () => {
    const C = planCalc(S());
    expect(C.endOf('f')).toBe(d('2030-03-31'));
    expect(C.endOf('o')).toBeNull();
  });
});

describe('Due before Start (#557)', () => {
  test('setGrpDate refuses it and changes nothing; blanks are always in order', () => {
    const f = mk('f', 'feat', 'o', 'F', { startBy: '2030-03-10' });
    expect(setGrpDate(f, 'due', '2030-03-09')).toBe(false); expect(f.due).toBe('');
    expect(setGrpDate(f, 'due', '2030-03-10')).toBe(true); expect(f.due).toBe('2030-03-10');
    expect(setGrpDate(f, 'startBy', '2030-03-11')).toBe(false); expect(f.startBy).toBe('2030-03-10');
    expect(setGrpDate(f, 'startBy', '')).toBe(true);
    expect([grpOrderOk('', '2030-01-01'), grpOrderOk('2030-01-02', ''), grpOrderOk('2030-01-02', '2030-01-01')]).toEqual([true, true, false]);
  });
});
