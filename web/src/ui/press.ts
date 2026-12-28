// What every drag of a shape or an edge has in common (decision 288): bars on the map and the Gantt, entries on the
// roadmap, time off in the Calendar, column and panel edges. A list's items go through dnd.tsx instead. press() follows
// the one pointer that went down: a drag starts after SLOP pixels, moves at most once a frame, keeps going while it is held
// by an edge that scrolls, and ends once, as let go or as called off (Esc, the system taking the pointer, the window
// losing focus, its view leaving the page). The click that comes with its end never reaches the page. Where things land, and what is drawn on the
// way, stays with each caller.
import type { PointerEvent as RPointerEvent } from 'react';

/** How far a press moves before it is a drag: less is a click. */
export const SLOP = 5;

/** Where the pointer is in the window, and how far it is from where it went down. */
export interface At { x: number; y: number; dx: number; dy: number }

export interface Drag {
  /** Pixels before it starts; 0 starts with the press itself. */
  slop?: number;
  /** Only travel this way starts it, so a swipe the other way still scrolls. */
  axis?: 'x' | 'y';
  /** What the pointer stays with once it's a drag; by default what the handler is on. */
  el?: Element;
  /** A press here is never a click, even one that didn't move (a resize handle over something that opens). */
  mute?: boolean;
  /** The drag begins. false gives it up. */
  start?: (at: At) => unknown;
  /** At most once a frame. true asks for the next frame too, though the pointer rests: it is scrolling by an edge. */
  move: (at: At) => unknown;
  /** Once per drag that began: let go (ok), or called off. */
  end: (ok: boolean, at: At) => void;
}

interface Live { pid: number; on: boolean; axis: Drag['axis']; stop: () => void }
let live: Live | null = null;

/** Whether something is being dragged: what would redraw it or move it on waits. */
export const dragging = () => !!live?.on;
/** Whether a pointer is down on something that can be dragged. */
export const held = () => live !== null;
/** Whether a sideways swipe must leave the pointer alone: it is dragging something, or may be about to. */
export const pressed = () => !!live && (live.on || live.axis !== 'y');

/** Calls off what is being dragged, or may be about to be, whatever began it: something else has taken over. */
export const letGo = () => live?.stop();

/** The view a press is in, and whether it has gone since: another one is up, or its panel shut. What is dragged can't
 * answer, as it may be drawn anew on the way (a block carried to another day). */
function goneFrom(el: Element): () => boolean {
  const home = el.closest('[role=tabpanel],[role=dialog],main') ?? el, id = home.id;
  // checkVisibility: jsdom has none.
  return () => !home.isConnected || home.id !== id || !!home.closest('[hidden]') || home.checkVisibility?.() === false;
}

/** Call from a pointerdown; letGo() calls it off. */
export function press(e: PointerEvent | RPointerEvent, o: Drag): void {
  const pid = e.pointerId, x0 = e.clientX, y0 = e.clientY, el = o.el ?? e.currentTarget as Element, slop = o.slop ?? SLOP;
  if (live && live.pid !== pid) return; // a second finger
  live?.stop(); // its release was never seen
  const off = new AbortController(), cap = { signal: off.signal, capture: true };
  const gone = goneFrom(el);
  let x = x0, y = y0, raf = 0, due = false;
  const at = (): At => ({ x, y, dx: x - x0, dy: y - y0 });
  const draw = () => {
    due = false;
    if (gone()) { me.stop(); return }
    const more = o.move(at()) === true;
    if (live !== me) return;
    raf = requestAnimationFrame(() => { raf = 0; if (more || due) draw() });
  };
  /** held: the button is still down. */
  const finish = (ok: boolean, held: boolean) => {
    if (live !== me) return;
    ok &&= !gone();
    off.abort(); cancelAnimationFrame(raf);
    if (ok && due) o.move(at());
    live = null;
    if (me.on || o.mute) eatClick(held ? pid : null, e.pointerType);
    if (me.on) o.end(ok, at());
  };
  const begin = () => {
    if (o.start?.(at()) === false) { finish(false, true); return }
    me.on = true;
    try { el.setPointerCapture(pid) } catch { /* the pointer is already gone */ }
    draw();
  };
  const me: Live = { pid, on: false, axis: o.axis, stop: () => finish(false, true) };
  live = me;
  window.addEventListener('pointermove', ev => {
    if (ev.pointerId !== pid) return;
    // Its release was never seen. A finger that moves is always down.
    if (!ev.buttons && (ev.pointerType === 'mouse' || ev.pointerType === 'pen')) { finish(false, false); return }
    x = ev.clientX; y = ev.clientY;
    if (me.on) { if (raf) due = true; else draw() }
    else if ((o.axis === 'x' ? Math.abs(x - x0) : o.axis === 'y' ? Math.abs(y - y0) : Math.hypot(x - x0, y - y0)) >= slop) begin();
  }, cap);
  window.addEventListener('pointerup', ev => { if (ev.pointerId === pid) finish(true, false) }, cap);
  window.addEventListener('pointercancel', ev => { if (ev.pointerId === pid) finish(false, false) }, cap);
  window.addEventListener('blur', me.stop, { signal: off.signal });
  // Nor does it select the text it passes.
  window.addEventListener('selectstart', ev => ev.preventDefault(), cap);
  // From window's capture phase, so Esc calls the drag off before it closes a panel or a dialog.
  window.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); me.stop() } }, cap);
  if (!slop) begin();
}

