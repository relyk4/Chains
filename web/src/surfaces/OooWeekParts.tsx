// The Week view's sections (#209): the all-day row, one day's hour column with its OOO blocks, and the people panel.
import type { CSSProperties, PointerEvent as RPointerEvent } from 'react';
import { dayNum, weekday } from '../../../shared/dates';
import { daysOff, longSpan, minTime, offCount, timeMin, WORK_FROM, WORK_TO, type DaySpec } from '../../../shared/timeoff';
import { whoColor } from '../model/compute';
import { pl } from '../model/core';
import { fedCount, type CalData, type CalPerson, type OooEntry } from '../state/ooo';
import { Select } from '../ui/fields';
import { dayRange, type Form } from './Ooo';
import { PeoplePanel, type usePanel } from './oooPanel';
import { dayName, daysLabel, hours, TypeSegs } from './oooTypes';
import type { Block, Move } from './oooWeekDrag';

export type Hours = { from: number; to: number };
const firstName = (p: CalPerson) => p.name.split(' ')[0] || p.name;
/** "9a", "10:30a", "12p". */
export const ampm = (t: string) => { const n = timeMin(t)!, h = Math.floor(n / 60) % 24, m = n % 60; return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'a' : 'p'}` };
const HOUR_OPTS = Array.from({ length: 25 }, (_, h) => ({ v: String(h), l: h === 0 || h === 24 ? '12 AM' : h === 12 ? '12 PM' : h < 12 ? `${h} AM` : `${h - 12} PM` }));
export const col = (days: string[], d: string) => ({ gridColumn: days.indexOf(d) + 2 });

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

/** The all-day row: federal holidays with how many have them and who worked them, then whole days off as bars in lanes. */
export function WeekAllDay({ data, days, shown, people, byId, hol, fedDays, open }: {
  data: CalData; days: string[]; shown: OooEntry[]; people: CalPerson[]; byId: Map<number, CalPerson>;
  hol: Map<string, string>; fedDays: string[]; open: (f: Form) => void;
}) {
  const lo = dayNum(days[0]!)!;
  // All-day lanes: whole days of each entry in the days shown.
  const bars = shown.map(o => ({ o, whole: daysOff(o.days) })).filter(x => x.whole.length)
    .map(x => ({ ...x, s: dayNum(x.whole[0]!.day)!, e: dayNum(x.whole[x.whole.length - 1]!.day)! })).sort((a, b) => a.s - b.s || b.e - a.e);
  const ends: number[] = [];
  const lanes = bars.map(x => { let l = ends.findIndex(e => e < x.s); if (l < 0) { l = ends.length; ends.push(x.e) } else ends[l] = x.e; return { ...x, lane: l } });
  return <div className="wk-all" style={{ gridTemplateRows: `repeat(${(fedDays.length ? 1 : 0) + Math.max(1, ends.length)}, auto)` }}>
    <span className="wk-allh" style={{ gridRow: '1 / -1' }}>all day</span>
    {fedDays.map(d => {
      const { off: n, worked: w } = fedCount(data, people, d);
      return <div key={d} className="wk-fed" style={{ ...col(days, d), gridRow: 1 }} data-fed={d}>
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
        ? <button key={x.o.id} className="om-bar wk-bar" style={style} data-ooo={x.o.id} aria-label={lbl + (x.o.source ? '. View' : '. Change or delete')} onClick={() => open({ person: p.id, start: real.start, end: real.end, entry: real })}>{txt}</button>
        : <span key={x.o.id} className="om-bar wk-bar ro" style={style} data-ooo={x.o.id} role="img" tabIndex={0} aria-label={lbl}>{txt}</span>;
    })}
  </div>;
}

/** One day's hour column: working hours shaded, the block being added, the OOO blocks and the current-time line. */
export function WeekDay({ d, days, data, shown, showOoo, byId, mv, add, adder, nowMin, downAdd, downBlock, open }: {
  d: string; days: string[]; data: CalData; shown: OooEntry[]; showOoo: boolean; byId: Map<number, CalPerson>;
  mv: Move | null; add: { day: string; a: number; b: number } | null; adder: number | null; nowMin: number;
  downAdd: (d: string) => (e: RPointerEvent<HTMLDivElement>) => void;
  downBlock: (bl: Block, p: CalPerson) => (e: RPointerEvent<HTMLButtonElement>) => void; open: (f: Form) => void;
}) {
  const items = showOoo ? shown.flatMap(o => o.days.filter(x => x.type === 'ooo' && x.day === d).map(x => ({ o, d: x }))) : [];
  // A block being moved to this day from another shows here; it leaves its old day.
  const moving = mv && mv.day === d ? data.ooo.find(o => o.id === mv.id) : undefined;
  const list = [...items.filter(x => !(mv && x.o.id === mv.id && mv.day !== d)), ...(moving && !items.some(x => x.o.id === moving.id) ? [{ o: moving, d: moving.days.find(x => x.type === 'ooo')! }] : [])];
  const blocks = layout(list.map(x => (mv && x.o.id === mv.id ? { o: x.o, d: { ...x.d, day: d, from: minTime(mv.a), to: minTime(mv.b) } } : x)));
  return <div className={'wk-col' + (weekday(dayNum(d)!) > 4 ? ' wkend' : '') + (adder !== null ? ' can' : '')} data-date={d} style={col(days, d)} onPointerDown={downAdd(d)}
    role="group" aria-label={`${dayName(d)}, ${blocks.length ? `${blocks.length} OOO` : 'no OOO'}`}>
    <span className="wk-work" style={{ top: `calc(${timeMin(WORK_FROM)! / 60} * var(--wk-hour))`, height: `calc(${(timeMin(WORK_TO)! - timeMin(WORK_FROM)!) / 60} * var(--wk-hour))` }} aria-hidden="true"></span>
    {add && add.day === d ? <span className="wk-add" style={{ top: `calc(${add.a / 60} * var(--wk-hour))`, height: `calc(${(add.b - add.a) / 60} * var(--wk-hour))` }}>{`${ampm(minTime(add.a))}–${ampm(minTime(add.b))}`}</span> : null}
    {blocks.map(bl => block(bl))}
    {d === data.today ? <span className="wk-now" id="wk-now" style={{ top: `calc(${nowMin / 60} * var(--wk-hour))` }} aria-hidden="true"></span> : null}
  </div>;

  function block(bl: Block) {
    const p = byId.get(bl.o.person_id)!, real = data.ooo.find(o => o.id === bl.o.id)!, f = minTime(bl.a), t = minTime(bl.b);
    const lbl = `${p.name}: OOO ${dayName(bl.d.day)}, ${longSpan(f, t)}${bl.o.note ? ', ' + bl.o.note : ''}`;
    const style = { top: `calc(${bl.a / 60} * var(--wk-hour))`, height: `calc(${(bl.b - bl.a) / 60} * var(--wk-hour))`, left: `${bl.col / bl.cols * 100}%`, width: `${100 / bl.cols}%` };
    const txt = <><span className="wk-bn"><span className="who-dot" style={{ background: whoColor(p.id) }}></span>{firstName(p)}</span>
      <span className="wk-bt">{`${ampm(f)}–${ampm(t)}`}</span>{bl.o.note ? <span className="wk-bt">{bl.o.note}</span> : null}</>;
    const cls = 'wk-b' + (mv?.id === bl.o.id ? ' dragging' : '');
    if (!p.can_edit) return <span key={bl.o.id} className={cls + ' ro'} style={style} data-ooo={bl.o.id} role="img" tabIndex={0} aria-label={lbl} data-tip={lbl}>{txt}</span>;
    return <button key={bl.o.id} className={cls} style={style} data-ooo={bl.o.id} aria-label={lbl + (bl.o.source ? '. View' : '. Change or delete')} data-tip={lbl}
      onPointerDown={downBlock(bl, p)} onClick={() => open({ person: p.id, start: real.start, end: real.end, entry: real })}>
      {txt}<span className="wk-edge" data-edge="end" aria-hidden="true"></span>
    </button>;
  }
}

/** The people panel with this week's time off, then the hours shown. */
export function WeekSide({ data, meId, panel, first, last, hrs, setHours }: {
  data: CalData; meId: number; panel: ReturnType<typeof usePanel>; first: string; last: string; hrs: Hours; setHours: (h: Hours) => void;
}) {
  const sum = (pid: number) => {
    const mine = data.ooo.filter(o => o.person_id === pid).flatMap(o => o.days.filter(d => d.day >= first && d.day <= last));
    const nd = offCount(mine), nh = mine.filter(d => d.type === 'ooo').reduce((n, d) => n + (timeMin(d.to)! - timeMin(d.from)!) / 60, 0);
    const text = [nd ? `${nd}d` : '', nh ? hours(nh).replace(' ', '') : ''].filter(Boolean).join(' · ');
    return { text, say: `${text ? `${pl(nd, 'day')} off and ${hours(nh)} OOO` : 'no time off'} this week` };
  };
  return <PeoplePanel data={data} meId={meId} panel={panel} heading="People · this week" pre="wk" sum={sum}>
    <h4 className="om-h" id="wk-hrs-h">Hours shown</h4>
    <div className="wk-hrs" role="group" aria-labelledby="wk-hrs-h">
      <Select id="wk-from" aria-label="Hours shown from" value={String(hrs.from)} onChange={v => setHours({ ...hrs, from: +v })} options={HOUR_OPTS.slice(0, 24)} />
      <span>to</span>
      <Select id="wk-to" aria-label="Hours shown to" value={String(hrs.to)} onChange={v => setHours({ ...hrs, to: +v })} options={HOUR_OPTS.slice(1)} />
    </div>
  </PeoplePanel>;
}
