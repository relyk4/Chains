// Time off types per day (#207) as every calendar view draws them: PTO and Holiday days as solid blocks in their type
// colour (--tt-pto, --tt-hol), runs of the same type joined across consecutive days, and part-day OOO as a small
// dashed pill with its time (--tt-ooo), so the person still reads as in that day. Weekends and holidays inside an
// entry stay as they are.
import type { ReactNode } from 'react';
import { dayNum, isoDay, monDay, weekday } from '../../../shared/dates';
import { longSpan, shortSpan, tally, type DaySpec, type DayType, type Half } from '../../../shared/timeoff';
import { DOW } from '../model/core';
import { Ico } from '../ui/Icon';

export const TYPE_NAME: Record<DayType, string> = { ooo: 'OOO', pto: 'PTO', holiday: 'Holiday' };
/** The type spelled out, for the first place each shows (#678). */
export const TYPE_TIP: Record<DayType, string> = { ooo: 'Out of office for part of the day', pto: 'Paid time off', holiday: 'A day from the Holiday bank' };
/** Why an entry can't be saved on days with no working day in them (#840, #881). */
export const NO_WORK = 'No working days: weekends and holidays don\'t count';
/** The tag on a block: short, upper case like the mockups. PTO has none: its colour says it (#220). */
const TYPE_TAG: Record<Exclude<DayType, 'pto'>, string> = { ooo: 'OOO', holiday: 'HOL' };

/** "2 PTO days · 1 Holiday · 2.5 h OOO" (the parts there are), or '' for none. */
export function usesText(days: readonly DaySpec[], sep = ' · '): string {
  const t = tally(days), out: string[] = [];
  if (t.pto) out.push(`${t.pto} PTO ${t.pto === 1 ? 'day' : 'days'}`);
  if (t.holiday) out.push(`${t.holiday} Holiday`);
  if (t.oooHours) out.push(`${hours(t.oooHours)} OOO`);
  return out.join(sep);
}
/** "2.5 h". */
export const hours = (h: number) => `${Math.round(h * 100) / 100} h`;

/** "Thu Jan 14". */
export const dayName = (d: string) => `${DOW[weekday(dayNum(d)!)]!.slice(0, 3)} ${monDay(d)}`;

/** Each OOO day as "Thu Jan 14, 1:00 PM to 3:30 PM", for labels and tips. */
const oooTimes = (days: readonly DaySpec[]) => days.filter(d => d.type === 'ooo').map(d => `${dayName(d.day)}, ${longSpan(d.from!, d.to!)}`);

/** What a block says on hover and to a screen reader, after whose and when: its days by type, any half days (#202)
 * and any OOO times. */
export function daysLabel(days: readonly DaySpec[]): string {
  const t = oooTimes(days), u = usesText(days, ', ');
  const h = days.filter(d => d.half).map(d => `${dayName(d.day)} ${HALF_NAME[d.half!]}`);
  return [u || 'no working days', ...(h.length ? [`Half-day PTO ${h.join('; ')}`] : []), ...(t.length ? [`OOO ${t.join('; ')}`] : [])].join('. ');
}
const HALF_NAME: Record<Half, string> = { am: 'morning', pm: 'afternoon' };

/** A run drawn as one piece: whole days of one type over consecutive days, or one OOO or half PTO day. */
interface Run { s: number; e: number; type: DayType; from?: string; to?: string; half?: Half }

/** The runs of `days` from day number `lo` to `hi`. */
function runs(days: readonly DaySpec[], lo: number, hi: number): Run[] {
  const out: Run[] = [];
  for (const d of days) {
    const n = dayNum(d.day)!;
    if (n < lo || n > hi) continue;
    const last = out[out.length - 1];
    if (d.type !== 'ooo' && !d.half && last && last.type === d.type && !last.half && last.e === n - 1) last.e = n;
    else out.push(d.type === 'ooo' ? { s: n, e: n, type: 'ooo', from: d.from, to: d.to } : d.half ? { s: n, e: n, type: d.type, half: d.half } : { s: n, e: n, type: d.type });
  }
  return out;
}

/** The pieces of one block from day number `lo` (its first visible day, column 1) to `hi`. `label`: what the first
 * whole-day run says after its tag (a note); `lead`: what every piece shows first (a person's dot and name); `time`:
 * OOO pills show their time ("1–3:30"), else only a clock. `at`: the column (from 0) a day number is in, when some
 * days between are hidden (#227). */
export function TypeSegs({ days, lo, hi, label, time, lead, at = n => n - lo }: { days: readonly DaySpec[]; lo: number; hi: number; label?: string; time: boolean; lead?: ReactNode; at?: (n: number) => number }) {
  const rs = runs(days, lo, hi), first = rs.findIndex(r => r.type !== 'ooo');
  // An entry with no working days here (a weekend, a holiday) still names itself.
  if (!rs.length) return <span className="tt-seg none" style={{ gridColumn: '1 / -1' }}>{lead}{label ? <span className="tt-l">{(lead ? '· ' : '') + label}</span> : null}</span>;
  return <>{rs.map((r, i) => {
    const col = { gridColumn: `${at(r.s) + 1} / ${at(r.e) + 2}` };
    if (r.type === 'ooo') {
      return <span key={r.s} className={'tt-seg ooo' + (time ? '' : ' dot')} style={col} data-type="ooo">
        <Ico n="clock" />{time ? <span className="tt-t">{lead}{shortSpan(r.from!, r.to!)}</span> : null}</span>;
    }
    return <span key={r.s} className={'tt-seg ' + r.type + (r.half ? ' half-' + r.half : '')} style={col} data-type={r.type} data-half={r.half}>
      {r.half ? <b className="tt-tag">{r.half.toUpperCase()}</b> : r.type === 'pto' ? null : <b className="tt-tag">{TYPE_TAG[r.type]}</b>}{lead}{i === first && label ? <span className="tt-l">{(r.type === 'pto' && !lead && !r.half ? '' : '· ') + label}</span> : null}
    </span>;
  })}</>;
}

/** The key under a view: the type colours, or `children` in their place (the Year view's tints). */
export function TypeLegend({ extra, id = 'tt-legend', className, children }: { extra?: ReactNode; id?: string; className?: string; children?: ReactNode }) {
  return <p className={'tt-legend' + (className ? ' ' + className : '')} id={id}>
    {children ?? <>
      <span data-tip={TYPE_TIP.pto}><i className="tt-sw pto" aria-hidden="true"></i>PTO</span>
      <span data-tip="A day from the Holiday bank, tagged HOL"><i className="tt-sw holiday" aria-hidden="true"></i>Holiday</span>
      <span data-tip={TYPE_TIP.ooo}><i className="tt-sw ooo" aria-hidden="true"></i>OOO (part day)</span>
      <span><i className="tt-sw fed" aria-hidden="true"></i>Federal holiday</span>
      <span><i className="tt-sw worked" aria-hidden="true"></i>Federal holiday worked</span>
    </>}
    {extra}
  </p>;
}

/** Days from `a` to `b` (YYYY-MM-DD, both included), as YYYY-MM-DD. */
export function daysFrom(a: string, b: string): string[] {
  const out: string[] = [];
  for (let n = dayNum(a)!, z = dayNum(b)!; n <= z; n++) out.push(isoDay(n));
  return out;
}
