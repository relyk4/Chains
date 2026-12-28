// Days off by month (#567, #569), under the Time off tab's PTO table: a row per person plus an Average per person row,
// Jan to Dec and the year, each cell in the unit picked (hours are days × the day's hours). With Include federal
// holidays on, a cell splits into PTO + Holiday (the days a person books, #207) over Federal (federal holidays they
// didn't work), labelled once per row next to the name; off, it's one PTO + Holiday number. Hovering or focusing a
// person's cell lists the days behind it by type, and clicking it opens their month in the Month view. Part-day OOO
// never counts. The numbers come from /api/timeoff's `months` (shared/timeoff.ts monthsOff); hours are worked out
// here, so the setting shows at once.
import { MON, dayNum, bareDay } from '../../../shared/dates';
import { offIn, type MonthOff, type OffDay } from '../../../shared/timeoff';
import { MONTHS } from '../model/core';
import { amount, average, cellLines } from '../model/timeOffFigures';
import { monthsPick, setMonthsPick, type MonthsPick, type TimeOff as Data, type TimeOffRow } from '../state/timeoff';
import { CheckRow, Segmented } from '../ui/controls';
import { Info } from '../ui/Info';
import { openMonth } from './OooMonth';

/** The groups a month's breakdown lists, in order. */
const GROUPS = [['pto', false, 'PTO, taken'], ['pto', true, 'PTO, booked'], ['holiday', false, 'Holiday, taken'], ['holiday', true, 'Holiday, booked'],
  ['federal', false, 'Federal holiday'], ['ooo', false, 'Part-day OOO']] as const;

