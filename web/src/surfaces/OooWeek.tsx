// The Calendar's Week view (#209): day columns with hours down the side, like Google Calendar's week. The all-day row
// carries PTO and Holiday days as bars with a type tag (#207) and the federal holidays, with how many have them as
// Holiday and who worked them (#208); the hour grid places part-day OOO at its times, overlapping blocks side by side
// (greedy columns per day), with working hours (9–5) shaded and a red line at the current time on today. Seven days or
// the work week; on narrow windows three days, on phones one. Dragging in the grid adds OOO for those hours (Add time
// off opens prefilled), dragging a block moves it (to another day too, for a one-day entry) and its bottom edge changes
// the end, in 15-minute steps; the server checks who may, as everywhere. The people panel gives each person's time off
// this week and turns types off; the hours shown are remembered per person. Fed by the same `calendar` data.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { dayNum, holidays, isoDay, observed, weekday } from '../../../shared/dates';
import { minTime } from '../../../shared/timeoff';
import { DOW } from '../model/core';
import { holidayYears, overridesOf } from '../state/holidays';
import type { CalData } from '../state/ooo';
import { K, LS } from '../state/prefs';
import { dayRange, type Form } from './Ooo';
import { ampm, col, WeekAllDay, WeekDay, WeekSide, type Hours, type Show } from './OooWeekParts';
import { dayName } from './oooTypes';
import { useWeekDrag } from './oooWeekDrag';

const json = <T,>(k: string, d: T): T => { try { return (JSON.parse(LS.get(k) ?? 'null') as T | null) ?? d } catch { return d } };

/** How many days a narrow window shows: 3 under 900px, 1 under 480px, else null (the week). */
const narrowQs = () => ['(max-width: 479px)', '(max-width: 899px)'].map(q => window.matchMedia?.(q));
const narrowNow = () => { const [one, three] = narrowQs(); return one?.matches ? 1 : three?.matches ? 3 : null };
const narrowSub = (f: () => void) => {
  const qs = narrowQs();
  for (const m of qs) m?.addEventListener('change', f);
  return () => { for (const m of qs) m?.removeEventListener('change', f) };
};
const useNarrow = (): number | null => useSyncExternalStore(narrowSub, narrowNow);

/** The days the Week view shows from `start` (the picked first day) and how far ‹ › move: seven days from the week's
 * first day (Monday when `mon`, else Sunday) or the work week (remembered per person), or on a narrow window the first 3
 * or 1 from `start`. */
export function useWeekDays(meId: number, start: string, mon: boolean): { days: string[]; step: number; mode: '7' | '5'; setMode: (m: '7' | '5') => void } {
  const [mode, set] = useState<'7' | '5'>(() => (LS.get(K.weekMode(meId)) === '5' ? '5' : '7')), n = useNarrow();
  const setMode = (m: '7' | '5') => { set(m); LS.set(K.weekMode(meId), m) };
  if (!start) return { days: [], step: 7, mode, setMode };
  const a = dayNum(start)!, first = a - (mon ? weekday(a) : (weekday(a) + 1) % 7), monday = first + (mon ? 0 : 1);
  const days = n ? Array.from({ length: n }, (_, i) => isoDay(a + i)) : Array.from({ length: mode === '5' ? 5 : 7 }, (_, i) => isoDay((mode === '5' ? monday : first) + i));
  return { days, step: n ?? 7, mode, setMode };
}

