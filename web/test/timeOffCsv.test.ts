// The Calendar's Time off download (#210): the CSV's columns and rows (model/timeOffCsv.ts).
import { expect, test } from 'bun:test';
import { timeOffCsv, type TimeOffCsvIn } from '../src/model/timeOffCsv';
import type { LedgerLine, PtoRow } from '../../shared/pto';
import type { MonthOff } from '../../shared/timeoff';

const pto = (lines: LedgerLine[]): PtoRow => ({ start: 16, rate: 6.67, custom: true, accrued: 40.02, taken: 8, taken_days: 1, adjusted: 0, balance: 48.02, booked: 16,
  booked_days: 2, projected: 120.5, payout: 0.5, carries: 120, neg_carry: false, paydays_done: 6, paydays_left: 20, lines });
const none: MonthOff = { pto: 0, holiday: 0, federal: 0, booked: 0 };
/** Amy: 2.5 PTO days and a federal holiday in January, a Holiday day in March; Zed: one federal holiday in January. */
const amy = Array.from({ length: 12 }, (_, i): MonthOff => (i === 0 ? { pto: 2.5, holiday: 0, federal: 1, booked: 0.5 } : i === 2 ? { ...none, holiday: 1 } : none));
const zed = Array.from({ length: 12 }, (_, i): MonthOff => (i === 0 ? { ...none, federal: 1 } : none));
const data: TimeOffCsvIn = { year: 2026, settings: { carry: 120, day_hours: 8 }, rows: [
  { ...pto([{ day: '2026-01-01', kind: 'start', label: 'Starting balance', hours: 16 }, { day: '2026-03-02', to: '2026-03-03', kind: 'pto', label: 'PTO', hours: -16, note: 'Trip, "Rome"' }, { day: '2026-03-10', kind: 'today', label: 'x', hours: null }]),
    name: 'Amy', holiday: { used: 2, size: 11, left: 9 }, months: amy },
  { ...pto([]), custom: false, name: 'Zed', holiday: { used: 0, size: 11, left: 11 }, months: zed },
], months: amy.map((m, i) => ({ pto: m.pto + zed[i]!.pto, holiday: m.holiday + zed[i]!.holiday, federal: m.federal + zed[i]!.federal, booked: m.booked + zed[i]!.booked })) };
const zeros = (n: number) => Array(n * 2).fill('0').join(',');

test('the table: a header naming the year\'s carry limit and next year, then one row per person in order', () => {
  const lines = timeOffCsv(data, true).split('\n');
  expect(lines[0]).toBe('Person,Start Jan 1 (h),Rate per pay day (h),Custom rate,Accrued (h),Taken (h),Taken (days),Balance now (h),Booked (h),Booked (days),Projected Dec 31 (h),Paid out over 120 (h),Carries to 2027 (h),Holiday used,Holiday bank,Holiday left');
  expect(lines[1]).toBe('Amy,16,6.67,yes,40.02,8,1,48.02,16,2,120.5,0.5,120,2,11,9');
  expect(lines[2]).toBe('Zed,16,6.67,,40.02,8,1,48.02,16,2,120.5,0.5,120,0,11,11');
});

test('days off by month: hours and days per month and the year, then the team; federal holidays as the check says', () => {
  const lines = timeOffCsv(data, true).split('\n');
  expect(lines.slice(3, 9)).toEqual([
    '',
    'Days off by month 2026 (8 h a day; federal holidays included)',
    'Person,Jan (h),Jan (days),Feb (h),Feb (days),Mar (h),Mar (days),Apr (h),Apr (days),May (h),May (days),Jun (h),Jun (days),Jul (h),Jul (days),Aug (h),Aug (days),Sep (h),Sep (days),Oct (h),Oct (days),Nov (h),Nov (days),Dec (h),Dec (days),2026 (h),2026 (days)',
    `Amy,28,3.5,0,0,8,1,${zeros(9)},36,4.5`,
    `Zed,8,1,${zeros(11)},8,1`,
    `Team,36,4.5,0,0,8,1,${zeros(9)},44,5.5`,
  ]);
  const off = timeOffCsv(data, false).split('\n');
  expect([off[4], off[6], off[7], off[8]]).toEqual(['Days off by month 2026 (8 h a day; federal holidays not included)', `Amy,20,2.5,0,0,8,1,${zeros(9)},28,3.5`, `Zed,${zeros(13)}`, `Team,20,2.5,0,0,8,1,${zeros(9)},28,3.5`]);
  // Another day length: hours follow it, days don't.
  const long = timeOffCsv({ ...data, settings: { ...data.settings, day_hours: 7.5 } }, true).split('\n');
  expect([long[4], long[6]]).toEqual(['Days off by month 2026 (7.5 h a day; federal holidays included)', `Amy,26.25,3.5,0,0,7.5,1,${zeros(9)},33.75,4.5`]);
});

test('the ledger: after a blank line, every person\'s lines; today\'s says so, missing values are empty', () => {
  const lines = timeOffCsv(data, true).split('\n');
  expect(lines.slice(9)).toEqual([
    '',
    'Ledger,From,To,Entry,Note,Hours',
    'Amy,2026-01-01,,Starting balance,,16',
    'Amy,2026-03-02,2026-03-03,PTO,"Trip, ""Rome""",-16',
    'Amy,2026-03-10,,Balance today,,',
    '',
  ]);
});
