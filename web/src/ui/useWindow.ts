// Drawing only the rows of a long list that its scroll box shows (#655). Import's preview draws each row of the file as
// a table row with its own controls; 10,000 of them at once froze the page and then took the tab down. The row that has
// the focus stays drawn wherever the list scrolls, and rowKeys() moves the focus with the view (#859).
import { useLayoutEffect, useState, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/** A list up to this long is drawn whole: every row stays in the page, for the browser's Find and the keyboard. */
export const WHOLE = 200;
/** Rows drawn above and below the ones in view, so a scroll shows rows at once; the slice moves in steps of STEP rows,
 * so a scroll re-renders the list only now and then. */
const OVER = 16, STEP = 8;

/** A row to draw, by its place in the list, or a run of rows left out, as many as gap; k is that run's React key. */
export type Part = { row: number } | { gap: number; k: string };
/**
 * What to draw of a list of n rows: the slice [from, to), and row `pin` (-1 for none) also when it is outside it. The
 * gaps' keys say which side of the pinned row they are on, so when the slice jumps past it React adds and removes rows
 * around it and never moves it: a row that is moved in the page loses the focus.
 */
export function windowParts(n: number, from: number, to: number, pin = -1): Part[] {
  const runs = [[from, to] as const], out: Part[] = [], above = pin < from; let at = 0;
  if (pin >= 0 && pin < n && (above || pin >= to)) runs.splice(above ? 0 : 1, 0, [pin, pin + 1]);
  for (const [a, b] of runs) {
    if (a > at) out.push({ gap: a - at, k: !at ? 'top' : above ? 'below' : 'above' });
    for (at = a; at < b; at++) out.push({ row: at });
  }
  if (at < n) out.push({ gap: n - at, k: 'end' });
  return out;
}

/**
 * The rows of a list of n to draw in scroll box `box`, and how tall a row left out is (rh, px), for spacer rows. pin: the
 * place of the row that has the focus. Rows are taken as equally tall, as tall as the first one matching `row`; until
 * one is measured (and where nothing is laid out, as in the tests' jsdom) the slice is the first rows. on: the list is
 * too long to be drawn whole.
 */
export function useWindow(n: number, box: RefObject<HTMLElement | null>, row: string, pin = -1): { on: boolean; parts: Part[]; rh: number } {
  const on = n > WHOLE, [v, setV] = useState({ from: 0, to: 2 * OVER, rh: 0 });
  useLayoutEffect(() => {
    const el = box.current; if (!on || !el) return;
    const read = () => {
      const rh = el.querySelector<HTMLElement>(row)?.offsetHeight ?? 0; if (!rh) return;
      const from = Math.max(0, Math.floor(el.scrollTop / rh / STEP) * STEP - OVER), to = Math.ceil((el.scrollTop + el.clientHeight) / rh / STEP) * STEP + OVER;
      setV(s => s.from === from && s.to === to && s.rh === rh ? s : { from, to, rh });
    };
    read(); el.addEventListener('scroll', read, { passive: true });
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => { el.removeEventListener('scroll', read); ro.disconnect() };
  }, [box, on, row, n]);
  if (!on) return { on, parts: windowParts(n, 0, n), rh: 0 };
  // A list that got shorter (a filter) while scrolled far down: the slice is its end until the box reports its new scroll.
  const to = Math.min(n, v.to), from = Math.min(v.from, Math.max(0, to - 2 * OVER));
  return { on, parts: windowParts(n, from, to, pin), rh: v.rh };
}

const CTL = 'button:not(:disabled),input:not(:disabled),[tabindex="0"]';
/**
 * Page Down, Page Up and Tab in a windowed list whose rows (matching `row`) hold the controls (#859). A page scrolls the
 * list and takes the focus along, to the same control of the row now at the same height, and at either end to the last or
 * first row. Tab, when the list was scrolled away from the row with the focus, goes to the first row in view.
 */
export function rowKeys(e: KeyboardEvent, el: HTMLElement, row: string) {
  const page = e.key === 'PageDown' ? 1 : e.key === 'PageUp' ? -1 : 0, was = e.target as HTMLElement;
  // A menu opened from a row is outside the box, though its keys reach the list through React.
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || (!page && e.key !== 'Tab') || !el.contains(was)) return;
  const head = el.querySelector('thead')?.offsetHeight ?? 0, box = el.getBoundingClientRect(), top = box.top + head, bottom = top + el.clientHeight - head;
  const r = was.closest(row)?.getBoundingClientRect(), seen = (x: DOMRect) => x.bottom > top && x.top < bottom;
  // Shift+Tab may leave the row it goes to under the sticky head: that is still in the box, so the next Tab is the
  // browser's, or the focus would be sent back down and never leave the list.
  if (!page && (!r || (r.bottom > box.top && r.top < bottom))) return;
  e.preventDefault();
  let y = r && seen(r) && page ? r.top : top;
  if (page) {
    const at = el.scrollTop; el.scrollTop += page * Math.max(head, el.clientHeight - head - (r?.height ?? 0));
    if (el.scrollTop === at) y = page > 0 ? bottom : top;
    // The rows now in view are drawn at once, not when the browser reports the scroll.
    flushSync(() => { el.dispatchEvent(new Event('scroll')) });
  }
  // Rows cut by the edge of the view count only when nothing whole is in it.
  let to: HTMLElement | undefined, far = Infinity;
  for (const tr of el.querySelectorAll<HTMLElement>(row)) {
    const x = tr.getBoundingClientRect(); if (!seen(x)) continue;
    const cs = [...tr.querySelectorAll<HTMLElement>(CTL)], c = cs.find(c => c.className === was.className) ?? cs[0], d = Math.abs(x.top - y) + (x.top < top - 1 || x.bottom > bottom + 1 ? el.clientHeight : 0);
    if (c && d < far) { to = c; far = d }
  }
  (to ?? el).focus({ preventScroll: true });
}
