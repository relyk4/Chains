// The Calendar's OOO tab (#103): the month as a grid, one row per person in the team and one column per day, weekends
// shaded and the team's holidays (#104) marked on every row. Drag across your own row (or, as a PM or admin, anyone's
// in your team) or use Add time off to mark days out, each working day OOO (part of the day), PTO or Holiday (#207);
// click a block to change or delete it. The server decides who may
// change what (`can_edit`). On a phone the grid scrolls sideways under the names. Floating holidays (#149): Holiday days use
// them; each row shows what's left this year, and from 1 November a reminder names who still has days to use.
import { withKey } from '../state/shortcuts';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type PointerEvent as RPointerEvent } from 'react';
import { dayNum, holidays, isoDay, monDay, observed, weekday } from '../../../shared/dates';
import { DAY_TYPES, fmtTime, fullDay, hoursOf, minTime, offCount, OOO_FROM, OOO_TO, tally, timeMin, workingDays, type DaySpec, type DayType, type Half } from '../../../shared/timeoff';
import { holidayYears, overridesOf } from '../state/holidays';
import { addOoo, calendar, calPick, deleteOoo, editOoo, fedOf, oooCapNote, showCal, weekMonday, weekOf, workedBy, type Bank, type CalData, type CalPerson, type OooEntry } from '../state/ooo';
import { FedCell, FedChip, Pips } from './HolidayBank';
import { people } from '../state/team';
import { HolidaysDialog } from './Holidays';
import { SubscribeDialog } from './Subscribe';
import { CalSyncDialog, SyncedEntry } from './CalSync';
import { checkPto, type PtoCheck } from '../state/timeoff';
import { IconButton, Segmented } from '../ui/controls';
import { Check, Item, Sep } from '../ui/menus';
import { Meter, RowMenu } from '../ui/parts';
import { DateField } from '../ui/DateField';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { DOW, MONTHS, pl } from '../model/core';
import { dayAtCells, oooDrag, pressBlock, withDrag } from './oooDrag';
import { OooMonth, whoColor } from './OooMonth';
import { OooYear } from './OooYear';
import { OooWeek, useWeekDays } from './OooWeek';
import { dayName, daysFrom, daysLabel, hours, NO_WORK, TypeLegend, TypeSegs, TYPE_NAME, usesText } from './oooTypes';
import { planOf } from '../model/plan';
import { planPick, showPlan } from '../state/plan';
import { sprints } from '../state/sprints';
import { PiDialog, PlanNav, PlanView, ZoomPick } from './Plan';

const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const short = (s: string) => SHORT.format(new Date(s + 'T00:00:00Z'));
/** "Dec 1" or "Dec 1 to Dec 5". */
export const dayRange = (a: string, b: string) => (a === b ? short(a) : `${short(a)} to ${short(b)}`);
/** YYYY-MM moved by k months. */
export const addMonth = (m: string, k: number) => { const [y, n] = m.split('-').map(Number); return new Date(Date.UTC(y!, n! - 1 + k, 1)).toISOString().slice(0, 7) };
const monthLabel = (m: string) => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
/** "Nov 29 – Dec 5, 2026"; "Dec 4, 2026" for one day. */
const weekLabel = (ds: string[]) => { const a = ds[0], b = ds[ds.length - 1]; return !a || !b ? '' : a === b ? `${monDay(a)}, ${a.slice(0, 4)}` : `${monDay(a)}${a.slice(0, 4) !== b.slice(0, 4) ? ', ' + a.slice(0, 4) : ''} – ${monDay(b)}, ${b.slice(0, 4)}` };
/** The Team grid's day under the pointer: its header cells span the columns. */
const teamDayAt = dayAtCells(() => [...document.querySelectorAll<HTMLElement>('#ooo-grid thead th[data-date]')]);
/** Scroll a grid sideways so `sel` (today's sprint band or day) sits just right of the sticky names, unless it is in
 * view already: clear of the PI plan's sticky total column too, which would cover its last words. */
export function showToday(box: HTMLElement | null, sel: string) {
  const el = box?.querySelector<HTMLElement>(sel), who = box?.querySelector<HTMLElement>('thead .ooo-who');
  if (!box || !el) return;
  const tot = box.querySelector<HTMLElement>('thead .plan-tot'), b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
  const left = b.left + (who?.offsetWidth ?? 0), right = b.right - (tot?.offsetWidth ?? 0);
  if (r.left < left || r.right > right) box.scrollLeft += r.left - left;
}

/** While a block is dragged (#189): its new days and working days, or why it can't go there. */
function DragHint() {
  const pv = oooDrag.use();
  return pv ? <p className={'ooo-hint' + (pv.bad ? ' bad' : '')} id="ooo-hint" role="status">{pv.hint}</p> : null;
}

/** What the form edits: a new entry for a person, or an existing one; `days`: types to start a new one with (the Week
 * view's drag in the hour grid gives OOO with its times). */
export interface Form { person: number; start: string; end: string; entry: OooEntry | null; days?: DaySpec[] }