export function OooWeek({ data, days, meId, adder, open }: { data: CalData; days: string[]; meId: number; adder: number | null; open: (f: Form) => void }) {
  const [hidden, setHidden] = useState<number[]>(() => json(K.oooHide(meId), []));
  const [show, setShow] = useState<Show>(() => ({ hol: true, pto: true, holiday: true, ooo: true, ...json(K.oooShow(meId), {}) }));
  const [hrs, setHrs] = useState<Hours>(() => ({ from: 7, to: 19, ...json(K.weekHours(meId), {}) }));
  const { add, mv, downAdd, downBlock } = useWeekDrag(data, meId, adder, open);
  const [now, setNow] = useState(() => new Date());
  const scroll = useRef<HTMLDivElement>(null), ov = overridesOf(holidayYears.use());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, []);
  // Show the hours picked: the grid holds the whole day and scrolls to them. The box only exists once
  // there are days, and a new week or range must land on them again, hence the dependencies.
  const day0 = days[0];
  useLayoutEffect(() => {
    const box = scroll.current, grid = box?.firstElementChild as HTMLElement | null;
    if (box && grid) box.scrollTop = hrs.from * grid.offsetHeight / 24;
  }, [hrs.from, hrs.to, days.length, day0]);
  const byId = new Map(data.people.map(p => [p.id, p]));
  const hide = (ids: number[]) => { setHidden(ids); LS.set(K.oooHide(meId), JSON.stringify(ids)) };
  const setShown = (s: Show) => { setShow(s); LS.set(K.oooShow(meId), JSON.stringify(s)) };
  const setHours = (h: Hours) => { if (h.to > h.from) { setHrs(h); LS.set(K.weekHours(meId), JSON.stringify(h)) } };
  if (!days.length) return null;
  const first = days[0]!, last = days[days.length - 1]!;
  const people = data.people.filter(p => !hidden.includes(p.id));
  const shown = data.ooo.filter(o => byId.has(o.person_id) && !hidden.includes(o.person_id))
    .map(o => ({ ...o, days: o.days.filter(d => show[d.type] && d.day >= first && d.day <= last) })).filter(o => o.days.length);
  const hol = new Map([...new Set(days.map(d => d.slice(0, 4)))].flatMap(y => holidays(+y, ov)).map(h => [h.date, h.name]));
  const fedOff = new Set(ov.off ?? []), fed = new Set([...new Set(days.map(d => d.slice(0, 4)))].flatMap(y => observed(+y)).map(h => h.date).filter(d => !fedOff.has(d)));
  // The current time in the server's time zone, which decides what today is.
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: data.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':');
  const nowMin = +hm[0]! * 60 + +hm[1]!;
  const fedDays = show.hol ? days.filter(d => fed.has(d)) : [];

  return <div className="om wkv">
    <div className="wk-cal" id="ooo-week" role="group" aria-label={`Time off, ${dayRange(first, last)}, by the hour`} style={{ '--wk-n': days.length, '--wk-h': hrs.to - hrs.from } as CSSProperties}>
      <div className="wk-head">
        <span></span>
        {days.map(d => <button key={d} className={'wk-dh' + (d === data.today ? ' tdy' : '') + (weekday(dayNum(d)!) > 4 ? ' wkend' : '')} style={col(days, d)} data-date={d} disabled={adder === null}
          aria-label={`${dayName(d)}${d === data.today ? ', today' : ''}${hol.get(d) ? ', ' + hol.get(d) : ''}. Add time off`}
          onClick={() => adder !== null && open({ person: adder, start: d, end: d, entry: null })}>
          <span className="wk-dw">{DOW[weekday(dayNum(d)!)]!.slice(0, 3)}</span><span className="wk-dn">{+d.slice(8)}</span>
        </button>)}
      </div>
      <WeekAllDay data={data} days={days} shown={shown} people={people} byId={byId} hol={hol} fedDays={fedDays} open={open} />
      <div className="wk-scroll" ref={scroll} tabIndex={0} aria-label="Hours; scroll for the rest of the day">
        <div className="wk-grid">
          <div className="wk-gut" aria-hidden="true">{Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: `calc(${i + 1} * var(--wk-hour))` }}>{ampm(minTime((i + 1) * 60))}</span>)}</div>
          {days.map(d => <WeekDay key={d} d={d} days={days} data={data} shown={shown} showOoo={show.ooo} byId={byId} mv={mv} add={add} adder={adder} nowMin={nowMin} downAdd={downAdd} downBlock={downBlock} open={open} />)}
          {/* Real 1px rules, not a gradient: borders snap to device pixels, so none vanish under zoom. */}
          <div className="wk-lines" aria-hidden="true">{Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: `calc(${i + 1} * var(--wk-hour))` }}></span>)}</div>
        </div>
      </div>
    </div>
    <WeekSide data={data} meId={meId} first={first} last={last} hidden={hidden} hide={hide} show={show} setShown={setShown} hrs={hrs} setHours={setHours} />
  </div>;
}
