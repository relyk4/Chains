// Every pointer interaction on the map (drag.js, the map parts of sizes.js and handlers.js): dragging bars and markers
// between steps and rows, reordering Work breakdown rows, drawing links, nudging lines, panning, Space-pan, the link
// handles and tag hovers, resizing the Work breakdown column, steps and the timeline, Ctrl/Cmd+wheel and pinch zoom,
// and the board's clicks and Enter/Space. What a drag is comes from ui/press.ts; what it draws and where it may land are here.
// Previews move the drawn elements straight in the DOM; the store changes once, when a drag ends. installMap() wires it all to #board and returns the cleanup.
import { TOGK, TYPES, link } from '../model/core';
import { downOf, lvlOf, rowsVisible } from '../model/compute';
import { gateTxt } from '../model/items';
import { rowNo, rowPut, rowSlotAt, rowUnder, slotsFor, slotTxt, type Slot, type Slots } from '../model/rowDrop';
import type { Computed, LinkType, Nudge } from '../model/types';
import { addItem } from '../state/actions';
import { hsGet, hsSet } from '../state/hscroll';
import { edLk, go, moveGate, moveRelGate, moveTo } from '../state/items';
import { relShow } from '../state/releases';
import { setLbW, setStDef, setStLive, setTlH, sizes, stMin } from '../state/sizes';
import { canEdit, clearFlt, editView, mutate, setView, store, toast, zClamp } from '../state/store';
import { openItem } from './QuickEdit';
import { mselToggle } from './Bulk';
import { zoomTo } from '../state/actions';
import type { Geo, GeoLine } from './mapLayout';
import { rowPad } from './mapLayout';
import { edgeScroll, pageY, press, held, twice, type At, type Scroller } from '../ui/press';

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
const st = () => store.get().plan, vw = () => store.get().v;
const q = <T extends Element = HTMLElement>(c: ParentNode, s: string) => c.querySelector<T>(s);

// ------------------------------------------------------------------ what each drag carries
interface BarDrag { id: string; rel?: boolean; el: HTMLElement; gt: boolean; l0: number; t0: number; from: number; min: number }
/** A bar or marker once it's dragged: where the page was, the step it would land in, its ghost and, when it can change rows, row. */
interface BarLive { sx: number; sy: number; tgt: number; gh: HTMLElement; row: RowM | null }
/** ln: the drop line in the labels and in the chart. */
interface RowM extends Slots { i: number; lo: number; hi: number; x: number; pr: boolean; ln: [HTMLElement, HTMLElement]; tgt?: Slot | false | null }
/** A Work breakdown row drag. For a milestone (#175) the pointer's x picks the level: p0 is level 0's indent, ls one level. */
interface RowMv extends Slots { blk: HTMLElement[]; lo: number; hi: number; ly0: number; pr: boolean; p0: number; ls: number; x: number; ln: HTMLElement; tgt: Slot | null }
let spaceOn = false;
/** The drag under way, for the cleanup when the map goes. */
let off = () => {};

// ------------------------------------------------------------------ link handles, hovers
type Hit = { id: string; side: string; type: LinkType; x: number; y: number; h: number; why: { tag: string; msg: string } | null };
let lkHov: { id: string; els: HTMLElement[] } | null = null, tgHov: { li: string; el: HTMLElement } | null = null;
function lkHide() { if (lkHov) { lkHov.els.forEach(h => h.remove()); lkHov = null } }
function tgHide() { if (tgHov) { tgHov.el.remove(); tgHov = null } }

/** What every gesture installer shares: the map context, its board, and on() bound to installMap's AbortController. */
interface K { x: MapCtx; board: HTMLElement; on: <E extends Event>(t: EventTarget, type: string, f: (e: E) => void, o?: AddEventListenerOptions) => void; geo: () => Geo; grid: () => HTMLElement; /** Where the window scrolls while a drag is near it: under the map's header row, and its end or the window's. An item's
   * own map scrolls only at the window's edges: it is a few rows high, so its own would push the first and last away. */
  hdrBottom: () => number; bot: () => number; hs: Scroller; z: () => number }
