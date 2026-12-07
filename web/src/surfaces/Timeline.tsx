// The timeline (map.js renderTimeline): the Gantt view, and the map's pinned timeline. It owns everything inside its
// .tl root: the header buttons ([data-tl]), selecting a row or bar (click, Enter, Space) and dragging bar dates
// (drag.js tdMove/tdEnd, including drawing a bar for an undated task).
import { Fragment, useLayoutEffect, useMemo } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent as RPointerEvent, ReactNode } from 'react';
import { days, dn, dObj, fd, fr, LBL, uLabel, uNext, uStart, ZO } from '../model/core';
import { isoDay, MON } from '../../../shared/dates';
import { featsOf, idk, inTop, lvlOf, tasksUnder, tlDates } from '../model/compute';
import type { Computed, HeadRow, Item, Plan, Release, Row } from '../model/types';
import { usePlan, useStore } from '../state/hooks';
import { editView, mutate, setGCol, store, toast, toastClear } from '../state/store';
import { TLA_H } from '../state/sizes';
import { openItem } from './QuickEdit';
import { mselToggle } from './Bulk';
import { OwnerOut, Segmented } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Fcs, fcol, featDone, featLate, featRisk, KindGlyph, rowLbl } from './rowbits';

/** Set when the next draw should put today in the middle (a view opened, the scale changed). Whoever draws clears it. */
export const tl = { reset: true };
/** The drawn geometry the date drag reads; null while the timeline is collapsed. */
const drawn: { geo: { lo: number; ppd: number; RH2: number; ids: string[] } | null } = { geo: null };

interface TlBody { h: number; max: boolean }
const isHead = (r: Row): r is HeadRow => r.type === 'msh' || r.type === 'exth' || r.type === 'nph';
const SEC = { msh: 'Milestones', exth: 'External dependencies' } as const;
/** A row's dates: a collapsed Gantt section's are its items'. */
const rowDates = (C: Computed, r: Row) => isHead(r) ? (r.hid || []).flatMap(n => tlDates(C, n)) : tlDates(C, r);

/** What the timeline will draw: rows, date range and sizes, without drawing it. body: the map's chosen box height. */
export function tlLayout(S: Plan, C: Computed, rows: Row[], W: number, LW: number, full: boolean, body?: TlBody) {
  const t = S.tl, z = ZO[t.zoom]!, T = C.T;
  // The Gantt keeps its Milestones and External dependencies headers, to collapse them (#244).
  // A section header goes with Dated items only when none of its items has a date.
  const dated = (r: HeadRow) => !t.only || (r.hid || rows.filter(n => !isHead(n) && n.type === (r.type === 'msh' ? 'ms' : 'ext') && inTop(n))).some(n => !isHead(n) && tlDates(C, n).length > 0);
  let list = rows.filter(r => isHead(r) ? full && r.type !== 'nph' && dated(r) : !t.only || tlDates(C, r).length > 0);
  if (!list.some(r => !isHead(r) || r.hid)) list = [];
  const all = [...list.flatMap(n => rowDates(C, n)), ...S.releases.map(r => dn(r.due)).filter((v): v is number => v !== null), T];
  // ±10 years around the status date: one stray date (year 0002, 9999) would otherwise build millions of cells.
  const lo0 = Math.max(T - 3653, Math.min(...all)), hi0 = Math.min(T + 3653, Math.max(...all));
  const open = full || t.open;
  const ppd = z.ppd, lo = uStart(lo0 - 2, z.bot); let hi = uNext(uStart(hi0 + 3, z.bot), z.bot);
  while ((hi - lo) * ppd < W - LW - 6) hi = uNext(hi, z.bot);
  const span = Math.round((hi - lo) * ppd), RH2 = 30, H2 = Math.max(list.length, 1) * RH2;
  const tx = (T - lo) * ppd + ppd / 2;
  // The Gantt's is as tall as its rows (the page scrolls). The map's is as tall as its rows up to the box height
  // it's given, or exactly that height (max false).
  const tb = full || !body ? 0 : body.h, bh = full || !body ? TLA_H + H2 + 3 : body.max ? Math.min(TLA_H + 1 + H2, tb) : tb;
  return { z, T, list, lo0, hi0, open, lo, hi, ppd, span, RH2, H2, ids: list.map(n => n.id), tx: LW + tx, tb, bh, h: open ? (full ? 52 : 54) + (list.length ? bh : 48) : 36 };
}

