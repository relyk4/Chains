// The Grid's navigation: moving the selected cell with the arrow keys and Tab, and the column headers' drag to reorder
// and press to sort. Grid.tsx owns the cells and their editors.
import { useLayoutEffect, useRef, type PointerEvent as RPointerEvent } from 'react';
import type { Item } from '../model/types';
import type { GCol } from '../model/gridCols';
import { hsReveal } from '../state/hscroll';
import { editGridView } from '../state/gridViews';

/** A column as the open view shows it: cw is the view's own width, when it has one. */
export interface Col extends GCol { cw?: number }
export interface Sel { id: string; k: string }
/** A block of cells: its items and columns, in the order shown. */
export interface Rng { rows: string[]; cols: string[] }
export const gridEl = () => document.getElementById('gridv');
/** The table, which holds the Grid's keyboard focus. */
export const gridTable = () => gridEl()?.querySelector<HTMLElement>('.gt');

/** Moves the selected cell over the shown items and columns; a cell moved to is scrolled into view once drawn. */
export function useGridMove(items: Item[], cols: Col[], gsel: Sel | null, setGsel: (s: Sel) => void, far: Sel | null, setFar: (s: Sel) => void) {
  const selR = useRef(gsel);
  useLayoutEffect(() => { selR.current = gsel });
  const revealSel = useRef(false);
  useLayoutEffect(() => {
    if (!revealSel.current) return; revealSel.current = false;
    const n = far ? gridEl()?.querySelector(`td[data-id="${far.id}"][data-k="${far.k}"]`) : gridEl()?.querySelector('td.gsel'); if (n) { n.scrollIntoView({ block: 'nearest' }); hsReveal('grid', n) }
  });
  const goTo = (ri: number, ci: number) => { const it = items[ri]; if (!it) return; setGsel({ id: it.id, k: cols[ci]!.k }); revealSel.current = true };
  const at = (s: Sel) => [Math.max(0, items.findIndex(i => i.id === s.id)), cols.findIndex(c => c.k === s.k)] as const;
  const move = (dr: number, dc: number, s = selR.current) => {
    if (!s) { if (items[0]) setGsel({ id: items[0].id, k: 'name' }); return }
    const [ri, ci] = at(s); goTo(Math.max(0, Math.min(items.length - 1, ri + dr)), Math.max(0, Math.min(cols.length - 1, ci + dc)));
  };
  // Tab reads along a row and on to the next; past the last cell (Shift+Tab: before the first) it leaves the Grid. With no
  // cell selected it goes to the Grid's own buttons: sorting, collapsing and adding (#610).
  const tab = (d: number) => {
    const s = selR.current;
    if (!items.length || !s) return false;
    let [ri, ci] = at(s) as [number, number]; ci += d;
    if (ci < 0 || ci >= cols.length) { ri += d; ci = d > 0 ? 0 : cols.length - 1 }
    if (ri < 0 || ri >= items.length) return false;
    goTo(ri, ci); return true;
  };
  /** The block of cells from the selected one to far, in the order shown; null for a single cell or a corner no longer shown. */
  const block = (): Rng | null => {
    if (!gsel || !far) return null;
    const a = items.findIndex(i => i.id === gsel.id), b = items.findIndex(i => i.id === far.id), c = cols.findIndex(x => x.k === gsel.k), d = cols.findIndex(x => x.k === far.k);
    if (a < 0 || b < 0 || c < 0 || d < 0 || a === b && c === d) return null;
    return { rows: items.slice(Math.min(a, b), Math.max(a, b) + 1).map(i => i.id), cols: cols.slice(Math.min(c, d), Math.max(c, d) + 1).map(x => x.k) };
  };
  /** Shift+arrow: moves the block's far corner. */
  const grow = (dr: number, dc: number) => {
    const [ri, ci] = at(far ?? gsel!), r = items[Math.max(0, Math.min(items.length - 1, ri + dr))], c = cols[Math.max(0, Math.min(cols.length - 1, ci + dc))];
    if (r && c) { setFar({ id: r.id, k: c.k }); revealSel.current = true }
  };
  return { move, tab, block, grow };
}

/** A press on a column's sort button: sorts by it alone, or with Shift adds it to the sort (up to three columns). */
export const sortBy = (k: string, add: boolean) => editGridView(v => {
  const i = v.sort.findIndex(x => x.k === k), cur = v.sort[i], next = !cur ? 'asc' : cur.dir === 'asc' ? 'desc' : null;
  if (!add) v.sort = next ? [{ k, dir: next }] : [];
  else if (!cur) v.sort = [...v.sort, { k, dir: 'asc' as const }].slice(0, 3);
  else if (next) cur.dir = next; else v.sort.splice(i, 1);
});

/** Dragging a column header onto another moves the column there (Name stays first); a press without a drag sorts.
 * dragged(): whether a drag just ended (and forgets it), so the click that follows it isn't a sort. */
export function useHeaderDrag() {
  const hd = useRef<{ k: string; x0: number; on: boolean; th: HTMLElement } | null>(null), moved = useRef(false);
  // Captured only once it's a drag: capturing on press would send the click to the header cell, not its sort button.
  // A drag released off a sort button gets no click, so the flag would swallow the next real one: every press starts clean.
  const onPointerDown = (e: RPointerEvent) => { moved.current = false; const tg = e.target as HTMLElement, th = tg.closest<HTMLElement>('th[data-col]'); if (!th || e.button !== 0 || tg.closest('.gcw,[data-gwrap]')) return; hd.current = { k: th.dataset.col!, x0: e.clientX, on: false, th } };
  const onPointerMove = (e: RPointerEvent) => { const h = hd.current; if (!h) return; if (!h.on && Math.abs(e.clientX - h.x0) > 6) { h.on = true; h.th.setPointerCapture?.(e.pointerId); document.documentElement.classList.add('gcdrag') } };
  const onPointerUp = (e: RPointerEvent) => {
    const h = hd.current; hd.current = null; if (!h?.on) return; document.documentElement.classList.remove('gcdrag'); moved.current = true;
    const to = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('#gridv th')?.dataset.col; if (!to || to === h.k) return;
    editGridView(v => { const i = v.cols.findIndex(c => c.k === h.k), j = v.cols.findIndex(c => c.k === to); if (i < 1 || j < 1) return; v.cols.splice(j, 0, ...v.cols.splice(i, 1)) });
  };
  const onPointerCancel = () => { hd.current = null; document.documentElement.classList.remove('gcdrag') };
  const dragged = () => { const m = moved.current; moved.current = false; return m };
  return { dragged, props: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel } };
}
