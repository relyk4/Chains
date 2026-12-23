// Drawing only the rows of a long list that its scroll box shows (#655). Import's preview draws each row of the file as
// a table row with its own controls; 10,000 of them at once froze the page and then took the tab down.
import { useLayoutEffect, useState, type RefObject } from 'react';

/** A list up to this long is drawn whole: every row stays in the page, for the browser's Find and the keyboard. */
const WHOLE = 200;
/** Rows drawn above and below the ones in view, so a scroll shows rows at once; the slice moves in steps of STEP rows,
 * so a scroll re-renders the list only now and then. */
const OVER = 16, STEP = 8;

/**
 * The slice [from, to) of a list of n rows to draw in scroll box `box`, and the heights (px) of the rows left out
 * before and after it, for two spacer rows. Rows are taken as equally tall, as tall as the first one matching `row`;
 * until one is measured (and where nothing is laid out, as in the tests' jsdom) the slice is the first rows.
 */
export function useWindow(n: number, box: RefObject<HTMLElement | null>, row: string): { from: number; to: number; before: number; after: number } {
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
  if (!on) return { from: 0, to: n, before: 0, after: 0 };
  // A list that got shorter (a filter) while scrolled far down: the slice is its end until the box reports its new scroll.
  const to = Math.min(n, v.to), from = Math.min(v.from, Math.max(0, to - 2 * OVER));
  return { from, to, before: from * v.rh, after: (n - to) * v.rh };
}
