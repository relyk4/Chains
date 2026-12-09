// The Week view's pointer work (#209): dragging in a day's column adds OOO for those hours, dragging a block moves it
// (to another day too, for a one-day entry) and its bottom edge changes the end, in 15-minute steps.
import { useState, type PointerEvent as RPointerEvent } from 'react';
import { longSpan, minTime, type DaySpec } from '../../../shared/timeoff';
import { monDay } from '../../../shared/dates';
import { editOoo, type CalData, type CalPerson, type OooEntry } from '../state/ooo';
import { toast } from '../state/store';
import type { Form } from './Ooo';

const STEP = 15;

/** An OOO block on one day: its entry, day, times and its column among the overlapping ones. */
export interface Block { o: OooEntry; d: DaySpec; a: number; b: number; col: number; cols: number }

/** While a block is dragged: its new day and times. */
export interface Move { id: number; day: string; a: number; b: number }

const minAt = (e: { clientY: number }, el: HTMLElement) => {
  const r = el.getBoundingClientRect(), m = (e.clientY - r.top) / r.height * 24 * 60;
  return Math.max(0, Math.min(24 * 60, Math.floor(m / STEP) * STEP));
};
const dayAt = (x: number) => {
  for (const c of document.querySelectorAll<HTMLElement>('#ooo-week .wk-col[data-date]')) { const r = c.getBoundingClientRect(); if (x >= r.left && x < r.right) return c.dataset.date! }
  return null;
};

/** The block being added (`add`) or moved (`mv`) and the pointer handlers that set them. */
export function useWeekDrag(data: CalData, meId: number, adder: number | null, open: (f: Form) => void) {
  const [add, setAdd] = useState<{ day: string; a: number; b: number } | null>(null), [mv, setMv] = useState<Move | null>(null);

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
    if (bl.o.source) return; // synced (#358): read only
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

  return { add, mv, downAdd, downBlock };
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
    if (saved) toast(`Moved ${whose} OOO to ${monDay(day)}, ${longSpan(f, t)}`, { label: 'Undo', run: () => { void editOoo(saved, { start: o.start, end: o.end, days: o.days }).catch((e: Error) => toast(e.message)) } });
  } catch (e) {
    toast((e as Error).message);
  }
}
