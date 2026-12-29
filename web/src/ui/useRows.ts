// Drawing only the rows in or near the window (decision 286), on TanStack Virtual, for a long list that scrolls with the
// page: the Grid, the Backlog's sections and the Gantt. A list in a scroll box of its own uses useWindow.ts. Rows in use stay drawn wherever the page is
// scrolled to: the caller's pins, the row last focused and the ones Tab goes to from it.
import { useWindowVirtualizer, type Range, type Virtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type RefObject } from 'react';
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
  /** Whether row i holds something Tab stops at; one each for parts Tab goes through one after the other. */
  stops: readonly ((i: number) => boolean)[];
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
/** How far to scroll so that what is in sight stays put: rows and end are the list as drawn before the change, `now` a
 * row's place in the changed list, newEnd where that ends. A list wholly above the window moves what follows it. */
export function holdBy({ rows, end }: { rows: readonly Drawn[]; end: number }, from: number, now: (id: string) => { index: number; start: number } | undefined, newEnd: number): number {
  const r = heldRow(rows, from, id => now(id)?.index);
  return r ? now(r.id)!.start - r.start : end <= from ? newEnd - end : 0;
}
/** The last row that starts at or above y, or -1. */
export function rowAt(starts: readonly { start: number }[], y: number): number {
  let lo = 0, hi = starts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (starts[m]!.start <= y) lo = m + 1; else hi = m }
  return lo - 1;
}

/** Where each view was left, by `place`: the list and its first row in sight, how far down the window that was, the page's
 * scroll place, where each of its lists started, and the heights learned. */
const places = new Map<string, { part: string; id: string; y: number; scroll: number; starts: Record<string, number>; tall: Record<string, number> }>();
/** The lists on the page by place, and the place now being opened or left: for all of its lists at once, not one folded or
 * unfolded in it. */
const live = new Map<string, number>();
let opening: string | null = null, leaving: string | null = null;
/** The lists on the page. top: looks again where the list starts. draw: draws the rows now near the window. */
const lists = new Set<{ v: Virtualizer<Window, HTMLElement, string>; top: () => void; draw: () => void }>();
/** Scrolls the page to y and draws the rows there before paint. The library is told at once: it would hear with the next frame,
 * and until then puts the page back where it was when it makes up for a row's height. */
const goTo = (y: number) => { if (Math.abs(y - scrollY) < 1) return; scrollTo({ top: y, behavior: 'instant' }); for (const l of lists) { l.v.scrollOffset = scrollY; l.draw() } };
/** Whether the library leaves the page's place alone when a row above the window turns out another height than thought. */
const ownHold = (v: Virtualizer<Window, HTMLElement, string>, on: boolean) => { v.shouldAdjustScrollPositionOnItemSizeChange = on ? () => false : undefined };
/** How long after a jump to a row (ShownRows.draw) the list leaves the page's scrolling alone, in ms. */
const JUMP = 700;
let jumped = -JUMP;
/** The person is taken to a row: the lists hold nothing still for a moment. */
export const jump = () => { jumped = performance.now() };

/**
 * What to draw of a list whose rows are children of `box`, each with `data-index` and `ref={measure}` while `on`.
 * look: what changes every row's height (compact rows, whole notes). pins: ids of rows to keep drawn. guess: a row's height by kind,
 * for the first draw. root: what else of the rows', with their `data-index`, is drawn in, when not in `box` alone. all: the rows of every list on the page, when there are several: together they decide whether to. place: names
 * the view and plan, to come back to where it was left; part: which of the view's lists this is. under: where in the window its rows come out from under what is stuck above them.
 * still: leaves the page's scrolling alone, as during a drag.
 */
