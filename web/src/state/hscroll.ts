// Sideways scrolling for the Map, Grid and Gantt views (#51), scroll.js. The page does all vertical scrolling; each
// view's box clips its content sideways (overflow:clip, not a scroll container), so sticky headers stick to the page.
// Scrolling slides the content with a transform and the pinned columns back by the same amount, set straight on those
// few elements. A thin native scrollbar (.hsb), sticky at the window's bottom, is kept in step both ways.
import { createElement, useEffect } from 'react';
import { focusTarget } from './hsfocus';
import { setHsReveal } from './items';

export type HsKey = 'map' | 'grid' | 'gantt';
const HSV: Record<HsKey, number> = { map: 0, grid: 0, gantt: 0 };
const box = (k: HsKey) => document.getElementById(k === 'map' ? 'board' : k + 'v');
// The element that slides; the pinned columns that stay; the one whose right edge is where the sliding part shows.
const cnt = (k: HsKey) => k === 'map' ? document.getElementById('grid') : box(k)?.querySelector<HTMLElement>(k === 'grid' ? '.gt' : '.tli') ?? null;
const PIN: Record<HsKey, string> = { map: '.labels,.corner,.lr.rlh,.tl', grid: '.rn,.nmc', gantt: '.tlc,.tll' };
const EDGE: Record<HsKey, string> = { map: '.corner', grid: 'th.nmc', gantt: '.tlc' };

/** The scrollbar: the last child of the view's box. */
export const Hsb = () => createElement('div', { className: 'hsb', hidden: true, 'aria-hidden': 'true', tabIndex: -1 }, createElement('i'));

export const hsGet = (k: HsKey) => HSV[k];
/** Where view k is to be sideways once it is drawn (hsFit). */
export const hsPut = (k: HsKey, x: number) => { HSV[k] = x };
/** Scrolls view k sideways to x, clamped to its content; returns where it landed. Takes effect at once. */
export function hsSet(k: HsKey, x: number) {
  const b = box(k), c = cnt(k);
  if (!b) return 0;
  const m = c ? Math.max(0, c.offsetWidth - b.clientWidth) : 0;
  x = Math.max(0, Math.min(m, +x || 0));
  HSV[k] = x; if (c) c.style.transform = x ? `translateX(${-x}px)` : '';
  for (const p of b.querySelectorAll<HTMLElement>(PIN[k])) p.style.transform = x ? `translateX(${x}px)` : '';
  const s = b.querySelector<HTMLElement>(':scope>.hsb'); if (s && Math.abs(s.scrollLeft - x) >= 1) s.scrollLeft = x;
  return x;
}
/** After a render: size the scrollbar to the content, show it only when there's something to scroll, keep the offset. */
export function hsFit(k: HsKey) {
  const b = box(k), c = cnt(k); if (!b) return;
  const s = b.querySelector<HTMLElement>(':scope>.hsb');
  if (s) { const w = c ? c.offsetWidth : 0; (s.firstElementChild as HTMLElement).style.width = w + 'px'; s.hidden = w <= b.clientWidth }
  hsSet(k, HSV[k]);
}
/** Scrolls view k sideways just enough to show el beside the pinned columns. */
export function hsReveal(k: HsKey, el: Element | null) {
  const b = box(k); if (!b || !el || !b.clientWidth || el.closest(PIN[k])) return;
  const br = b.getBoundingClientRect(), p = b.querySelector(EDGE[k]), L = p ? p.getBoundingClientRect().right : br.left, R = br.left + b.clientLeft + b.clientWidth, r = el.getBoundingClientRect(), x = HSV[k];
  if (r.left < L) hsSet(k, x - (L - r.left) - 8); else if (r.right > R) hsSet(k, x + Math.min(r.right - R + 8, r.left - L));
}

/** Drags elsewhere (bars, links, sizes) register a check here so a touch swipe doesn't steal their pointer. */
const busy: (() => boolean)[] = [];
export const hsBusyWhen = (f: () => boolean) => { busy.push(f) };

