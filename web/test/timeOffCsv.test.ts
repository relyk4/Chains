// The Calendar's Time off download (#210): the CSV's columns and rows (model/timeOffCsv.ts).
import { expect, test } from 'bun:test';
import { timeOffCsv, type TimeOffCsvIn } from '../src/model/timeOffCsv';
import type { LedgerLine, PtoRow } from '../../shared/pto';

const pto = (lines: LedgerLine[]): PtoRow => ({ start: 16, rate: 6.67, custom: true, accrued: 40.02, taken: 8, taken_days: 1, adjusted: 0, balance: 48.02, booked: 16,
  booked_days: 2, projected: 120.5, payout: 0.5, carries: 120, neg_carry: false, paydays_done: 6, paydays_left: 20, lines });
const data: TimeOffCsvIn = { year: 2026, settings: { carry: 120 }, rows: [
  { ...pto([{ day: '2026-01-01', kind: 'start', label: 'Starting balance', hours: 16 }, { day: '2026-03-02', to: '2026-03-03', kind: 'pto', label: 'PTO', hours: -16, note: 'Trip, "Rome"' }, { day: '2026-03-10', kind: 'today', label: 'x', hours: null }]),
    name: 'Amy', holiday: { used: 2, size: 11, left: 9 } },
  { ...pto([]), custom: false, name: 'Zed', holiday: { used: 0, size: 11, left: 11 } },
] };

test('the table: a header naming the year\'s carry limit and next year, then one row per person in order', () => {
  const lines = timeOffCsv(data).split('\n');
  expect(lines[0]).toBe('Person,Start Jan 1 (h),Rate per pay day (h),Custom rate,Accrued (h),Taken (h),Taken (days),Balance now (h),Booked (h),Booked (days),Projected Dec 31 (h),Paid out over 120 (h),Carries to 2027 (h),Holiday used,Holiday bank,Holiday left');
  expect(lines[1]).toBe('Amy,16,6.67,yes,40.02,8,1,48.02,16,2,120.5,0.5,120,2,11,9');
  expect(lines[2]).toBe('Zed,16,6.67,,40.02,8,1,48.02,16,2,120.5,0.5,120,0,11,11');
});

test('the ledger: after a blank line, every person\'s lines; today\'s says so, missing values are empty', () => {
  const lines = timeOffCsv(data).split('\n');
  expect(lines.slice(3)).toEqual([
    '',
    'Ledger,From,To,Entry,Note,Hours',
    'Amy,2026-01-01,,Starting balance,,16',
    'Amy,2026-03-02,2026-03-03,PTO,"Trip, ""Rome""",-16',
    'Amy,2026-03-10,,Balance today,,',
    '',
  ]);
});
