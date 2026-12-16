// A task's actual dates against its target ones (#562): the editor's offset chips and its summary line.
import { describe, expect, test } from 'bun:test';
import { dn, mk } from '../src/model/core';
import { actualSay, offBy, offTxt } from '../src/model/taskDates';

const T = dn('2030-03-06')!;
const task = (o: Parameters<typeof mk>[4]) => mk('t', 'task', 'f', 'T', o);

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
