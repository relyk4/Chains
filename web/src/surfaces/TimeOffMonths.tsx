// Days off by month (#567), under the Time off tab's PTO table: a row per person and the team's, Jan to Dec and the
// year, each cell the hours off (days × the day's hours) over the days and what of it is booked after today. Hovering
// or focusing a person's cell lists the days behind it by type, and clicking it opens their month in the Month view.
// Federal holidays they didn't work count while Include federal holidays is on; part-day OOO never does. The numbers
// come from /api/timeoff's `months` (shared/timeoff.ts monthsOff); hours are worked out here, so the setting shows at once.
import { MON, dayNum, monDay } from '../../../shared/dates';
import { offIn, type MonthOff, type OffDay } from '../../../shared/timeoff';
import { MONTHS } from '../model/core';
import { monthsPick, setMonthsPick, type MonthsPick, type TimeOff as Data, type TimeOffRow } from '../state/timeoff';
import { CheckRow, Count, Segmented } from '../ui/controls';
import { Info } from '../ui/Info';
import { openMonth } from './OooMonth';

const n2 = (n: number) => String(Math.round(n * 100) / 100);

/** A number of days off as hours or days. */
const amount = (days: number, unit: 'h' | 'd', hpd: number) => (unit === 'h' ? `${n2(days * hpd)} h` : `${n2(days)} d`);

/** The groups a month's breakdown lists, in order. */
const GROUPS = [['pto', false, 'PTO, taken'], ['pto', true, 'PTO, booked'], ['holiday', false, 'Holiday, taken'], ['holiday', true, 'Holiday, booked'],
  ['federal', false, 'Federal holiday'], ['ooo', false, 'Part-day OOO']] as const;

/** "Dec 3, Dec 5 (half), Dec 22–24": consecutive whole days as one run. */
function dates(ds: readonly OffDay[]): string {
  const out: string[] = [];
  for (let i = 0; i < ds.length; i++) {
    const a = ds[i]!;
    if (a.half) { out.push(`${monDay(a.day)} (half)`); continue }
    let j = i;
    while (j + 1 < ds.length && !ds[j + 1]!.half && dayNum(ds[j + 1]!.day)! === dayNum(ds[j]!.day)! + 1) j++;
    out.push(j > i ? `${monDay(a.day)}–${+ds[j]!.day.slice(8)}` : monDay(a.day));
    i = j;
  }
  return out.join(', ');
}

/** A month's days by type and date, one line each: what each adds, or "not counted". */
function breakdown(days: readonly OffDay[], today: string, pick: MonthsPick, hpd: number): string[] {
  return GROUPS.flatMap(([type, booked, label]) => {
    const ds = days.filter(d => d.type === type && (type === 'federal' || type === 'ooo' || (d.day > today) === booked));
    if (!ds.length) return [];
    const counted = type !== 'ooo' && (type !== 'federal' || pick.fed);
    return [`${label} (${dates(ds)}) ${counted ? amount(ds.reduce((n, d) => n + (d.half ? 0.5 : 1), 0), pick.unit, hpd) : 'not counted'}`];
  });
}

/** One cell's figures: the total large, the other unit and what's booked underneath; a muted 0 when nothing. */
function Figures({ m, pick, hpd }: { m: MonthOff; pick: MonthsPick; hpd: number }) {
  const n = offIn(m, pick.fed);
  if (!n) return <span className="to-h to-zero">0</span>;
  return <>
    <span className="to-h">{amount(n, pick.unit, hpd)}</span>
    <span className="to-d">{amount(n, pick.unit === 'h' ? 'd' : 'h', hpd)}{m.booked ? <span className="to-bk">{`${amount(m.booked, pick.unit, hpd)} booked`}</span> : null}</span>
  </>;
}

const yearOf = (ms: readonly MonthOff[]): MonthOff => ms.reduce((t, m) => ({ pto: t.pto + m.pto, holiday: t.holiday + m.holiday, federal: t.federal + m.federal, booked: t.booked + m.booked }), { pto: 0, holiday: 0, federal: 0, booked: 0 });