const mY = (n: number) => { const d = dObj(n); return MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear() };
// A month cutting into the range's start can be too narrow for "Oct 2026": it says "Oct '26", or nothing when narrower.
const mYfit = (n: number, w: number) => w >= 76 ? mY(n) : w >= 46 ? `${MON[dObj(n).getUTCMonth()]} '${String(dObj(n).getUTCFullYear()).slice(2)}` : '';
const tipD = (l: string, v: string | undefined) => v ? `${l} ${fd(dn(v)!)}` : '';
const px = (n: number) => n + 'px';

// ---------------------------------------------------------------- date drag (drag.js td)
interface Td { id: string; mode: string; el: HTMLElement; x0: number; s0: number; e0: number; dx: number; on: boolean; pid: number; l0: string; w0: string }
let td: Td | null = null, noClick = false;
export const tdActive = () => td !== null;
function tdRange(t: Td): [number, number, number] {
  const D = Math.round(t.dx / drawn.geo!.ppd); let s = t.s0, en = t.e0;
  if (t.mode === 'm') { s += D; en += D } else if (t.mode === 's') s = Math.min(t.s0 + D, t.e0); else if (t.mode === 'e') en = Math.max(t.e0 + D, t.s0);
  else if (t.mode === 'n') { const x = t.s0 + D; s = Math.min(t.s0, x); en = Math.max(t.s0, x) } else { s = en = t.s0 + D }
  return [s, en, D];
}
function tdMove(e: PointerEvent) {
  if (!td || !drawn.geo) return; td.dx = e.clientX - td.x0;
  if (!td.on) { if (Math.abs(td.dx) < 4) return; td.on = true; try { td.el.setPointerCapture(td.pid) } catch { /* the pointer is already gone */ } td.el.classList.add('tdrag') }
  e.preventDefault();
  const g = drawn.geo, [s, en] = tdRange(td), X = (d: number) => (d - g.lo) * g.ppd, C = store.get().plan.C, n = C.map[td.id]!, c = C.lbl[n.id];
  if (td.mode === 'd') td.el.style.left = px(X(s) + g.ppd / 2 - 7); else { td.el.style.left = px(X(s)); td.el.style.width = px(Math.max(6, (en - s + 1) * g.ppd)) }
  toast(td.mode === 'd' ? `${c} ${n.type === 'ext' ? 'expected' : 'due'} ${fd(s)}` : td.mode === 's' ? `${c} start by ${fd(s)} (due ${fd(en)})` : td.mode === 'e' ? `${c} due ${fd(en)} (start by ${fd(s)})` : `${c} start by ${fd(s)}, due ${fd(en)}`);
}
function undrag(t: Td) { if (t.mode === 'n') t.el.remove(); else { t.el.classList.remove('tdrag'); t.el.style.left = t.l0; t.el.style.width = t.w0 } }
/** Ends a date drag; cancel puts the bar back. */
function tdEnd(cancel: boolean) {
  if (!td) return; const t = td; td = null;
  if (!t.on) { if (t.mode === 'n') t.el.remove(); return }
  noClick = true; setTimeout(() => { noClick = false }, 0);
  const [s, en, D] = tdRange(t), C = store.get().plan.C, n = C.map[t.id]!, c = C.lbl[n.id];
  undrag(t);
  if (cancel || (D === 0 && t.mode !== 'n')) { toastClear(); return }
  mutate(() => { if (t.mode === 'd') n.due = isoDay(s); else if (t.mode === 's') n.startBy = isoDay(s); else if (t.mode === 'e') n.due = isoDay(en); else { n.startBy = isoDay(s); n.due = isoDay(en) } });
  toast(t.mode === 'd' ? `${c} ${n.type === 'ext' ? 'expected' : 'due'} ${fd(s)}.` : t.mode === 's' ? `${c} start by ${fd(s)}.` : t.mode === 'e' ? `${c} due ${fd(en)}.` : `${c} start by ${fd(s)}, due ${fd(en)}.`);
}
let tdOn = false;
function tdWire() {
  if (tdOn) return; tdOn = true;
  window.addEventListener('pointermove', tdMove, { passive: false });
  window.addEventListener('pointerup', () => tdEnd(false));
  window.addEventListener('pointercancel', () => tdEnd(true));
  // Capture, like the map's drags: Esc cancels the drag before the page's Esc closes the drawer.
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && td) { e.preventDefault(); e.stopImmediatePropagation(); tdEnd(true) } }, { capture: true });
}
function tdStart(e: RPointerEvent) {
  if (e.button !== 0 || !drawn.geo) return;
  const tg = e.target as HTMLElement, C = store.get().plan.C, h = tg.closest<HTMLElement>('[data-tdrag]');
  const at = (el: HTMLElement, o: Omit<Td, 'el' | 'x0' | 'dx' | 'on' | 'pid' | 'l0' | 'w0'>) => { tdWire(); td = { ...o, el, x0: e.clientX, dx: 0, on: false, pid: e.pointerId, l0: el.style.left, w0: el.style.width } };
  if (h) {
    const n = C.map[h.dataset.tdrag!]; if (!n) return;
    if (n.type === 'task') { let s0 = dn(n.startBy) ?? dn(n.startedOn) ?? dn(n.due), e0 = dn(n.due) ?? dn(n.startBy) ?? dn(n.doneOn); if (s0 === null || e0 === null) return; if (s0 > e0) [s0, e0] = [e0, s0]; at(h, { id: n.id, mode: tg.closest<HTMLElement>('[data-h]')?.dataset.h || 'm', s0, e0 }) }
    else { const d0 = dn(n.due); if (d0 === null) return; at(h, { id: n.id, mode: 'd', s0: d0, e0: d0 }) }
    return;
  }
  const p = tg.closest<HTMLElement>('.tlp'); if (!p || tg.closest('.sg,.tsum,.tln,.tko')) return;
  const g = drawn.geo, r = p.getBoundingClientRect(), i = Math.floor((e.clientY - r.top) / g.RH2), n = C.map[g.ids[i]!];
  if (!n || n.type !== 'task' || n.startBy || n.due) return;
  const d0 = g.lo + Math.floor((e.clientX - r.left) / g.ppd), el = document.createElement('div');
  el.className = 'tk draw'; el.style.cssText = `left:${(d0 - g.lo) * g.ppd}px;width:${Math.max(6, g.ppd)}px;top:${i * g.RH2 + 3}px`; p.appendChild(el);
  at(el, { id: n.id, mode: 'n', s0: d0, e0: d0 });
}

