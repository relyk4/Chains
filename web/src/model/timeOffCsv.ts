// The Calendar's Time off download (#210): the table and every ledger as one CSV, from the numbers the server gave.
import type { PtoRow } from '../../../shared/pto';
import { csvText } from './export';

/** What the CSV reads of /api/timeoff's reply (state/timeoff.ts TimeOff). */
export interface TimeOffCsvIn {
  year: number; settings: { carry: number };
  rows: (PtoRow & { name: string; holiday: { used: number; size: number; left: number } })[];
}

export function timeOffCsv(d: TimeOffCsvIn) {
  const rows = [
    ['Person', 'Start Jan 1 (h)', 'Rate per pay day (h)', 'Custom rate', 'Accrued (h)', 'Taken (h)', 'Taken (days)', 'Balance now (h)', 'Booked (h)', 'Booked (days)', 'Projected Dec 31 (h)', `Paid out over ${d.settings.carry} (h)`, `Carries to ${d.year + 1} (h)`, 'Holiday used', 'Holiday bank', 'Holiday left'],
    ...d.rows.map(r => [r.name, r.start, r.rate, r.custom ? 'yes' : '', r.accrued, r.taken, r.taken_days, r.balance, r.booked, r.booked_days, r.projected, r.payout, r.carries, r.holiday.used, r.holiday.size, r.holiday.left]),
    [],
    ['Ledger', 'From', 'To', 'Entry', 'Note', 'Hours'],
    ...d.rows.flatMap(r => r.lines.map(l => [r.name, l.day, l.to ?? '', l.kind === 'today' ? 'Balance today' : l.label, l.note ?? '', l.hours ?? ''])),
  ];
  return csvText(rows) + '\n';
}
