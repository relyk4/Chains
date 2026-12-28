// Dates show their year when it isn't the current one (#611), and a range over New Year shows both.
import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { bareDay, dayPair, monDay, stampDay, yearPair } from '../../shared/dates';
import { dn, fd, fdPair, fr, frYear } from '../src/model/core';
import { revealText } from '../src/model/poker';

const at = (y: number, m = 6, d = 15) => setSystemTime(new Date(y, m - 1, d, 12)), n = (s: string) => dn(s)!;
afterEach(() => { setSystemTime() });

test('a date has its year only outside the current one', () => {
  at(2026);
  expect(['2026-01-07', '2027-01-07', '2028-01-07', '1900-01-01'].map(monDay)).toEqual(['Jan 7', 'Jan 7, 2027', 'Jan 7, 2028', 'Jan 1, 1900']);
  expect([fd(n('2026-12-01')), fd(n('2027-12-01')), bareDay('2027-12-01')]).toEqual(['Dec 1', 'Dec 1, 2027', 'Dec 1']);
  // The same dates on New Year's Eve and the day after.
  at(2026, 12, 31); expect(['2026-12-31', '2027-01-01'].map(monDay)).toEqual(['Dec 31', 'Jan 1, 2027']);
  at(2027, 1, 1); expect(['2026-12-31', '2027-01-01'].map(monDay)).toEqual(['Dec 31, 2026', 'Jan 1']);
});
test('a range says one year once, and both when it runs over New Year, whichever year it is', () => {
  for (const [y, end] of [[2026, 'Apr 3'], [2028, 'Apr 3, 2026']] as const) {
    at(y); expect(dayPair('2026-03-02', '2026-04-03')).toEqual(['Mar 2', end]);
    expect(dayPair('2026-12-28', '2027-01-08')).toEqual(['Dec 28, 2026', 'Jan 8, 2027']);
  }
  at(2026);
  expect(fdPair(n('2027-03-02'), n('2027-04-03'))).toEqual(['Mar 2', 'Apr 3, 2027']);
  expect([fr(n('2026-03-02'), n('2026-03-20')), fr(n('2027-03-02'), n('2027-03-20')), fr(n('2027-03-02'), n('2027-03-02')), fr(n('2026-03-02'), n('2027-03-20'))])
    .toEqual(['Mar 2–20', 'Mar 2–20, 2027', 'Mar 2, 2027', 'Mar 2, 2026 – Mar 20, 2027']);
});
test('where the year is always said, it is said once', () => {
  for (const y of [2026, 2027]) {
    at(y); expect(yearPair('2027-01-01', '2027-06-30')).toEqual(['Jan 1', 'Jun 30, 2027']);
    expect(yearPair('2026-12-28', '2027-01-08')).toEqual(['Dec 28, 2026', 'Jan 8, 2027']);
    expect([frYear(n('2027-03-02'), n('2027-03-20')), frYear(n('2027-03-02'), n('2027-03-02'))]).toEqual(['Mar 2–20, 2027', 'Mar 2, 2027']);
  }
});
test("an instant is written the same way, whatever the browser's own order", () => {
  at(2026); const s = (y: number) => new Date(y, 2, 4, 9).getTime() / 1000, P = Date.prototype, real = [P.toLocaleString, P.toLocaleDateString] as const;
  // A browser set to British English, which on its own writes "4 Mar 2025".
  P.toLocaleString = function (l?: unknown, o?: Intl.DateTimeFormatOptions) { return real[0].call(this, l as string ?? 'en-GB', o) };
  P.toLocaleDateString = function (l?: unknown, o?: Intl.DateTimeFormatOptions) { return real[1].call(this, l as string ?? 'en-GB', o) };
  try {
    expect([stampDay(s(2026)), stampDay(s(2025))]).toEqual(['Mar 4, 2026', 'Mar 4, 2025']);
    expect([revealText(s(2026)), revealText(s(2025))].map(x => x.replace(/, \d+:.*/, ''))).toEqual(['Wed, Mar 4', 'Tue, Mar 4, 2025']);
  } finally { [P.toLocaleString, P.toLocaleDateString] = real }
});
