// The OOO tab's Month view (#191, decision 65): weeks as rows from Sunday to Saturday like Google Calendar's month (Monday to Sunday with the week-start option, #530),
// the days of the months either side in grey. Each entry is a bar across its days coloured by type day by day (#207:
// PTO and Holiday solid, part-day OOO a dashed chip with its time), with the person's dot and first name and the note, continuing on the next week's row with square ends; bars stack in lanes, longer and earlier on
// top, and a day with more than fit shows "+N more", listing everyone out that day. The people panel gives each
// person's colour and days off this month, and hides or shows their bars; holidays and each type can be turned off. Editing is the Team view's: click or Enter opens a bar, right-click its menu, dragging across days
// adds OOO, and dragging a bar or its ends moves or resizes it (oooDrag.ts). Fed by the same `calendar` data.
import * as PO from '@radix-ui/react-popover';
import { Fragment, useEffect, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { bareDay, dayNum, holidays, isoDay, MON, monDay, observed, weekday } from '../../../shared/dates';
import { offCount, type DayType } from '../../../shared/timeoff';
import { DOW, pl } from '../model/core';
import { holidayYears, overridesOf } from '../state/holidays';
import { calPick, monthWeeks, weekMonday, weekOrder, type CalData, type CalPerson, type OooEntry } from '../state/ooo';
import { people } from '../state/team';
import { K, LS } from '../state/prefs';
import { CheckRow } from '../ui/controls';
import { inFlow, POP_PAD, usePopClass } from '../ui/menus';
import { Ico } from '../ui/Icon';
import { addMonth, dayRange, type Form } from './Ooo';
import { dayAtCells, oooDrag, pressBlock, withDrag } from './oooDrag';
import { daysLabel, TYPE_NAME, TypeSegs } from './oooTypes';

/** A person's colour, the same wherever the Calendar shows them: a --who-N token by id. */
export const whoColor = (id: number) => `var(--who-${(id - 1) % 9 + 1})`;
/** Bar lanes shown in a week before the rest count as "+N more". */
const LANES = 3;
const monthDayAt = dayAtCells(() => [...document.querySelectorAll<HTMLElement>('#ooo-month .om-day[data-date]')], true);
const firstName = (p: CalPerson) => p.name.split(' ')[0] || p.name;
const json = <T,>(k: string, d: T): T => { try { return (JSON.parse(LS.get(k) ?? 'null') as T | null) ?? d } catch { return d } };

type Show = Record<'hol' | DayType, boolean>;
type Panel = ReturnType<typeof usePanel>;

/** The people panel's choices (#191), shared by Month and Year (#223): who is hidden, and whether holidays and each
 * type show; remembered per person in this browser. */
export function usePanel(meId: number) {
  const [hidden, setHidden] = useState<number[]>(() => json(K.oooHide(meId), []));
  const [show, setShow] = useState<Show>(() => ({ hol: true, pto: true, holiday: true, ooo: true, ...json(K.oooShow(meId), {}) }));
  const hide = (ids: number[]) => { setHidden(ids); LS.set(K.oooHide(meId), JSON.stringify(ids)) };
  const setShown = (s: Show) => { setShow(s); LS.set(K.oooShow(meId), JSON.stringify(s)) };
  return { hidden, show, hide, setShown };
}

/** Each person's colour and days off in the `span` shown, a button hiding or showing them; then what to show. */
export function PeoplePanel({ data, meId, panel: { hidden, show, hide, setShown }, daysOut, span }: { data: CalData; meId: number; panel: Panel; daysOut: (pid: number) => number; span: 'month' | 'year' }) {
  return <aside className="om-side" aria-label="People and what to show">
    <h4 className="om-h">People · days off</h4>
    <ul className="om-people" id="om-people">{data.people.map(p => {
      const off = hidden.includes(p.id), n = daysOut(p.id);
      return <li key={p.id}><button className={'om-p' + (off ? ' off' : '')} data-person={p.id} aria-pressed={!off}
        aria-label={`${p.name}${p.id === meId ? ' (you)' : ''}, ${pl(n, 'day')} off this ${span}, ${off ? 'hidden' : 'shown'}`}
        onClick={() => hide(off ? hidden.filter(x => x !== p.id) : [...hidden, p.id])}>
        <span className="who-dot" style={{ background: whoColor(p.id) }}></span>
        <span className="om-pn">{p.name}{p.id === meId ? <span className="ooo-you"> (you)</span> : null}</span>
        <span className="om-pd">{n}d</span>
      </button></li>;
    })}</ul>
    <h4 className="om-h">Show</h4>
    <div className="om-shows">
      {(['pto', 'holiday', 'ooo'] as const).map(t => <CheckRow key={t} cls="om-show" id={'om-' + t} checked={show[t]} onChange={v => setShown({ ...show, [t]: v })} inner={<><i className={'tt-sw ' + t}></i>{t === 'ooo' ? 'OOO (part day)' : TYPE_NAME[t]}</>} />)}
      <CheckRow cls="om-show" id="om-hol" checked={show.hol} onChange={v => setShown({ ...show, hol: v })} inner={<><i className="tt-sw fed"></i>Federal holidays</>} />
    </div>
  </aside>;
}

/** A day to focus once the Month view shows it: the Year view's click opens Month there (#223). */
export const focusDay = { d: '' };

/** Open the Month view on `day`'s month with `person` shown and `day` focused: a Time off month's click (#567). */
export function openMonth(meId: number, person: number, day: string) {
  const hidden = json<number[]>(K.oooHide(meId), []);
  if (hidden.includes(person)) LS.set(K.oooHide(meId), JSON.stringify(hidden.filter(x => x !== person)));
  focusDay.d = day;
  calPick.set({ ...calPick.get(), month: day.slice(0, 7), week: '', view: 'month' });
}

type Drag = { person: number; a: string; b: string } | null;
interface Seg { o: OooEntry; s: number; e: number; lane: number }

export function OooMonth({ data, month, meId, adder, drag, setDrag, open }: {
  data: CalData; month: string; meId: number; adder: number | null; drag: Drag; setDrag: (d: Drag) => void; open: (f: Form) => void;
}) {
  const panel = usePanel(meId), { hidden, show } = panel;
  useEffect(() => {
    const el = focusDay.d && document.querySelector<HTMLElement>(`#ooo-month .om-day[data-date="${focusDay.d}"]`);
    if (el) { focusDay.d = ''; el.focus() }
  });
  const pv = oooDrag.use(), ov = overridesOf(holidayYears.use());
  const mon = weekMonday(people.use()), [from, to] = monthWeeks(month, mon), lo = dayNum(from)!, hi = dayNum(to)!, m1 = month + '-01';
  const mEnd = isoDay(dayNum(addMonth(month, 1) + '-01')! - 1), popCls = usePopClass('menu om-pop');
  const years = [...new Set([from.slice(0, 4), to.slice(0, 4)])];
  const hol = new Map(years.flatMap(y => holidays(+y, ov)).map(h => [h.date, h.name]));
  // Federal holidays (#208, #209) say how many of the people shown have them as Holiday, and who worked them.
  const fedOff = new Set(ov.off ?? []), fed = new Set(years.flatMap(y => observed(+y)).map(h => h.date).filter(d => !fedOff.has(d)));
  const seen = data.people.filter(p => !hidden.includes(p.id));
  const workedOn = (d: string) => seen.filter(p => data.worked.some(w => w.day === d && w.person_id === p.id));
  const byId = new Map(data.people.map(p => [p.id, p]));
  // A bar being dragged is drawn at its new days, even after the drag turned the month; one that would overlap
  // stays put (the Team view's rule).
  // Types turned off in the panel leave their days out; an entry with none left isn't drawn.
  const shown = withDrag(data.ooo, pv).filter(o => byId.has(o.person_id) && !hidden.includes(o.person_id))
    .map(o => ({ ...o, days: o.days.filter(d => show[d.type]) })).filter(o => o.days.length);
  const [da, db] = drag && drag.person === adder ? (drag.a < drag.b ? [drag.a, drag.b] : [drag.b, drag.a]) : ['', ''];
  const outOn = (d: string) => shown.filter(o => o.start <= d && o.end >= d);
  const weeks: number[] = [];
  for (let w = lo; w <= hi; w += 7) weeks.push(w);
  // Days off: PTO and Holiday working days in the month; part-day OOO isn't one (#207).
  const daysOut = (pid: number) => data.ooo.filter(o => o.person_id === pid)
    .reduce((n, o) => n + offCount(o.days.filter(d => d.day >= m1 && d.day <= mEnd)), 0);

  return <div className={'om' + (drag ? ' adding' : '')}>
    <div className="om-cal" id="ooo-month" role="group" aria-label={`Out of office, ${MON[+month.slice(5) - 1]} ${month.slice(0, 4)}, by week`}>
      <div className="om-dows" aria-hidden="true">{weekOrder(mon).map(i => <span key={DOW[i]}>{DOW[i]!.slice(0, 3)}</span>)}</div>
      {weeks.map(week)}
    </div>
    <PeoplePanel data={data} meId={meId} panel={panel} daysOut={daysOut} span="month" />
  </div>;

  function week(w: number) {
    const we = w + 6;
    // Lanes: by first day in the week, then longest first; each in the first lane free across its days.
    const segs: Seg[] = [], ends: number[] = [];
    for (const o of shown.filter(x => dayNum(x.start)! <= we && dayNum(x.end)! >= w)
      .map(x => ({ o: x, s: Math.max(dayNum(x.start)!, w), e: Math.min(dayNum(x.end)!, we) }))
      .sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s) || a.o.id - b.o.id)) {
      let lane = ends.findIndex(e => e < o.s);
      if (lane < 0) { lane = ends.length; ends.push(o.e) } else ends[lane] = o.e;
      segs.push({ ...o, lane });
    }
    const more = (n: number) => segs.filter(s => s.lane >= LANES && s.s <= n && s.e >= n).length;
    return <div className="om-week" key={w}>
      {[0, 1, 2, 3, 4, 5, 6].map(i => day(w + i, i + 1, more(w + i)))}
      {segs.filter(s => s.lane < LANES).map(s => bar(s, w))}
    </div>;
  }

  function day(n: number, col: number, more: number) {
    const d = isoDay(n), name = show.hol ? hol.get(d) : undefined, inMonth = d.startsWith(month), first = d.endsWith('-01');
    const cls = ['om-day', !inMonth && 'out', weekday(n) > 4 && 'wk', name && 'hol', d === data.today && 'tdy', d >= da && d <= db && 'drag'].filter(Boolean).join(' ');
    const out = outOn(d);
    const lbl = `${DOW[weekday(n)]}, ${monDay(d)}${d === data.today ? ', today' : ''}${name ? ', ' + name : ''}${out.length ? `, ${out.length} out` : ''}${adder !== null ? '. Enter adds time off' : ''}`;
    // Mouse only, as in the Team view: on touch the page scrolls, and Add time off is the way in.
    const down = (e: RPointerEvent) => { if (adder !== null && e.button === 0 && e.pointerType === 'mouse') { e.preventDefault(); setDrag({ person: adder, a: d, b: d }) } };
    return <Fragment key={d}>
      <div className={cls} data-date={d} style={{ gridColumn: col }} role="button" tabIndex={0} aria-label={lbl}
        onPointerDown={down} onPointerOver={() => { if (drag && drag.person === adder) setDrag({ ...drag, b: d }) }}
        onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && adder !== null && e.target === e.currentTarget) { e.preventDefault(); open({ person: adder, start: d, end: d, entry: null }) } }}>
        <span className="om-dn">{first ? bareDay(d) : +d.slice(8)}</span>
        {name ? <span className="om-hn">{name}</span> : null}
        {name && fed.has(d) ? <span className="om-hc">{`Holiday for ${seen.length - workedOn(d).length} of ${seen.length}`}</span> : null}
        {name && fed.has(d) ? workedOn(d).map(p => <span key={p.id} className="wk-worked om-wk" data-person={p.id}>{`${p.name.split(' ')[0] || p.name} working`}</span>) : null}
      </div>
      {more ? moreDay(d, col, more, out) : null}
    </Fragment>;
  }

  function moreDay(d: string, col: number, n: number, out: OooEntry[]) {
    return <PO.Root>
      <PO.Trigger asChild><button className="om-more" style={{ gridColumn: col }} data-more={d} aria-label={`${n} more out on ${dayRange(d, d)}. Show everyone`}>+{n}<span className="om-more-w"> more</span></button></PO.Trigger>
      <PO.Portal><PO.Content className={popCls} role="dialog" aria-label={`Out on ${dayRange(d, d)}`} side="bottom" align="start" sideOffset={4} collisionPadding={POP_PAD} style={inFlow('popover')}>
        <p className="om-pop-h">{`Out on ${dayRange(d, d)}`}</p>
        <ul className="om-pop-l">{out.map(o => {
          const p = byId.get(o.person_id)!;
          return <li key={o.id}><span className="who-dot" style={{ background: whoColor(p.id) }}></span>{p.name}{o.note ? ` · ${o.note}` : ''}
            {p.can_edit ? <PO.Close asChild><button className="lnk" data-ooo-open={o.id} onClick={() => open({ person: p.id, start: o.start, end: o.end, entry: data.ooo.find(x => x.id === o.id)! })}>Open</button></PO.Close> : null}</li>;
        })}</ul>
      </PO.Content></PO.Portal>
    </PO.Root>;
  }

  function bar(seg: Seg, w: number) {
    const { o } = seg, p = byId.get(o.person_id)!, real = data.ooo.find(x => x.id === o.id) ?? pv!.o;
    const lbl = `${p.name}: ${o.note ? o.note + ', ' : ''}${dayRange(o.start, o.end)}. ${daysLabel(o.days)}${o.source ? '. From their calendar' : ''}`;
    const cl = dayNum(o.start)! < w, cr = dayNum(o.end)! > w + 6;
    const cls = 'om-bar' + (cl ? ' cl' : '') + (cr ? ' cr' : '') + (pv?.id === o.id ? (pv.bad ? ' dragging bad' : ' dragging') : '');
    // Coloured by type, day by day (#207); the person is the dot in their colour and their first name.
    const style = { gridColumn: `${seg.s - w + 1} / ${seg.e - w + 2}`, gridRow: seg.lane + 2, gridTemplateColumns: `repeat(${seg.e - seg.s + 1}, 1fr)` } as CSSProperties;
    const lead = <><span className="who-dot" style={{ background: whoColor(p.id) }}></span>{o.source ? <Ico n="calendar" c="ooo-syn" /> : null}<span className="om-nm">{firstName(p)}</span></>;
    const txt = <TypeSegs days={o.days} lo={seg.s} hi={seg.e} label={o.note} time lead={lead} />;
    if (!p.can_edit) return <span key={o.id} className={cls + ' ro'} style={style} data-ooo={o.id} role="img" tabIndex={0} aria-label={lbl}>{txt}</span>;
    const whose = p.id === meId ? 'your' : `${p.name}'s`;
    return <button key={o.id} className={cls + ' mv'} style={style} data-ooo={o.id} aria-label={lbl + (o.source ? '. View' : '. Change or delete')}
      onPointerDown={e => pressBlock(e, real, whose, monthDayAt)} onClick={() => open({ person: p.id, start: real.start, end: real.end, entry: real })}>
      {cl ? null : <span className="ooo-h l" data-edge="start" aria-hidden="true"></span>}{txt}{cr ? null : <span className="ooo-h r" data-edge="end" aria-hidden="true"></span>}
    </button>;
  }
}