function kit(x: MapCtx, ac: AbortController): K {
  const { board, grid, geo } = x, on = <E extends Event>(t: EventTarget, type: string, f: (e: E) => void, o: AddEventListenerOptions = {}) => t.addEventListener(type, f as EventListener, { ...o, signal: ac.signal });
  return { x, board, on, geo, grid, hdrBottom: () => (x.item ? q(document.body, '.appbar') : q(grid(), '.hdr'))?.getBoundingClientRect().bottom ?? 0,
    bot: () => x.item ? innerHeight : Math.min(board.getBoundingClientRect().bottom, innerHeight), hs: x.item?.hs ?? { at: () => hsGet('map'), to: v => { hsSet('map', v) } }, z: x.item?.z ?? (() => vw().mapZ) };
}

// ---------------------------------------------------------------- bar and marker drags (#48)
function barDrags(kx: K) {
  const { x, board, on, geo, grid, hdrBottom, hs } = kx;
  on(board, 'pointerdown', (e: PointerEvent) => {
    if (!canEdit(store.get())) return; // a viewer's map doesn't drag (#375)
    const t0 = e.target as Element;
    const rk = t0.closest<HTMLElement>('.rmk');
    if (rk) { const { C } = st(), r = e.button === 0 && C.rel.find(x => x.r.id === rk.dataset.rmk); if (r && r.land) dragBar(e, { id: r.r.id, rel: true, el: rk, gt: true, l0: parseFloat(rk.style.left) || 0, t0: 0, from: r.at, min: r.land }); return }
    const b = t0.closest<HTMLElement>('.b,.mk,.xk'); if (!b || e.button !== 0) return; const { C } = st(), t = C.map[b.dataset.id!]; if (!t) return;
    dragBar(e, { id: t.id, el: b, gt: t.type !== 'task', l0: parseFloat(b.style.left) || 0, t0: parseFloat(b.style.top) || 0, from: C.step[t.id]!, min: C.minOf(t.id) });
  });
  function dragBar(e: PointerEvent, d: BarDrag) {
    let a: BarLive;
    off = press(e, { el: d.el, start: () => { a = dragStart(d) }, move: at => dragAt(d, a, at), end: ok => dragEnd(d, a, ok) });
  }
  function dragStart(d: BarDrag): BarLive {
    const g = grid(), G = geo(); d.el.classList.add('drag'); g.classList.add('dragging'); g.style.width = (parseFloat(g.style.width) + G.CW) + 'px';
    const ch = q(g, '.chart')!, gh = document.createElement('div'); gh.className = 'ghost'; gh.appendChild(document.createElement('span')); ch.appendChild(gh);
    const a: BarLive = { sx: hs.at(), sy: scrollY, tgt: d.from, gh, row: null };
    const { S, C } = st(), v = vw(), it = !d.rel && !x.item ? C.map[d.id] : undefined, rows = it && rowsVisible(S, C, { prio: v.prioRows }), i = rows ? rows.findIndex(r => r.id === d.id) : -1;
    if (!it || !rows || i < 0 || v.prioRows && it.type !== 'task') return a;
    const row = { i, lo: -i * G.RH, hi: (rows.length - 1 - i) * G.RH, x: rowPad(v.prioRows ? 0 : lvlOf(C, it), G.W, v.mapZ), pr: v.prioRows, ...slotsFor(S, C, it, rows, G.RH, v.prioRows, lv => rowPad(lv, G.W, v.mapZ)) };
    const rdl = (p: HTMLElement, label: boolean) => { const l = document.createElement('div'); l.className = 'rdl'; l.hidden = true; if (label) l.appendChild(document.createElement('span')); p.appendChild(l); return l };
    a.row = { ...row, ln: [rdl(q(g, '.labels')!, true), rdl(ch, false)] };
    return a;
  }
  function dragAt(d: BarDrag, a: BarLive, p: At) {
    const G = geo(), r = board.getBoundingClientRect(), { C } = st(), R = a.row;
    const sideways = edgeScroll(p.x, p.dx, r.left + G.LW, r.right, hs), down = !!R && edgeScroll(p.y, p.dy, hdrBottom(), Math.min(r.bottom, innerHeight), pageY);
    const dx = p.dx + (hs.at() - a.sx), vs = G.vs, last = vs[vs.length - 1] || 0, E = G.ex; let c = 0, tgt: number;
    if (d.gt) { const k0 = vs.filter(s => s <= d.from).length, xx = E[k0]! + dx; for (let i = 1; i <= vs.length + 1; i++) if (Math.abs(E[i]! - xx) < Math.abs(E[c]! - xx)) c = i; if (d.rel && c > vs.length) c = vs.length; tgt = c === k0 ? d.from : c === 0 ? (vs[0] || 1) - 1 : c <= vs.length ? vs[c - 1]! : last + 1 }
    else { const at = G.pt[d.id], xx = (at ? (at.l + at.r) / 2 : E[Math.max(0, vs.indexOf(d.from))]!) + dx; for (let i = 1; i <= vs.length; i++) if (E[i]! <= xx) c = i; tgt = x.item && xx < E[0]! ? Math.max(1, vs[0]! - 1) : c < vs.length ? vs[c]! : Math.min(G.N + 1, last + 1) }
    a.tgt = tgt;
    const dy = R ? Math.max(R.lo, Math.min(R.hi, p.dy + (scrollY - a.sy))) : 0, s = R && Math.abs(dy) > G.RH / 2 ? rowSlotAt(R, (R.i + .5) * G.RH + dy, G.RH) || false : null;
    if (R) R.tgt = s;
    if (d.gt) { d.el.style.left = (d.l0 + dx) + 'px'; if (R) d.el.style.top = (d.t0 + dy) + 'px' } else d.el.style.transform = `translate(${dx}px,${dy}px)`;
    const bad = tgt < d.min, moved = tgt !== d.from;
    a.gh.className = 'ghost' + (d.gt ? ' gl' : '') + (bad ? ' bad' : ''); a.gh.style.cssText = d.gt ? `left:${E[c]! - 1}px;height:${G.H}px` : `left:${E[c]! + 3}px;width:${E[c + 1]! - E[c]! - 6}px;height:${G.H}px`;
    const stx = d.gt ? (bad ? (d.rel ? `Too early. Its last task lands in step ${d.min}` : `Too early. Snaps to ${gateTxt(d.min)}`) : moved ? `Move to ${gateTxt(tgt)}` : 'No change') : bad ? `Too early. The earliest is step ${d.min}` : moved ? `Move to step ${tgt}` : `Step ${tgt} (no change)`;
    a.gh.firstChild!.textContent = stx;
    if (R) {
      const [lw, lc] = R.ln, sp = s && !s.same && (s.ph ?? ('at' in s && s.at !== undefined ? (s.at === null ? 'off the priority list' : `priority ${s.at + 1}`) : s.ref ? `${s.after ? 'after' : 'before'} ${C.lbl[s.ref]}` : `into ${C.lbl[s.p!]}`));
      const rw = s === false ? (R.pr ? "Can't drop here. Drop it between tasks, or under Not prioritised" : rowNo(C.map[d.id]!)) : sp && !(bad || moved) ? s.txt || (s.ref ? 'Move to ' + sp : 'Move ' + sp) : sp;
      lw.hidden = s === null; lc.hidden = !s; lw.className = 'rdl' + (s ? '' : ' bad'); lw.style.cssText = `top:${s ? s.y : (R.i + .5) * G.RH + dy}px;left:${(s ? s.x : undefined) ?? R.x}px`; if (s) lc.style.cssText = `top:${s.y}px;left:0`;
      lw.firstChild!.textContent = bad || moved ? stx + (rw ? ' · ' + rw : '') : rw || 'No change';
    }
    return sideways || down;
  }
  function dragEnd(d: BarDrag, a: BarLive, ok: boolean) {
    x.redraw();
    if (!ok) return;
    const s = a.row?.tgt, also = s && !s.same ? rowPut(d.id, s) : undefined;
    if (d.rel) moveRelGate(d.id, a.tgt); else (d.gt ? moveGate : moveTo)(d.id, a.tgt, also);
  }
}