// ---------------------------------------------------------------- clicks and keys (handlers.js)
function onClick(e: MouseEvent) {
  const tg = e.target as HTMLElement;
  if (noClick) { noClick = false; return }
  if (tg.closest('a[href]')) return;
  const g = tg.closest<HTMLElement>('[data-gtog]');
  if (g) { e.stopPropagation(); const id = g.dataset.gtog!, c = store.get().v.gCol; setGCol(c.includes(id) ? c.filter(x => x !== id) : [...c, id]); return }
  const b = tg.closest<HTMLElement>('[data-tl]');
  if (b) { const a = b.dataset.tl!; editView(S => { if (a === 'toggle') { S.tl.open = !S.tl.open; tl.reset = true } else if (a === 'only') S.tl.only = !S.tl.only; else { S.tl.zoom = a.slice(2); tl.reset = true } }); return }
  const el = tg.closest<HTMLElement>('[data-id]');
  if (el) { e.stopPropagation(); if (e.shiftKey) mselToggle(el.dataset.id!); else openItem(el.dataset.id!, { full: e.metaKey || e.ctrlKey, el, toggle: true }) }
}
function onKey(e: KeyboardEvent) {
  if (!(e.key === 'Enter' || e.key === ' ')) return;
  const el = (e.target as HTMLElement).closest<HTMLElement>('.tll,.tk,.tmk,.tsum'); if (!el || e.target !== el) return;
  e.preventDefault(); e.stopPropagation();
  openItem(el.dataset.id!, { full: e.shiftKey, el, key: true });
}