export function Ooo() {
  const data = calendar.use(), pick = calPick.use(), ps = people.use(), list = sprints.use(), pp = planPick.use();
  // The week's first day picked, else today in this month (a phone starts there), else the 1st.
  const start = pick.view === 'week' && pick.month ? pick.week || (data?.today.startsWith(pick.month) ? data.today : pick.month + '-01') : '', mon = weekMonday(ps), wk = useWeekDays(ps?.me.id ?? 0, start, mon);
  const [form, setForm] = useState<Form | null>(null), [holOpen, setHolOpen] = useState(false), [subOpen, setSubOpen] = useState(false), [piOpen, setPiOpen] = useState(false), [csOpen, setCsOpen] = useState(false);
  // On a phone the people and filter panel is folded away behind a toolbar button (#249).
  const [filt, setFilt] = useState(false);
  const [drag, setDrag] = useState<{ person: number; a: string; b: string } | null>(null);
  // A drag ends wherever the button is let go, so the form opens from a window listener.
  useEffect(() => {
    if (!drag) return;
    const up = () => { const [s, e] = drag.a < drag.b ? [drag.a, drag.b] : [drag.b, drag.a]; setDrag(null); setForm({ person: drag.person, start: s, end: e, entry: null }) };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, [drag]);
  if (!data || !ps) return <p className="muted">Loading the calendar…</p>;
  const mine = data.people.filter(p => p.can_edit), me = ps.me;
  const teams = me.role === 'admin' ? ps.teams : [];
  // The Team tab plans a PI or a sprint (#227); Month zoom, or a team with no sprints, is the month grid.
  const isTeam = pick.view === 'team', plan = isTeam && list ? planOf(list.sprints, list.pis, pp, data.today) : null;
  const ready = plan && data.from === plan.from && data.to === plan.to;
  const add = () => {
    const own = mine.find(p => p.id === me.id) ?? mine[0]!;
    const d = plan ? (data.today >= plan.from && data.today <= plan.to ? data.today : plan.from) : pick.month === data.today.slice(0, 7) ? data.today : pick.month + '-01';
    setForm({ person: own.id, start: d, end: d, entry: null });
  };
  const adder = (mine.find(p => p.id === me.id) ?? mine[0])?.id ?? null;
  const isWeek = pick.view === 'week', isYear = pick.view === 'year', step = (n: number) => isoDay(dayNum(wk.days[0] ?? start)! + n);
  const todayWk = wk.step === 7 ? weekOf(data.today, mon) : data.today;
  const side = pick.view === 'week' || pick.view === 'month' || pick.view === 'year';
  return <section className={'ooo' + (filt ? ' filt-open' : '')} aria-label="Out of office">
    <div className="cal-bar" role="toolbar" aria-label={plan ? (plan.zoom === 'pi' ? 'PI' : 'Sprint') : isWeek ? 'Week' : isYear ? 'Year' : 'Month'}>
      {plan && list ? <PlanNav list={list} plan={plan} today={data.today} /> : <>
      <IconButton icon="chev-left" className="quiet" id="cal-prev" label={isWeek ? 'Previous week' : isYear ? 'Previous year' : 'Previous month'} tip={withKey(isWeek ? 'Previous week' : isYear ? 'Previous year' : 'Previous month', 'prev')} onClick={() => showCal(isWeek ? { week: step(-wk.step) } : { month: addMonth(pick.month, isYear ? -12 : -1) })} />
      <h3 className="cal-month" id="cal-month" aria-live="polite">{isWeek ? weekLabel(wk.days) : isYear ? pick.month.slice(0, 4) : monthLabel(pick.month)}</h3>
      <IconButton icon="chev-right" className="quiet" id="cal-next" label={isWeek ? 'Next week' : isYear ? 'Next year' : 'Next month'} tip={withKey(isWeek ? 'Next week' : isYear ? 'Next year' : 'Next month', 'next')} onClick={() => showCal(isWeek ? { week: step(wk.step) } : { month: addMonth(pick.month, isYear ? 12 : 1) })} />
      <button className="btn sm" id="cal-today" disabled={isWeek ? (wk.step === 7 ? weekOf(wk.days[0] ?? data.today, mon) === weekOf(data.today, mon) : wk.days.includes(data.today)) : isYear ? pick.month.slice(0, 4) === data.today.slice(0, 4) : pick.month === data.today.slice(0, 7)} onClick={() => showCal(isWeek ? { week: todayWk } : { month: data.today.slice(0, 7) })}>Today</button>
      </>}
      {isWeek && wk.step === 7 ? <Segmented id="wk-mode" aria-label="Days" attr="data-mode" value={wk.mode} onPick={wk.setMode} choices={[{ v: '7', label: '7 days', tip: mon ? 'Monday to Sunday' : 'Sunday to Saturday' }, { v: '5', label: 'Work week', tip: 'Monday to Friday' }]} /> : null}
      {isTeam && list?.sprints.length ? <ZoomPick value={plan?.zoom ?? 'month'} onPick={z => showPlan({ zoom: z })} /> : null}
      {teams.length > 1 ? <Select id="cal-team" className="cal-team" aria-label="Team" value={String(data.team_id ?? '')} onChange={v => showCal({ team: v ? +v : null })}
        options={[...(me.team_id === null ? [{ v: '', l: 'Just me' }] : []), ...teams.map(t => ({ v: String(t.id), l: t.name }))]} /> : null}
      <span className="grow"></span>
      <button className="btn pri" id="ooo-add" aria-label="Add time off" disabled={!mine.length} onClick={add}><Ico n="plus" /><span className="bl">Add time off</span></button>
      {side ? <IconButton icon="filter" className="quiet cal-filt" id="cal-filt" label={filt ? 'Hide people and filters' : 'People and filters'} aria-expanded={filt} onClick={() => setFilt(!filt)} /> : null}
      <CalMore tip="More: holidays, subscribe, display">
        {isTeam && list?.can_setup && list.team_id !== null ? <><Item id="plan-edit" data-m="plan-edit" onSelect={() => setPiOpen(true)}><Ico n="pencil" />Edit sprints…</Item><Sep /></> : null}
        <Item id="hol-btn" data-m="hol" onSelect={() => setHolOpen(true)}><Ico n="flag" />Holidays…</Item>
        <Item id="feed-btn" data-m="feed" tip="Show your team's time off in your own calendar app" onSelect={() => setSubOpen(true)}><Ico n="link" />Subscribe…</Item>
        <Item id="cs-btn" data-m="calsync" tip="Bring time off in from your own Google, Outlook or other calendar" onSelect={() => setCsOpen(true)}><Ico n="calendar" />Sync my calendar…</Item>
        {plan ? <><Sep /><Check id="plan-wk" checked={pp.weekends} onSelect={() => showPlan({ weekends: !pp.weekends })}>Show weekends</Check></> : null}
      </CalMore>
    </div>
    {me.team_id === null && data.team_id === null ? <p className="cal-note" id="ooo-noteam"><Ico n="info" /><span>You are not on a team yet, so only your own days show. Ask your PM to add you to a team.</span></p> : null}
    <CapNote data={data} meId={me.id} />
    <Remind data={data} meId={me.id} />
    <div className="ooo-wrap">{isWeek || isYear ? null : <DragHint />}{isWeek
      ? <OooWeek data={data} days={wk.days} meId={me.id} adder={adder} open={setForm} />
      : isYear ? <OooYear data={data} year={+pick.month.slice(0, 4)} meId={me.id} />
      : pick.view === 'month' ? <OooMonth data={data} month={pick.month} meId={me.id} adder={adder} drag={drag} setDrag={setDrag} open={setForm} />
      : plan && list ? (ready ? <PlanView data={data} list={list} plan={plan} weekends={pp.weekends} drag={drag} setDrag={setDrag} open={setForm} meId={me.id} /> : <p className="muted">Loading the plan…</p>)
      : <Grid data={data} month={pick.month} drag={drag} setDrag={setDrag} open={setForm} meId={me.id} />}</div>
    {isYear ? null : <TypeLegend extra={pick.view === 'team' ? <span><span className="hb-pips" aria-hidden="true"><i className="hb-p fed"></i><i className="hb-p other"></i><i className="hb-p left"></i></span>Holiday bank</span> : null} />}
    {form?.entry?.source ? <SyncedEntry entry={form.entry} onClose={() => setForm(null)} onSettings={form.entry.person_id === me.id ? () => { setForm(null); setCsOpen(true) } : undefined} />
      : form ? <OooForm key={form.entry?.id ?? 'new'} form={form} people={mine} data={data} onClose={() => setForm(null)} /> : null}
    {csOpen ? <CalSyncDialog onClose={() => setCsOpen(false)} /> : null}
    {subOpen ? <SubscribeDialog onClose={() => setSubOpen(false)} /> : null}
    {holOpen ? <HolidaysDialog year={+pick.month.slice(0, 4)} onClose={() => setHolOpen(false)} /> : null}
    {piOpen && list ? <PiDialog list={list} onClose={() => setPiOpen(false)} /> : null}
  </section>;
}

/** The Calendar tabs' one overflow menu: the rarely used actions, their dialogs and display options. */
export function CalMore({ tip, children }: { tip: string; children: ReactNode }) {
  return <RowMenu id="cal-more" label="More" tip={tip} triggerId="cal-more-btn" size="md">{children}</RowMenu>;
}

/** After an OOO change that moved someone's capacity (#106): "This reduces your Sprint 14 capacity from 10 to 7 SP". */
function CapNote({ data, meId }: { data: CalData; meId: number }) {
  const n = oooCapNote.use();
  if (!n) return null;
  const whose = n.person === meId ? 'your' : `${data.people.find(p => p.id === n.person)?.name ?? 'their'}'s`;
  const text = n.moves.map(m => `${m.to < m.from ? 'reduces' : 'raises'} ${whose} ${m.sprint} capacity from ${m.from} to ${m.to} SP${m.auto ? `; planned follows: now ${m.planned_sp} SP` : ''}`).join(', and ');
  return <div className="cal-note" role="status" id="ooo-capnote">
    <Ico n="alert" /><p>This {text}.</p>
    <IconButton icon="x" className="quiet sm" label="Dismiss" onClick={() => oooCapNote.set(null)} />
  </div>;
}

/** "1 Holiday day" / "2 Holiday days". */
const holDays = (n: number) => `${n} Holiday ${n === 1 ? 'day' : 'days'}`;
const byDay = (d: string) => short(d).replace(/^(\w+) 0?/, '$1 ');

/** From 1 November (#149, #208): "1 Holiday day left, use by Dec 31", and for a PM or admin, who on the team still has
 * days. Nothing carries into next year. */
function Remind({ data, meId }: { data: CalData; meId: number }) {
  const r = data.bank.reminder;
  if (!r) return null;
  const own = r.people.find(p => p.person_id === meId), others = r.people.filter(p => p.person_id !== meId), by = byDay(r.by);
  return <div className="cal-note" role="status" id="fl-remind">
    <Ico n="sun" /><p>
      {own ? `${holDays(own.left)} left, use by ${by}.` : null}
      {own && others.length ? ' ' : null}
      {others.length ? `Still to use: ${others.map(p => `${p.name} (${p.left})`).join(', ')}.` : null}
    </p>
  </div>;
}

function Grid({ data, month, drag, setDrag, open, meId }: { data: CalData; month: string; drag: { person: number; a: string; b: string } | null; setDrag: (d: { person: number; a: string; b: string } | null) => void; open: (f: Form) => void; meId: number }) {
  // The month's days (the data may be the Month view's wider range for a moment after switching).
  const lo = dayNum(month + '-01')!, days: number[] = [];
  for (let n = lo; isoDay(n).startsWith(month); n++) days.push(n);
  // The same rule as the server's (shared/dates.ts), with the admins' changes for the years loaded.
  const ov = overridesOf(holidayYears.use()), hol = new Map(holidays(+month.slice(0, 4), ov).map(h => [h.date, h.name]));
  // Federal holidays (#208) are booked as Holiday on each row and can be marked worked; closure days can't.
  const fedOff = new Set(ov.off ?? []), fed = new Set(observed(+month.slice(0, 4)).map(h => h.date).filter(d => !fedOff.has(d)));
  const cls = (n: number) => [weekday(n) > 4 && 'wk', hol.has(isoDay(n)) && 'hol', isoDay(n) === data.today && 'tdy'].filter(Boolean).join(' ') || undefined;
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => showToday(scroller.current, 'thead th.tdy'), [month]);
  return <div className="ooo-scroll" ref={scroller}>
    <table className="ooo-g" id="ooo-grid" aria-label={`Out of office, ${monthLabel(month)}`}>
      <thead><tr>
        <th scope="col" className="ooo-who">Person</th>
        {days.map(n => {
          const d = isoDay(n), name = hol.get(d), lbl = `${DOW[weekday(n)]} ${+d.slice(8)}${d === data.today ? ', today' : ''}${name ? ', ' + name : ''}`;
          const th = <th key={n} scope="col" className={cls(n)} data-date={d} aria-label={lbl}><span className="ooo-dw">{DOW[weekday(n)]![0]}</span><span className="ooo-dn">{+d.slice(8)}</span></th>;
          return name ? <Tip key={n} tip={name}>{th}</Tip> : th;
        })}
        <Tip tip="Days off this month: PTO, Holiday, and federal holidays not worked"><th scope="col" className="ooo-off" aria-label="Days off this month">Off</th></Tip>
      </tr></thead>
      <tbody>{data.people.map(p => <Row key={p.id} p={p} you={p.id === meId} bank={data.bank.people.find(b => b.person_id === p.id)} days={days} cls={cls} hol={hol} fed={fedOf(data, p.id, fed)} worked={new Set(data.worked.filter(w => w.person_id === p.id).map(w => w.day))} ooo={data.ooo.filter(o => o.person_id === p.id)} drag={drag?.person === p.id ? drag : null} setDrag={setDrag} open={open} />)}</tbody>
    </table>
  </div>;
}

