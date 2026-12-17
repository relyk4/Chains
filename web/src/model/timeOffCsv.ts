// The Calendar's Time off download (#210): the table, days off by month (#567) and every ledger as one CSV, from the
// numbers the server gave.
import { MON } from '../../../shared/dates';
import type { PtoRow } from '../../../shared/pto';
import { offIn, type MonthOff } from '../../../shared/timeoff';
import { csvText } from './export';

/** What the CSV reads of /api/timeoff's reply (state/timeoff.ts TimeOff). */
export interface TimeOffCsvIn {
  year: number; settings: { carry: number; day_hours: number };
  rows: (PtoRow & { name: string; holiday: { used: number; size: number; left: number }; months: MonthOff[] })[];
  months: MonthOff[] | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** `fed`: whether federal holidays count as days off in the Days off by month section. */
export function timeOffCsv(d: TimeOffCsvIn, fed: boolean) {
  const hpd = d.settings.day_hours;
  const byMonth = (name: string, ms: readonly MonthOff[]) => {
    const days = ms.map(m => offIn(m, fed)), year = days.reduce((a, n) => a + n, 0);
    return [name, ...[...days, year].flatMap(n => [r2(n * hpd), r2(n)])];
  };
  const rows = [
    ['Person', 'Start Jan 1 (h)', 'Rate per pay day (h)', 'Custom rate', 'Accrued (h)', 'Taken (h)', 'Taken (days)', 'Balance now (h)', 'Booked (h)', 'Booked (days)', 'Projected Dec 31 (h)', `Paid out over ${d.settings.carry} (h)`, `Carries to ${d.year + 1} (h)`, 'Holiday used', 'Holiday bank', 'Holiday left'],
    ...d.rows.map(r => [r.name, r.start, r.rate, r.custom ? 'yes' : '', r.accrued, r.taken, r.taken_days, r.balance, r.booked, r.booked_days, r.projected, r.payout, r.carries, r.holiday.used, r.holiday.size, r.holiday.left]),
    [],
    [`Days off by month ${d.year} (${hpd} h a day; federal holidays ${fed ? 'included' : 'not included'})`],
    ['Person', ...[...MON, String(d.year)].flatMap(m => [`${m} (h)`, `${m} (days)`])],
    ...d.rows.map(r => byMonth(r.name, r.months)),
    ...(d.months ? [byMonth('Team', d.months)] : []),
    [],
    ['Ledger', 'From', 'To', 'Entry', 'Note', 'Hours'],
    ...d.rows.flatMap(r => r.lines.map(l => [r.name, l.day, l.to ?? '', l.kind === 'today' ? 'Balance today' : l.label, l.note ?? '', l.hours ?? ''])),
  ];
  return csvText(rows) + '\n';
}