// ---------------------------------------------------------------- drawing
function Head({ S, full, range, open }: { S: Plan; full: boolean; range: string; open: boolean }) {
  const t = S.tl;
  return <div className="tlh">
    {full ? null : <button className="car" data-tl="toggle" aria-expanded={t.open} aria-label={`${t.open ? 'Collapse' : 'Expand'} timeline`}><Ico n={t.open ? 'chev-down' : 'chev-right'} /></button>}
    <b>{full ? 'Gantt' : 'Timeline'}</b><span className="muted">{range}</span>
    {open ? <><span className="tlsp"></span><Segmented aria-label="Timeline scale" attr="data-tl" data={k => 'z-' + k} value={t.zoom} choices={Object.entries(ZO).map(([k, o]) => ({ v: k, label: o.label }))} /><button className="btn sm" data-tl="only" aria-pressed={t.only}>Dated items only</button></> : null}
  </div>;
}

function TaskBar({ C, n, y, X, ppd, T, ms, out }: { C: Computed; n: Item; y: number; X: (d: number) => number; ppd: number; T: number; ms: boolean; out?: string }) {
  const f = C.df[n.id] || {};
  const sb = dn(n.startBy), du = dn(n.due), st = dn(n.startedOn), dd = dn(n.doneOn), done = n.status === 'done', started = done || n.status === 'doing' || st !== null;
  let s0 = sb ?? du, e0 = du ?? sb; if (s0 !== null && s0 > e0!) [s0, e0] = [e0, s0];
  const a0 = st ?? (done ? dd : n.status === 'doing' ? (s0 ?? T) : null), a1 = done ? (dd ?? a0) : (started ? T : null), segs: [number, number, string][] = [];
  if (a0 !== null && a1 !== null && a1 >= a0) { const c = done ? 'done' : 'prog'; if (du !== null && a1 > du) { if (du >= a0) segs.push([a0, du, c]); segs.push([Math.max(a0, du + 1), a1, 'over']) } else segs.push([a0, a1, c]) }
  if (!started && s0 !== null && T > s0) segs.push([s0, T, 'ls']);
  const what = done ? 'Done' : n.status === 'doing' ? 'In progress' : n.status === 'blocked' ? 'Blocked' : 'Not started';
  const tip = `${C.lbl[n.id]} ${n.name}. ${what}. ` + [tipD('Start by', n.startBy), tipD('due', n.due), tipD('started', n.startedOn), tipD('done', n.doneOn)].filter(Boolean).join(', ') + (f.od ? `. ${days(f.od)} past due` : '') + (f.ls ? `. Should have started ${days(f.ls)} ago` : '') + (out ? `. Owner out: ${out}` : '');
  const seg = (base: number) => segs.map(([a, b, c]) => <i key={a + c} className={'sg ' + c} style={{ left: px(X(a) - base), width: px(Math.max(4, (b - a + 1) * ppd)) }}></i>);
  if (s0 !== null) return <div data-tip={tip} className={'tk' + (n.status === 'blocked' || C.eff[n.id] === 'blocked' ? ' blk' : '') + (ms ? ' msel' : '')} data-id={n.id} data-tdrag={n.id} role="button" tabIndex={0} aria-label={tip} style={{ left: px(X(s0)), width: px(Math.max(6, (e0! - s0 + 1) * ppd)), top: px(y + 6) }}>{seg(X(s0))}<i className="th l" data-h="s"></i><i className="th r" data-h="e"></i></div>;
  if (segs.length) return <div data-tip={tip} className="tko" data-id={n.id} role="img" aria-label={tip} style={{ left: 0, top: px(y + 6) }}>{seg(0)}</div>;
  return null;
}