/** Days off from `lo` to `hi` (#209): PTO and Holiday working days, and federal holidays they didn't work. */
export const daysOff = (ooo: readonly OooEntry[], fed: ReadonlySet<string>, worked: ReadonlySet<string>, lo: string, hi: string) =>
  offCount(ooo.flatMap(o => o.days.filter(x => x.day >= lo && x.day <= hi))) + [...fed].filter(d => d >= lo && d <= hi && !worked.has(d)).length;

/** One person's row of the Team grid; `days` may skip some (the PI plan hides weekends, #227). */
export function Row({ p, you, bank, days, cls, hol, fed, worked, ooo, drag, setDrag, open }: {
  p: CalPerson; you: boolean; bank: Bank | undefined; days: number[]; cls: (n: number) => string | undefined; hol: ReadonlyMap<string, string>; fed: ReadonlySet<string>; worked: ReadonlySet<string>; ooo: OooEntry[]; drag: { a: string; b: string } | null;
  setDrag: (d: { person: number; a: string; b: string } | null) => void; open: (f: Form) => void;
}) {
  const [da, db] = drag ? (drag.a < drag.b ? [drag.a, drag.b] : [drag.b, drag.a]) : ['', ''];
  // Mouse only: on a touch screen the grid scrolls, and Add OOO is the way in.
  const down = (d: string) => (e: RPointerEvent) => { if (p.can_edit && e.button === 0 && e.pointerType === 'mouse') { e.preventDefault(); setDrag({ person: p.id, a: d, b: d }) } };
  // A block being dragged (#189) is drawn at its new days, even in a month the drag turned to; one that would
  // overlap stays put, marked.
  const pv = oooDrag.use(), shown = withDrag(ooo, pv, p.id);
  const whose = you ? 'your' : `${p.name}'s`;
  const cells = [];
  const off = daysOff(ooo, fed, worked, isoDay(days[0]!), isoDay(days[days.length - 1]!));
  // Hidden days (weekends in the plan) leave gaps: a block spans the shown columns its days cover.
  const gaps = days[days.length - 1]! - days[0]! + 1 !== days.length;
  // A block sits over its days' cells, which keep their own shading: weekends and holidays inside it stay as they are.
  let under = 0;
  for (let i = 0; i < days.length; i++) {
    const n = days[i]!, d = isoDay(n), o = shown.find(x => x.start <= d && x.end >= d);
    // A federal holiday inside a block keeps its chip, over the block (#589).
    const chip = o && fed.has(d) && !worked.has(d) ? <FedChip p={p} day={d} name={hol.get(d)!} worked={false} bank={bank} inside /> : null, booked = chip ? 'booked' : undefined;
    if (n <= under) { cells.push(<td key={n} className={[cls(n), chip && 'fed'].filter(Boolean).join(' ') || undefined} data-date={d} data-tip={hol.get(d)} data-fed={booked}>{chip}</td>); continue }
    if (o) {
      let j = i;
      while (j + 1 < days.length && days[j + 1]! <= dayNum(o.end)!) j++;
      const last = days[j]!, span = j - i + 1, real = ooo.find(x => x.id === o.id) ?? pv!.o;
      const lbl = `${p.name}: ${o.note ? o.note + ', ' : ''}${dayRange(o.start, o.end)}. ${daysLabel(o.days)}${o.source ? '. From their calendar' : ''}`;
      // PTO and Holiday days are solid blocks, OOO a clock pill (#207); the note shows on the first block.
      // A whole-day PTO block without a note says PTO rather than showing an empty bar (a half day shows AM or PM).
      const lead = o.days.find(x => x.type !== 'ooo' && x.day >= d && x.day <= isoDay(last));
      const note = o.note || (lead?.type === 'pto' && !lead.half ? TYPE_NAME.pto : undefined);
      const txt = <TypeSegs days={o.days} lo={n} hi={last} label={note} time={false} at={gaps ? k => days.indexOf(k, i) - i : undefined} />;
      const cl = (o.days.length ? '' : ' none') + (pv?.id === o.id ? (pv.bad ? ' dragging bad' : ' dragging') : '');
      const style = { gridTemplateColumns: `repeat(${span}, 1fr)`, '--span': span } as CSSProperties, one = span === 1 ? ' one' : '';
      cells.push(<td key={n} className={'ooo-c' + (cls(n) ? ' ' + cls(n) : '') + (chip ? ' fed' : '')} data-date={d} data-fed={booked}>
        {chip}<Tip tip={pv ? undefined : lbl}>{p.can_edit
          ? <button className={'ooo-b tt mv' + cl + one} style={style} data-ooo={o.id} aria-label={lbl + (o.source ? '. View' : '. Change or delete')} onPointerDown={e => pressBlock(e, real, whose, teamDayAt)} onClick={() => open({ person: p.id, start: real.start, end: real.end, entry: real })}>
            <span className="ooo-h l" data-edge="start" aria-hidden="true"></span>{o.source ? <Ico n="calendar" c="ooo-syn" /> : null}{txt}<span className="ooo-h r" data-edge="end" aria-hidden="true"></span></button>
          : <span className={'ooo-b tt ro' + cl + one} style={style} data-ooo={o.id} role="img" tabIndex={0} aria-label={lbl}>{o.source ? <Ico n="calendar" c="ooo-syn" /> : null}{txt}</span>}</Tip>
      </td>);
      under = last;
      continue;
    }
    if (fed.has(d)) { cells.push(<FedCell key={n} p={p} day={d} name={hol.get(d)!} worked={worked.has(d)} bank={bank} cls={cls(n)} />); continue }
    const c = [cls(n), drag && d >= da && d <= db && 'drag'].filter(Boolean).join(' ') || undefined;
    // A holiday names itself on hover in every row (the shared data-tip layer: a month has a hundred or more cells).
    cells.push(<td key={n} className={c} data-date={d} data-tip={hol.get(d)} onPointerDown={down(d)} onPointerEnter={() => { if (drag) setDrag({ person: p.id, a: drag.a, b: d }) }}></td>);
  }
  return <tr data-person={p.id} className={p.can_edit ? 'can' : undefined}>
    <th scope="row" className="ooo-who"><span className="ooo-nm"><span className="who-dot" style={{ background: whoColor(p.id) }}></span>{p.name}{you ? <span className="ooo-you"> (you)</span> : null}</span>
      {bank ? <Pips b={bank} /> : null}</th>
    {cells}
    <td className="ooo-off" data-off={off}>{off ? `${off}d` : <span className="muted">0</span>}</td>
  </tr>;
}