// ---------------------------------------------------------------- row reorder in the Work breakdown
function rowReorder(kx: K) {
  const { x, board, on, geo, grid, hdrBottom } = kx, RH = () => geo().RH;
  on(board, 'pointerdown', (e: PointerEvent) => {
    if (!canEdit(store.get())) return; // a viewer's map doesn't drag (#375)
    const t = e.target as Element; if (e.button !== 0 || !t.isConnected) return;
    const el = t.closest<HTMLElement>('.labels>.lr[data-id]'), { C } = st(); if (!el || !C.map[el.dataset.id!] || vw().prioRows && C.map[el.dataset.id!]!.type !== 'task') return;
    const id = el.dataset.id!, lab = el.parentNode as HTMLElement; let m: RowMv | null;
    off = press(e, { el, axis: 'y', start: () => { m = rowMvStart(id, lab, e.clientY); return !!m }, move: at => rowMvAt(id, lab, m!, at), end: ok => rowMvEnd(id, m!, ok) });
  });
  function rowMvStart(id: string, lab: HTMLElement, y0: number): RowMv | null {
    const { S, C } = st(), v = vw(), G = geo(), it = C.map[id]!, rows = rowsVisible(S, C, { prio: v.prioRows }), i = rows.findIndex(r => r.id === id), els = [...lab.children].filter(c => c.classList.contains('lr')) as HTMLElement[];
    if (i < 0 || els.length !== rows.length) return null;
    let j = i; while (j + 1 < rows.length && rowUnder(C, rows[j + 1]!, it)) j++;
    const blk = els.slice(i, j + 1); blk.forEach(r => r.classList.add('rmv'));
    const pr = v.prioRows, p0 = rowPad(0, G.W, v.mapZ), ly0 = y0 - lab.getBoundingClientRect().top;
    const ln = document.createElement('div'); ln.appendChild(document.createElement('span')); lab.appendChild(ln);
    grid().classList.add('rowdrag'); lkHide();
    return { blk, lo: -i * G.RH, hi: (rows.length - j - 1) * G.RH, ly0, pr, ...slotsFor(S, C, it, rows, G.RH, pr, lv => rowPad(lv, G.W, v.mapZ)), x: rowPad(pr ? 0 : lvlOf(C, it), G.W, v.mapZ), p0, ls: rowPad(1, G.W, v.mapZ) - p0, ln, tgt: null };
  }
  function rowMvAt(id: string, lab: HTMLElement, m: RowMv, at: At) {
    const r = board.getBoundingClientRect(), { C } = st(), more = edgeScroll(at.y, at.dy, hdrBottom(), Math.min(r.bottom, innerHeight), pageY);
    const lb = lab.getBoundingClientRect(), y = at.y - lb.top, dy = Math.max(m.lo, Math.min(m.hi, y - m.ly0)); m.blk.forEach(el => el.style.transform = `translateY(${dy}px)`);
    const s = rowSlotAt(m, y, RH(), Math.round((at.x - lb.left - m.p0) / m.ls));
    m.tgt = s; m.ln.className = 'rdl' + (s ? '' : ' bad'); m.ln.style.cssText = `top:${s ? s.y : y}px;left:${s?.x ?? m.x}px`;
    m.ln.firstChild!.textContent = s ? (s.same ? 'No change' : slotTxt(C, s)) : m.pr ? "Can't drop here. Drop it between tasks, or under Not prioritised" : rowNo(C.map[id]!);
    return more;
  }
  function rowMvEnd(id: string, m: RowMv, ok: boolean) {
    x.redraw();
    const s = m.tgt; if (ok && s && !s.same && st().C.map[id]) mutate(rowPut(id, s));
  }
}