export function MonthsOff({ data, meId }: { data: Data; meId: number }) {
  const pick = monthsPick.use(), hpd = data.settings.day_hours;
  const now = data.today.startsWith(`${data.year}-`) ? +data.today.slice(5, 7) - 1 : -1;
  const cls = (i: number, extra = '') => 'to-n' + (i === now ? ' to-now' : '') + (extra ? ' ' + extra : '');
  const label = (m: MonthOff) => { const n = offIn(m, pick.fed); return n ? `${amount(n, 'h', hpd)}, ${amount(n, 'd', hpd)}${m.booked ? `, ${amount(m.booked, pick.unit, hpd)} booked` : ''}` : 'none' };
  const cell = (r: TimeOffRow, m: TimeOffRow['months'][number], i: number) => {
    const lines = breakdown(m.days, data.today, pick, hpd), head = `${r.name} · ${MONTHS[i]} ${data.year}`;
    return <td key={i} className={cls(i, m.booked ? 'to-booked' : '')} data-l={MON[i]}>
      <button className="to-mc" data-month={i + 1} data-tip={[head, ...lines].join('\n')}
        aria-label={`${head}: ${label(m)}. ${lines.length ? lines.join('. ') + '. ' : ''}Opens the Month view.`}
        onClick={() => openMonth(meId, r.person_id, m.days.find(d => d.type !== 'ooo')?.day ?? `${data.year}-${String(i + 1).padStart(2, '0')}-01`)}>
        <Figures m={m} pick={pick} hpd={hpd} />
      </button>
    </td>;
  };
  const total = (ms: readonly MonthOff[]) => { const y = yearOf(ms); return <td className={'to-n to-yr' + (y.booked ? ' to-booked' : '')} data-l={String(data.year)}><Figures m={y} pick={pick} hpd={hpd} /></td> };
  return <section className="to-mo" id="to-months" aria-labelledby="to-mo-h">
    <div className="to-mo-bar">
      <h4 id="to-mo-h">Days off by month</h4>
      <Info className="cal-ib" id="to-mo-key" label="What the numbers mean">
        <dl className="cal-info-t">{([['Hours', `Days off × ${hpd} h. A half day of PTO is half a day, ${n2(hpd / 2)} h.`], ['Counts', 'PTO, Holiday days off, and federal holidays the person didn\'t work (while Include federal holidays is on). Weekends never count.'],
          ['Not counted', 'Part-day OOO: the person is still in that day.'], ['Booked', `PTO and Holiday after today, in the month's total; bold months are all taken.${data.year < +data.today.slice(0, 4) ? ' A past year has none.' : ''}`],
          ['Click', 'A person\'s month opens in the Month view.']] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </Info>
      <span className="grow"></span>
      <CheckRow cls="om-show" id="to-mo-fed" checked={pick.fed} onChange={fed => setMonthsPick({ ...pick, fed })} inner={<span>Include federal holidays</span>} />
      <Segmented id="to-mo-unit" aria-label="Show large" attr="data-unit" value={pick.unit} onPick={unit => setMonthsPick({ ...pick, unit })}
        choices={[{ v: 'h', label: 'Hours' }, { v: 'd', label: 'Days' }]} />
    </div>
    <div className="to-scroll">
      <table className="to-t to-mo-t cal-stack" id="to-mo-table" aria-labelledby="to-mo-h">
        <thead><tr>
          <th scope="col" className="to-who">Person</th>
          {MON.map((m, i) => <th key={m} scope="col" className={cls(i)} aria-current={i === now ? 'date' : undefined}>{m}</th>)}
          <th scope="col" className="to-n to-yr">{data.year}</th>
        </tr></thead>
        <tbody>{data.rows.map(r => <tr key={r.person_id} data-person={r.person_id}>
          <th scope="row" className="to-who">{r.name}{r.person_id === meId ? <span className="ooo-you"> (you)</span> : null}</th>
          {r.months.map((m, i) => cell(r, m, i))}
          {total(r.months)}
        </tr>)}</tbody>
        {data.months ? <tfoot><tr>
          <th scope="row" className="to-who">Team<Count n={data.rows.length} /></th>
          {data.months.map((m, i) => <td key={MON[i]} className={cls(i, m.booked ? 'to-booked' : '')} data-l={MON[i]}><Figures m={m} pick={pick} hpd={hpd} /></td>)}
          {total(data.months)}
        </tr></tfoot> : null}
      </table>
    </div>
  </section>;
}
