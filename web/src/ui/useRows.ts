// Drawing only the rows in or near the window (decision 286), on TanStack Virtual, for a long list that scrolls with the
// page: the Grid, and the Backlog's sections. A list in a scroll box of its own uses useWindow.ts. Rows in use stay drawn wherever the page is
// scrolled to: the caller's pins, the row last focused and the ones Tab goes to from it.
import { useWindowVirtualizer, type Range } from '@tanstack/react-virtual';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { ShownRows } from '../state/shownRows';
import { WHOLE } from './useWindow';

/** Rows drawn above and below the ones in the window, so a scroll shows rows at once. */
const OVER = 12;

/** The list; the same object while its rows are the same. */
export interface RowList {
  ids: readonly string[];
  /** What row i looks like: rows of a kind are taken as equally tall until they are drawn. */
  kind: (i: number) => string;
  /** Whether row i holds something Tab stops at. */
  stop: (i: number) => boolean;
}
/** A row to draw, by its place in the list, or the height in px of a run of rows left out; k is that run's React key. */
export type RowPart = { row: number } | { gap: number; k: string };

/** The rows in range with OVER more on each side, and the pinned ones (-1: none), in order. */
export function withPins({ startIndex, endIndex, count }: Pick<Range, 'startIndex' | 'endIndex' | 'count'>, pins: readonly number[]): number[] {
  const s = new Set(pins.filter(i => i >= 0 && i < count));
  for (let i = Math.max(0, startIndex - OVER), to = Math.min(count - 1, endIndex + OVER); i <= to; i++) s.add(i);
  return [...s].sort((a, b) => a - b);
}
/** The rows where Tab goes next from row f (-1: the focus is outside the list), each way, and the list's first and last. */
export function tabStops(n: number, stop: (i: number) => boolean, f: number): number[] {
  const from = (i: number, d: 1 | -1) => { while (i >= 0 && i < n && !stop(i)) i += d; return i < n ? i : -1 };
  return [from(0, 1), from(n - 1, -1), ...f < 0 ? [] : [from(f - 1, -1), from(f + 1, 1)]];
}

/** A drawn row: its place in the list, and where it starts and ends on the page, in px. */
export interface Drawn { id: string; index: number; start: number; end: number }
/** The row to hold still when the list changes: the first of those drawn that ends below `from`, the top of what can be
 * seen, and is still there, at `now` in the new list. A row moved among the others is passed over. None when the list starts
 * in sight, so new first rows show, or when most rows changed places, as by a sort. */
export function heldRow(drawn: readonly Drawn[], from: number, now: (id: string) => number | undefined): Drawn | undefined {
  const i = drawn.findIndex(r => r.end > from), top = drawn[i]; if (!top || top.index === 0 && top.start >= from) return;
  // Those above the window count for the order, not to be held.
  const left = drawn.filter((r, k) => r.index - top.index === k - i && now(r.id) !== undefined), seen = left.filter(r => r.end > from);
  if (left.length < 2) return seen[0];
  const order = [...left].sort((x, y) => now(x.id)! - now(y.id)!), next = new Map(order.map((r, k) => [r, order[k + 1]]));
  const still = left.filter((r, k) => left[k + 1] ? next.get(r) === left[k + 1] : !next.get(r));
  return still.length * 2 >= left.length ? still.find(r => r.end > from) : undefined;
}
/** The last row that starts at or above y, or -1. */
export function rowAt(starts: readonly { start: number }[], y: number): number {
  let lo = 0, hi = starts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (starts[m]!.start <= y) lo = m + 1; else hi = m }
  return lo - 1;
}

/** Where each list was left (by `place`): its first row in sight, how far down the window, and the heights learned. */
const places = new Map<string, { id: string; y: number; tall: Record<string, number> }>();
/** How long after a jump to a row (ShownRows.draw) the list leaves the page's scrolling alone, in ms. */
const JUMP = 700;
let jumped = -JUMP;
/** The person is taken to a row: the lists hold nothing still for a moment. */
export const jump = () => { jumped = performance.now() };

/**
 * What to draw of a list whose rows are children of `box`, each with `data-index` and `ref={measure}` while `on`.
 * look: what changes every row's height (compact rows, whole notes). pins: ids of rows to keep drawn. guess: a row's height by kind,
 * for the first draw. all: the rows of every list on the page, when there are several: together they decide whether to. place: names
 * the list, to come back to where it was left. under: where in the window its rows come out from under what is stuck above them.
 * still: leaves the page's scrolling alone, as during a drag.
 */
