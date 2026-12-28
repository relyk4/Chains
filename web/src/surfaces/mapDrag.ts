// Every pointer interaction on the map (drag.js, the map parts of sizes.js and handlers.js): dragging bars and markers
// between steps and rows, reordering Work breakdown rows, drawing links, nudging lines, panning, Space-pan, the link
// handles and tag hovers, resizing the Work breakdown column, steps and the timeline, Ctrl/Cmd+wheel and pinch zoom,
// and the board's clicks and Enter/Space. Previews move the drawn elements straight in the DOM, at most once a frame;
// the store changes once, when a drag ends. Auto-scroll by an edge keeps going on animation frames. installMap() wires it all to #board and returns the cleanup.
import { TOGK, TYPES, link } from '../model/core';
import { downOf, groupOf, lvlOf, prioPut, ROOT, rowsVisible } from '../model/compute';
import { gateTxt, markAt, markRows, placeMark, spotPh } from '../model/items';
import type { Computed, Item, LinkType, Nudge, Plan, Row } from '../model/types';
import { addItem } from '../state/actions';
import { hsBusyWhen, hsGet, hsSet } from '../state/hscroll';
import { edLk, go, moveGate, moveRelGate, moveTo, placeItem } from '../state/items';
import { relShow } from '../state/releases';
import { setLbW, setStDef, setStLive, setTlH, sizes, stMin } from '../state/sizes';
import { canEdit, clearFlt, editView, mutate, pollBusyWhen, setView, store, toast, zClamp } from '../state/store';
import { openItem } from './QuickEdit';
import { mselToggle } from './Bulk';
import { zoomTo } from '../state/actions';
import type { Geo, GeoLine } from './mapLayout';
import { rowPad } from './mapLayout';
import { tdActive } from './Timeline';

interface MapCtx {
  board: HTMLElement;
  grid: () => HTMLElement;
  geo: () => Geo;
  /** Remounts #grid from the store, dropping every preview's DOM changes. */
  redraw: () => void;
  /** Runs fn after the next render's layout. */
  post: (fn: () => void) => void;
  /** An item's own map (#754), which scrolls and zooms by itself: its rows stay where they are, and a link drawn on it
   * opens no editor. */
  item?: { hs: Scroller; z: () => number };
}
/** The map's sideways scroll. */
interface Scroller { get: () => number; set: (x: number) => void }
const st = () => store.get().plan, vw = () => store.get().v;
const q = <T extends Element = HTMLElement>(c: ParentNode, s: string) => c.querySelector<T>(s);

// ------------------------------------------------------------------ shared drag state
interface BarBase { id: string; rel?: boolean; el: HTMLElement; gt: boolean; l0: number; t0: number; x0: number; y0: number; sx: number; sy: number; from: number; min: number; pid: number; tgt: number; raf: number }
/** A bar or marker drag once the pointer has moved 6px: its ghost and, when it can change rows, row. */
type BarLive = BarBase & { on: true; cx: number; cy: number; gh: HTMLElement; row: RowM | null };
type BarDrag = (BarBase & { on: false }) | BarLive;
/** A drop spot. A milestone's or external's (#175) is index k of group g's rows; spots for several groups at one
 * height are alternatives (alt, the first included), picked by lv, their outline level. */
interface Slot { y: number; p?: string | null; ref?: string | null; after?: boolean; same: boolean; at?: number | null; txt?: string; g?: string | null; k?: number; lv?: number; x?: number; ph?: string; alt?: Slot[] }
/** Drop spots by height, and spans that snap to their nearer edge; lv and cg: the dragged item's level and group (#175). */
interface Slots { by: Map<number, Slot>; spans: [number, number, Slot?][]; lv?: number; cg?: string | null }
/** ln: the drop line in the labels and in the chart. */
interface RowM extends Slots { i: number; lo: number; hi: number; x: number; pr: boolean; ln: [HTMLElement, HTMLElement]; tgt?: Slot | false | null }
/** A Work breakdown row drag. For a milestone (#175) the pointer's x picks the level: p0 is level 0's indent, ls one level. */
interface RowMvBase { id: string; el: HTMLElement; lab: HTMLElement; y0: number; cx: number; cy: number; pid: number; raf: number }
interface RowMvLive extends RowMvBase, Slots { on: true; blk: HTMLElement[]; lo: number; hi: number; ly0: number; pr: boolean; p0: number; ls: number; x: number; ln: HTMLElement; tgt: Slot | null }
type RowMv = (RowMvBase & { on: false }) | RowMvLive;
let drag: BarDrag | null = null, rowMv: RowMv | null = null, noClick = false, spaceOn = false;
let ld: { id: string; side: string; el: HTMLElement; x0: number; y0: number; sx: number; sy: number; on: boolean; hit: Hit | null; svg?: SVGSVGElement; edge?: HTMLElement; lab?: HTMLElement } | null = null;
let lnd: { g: GeoLine; k: string; el: Element; v: boolean; x0: number; y0: number; pid: number; on: boolean; n0: Nudge; nz: Nudge | null } | null = null;
let pan: { x0: number; y0: number; sl: number; st: number; pid: number; on: boolean } | null = null;
let lb: { x0: number; w0: number; w: number; prev: number | null; on: boolean } | null = null;
let stD: { x0: number; ci: number; k: number; all: boolean; own: boolean; mb: number; a: number; sl: number; cw: number; w0: number; gw: number; prev: number | null; w: number | null; on: boolean } | null = null;
let tz: { y0: number; h0: number; h: number; prev: number | null; on: boolean } | null = null;
/** Any map drag or resize in progress (zoom and touch swipes wait for it). */
const mapBusy = () => !!(drag || ld || lnd?.on || pan?.on || lb || stD || tz || rowMv?.on || tdActive());
pollBusyWhen(mapBusy);
hsBusyWhen(() => !!(drag || ld || lnd || pan || lb || stD || rowMv?.on || tdActive()));
/** The click that ends a drag is swallowed. After Esc the button is still down, so the click after its release too. */
function dragNoClick(esc?: boolean) {
  noClick = true; if (!esc) { setTimeout(() => { noClick = false }, 0); return }
  const off = () => { removeEventListener('pointerup', off); removeEventListener('pointercancel', off); setTimeout(() => { noClick = false }, 0) }; addEventListener('pointerup', off); addEventListener('pointercancel', off);
}
const swallow = () => { noClick = true; setTimeout(() => { noClick = false }, 0) };