function Marks({ C, n, y, X, ppd }: { C: Computed; n: Item; y: number; X: (d: number) => number; ppd: number }) {
  const f = C.df[n.id] || {};
  const d = dn(n.due), dd = n.type === 'ext' && n.status === 'delivered' ? dn(n.doneOn) : null, cls = n.type === 'ms' ? 'dia' : 'xq';
  const tip = `${C.lbl[n.id]} ${n.name}. ${LBL[C.eff[n.id]!]}. ${[tipD(n.type === 'ms' ? 'Due' : 'Expected', n.due), tipD('delivered', dd !== null ? n.doneOn : '')].filter(Boolean).join(', ')}${f.od ? `. ${days(f.od)} past due` : ''}`;
  return <>
    {d !== null && dd !== null && d !== dd ? <i className="tln" style={{ left: px(X(Math.min(d, dd)) + ppd / 2), width: px(Math.abs(dd - d) * ppd), top: px(y + 14) }}></i> : null}
    {d !== null ? <span data-tip={`${tip}. Drag to change the date`} className={'tmk' + (f.od ? ' od' : '')} data-id={n.id} data-tdrag={n.id} role="button" tabIndex={0} aria-label={tip} style={{ left: px(X(d) + ppd / 2 - 8), top: px(y + 7) }}><span className={`${cls} ${dd !== null ? '' : C.eff[n.id]}`}></span></span> : null}
    {dd !== null ? <span data-tip={tip} className="tmk" data-id={n.id} role="button" tabIndex={0} aria-label={tip} style={{ left: px(X(dd) + ppd / 2 - 8), top: px(y + 7) }}><span className={`${cls} delivered`}></span></span> : null}
  </>;
}