export function useRows(list: RowList, box: RefObject<HTMLElement | null>, { look = '', pins, guess, all = list.ids.length, place, under, still = false }: { look?: string; all?: number; place: string; under: () => number; still?: boolean; pins: readonly (string | undefined)[]; guess: (kind: string) => number }) {
  const n = list.ids.length, [print, setPrint] = useState(false), on = all > WHOLE && !print;
  const [above, setMargin] = useState<number>(), margin = above ?? 0, [tall, setTall] = useState<Record<string, number>>(() => places.get(place)?.tall ?? {});
  const [focus, setFocus] = useState<string>(), [want, setWant] = useState<string>();
  const [first] = useState(() => ({ width: innerWidth, height: innerHeight }));
  const at = useMemo(() => new Map(list.ids.map((id, i) => [id, i])), [list]);
  const f = focus === undefined ? -1 : at.get(focus) ?? -1;
  const keep = on ? [...[...pins, focus, want].map(id => id === undefined ? -1 : at.get(id) ?? -1), ...tabStops(n, list.stop, f)] : [];
  const key = useCallback((i: number) => look + ' ' + list.ids[i]!, [list, look]);
  const size = (i: number) => tall[look + list.kind(i)] ?? guess(list.kind(i));
  const v = useWindowVirtualizer<HTMLElement, string>({
    count: on ? n : 0, enabled: on, getItemKey: key, estimateSize: size, scrollMargin: margin, initialRect: first,
    rangeExtractor: r => withPins(r, keep),
  });
  useLayoutEffect(() => {
    const el = box.current; if (!on || !el) return;
    const top = () => setMargin(Math.round(el.getBoundingClientRect().top + scrollY));
    top();
    // Something above the list growing or going moves it, and makes the page taller or shorter.
    const ro = new ResizeObserver(top); ro.observe(document.body); return () => ro.disconnect();
  }, [box, on]);
  // How tall the kinds of row just drawn are, before paint.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = box.current; if (!on || !el) return;
    const add: Record<string, number> = {};
    for (const r of el.children) {
      const { index } = (r as HTMLElement).dataset; if (index === undefined) continue;
      const k = look + list.kind(+index), h = (r as HTMLElement).offsetHeight; if (h && !(k in tall) && !(k in add)) add[k] = h;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- measuring needs the laid-out rows
    if (Object.keys(add).length) setTall({ ...tall, ...add });
  });
  // A kind's height just learned goes for its rows not drawn yet.
  useLayoutEffect(() => { v.measure({ keepMeasured: true }) }, [v, tall]);
  // The place kept: rows that come or go above the window don't move the ones in it, and the list opens where it was left.
  const was = useRef<{ list: RowList; rows: Drawn[]; end: number; y: number; tall: typeof tall }>(null);
  useLayoutEffect(() => {
    // Until what is above the list has been measured, its rows' places aren't known.
    if (!on || above === undefined) { was.current = null; return }
    const o = was.current, rows = v.getVirtualItems().map(x => ({ id: list.ids[x.index]!, index: x.index, start: x.start, end: x.end }));
    const end = margin + v.getTotalSize();
    if (o && o.list !== list && !still && performance.now() - jumped > JUMP) {
      // A page grown shorter has already been scrolled up to its new end.
      const y = o.y > scrollY && scrollY + innerHeight >= document.documentElement.scrollHeight - 1 ? o.y : scrollY, from = o.y + under();
      const r = heldRow(o.rows, from, id => at.get(id)), m = r && v.measurementsCache[at.get(r.id)!];
      // A list wholly above the window moves what is below it by what it grew.
      const by = m ? m.start - r.start : o.end <= from ? end - o.end : 0, to = y + by;
      if (Math.abs(to - scrollY) >= 1) scrollTo({ top: to, behavior: 'instant' });
    }
    was.current = { list, rows, end, y: scrollY, tall };
  });
  useLayoutEffect(() => {
    const el = box.current, l = places.get(place); if (!on || !el) return;
    const i = l && at.get(l.id), m = i === undefined ? undefined : v.measurementsCache[i];
    if (l && m) scrollTo({ top: el.getBoundingClientRect().top + scrollY + m.start - margin - l.y, behavior: 'instant' });
    const go = () => { if (was.current) was.current.y = scrollY };
    addEventListener('scroll', go, { passive: true });
    return () => {
      removeEventListener('scroll', go);
      const w = was.current, r = w?.rows.find(x => x.end > w.y);
      if (!w) return;
      if (r && w.y > 0 && r.start < w.y + innerHeight) places.set(place, { id: r.id, y: r.start - w.y, tall: w.tall }); else places.delete(place);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on opening and leaving only
  }, [place, on]);
  useEffect(() => {
    const el = box.current; if (!on || !el) return;
    const into = (e: FocusEvent) => { const i = (e.target as Element).closest<HTMLElement>('[data-index]')?.dataset.index; setFocus(i === undefined ? undefined : list.ids[+i]) };
    // Kept once the focus goes elsewhere: into a menu or popover of the row's, which would close with it.
    el.addEventListener('focusin', into);
    return () => { el.removeEventListener('focusin', into) };
  }, [box, on, list]);
  // Paper has every row.
  useEffect(() => {
    const go = () => flushSync(() => setPrint(true)), done = () => setPrint(false);
    addEventListener('beforeprint', go); addEventListener('afterprint', done);
    return () => { removeEventListener('beforeprint', go); removeEventListener('afterprint', done) };
  }, []);

  const parts: RowPart[] = [];
  if (!on) for (let i = 0; i < n; i++) parts.push({ row: i });
  else {
    let end = margin;
    for (const x of v.getVirtualItems()) { if (x.start > end) parts.push({ gap: x.start - end, k: 'gap ' + x.key }); parts.push({ row: x.index }); end = x.end }
    const rest = margin + v.getTotalSize() - end; if (rest > 0) parts.push({ gap: rest, k: 'gap end' });
  }
  const shown = useMemo((): ShownRows => ({
    ids: list.ids,
    draw: id => { jump(); if (on) flushSync(() => setWant(id)) },
    place: id => {
      const i = at.get(id), el = box.current; if (i === undefined || !el) return null;
      if (!on) return el.children[i]?.getBoundingClientRect() ?? null;
      const m = v.measurementsCache[i], top = el.getBoundingClientRect().top - margin; return m ? { top: top + m.start, bottom: top + m.end } : null;
    },
    over: y => {
      const el = box.current; if (!el) return -1;
      return on ? rowAt(v.measurementsCache, y - el.getBoundingClientRect().top + margin) : [...el.children].findLastIndex(r => { const b = r.getBoundingClientRect(); return b.height > 0 && b.top <= y });
    },
  }), [list, at, on, box, v, margin]);
  return { on, parts, measure: on ? v.measureElement : undefined, shown };
}
