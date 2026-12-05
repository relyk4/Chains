// The Calendar's Week view (#209): day columns with hours down the side, like Google Calendar's week. The all-day row
// carries PTO and Holiday days as bars with a type tag (#207) and the federal holidays, with how many have them as
// Holiday and who worked them (#208); the hour grid places part-day OOO at its times, overlapping blocks side by side
// (greedy columns per day), with working hours (9–5) shaded and a red line at the current time on today. Seven days or
// the work week; on narrow windows three days, on phones one. Dragging in the grid adds OOO for those hours (Add time
// off opens prefilled), dragging a block moves it (to another day too, for a one-day entry) and its bottom edge changes
// the end, in 15-minute steps; the server checks who may, as everywhere. The people panel gives each person's time off
// this week and turns types off; the hours shown are remembered per person. Fed by the same `calendar` data.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { dayNum, holidays, isoDay, observed, weekday } from '../../../shared/dates';
import { daysOff, longSpan, minTime, offCount, timeMin, WORK_FROM, WORK_TO, type DaySpec, type DayType } from '../../../shared/timeoff';
import { DOW, MON } from '../model/core';
import { holidayYears, overridesOf } from '../state/holidays';
import { editOoo, type CalData, type CalPerson, type OooEntry } from '../state/ooo';
import { K, LS } from '../state/prefs';
import { toast } from '../state/store';
import { CheckRow } from '../ui/controls';
import { Select } from '../ui/fields';
import { dayRange, type Form } from './Ooo';
import { whoColor } from './OooMonth';
import { dayName, daysLabel, hours, TYPE_NAME, TypeSegs } from './oooTypes';