let hsT: { k: HsKey; id: number; x0: number; s0: number; t: number; lx: number; v: number; on: boolean } | null = null, raf = 0;
const stop = () => { cancelAnimationFrame(raf); raf = 0 };
function tMove(e: PointerEvent) {
  const t = hsT; if (!t || e.pointerId !== t.id) return;
  const dx = e.clientX - t.x0;
  if (!t.on) { if (Math.abs(dx) < 6) return; if (busy.some(f => f())) { hsT = null; return } t.on = true }
  hsSet(t.k, t.s0 - dx);
  const dt = e.timeStamp - t.t; if (dt > 0) t.v = .8 * (t.lx - e.clientX) / dt + .2 * t.v; t.t = e.timeStamp; t.lx = e.clientX;
}
function tEnd(e: PointerEvent) {
  const t = hsT; if (!t || e.pointerId !== t.id) return; hsT = null;
  if (!t.on || e.type === 'pointercancel' || e.timeStamp - t.t > 80) return;
  let v = t.v * 16, last = performance.now();
  const step = (now: number) => { const f = Math.min(3, (now - last) / 16); last = now; v *= .95 ** f; const x = hsGet(t.k); if (Math.abs(v) < .5 || hsSet(t.k, x + v * f) === x) { raf = 0; return } raf = requestAnimationFrame(step) };
  stop(); raf = requestAnimationFrame(step);
}
let winOn = false;
// A press focuses what it lands on (a Gantt bar, a cell); sliding the view then would move it under the pointer
// mid-drag, so only focus that comes without a press (Tab, a screen reader, an editor opening) reveals.
let pressed = false;
const unpress = () => { pressed = false }, press = () => { pressed = true };


/** Installs view k's listeners on its box (scrollbar, wheel, touch swipes). Call once from the view's component. */
export function useHScroll(k: HsKey) {
  useEffect(() => {
    const b = box(k); if (!b) return;
    if (!winOn) { winOn = true; window.addEventListener('pointerup', unpress, true); window.addEventListener('pointercancel', unpress, true); window.addEventListener('pointermove', tMove); window.addEventListener('pointerup', tEnd); window.addEventListener('pointercancel', tEnd) }
    const onScroll = (e: Event) => { const s = e.target as HTMLElement; if (s.parentNode === b && s.classList.contains('hsb') && Math.abs(s.scrollLeft - HSV[k]) >= 1) hsSet(k, s.scrollLeft) };
    const onWheel = (e: WheelEvent) => {
      const tg = e.target as Element;
      if (e.ctrlKey || e.metaKey || tg.closest('.hsb') || (k === 'map' && tg.closest('.tl'))) return;
      const u = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? b.clientWidth : 1, dy = e.deltaY * u; let dx = e.deltaX * u;
      if (e.shiftKey && !dx) dx = dy; if (!dx) return;
      const c = cnt(k); if (!c || c.offsetWidth <= b.clientWidth) return;
      stop(); hsSet(k, HSV[k] + dx);
      if (e.shiftKey || Math.abs(dx) >= Math.abs(dy)) e.preventDefault();
    };
    const onDown = (e: PointerEvent) => {
      stop(); const tg = e.target as Element;
      if (e.pointerType !== 'touch' || !e.isPrimary || tg.closest('.hsb') || (k === 'map' && tg.closest('.tl'))) return;
      hsT = { k, id: e.pointerId, x0: e.clientX, s0: hsGet(k), t: e.timeStamp, lx: e.clientX, v: 0, on: false };
    };
    // overflow:clip can't scroll, so the browser can't bring a focused cell, editor or header into view sideways
    // itself (#344): Tab and screen readers reach every column through this.
    const onFocus = (e: FocusEvent) => { const el = focusTarget(b, e.target as Element, pressed); if (el) { stop(); hsReveal(k, el) } };
    b.addEventListener('scroll', onScroll, true); b.addEventListener('wheel', onWheel, { passive: false }); b.addEventListener('pointerdown', press, true); b.addEventListener('pointerdown', onDown); b.addEventListener('focusin', onFocus);
    return () => { b.removeEventListener('scroll', onScroll, true); b.removeEventListener('wheel', onWheel); b.removeEventListener('pointerdown', press, true); b.removeEventListener('pointerdown', onDown); b.removeEventListener('focusin', onFocus) };
  }, [k]);
}
setHsReveal((k, el) => hsReveal(k as HsKey, el));
