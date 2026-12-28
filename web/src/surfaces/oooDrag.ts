// Moving and resizing an OOO block with the mouse or a pen (#189), shared by every OOO view. A press on a block that
// moves a little is a drag (ui/press.ts): the middle moves the block by whole days, keeping its length; a handle moves its
// first or last day, never below one day. The view says which day is under the pointer (dayAt) and whether it is past
// the visible days (edge), so a pause there turns the month. While dragging, `oooDrag` holds the preview the views draw
// and the hint they show; letting go saves through editOoo (the server checks permission, overlaps, the floating
// allowance and the rev), Esc puts the block back, and a saved change gets a toast with Undo. Touch keeps scrolling.
import type { PointerEvent as RPointerEvent } from 'react';
import { dayNum, holidayDates, isoDay, workdays } from '../../../shared/dates';
import { entryDays, shiftDays, type DaySpec } from '../../../shared/timeoff';
import { pl } from '../model/core';
import { cell } from '../state/cell';
import { holidayYears, overridesOf } from '../state/holidays';
import { calendar, calPick, editOoo, showCal, workedBy, type OooEntry } from '../state/ooo';
import { toast } from '../state/store';
import { press } from '../ui/press';
import { addMonth, dayRange, type Form } from './Ooo';
import { NO_WORK } from './oooTypes';

/** The preview while a block is dragged: the entry at its new days (`o`, drawn even in a month it wasn't loaded
 * for, after the drag turned the month), the hint, and whether it may not go there. */
interface BlockDrag { id: number; start: string; end: string; days: DaySpec[]; hint: string; bad: boolean; o: OooEntry }
export const oooDrag = cell<BlockDrag | null>(null);

/** The entries a view draws for `ooo` (one person's or everyone's): the dragged one at its new days, added when the
 * month shown didn't load it; one that would overlap stays put. */
export function withDrag(ooo: OooEntry[], pv: BlockDrag | null, person?: number): OooEntry[] {
  if (!pv || pv.bad) return ooo;
  const moved = { ...pv.o, start: pv.start, end: pv.end, days: pv.days };
  if (ooo.some(x => x.id === pv.id)) return ooo.map(x => (x.id === pv.id ? moved : x));
  return person === undefined || person === pv.o.person_id ? [...ooo, moved] : ooo;
}

type Edge = 'move' | 'start' | 'end';
/** The day under a point, and -1 / 1 when the point is before the first or after the last visible day. */
type DayAt = (x: number, y: number) => { day: string; past: -1 | 0 | 1 } | null;

const TURN_MS = 700;

/** Where a drag of `o` from day `from` to day `to` puts it. */
function placed(o: OooEntry, edge: Edge, from: string, to: string): [string, string] {
  const k = dayNum(to)! - dayNum(from)!, s = dayNum(o.start)!, e = dayNum(o.end)!;
  if (edge === 'start') return [isoDay(Math.min(s + k, e)), o.end];
  if (edge === 'end') return [o.start, isoDay(Math.max(e + k, s))];
  return [isoDay(s + k), isoDay(e + k)];
}

/** "Overlaps Dec 15 to Dec 16" when the person has another entry on those days, else ''. */
function clash(o: OooEntry, start: string, end: string): string {
  // Synced entries (#358) give way to typed ones, so only typed ones clash.
  const x = calendar.get()?.ooo.find(y => y.person_id === o.person_id && y.id !== o.id && !y.source && y.start <= end && y.end >= start);
  return x ? `Overlaps ${dayRange(x.start < start ? start : x.start, x.end > end ? end : x.end)}` : '';
}

/** The holidays from `a` to `b` that `person` has off: one they worked is a working day for them (#208). */
function holOver(person: number, a: string, b: string): Set<string> {
  const hol = holidayDates(a, b, overridesOf(holidayYears.get())), data = calendar.get();
  if (data) for (const d of workedBy(data, person)) hol.delete(d);
  return hol;
}

/** The days `o` has at `start`–`end`, as the server will keep them (#207): moved, each keeps its type; resized, a new
 * day takes the nearest day's. */
function movedDays(o: OooEntry, start: string, end: string): DaySpec[] {
  const k = dayNum(start)! - dayNum(o.start)!, moved = k !== 0 && dayNum(end)! - dayNum(o.end)! === k;
  return entryDays(start, end, o.days.length ? (moved ? shiftDays(o.days, k) : o.days) : null, 'pto', holOver(o.person_id, start, end));
}