export function useRows(list: RowList, box: RefObject<HTMLElement | null>, { look = '', pins, guess, root = box, all = list.ids.length, place, part = '', under, still = false }: { look?: string; root?: RefObject<HTMLElement | null>; all?: number; place: string; part?: string; under: () => number; still?: boolean; pins: readonly (string | undefined)[]; guess: (kind: string) => number }) {
  const n = list.ids.length, [print, setPrint] = useState(false), on = all > WHOLE && !print;
  const [left] = useState(() => places.get(place));
  const [above, setMargin] = useState(left?.starts[part]), margin = above ?? 0, [tall, setTall] = useState<Record<string, number>>(left?.tall ?? {});
  const [focus, setFocus] = useState<string>(), [want, setWant] = useState<string>(), [, draw] = useReducer((n: number) => n + 1, 0);
  const [first] = useState(() => ({ width: innerWidth, height: innerHeight }));
  const at = useMemo(() => new Map(list.ids.map((id, i) => [id, i])), [list]);
  const f = focus === undefined ? -1 : at.get(focus) ?? -1;
  const keep = on ? [...[...pins, focus, want].map(id => id === undefined ? -1 : at.get(id) ?? -1), ...list.stops.flatMap(stop => tabStops(n, stop, f))] : [];
  // Another key function makes the library lay the list out again, with the heights just learned for rows not drawn yet.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const key = useCallback((i: number) => look + ' ' + list.ids[i]!, [list, look, tall]);
  const size = (i: number) => tall[look + list.kind(i)] ?? guess(list.kind(i));
  const v = useWindowVirtualizer<HTMLElement, string>({
    count: on ? n : 0, enabled: on, getItemKey: key, estimateSize: size, scrollMargin: margin, initialRect: first, initialOffset: () => left?.scroll ?? scrollY,
    rangeExtractor: r => withPins(r, keep),
  });
  useLayoutEffect(() => {
    const el = box.current; if (!on || !el) return;
    const top = () => setMargin(Math.round(el.getBoundingClientRect().top + scrollY));
    top();
    // Something above the list growing or going moves it, and makes the page taller or shorter.
    const ro = new ResizeObserver(top); ro.observe(document.body);
    const me = { v, top, draw }; lists.add(me); return () => { ro.disconnect(); lists.delete(me) };
  }, [box, on, v]);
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
  // In a window of another width rows wrap differently: the heights are learned again.
  useEffect(() => {
    let w = innerWidth; const go = () => { if (innerWidth === w) return; w = innerWidth; v.measure(); setTall({}) };
    addEventListener('resize', go); return () => removeEventListener('resize', go);
  }, [v]);
  // The place kept: a change to the list or to the heights learned doesn't move the rows in the window.
  const was = useRef<{ list: RowList; tall: typeof tall; rows: Drawn[]; end: number; margin: number; y: number }>(null);
  // The library makes up for a row measured above the window. In these draws the hook does, for all of the change at once.
  useInsertionEffect(() => {
    const o = was.current;
    ownHold(v, !o || o.list !== list || o.tall !== tall);
  });
  useLayoutEffect(() => {
    ownHold(v, false);
    // Until what is above the list has been measured, its rows' places aren't known.
    if (!on || above === undefined) { was.current = null; return }
    const o = was.current, rows = v.getVirtualItems().map(x => ({ id: list.ids[x.index]!, index: x.index, start: x.start, end: x.end })), end = margin + v.getTotalSize();
    if (o && (o.list !== list || o.tall !== tall) && !still && performance.now() - jumped > JUMP) {
      const by = holdBy(o, o.y + under(), id => { const i = at.get(id); return i === undefined ? undefined : { index: i, start: v.measurementsCache[i]!.start } }, end);
      // A page grown shorter has already been scrolled up to its new end.
      const y = o.y > scrollY && scrollY + innerHeight >= document.documentElement.scrollHeight - 1 ? o.y : scrollY;
      goTo(y + by);
    }
    if (o && o.end - o.margin !== end - margin) for (const l of lists) l.top();
    was.current = { list, tall, rows, end, margin, y: scrollY };
  });
  // A view opens where it was left, and the first time at its top.
  useLayoutEffect(() => {
    const el = box.current; if (!on || !el) return;
    const n = live.get(place) ?? 0; live.set(place, n + 1);
    if (!n) { opening = place; queueMicrotask(() => { opening = null }) }
    if (opening === place) {
      const l = places.get(place), i = l?.part === part ? at.get(l.id) : undefined, m = i === undefined ? undefined : v.measurementsCache[i];
      if (!l) goTo(0);
      else if (!l.id) goTo(l.scroll);
      else if (m) goTo(el.getBoundingClientRect().top + scrollY + m.start - margin - l.y);
    }
    const go = () => { if (was.current) was.current.y = scrollY };
    go();
    addEventListener('scroll', go, { passive: true });
    return () => {
      removeEventListener('scroll', go); live.set(place, live.get(place)! - 1);
      const w = was.current, r = w?.rows.find(x => x.end > w.y); if (!w) return;
      if (leaving !== place) { leaving = place; queueMicrotask(() => { leaving = null }); places.delete(place) }
      // The first list in sight says where; those after it add where they start.
      const l = places.get(place), starts = { ...l?.starts, [part]: w.margin };
      if (l?.id) places.set(place, { ...l, starts });
      else if (w.y) places.set(place, { part, id: r && r.start < w.y + innerHeight ? r.id : '', y: r ? r.start - w.y : 0, scroll: w.y, starts, tall: w.tall });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on opening and leaving only
  }, [place, part, on]);
  useEffect(() => {
    const el = box.current; if (!on || !el) return;
    const at = root.current ?? el, into = (e: FocusEvent) => { const i = (e.target as Element).closest<HTMLElement>('[data-index]')?.dataset.index; setFocus(i === undefined ? undefined : list.ids[+i]) };
    // Kept once the focus goes elsewhere: into a menu or popover of the row's, which would close with it.
    at.addEventListener('focusin', into);
    return () => { at.removeEventListener('focusin', into) };
  }, [box, root, on, list]);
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