function Summary({ S, C, n, y, X, ppd }: { S: Plan; C: Computed; n: Item; y: number; X: (d: number) => number; ppd: number }) {
  const ds = tlDates(C, n); if (!ds.length) return null;
  const a = Math.min(...ds), b = Math.max(...ds), ob = n.type === 'obj', ts = tasksUnder(C, n), x = X(a), wd = Math.max(6, (b - a + 1) * ppd);
  const relPast = (f: Item): Release | null => { const rr = S.releases.find(r => r.id === f.rel), rd = rr ? dn(rr.due) : null, e = Math.max(...tlDates(C, f), -1e9); return rd !== null && e > rd ? rr! : null };
  // past: for an objective, how many of its features end after their release is due; for a feature, that release.
  let past: number | Release | null, nd: number, tot: number, late: number, risk: number, unit: string;
  if (ob) { const fs = featsOf(C, n).filter(f => tasksUnder(C, f).length); unit = fs.length === 1 ? 'feature' : 'features'; tot = fs.length; nd = fs.filter(f => featDone(C, f)).length; late = fs.filter(f => featLate(C, f)).length; risk = fs.filter(f => featRisk(C, f)).length; past = fs.filter(relPast).length }
  else { unit = ts.length === 1 ? 'task' : 'tasks'; tot = ts.length; nd = ts.filter(t => t.status === 'done').length; late = ts.filter(t => C.df[t.id]?.od || C.df[t.id]?.ls).length; risk = ts.filter(t => C.df[t.id]?.rk && !C.df[t.id]?.od).length; past = relPast(n) }
  const pct = tot ? Math.round(nd / tot * 100) : 0, cd = C.lbl[n.id], fc = fcol(C, n);
  return <>
    <div data-tip={`${cd} ${n.name}: ${nd} of ${tot} ${unit} done (${pct}%), ${fd(a)} to ${fd(b)}`} className={`tsum ${n.type}${late || past ? ' late' : ''}`} data-id={n.id} role="button" aria-label={`${cd} ${n.name}: ${nd} of ${tot} ${unit} done (${pct}%), ${fd(a)} to ${fd(b)}`} tabIndex={0} style={{ left: px(x), width: px(wd), top: px(y + (ob ? 8 : 10)) }}><i style={{ width: pct + '%' }}></i>{!ob && fc ? <b className="cap" style={{ background: fc }}></b> : null}</div>
    <span className="tsl" style={{ left: px(x + wd + 10), top: px(y + 6) }}><b>{`${nd} of ${tot} ${unit} done`}</b>{` · ${fr(a, b)}`}
      {late ? <>{' · '}<span className="ltc">{`${late}${ob ? (late === 1 ? ' feature' : ' features') + ' with late work' : ' late'}`}</span></> : null}
      {risk ? <>{' · '}<span className="ltc">{`${risk}${ob ? (risk === 1 ? ' feature' : ' features') : ''} at risk`}</span></> : null}
      {past ? <>{' · '}<span className="ltc">{typeof past === 'number' ? `${past} ${past === 1 ? 'feature ends' : 'features end'} after release due` : `ends after ${past.name} due ${fd(dn(past.due)!)}`}</span></> : null}
    </span>
  </>;
}

/** The timeline box. full: the Gantt (its own row collapse, no box collapse, as tall as its rows); flat: the map's Priority rows (labels at the
 *  left edge). body and rz are the map's: its box height and resize handle. */