// ---------------------------------------------------------------- drawing links, hovers
function linkDraw(kx: K) {
  const { x, board, on, geo, grid, hdrBottom, bot, hs, z: zNow } = kx;
  function lkShow(id: string) {
    const p = geo().pt[id], ch = q(grid(), '.chart'); if (!p || !ch) { lkHide(); return }
    if (lkHov && lkHov.id === id && lkHov.els[0]!.isConnected) return;
    lkHide(); const { C } = st();
    lkHov = { id, els: ['S', 'F'].map(s => { const h = document.createElement('i'); h.className = 'lkh'; h.dataset.side = s; h.title = `Drag from the ${s === 'S' ? 'start' : 'end'} of ${C.lbl[id]} onto another item to link them`; h.style.left = (s === 'S' ? p.l : p.r) + 'px'; h.style.top = p.y + 'px'; ch.appendChild(h); return h }) };
  }
  const lkWhy = (C: Computed, a: string, b: string) => C.map[b]!.deps.some(l => l.id === a) ? { tag: 'Already linked', msg: `${C.lbl[b]} already depends on ${C.lbl[a]}. Change that link in ${C.lbl[b]}'s editor` } : downOf(C, [b]).has(a) ? { tag: 'Would make a loop', msg: `${C.lbl[a]} already waits on ${C.lbl[b]}, so the link would make a loop` } : null;
  function lkHit(from: string, fs: string, xx: number, y: number): Hit | null {
    const G = geo(), row = Math.floor(y / G.RH); let id: string | null = null, bd = 1e9;
    for (const k in G.pt) { const p = G.pt[k]!; if (p.row !== row || k === from || xx < p.l - 8 || xx > p.r + 8) continue; const d = Math.abs(xx - (p.l + p.r) / 2); if (d < bd) { bd = d; id = k } }
    if (!id) return null; const p = G.pt[id]!, side = xx < (p.l + p.r) / 2 ? 'S' : 'F';
    return { id, side, type: (fs + side) as LinkType, x: side === 'S' ? p.l : p.r, y: p.y, h: p.h, why: lkWhy(st().C, from, id) };
  }
  on(board, 'pointerdown', (e: PointerEvent) => {
    if (!canEdit(store.get())) return; // a viewer's map doesn't drag (#375)
    const h = (e.target as Element).closest<HTMLElement>('.lkh'); if (!h || e.button !== 0 || !lkHov) return; const p = geo().pt[lkHov.id], s = h.dataset.side!; if (!p) return;
    e.preventDefault(); drawLink(e, h, lkHov, s, s === 'S' ? p.l : p.r, p.y);
  });
  const SVGNS = 'http://www.w3.org/2000/svg';
  /** Draws a link from the side s of item `from`, at (sx, sy) in the chart. */
  function drawLink(e: PointerEvent, h: HTMLElement, from: NonNullable<typeof lkHov>, s: string, sx: number, sy: number) {
    const id = from.id, svg = document.createElementNS(SVGNS, 'svg'), edge = document.createElement('i'), lab = document.createElement('span'); let g: HTMLElement, hit: Hit | null = null;
    const start = () => {
      const ch = q(grid(), '.chart'); if (!ch || !h.isConnected) return false;
      from.els.forEach(el => { if (el !== h) el.remove() }); lkHov = null;
      g = grid(); g.classList.add('linking'); h.classList.add('on');
      svg.setAttribute('class', 'lkd idle'); svg.setAttribute('aria-hidden', 'true');
      const defs = document.createElementNS(SVGNS, 'defs'), mk = document.createElementNS(SVGNS, 'marker');
      for (const [k, val] of [['id', 'mlkd'], ['viewBox', '0 0 8 8'], ['refX', '8'], ['refY', '4'], ['markerWidth', '9'], ['markerHeight', '9'], ['markerUnits', 'userSpaceOnUse'], ['orient', 'auto']]) mk.setAttribute(k!, val!);
      const ah = document.createElementNS(SVGNS, 'path'); ah.setAttribute('class', 'ah'); ah.setAttribute('d', 'M0,0L8,4L0,8z'); mk.appendChild(ah); defs.appendChild(mk); svg.appendChild(defs);
      const pth = document.createElementNS(SVGNS, 'path'); pth.setAttribute('class', 'e'); pth.setAttribute('marker-end', 'url(#mlkd)'); svg.appendChild(pth);
      edge.className = 'lke'; edge.hidden = true; lab.className = 'lkt'; lab.hidden = true;
      ch.append(svg, edge, lab); return true;
    };
    const move = (p: At) => {
      const ch = q(grid(), '.chart'); if (!ch || !h.isConnected) { off(); return false }
      const z = zNow(), b = board.getBoundingClientRect(), sideways = edgeScroll(p.x, p.dx, b.left + geo().LW, b.right, hs), down = edgeScroll(p.y, p.dy, hdrBottom(), bot(), pageY);
      const r = ch.getBoundingClientRect(), xx = p.x - r.left, y = p.y - r.top; hit = lkHit(id, s, xx, y);
      const ex = hit ? hit.x : xx, ey = hit ? hit.y : y, ds = s === 'S' ? -1 : 1, de = hit ? (hit.side === 'S' ? -1 : 1) : 0, k = Math.max(28 * z, Math.abs(ex - sx) / 3), cls = hit ? (hit.why ? 'bad' : hit.type) : 'idle';
      svg.setAttribute('class', 'lkd ' + cls);
      (svg.lastChild as Element).setAttribute('d', `M${sx},${sy}C${sx + ds * k},${sy} ${ex + de * k},${ey} ${ex},${ey}`);
      edge.hidden = lab.hidden = !hit;
      if (hit) {
        edge.className = 'lke ' + cls; edge.style.cssText = `left:${hit.x}px;top:${hit.y}px;height:${hit.h + 8 * z}px`;
        lab.className = 'lkt ' + cls; lab.style.cssText = `left:${hit.x}px;top:${hit.y - hit.h / 2 - 6 * z}px`;
        lab.textContent = hit.why ? hit.why.tag : `${hit.type} · ${TYPES[hit.type]}`;
      }
      return sideways || down;
    };
    const end = (ok: boolean) => { g.classList.remove('linking'); for (const el of [h, svg, edge, lab]) el.remove(); if (ok) lkEnd(id, hit) };
    off = press(e, { el: h, start, move, end });
  }
  function lkEnd(id: string, h: Hit | null) {
    const { C } = st(); if (!C.map[id]) return;
    const a = C.lbl[id];
    if (!h || !C.map[h.id]) { toast(`To link ${a}, drop the arrow on a task, milestone or external item.`); return }
    const bb = C.lbl[h.id];
    if (h.why) { toast(`Can't link ${a} to ${bb}: ${h.why.msg}.`); return }
    // Refused (a field lock): what mutate() said stays.
    if (!mutate((_, C) => C.map[h.id]!.deps.push(link(id, h.type)))) return;
    const now = `${bb} now depends on ${a}: ${h.type}, ${TYPES[h.type]!.toLowerCase()}.`;
    if (x.item) { toast(`${now} Click its line to change the type or lag.`); return }
    edLk.add(h.id + '>' + id); setView({ sel: h.id, selRel: null, calOpen: false, drShut: null });
    requestAnimationFrame(() => { const c = document.getElementById('dep-' + id); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); document.getElementById('lt-' + id)?.focus({ preventScroll: true }) } });
    toast(`${now} Change the type or lag in the editor.`);
  }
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
    if (!(held() || t.closest('.lkh'))) { const it = t.closest<HTMLElement>('.chart .b,.chart .mk,.chart .xk'); if (it) lkShow(it.dataset.id!); else lkHide() }
    relHov(t.closest<HTMLElement>('[data-rmk]')?.dataset.rmk ?? null);
    if (!held()) tgShow(t.closest<HTMLElement>('.lnh,.lk.tgh')?.dataset.li ?? null);
  });
  on(board, 'pointerleave', () => { relHov(null); if (!held()) { lkHide(); tgHide() } });
  on(board, 'focusin', (e: FocusEvent) => relHov((e.target as Element).closest<HTMLElement>('[data-rmk]')?.dataset.rmk ?? null));
  on(board, 'focusout', () => relHov(null));
}

