// A typed date (#578): a day that doesn't exist is refused with a reason, never rolled over, and typing on the way to
// one never reads as another day.
import { describe, expect, test } from 'bun:test';
import { dayNum, isoDay, yearDay } from '../../shared/dates';
import { dateWhy, readDate } from '../src/model/dateText';

describe('readDate', () => {
  test('a day that does not exist is not a date', () => {
    for (const s of ['2027-02-31', '2027-04-31', '2027-02-29', '2027-13-01', '2027-00-10']) expect(readDate(s, false)).toBeNull();
    expect(readDate('2028-02-29', false)).toBe('2028-02-29');
  });
  test('typing an ISO date counts only with a two-digit day, so 2027-02-3 on the way to 2027-02-31 is not Feb 3', () => {
    expect(readDate('2027-02-3', true)).toBeNull();
    expect(readDate('2027-02-31', true)).toBeNull();
    expect(readDate('2027-02-03', true)).toBe('2027-02-03');
    expect(readDate('2027-02-3', false)).toBe('2027-02-03');
    expect(readDate('2/3/2027', true)).toBe('2027-02-03');
  });
  test('every day reads back from the text a date box shows (#955)', () => {
    for (let n = dayNum('2027-12-01')!, end = dayNum('2029-01-31')!; n <= end; n++) { const d = isoDay(n); expect([readDate(yearDay(d), false), readDate(yearDay(d), true)]).toEqual([d, d]) }
  });
});

describe('dateWhy', () => {
  test('says which day does not exist and how many days the month has', () => {
    expect(dateWhy('2027-02-31')).toBe("There's no February 31, 2027: February 2027 has 28 days.");
    expect(dateWhy('2027-04-31')).toBe("There's no April 31, 2027: April 2027 has 30 days.");
    expect(dateWhy('2027-02-29')).toBe("There's no February 29, 2027: February 2027 has 28 days.");
    expect(dateWhy('Feb 30')).toBe("There's no February 30: February has at most 29 days.");
  });
  test('a month or year out of range says what is allowed', () => {
    expect(dateWhy('2027-13-01')).toBe("There's no month 13: months run from 1 to 12.");
    expect(dateWhy('9999-12-31')).toBe('Dates run from 1900 to 2200.');
  });
  test('a date outside min and max says the rule or the range', () => {
    expect(dateWhy('2027-01-01', '2027-02-01', undefined, "Target end can't be before target start.")).toBe("Target end can't be before target start.");
    expect(dateWhy('2027-01-01', '2027-02-01', '2027-03-01')).toBe('Pick a day from Feb 1, 2027 to Mar 1, 2027.');
    expect(dateWhy('2027-02-10', '2027-02-01', '2027-03-01')).toBe('');
  });
  test('text that is not a date says how to write one (#613)', () => {
    for (const s of ['garbage', 'abc', '20261230', '2027-11-311', 'next Tuesday', 'foo 12']) expect(dateWhy(s)).toBe('Not a date. Type one such as Mar 31, 2027, 3/31/2027 or 2027-03-31.');
  });
  test('a real date and blank are fine', () => {
    expect(dateWhy('2027-02-28')).toBe('');
    expect(dateWhy('')).toBe('');
  });
});