const json = <T,>(k: string, d: T): T => { try { return (JSON.parse(LS.get(k) ?? 'null') as T | null) ?? d } catch { return d } };
const firstName = (p: CalPerson) => p.name.split(' ')[0] || p.name;
type Show = Record<'hol' | DayType, boolean>;
const STEP = 15;
/** "9a", "10:30a", "12p". */
const ampm = (t: string) => { const n = timeMin(t)!, h = Math.floor(n / 60) % 24, m = n % 60; return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'a' : 'p'}` };
const HOUR_OPTS = Array.from({ length: 25 }, (_, h) => ({ v: String(h), l: h === 0 || h === 24 ? '12 AM' : h === 12 ? '12 PM' : h < 12 ? `${h} AM` : `${h - 12} PM` }));

/** How many days a narrow window shows: 3 under 900px, 1 under 480px, else null (the week). */
function useNarrow(): number | null {
  const q = () => (window.matchMedia?.('(max-width: 479px)').matches ? 1 : window.matchMedia?.('(max-width: 899px)').matches ? 3 : null);
  const [n, setN] = useState(q);
  useEffect(() => { const f = () => setN(q()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, []);
  return n;
}

/** The days the Week view shows from `start` (the picked first day) and how far ‹ › move: seven days or the work week
 * (remembered per person), or on a narrow window the first 3 or 1 from `start`. */
export function useWeekDays(meId: number, start: string): { days: string[]; step: number; mode: '7' | '5'; setMode: (m: '7' | '5') => void } {
  const [mode, set] = useState<'7' | '5'>(() => (LS.get(K.weekMode(meId)) === '5' ? '5' : '7')), n = useNarrow();
  const setMode = (m: '7' | '5') => { set(m); LS.set(K.weekMode(meId), m) };
  if (!start) return { days: [], step: 7, mode, setMode };
  const a = dayNum(start)!, sun = a - (weekday(a) + 1) % 7;
  const days = n ? Array.from({ length: n }, (_, i) => isoDay(a + i)) : Array.from({ length: mode === '5' ? 5 : 7 }, (_, i) => isoDay(sun + (mode === '5' ? 1 : 0) + i));
  return { days, step: n ?? 7, mode, setMode };
}

/** An OOO block on one day: its entry, day, times and its column among the overlapping ones. */
interface Block { o: OooEntry; d: DaySpec; a: number; b: number; col: number; cols: number }

/** Lay out a day's OOO: each block in the first column free at its start; a cluster of overlapping blocks shares the
 * width equally. */
function layout(items: { o: OooEntry; d: DaySpec }[]): Block[] {
  const bs = items.map(x => ({ ...x, a: timeMin(x.d.from)!, b: timeMin(x.d.to)!, col: 0, cols: 1 })).sort((x, y) => x.a - y.a || y.b - x.b);
  let cluster: Block[] = [], ends: number[] = [], end = -1;
  const close = () => { for (const c of cluster) c.cols = ends.length; cluster = []; ends = [] };
  for (const x of bs) {
    if (x.a >= end) { close(); end = -1 }
    let col = ends.findIndex(e => e <= x.a);
    if (col < 0) { col = ends.length; ends.push(x.b) } else ends[col] = x.b;
    x.col = col; end = Math.max(end, x.b); cluster.push(x);
  }
  close();
  return bs;
}

/** While a block is dragged: its new day and times. */
interface Move { id: number; day: string; a: number; b: number }

export function OooWeek({ data, days, meId, adder, open }: { data: CalData; days: string[]; meId: number; adder: number | null; open: (f: Form) => void }) {
  const [hidden, setHidden] = useState<number[]>(() => json(K.oooHide(meId), []));
  const [show, setShow] = useState<Show>(() => ({ hol: true, pto: true, holiday: true, ooo: true, ...json(K.oooShow(meId), {}) }));
  const [hrs, setHrs] = useState<{ from: number; to: number }>(() => ({ from: 7, to: 19, ...json(K.weekHours(meId), {}) }));
  const [add, setAdd] = useState<{ day: string; a: number; b: number } | null>(null), [mv, setMv] = useState<Move | null>(null);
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
  const setHours = (h: { from: number; to: number }) => { if (h.to > h.from) { setHrs(h); LS.set(K.weekHours(meId), JSON.stringify(h)) } };
  if (!days.length) return null;
  const first = days[0]!, last = days[days.length - 1]!, lo = dayNum(first)!;
  const people = data.people.filter(p => !hidden.includes(p.id));
  const shown = data.ooo.filter(o => byId.has(o.person_id) && !hidden.includes(o.person_id))
    .map(o => ({ ...o, days: o.days.filter(d => show[d.type] && d.day >= first && d.day <= last) })).filter(o => o.days.length);
  const hol = new Map([...new Set(days.map(d => d.slice(0, 4)))].flatMap(y => holidays(+y, ov)).map(h => [h.date, h.name]));
  const fedOff = new Set(ov.off ?? []), fed = new Set([...new Set(days.map(d => d.slice(0, 4)))].flatMap(y => observed(+y)).map(h => h.date).filter(d => !fedOff.has(d)));
  const workedOn = (d: string) => data.worked.filter(w => w.day === d && people.some(p => p.id === w.person_id)).map(w => byId.get(w.person_id)!);
  const col = (d: string) => ({ gridColumn: days.indexOf(d) + 2 });
  // The current time in the server's time zone, which decides what today is.
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: data.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':');
  const nowMin = +hm[0]! * 60 + +hm[1]!;

  // All-day lanes: whole days of each entry in the days shown.
  const bars = shown.map(o => ({ o, whole: daysOff(o.days) })).filter(x => x.whole.length)
    .map(x => ({ ...x, s: dayNum(x.whole[0]!.day)!, e: dayNum(x.whole[x.whole.length - 1]!.day)! })).sort((a, b) => a.s - b.s || b.e - a.e);
  const ends: number[] = [];
  const lanes = bars.map(x => { let l = ends.findIndex(e => e < x.s); if (l < 0) { l = ends.length; ends.push(x.e) } else ends[l] = x.e; return { ...x, lane: l } });
  const fedDays = show.hol ? days.filter(d => fed.has(d)) : [];

  const minAt = (e: { clientY: number }, el: HTMLElement) => {
    const r = el.getBoundingClientRect(), m = (e.clientY - r.top) / r.height * 24 * 60;
    return Math.max(0, Math.min(24 * 60, Math.floor(m / STEP) * STEP));
  };
  const dayAt = (x: number) => {
    for (const c of document.querySelectorAll<HTMLElement>('#ooo-week .wk-col[data-date]')) { const r = c.getBoundingClientRect(); if (x >= r.left && x < r.right) return c.dataset.date! }
    return null;
  };

  // Drag in a day's column to add OOO for those hours; a click alone adds an hour.
  const downAdd = (d: string) => (e: RPointerEvent<HTMLDivElement>) => {
    if (adder === null || e.button !== 0 || e.pointerType !== 'mouse' || e.target !== e.currentTarget) return;
    e.preventDefault();
    const el = e.currentTarget, a = minAt(e, el);
    setAdd({ day: d, a, b: a + STEP });
    const move = (ev: PointerEvent) => { const m = minAt(ev, el); setAdd({ day: d, a: Math.min(a, m), b: Math.max(a + STEP, m === a ? a + STEP : Math.max(a, m) + (m > a ? 0 : STEP)) }) };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      const m = minAt(ev, el), x = Math.min(a, m), y = m > a ? m : a === m ? a + 60 : a + STEP;
      setAdd(null);
      open({ person: adder, start: d, end: d, entry: null, days: [{ day: d, type: 'ooo', from: minTime(x), to: minTime(Math.min(24 * 60, y)) }] });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  // Drag a block to move it (a one-day entry may change day), or its bottom edge to change the end.
  const downBlock = (bl: Block, p: CalPerson) => (e: RPointerEvent<HTMLButtonElement>) => {
    if (!p.can_edit || e.button !== 0 || e.pointerType === 'touch') return;
    e.stopPropagation();
    const end = !!(e.target as Element).closest('[data-edge=end]'), colEl = (e.currentTarget.closest('.wk-col') as HTMLElement), y0 = minAt(e, colEl);
    const one = bl.o.start === bl.o.end, x0 = e.clientX, yy0 = e.clientY;
    let moved = false, cur: Move = { id: bl.o.id, day: bl.d.day, a: bl.a, b: bl.b };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - yy0) < 6) return;
      moved = true;
      const k = minAt(ev, colEl) - y0, len = bl.b - bl.a;
      if (end) cur = { ...cur, b: Math.max(bl.a + STEP, Math.min(24 * 60, bl.b + k)) };
      else {
        const a = Math.max(0, Math.min(24 * 60 - len, bl.a + k));
        cur = { ...cur, a, b: a + len, day: (one && dayAt(ev.clientX)) || bl.d.day };
      }
      setMv(cur);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up, true);
      if (!moved) return;
      const eat = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault() };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, true));
      if (cur.day === bl.d.day && cur.a === bl.a && cur.b === bl.b) { setMv(null); return }
      void saveMove(data.ooo.find(o => o.id === bl.o.id) ?? bl.o, bl, cur, p.id === meId ? 'your' : `${p.name}'s`).finally(() => setMv(null));
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, true);
  };

  return <div className="om wkv">
    <div className="wk-cal" id="ooo-week" role="group" aria-label={`Time off, ${dayRange(first, last)}, by the hour`} style={{ '--wk-n': days.length, '--wk-h': hrs.to - hrs.from } as CSSProperties}>
      <div className="wk-head">
        <span></span>
        {days.map(d => <button key={d} className={'wk-dh' + (d === data.today ? ' tdy' : '') + (weekday(dayNum(d)!) > 4 ? ' wkend' : '')} style={col(d)} data-date={d} disabled={adder === null}
          aria-label={`${dayName(d)}${d === data.today ? ', today' : ''}${hol.get(d) ? ', ' + hol.get(d) : ''}. Add time off`}
          onClick={() => adder !== null && open({ person: adder, start: d, end: d, entry: null })}>
          <span className="wk-dw">{DOW[weekday(dayNum(d)!)]!.slice(0, 3)}</span><span className="wk-dn">{+d.slice(8)}</span>
        </button>)}
      </div>
      <div className="wk-all" style={{ gridTemplateRows: `repeat(${(fedDays.length ? 1 : 0) + Math.max(1, ends.length)}, auto)` }}>
        <span className="wk-allh" style={{ gridRow: '1 / -1' }}>all day</span>
        {fedDays.map(d => {
          const w = workedOn(d), n = people.length - w.length;
          return <div key={d} className="wk-fed" style={{ ...col(d), gridRow: 1 }} data-fed={d}>
            <span className="wk-fedn">{`${hol.get(d)} · Holiday for ${n} of ${people.length}`}</span>
            {w.map(p => <span key={p.id} className="wk-worked" data-person={p.id}>{`${firstName(p)} working`}</span>)}
          </div>;
        })}
        {lanes.map(x => {
          const p = byId.get(x.o.person_id)!, real = data.ooo.find(o => o.id === x.o.id)!;
          const lbl = `${p.name}: ${x.o.note ? x.o.note + ', ' : ''}${dayRange(real.start, real.end)}. ${daysLabel(real.days)}`;
          const style = { gridColumn: `${x.s - lo + 2} / ${x.e - lo + 3}`, gridRow: x.lane + 1 + (fedDays.length ? 1 : 0), gridTemplateColumns: `repeat(${x.e - x.s + 1}, 1fr)` } as CSSProperties;
          const lead = <><span className="who-dot" style={{ background: whoColor(p.id) }}></span><span className="om-nm">{firstName(p)}</span></>;
          const txt = <TypeSegs days={x.whole} lo={x.s} hi={x.e} label={x.o.note} time lead={lead} />;
          return p.can_edit
            ? <button key={x.o.id} className="om-bar wk-bar" style={style} data-ooo={x.o.id} aria-label={lbl + '. Change or delete'} onClick={() => open({ person: p.id, start: real.start, end: real.end, entry: real })}>{txt}</button>
            : <span key={x.o.id} className="om-bar wk-bar ro" style={style} data-ooo={x.o.id} role="img" tabIndex={0} aria-label={lbl}>{txt}</span>;
        })}
      </div>
      <div className="wk-scroll" ref={scroll} tabIndex={0} aria-label="Hours; scroll for the rest of the day">
        <div className="wk-grid">
          <div className="wk-gut" aria-hidden="true">{Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: `calc(${i + 1} * var(--wk-hour))` }}>{ampm(minTime((i + 1) * 60))}</span>)}</div>
          {days.map(d => {
            const items = show.ooo ? shown.flatMap(o => o.days.filter(x => x.type === 'ooo' && x.day === d).map(x => ({ o, d: x }))) : [];
            // A block being moved to this day from another shows here; it leaves its old day.
            const moving = mv && mv.day === d ? data.ooo.find(o => o.id === mv.id) : undefined;
            const list = [...items.filter(x => !(mv && x.o.id === mv.id && mv.day !== d)), ...(moving && !items.some(x => x.o.id === moving.id) ? [{ o: moving, d: moving.days.find(x => x.type === 'ooo')! }] : [])];
            const blocks = layout(list.map(x => (mv && x.o.id === mv.id ? { o: x.o, d: { ...x.d, day: d, from: minTime(mv.a), to: minTime(mv.b) } } : x)));
            return <div key={d} className={'wk-col' + (weekday(dayNum(d)!) > 4 ? ' wkend' : '') + (adder !== null ? ' can' : '')} data-date={d} style={col(d)} onPointerDown={downAdd(d)}
              role="group" aria-label={`${dayName(d)}, ${blocks.length ? `${blocks.length} OOO` : 'no OOO'}`}>
              <span className="wk-work" style={{ top: `calc(${timeMin(WORK_FROM)! / 60} * var(--wk-hour))`, height: `calc(${(timeMin(WORK_TO)! - timeMin(WORK_FROM)!) / 60} * var(--wk-hour))` }} aria-hidden="true"></span>
              {add && add.day === d ? <span className="wk-add" style={{ top: `calc(${add.a / 60} * var(--wk-hour))`, height: `calc(${(add.b - add.a) / 60} * var(--wk-hour))` }}>{`${ampm(minTime(add.a))}–${ampm(minTime(add.b))}`}</span> : null}
              {blocks.map(bl => block(bl))}
              {d === data.today ? <span className="wk-now" id="wk-now" style={{ top: `calc(${nowMin / 60} * var(--wk-hour))` }} aria-hidden="true"></span> : null}
            </div>;
          })}
          {/* Real 1px rules, not a gradient: borders snap to device pixels, so none vanish under zoom. */}
          <div className="wk-lines" aria-hidden="true">{Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: `calc(${i + 1} * var(--wk-hour))` }}></span>)}</div>
        </div>
      </div>
    </div>
    <aside className="om-side" aria-label="People and what to show">
      <h4 className="om-h">People · this week</h4>
      <ul className="om-people" id="wk-people">{data.people.map(p => {
        const off = hidden.includes(p.id), mine = data.ooo.filter(o => o.person_id === p.id).flatMap(o => o.days.filter(d => d.day >= first && d.day <= last));
        const nd = offCount(mine), nh = mine.filter(d => d.type === 'ooo').reduce((n, d) => n + (timeMin(d.to)! - timeMin(d.from)!) / 60, 0);
        const sum = [nd ? `${nd}d` : '', nh ? hours(nh).replace(' ', '') : ''].filter(Boolean).join(' · ');
        return <li key={p.id}><button className={'om-p' + (off ? ' off' : '')} data-person={p.id} aria-pressed={!off}
          aria-label={`${p.name}${p.id === meId ? ' (you)' : ''}, ${sum ? `${nd} days off and ${hours(nh)} OOO` : 'no time off'} this week, ${off ? 'hidden' : 'shown'}`}
          onClick={() => hide(off ? hidden.filter(x => x !== p.id) : [...hidden, p.id])}>
          <span className="who-dot" style={{ background: whoColor(p.id) }}></span>
          <span className="om-pn">{p.name}{p.id === meId ? <span className="ooo-you"> (you)</span> : null}</span>
          <span className="om-pd">{sum}</span>
        </button></li>;
      })}</ul>
      <h4 className="om-h">Show</h4>
      <div className="om-shows">
        {(['pto', 'holiday', 'ooo'] as const).map(t => <CheckRow key={t} cls="om-show" id={'wk-' + t} checked={show[t]} onChange={v => setShown({ ...show, [t]: v })} inner={<><i className={'tt-sw ' + t}></i>{t === 'ooo' ? 'OOO (part day)' : TYPE_NAME[t]}</>} />)}
        <CheckRow cls="om-show" id="wk-hol" checked={show.hol} onChange={v => setShown({ ...show, hol: v })} inner={<><i className="tt-sw fed"></i>Federal holidays</>} />
      </div>
      <h4 className="om-h" id="wk-hrs-h">Hours shown</h4>
      <div className="wk-hrs" role="group" aria-labelledby="wk-hrs-h">
        <Select id="wk-from" aria-label="Hours shown from" value={String(hrs.from)} onChange={v => setHours({ ...hrs, from: +v })} options={HOUR_OPTS.slice(0, 24)} />
        <span>to</span>
        <Select id="wk-to" aria-label="Hours shown to" value={String(hrs.to)} onChange={v => setHours({ ...hrs, to: +v })} options={HOUR_OPTS.slice(1)} />
      </div>
    </aside>
  </div>;

  function block(bl: Block) {
    const p = byId.get(bl.o.person_id)!, real = data.ooo.find(o => o.id === bl.o.id)!, f = minTime(bl.a), t = minTime(bl.b);
    const lbl = `${p.name}: OOO ${dayName(bl.d.day)}, ${longSpan(f, t)}${bl.o.note ? ', ' + bl.o.note : ''}`;
    const style = { top: `calc(${bl.a / 60} * var(--wk-hour))`, height: `calc(${(bl.b - bl.a) / 60} * var(--wk-hour))`, left: `${bl.col / bl.cols * 100}%`, width: `${100 / bl.cols}%` };
    const txt = <><span className="wk-bn"><span className="who-dot" style={{ background: whoColor(p.id) }}></span>{firstName(p)}</span>
      <span className="wk-bt">{`${ampm(f)}–${ampm(t)}`}</span>{bl.o.note ? <span className="wk-bt">{bl.o.note}</span> : null}</>;
    const cls = 'wk-b' + (mv?.id === bl.o.id ? ' dragging' : '');
    if (!p.can_edit) return <span key={bl.o.id} className={cls + ' ro'} style={style} data-ooo={bl.o.id} role="img" tabIndex={0} aria-label={lbl} data-tip={lbl}>{txt}</span>;
    return <button key={bl.o.id} className={cls} style={style} data-ooo={bl.o.id} aria-label={lbl + '. Change or delete'} data-tip={lbl}
      onPointerDown={downBlock(bl, p)} onClick={() => open({ person: p.id, start: real.start, end: real.end, entry: real })}>
      {txt}<span className="wk-edge" data-edge="end" aria-hidden="true"></span>
    </button>;
  }
}

/** Save a moved or resized OOO block: its day's new times (and, for a one-day entry, its new day), keeping every other
 * day as it was; on success offer Undo. `o` is the whole entry as loaded: the view's copy holds only the days shown, and
 * a day left out of what's sent would become PTO. */
async function saveMove(o: OooEntry, bl: Block, to: Move, whose: string) {
  const f = minTime(to.a), t = minTime(to.b), day = to.day;
  const days = (day !== bl.d.day ? [{ ...bl.d, day }] : o.days.map(d => (d.day === bl.d.day ? { ...d } : d))).map(d => (d.day === day && d.type === 'ooo' ? { ...d, from: f, to: t } : d));
  const fields = day !== bl.d.day ? { start: day, end: day, days } : { days };
  try {
    const saved = await editOoo(o, fields);
    if (saved) toast(`Moved ${whose} OOO to ${MON[+day.slice(5, 7) - 1]} ${+day.slice(8)}, ${longSpan(f, t)}`, { label: 'Undo', run: () => { void editOoo(saved, { start: o.start, end: o.end, days: o.days }).catch((e: Error) => toast(e.message)) } });
  } catch (e) {
    toast((e as Error).message);
  }
}