// ------------------------------------------------------------------ row drop spots (rowSlots, markSlots, prSlots)
const rowUnder = (C: Computed, n: Row, a: Row) => { for (let p = C.map[(n as Item).parent!]; p; p = C.map[p.parent!]) if (p === a) return true; return false };
const rowNo = (it: Item) => "Can't drop here. " + (it.type === 'task' ? 'Tasks go inside a feature' : it.type === 'feat' ? 'Features go inside an objective' : it.type === 'obj' ? 'Objectives go between objectives' : `Drop it between tasks, features or objectives, or in the ${it.type === 'ms' ? 'Milestones' : 'External dependencies'} section`);
function rowSlots(S: Plan, C: Computed, it: Item, rows: Row[], RH: number): Slots {
  const T = it.type, pk = it.parent || null, by = new Map<number, Slot>(), spans: Slots['spans'] = [];
  const at = S.items.filter(n => (n.parent || null) === pk && n.type === T && n !== it).map(n => n.id), now = S.items.filter(n => (n.parent || null) === pk && n.type === T).indexOf(it);
  const add = (y: number, p: string | null, ref: string | null, after: boolean) => { const same = ref === it.id || p === pk && (ref ? at.indexOf(ref) + (after ? 1 : 0) : at.length) === now, o = by.get(y); if (o && (o.same || !same && !after)) return; by.set(y, { y, p, ref, after, same }) };
  rows.forEach((n, i) => {
    const np = (n as Item).parent || null;
    if (n.type === T) {
      let j = i; while (j + 1 < rows.length && rowUnder(C, rows[j + 1]!, n)) j++;
      add(i * RH, np, n.id, false); add((j + 1) * RH, np, n.id, true); spans.push([i * RH, (j + 1) * RH]);
    } else if ((T === 'task' && n.type === 'feat' || T === 'feat' && n.type === 'obj') && !(rows[i + 1]?.type === T && (rows[i + 1] as Item).parent === n.id)) add((i + 1) * RH, n.id, null, false);
  });
  return { by, spans };
}
/** A milestone's or external's row group's outline level (#175): 0 for its top section and between objectives. */
const markLv = (C: Computed, g: string | null) => g === null || g === ROOT ? 0 : C.map[g]?.type === 'obj' ? 1 : 2;
/** Where index k of group g's rows puts milestone or external it: "between 1.2.1 and 1.2.2", "first in 1.2", "after 3". */
const markPh = (C: Computed, it: Item, g: string | null, k: number) =>
  spotPh(C, markRows(C, it.id, g), k, g === ROOT, g === null ? (it.type === 'ms' ? 'Milestones' : 'External dependencies') : C.lbl[g]!);
/** Milestones and externals (#175): at each edge of a row, a spot in the row's group, and in an objective or feature
 * right under its row (its end when it's collapsed). Rows of the other kind's top section offer none. */
function markSlots(S: Plan, C: Computed, it: Item, rows: Row[], RH: number, pad: (lv: number) => number): Slots {
  const by = new Map<number, Slot>(), spans: Slots['spans'] = [], cur = markAt(C, it.id), seen = new Set<string>(), ms = it.type === 'ms';
  const add = (y: number, g: string | null, k: number) => {
    const key = `${y} ${g} ${k}`; if (seen.has(key)) return; seen.add(key);
    const lv = markLv(C, g), ph = markPh(C, it, g, k), s: Slot = { y, g, k, lv, x: pad(lv), ph, txt: ph[0]!.toUpperCase() + ph.slice(1), same: g === cur.g && k === cur.k }, o = by.get(y);
    if (o) (o.alt ??= [o]).push(s); else by.set(y, s);
  };
  rows.forEach((r, i) => {
    if (r.type === 'msh' || r.type === 'exth' || r.type === 'nph') { if (r.type === (ms ? 'msh' : 'exth') && !(ms ? S.msCollapsed : S.extCollapsed)) add((i + 1) * RH, null, 0); return }
    const n = r as Item, g = groupOf(n); if (g === null && n.type !== it.type) return;
    spans.push([i * RH, (i + 1) * RH]);
    if (n === it) { add(i * RH, cur.g, cur.k); add((i + 1) * RH, cur.g, cur.k); return }
    let j = i; while (j + 1 < rows.length && rowUnder(C, rows[j + 1]!, n)) j++;
    const k = markRows(C, it.id, g).indexOf(n); add(i * RH, g, k); add((j + 1) * RH, g, k + 1);
    if (n.type === 'obj' || n.type === 'feat') add((i + 1) * RH, n.id, n.collapsed ? markRows(C, it.id, n.id).length : 0);
  });
  return { by, spans, lv: markLv(C, cur.g), cg: cur.g };
}
function prSlots(S: Plan, C: Computed, it: Item, rows: Row[], RH: number): Slots {
  const by = new Map<number, Slot>(), spans: Slots['spans'] = [], p = S.prio.filter(x => C.rank[x]), qq = p.filter(x => x !== it.id), di = rows.findIndex(r => r.type === 'nph');
  const add = (y: number, at: number | null) => { const o: Slot = { y, at, same: at === null ? !C.rank[it.id] : p.indexOf(it.id) === at, txt: at === null ? 'Take it off the priority list' : `Move to priority ${at + 1}` }; by.set(y, o); return o };
  let last = -1;
  rows.forEach((n, i) => { if (n.type === 'task' && C.rank[n.id]) { add(i * RH, n.id === it.id ? p.indexOf(it.id) : qq.indexOf(n.id)); spans.push([i * RH, (i + 1) * RH]); last = i } });
  if (last < 0) add(di * RH, qq.length); else add((last + 1) * RH, rows[last]!.id === it.id ? p.indexOf(it.id) : qq.indexOf(rows[last]!.id) + 1);
  spans.push([(di + 1) * RH, rows.length * RH, add((di + 1) * RH, null)]);
  return { by, spans };
}
/** The drop spot at height y. Of alternatives at one height, the one nearest level lv, then the one in the dragged
 * item's own group, then the deeper. */
function rowSlotAt(m: Slots, y: number, RH: number, lv = m.lv ?? 0) {
  const sp = m.spans.find(([a, b]) => y >= a && y < b); let s: Slot | null = null;
  if (sp) s = sp[2] || m.by.get(y - sp[0] < sp[1] - y ? sp[0] : sp[1]) || null;
  else { let bd = RH * .75; for (const o of m.by.values()) { const d = Math.abs(o.y - y); if (d < bd) { bd = d; s = o } } }
  const rank = (o: Slot) => [Math.abs(o.lv! - lv), o.g === m.cg ? 0 : 1, -o.lv!];
  return s?.alt ? s.alt.reduce((b, o) => { const ro = rank(o), rb = rank(b), i = ro.findIndex((v, j) => v !== rb[j]); return i >= 0 && ro[i]! < rb[i]! ? o : b }) : s;
}
const slotsFor = (S: Plan, C: Computed, it: Item, rows: Row[], RH: number, pr: boolean, pad: (lv: number) => number) => pr ? prSlots(S, C, it, rows, RH) : C.isP(it.id) ? markSlots(S, C, it, rows, RH, pad) : rowSlots(S, C, it, rows, RH);
/** The change a drop spot makes, run inside mutate(): a priority, a place among a group's rows, or a place in the
 * outline (a parent it lands in opens). */
const rowPut = (id: string, s: Slot) => (S: Plan, C: Computed) => {
  if ('at' in s && s.at !== undefined) { prioPut(S, C, id, s.at); return }
  if (s.k !== undefined) { placeMark(S, C, id, s.g ?? null, s.k); return }
  const it = C.map[id]!, np = s.p !== (it.parent || null); placeItem(S, C, id, s.p!, s.ref!, s.after); if (np && C.map[s.p!]) C.map[s.p!]!.collapsed = false;
};
const slotTxt = (C: Computed, s: Slot) => s.txt || (s.ref ? `Move to ${s.after ? 'after' : 'before'} ${C.lbl[s.ref]}` : `Move into ${C.lbl[s.p!]}`);

// ------------------------------------------------------------------ link handles, hovers
type Hit = { id: string; side: string; type: LinkType; x: number; y: number; h: number; why: { tag: string; msg: string } | null };
let lkHov: { id: string; els: HTMLElement[] } | null = null, tgHov: { li: string; el: HTMLElement } | null = null;
function lkHide() { if (lkHov) { lkHov.els.forEach(h => h.remove()); lkHov = null } }
function tgHide() { if (tgHov) { tgHov.el.remove(); tgHov = null } }

