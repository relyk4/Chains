// Dragging a Grid row by its number (#565): it lands where the same drag on the map's labels would (model/rowDrop.ts),
// with the drop line and its words drawn over the rows. The plan changes once, on release.
import { useEffect, useRef, type PointerEvent as RPointerEvent } from 'react';
import { rowNo, rowPut, rowSlotAt, slotsFor, slotTxt, type Slot, type Slots } from '../model/rowDrop';
import type { Row } from '../model/types';
import { shownRows } from '../state/shownRows';
import { gridPad } from '../state/sizes';
import { mutate, store } from '../state/store';
import { edgeScroll, pageY, press, type At } from '../ui/press';

/** Returns the pointerdown for the rows' numbers. rows: the rows drawn in outline or priority order, or null when the view
 * sorts or groups them another way. */
export function useRowDrag(rows: Row[] | null, prio: boolean) {
  const off = useRef<(() => void) | null>(null);
  useEffect(() => () => off.current?.(), []);
  return (e: RPointerEvent) => {
    const t = e.target as Element, td = t.closest<HTMLElement>('td.rn[data-open]'); if (!rows || !td || e.button !== 0) return;
    // On touch only the grip drags, so a swipe that starts on a number still scrolls.
    if (e.pointerType === 'touch' && !t.closest('.ggrip')) return;
    const id = td.dataset.open!; if (prio && store.get().plan.C.map[id]?.type !== 'task') return;
    const root = document.documentElement.classList, ln = document.createElement('div'); const no = new Map(rows.map((r, i) => [r.id, i])); let g: HTMLElement, slots: Slots, tgt: Slot | null = null;
    const start = () => {
      const { S, C } = store.get().plan, it = C.map[id], grid = document.getElementById('gridv'); if (!grid || !it || !no.has(id)) return false;
      g = grid; shownRows.grid?.draw(id);
      slots = slotsFor(S, C, it, rows, 1, prio, gridPad);
      ln.appendChild(document.createElement('span')); g.appendChild(ln); g.querySelector(`tr[data-row="${id}"]`)?.classList.add('rmv'); root.add('gridrow');
      return true;
    };
    const move = (at: At) => {
      const head = g.querySelector('th.rn')!.getBoundingClientRect(), more = edgeScroll(at.y, at.dy, head.bottom, innerHeight, pageY);
      // The height in rows, part way through the row under the pointer; over an Add row, the end of the row above it.
      let y = 0; for (const tr of g.querySelectorAll<HTMLElement>('tr[data-row]')) { const i = no.get(tr.dataset.row!), r = tr.getBoundingClientRect(); if (i !== undefined && at.y >= r.top) y = i + Math.min(1, (at.y - r.top) / r.height) }
      const G = g.getBoundingClientRect(), x0 = head.right, { C } = store.get().plan;
      const s = tgt = rowSlotAt(slots, y, 1, Math.round((at.x - x0 - gridPad(0)) / (gridPad(1) - gridPad(0))));
      // The slot's row may be one that isn't drawn.
      const yOf = (i: number) => shownRows.grid?.place(rows[i]!.id), edge = (s ? s.y > 0 ? yOf(Math.min(rows.length, s.y) - 1)?.bottom : yOf(0)?.top : undefined) ?? at.y;
      ln.className = 'rdl' + (s ? '' : ' bad'); ln.style.cssText = `top:${edge - G.top - g.clientTop}px;left:${x0 - G.left + (s?.x ?? gridPad(0))}px`;
      ln.firstChild!.textContent = s ? (s.same ? 'No change' : slotTxt(C, s)) : prio ? "Can't drop here. Drop it between tasks, or under Not prioritised" : rowNo(C.map[id]!);
      return more;
    };
    const end = (ok: boolean) => {
      ln.remove(); g.querySelector('tr.rmv')?.classList.remove('rmv'); root.remove('gridrow');
      if (ok && tgt && !tgt.same && store.get().plan.C.map[id]) mutate(rowPut(id, tgt));
    };
    off.current = press(e, { axis: 'y', start, move, end });
  };
}
