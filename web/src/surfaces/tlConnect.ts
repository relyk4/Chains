// Drag to connect on the timeline (#564): from the handle at a bar's end onto a milestone, or from an external's handle
// onto a bar, whose nearer half says whether the task can't start or can't finish until it's delivered. The line is drawn
// straight into the page while it's dragged, as the date drag moves its bar; the plan changes once, on the drop.
import type { PointerEvent as RPointerEvent } from 'react';
import { markLocked, markSay, markTasks, markWhy, setMark } from '../model/tlPick';
import type { Item } from '../model/types';
import { hsGet, hsSet } from '../state/hscroll';
import { mutate, store, toast, toastClear } from '../state/store';

interface Drop { m: Item; t: Item; type: 'FS' | 'FF'; no: string }
interface Drag { from: Item; pane: HTMLElement; x0: number; y0: number; sx: number; sy: number; cx: number; cy: number; pid: number; line: SVGSVGElement | null; at: Element | null; drop: Drop | null; raf: number; off: AbortController; done: (held: boolean) => void }
let cd: Drag | null = null;
export const connecting = () => cd !== null;

const SVG = 'http://www.w3.org/2000/svg', EDGE = 40, STEP = 14;

/** Starts from handle h of item `from`; done runs once a drag that moved has ended, held when
 * Esc ended it with the button still down. */
export function connectStart(e: RPointerEvent, h: HTMLElement, from: Item, done: (held: boolean) => void) {
  const pane = h.closest<HTMLElement>('.tlp'), own = h.parentElement; if (!pane || !own) return;
  const p = pane.getBoundingClientRect(), r = own.getBoundingClientRect(), off = new AbortController(), o = { signal: off.signal };
  const task = from.type === 'task';
  cd = { from, pane, x0: e.clientX, y0: e.clientY, sx: (task ? r.right : r.left + r.width / 2) - p.left, sy: (task ? r.top + r.height / 2 : h.classList.contains('up') ? r.top : r.bottom) - p.top, cx: e.clientX, cy: e.clientY, pid: e.pointerId, line: null, at: null, drop: null, raf: 0, off, done };
  window.addEventListener('pointermove', move, { ...o, passive: false });
  window.addEventListener('pointerup', ev => { if (ev.pointerId === cd?.pid) end(false) }, o);
  window.addEventListener('pointercancel', ev => { if (ev.pointerId === cd?.pid) end(true) }, o);
  // Capture, like the date drag: Esc cancels the drag before the page's Esc closes a panel.
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); end(true, true) } }, { ...o, capture: true });
}
function move(e: PointerEvent) {
  const d = cd; if (!d || e.pointerId !== d.pid) return;
  d.cx = e.clientX; d.cy = e.clientY;
  if (!d.line) {
    if (Math.hypot(d.cx - d.x0, d.cy - d.y0) < 4) return;
    d.line = document.createElementNS(SVG, 'svg'); d.line.setAttribute('class', 'tlls tldrag'); d.line.appendChild(document.createElementNS(SVG, 'path')); d.pane.appendChild(d.line);
    document.documentElement.classList.add('tlcn');
  }
  e.preventDefault(); cancelAnimationFrame(d.raf); draw();
}
/** What a drop on el at clientX would connect; no: why it can't, '' when it can. null where nothing can be dropped. */
function dropAt(from: Item, el: HTMLElement | null, x: number): Drop | null {
  const C = store.get().plan.C, n = el && C.map[el.dataset.id!]; if (!n) return null;
  const task = from.type === 'task'; if (n.type !== (task ? 'ms' : 'task')) return null;
  const [m, t] = task ? [n, from] : [from, n], r = el.getBoundingClientRect(), type = !task && x > r.left + r.width / 2 ? 'FF' : 'FS', k = markTasks(C, m)(t);
  const same = !!k.l && !k.via && (m.type === 'ms' || (k.l.type[1] === 'F') === (type === 'FF')), why = markLocked(m) || markWhy(C, k);
  return { m, t, type, no: why ? `${C.lbl[t.id]} can't be connected to ${C.lbl[m.id]}: ${why}` : same ? `${C.lbl[t.id]} is already connected to ${C.lbl[m.id]}` : '' };
}
function draw() {
  const d = cd; if (!d?.line) return; d.raf = 0;
  const scrolled = nudge(d), p = d.pane.getBoundingClientRect(), x = Math.round(d.cx - p.left), y = Math.round(d.cy - p.top), x0 = Math.round(d.sx), y0 = Math.round(d.sy);
  d.line.firstElementChild!.setAttribute('d', d.from.type === 'task' ? `M${x0},${y0}H${x}V${y}` : `M${x0},${y0}V${y}H${x}`);
  const el = document.elementFromPoint(d.cx, d.cy)?.closest<HTMLElement>('.tmk[data-id],.tk[data-id],.tko[data-id]') ?? null, to = dropAt(d.from, el, d.cx);
  if (d.at !== el) { d.at?.classList.remove('tlto', 'tlno'); d.at = el }
  el?.classList.toggle('tlto', !!to && !to.no); el?.classList.toggle('tlno', !!to?.no);
  const say = (k: Drop | null) => k ? k.no || markSay(store.get().plan.C, k.m, k.t.id, k.type) : '', was = say(d.drop), now = say(to);
  d.drop = to; if (now !== was) { if (now) toast(now); else toastClear() }
  if (scrolled) d.raf = requestAnimationFrame(draw);
}
/** Near an edge of what's on screen, scrolls toward it: the page and the Gantt sideways, or the map's timeline box. */
function nudge(d: Drag): boolean {
  const box = d.pane.closest<HTMLElement>('.tlb')!, full = !!d.pane.closest('.ganttv'), b = box.getBoundingClientRect(), head = box.querySelector('.tla')!.getBoundingClientRect(), col = box.querySelector('.tlc')!.getBoundingClientRect();
  const top = head.bottom, bot = Math.min(b.bottom, innerHeight), left = col.right, right = Math.min(document.getElementById('ganttv')?.getBoundingClientRect().right || Infinity, full ? Infinity : b.right, innerWidth);
  const dy = d.cy > bot - EDGE ? STEP : d.cy < top + EDGE ? -STEP : 0, dx = d.cx > right - EDGE ? STEP : d.cx < left + EDGE ? -STEP : 0; if (!dx && !dy) return false;
  const at = () => full ? [scrollY, hsGet('gantt')] : [box.scrollTop, box.scrollLeft], [y, x] = at() as [number, number];
  if (full) { if (dy) scrollBy(0, dy); if (dx) hsSet('gantt', x + dx) } else box.scrollBy(dx, dy);
  const [y1, x1] = at() as [number, number]; return y1 !== y || x1 !== x;
}
function end(cancel: boolean, held = false) {
  const d = cd; if (!d) return; cd = null;
  cancelAnimationFrame(d.raf); d.off.abort(); d.line?.remove(); d.at?.classList.remove('tlto', 'tlno'); document.documentElement.classList.remove('tlcn');
  if (!d.line) return;
  d.done(held);
  const k = d.drop;
  if (cancel || !k) { toastClear(); return }
  if (k.no) { toast(k.no + '.'); return }
  // Refused by a field lock (#421): the lock's message stays (#629).
  if (mutate(S => { setMark(S, k.m, k.t.id, k.type); return true })) toast(markSay(store.get().plan.C, k.m, k.t.id, k.type) + '.');
}