/** What every gesture installer shares: the map context, its board, and on() bound to installMap's AbortController. */
interface K { x: MapCtx; board: HTMLElement; on: <E extends Event>(t: EventTarget, type: string, f: (e: E) => void, o?: AddEventListenerOptions) => void; geo: () => Geo; grid: () => HTMLElement; hdrBottom: () => number; hs: Scroller; z: () => number }
function kit(x: MapCtx, ac: AbortController): K {
  const { board, grid, geo } = x, on = <E extends Event>(t: EventTarget, type: string, f: (e: E) => void, o: AddEventListenerOptions = {}) => t.addEventListener(type, f as EventListener, { ...o, signal: ac.signal });
  return { x, board, on, geo, grid, hdrBottom: () => q(grid(), '.hdr')!.getBoundingClientRect().bottom, hs: x.item?.hs ?? { get: () => hsGet('map'), set: v => hsSet('map', v) }, z: x.item?.z ?? (() => vw().mapZ) };
}

// ---------------------------------------------------------------- bar and marker drags (#48)
function barDrags(kx: K) {
  const { x, board, on, geo, grid, hdrBottom, hs } = kx;
  on(board, 'pointerdown', (e: PointerEvent) => {
    if (!canEdit(store.get())) return; // a viewer's map doesn't drag (#375)
    const t0 = e.target as Element;
    const rk = t0.closest<HTMLElement>('.rmk');
    if (rk) { const { C } = st(), r = e.button === 0 && C.rel.find(x => x.r.id === rk.dataset.rmk); if (r && r.land) drag = { id: r.r.id, rel: true, el: rk, gt: true, l0: parseFloat(rk.style.left) || 0, t0: 0, x0: e.clientX, y0: e.clientY, sx: hs.get(), sy: scrollY, on: false, from: r.at, min: r.land, pid: e.pointerId, tgt: r.at, raf: 0 }; return }
    const b = t0.closest<HTMLElement>('.b,.mk,.xk'); if (!b || e.button !== 0) return; const { C } = st(), t = C.map[b.dataset.id!]; if (!t) return;
    drag = { id: t.id, el: b, gt: t.type !== 'task', l0: parseFloat(b.style.left) || 0, t0: parseFloat(b.style.top) || 0, x0: e.clientX, y0: e.clientY, sx: hs.get(), sy: scrollY, on: false, from: C.step[t.id]!, min: C.minOf(t.id), pid: e.pointerId, tgt: C.step[t.id]!, raf: 0 };
  });
  function dragStart(d: BarBase): BarLive {
    try { d.el.setPointerCapture(d.pid) } catch { /* the pointer is gone */ }
    const g = grid(), G = geo(); d.el.classList.add('drag'); g.classList.add('dragging'); g.style.width = (parseFloat(g.style.width) + G.CW) + 'px';
    const ch = q(g, '.chart')!, gh = document.createElement('div'); gh.className = 'ghost'; gh.appendChild(document.createElement('span')); ch.appendChild(gh);
    const a: BarLive = { ...d, on: true, cx: d.x0, cy: d.y0, gh, row: null }; drag = a;
    const { S, C } = st(), v = vw(), it = !d.rel && !x.item ? C.map[d.id] : undefined, rows = it && rowsVisible(S, C, { prio: v.prioRows }), i = rows ? rows.findIndex(r => r.id === d.id) : -1;
    if (!it || !rows || i < 0 || v.prioRows && it.type !== 'task') return a;
    const row = { i, lo: -i * G.RH, hi: (rows.length - 1 - i) * G.RH, x: rowPad(v.prioRows ? 0 : lvlOf(C, it), G.W, v.mapZ), pr: v.prioRows, ...slotsFor(S, C, it, rows, G.RH, v.prioRows, lv => rowPad(lv, G.W, v.mapZ)) };
    const rdl = (p: HTMLElement, label: boolean) => { const l = document.createElement('div'); l.className = 'rdl'; l.hidden = true; if (label) l.appendChild(document.createElement('span')); p.appendChild(l); return l };
    a.row = { ...row, ln: [rdl(q(g, '.labels')!, true), rdl(ch, false)] };
    return a;
  }
  function dragAt() {
    const d = drag; if (!d || !d.on) return; d.raf = 0;
    const G = geo(), r = board.getBoundingClientRect(), sx = hs.get(), sy = scrollY, top = hdrBottom(), bot = Math.min(r.bottom, innerHeight), { C } = st();
    if (d.cx > r.right - 48) hs.set(sx + 16); else if (d.cx < r.left + G.LW + 48) hs.set(sx - 16);
    if (d.row && r.height) { if (d.cy > bot - 36) scrollBy(0, 14); else if (d.cy < top + 36) scrollBy(0, -14) }
    const dx = d.cx - d.x0 + (hs.get() - d.sx), vs = G.vs, last = vs[vs.length - 1] || 0, E = G.ex; let c = 0, tgt: number;
    if (d.gt) { const k0 = vs.filter(s => s <= d.from).length, xx = E[k0]! + dx; for (let i = 1; i <= vs.length + 1; i++) if (Math.abs(E[i]! - xx) < Math.abs(E[c]! - xx)) c = i; if (d.rel && c > vs.length) c = vs.length; tgt = c === k0 ? d.from : c === 0 ? (vs[0] || 1) - 1 : c <= vs.length ? vs[c - 1]! : last + 1 }
    else { const p = G.pt[d.id], xx = (p ? (p.l + p.r) / 2 : E[Math.max(0, vs.indexOf(d.from))]!) + dx; for (let i = 1; i <= vs.length; i++) if (E[i]! <= xx) c = i; tgt = x.item && xx < E[0]! ? Math.max(1, vs[0]! - 1) : c < vs.length ? vs[c]! : Math.min(G.N + 1, last + 1) }
    d.tgt = tgt;
    const R = d.row, dy = R ? Math.max(R.lo, Math.min(R.hi, d.cy - d.y0 + (scrollY - d.sy))) : 0, s = R && Math.abs(dy) > G.RH / 2 ? rowSlotAt(R, (R.i + .5) * G.RH + dy, G.RH) || false : null;
    if (R) R.tgt = s;
    if (d.gt) { d.el.style.left = (d.l0 + dx) + 'px'; if (R) d.el.style.top = (d.t0 + dy) + 'px' } else d.el.style.transform = `translate(${dx}px,${dy}px)`;
    const bad = tgt < d.min, moved = tgt !== d.from;
    d.gh.className = 'ghost' + (d.gt ? ' gl' : '') + (bad ? ' bad' : ''); d.gh.style.cssText = d.gt ? `left:${E[c]! - 1}px;height:${G.H}px` : `left:${E[c]! + 3}px;width:${E[c + 1]! - E[c]! - 6}px;height:${G.H}px`;
    const stx = d.gt ? (bad ? (d.rel ? `Too early. Its last task lands in step ${d.min}` : `Too early. Snaps to ${gateTxt(d.min)}`) : moved ? `Move to ${gateTxt(tgt)}` : 'No change') : bad ? `Too early. The earliest is step ${d.min}` : moved ? `Move to step ${tgt}` : `Step ${tgt} (no change)`;
    d.gh.firstChild!.textContent = stx;
    if (R) {
      const [lw, lc] = R.ln, sp = s && !s.same && (s.ph ?? ('at' in s && s.at !== undefined ? (s.at === null ? 'off the priority list' : `priority ${s.at + 1}`) : s.ref ? `${s.after ? 'after' : 'before'} ${C.lbl[s.ref]}` : `into ${C.lbl[s.p!]}`));
      const rw = s === false ? (R.pr ? "Can't drop here. Drop it between tasks, or under Not prioritized" : rowNo(C.map[d.id]!)) : sp && !(bad || moved) ? s.txt || (s.ref ? 'Move to ' + sp : 'Move ' + sp) : sp;
      lw.hidden = s === null; lc.hidden = !s; lw.className = 'rdl' + (s ? '' : ' bad'); lw.style.cssText = `top:${s ? s.y : (R.i + .5) * G.RH + dy}px;left:${(s ? s.x : undefined) ?? R.x}px`; if (s) lc.style.cssText = `top:${s.y}px;left:0`;
      lw.firstChild!.textContent = bad || moved ? stx + (rw ? ' · ' + rw : '') : rw || 'No change';
    }
    if (hs.get() !== sx || scrollY !== sy) d.raf = requestAnimationFrame(dragAt);
  }
  function dragEnd(cancel: boolean, esc?: boolean) {
    const d = drag; if (!d) return; drag = null; if (!d.on) return;
    cancelAnimationFrame(d.raf); dragNoClick(esc); x.redraw();
    if (cancel) return;
    const s = d.row?.tgt, also = s && !s.same ? rowPut(d.id, s) : undefined;
    if (d.rel) moveRelGate(d.id, d.tgt); else (d.gt ? moveGate : moveTo)(d.id, d.tgt, also);
  }
  on(window, 'pointermove', (e: PointerEvent) => {
    let d = drag; if (!d || e.pointerId !== d.pid) return;
    if (!d.on) { if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return; d = dragStart(d) }
    e.preventDefault(); d.cx = e.clientX; d.cy = e.clientY; cancelAnimationFrame(d.raf); dragAt();
  }, { passive: false });
  on(window, 'pointerup', () => dragEnd(false));
  on(window, 'pointercancel', () => dragEnd(true));

  return dragEnd;
}