// ---------------------------------------------------------------- nudging lines (#36)
function lineNudge(kx: K) {
  const { x, board, on, geo, grid } = kx;
  const tap = twice();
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
    const k = h.dataset.k!, v = 'xab'.includes(k), n0 = g.l.nudge ?? {}; let nz: Nudge | null = null;
    if (tap.hit(e, g.n.id + '>' + g.l.id + ':' + k)) { if ((n0 as Record<string, number>)[k]) mutate(() => lnSet(g.l, { ...n0, [k]: 0 }, g.R.lim)); return }
    off = press(e, {
      el: h, axis: v ? 'x' : 'y',
      start: () => { tap.clear(); h.classList.add('on'); grid().classList.add(v ? 'lnx' : 'lny') },
      move: at => {
        const [v0, lo, hi] = g.R.lim[k]!, z = vw().mapZ, was = (n0 as Record<string, number>)[k] || 0, p = Math.max(lo, Math.min(hi, v0 + Math.round((was + (v ? at.dx : at.dy) / z) / 4) * 4 * z));
        nz = { ...n0, [k]: Math.round((p - v0) / z) }; lnDraw(g, nz);
      },
      end: ok => {
        x.redraw();
        const sig = (n: Nudge | null) => JSON.stringify(n && Object.fromEntries(Object.entries(n).filter(([, v]) => v)));
        if (ok && nz && sig(nz) !== sig(n0) && st().C.map[g.n.id]?.deps.includes(g.l)) mutate(() => lnSet(g.l, nz!, g.R.lim));
      },
    });
  });
}