let eating: AbortController | null = null;
/** Swallows the click the browser sends as a drag ends. pid: the button is still down, so it comes with that release. */
function eatClick(pid: number | null, type: string) {
  eating?.abort();
  const off = eating = new AbortController(), cap = { signal: off.signal, capture: true }, drop = () => off.abort();
  // A mouse's click comes right behind its release, a finger's a moment later.
  const last = () => setTimeout(drop, type === 'mouse' ? 0 : TAP);
  window.addEventListener('click', ev => { ev.preventDefault(); ev.stopImmediatePropagation(); drop() }, cap);
  // A new press, or a button pressed by key, means the click never came: the next one is real.
  window.addEventListener('pointerdown', drop, cap);
  window.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') drop() }, cap);
  if (pid === null) { last(); return }
  window.addEventListener('pointerup', ev => { if (ev.pointerId === pid) last() }, cap);
  window.addEventListener('pointercancel', ev => { if (ev.pointerId === pid) drop() }, cap);
}
const TAP = 350;

/** Tells a double press by itself, since a finger never sends dblclick: the second within 500 ms, on the same spot of the same
 * thing (key). clear() after a drag, whose press isn't half of one. */
export function twice() {
  let last: { t: number; x: number; y: number; key: string } | null = null;
  return {
    hit(e: PointerEvent | RPointerEvent, key = '') {
      const was = last, yes = was !== null && was.key === key && e.timeStamp - was.t < 500 && Math.hypot(e.clientX - was.x, e.clientY - was.y) < SLOP;
      last = yes ? null : { t: e.timeStamp, x: e.clientX, y: e.clientY, key };
      return yes;
    },
    clear() { last = null },
  };
}

/** What a drag scrolls, one way: `to` clamps by itself. */
export interface Scroller { at: () => number; to: (n: number) => void }
/** The page itself, which scrolls every view up and down. */
export const pageY: Scroller = { at: () => scrollY, to: n => scrollTo(scrollX, n) };
/** How near an edge scrolls, and how far each frame. */
const EDGE = 40, STEP = 14;
/** Scrolls while the pointer, at p, has been dragged (by) to either end of lo to hi; one that started there and goes the
 * other way doesn't. Whether anything moved: return it from move(), and the drag goes on while the pointer rests there. */
export function edgeScroll(p: number, by: number, lo: number, hi: number, s: Scroller): boolean {
  // A strip too narrow to aim in never scrolls.
  const d = hi - lo < 3 * EDGE ? 0 : p > hi - EDGE && by >= SLOP ? STEP : p < lo + EDGE && by <= -SLOP ? -STEP : 0;
  if (!d) return false;
  const was = s.at();
  s.to(was + d);
  return s.at() !== was;
}