const TYPE_CHOICES = DAY_TYPES.map(t => ({ v: t, label: TYPE_NAME[t] }));
// Half-day PTO (#202): '' is the whole day.
const HALF_CHOICES: { v: Half | ''; label: string }[] = [{ v: '', label: 'Full day' }, { v: 'am', label: 'Morning' }, { v: 'pm', label: 'Afternoon' }];
// Quarter hours for OOO's from and to (#207): from 12:00 AM to 11:45 PM.
const TIMES = Array.from({ length: 96 }, (_, i) => minTime(i * 15)).map(t => ({ v: t, l: fmtTime(t) }));

/** Add time off, or change an entry (#207): who, the first and last day, a type for each working day in between (OOO
 * with a from and a to time, PTO or Holiday), set one by one or all at once, the live total, and a note. Weekends and
 * the team's holidays are listed but not counted. One working day shows just its type and, for OOO, the times. */
function OooForm({ form, people: ps, data, onClose }: { form: Form; people: CalPerson[]; data: CalData; onClose: () => void }) {
  const [person, setPerson] = useState(form.person), [start, setStart] = useState(form.start), [end, setEnd] = useState(form.end);
  const [specs, setSpecs] = useState<Record<string, DaySpec>>(() => Object.fromEntries((form.entry?.days ?? form.days ?? []).map(d => [d.day, d])));
  const [all, setAll] = useState<DayType>(() => { const t = form.entry?.days[0]?.type; return t && form.entry!.days.every(d => d.type === t) ? t : 'pto' });
  const [note, setNote] = useState(form.entry?.note ?? ''), [refused, setRefused] = useState({ at: '', msg: '' }), [busy, setBusy] = useState(false);
  const dirty = Object.keys(specs).length !== (form.entry?.days.length ?? 0) || (form.entry ? false : all !== 'pto') || person !== form.person || start !== form.start || end !== form.end || note !== (form.entry?.note ?? '');
  const who = ps.find(p => p.id === person)?.name ?? '', ov = overridesOf(holidayYears.use());
  const ok = !!start && !!end && end >= start && dayNum(end)! - dayNum(start)! < 366;
  // The person's own holidays (#208): a federal holiday they worked is a working day for them.
  const mineWorked = workedBy(data, person);
  const hol = new Map(ok ? [...new Set([start.slice(0, 4), end.slice(0, 4)])].flatMap(y => holidays(+y, ov)).filter(h => h.date >= start && h.date <= end && !mineWorked.has(h.date)).map(h => [h.date, h.name]) : []);
  const fed = new Set(ok ? [...new Set([start.slice(0, 4), end.slice(0, 4)])].flatMap(y => observed(+y)).map(h => h.date) : []);
  // One before their start date isn't booked for them (#828).
  const booked = fedOf(data, person, fed), fedWhy = (d: string) => booked.has(d) ? 'federal, booked as Holiday automatically' : `federal, before ${who}'s start date`;
  const work = ok ? workingDays(start, end, new Set(hol.keys())) : [];
  const days: DaySpec[] = work.map(day => specs[day] ?? (all === 'ooo' ? { day, type: 'ooo', from: OOO_FROM, to: OOO_TO } : { day, type: all }));
  const setDay = (d: DaySpec) => setSpecs({ ...specs, [d.day]: d });
  const pick = (day: string, t: DayType) => { const was = specs[day]; setDay(t === 'ooo' ? { day, type: t, from: was?.from ?? OOO_FROM, to: was?.to ?? OOO_TO } : { day, type: t }) };
  const setAllTo = (t: DayType) => { setAll(t); setSpecs(Object.fromEntries(work.map(day => [day, t === 'ooo' ? { day, type: t, from: specs[day]?.from ?? OOO_FROM, to: specs[day]?.to ?? OOO_TO } : { day, type: t }]))) };
  // A refusal is about what was filled in when it came: any change takes it away.
  const at = JSON.stringify([person, start, end, days]), err = refused.at === at ? refused.msg : '', setErr = (msg: string) => setRefused({ at, msg });
  // What the form already says under the field: Save is off, so no second message says it again (#589).
  const backwards = days.some(d => d.type === 'ooo' && timeMin(d.from)! >= timeMin(d.to)!), bank = bankOf(data, person, days, form.entry), short = !!bank && bank.n > bank.left;
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await f(); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const save = () => {
    if (!start || !end) { setErr('Pick the first and the last day.'); return }
    if (!ok) { setErr('The last day must be on or after the first, at most a year later.'); return }
    const f = { start, end, note, days, type: 'pto' as const };
    void run(() => (form.entry ? editOoo(form.entry, f) : addOoo(person, f)));
  };
  const one = work.length === 1 && start === end, uses = usesText(days);
  const title = form.entry ? `Change ${who}'s time off` : 'Add time off';
  const row = (d: DaySpec, label: string) => <>
    <Segmented aria-label={`${label}, type`} attr="data-type" className="ooo-type" value={d.type} onPick={t => pick(d.day, t)} choices={TYPE_CHOICES} />
    {d.type === 'ooo' ? <Away d={d} label={label} set={setDay} usePto={() => pick(d.day, 'pto')} /> : null}
    {/* A half an entry already has stays editable after an admin turns half days off. */}
    {d.type === 'pto' && (data.half_days || d.half) ? <Segmented aria-label={`${label}, PTO for`} attr="data-half" className="ooo-half" value={d.half ?? ''}
      onPick={h => setDay(h ? { day: d.day, type: 'pto', half: h } : { day: d.day, type: 'pto' })} choices={HALF_CHOICES} /> : null}
  </>;
  return <DialogShell open onClose={onClose} className="ooo-dlg" id="ooo-dlg" labelledBy="ooo-h" dismiss="form" dirty={dirty}>
    <h2 id="ooo-h">{title}</h2>
    <form onSubmit={e => { e.preventDefault(); save() }}>
      {!form.entry && ps.length > 1 ? <label className="field">Who<Select id="ooo-who" value={String(person)} onChange={v => setPerson(+v)} options={ps.map(p => ({ v: String(p.id), l: p.name }))} /></label> : null}
      <div className="ooo-dates">
        <DateField id="ooo-start" label={start === end ? 'Day' : 'First day'} value={start} clearable={false} onChange={v => { setStart(v); if (v && end && end < v) setEnd(v) }} />
        <DateField id="ooo-end" label="Last day" value={end} min={start || undefined} clearable={false} onChange={setEnd} />
      </div>
      {one ? <div className="ooo-one" id="ooo-one" data-day={work[0]}>{row(days[0]!, dayName(work[0]!))}</div>
        : ok && dayNum(end)! > dayNum(start)! ? <div className="ooo-days" id="ooo-daylist" role="group" aria-label="Each day">
          {work.length ? <div className="ooo-all"><span id="ooo-all-l">Set all working days to</span>
            <Segmented id="ooo-setall" aria-labelledby="ooo-all-l" attr="data-type" value={days.every(d => d.type === days[0]!.type) ? days[0]!.type : ('' as DayType)} onPick={setAllTo} choices={TYPE_CHOICES} /></div> : null}
          <ul>{daysFrom(start, end).map(day => {
            const spec = days.find(d => d.day === day), name = hol.get(day), label = dayName(day);
            if (spec) return <li key={day} data-day={day}><span className="ooo-dl">{label}</span><div className="ooo-dr">{row(spec, label)}</div></li>;
            const why = name ? `${name} · ${fed.has(day) ? fedWhy(day) : 'day off for everyone, not counted'}` : 'Weekend · not counted';
            return <li key={day} data-day={day} className={name ? 'hol' : 'wk'}><span className="ooo-dl">{label}</span><span className="ooo-why">{why}</span></li>;
          })}</ul>
        </div> : null}
      <p className="hint ooo-uses" id="ooo-uses" aria-live="polite">{!ok ? 'Pick the first and the last day.'
        : backwards ? 'Fix the times to see what this uses.' : uses ? <>This uses {days.length ? usesChips(days) : null}</> : NO_WORK + '.'}</p>
      <BankNote b={bank} />
      <PtoNote person={person} days={days} entry={form.entry} />
      <label className="field">Note (optional)<input id="ooo-note" maxLength={80} placeholder="Vacation, Training…" value={note} onChange={e => setNote(e.target.value)} /></label>
      {err ? <p className="ferr" id="ooo-err" role="alert">{err}</p> : null}
      <div className="btns">
        {form.entry ? <button type="button" className="btn danger" id="ooo-del" disabled={busy} onClick={() => void run(() => deleteOoo(form.entry!))}><Ico n="trash" />Delete</button> : null}
        <span className="grow"></span>
        <button type="button" className="btn" id="ooo-cancel" onClick={onClose}>Cancel</button>
        {/* An entry needs a working day, new or changed (#586, #840): one without takes no time off, shows nowhere and blocks later bookings. */}
        <button type="submit" className="btn pri" id="ooo-save" disabled={busy || backwards || short || (ok && !work.length)}>{form.entry ? 'Save' : 'Add'}</button>
      </div>
    </form>
  </DialogShell>;
}