export function Timeline({ rows, W, LW, full, flat, body, rz }: { rows: Row[]; W: number; LW: number; full: boolean; flat?: boolean; body?: TlBody; rz?: ReactNode }) {
  const P = usePlan(), { S, C, oo } = P, msel = useStore(s => s.v.msel), gCol = useStore(s => s.v.gCol);
  // P, not S: S changes in place, and P is new after every edit, S.tl's included.
  const L = useMemo(() => tlLayout(P.S, P.C, rows, W, LW, full, body), [P, rows, W, LW, full, body]), { list, lo, hi, ppd, z, T } = L;
  const rangeTxt = list.length ? `${mY(L.lo0)} to ${mY(L.hi0)}` : 'No dates yet';
  const props = { className: 'tl', style: { width: px(W) } as CSSProperties, onClick, onKeyDown: onKey, onPointerDown: tdStart };
  useLayoutEffect(() => { drawn.geo = L.open ? { lo, ppd, RH2: L.RH2, ids: L.ids } : null });
  if (!L.open) return <div {...props}><Head S={S} full={full} range={rangeTxt} open={false} /></div>;
  const X = (d: number) => (d - lo) * ppd, ax: ReactNode[] = [], gl: ReactNode[] = [];
  for (const [u, cls] of [[z.top, 'up'], [z.bot, 'lo']] as const) for (let n = uStart(lo, u); n < hi; n = uNext(n, u)) {
    const a = Math.max(n, lo), b = Math.min(uNext(n, u), hi), now = cls === 'lo' && T >= n && T < uNext(n, u);
    const txt = cls === 'up' ? (u === 'month' ? mYfit(n, (b - a) * ppd) : uLabel(n, u)) : uLabel(n, u);
    ax.push(<span key={cls + n} className={`tlu ${cls}${now ? ' now' : ''}`} style={{ left: px(X(a)), width: px((b - a) * ppd) }}>{txt}</span>);
    if (cls === 'lo') gl.push(<i key={'g' + n} className="tlg" style={{ left: px(X(n)) }}></i>);
  }
  if (z.bot === 'day') for (let n = lo; n < hi; n++) { const w = dObj(n).getUTCDay(); if (w === 0 || w === 6) gl.push(<i key={'w' + n} className="tlw" style={{ left: px(X(n)), width: px(ppd) }}></i>) }
  S.releases.forEach(r => { const d = dn(r.due); if (d !== null && d >= lo && d < hi) gl.push(<i key={'r' + r.id} data-tip={`${r.name} due ${fd(d)}`} className="tlr" role="img" aria-label={`${r.name} due ${fd(d)}`} style={{ left: px(X(d) + ppd / 2) }}></i>) });
  const tx = X(T) + ppd / 2;
  gl.push(<i key="t" data-tip={`Today, ${fd(T)}`} className="tlt" role="img" aria-label={`Today, ${fd(T)}`} style={{ left: px(tx - 1) }}></i>);
  const bars = list.map((n, i) => {
    const y = i * L.RH2;
    if (isHead(n)) return <Fragment key={n.id}>{(n.hid || []).map(m => <Marks key={m.id} C={C} n={m} y={y} X={X} ppd={ppd} />)}</Fragment>;
    return <Fragment key={n.id}>{n.type === 'task' ? <TaskBar C={C} n={n} y={y} X={X} ppd={ppd} T={T} ms={msel.includes(n.id)} out={oo.get(n.id)} /> : n.type === 'ms' || n.type === 'ext' ? <Marks C={C} n={n} y={y} X={X} ppd={ppd} /> : <Summary S={S} C={C} n={n} y={y} X={X} ppd={ppd} />}</Fragment>;
  });
  const car = (id: string, open: boolean, what: string) => <button type="button" className="car" data-gtog={id} aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${what}`}><Ico n={open ? 'chev-down' : 'chev-right'} /></button>;
  const lab = list.map(n => isHead(n) ? <div key={n.id} className="tlrow"><div className="tll tlsec" style={{ width: px(LW) }}>{car(n.id, !n.hid, SEC[n.type as keyof typeof SEC])}<span className="nm">{SEC[n.type as keyof typeof SEC]}</span></div></div>
    : <div key={n.id} className="tlrow"><div className={'tll ' + n.type + (msel.includes(n.id) ? ' msel' : '')} data-id={n.id} role="button" tabIndex={0} aria-label={rowLbl(C, n)} style={{ width: px(LW), paddingLeft: px(6 + (flat ? 0 : lvlOf(C, n)) * 14) }}>{full && (n.type === 'obj' || n.type === 'feat') ? car(n.id, !gCol.includes(n.id), `${C.lbl[n.id]} ${n.name || 'Untitled'}`) : null}<Fcs C={C} n={n} /><KindGlyph C={C} n={n} /><span className={'cd' + idk(C, n.id)}>{C.lbl[n.id]}</span><span className="nm">{n.name || 'Untitled'}</span>{oo.has(n.id) ? <OwnerOut tip={oo.get(n.id)!} /> : null}</div></div>);
  return <div {...props}>
    <Head S={S} full={full} range={rangeTxt} open />
    {list.length ? <div className="tlb" style={full || !body ? undefined : (body.max ? { maxHeight: px(L.tb) } : { height: px(L.tb) })}><div className="tli" style={{ width: px(LW + L.span) }}><div className="tla"><div className="tlc" style={{ width: px(LW) }}>Calendar</div><div className="tlx" style={{ width: px(L.span) }}>{ax}</div></div>{lab}<div className="tlp" style={{ left: px(LW), top: px(TLA_H), width: px(L.span), height: px(L.H2) }}>{gl}{bars}</div></div></div>
      : <p className="empty">Add start-by, due, started or done dates to tasks, or due dates to milestones and external items, to see them here.</p>}
    {full || !list.length ? null : rz}
  </div>;
}
