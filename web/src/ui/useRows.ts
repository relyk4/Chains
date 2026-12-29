// Drawing only the rows in or near the window (decision 286), on TanStack Virtual, for a long list that scrolls with the
// page: the Grid, the Backlog's sections and the Gantt. A list in a scroll box of its own uses useWindow.ts. Rows in use stay drawn wherever the page is
// scrolled to: the caller's pins, the row last focused or pressed and the ones Tab goes to from it. Where the page is scrolled to is hold.ts's.
import { useWindowVirtualizer, type Range, type Virtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useReducer, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { ShownRows } from '../state/shownRows';
import { drawing, enter, jump, leftOf, settle, showing, type Drawn, type Held } from './hold';
import { WHOLE } from './useWindow';

/** Rows drawn above and below the ones in the window, so a scroll shows rows at once. */
const OVER = 12;
/** What puts a row in use. */
const PRESS = ['focusin', 'pointerdown', 'click', 'contextmenu'];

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

/** The last row that starts at or above y, or -1. */
export function rowAt(starts: readonly { start: number }[], y: number): number {
  let lo = 0, hi = starts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (starts[m]!.start <= y) lo = m + 1; else hi = m }
  return lo - 1;
}

/** hold.ts scrolls the page, for all of its lists at once: the library doesn't, neither by itself nor for rows measured above the window. */
const stay = () => {};
const quiet = (v: Virtualizer<Window, HTMLElement, string>) => { v.shouldAdjustScrollPositionOnItemSizeChange = () => false };

/**
 * What to draw of a list whose rows are children of `box`, each with `data-index` and `ref={measure}` while `on`.
 * look: what changes every row's height (compact rows, whole notes). pins: ids of rows to keep drawn. guess: a row's height by kind,
 * for the first draw. root: what else of the rows', with their `data-index`, is drawn in, when not in `box` alone. all: the rows of every list on the page, when there are several: together they decide whether to. place: names
 * the view and plan, to come back to where it was left; part: which of the view's lists this is. under: where in the window its rows come out from under what is stuck above them.
 * heads: a selector of what stands before each of the view's lists. still: a row is being dragged. all 0: not a list the page scrolls.
 */
export function useRows(list: RowList, box: RefObject<HTMLElement | null>, { look = '', pins, guess, root = box, all = list.ids.length, place, part = '', under, heads, still = false }: { heads?: string; root?: RefObject<HTMLElement | null>; look?: string; all?: number; place: string; part?: string; under: () => number; still?: boolean; pins: readonly (string | undefined)[]; guess: (kind: string) => number }) {
  const n = list.ids.length, [print, setPrint] = useState(false), on = all > WHOLE && !print;
  const [left] = useState(() => leftOf(place));
  const [above, setMargin] = useState(left?.starts[part]), margin = above ?? 0, [tall, setTall] = useState<Record<string, number>>(left?.tall[part] ?? {});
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
    count: on ? n : 0, enabled: on, getItemKey: key, estimateSize: size, scrollMargin: margin, initialRect: first, initialOffset: () => showing(place) ? scrollY : left?.scroll ?? scrollY,
    rangeExtractor: r => withPins(r, keep), scrollToFn: stay,
  });
  // From the layout itself: what the library hands out can be shifted by a scroll it means to make later, and it makes none.
  const drawn = on ? v.getVirtualItems().map(x => v.measurementsCache[x.index]!) : [];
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
  // The list as hold.ts knows it, brought up to date before any list's layout effects.
  const [me] = useState<Held>(() => ({ part, place, list, on, still, tall, under, start: () => undefined, at: () => undefined, rows: () => [], moved: () => {} }));
  const idle = !all;
  useInsertionEffect(() => {
    quiet(v);
    const start = () => { const b = box.current?.getBoundingClientRect(); return b && b.top + scrollY };
    const row = (id: string, index: number, el: Element): Drawn => { const b = el.getBoundingClientRect(); return { id, index, start: b.top + scrollY, end: b.bottom + scrollY } };
    Object.assign(me, {
      part, place, list, on, still, heads, tall, under, start,
      at: (id: string) => {
        const index = at.get(id), top = start(); if (index === undefined || top === undefined) return;
        // The total first, as rows() does: it takes in what was measured since the last draw.
        if (on) { v.getTotalSize(); return { index, start: top - margin + v.measurementsCache[index]!.start } }
        const el = box.current!.children[index]; return el && row(id, index, el);
      },
      rows: y => {
        if (!on) return list.ids.flatMap((id, i) => { const el = box.current?.children[i]; return el ? [row(id, i, el)] : [] });
        v.getTotalSize();
        const by = (start() ?? 0) - margin, m = v.measurementsCache, out: Drawn[] = [];
        for (let i = Math.max(0, rowAt(m, y - innerHeight - by)); i < n && m[i]!.start + by < y + 2 * innerHeight; i++) out.push({ id: list.ids[i]!, index: i, start: by + m[i]!.start, end: by + m[i]!.end });
        return out;
      },
      moved: () => { if (on && Math.abs((v.scrollOffset ?? 0) - scrollY) >= 1) { v.scrollOffset = scrollY; draw() } },
    } satisfies Held);
    drawing();
  });
  useLayoutEffect(() => idle ? undefined : enter(me), [me, place, part, idle]);
  useLayoutEffect(() => { if (!idle && !print) settle(me) });
  useLayoutEffect(() => {
    const el = box.current; if (idle || print || !el) return;
    const top = () => { if (on) setMargin(Math.round(el.getBoundingClientRect().top + scrollY)) };
    top();
    // Something above the list growing or going, as a banner, moves it, and makes the page taller or shorter. Held before paint.
    const ro = new ResizeObserver(() => { top(); settle(me, true) }); ro.observe(document.body); return () => { ro.disconnect() };
  }, [box, on, idle, print, me]);
  useEffect(() => {
    const el = box.current; if (!on || !el) return;
    const rows = root.current ?? el, into = (e: Event) => { const i = (e.target as Element).closest<HTMLElement>('[data-index]')?.dataset.index; setFocus(i === undefined ? undefined : list.ids[+i]) };
    // Kept once the focus goes elsewhere: into a menu or popover of the row's, which would close with it.
    // Pressed too: Safari doesn't focus a button that is clicked, and a bar being dragged isn't focused.
    for (const k of PRESS) rows.addEventListener(k, into);
    return () => { for (const k of PRESS) rows.removeEventListener(k, into) };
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
    for (const x of drawn) { if (x.start > end) parts.push({ gap: x.start - end, k: 'gap ' + x.key }); parts.push({ row: x.index }); end = x.end }
    const rest = (v.measurementsCache[n - 1]?.end ?? end) - end; if (rest > 0) parts.push({ gap: rest, k: 'gap end' });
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