/** The chips after "This uses": PTO days, Holiday days and OOO hours. */
function usesChips(days: readonly DaySpec[]) {
  const t = tally(days);
  return <>
    {t.pto ? <span className="tt-chip pto" data-type="pto">{pl(t.pto, 'PTO day')}</span> : null}
    {t.holiday ? <span className="tt-chip holiday" data-type="holiday">{`${t.holiday} Holiday`}</span> : null}
    {t.oooHours ? <span className="tt-chip ooo" data-type="ooo"><Ico n="clock" />{`${hours(t.oooHours)} OOO`}</span> : null}
  </>;
}

/** An OOO day's from and to, its hours, and a nudge to PTO when it covers the whole working day. */
function Away({ d, label, set, usePto }: { d: DaySpec; label: string; set: (d: DaySpec) => void; usePto: () => void }) {
  const h = hoursOf(d.from!, d.to!);
  return <div className="ooo-away" data-away={d.day}>
    <Ico n="clock" />
    <Select className="ooo-time" data-t="from" aria-label={`${label}, away from`} value={d.from} onChange={v => set({ ...d, from: v })} options={TIMES} />
    <span>to</span>
    <Select className="ooo-time" data-t="to" aria-label={`${label}, away to`} value={d.to} onChange={v => set({ ...d, to: v })} options={TIMES} />
    {h > 0 ? <span className="ooo-hrs">{hours(h)}</span> : <span className="ooo-hrs ferr" role="alert">The end time must be after the start time.</span>}
    {h > 0 && fullDay(d.from!, d.to!) ? <p className="hint ooo-full" role="status">That's a full day; use PTO instead? <button type="button" className="lnk" onClick={usePto}>Use PTO</button></p> : null}
  </div>;
}

/** The PTO balance check (#210): the projected balance on the first PTO day, accrual by then included, and what's
 * left after; short is a warning only, saving still works. The server works it out, as for the Time off tab. */
function PtoNote({ person, days, entry }: { person: number; days: readonly DaySpec[]; entry: OooEntry | null }) {
  const pto = days.filter(d => d.type === 'pto').map(d => d.day), half = days.filter(d => d.half).map(d => d.day), k = `${person}:${pto.join()}:${half.join()}`;
  const [res, setRes] = useState<{ k: string; c: PtoCheck | null; name: string } | null>(null);
  useEffect(() => {
    if (!pto.length) return;
    let live = true;
    checkPto(person, pto, half, entry?.id ?? null).then(r => { if (live) setRes({ k, c: r.check, name: r.name }) }).catch(() => { /* the check is advice only */ });
    return () => { live = false };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- k stands for person and the PTO days
  }, [k]);
  if (!pto.length || !res || res.k !== k || !res.c) return null;
  const c = res.c, first = res.name.split(' ')[0], on = `${monDay(c.on)}`, h = (n: number) => `${Math.round(n * 10) / 10} h`;
  const keep = c.before > 0 ? Math.max(0, Math.min(1, c.after / c.before)) : 0, pct = Math.round(keep * 100);
  return <div className={'pto-sum' + (c.short ? ' bad' : '')} id="ooo-pto" role="status">
    <span className="pto-bal"><span className="pto-who">{`${first} on ${on}:`}</span>{' '}<b>{h(c.before)}</b>{` − ${h(c.hours)} → `}<b>{h(c.after)}</b></span>{' '}
    <span className="pto-meter"><Meter className="pto-bar" value={pct} max={100} label="Balance left after this booking" />
      <span className="pto-pct">{`${pct}% left`}</span></span>
    {c.short ? <span className="pto-warn"><Ico n="alert" />{` Short by ${h(c.short)}. You can still save; it shows as Short in Time off.`}</span> : null}
  </div>;
}

/** The Holiday days a booking uses (#208), of the person's bank in the year the month shows: n of the `left`, where a
 * change gives its own back first. null: it books none that year. */
function bankOf(data: CalData, person: number, days: readonly DaySpec[], entry: OooEntry | null): { b: Bank; y: number; n: number; left: number } | null {
  const b = data.bank.people.find(x => x.person_id === person), y = data.bank.year;
  const inYear = (ds: readonly DaySpec[]) => ds.filter(d => d.type === 'holiday' && d.day.startsWith(`${y}-`)).length, n = inYear(days);
  return b && n ? { b, y, n, left: b.left + (entry ? inYear(entry.days) : 0) } : null;
}

/** In the form, when it books Holiday days: what that does to the bank, or that there aren't enough. The server refuses
 * a booking past what's left. */
function BankNote({ b: use }: { b: ReturnType<typeof bankOf> }) {
  if (!use) return null;
  const { b, y, n, left } = use, first = b.name.split(' ')[0];
  if (!left) return <p className="ooo-bank bad" id="ooo-bank" role="alert">{`${b.name} has no Holiday days left in ${y} (${b.federal.length} federal + ${b.floating} floating used). Pick PTO instead, or a PM can free one by marking a federal day as worked.`}</p>;
  if (n > left) return <p className="ooo-bank bad" id="ooo-bank" role="alert">{`This needs ${holDays(n)} but ${first} has ${left} left in ${y}. Pick PTO for the rest.`}</p>;
  return <p className="ooo-bank" id="ooo-bank">{`Uses ${n} of ${first}'s Holiday days: `}<b>{`${left} left → ${left - n} left`}</b>{` in ${y}.`}</p>;
}