/** "Dec 3, Dec 5 (half), Dec 22–24": consecutive whole days as one run. */
function dates(ds: readonly OffDay[]): string {
  const out: string[] = [];
  for (let i = 0; i < ds.length; i++) {
    const a = ds[i]!;
    if (a.half) { out.push(`${bareDay(a.day)} (half)`); continue }
    let j = i;
    while (j + 1 < ds.length && !ds[j + 1]!.half && dayNum(ds[j + 1]!.day)! === dayNum(ds[j]!.day)! + 1) j++;
    out.push(j > i ? `${bareDay(a.day)}–${+ds[j]!.day.slice(8)}` : bareDay(a.day));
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

/** What each line counts (#589, decision 215): the days a person books, Holiday type included, so it isn't the ledger's PTO. */
const KS = ['PTO + Holiday', 'Federal'] as const;

/** One cell's figures: one PTO + Holiday number, split into PTO over Holiday while federal holidays are on (the row's
 * .to-lbl column names the lines); a muted 0 when nothing. */
function Figures({ m, pick, hpd }: { m: MonthOff; pick: MonthsPick; hpd: number }) {
  const lines = cellLines(m, pick.fed, pick.unit, hpd);
  if (!lines.length) return <span className="to-h to-zero">0</span>;
  return <>{lines.map((t, i) => <span key={KS[i]} className="to-h" data-k={lines.length > 1 ? KS[i] : undefined}>{t}</span>)}</>;
}

const yearOf = (ms: readonly MonthOff[]): MonthOff => ms.reduce((t, m) => ({ pto: t.pto + m.pto, holiday: t.holiday + m.holiday, federal: t.federal + m.federal, booked: t.booked + m.booked }), { pto: 0, holiday: 0, federal: 0, booked: 0 });

export function MonthsOff({ data, meId }: { data: Data; meId: number }) {
  const pick = monthsPick.use(), hpd = data.settings.day_hours, people = data.rows.length;
  const now = data.today.startsWith(`${data.year}-`) ? +data.today.slice(5, 7) - 1 : -1;
  const cls = (i: number) => 'to-n' + (i === now ? ' to-now' : '');
  const label = (m: MonthOff) => { const l = cellLines(m, pick.fed, pick.unit, hpd); return l.length ? (pick.fed ? `${l[0]} PTO and Holiday, ${l[1]} federal holidays` : `${l[0]} PTO and Holiday`) : 'none' };
  const lbl = pick.fed ? <td className="to-lbl" aria-hidden="true">{KS.map(k => <span key={k}>{k}:</span>)}</td> : null;
  const cell = (r: TimeOffRow, m: TimeOffRow['months'][number], i: number) => {
    const lines = breakdown(m.days, data.today, pick, hpd), head = `${r.name} · ${MONTHS[i]} ${data.year}`;
    return <td key={i} className={cls(i)} data-l={MON[i]}>
      <button className="to-mc" data-month={i + 1} data-tip={[head, ...lines].join('\n')}
        aria-label={`${head}: ${label(m)}. ${lines.length ? lines.join('. ') + '. ' : ''}Opens the Month view.`}
        onClick={() => openMonth(meId, r.person_id, m.days.find(d => d.type !== 'ooo')?.day ?? `${data.year}-${String(i + 1).padStart(2, '0')}-01`)}>
        <Figures m={m} pick={pick} hpd={hpd} />
      </button>
    </td>;
  };
  const total = (ms: readonly MonthOff[]) => <td className="to-n to-yr" data-l={String(data.year)}><Figures m={yearOf(ms)} pick={pick} hpd={hpd} /></td>;
  const avg = (m: MonthOff, head: string, cl: string, l: string) => {
    const a = average(m, pick.fed, pick.unit, hpd, people), tip = `${head} · average per person: ${a.sum}`;
    return <td key={l} className={cl} data-l={l} data-tip={tip} aria-label={tip}>{offIn(m, pick.fed) ? a.text : <span className="to-zero">0</span>}</td>;
  };
  return <section className="to-mo" id="to-months" aria-labelledby="to-mo-h">
    <div className="to-mo-bar">
      <h4 id="to-mo-h">Days off by month</h4>
      <Info className="cal-ib" id="to-mo-key" label="What the numbers mean">
        <dl className="cal-info-t">{([['Hours', `Days off × ${hpd} h. A half day of PTO is half a day, ${amount(0.5, 'h', hpd)}.`],
          ['Counts', 'PTO + Holiday is the PTO and Holiday days a person books, so it can be more than the PTO in the table above. Federal is the federal holidays they didn\'t work, while Include federal holidays is on. Weekends never count.'],
          ['Not counted', 'Part-day OOO: the person is still in that day.'], ['Booked', 'Days off after today are in the numbers too; hover a cell for what\'s booked.'],
          ['Click', 'A person\'s month opens in the Month view.']] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </Info>
      <span className="grow"></span>
      <CheckRow cls="om-show" id="to-mo-fed" checked={pick.fed} onChange={fed => setMonthsPick({ ...pick, fed })} inner={<span>Include federal holidays</span>} />
      <Segmented id="to-mo-unit" aria-label="Show in" attr="data-unit" value={pick.unit} onPick={unit => setMonthsPick({ ...pick, unit })}
        choices={[{ v: 'h', label: 'Hours' }, { v: 'd', label: 'Days' }]} />
    </div>
    <div className="to-scroll">
      <table className="to-t to-mo-t cal-stack" id="to-mo-table" aria-labelledby="to-mo-h">
        <thead><tr>
          <th scope="col" className="to-who">Person</th>
          {pick.fed ? <th scope="col" className="to-lbl"><span className="vh">Type</span></th> : null}
          {MON.map((m, i) => <th key={m} scope="col" className={cls(i)} aria-current={i === now ? 'date' : undefined}>{m}</th>)}
          <th scope="col" className="to-n to-yr">{data.year}</th>
        </tr></thead>
        <tbody>{data.rows.map(r => <tr key={r.person_id} data-person={r.person_id}>
          <th scope="row" className="to-who">{r.name}{r.person_id === meId ? <span className="ooo-you"> (you)</span> : null}</th>
          {lbl}
          {r.months.map((m, i) => cell(r, m, i))}
          {total(r.months)}
        </tr>)}</tbody>
        {data.months ? <tfoot><tr>
          <th scope="row" className="to-who">Average per person<span className="to-sub">{`team total ÷ ${people} ${people === 1 ? 'person' : 'people'}${pick.fed ? ' · with federal holidays' : ''}`}</span></th>
          {pick.fed ? <td className="to-lbl" /> : null}
          {data.months.map((m, i) => avg(m, `${MON[i]} ${data.year}`, cls(i), MON[i]!))}
          {avg(yearOf(data.months), String(data.year), 'to-n to-yr', String(data.year))}
        </tr></tfoot> : null}
      </table>
    </div>
  </section>;
}