/** Press handler for an editable block. `whose`: "your" or "Alex's", for the toast. */
export function pressBlock(e: RPointerEvent, o: OooEntry, whose: string, dayAt: DayAt): void {
  if (e.button !== 0 || e.pointerType === 'touch') return;
  // The row under the block would start a drag-to-add.
  e.stopPropagation();
  // A synced entry (#358) changes only in its own calendar: a click opens it, read only.
  if (o.source) return;
  const edge = (e.target as Element).closest<HTMLElement>('[data-edge]')?.dataset.edge as Edge | undefined ?? 'move';
  const origin = dayAt(e.clientX, e.clientY)?.day ?? o.start;
  let turnT: ReturnType<typeof setTimeout> | undefined, turning = 0;
  const show = (start: string, end: string) => {
    const n = workdays(start, end, holOver(o.person_id, start, end));
    // As in the dialog (#840, #881), an entry needs a working day: one without shows nowhere and blocks later bookings.
    const bad = clash(o, start, end) || (n ? '' : NO_WORK);
    oooDrag.set({ id: o.id, start, end, days: movedDays(o, start, end), bad: !!bad, hint: bad || `${dayRange(start, end)} · ${pl(n, 'working day')}`, o });
  };
  const turn = () => { showCal({ month: addMonth(calPick.get().month, turning) }); turning = 0 };
  press(e, {
    move: ({ x, y }) => {
      const at = dayAt(x, y);
      if (at) show(...placed(o, edge, origin, at.day));
      // Past the visible days: after a pause, the previous or next month (the preview keeps its days).
      const past = at?.past ?? 0;
      if (past !== turning) { clearTimeout(turnT); turning = past; if (past) turnT = setTimeout(turn, TURN_MS) }
    },
    end: ok => {
      clearTimeout(turnT);
      const pv = oooDrag.get();
      if (!ok || !pv || (pv.start === o.start && pv.end === o.end)) { oooDrag.set(null); return }
      if (pv.bad) { oooDrag.set(null); toast(`${pv.hint}, so it stays where it was.`); return }
      void save(o, pv.start, pv.end, whose);
    },
  });
}

/** The days being marked for a new entry, from where the press began to the pointer. */
export type Marked = { person: number; a: string; b: string } | null;
/** Press handler for a free day: marks from `day` to the day under the pointer, and lets go into the form for them. Mouse
 * only: on a touch screen the calendar scrolls, and Add time off is the way in. */
export function pressDays(e: RPointerEvent, person: number, day: string, dayAt: DayAt, mark: (m: Marked) => void, open: (f: Form) => void): void {
  if (e.button !== 0 || e.pointerType !== 'mouse') return;
  e.preventDefault();
  let b = day;
  press(e, {
    slop: 0,
    move: ({ x, y, dx, dy }) => { if (dx || dy) b = dayAt(x, y)?.day ?? b; mark({ person, a: day, b }) },
    end: ok => { mark(null); if (ok) open({ person, start: day < b ? day : b, end: day < b ? b : day, entry: null }) },
  });
}

/** Save the new days; on success offer Undo. A 409 (someone changed it first) has its own toast and no Undo; another
 * refusal says why. Either way the grid shows the stored days again. */
async function save(o: OooEntry, start: string, end: string, whose: string) {
  const verb = end !== o.end && start !== o.start && dayNum(end)! - dayNum(start)! === dayNum(o.end)! - dayNum(o.start)! ? 'Moved' : 'Changed';
  try {
    const saved = await editOoo(o, { start, end });
    if (saved) toast(`${verb} ${whose} time off to ${dayRange(start, end)}`, { label: 'Undo', run: () => void undo(saved, o) });
  } catch (e) {
    toast((e as Error).message);
  } finally {
    oooDrag.set(null);
  }
}

/** Put the entry back as it was, days and types included, at the rev the save left; if someone changed it since, the
 * 409 toast says so and nothing is overwritten. */
async function undo(saved: OooEntry, was: OooEntry) {
  try { await editOoo(saved, { start: was.start, end: was.end, days: was.days }) } catch (e) { toast((e as Error).message) }
}

/** dayAt for cells carrying data-date: the Team grid's header cells (columns; `rows` false, any height counts) or the
 * Month view's day boxes (rows of weeks). */
export function dayAtCells(cells: () => HTMLElement[], rows = false): DayAt {
  return (x, y) => {
    const all = cells();
    if (!all.length) return null;
    for (const c of all) {
      const r = c.getBoundingClientRect();
      if (x >= r.left && x < r.right && (!rows || (y >= r.top && y < r.bottom))) return { day: c.dataset.date!, past: 0 };
    }
    const a = all[0]!.getBoundingClientRect(), b = all[all.length - 1]!.getBoundingClientRect();
    if (x < a.left) return { day: all[0]!.dataset.date!, past: -1 };
    if (x >= b.right) return { day: all[all.length - 1]!.dataset.date!, past: 1 };
    return null;
  };
}