// ---------------------------------------------------------------- row reorder in the Work breakdown
function rowReorder(kx: K) {
  const { x, board, on, geo, grid, hdrBottom } = kx, RH = () => geo().RH;
  on(board, 'pointerdown', (e: PointerEvent) => {
    if (!canEdit(store.get())) return; // a viewer's map doesn't drag (#375)
    const t = e.target as Element; if (e.button !== 0 || !t.isConnected) return;
    const el = t.closest<HTMLElement>('.labels>.lr[data-id]'), { C } = st(); if (!el || !C.map[el.dataset.id!] || vw().prioRows && C.map[el.dataset.id!]!.type !== 'task') return;
    rowMv = { id: el.dataset.id!, el, lab: el.parentNode as HTMLElement, y0: e.clientY, cx: e.clientX, cy: e.clientY, pid: e.pointerId, on: false, raf: 0 };
  });
  function rowMvStart(m: RowMvBase): RowMvLive | null {
    const { S, C } = st(), v = vw(), G = geo(), it = C.map[m.id]!, rows = rowsVisible(S, C, { prio: v.prioRows }), i = rows.findIndex(r => r.id === m.id), els = [...m.lab.children].filter(c => c.classList.contains('lr')) as HTMLElement[];
    if (i < 0 || els.length !== rows.length) return rowMv = null;
    let j = i; while (j + 1 < rows.length && rowUnder(C, rows[j + 1]!, it)) j++;
    try { m.el.setPointerCapture(m.pid) } catch { /* gone */ }
    const blk = els.slice(i, j + 1); blk.forEach(r => r.classList.add('rmv'));
    const pr = v.prioRows, p0 = rowPad(0, G.W, v.mapZ), ly0 = m.y0 - m.lab.getBoundingClientRect().top;
    const ln = document.createElement('div'); ln.appendChild(document.createElement('span')); m.lab.appendChild(ln);
    const a: RowMvLive = { ...m, on: true, blk, lo: -i * G.RH, hi: (rows.length - j - 1) * G.RH, ly0, pr, ...slotsFor(S, C, it, rows, G.RH, pr, lv => rowPad(lv, G.W, v.mapZ)), x: rowPad(pr ? 0 : lvlOf(C, it), G.W, v.mapZ), p0, ls: rowPad(1, G.W, v.mapZ) - p0, ln, tgt: null };
    rowMv = a; grid().classList.add('rowdrag'); lkHide();
    return a;
  }
  function rowMvAt() {
    const m = rowMv; if (!m || !m.on) return; m.raf = 0;
    const r = board.getBoundingClientRect(), top = hdrBottom(), bot = Math.min(r.bottom, innerHeight), sy = scrollY, { C } = st();
    const vv = r.height ? (m.cy > bot - 36 ? 1 : m.cy < top + 36 ? -1 : 0) : 0; if (vv) scrollBy(0, vv * 14);
    const lb = m.lab.getBoundingClientRect(), y = m.cy - lb.top, dy = Math.max(m.lo, Math.min(m.hi, y - m.ly0)); m.blk.forEach(el => el.style.transform = `translateY(${dy}px)`);
    const s = rowSlotAt(m, y, RH(), Math.round((m.cx - lb.left - m.p0) / m.ls));
    m.tgt = s; m.ln.className = 'rdl' + (s ? '' : ' bad'); m.ln.style.cssText = `top:${s ? s.y : y}px;left:${s?.x ?? m.x}px`;
    m.ln.firstChild!.textContent = s ? (s.same ? 'No change' : slotTxt(C, s)) : m.pr ? "Can't drop here. Drop it between tasks, or under Not prioritized" : rowNo(C.map[m.id]!);
    if (vv && scrollY !== sy) m.raf = requestAnimationFrame(rowMvAt);
  }
  function rowMvEnd(cancel: boolean, esc?: boolean) {
    const m = rowMv; if (!m) return; rowMv = null; if (!m.on) return;
    cancelAnimationFrame(m.raf); dragNoClick(esc); x.redraw();
    const s = m.tgt; if (cancel || !s || s.same || !st().C.map[m.id]) return;
    mutate(rowPut(m.id, s));
  }
  on(window, 'pointermove', (e: PointerEvent) => {
    let m = rowMv; if (!m || e.pointerId !== m.pid) return;
    if (!m.on) { if (Math.abs(e.clientY - m.y0) < 6) return; m = rowMvStart(m); if (!m) return }
    e.preventDefault(); m.cx = e.clientX; m.cy = e.clientY; cancelAnimationFrame(m.raf); rowMvAt();
  }, { passive: false });
  on(window, 'pointerup', () => rowMvEnd(false));
  on(window, 'pointercancel', () => rowMvEnd(true));

  return rowMvEnd;
}

