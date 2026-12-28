// A task's actual dates against its target ones (#562): the editor's offset chips and its summary line.
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { dn, mk } from '../src/model/core';
import { actualSay, itemDateWhy, offBy, offTxt } from '../src/model/taskDates';

const T = dn('2030-03-06')!;
const task = (o: Parameters<typeof mk>[4]) => mk('t', 'task', 'f', 'T', o);

// The plans here are of 2030, so in that year their dates are written without it (#611).
beforeAll(() => { setSystemTime(new Date(2030, 0, 2, 12)) }); afterAll(() => { setSystemTime() });
describe('offset chips (#562)', () => {
  test('late, early, on time, and nothing when either date is missing', () => {
    const c = (a: string, t: string) => offTxt(offBy(dn(a), dn(t)));
    expect([c('2030-03-04', '2030-03-02'), c('2030-03-03', '2030-03-02'), c('2030-03-01', '2030-03-02'), c('2030-02-25', '2030-03-02'), c('2030-03-02', '2030-03-02')])
      .toEqual(['+2 days', '+1 day', '1 day early', '5 days early', 'on time']);
    expect([c('', '2030-03-02'), c('2030-03-02', ''), c('', '')]).toEqual(['', '', '']);
  });
});

describe('summary line (#562)', () => {
  test('in progress: how late it started and the days left to the target end', () => {
    expect(actualSay(task({ status: 'doing', startBy: '2030-03-02', startedOn: '2030-03-04', due: '2030-03-09' }), T)).toBe('Started 2 days late. 3 days left to the target end.');
    expect(actualSay(task({ status: 'doing', startBy: '2030-03-02', startedOn: '2030-03-02', due: '2030-03-06' }), T)).toBe('Started on time. The target end is today.');
    expect(actualSay(task({ status: 'doing', startedOn: '2030-03-04' }), T)).toBe('Started Mar 4.');
    expect(actualSay(task({ status: 'doing', startBy: '2030-03-02', startedOn: '2030-03-01', due: '2030-03-05' }), T)).toBe('Started 1 day early.');
  });
  test('done: how early or late it finished, and working days taken against planned', () => {
    // Mar 4 2030 is a Monday: Mar 4 to Mar 12 is 7 working days, Mar 1 (a Friday) to Mar 13 is 9.
    expect(actualSay(task({ status: 'done', startBy: '2030-03-01', due: '2030-03-13', startedOn: '2030-03-04', doneOn: '2030-03-12' }), T)).toBe('Finished 1 day early, 7 working days (planned 9).');
    expect(actualSay(task({ status: 'done', due: '2030-03-13', doneOn: '2030-03-13' }), T)).toBe('Finished on time.');
    expect(actualSay(task({ status: 'done', doneOn: '2030-03-13', startedOn: '2030-03-13' }), T)).toBe('Finished Mar 13, 1 working day.');
  });
  test('not started: nothing', () => {
    expect(actualSay(task({ startBy: '2030-03-02', due: '2030-03-13' }), T)).toBe('');
  });
});

describe('typed dates a task or external refuses (#612)', () => {
  const today = '2026-12-17', ext = (o: Parameters<typeof mk>[4]) => mk('x', 'ext', null, 'X', o);
  const t = task({ status: 'todo', startBy: '2027-02-01', due: '2027-03-01' });
  test('an end before its start, target or actual', () => {
    expect(itemDateWhy(t, 'due', '2026-12-01', today)).toBe("Target end can't be before target start.");
    expect(itemDateWhy(t, 'startBy', '2027-03-02', today)).toBe("Target end can't be before target start.");
    expect(itemDateWhy(t, 'due', '2027-02-01', today)).toBe('');
    const d = task({ status: 'done', startedOn: '2026-12-04', doneOn: '2026-12-10' });
    expect(itemDateWhy(d, 'doneOn', '2026-12-01', today)).toBe("Actual end can't be before actual start.");
    expect(itemDateWhy(d, 'startedOn', '2026-12-11', today)).toBe("Actual end can't be before actual start.");
  });
  test('actual dates that contradict the status, or are in the future', () => {
    expect(itemDateWhy(t, 'startedOn', '2026-12-01', today)).toBe('A task that hasn\'t started has no actual start: set its status to In progress first.');
    expect(itemDateWhy(task({ status: 'doing' }), 'doneOn', '2026-12-15', today)).toBe('Only a done task has an actual end: set its status to Done first.');
    expect(itemDateWhy(task({ status: 'doing' }), 'startedOn', '2028-06-01', today)).toBe("An actual date can't be after today (2026-12-17).");
    expect(itemDateWhy(task({ status: 'done', startedOn: '2026-12-01' }), 'doneOn', '2026-12-25', today)).toBe("An actual date can't be after today (2026-12-17).");
    expect(itemDateWhy(ext({ status: 'atrisk' }), 'doneOn', '2027-01-05', today)).toBe('Only a delivered external item has a delivered date: set its status to Delivered first.');
    expect(itemDateWhy(ext({ status: 'delivered' }), 'doneOn', '2026-12-05', today)).toBe('');
  });
  test('clearing a date, and other kinds of item, are left alone', () => {
    expect(itemDateWhy(t, 'startedOn', '', today)).toBe('');
    expect(itemDateWhy(mk('f', 'feat', null, 'F', { startBy: '2027-02-01' }), 'due', '2026-12-01', today)).toBe('');
  });
});