// ---------------------------------------------------------------- panning and Space-pan
function panning(kx: K) {
  const { board, on, grid } = kx;
  on(board, 'pointerdown', (e: PointerEvent) => {
    const t = e.target as Element;
    if (e.button !== 0 || e.pointerType === 'touch' || !grid().contains(t) || t.closest('button,input,select,textarea,a,label,summary')) return;
    if (!spaceOn && t.closest('[data-id],.lk,.lkh,.lnh,[data-tdrag],[data-tog],.hdr,.labels,.tl')) return;
    if (spaceOn) { e.stopPropagation(); e.preventDefault() }
    const sl = hsGet('map'), top = scrollY;
    off = press(e, { el: board, start: () => { board.classList.add('panning'); lkHide() }, move: at => { hsSet('map', sl - at.dx); scrollTo(scrollX, top - at.dy) }, end: () => board.classList.remove('panning') });
  }, { capture: true });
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
  // Each edge is handled on #board and stopped there, so a press on it never reaches the other drags. A double press
  // resets it.
  const lbTap = twice(), stTap = twice(), tzTap = twice(), root = document.documentElement.classList;
  const lbSet = (w: number | null) => {
    const G = geo(), sl = hsGet('map'), u = G.cu(sl - G.X0);
    setLbW(w, board.clientWidth || 960); x.post(() => { if (sl > 0) hsSet('map', geo().X0 + geo().cx(u)) });
  };
  const stSet = (w: number | null, u: number | null, a: number) => { setStDef(w); x.post(() => { if (u !== null) { const G = geo(); hsSet('map', G.LW + G.X0 + G.cx(u) - a) } }) };
  const stPut = (k: string, w: number | null) => { const o = { ...st().S.stepW }; if (w === null) { if (!(k in o)) return; delete o[k] } else o[k] = w; mutate(S => { S.stepW = o }) };
  const tlNow = () => q(grid(), '.tl .tlb')?.offsetHeight || geo().TBH;
  /** A press on edge el, whose drag marks <html> with cls. */
  const size = (e: PointerEvent, el: Element, axis: 'x' | 'y', cls: string, tap: ReturnType<typeof twice>, sizing: () => { to: (at: At) => void; end: (ok: boolean) => void }) => {
    let s: ReturnType<typeof sizing>;
    off = press(e, { el, axis, mute: true, start: () => { tap.clear(); root.add(cls); s = sizing() }, move: at => s.to(at), end: ok => { root.remove(cls); s.end(ok) } });
  };
  on(board, 'pointerdown', (e: PointerEvent) => {
    const t = e.target as Element, lbw = t.closest('.lbw'), stw = t.closest<HTMLElement>('.stw'), rz = t.closest('.tlrz');
    if (!lbw && !stw && !rz) return;
    e.stopPropagation(); if (e.button !== 0 || held()) return;
    if (lbw) {
      e.preventDefault(); if (lbTap.hit(e)) lbSet(null);
      size(e, lbw, 'x', 'lbdrag', lbTap, () => { const w0 = geo().LW0, was = sizes().lbW; return { to: at => lbSet(w0 + at.dx / vw().mapZ), end: ok => { if (!ok) lbSet(was) } } });
    } else if (stw) {
      if (!canEdit(store.get())) return; e.preventDefault();
      const ci = +stw.dataset.ci!, all = e.shiftKey;
      if (stTap.hit(e, String(ci))) { if (all) stSet(null, ci, stAt(ci)); else stPut(String(geo().vs[ci]), null) }
      size(e, stw, 'x', 'stdrag', stTap, () => stSizing(ci, all));
    } else if (rz) {
      e.preventDefault(); if (tzTap.hit(e)) setTlH(null);
      size(e, rz, 'y', 'tzdrag', tzTap, () => { const h0 = tlNow(), was = sizes().tlH; return { to: at => setTlH(h0 + at.dy), end: ok => { if (!ok) setTlH(was) } } });
    }
  }, { capture: true });
  /** Where step ci's left edge is on screen. */
  const stAt = (ci: number) => { const G = geo(); return G.LW + G.X0 + G.ex[ci]! - hsGet('map') };
  /** One drag of the edge of step ci: that step's width, or with all every step's, keeping the edge under the pointer. */
  const stSizing = (ci: number, all: boolean) => {
    const G = geo(), g = grid(), k = G.vs[ci]!, stOwn = (s: number) => Math.max(0, +(st().S.stepW?.[s] ?? 0) || 0), own = !!stOwn(k), mb = G.vs.slice(0, ci).filter(s => !stOwn(s)).length;
    const a = stAt(ci), sl = hsGet('map'), cw = all ? G.CW : G.ex[ci + 1]! - G.ex[ci]!, w0 = G.w0[ci]!, was = sizes().stDef; let w: number | null = null;
    const show = (w: number | null) => stSet(w, own ? 0 : ci, own ? geo().LW + geo().X0 - sl : a);
    g.style.minWidth = parseFloat(g.style.width) + 'px';
    return {
      to: ({ dx }: At) => {
        const z = vw().mapZ, n = mb + 1;
        if (!all) { w = Math.max(stMin(st().S.taskW), Math.round((cw + dx) / z)); setStLive({ k, w }); return }
        show((own ? cw + dx / Math.max(1, mb) : sl + mb * dx < 0 ? (n * cw - sl + dx) / n : cw + dx) / z);
      },
      end: (ok: boolean) => {
        g.style.minWidth = '';
        if (all) { if (!ok) show(was); return }
        setStLive(null); if (ok && w !== null && w !== w0) stPut(String(k), w);
      },
    };
  };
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
  barDrags(kx); rowReorder(kx); linkDraw(kx); lineNudge(kx); panning(kx); sizing(kx);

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
  return () => { geoNow = null; off(); ac.abort(); lkHide(); tgHide() };
}
/** Dragging bars and markers to a step and drawing links, for an item's own map (#754). Clicks, zoom and panning are its
 * own. */