// ---------------------------------------------------------------- drawing links, hovers
function linkDraw(kx: K) {
  const { x, board, on, geo, grid, hdrBottom, hs, z: zNow } = kx;
  function lkShow(id: string) {
    const p = geo().pt[id], ch = q(grid(), '.chart'); if (!p || !ch) { lkHide(); return }
    if (lkHov && lkHov.id === id && lkHov.els[0]!.isConnected) return;
    lkHide(); const { C } = st();
    lkHov = { id, els: ['S', 'F'].map(s => { const h = document.createElement('i'); h.className = 'lkh'; h.dataset.side = s; h.title = `Drag from the ${s === 'S' ? 'start' : 'end'} of ${C.lbl[id]} onto another item to link them`; h.style.left = (s === 'S' ? p.l : p.r) + 'px'; h.style.top = p.y + 'px'; ch.appendChild(h); return h }) };
  }
  const lkWhy = (C: Computed, a: string, b: string) => C.map[b]!.deps.some(l => l.id === a) ? { tag: 'Already linked', msg: `${C.lbl[b]} already depends on ${C.lbl[a]}. Change that link in ${C.lbl[b]}'s editor` } : downOf(C, [b]).has(a) ? { tag: 'Would make a loop', msg: `${C.lbl[a]} already waits on ${C.lbl[b]}, so the link would make a loop` } : null;
  function lkHit(xx: number, y: number): Hit | null {
    const G = geo(), row = Math.floor(y / G.RH); let id: string | null = null, bd = 1e9;
    for (const k in G.pt) { const p = G.pt[k]!; if (p.row !== row || k === ld!.id || xx < p.l - 8 || xx > p.r + 8) continue; const d = Math.abs(xx - (p.l + p.r) / 2); if (d < bd) { bd = d; id = k } }
    if (!id) return null; const p = G.pt[id]!, side = xx < (p.l + p.r) / 2 ? 'S' : 'F';
    return { id, side, type: (ld!.side + side) as LinkType, x: side === 'S' ? p.l : p.r, y: p.y, h: p.h, why: lkWhy(st().C, ld!.id, id) };
  }
  on(board, 'pointerdown', (e: PointerEvent) => {
    if (!canEdit(store.get())) return; // a viewer's map doesn't drag (#375)
    const h = (e.target as Element).closest<HTMLElement>('.lkh'); if (!h || e.button !== 0 || !lkHov) return; const p = geo().pt[lkHov.id], s = h.dataset.side!; if (!p) return;
    e.preventDefault(); lkHov.els.forEach(el => { if (el !== h) el.remove() });
    ld = { id: lkHov.id, side: s, el: h, x0: e.clientX, y0: e.clientY, sx: s === 'S' ? p.l : p.r, sy: p.y, on: false, hit: null }; lkHov = null;
    try { h.setPointerCapture(e.pointerId) } catch { /* gone */ }
  });
  const SVGNS = 'http://www.w3.org/2000/svg';
  on(window, 'pointermove', (e: PointerEvent) => {
    if (!ld) return;
    const ch = q(grid(), '.chart'); if (!ch || !ld.el.isConnected) { lkEnd(true); return }
    const z = zNow();
    if (!ld.on) {
      if (Math.abs(e.clientX - ld.x0) + Math.abs(e.clientY - ld.y0) < 5) return; ld.on = true;
      grid().classList.add('linking'); ld.el.classList.add('on');
      const svg = document.createElementNS(SVGNS, 'svg'); svg.setAttribute('class', 'lkd idle'); svg.setAttribute('aria-hidden', 'true');
      const defs = document.createElementNS(SVGNS, 'defs'), mk = document.createElementNS(SVGNS, 'marker');
      for (const [k, val] of [['id', 'mlkd'], ['viewBox', '0 0 8 8'], ['refX', '8'], ['refY', '4'], ['markerWidth', '9'], ['markerHeight', '9'], ['markerUnits', 'userSpaceOnUse'], ['orient', 'auto']]) mk.setAttribute(k!, val!);
      const ah = document.createElementNS(SVGNS, 'path'); ah.setAttribute('class', 'ah'); ah.setAttribute('d', 'M0,0L8,4L0,8z'); mk.appendChild(ah); defs.appendChild(mk); svg.appendChild(defs);
      const pth = document.createElementNS(SVGNS, 'path'); pth.setAttribute('class', 'e'); pth.setAttribute('marker-end', 'url(#mlkd)'); svg.appendChild(pth);
      const edge = document.createElement('i'); edge.className = 'lke'; edge.hidden = true; const lab = document.createElement('span'); lab.className = 'lkt'; lab.hidden = true;
      ch.append(svg, edge, lab); ld.svg = svg; ld.edge = edge; ld.lab = lab;
    }
    e.preventDefault();
    const b = board.getBoundingClientRect(), sx = hs.get(), top = hdrBottom();
    if (e.clientX > b.right - 48) hs.set(sx + 16); else if (e.clientX < b.left + geo().LW + 48) hs.set(sx - 16);
    if (e.clientY > Math.min(b.bottom, innerHeight) - 40) scrollBy(0, 16); else if (e.clientY < top + 40) scrollBy(0, -16);
    const r = ch.getBoundingClientRect(), xx = e.clientX - r.left, y = e.clientY - r.top, hit = lkHit(xx, y); ld.hit = hit;
    const ex = hit ? hit.x : xx, ey = hit ? hit.y : y, ds = ld.side === 'S' ? -1 : 1, de = hit ? (hit.side === 'S' ? -1 : 1) : 0, k = Math.max(28 * z, Math.abs(ex - ld.sx) / 3), cls = hit ? (hit.why ? 'bad' : hit.type) : 'idle';
    ld.svg!.setAttribute('class', 'lkd ' + cls);
    (ld.svg!.lastChild as Element).setAttribute('d', `M${ld.sx},${ld.sy}C${ld.sx + ds * k},${ld.sy} ${ex + de * k},${ey} ${ex},${ey}`);
    ld.edge!.hidden = ld.lab!.hidden = !hit;
    if (hit) {
      ld.edge!.className = 'lke ' + cls; ld.edge!.style.cssText = `left:${hit.x}px;top:${hit.y}px;height:${hit.h + 8 * z}px`;
      ld.lab!.className = 'lkt ' + cls; ld.lab!.style.cssText = `left:${hit.x}px;top:${hit.y - hit.h / 2 - 6 * z}px`;
      ld.lab!.textContent = hit.why ? hit.why.tag : `${hit.type} · ${TYPES[hit.type]}`;
    }
  }, { passive: false });
  function lkEnd(cancel: boolean) {
    if (!ld) return; const l = ld; ld = null; grid().classList.remove('linking');
    for (const el of [l.el, l.svg, l.edge, l.lab]) el?.remove();
    if (!l.on) return;
    swallow();
    const { C } = st(); if (cancel || !C.map[l.id]) return;
    const h = l.hit, a = C.lbl[l.id];
    if (!h || !C.map[h.id]) { toast(`To link ${a}, drop the arrow on a task, milestone or external item.`); return }
    const bb = C.lbl[h.id];
    if (h.why) { toast(`Can't link ${a} to ${bb}: ${h.why.msg}.`); return }
    const add = () => { mutate((_, C) => { C.map[h.id]!.deps.push(link(l.id, h.type)) }) }, now = `${bb} now depends on ${a}: ${h.type}, ${TYPES[h.type]!.toLowerCase()}.`;
    if (x.item) { add(); toast(`${now} Click its line to change the type or lag.`); return }
    edLk.add(h.id + '>' + l.id); add(); setView({ sel: h.id, selRel: null, calOpen: false, drShut: null });
    requestAnimationFrame(() => { const c = document.getElementById('dep-' + l.id); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); document.getElementById('lt-' + l.id)?.focus({ preventScroll: true }) } });
    toast(`${now} Change the type or lag in the editor.`);
  }
  on(window, 'pointerup', () => lkEnd(false));
  on(window, 'pointercancel', () => lkEnd(true));
  // Hovers: link handles on bars and markers, a release's gate line, and with tags off the tag of the line pointed at.
  // Through the board, not grid(): Chromium fires focusout when the redraw after a row drag removes the focused Work
  // breakdown row, and #grid's ref is already null then.
  const relHov = (id: string | null) => board.querySelectorAll<HTMLElement>('#grid .rgl').forEach(l => l.classList.toggle('hov', l.dataset.rg === id));
  function tgShow(li: string | null) {
    if (tgHov && tgHov.li === li && tgHov.el.isConnected) return;
    tgHide(); const g = li === null ? null : geo().lines[+li], ch = q(grid(), '.chart'); if (!g?.th || !ch) return;
    const el = g.th(); ch.appendChild(el); tgHov = { li: li!, el };
  }
  on(board, 'pointerover', (e: PointerEvent) => {
    const t = e.target as Element; if (!grid().contains(t)) return;
    if (!(ld || drag || tdActive() || lnd?.on || t.closest('.lkh'))) { const it = t.closest<HTMLElement>('.chart .b,.chart .mk,.chart .xk'); if (it) lkShow(it.dataset.id!); else lkHide() }
    relHov(t.closest<HTMLElement>('[data-rmk]')?.dataset.rmk ?? null);
    if (!lnd?.on) tgShow(t.closest<HTMLElement>('.lnh,.lk.tgh')?.dataset.li ?? null);
  });
  on(board, 'pointerleave', () => { if (!ld) lkHide(); relHov(null); if (!lnd?.on) tgHide() });
  on(board, 'focusin', (e: FocusEvent) => relHov((e.target as Element).closest<HTMLElement>('[data-rmk]')?.dataset.rmk ?? null));
  on(board, 'focusout', () => relHov(null));

  return lkEnd;
}

