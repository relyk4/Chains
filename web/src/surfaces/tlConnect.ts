// Drag to connect on the timeline (#564): from the handle at a bar's end onto a milestone, or from an external's handle
// onto a bar, whose nearer half says whether the task can't start or can't finish until it's delivered. The line is drawn
// straight into the page while it's dragged, as the date drag moves its bar; the plan changes once, on the drop.
import type { PointerEvent as RPointerEvent } from 'react';
import { markLocked, markSay, markTasks, markWhy, setMark } from '../model/tlPick';
import type { Item } from '../model/types';
import { hsGet, hsSet } from '../state/hscroll';
import { mutate, store, toast, toastClear } from '../state/store';
import { edgeScroll, pageY, press, type At } from '../ui/press';

interface Drop { m: Item; t: Item; type: 'FS' | 'FF'; no: string }
/** A line being dragged from item `from`: where it starts in the pane, the line, and what it is over. */
interface Drag { from: Item; pane: HTMLElement; sx: number; sy: number; line: SVGSVGElement; at: Element | null; drop: Drop | null }

const SVG = 'http://www.w3.org/2000/svg';

/** Starts from handle h of item `from`. */
export function connectStart(e: RPointerEvent, h: HTMLElement, from: Item) {
  const pane = h.closest<HTMLElement>('.tlp'), own = h.parentElement; if (!pane || !own) return;
  const p = pane.getBoundingClientRect(), r = own.getBoundingClientRect(), task = from.type === 'task', line = document.createElementNS(SVG, 'svg');
  const d: Drag = { from, pane, sx: (task ? r.right : r.left + r.width / 2) - p.left, sy: (task ? r.top + r.height / 2 : h.classList.contains('up') ? r.top : r.bottom) - p.top, line, at: null, drop: null };
  press(e, {
    el: h,
    start: () => { line.setAttribute('class', 'tlls tldrag'); line.appendChild(document.createElementNS(SVG, 'path')); pane.appendChild(line); document.documentElement.classList.add('tlcn') },
    move: at => draw(d, at),
    end: ok => end(d, ok),
  });
}
/** What a drop on el at clientX would connect; no: why it can't, '' when it can. null where nothing can be dropped. */
function dropAt(from: Item, el: HTMLElement | null, x: number): Drop | null {
  const C = store.get().plan.C, n = el && C.map[el.dataset.id!]; if (!n) return null;
  const task = from.type === 'task'; if (n.type !== (task ? 'ms' : 'task')) return null;
  const [m, t] = task ? [n, from] : [from, n], r = el.getBoundingClientRect(), type = !task && x > r.left + r.width / 2 ? 'FF' : 'FS', k = markTasks(C, m)(t);
  const same = !!k.l && !k.via && (m.type === 'ms' || (k.l.type[1] === 'F') === (type === 'FF')), why = markLocked(m) || markWhy(C, k);
  return { m, t, type, no: why ? `${C.lbl[t.id]} can't be connected to ${C.lbl[m.id]}: ${why}` : same ? `${C.lbl[t.id]} is already connected to ${C.lbl[m.id]}` : '' };
}
function draw(d: Drag, at: At): boolean {
  const scrolled = scrollBox(d.pane, at), p = d.pane.getBoundingClientRect(), x = Math.round(at.x - p.left), y = Math.round(at.y - p.top), x0 = Math.round(d.sx), y0 = Math.round(d.sy);
  d.line.firstElementChild!.setAttribute('d', d.from.type === 'task' ? `M${x0},${y0}H${x}V${y}` : `M${x0},${y0}V${y}H${x}`);
  const el = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('.tmk[data-id],.tk[data-id],.tko[data-id]') ?? null, to = dropAt(d.from, el, at.x);
  if (d.at !== el) { d.at?.classList.remove('tlto', 'tlno'); d.at = el }
  el?.classList.toggle('tlto', !!to && !to.no); el?.classList.toggle('tlno', !!to?.no);
  const say = (k: Drop | null) => k ? k.no || markSay(store.get().plan.C, k.m, k.t.id, k.type) : '', was = say(d.drop), now = say(to);
  d.drop = to; if (now !== was) { if (now) toast(now); else toastClear() }
  return scrolled;
}
/** By an edge of what's on screen: the page and the Gantt sideways, or the map's timeline box. */
function scrollBox(pane: HTMLElement, at: At): boolean {
  const box = pane.closest<HTMLElement>('.tlb')!, full = !!pane.closest('.ganttv'), b = box.getBoundingClientRect(), head = box.querySelector('.tla')!.getBoundingClientRect(), col = box.querySelector('.tlc')!.getBoundingClientRect();
  const right = Math.min(document.getElementById('ganttv')?.getBoundingClientRect().right || Infinity, full ? Infinity : b.right, innerWidth);
  const sideways = edgeScroll(at.x, at.dx, col.right, right, full ? { at: () => hsGet('gantt'), to: n => { hsSet('gantt', n) } } : { at: () => box.scrollLeft, to: n => { box.scrollLeft = n } });
  const down = edgeScroll(at.y, at.dy, head.bottom, Math.min(b.bottom, innerHeight), full ? pageY : { at: () => box.scrollTop, to: n => { box.scrollTop = n } });
  return sideways || down;
}
function end(d: Drag, ok: boolean) {
  d.line.remove(); d.at?.classList.remove('tlto', 'tlno'); document.documentElement.classList.remove('tlcn');
  const k = d.drop;
  if (!ok || !k) { toastClear(); return }
  if (k.no) { toast(k.no + '.'); return }
  // Refused by a field lock (#421): the lock's message stays (#629).
  if (mutate(S => { setMark(S, k.m, k.t.id, k.type); return true })) toast(markSay(store.get().plan.C, k.m, k.t.id, k.type) + '.');
}