export function installItemMap(x: MapCtx): () => void {
  const ac = new AbortController(), kx = kit(x, ac);
  barDrags(kx); linkDraw(kx);
  return () => { off(); ac.abort(); lkHide(); tgHide() };
}
const toggle = (id: string) => editView((S, C) => { const k = (TOGK as Partial<Record<string, (typeof TOGK)[keyof typeof TOGK]>>)[id]; if (k) S[k] = !S[k]; else C.map[id]!.collapsed = !C.map[id]!.collapsed });

// ------------------------------------------------------------------ zoom keeping the point under the pointer
let zPend: { z: number; cx?: number; cy?: number } | null = null, zRaf = 0;
/** The anchor of the zoom the next render applies: a point in the window, or null for the map's visible middle. */
let zAnchor: { cx?: number; cy?: number } | null = null;
export const zAnchorTake = () => { const a = zAnchor; zAnchor = null; return a };
function zoomAt(z: number, cx?: number, cy?: number) {
  if (vw().view !== 'map' || held()) return;
  zPend = { z: zClamp(z), cx, cy };
  if (!zRaf) zRaf = requestAnimationFrame(() => { zRaf = 0; const p = zPend; zPend = null; if (!p || Math.abs(p.z - vw().mapZ) < 1e-4) return; zAnchor = { cx: p.cx, cy: p.cy }; zoomTo(p.z) });
}