// ---------------------------------------------------------------- nudging lines (#36)
function lineNudge(kx: K) {
  const { x, board, on, geo, grid } = kx;
  let lnTap: { id: string; ts: number; x: number; y: number } | null = null;
  const lnSet = (l: GeoLine['l'], nz: Nudge, lim: Record<string, unknown>) => { const o: Record<string, number> = {}; for (const k in nz) if (k in lim && (nz as Record<string, number>)[k]) o[k] = (nz as Record<string, number>)[k]!; if (Object.keys(o).length) l.nudge = o; else delete l.nudge };
  function lnDraw(g: GeoLine, nz: Nudge) {
    const [R, pa, pts] = g.draw(nz), t = g.tg && g.tg(pts);
    for (const el of grid().querySelectorAll<HTMLElement>(`.chart [data-li="${g.i}"]`)) {
      const tn = el.tagName.toLowerCase();
      if (tn === 'path') el.setAttribute('d', pa);
      else if (tn === 'line') { const j = R.ks.indexOf(el.dataset.k!); if (j < 0) continue; const [x1, y1] = R.p[j]!, [x2, y2] = R.p[j + 1]!; el.setAttribute('x1', String(x1)); el.setAttribute('y1', String(y1)); el.setAttribute('x2', String(x2)); el.setAttribute('y2', String(y2)) }
      else if (t) { el.style.left = t[0] + 'px'; el.style.top = t[1] + 'px' }
    }
  }
  on(board, 'pointerdown', (e: PointerEvent) => {
    if (!canEdit(store.get())) return; // a viewer's map doesn't drag (#375)
    const tt = e.target as Element; if (e.button !== 0 || !tt.isConnected) return;
    const h = tt.closest<SVGLineElement>('.lnh'), g = h && geo().lines[+h.dataset.li!]; if (!h || !g) return;
    e.preventDefault(); lkHide();
    const k = h.dataset.k!, id = g.n.id + '>' + g.l.id + ':' + k, t = lnTap;
    if (t && t.id === id && e.timeStamp - t.ts < 500 && Math.abs(e.clientX - t.x) + Math.abs(e.clientY - t.y) < 6) { lnTap = null; if ((g.l.nudge as Record<string, number> | undefined)?.[k]) mutate(() => lnSet(g.l, { ...g.l.nudge, [k]: 0 }, g.R.lim)); return }
    lnTap = { id, ts: e.timeStamp, x: e.clientX, y: e.clientY };
    lnd = { g, k, el: h, v: 'xab'.includes(k), x0: e.clientX, y0: e.clientY, pid: e.pointerId, on: false, n0: g.l.nudge || {}, nz: null };
  });
  on(window, 'pointermove', (e: PointerEvent) => {
    const m = lnd; if (!m || e.pointerId !== m.pid) return;
    const d = m.v ? e.clientX - m.x0 : e.clientY - m.y0;
    if (!m.on) { if (Math.abs(d) < 6) return; m.on = true; lnTap = null; try { m.el.setPointerCapture(m.pid) } catch { /* gone */ } m.el.classList.add('on'); grid().classList.add(m.v ? 'lnx' : 'lny') }
    e.preventDefault();
    const [v0, lo, hi] = m.g.R.lim[m.k]!, z = vw().mapZ, n0 = (m.n0 as Record<string, number>)[m.k] || 0, p = Math.max(lo, Math.min(hi, v0 + Math.round((n0 + d / z) / 4) * 4 * z));
    m.nz = { ...m.n0, [m.k]: Math.round((p - v0) / z) }; lnDraw(m.g, m.nz);
  }, { passive: false });
  function lnEnd(cancel: boolean) {
    const m = lnd; if (!m) return; lnd = null; if (!m.on) return;
    swallow(); const l = m.g.l, { C } = st(), sig = (n: Nudge | null) => JSON.stringify(n && Object.fromEntries(Object.entries(n).filter(([, v]) => v)));
    x.redraw();
    if (cancel || !m.nz || sig(m.nz) === sig(m.n0) || !C.map[m.g.n.id]?.deps.includes(l)) return;
    mutate(() => lnSet(l, m.nz!, m.g.R.lim));
  }
  on(window, 'pointerup', () => lnEnd(false));
  on(window, 'pointercancel', () => lnEnd(true));

  return lnEnd;
}

// ---------------------------------------------------------------- panning and Space-pan
function panning(kx: K) {
  const { board, on, grid } = kx;
  on(board, 'pointerdown', (e: PointerEvent) => {
    const t = e.target as Element;
    if (e.button !== 0 || e.pointerType === 'touch' || !grid().contains(t) || t.closest('button,input,select,textarea,a,label,summary')) return;
    if (!spaceOn && t.closest('[data-id],.lk,.lkh,.lnh,[data-tdrag],[data-tog],.hdr,.labels,.tl')) return;
    pan = { x0: e.clientX, y0: e.clientY, sl: hsGet('map'), st: scrollY, pid: e.pointerId, on: false };
    if (spaceOn) { e.stopPropagation(); e.preventDefault() }
  }, { capture: true });
  on(window, 'pointermove', (e: PointerEvent) => {
    if (!pan || e.pointerId !== pan.pid) return;
    const dx = e.clientX - pan.x0, dy = e.clientY - pan.y0;
    if (!pan.on) { if (Math.abs(dx) + Math.abs(dy) < 6) return; pan.on = true; try { board.setPointerCapture(pan.pid) } catch { /* gone */ } board.classList.add('panning'); lkHide() }
    e.preventDefault(); hsSet('map', pan.sl - dx); scrollTo(scrollX, pan.st - dy);
  }, { passive: false });
  const panEnd = () => { if (!pan) return; const p = pan; pan = null; board.classList.remove('panning'); if (p.on) swallow() };
  on(window, 'pointerup', panEnd); on(window, 'pointercancel', panEnd);
  on(document, 'selectstart', (e: Event) => { if (pan || rowMv) e.preventDefault() });
  const spacePan = (o: boolean) => { if (spaceOn !== o) { spaceOn = o; board.classList.toggle('spacepan', o) } };
  on(document, 'keydown', (e: KeyboardEvent) => {
    if (e.code !== 'Space' || vw().view !== 'map' || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.('input,textarea,select,button,a,summary,[contenteditable],[role=button],[tabindex]')) return;
    e.preventDefault(); spacePan(true);
  });
  on(document, 'keyup', (e: KeyboardEvent) => { if (e.code === 'Space') spacePan(false) });
  on(window, 'blur', () => spacePan(false));
}

