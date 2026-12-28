// The OOO tab's Year view (#223, decision 89): the year's twelve months as small grids, Sunday (or Monday, #530) first like the Month
// view. Each day is tinted by how many of the people shown are off: PTO and Holiday count as a person each, part-day OOO
// as half, and a day with only part-day OOO gets the lighter OOO tint. Holidays are underlined in amber and today is
// ringed. Hovering or focusing a day lists who is out; clicking it (or Enter) opens the Month view there. The people
// panel is the Month view's, with the same hide/show and type choices, and counts days off in the year.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { dayNum, holidays, isoDay, monDay, weekday } from '../../../shared/dates';
import { dayWeight, offCount } from '../../../shared/timeoff';
import { DOW, MONTHS, pl } from '../model/core';
import { holidayYears, overridesOf } from '../state/holidays';
import { calPick, weekMonday, weekOrder, type CalData } from '../state/ooo';
import { people } from '../state/team';
import { focusDay } from './OooMonth';
import { PeoplePanel, usePanel } from './oooPanel';
import { TYPE_NAME, TypeLegend } from './oooTypes';
import { cx } from '../ui/cx';


export function OooYear({ data, year, meId }: { data: CalData; year: number; meId: number }) {
  const mon = weekMonday(people.use()), panel = usePanel(meId), { hidden, show } = panel, ov = overridesOf(holidayYears.use());
  const hol = new Map(show.hol ? holidays(year, ov).map(h => [h.date, h.name]) : []);
  const byId = new Map(data.people.map(p => [p.id, p])), seen = data.people.filter(p => !hidden.includes(p.id)).length;
  // Who is out each day, with that day's type, for the people and types shown.
  const out = new Map<string, { name: string; type: keyof typeof TYPE_NAME; w: number }[]>();
  for (const o of data.ooo) {
    const p = byId.get(o.person_id);
    if (!p || hidden.includes(p.id)) continue;
    for (const d of o.days) if (show[d.type] && d.day.startsWith(String(year))) (out.get(d.day) ?? out.set(d.day, []).get(d.day)!).push({ name: p.name, type: d.type, w: dayWeight(d) });
  }
  const y0 = `${year}-01-01`, y1 = `${year}-12-31`;
  const daysOut = (pid: number) => data.ooo.filter(o => o.person_id === pid).reduce((n, o) => n + offCount(o.days.filter(d => d.day >= y0 && d.day <= y1)), 0);
  // One change, so the calendar loads once, for Month.
  const go = (d: string) => { focusDay.d = d; calPick.set({ ...calPick.get(), month: d.slice(0, 7), week: '', view: 'month' }) };
  // Roving focus: one day is in the tab order (today, else Jan 1); arrows move by day and week, Home and End to the
  // month's ends, Page Up and Down by a month, all within the year.
  const [cur, setCur] = useState(''), moved = useRef(false);
  const at = cur.startsWith(String(year)) ? cur : data.today.startsWith(String(year)) ? data.today : y0;
  useEffect(() => { if (moved.current) { moved.current = false; document.querySelector<HTMLElement>(`#ooo-year .oy-d[data-date="${at}"]`)?.focus() } });
  const key = (e: KeyboardEvent) => {
    const n = dayNum(at)!, [y, m] = [+at.slice(0, 4), +at.slice(5, 7) - 1], mEnd = (k: number) => new Date(Date.UTC(y, k + 1, 0)).getUTCDate();
    const inMonth = (k: number) => isoDay(dayNum(`${y}-${String(k + 1).padStart(2, '0')}-01`)! + Math.min(+at.slice(8), mEnd(k)) - 1);
    const to = e.key === 'ArrowLeft' ? isoDay(n - 1) : e.key === 'ArrowRight' ? isoDay(n + 1) : e.key === 'ArrowUp' ? isoDay(n - 7) : e.key === 'ArrowDown' ? isoDay(n + 7)
      : e.key === 'Home' ? at.slice(0, 8) + '01' : e.key === 'End' ? at.slice(0, 8) + String(mEnd(m)).padStart(2, '0')
      : e.key === 'PageUp' ? (m ? inMonth(m - 1) : at) : e.key === 'PageDown' ? (m < 11 ? inMonth(m + 1) : at) : '';
    if (!to) return;
    e.preventDefault();
    if (to < y0 || to > y1) return;
    moved.current = true; setCur(to);
  };

  return <div className="om oy">
    <div className="oy-cal" id="ooo-year" role="group" aria-label={`Out of office, ${year}. Arrow keys move between days`} onKeyDown={key}>{MONTHS.map((_, m) => month(m))}</div>
    <PeoplePanel data={data} meId={meId} panel={panel} heading="People · days off" pre="om" sum={pid => { const n = daysOut(pid); return { text: `${n}d`, say: `${pl(n, 'day')} off this year` } }} />
    <TypeLegend id="oy-key" className="oy-key">
      <span><i className="oy-sw part" aria-hidden="true"></i>Part-day OOO only</span>
      {[1, 2, 3, 4].map(l => <span key={l}><i className={'oy-sw l' + l} aria-hidden="true"></i>{['Up to a quarter', 'Up to half', 'Up to three quarters', 'More'][l - 1]} of the team off</span>)}
      <span><i className="oy-sw hol" aria-hidden="true"></i>Federal holiday</span>
      <span><i className="oy-sw tdy" aria-hidden="true"></i>Today</span>
    </TypeLegend>
  </div>;

  function month(m: number) {
    const first = dayNum(`${year}-${String(m + 1).padStart(2, '0')}-01`)!, lead = mon ? weekday(first) : (weekday(first) + 1) % 7;
    const len = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
    return <section className="oy-m" key={m} aria-label={`${MONTHS[m]} ${year}`}>
      <h4 className="oy-mh">{MONTHS[m]}</h4>
      <div className="oy-g">
        {weekOrder(mon).map(i => <span key={DOW[i]} className="oy-dow" aria-hidden="true">{DOW[i]!.slice(0, 1)}</span>)}
        {Array.from({ length: len }, (_, i) => day(first + i, i === 0 ? lead + 1 : undefined))}
      </div>
    </section>;
  }

  function day(n: number, col?: number) {
    const d = isoDay(n), name = hol.get(d), who = out.get(d) ?? [];
    // Weighted (#202): a half-day PTO counts half; part-day OOO counts half too, for the tint only.
    const full = who.reduce((k, w) => k + w.w, 0), part = who.filter(w => w.type === 'ooo').length, score = seen ? (full + part / 2) / seen : 0;
    // Four steps of the tint; any day with time off (a half day too) gets at least the first.
    const lvl = full ? Math.min(4, Math.max(1, Math.ceil(score * 4))) : 0;
    const cls = cx('oy-d', weekday(n) > 4 && 'wk', name && 'hol', d === data.today && 'tdy', lvl ? 'l' + lvl : part ? 'part' : '');
    const date = `${DOW[weekday(n)]}, ${monDay(d)}`;
    const list = who.map(w => `${w.name} (${w.type === 'ooo' ? 'OOO, part day' : w.w < 1 ? 'half-day PTO' : TYPE_NAME[w.type]})`).join(', ');
    const tip = [name, who.length ? `Out: ${list}` : ''].filter(Boolean).join('. ');
    return <button key={d} className={cls} data-date={d} data-out={who.length || undefined} style={col ? { gridColumnStart: col } : undefined} data-tip={tip || undefined} tabIndex={d === at ? 0 : -1}
      aria-label={`${date}${d === data.today ? ', today' : ''}${name ? ', ' + name : ''}${who.length ? `, out: ${list}` : ', nobody out'}. Open the month`}
      onFocus={() => setCur(d)} onClick={() => go(d)}>{+d.slice(8)}</button>;
  }
}
