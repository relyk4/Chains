// Days off by month figures (#569): one unit at a time, PTO and Holiday apart while federal holidays are on, and the
// Average per person row. Pure; the table (surfaces/TimeOffMonths.tsx) renders these.
import { offIn, type MonthOff } from '../../../shared/timeoff';

const n2 = (n: number) => String(Math.round(n * 100) / 100);

/** A number of days off as hours (days × the day's hours) or days. */
export const amount = (days: number, unit: 'h' | 'd', hpd: number) => (unit === 'h' ? `${n2(days * hpd)} h` : `${n2(days)} d`);

/** What a cell shows: one PTO + Holiday figure, split into [PTO + Holiday, federal holidays not
 * worked] while federal holidays are on; [] for a month with nothing, shown as a muted 0. */
export function cellLines(m: MonthOff, fed: boolean, unit: 'h' | 'd', hpd: number): string[] {
  if (!offIn(m, fed)) return [];
  const pto = amount(m.pto + m.holiday, unit, hpd);
  return fed ? [pto, amount(m.federal, unit, hpd)] : [pto];
}

/** The Average per person row (#569): PTO + Holiday (PTO alone with federal holidays off) ÷ everyone listed, people
 * with no time off included. `text` rounds to whole hours or one decimal of a day; `sum` spells the working out for
 * the tooltip: "(408 h PTO and Holiday + 88 h federal) ÷ 11 people = 45 h". */
export function average(m: MonthOff, fed: boolean, unit: 'h' | 'd', hpd: number, people: number): { text: string; sum: string } {
  const per = people ? offIn(m, fed) / people : 0;
  const text = unit === 'h' ? `${Math.round(per * hpd)} h` : `${Math.round(per * 10) / 10} d`;
  const pto = amount(m.pto + m.holiday, unit, hpd);
  return { text, sum: `${fed ? `(${pto} PTO and Holiday + ${amount(m.federal, unit, hpd)} federal)` : `${pto} PTO and Holiday`} ÷ ${people} ${people === 1 ? 'person' : 'people'} = ${text}` };
}