// ---------------------------------------------------------------- sizes: Work breakdown column, steps, timeline
function sizing(kx: K) {
  const { x, board, on, geo, grid } = kx;
  // Each edge is handled on #board and stopped there, so a press on it never reaches the other drags. A second press
  // within 500ms is the double-click that resets it (counted here: touch never sends dblclick).
  type Tap = { ts: number; x: number } | null;
  let lbTap: Tap = null, stTap: Tap = null, tzTap: { ts: number; y: number } | null = null, lbRaf = 0, stRaf = 0, tzRaf = 0;
  const lbSet = (w: number | null) => {
    const G = geo(), sl = hsGet('map'), u = G.cu(sl - G.X0);
    setLbW(w, board.clientWidth || 960); x.post(() => { if (sl > 0) hsSet('map', geo().X0 + geo().cx(u)) });
  };
  const stSet = (w: number | null, u: number | null, a: number) => { setStDef(w); x.post(() => { if (u !== null) { const G = geo(); hsSet('map', G.LW + G.X0 + G.cx(u) - a) } }) };
  const stPut = (k: string, w: number | null) => { const o = { ...st().S.stepW }; if (w === null) { if (!(k in o)) return; delete o[k] } else o[k] = w; mutate(S => { S.stepW = o }) };
  const tlNow = () => q(grid(), '.tl .tlb')?.offsetHeight || geo().TBH;
  on(board, 'pointerdown', (e: PointerEvent) => {
    const t = e.target as Element, G = geo();
    if (t.closest('.lbw')) {
      e.stopPropagation(); if (e.button !== 0 || drag || tdActive() || ld) return; e.preventDefault();
      const tp = lbTap, dbl = tp && e.timeStamp - tp.ts < 500 && Math.abs(e.clientX - tp.x) < 6; lbTap = dbl ? null : { ts: e.timeStamp, x: e.clientX };
      if (dbl) lbSet(null);
      lb = { x0: e.clientX, w0: dbl ? G.LW0 : G.LW0, w: G.LW0, prev: sizes().lbW, on: false }; return;
    }
    const h = t.closest<HTMLElement>('.stw');
    if (h) {
      e.stopPropagation(); if (e.button !== 0 || drag || tdActive() || ld || !canEdit(store.get())) return; e.preventDefault();
      const ci = +h.dataset.ci!, k = G.vs[ci]!, all = e.shiftKey, at = () => geo().LW + geo().X0 + geo().ex[ci]! - hsGet('map'), S = st().S, stOwn = (s: number) => Math.max(0, +(S.stepW?.[s] ?? 0) || 0);
      const tp = stTap, dbl = tp && e.timeStamp - tp.ts < 500 && Math.abs(e.clientX - tp.x) < 6; stTap = dbl ? null : { ts: e.timeStamp, x: e.clientX };
      if (dbl) { if (all) stSet(null, ci, at()); else stPut(String(k), null) }
      stD = { x0: e.clientX, ci, k, all, own: !!stOwn(k), mb: G.vs.slice(0, ci).filter(s => !stOwn(s)).length, a: at(), sl: hsGet('map'), cw: all ? G.CW : G.ex[ci + 1]! - G.ex[ci]!, w0: G.w0[ci]!, gw: parseFloat(grid().style.width), prev: sizes().stDef, w: null, on: false }; return;
    }
    if (t.closest('.tlrz')) {
      e.stopPropagation(); if (e.button !== 0 || drag || tdActive() || ld) return; e.preventDefault();
      const tp = tzTap, dbl = tp && e.timeStamp - tp.ts < 500 && Math.abs(e.clientY - tp.y) < 6; tzTap = dbl ? null : { ts: e.timeStamp, y: e.clientY };
      if (dbl) setTlH(null);
      const hh = tlNow(); tz = { y0: e.clientY, h0: hh, h: hh, prev: sizes().tlH, on: false };
    }
  }, { capture: true });
  const stShow = (s: NonNullable<typeof stD>) => { if (s.all) stSet(s.w, s.own ? 0 : s.ci, s.own ? geo().LW + geo().X0 - s.sl : s.a); else setStLive({ k: s.k, w: s.w! }) };
  on(window, 'pointermove', (e: PointerEvent) => {
    const z = vw().mapZ;
    if (lb) {
      if (!lb.on) { if (Math.abs(e.clientX - lb.x0) < 3) return; lb.on = true; document.documentElement.classList.add('lbdrag') }
      e.preventDefault(); lb.w = lb.w0 + (e.clientX - lb.x0) / z;
      if (!lbRaf) lbRaf = requestAnimationFrame(() => { lbRaf = 0; if (lb) lbSet(lb.w) });
    }
    if (stD) {
      const s = stD, dx = e.clientX - s.x0;
      if (!s.on) { if (Math.abs(dx) < 3) return; s.on = true; document.documentElement.classList.add('stdrag'); grid().style.minWidth = s.gw + 'px' }
      e.preventDefault();
      if (!s.all) s.w = Math.max(stMin(st().S.taskW), Math.round((s.cw + dx) / z));
      else { const n = s.mb + 1; s.w = (s.own ? s.cw + dx / Math.max(1, s.mb) : s.sl + s.mb * dx < 0 ? (n * s.cw - s.sl + dx) / n : s.cw + dx) / z }
      if (!stRaf) stRaf = requestAnimationFrame(() => { stRaf = 0; if (stD) stShow(stD) });
    }
    if (tz) {
      if (!tz.on) { if (Math.abs(e.clientY - tz.y0) < 3) return; tz.on = true; document.documentElement.classList.add('tzdrag') }
      e.preventDefault(); tz.h = tz.h0 + e.clientY - tz.y0;
      if (!tzRaf) tzRaf = requestAnimationFrame(() => { tzRaf = 0; if (tz) setTlH(tz.h) });
    }
  }, { passive: false });
  function lbEnd(cancel: boolean) {
    if (!lb) return; const l = lb; lb = null; cancelAnimationFrame(lbRaf); lbRaf = 0; swallow();
    if (!l.on) return; lbTap = null; document.documentElement.classList.remove('lbdrag'); lbSet(cancel ? l.prev : l.w);
  }
  function stEnd(cancel: boolean) {
    if (!stD) return; const s = stD; stD = null; cancelAnimationFrame(stRaf); stRaf = 0; swallow();
    if (!s.on) return; stTap = null; document.documentElement.classList.remove('stdrag'); grid().style.minWidth = '';
    if (s.all) { stShow(cancel ? { ...s, w: s.prev } : s); return }
    setStLive(null);
    if (!(cancel || s.w === null || s.w === s.w0)) stPut(String(s.k), s.w);
  }
  function tzEnd(cancel: boolean) {
    if (!tz) return; const t = tz; tz = null; cancelAnimationFrame(tzRaf); tzRaf = 0; swallow();
    if (!t.on) return; tzTap = null; document.documentElement.classList.remove('tzdrag'); setTlH(cancel ? t.prev : t.h);
  }
  on(window, 'pointerup', () => { lbEnd(false); stEnd(false); tzEnd(false) });
  on(window, 'pointercancel', () => { lbEnd(true); stEnd(true); tzEnd(true) });
  on(board, 'keydown', (e: KeyboardEvent) => {
    const t = e.target as HTMLElement, G = geo();
    // Alt with these is the browser's Back and Forward: never from an edge, whether or not it takes the key.
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && t.matches('.sep')) e.preventDefault();
    if (t.matches('.lbw') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); lbSet(G.LW0 + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 50 : 10));
      x.post(() => q(grid(), '.lbw[tabindex]')?.focus({ preventScroll: true }));
    } else if (t.matches('.stw') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); const ci = +t.dataset.ci!, dw = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 50 : 10), sl = hsGet('map');
      // Shift is a bigger step, as on every other edge; Alt resizes every step, as Shift+drag does (#616).
      if (e.altKey) stSet(G.CW0 + dw, sl > 0 ? G.cu(sl - G.X0) : null, G.LW); else stPut(String(G.vs[ci]), Math.max(stMin(st().S.taskW), G.w0[ci]! + dw));
      x.post(() => q(grid(), `.stw[data-ci="${ci}"]`)?.focus({ preventScroll: true }));
    } else if (t.matches('.tlrz') && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); setTlH(tlNow() + (e.key === 'ArrowUp' ? -1 : 1) * (e.shiftKey ? 50 : 10));
      x.post(() => q(grid(), '.tlrz')?.focus({ preventScroll: true }));
    }
  });

  return { lbEnd, stEnd, tzEnd };
}

