// Dragging a Grid row by its number (#565): it lands where the same drag on the map's labels would (model/rowDrop.ts),
// with the drop line and its words drawn over the rows. The plan changes once, on release.
import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react';
import { rowNo, rowPut, rowSlotAt, slotsFor, slotTxt, type Slot, type Slots } from '../model/rowDrop';
import type { Row } from '../model/types';
import { hsBusyWhen } from '../state/hscroll';
import { shownRows } from '../state/shownRows';
import { gridPad } from '../state/sizes';
import { mutate, pollBusyWhen, store } from '../state/store';

interface Drag { id: string; pid: number; x: number; y: number; y0: number; on: boolean; raf: number; slots: Slots; pr: boolean; rows: Row[]; no: Map<string, number>; ln: HTMLElement; tgt: Slot | null }
let dr: Drag | null = null;
hsBusyWhen(() => !!dr?.on); pollBusyWhen(() => !!dr?.on);
/** Rows from the page's edge that scroll it. */
const EDGE = 48;

/** down: on the row's number; dragged(): the press just released was a drag, so its click does nothing. rows: the rows drawn
 * in outline or priority order, or null when the view sorts or groups them another way. */
export function useRowDrag(rows: Row[] | null, prio: boolean) {
  const skip = useRef(false);
  useEffect(() => {
    const grid = () => document.getElementById('gridv');
    const at = () => {
      const d = dr, g = grid(); if (!d?.on || !g) return; d.raf = 0;
      const v = d.y > innerHeight - EDGE ? 14 : d.y < EDGE + 80 ? -14 : 0, sy = scrollY; if (v) scrollBy(0, v);
      // The height in rows, part way through the row under the pointer; over an Add row, the end of the row above it.
      const L = shownRows.grid; let k = L?.over(d.y) ?? -1; while (k >= 0 && !d.no.has(L!.ids[k]!)) k--;
      const r = k < 0 ? null : L!.place(L!.ids[k]!), y = r ? d.no.get(L!.ids[k]!)! + Math.min(1, (d.y - r.top) / (r.bottom - r.top)) : 0;
      const G = g.getBoundingClientRect(), x0 = g.querySelector('th.rn')!.getBoundingClientRect().right;
      const s = rowSlotAt(d.slots, y, 1, Math.round((d.x - x0 - gridPad(0)) / (gridPad(1) - gridPad(0)))), { C } = store.get().plan;
      d.tgt = s;
      // The slot's row may be one that isn't drawn.
      const yOf = (i: number) => shownRows.grid?.place(d.rows[i]!.id), edge = (s ? s.y > 0 ? yOf(Math.min(d.rows.length, s.y) - 1)?.bottom : yOf(0)?.top : undefined) ?? d.y;
      d.ln.className = 'rdl' + (s ? '' : ' bad'); d.ln.style.cssText = `top:${edge - G.top - g.clientTop}px;left:${x0 - G.left + (s?.x ?? gridPad(0))}px`;
      d.ln.firstChild!.textContent = s ? (s.same ? 'No change' : slotTxt(C, s)) : d.pr ? "Can't drop here. Drop it between tasks, or under Not prioritised" : rowNo(C.map[d.id]!);
      if (v && scrollY !== sy) d.raf = requestAnimationFrame(at);
    };
    const move = (e: PointerEvent) => {
      const d = dr; if (!d || e.pointerId !== d.pid) return; d.x = e.clientX; d.y = e.clientY;
      if (!d.on) {
        if (Math.abs(d.y - d.y0) < 6) return;
        const g = grid(), { S, C } = store.get().plan, it = C.map[d.id]; if (!g || !it) { dr = null; return }
        d.no = new Map(d.rows.map((r, i) => [r.id, i])); if (!d.no.has(d.id)) { dr = null; return }
        shownRows.grid?.draw(d.id);
        d.on = true; d.slots = slotsFor(S, C, it, d.rows, 1, d.pr, gridPad);
        d.ln.appendChild(document.createElement('span')); g.appendChild(d.ln); g.querySelector(`tr[data-row="${d.id}"]`)?.classList.add('rmv');
        document.documentElement.classList.add('gridrow');
      }
      e.preventDefault(); if (!d.raf) d.raf = requestAnimationFrame(at);
    };
    const end = (cancel: boolean) => {
      const d = dr; if (!d) return; dr = null; if (!d.on) return;
      cancelAnimationFrame(d.raf); d.ln.remove(); grid()?.querySelector('tr.rmv')?.classList.remove('rmv'); document.documentElement.classList.remove('gridrow');
      skip.current = true;
      if (!cancel && d.tgt && !d.tgt.same && store.get().plan.C.map[d.id]) mutate(rowPut(d.id, d.tgt));
    };
    const press = () => { skip.current = false };
    const up = () => { if (dr?.on) at(); end(false) }, off = () => end(true);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && dr?.on) { e.preventDefault(); e.stopImmediatePropagation(); end(true) } };
    addEventListener('pointerdown', press, true); addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', off); document.addEventListener('keydown', esc, true);
    return () => { off(); removeEventListener('pointerdown', press, true); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', off); document.removeEventListener('keydown', esc, true) };
  }, []);
  const down = (e: RPointerEvent) => {
    const t = e.target as Element, td = t.closest<HTMLElement>('td.rn[data-open]'); if (!rows || !td || e.button !== 0) return;
    // On touch only the grip drags, so a swipe that starts on a number still scrolls.
    if (e.pointerType === 'touch' && !t.closest('.ggrip')) return;
    const id = td.dataset.open!; if (prio && store.get().plan.C.map[id]?.type !== 'task') return;
    dr = { id, pid: e.pointerId, x: e.clientX, y: e.clientY, y0: e.clientY, on: false, raf: 0, slots: { by: new Map(), spans: [] }, pr: prio, rows, no: new Map(), ln: document.createElement('div'), tgt: null };
  };
  return { down, dragged: () => skip.current };
}