/** The drawn map's geometry while it's installed, for lineLink(). */
let geoNow: (() => Geo) | null = null;
/** The link a drawn line (data-li) stands for: the item that waits (id) and the one it waits on (from). */
export function lineLink(li: number) { const g = geoNow?.().lines[li]; return g ? { id: g.n.id, from: g.l.id } : null }
/** The right-click Add › insertion line (#219): the row drop line, in the accent, where a new item would show: under
 * Work breakdown row prev, else over row next, indented to outline level lv. Returns its removal. */
export function addLine(prev: string | null, next: string | null, lv: number, txt: string) {
  const G = geoNow?.(), lab = document.querySelector<HTMLElement>('#grid .labels'); if (!G || !lab) return () => {};
  const row = (id: string | null) => id ? lab.querySelector<HTMLElement>(`:scope>.lr:is([data-id="${id}"],[data-tog="${id}"])`) : null, a = row(prev), b = row(next);
  if (!a && !b) return () => {};
  const ln = document.createElement('div'), sp = document.createElement('span');
  ln.className = 'rdl add'; ln.style.cssText = `top:${a ? a.offsetTop + a.offsetHeight : b!.offsetTop}px;left:${rowPad(lv, G.W, vw().mapZ)}px`;
  sp.textContent = txt; ln.appendChild(sp); lab.appendChild(ln);
  return () => ln.remove();
}
export function installMap(x: MapCtx): () => void {
  geoNow = x.geo;
  const ac = new AbortController(), kx = kit(x, ac), { board, on } = kx;
  const dragEnd = barDrags(kx), rowMvEnd = rowReorder(kx), lkEnd = linkDraw(kx), lnEnd = lineNudge(kx);
  panning(kx);
  const { lbEnd, stEnd, tzEnd } = sizing(kx);

  // ---------------------------------------------------------------- Esc cancels a drag first (capture: before the app's Esc chain)
  on(document, 'keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation() };
    if (ld) { stop(); lkEnd(true) } else if (lnd) { stop(); lnEnd(true) } else if (drag) { stop(); dragEnd(true, true) } else if (rowMv?.on) { stop(); rowMvEnd(true, true) }
    else if (lb) { stop(); lbEnd(true) } else if (stD) { stop(); stEnd(true) } else if (tz) { stop(); tzEnd(true) }
  }, { capture: true });

  // ---------------------------------------------------------------- zoom: Ctrl/Cmd + wheel, pinch
  let gz: number | null = null;
  on(board, 'wheel', (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return; e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    zoomAt((zPend ? zPend.z : vw().mapZ) * 2 ** (-Math.max(-25, Math.min(25, dy)) / 100), e.clientX, e.clientY);
  }, { passive: false });
  on(board, 'gesturestart', (e: Event) => { e.preventDefault(); gz = vw().mapZ });
  on(board, 'gesturechange', (e: Event & { scale: number; clientX: number; clientY: number }) => { e.preventDefault(); if (gz !== null) zoomAt(gz * e.scale, e.clientX, e.clientY) });
  on(board, 'gestureend', (e: Event) => { e.preventDefault(); gz = null });

  // ---------------------------------------------------------------- clicks and Enter/Space (handlers.js)
  on(board, 'click', (e: MouseEvent) => {
    const t = e.target as Element; if (!t.isConnected || t.closest('.hsb')) return;
    if (noClick) { noClick = false; return }
    if (t.closest('.lnh') || t.closest('a[href]') || t.closest('.tl')) return;
    const fp = t.closest('[data-fp]'); if (fp) { clearFlt(); return }
    const lk = t.closest<HTMLElement>('.lk'); if (lk) { go(lk.dataset.lk!, lk.dataset.from); return }
    // A ghost of an item the sprint filter hides (#552) opens it; the open item always shows.
    const gh = t.closest<HTMLElement>('[data-ghost]'); if (gh) { openItem(gh.dataset.ghost!, { full: e.metaKey || e.ctrlKey }); return }
    const ad = t.closest<HTMLElement>('[data-addto]'); if (ad) { const p = st().C.map[ad.dataset.addto!]; if (p) addItem(p.type === 'obj' ? 'feat' : 'task', p.id); return }
    const v = vw(), rm = t.closest<HTMLElement>('[data-rmk]');
    if (rm) { const id = rm.dataset.rmk!, nx = v.selRel === id ? null : id; if (nx) relShow(nx); setView({ selRel: nx, sel: null }); return }
    const tg = t.closest<HTMLElement>('[data-tog]'); if (tg) { toggle(tg.dataset.tog!); return }
    const el = t.closest<HTMLElement>('[data-id]');
    if (el) { if (e.shiftKey) mselToggle(el.dataset.id!); else openItem(el.dataset.id!, { full: e.metaKey || e.ctrlKey, el, toggle: true }); return }
    if (v.sel || v.selRel || v.calOpen) setView({ sel: null, selRel: null, calOpen: false });
  });
  on(board, 'keydown', (e: KeyboardEvent) => {
    if (!(e.key === 'Enter' || e.key === ' ')) return; const el = (e.target as Element).closest<HTMLElement>('.lr,.lk'); if (!el || e.target !== el || el.closest('.tl')) return; e.preventDefault();
    if (el.dataset.tog) { toggle(el.dataset.tog); return }
    if (el.dataset.lk) { go(el.dataset.lk, el.dataset.from); requestAnimationFrame(() => document.getElementById('lt-' + el.dataset.from)?.focus()); return }
    openItem(el.dataset.id!, { full: e.shiftKey, el, key: true });
  });
  return () => { geoNow = null; ac.abort(); lkHide(); tgHide(); drag = rowMv = ld = lnd = pan = lb = stD = tz = null };
}
/** Dragging bars and markers to a step and drawing links, for an item's own map (#754). Clicks, zoom and panning are its
 * own; a click that only ends a drag is told apart by dragClick(). */
export function installItemMap(x: MapCtx): () => void {
  const ac = new AbortController(), kx = kit(x, ac), dragEnd = barDrags(kx), lkEnd = linkDraw(kx);
  kx.on(document, 'keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !(ld || drag)) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (ld) lkEnd(true); else dragEnd(true, true);
  }, { capture: true });
  return () => { ac.abort(); lkHide(); tgHide(); drag = ld = null };
}
/** Was the click under way only the end of a drag? */
export const dragClick = () => { const n = noClick; noClick = false; return n };
const toggle = (id: string) => editView((S, C) => { const k = (TOGK as Partial<Record<string, (typeof TOGK)[keyof typeof TOGK]>>)[id]; if (k) S[k] = !S[k]; else C.map[id]!.collapsed = !C.map[id]!.collapsed });

// ------------------------------------------------------------------ zoom keeping the point under the pointer
let zPend: { z: number; cx?: number; cy?: number } | null = null, zRaf = 0;
/** The anchor of the zoom the next render applies: a point in the window, or null for the map's visible middle. */
let zAnchor: { cx?: number; cy?: number } | null = null;
export const zAnchorTake = () => { const a = zAnchor; zAnchor = null; return a };
function zoomAt(z: number, cx?: number, cy?: number) {
  if (vw().view !== 'map' || mapBusy()) return;
  zPend = { z: zClamp(z), cx, cy };
  if (!zRaf) zRaf = requestAnimationFrame(() => { zRaf = 0; const p = zPend; zPend = null; if (!p || Math.abs(p.z - vw().mapZ) < 1e-4) return; zAnchor = { cx: p.cx, cy: p.cy }; zoomTo(p.z) });
}
