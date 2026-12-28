// The timeline (map.js renderTimeline): the Gantt view, and the map's pinned timeline. It owns everything inside its
// .tl root: the header buttons ([data-tl]), selecting a row or bar (click, Enter, Space) and dragging bar dates
// (drag.js tdMove/tdEnd, including drawing a bar for an undated task, and an objective's or feature's own Start and Due,
// which Arrow keys also step).
import { FOLLOWED_HINT } from '../../../shared/xref';
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent as RPointerEvent, ReactNode } from 'react';
import { days, dn, dObj, fd, fdPair, fr, LBL, uLabel, ZO } from '../model/core';
import { isoDay, MON, today } from '../../../shared/dates';
import { featsOf, held, heldUp, idk, isBlocked, lvlOf, tasksUnder, tlDates } from '../model/compute';
import { itemDateWhy, offBy, offTxt } from '../model/taskDates';
import { grpFlagT, grpLate, grpRisk, grpSay, grpSet, isGrp, setGrpDate } from '../model/grpDates';
import type { Computed, GrpDates, Item, Plan, Release, Row } from '../model/types';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { DEF_ST, stOf } from '../model/statuses';
import { canEdit, editView, mutate, setGCol, store, toast, toastClear } from '../state/store';
import { TLA_H } from '../state/sizes';
import { barSpan, isHead, markReach, taskBar, tlGeometry, tlItemDates, tlUnits, type TlBody } from '../model/timeline';
import { tlLines } from '../model/tlLines';
import { openItem } from './QuickEdit';
import { TimelineLines } from './TimelineLines';
import { pickMark } from './TimelinePick';
import { connecting, connectStart } from './tlConnect';
import { mselToggle } from './Bulk';
import { OwnerOut, Segmented } from '../ui/controls';
import { useRaidFlags } from '../state/raid';
import { RaidFlag } from './raidparts';
import { Ico } from '../ui/Icon';
import { Fcs, fcol, featDone, featLate, featRisk, KindGlyph, rowLbl } from './rowbits';
import { compared } from '../state/baseline';
import { XrefFlag } from './Xref';
import { SuggestDates } from './Schedule';
import { useRows, type RowList } from '../ui/useRows';
import { shownRows } from '../state/shownRows';
import { hsFit } from '../state/hscroll';

/** Set when the next draw should put today in the middle (a view opened, the scale changed). Whoever draws clears it. */
export const tl = { reset: true };
/** The drawn geometry the date drag reads; null while the timeline is collapsed. */
const drawn: { geo: { lo: number; ppd: number; RH2: number; ids: string[] } | null } = { geo: null };

const SEC = { msh: 'Milestones', exth: 'External items' } as const;
// Gantt swimlanes (#399): the plan's breakdown, or a lane of tasks per owner or team.
const LANES = [{ v: 'none', label: 'Breakdown', tip: 'Rows under their objectives and features' }, { v: 'owner', label: 'By owner', tip: 'A swimlane of tasks per owner' },
  { v: 'team', label: 'By team', tip: 'A swimlane of tasks per team (the Team field)' }] as const;

/** What the timeline will draw: rows, date range and sizes, without drawing it. body: the map's chosen box height. */
export const tlLayout = (S: Plan, C: Computed, rows: Row[], W: number, LW: number, full: boolean, body?: TlBody) => tlGeometry(S, C, rows, W, LW, full, TLA_H, body);

const mY = (n: number) => { const d = dObj(n); return MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear() };
// A month cutting into the range's start can be too narrow for "Oct 2026": it says "Oct '26", or nothing when narrower.
const mYfit = (n: number, w: number) => w >= 76 ? mY(n) : w >= 46 ? `${MON[dObj(n).getUTCMonth()]} '${String(dObj(n).getUTCFullYear()).slice(2)}` : '';
const tipD = (l: string, v: string | undefined) => v ? `${l} ${fd(dn(v)!)}` : '';
/** A task's dates for its bar's tooltip (#562), '' when it has none: "Target: Mar 2 → Mar 13 · Actual: started Mar 4
 * (+2 days), not done yet"; each actual date with how far it is off its target. */
function datesTip(sb: number | null, du: number | null, st: number | null, dd: number | null, done: boolean): string {
  if (sb === null && du === null && st === null && dd === null) return '';
  const at = (a: number, t: number | null) => { const o = offTxt(offBy(a, t)); return fd(a) + (o ? ` (${o})` : '') };
  const tg = sb !== null && du !== null ? fdPair(sb, du).join(' → ') : sb !== null ? `start ${fd(sb)}` : du !== null ? `end ${fd(du)}` : '';
  const ac = st !== null && dd !== null ? `${at(st, sb)} → ${at(dd, du)}` : st !== null ? `started ${at(st, sb)}, ${done ? 'done' : 'not done yet'}` : dd !== null ? `done ${at(dd, du)}` : done ? 'done' : 'not started';
  return (tg ? `Target: ${tg} · ` : '') + `Actual: ${ac}`;
}
const px = (n: number) => n + 'px';

// ---------------------------------------------------------------- date drag (drag.js td)
/** Which of an objective's or feature's own dates a drag or key changes: both (its bar) or the one it has (a lone marker). */
type GrpF = 'startBy' | 'due' | 'both';
interface Td { id: string; mode: string; el: HTMLElement; x0: number; s0: number; e0: number; dx: number; on: boolean; pid: number; l0: string; w0: string; grp?: GrpF }
let td: Td | null = null, noClick = false;
export const tdActive = () => td !== null || connecting();
/** Drops the click the browser sends as a drag ends; held: Esc ended it, so that click comes with the release still to come. */
function eatClick(held: boolean) {
  noClick = true;
  if (!held) { setTimeout(() => { noClick = false }, 0); return }
  // A new press first means that release was never seen here, and its click is a real one.
  const off = new AbortController(), o = { signal: off.signal, capture: true };
  window.addEventListener('pointerup', () => { off.abort(); setTimeout(() => { noClick = false }, 0) }, o);
  window.addEventListener('pointerdown', () => { off.abort(); noClick = false }, o);
}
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
  toast(td.grp ? grpTxt(c!, td.grp, s, en) : td.mode === 'd' ? `${c} due ${fd(s)}` : td.mode === 's' ? `${c} target start ${fd(s)} (target end ${fd(en)})` : td.mode === 'e' ? `${c} target end ${fd(en)} (target start ${fd(s)})` : `${c} target start ${fd(s)}, target end ${fd(en)}`);
}
/** An objective's or feature's new dates in words, for the drag's and the keys' toast. */
const grpTxt = (c: string, f: GrpF, s: number, en: number) => f === 'both' ? `${c} target start ${fd(s)}, target end ${fd(en)}` : `${c} ${f === 'due' ? 'target end' : 'target start'} ${fd(s)}`;
/** Sets an objective's or feature's own dates in one mutate() (one Undo step): Start s and Due en (s <= en) for both,
 * else the one it has to s. Both move in the order that keeps Due on or after Start at every step. A change a field
 * lock refuses (#421) leaves the lock's message as the only word (#629). */
function grpCommit(id: string, f: GrpF, s: number, en: number) {
  const C = store.get().plan.C, n = C.map[id]!, a = isoDay(s), b = isoDay(en);
  const done = mutate(() => {
    if (f !== 'both') { setGrpDate(n, f, a); return true }
    const order: ['startBy' | 'due', string][] = n.due && a > n.due ? [['due', b], ['startBy', a]] : [['startBy', a], ['due', b]];
    for (const [k, v] of order) setGrpDate(n, k, v);
    return true;
  });
  if (done) toast(grpTxt(C.lbl[id]!, f, s, en) + '.');
}
function undrag(t: Td) { if (t.mode === 'n') t.el.remove(); else { t.el.classList.remove('tdrag'); t.el.style.left = t.l0; t.el.style.width = t.w0 } }
/** Ends a date drag; cancel puts the bar back; held: with the button still down (Esc). */
function tdEnd(cancel: boolean, held = false) {
  if (!td) return; const t = td; td = null;
  if (!t.on) { if (t.mode === 'n') t.el.remove(); return }
  eatClick(held);
  const [s, en, D] = tdRange(t);
  undrag(t);
  if (cancel || (D === 0 && t.mode !== 'n')) { toastClear(); return }
  if (t.grp) { grpCommit(t.id, t.grp, s, en); return }
  barCommit(t.id, t.mode, s, en);
}
/** A task's, milestone's or external's new dates from a drag or a key: s and en for a bar moved or drawn, else the one `mode` changes. */
function barCommit(id: string, mode: string, s: number, en: number) {
  const C = store.get().plan.C, n = C.map[id]!, c = C.lbl[id];
  // An external's marker is its target end, which stays on or after its target start (#565), as its editor has it.
  const why = mode === 'd' ? itemDateWhy(n, 'due', isoDay(s), today()) : ''; if (why) { toast(why); return }
  // Refused by a field lock (#421): the lock's message stays, not the dates the drag showed (#629).
  if (!mutate(() => { if (mode === 'd') n.due = isoDay(s); else if (mode === 's') n.startBy = isoDay(s); else if (mode === 'e') n.due = isoDay(en); else { n.startBy = isoDay(s); n.due = isoDay(en) } return true })) return;
  toast(mode === 'd' ? `${c} due ${fd(s)}.` : mode === 's' ? `${c} target start ${fd(s)}.` : mode === 'e' ? `${c} target end ${fd(en)}.` : `${c} target start ${fd(s)}, target end ${fd(en)}.`);
}
/** The days a task's bar or a milestone's or external's marker stands on, to move it from; null when it has none or its
 * date follows another plan's. */
function barDates(n: Item): [number, number] | null {
  if (n.type !== 'task') { const d = dn(n.due); return d === null || n.xref ? null : [d, d] }
  const a = dn(n.startBy) ?? dn(n.startedOn) ?? dn(n.due), b = dn(n.due) ?? dn(n.startBy) ?? dn(n.doneOn);
  return a === null || b === null ? null : [Math.min(a, b), Math.max(a, b)];
}
let tdOn = false;
function tdWire() {
  if (tdOn) return; tdOn = true;
  window.addEventListener('pointermove', tdMove, { passive: false });
  window.addEventListener('pointerup', () => tdEnd(false));
  window.addEventListener('pointercancel', () => tdEnd(true));
  // Capture, like the map's drags: Esc cancels the drag before the page's Esc closes the drawer.
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && td) { e.preventDefault(); e.stopImmediatePropagation(); tdEnd(true, true) } }, { capture: true });
}
function tdStart(e: RPointerEvent) {
  if (e.button !== 0 || !drawn.geo || !canEdit(store.get())) return;
  const tg = e.target as HTMLElement, C = store.get().plan.C, h = tg.closest<HTMLElement>('[data-tdrag]'), k = tg.closest<HTMLElement>('[data-cn]'), kn = k && C.map[k.dataset.cn!];
  if (kn) { e.preventDefault(); connectStart(e, k, kn, eatClick); return }
  const at = (el: HTMLElement, o: Omit<Td, 'el' | 'x0' | 'dx' | 'on' | 'pid' | 'l0' | 'w0'>) => { tdWire(); td = { ...o, el, x0: e.clientX, dx: 0, on: false, pid: e.pointerId, l0: el.style.left, w0: el.style.width } };
  if (h) {
    const n = C.map[h.dataset.tdrag!]; if (!n) return;
    const g = C.gd[n.id];
    if (g && isGrp(n)) {
      if (g.sb !== null && g.due !== null) at(h, { id: n.id, mode: tg.closest<HTMLElement>('[data-h]')?.dataset.h || 'm', s0: Math.min(g.sb, g.due), e0: Math.max(g.sb, g.due), grp: 'both' });
      // Without dates of its own the bar is its tasks' span (#594): dragged, it sets both from there.
      else if (!grpSet(g)) { const ds = tlDates(C, n); if (ds.length) at(h, { id: n.id, mode: tg.closest<HTMLElement>('[data-h]')?.dataset.h || 'm', s0: Math.min(...ds), e0: Math.max(...ds), grp: 'both' }) }
      else { const d0 = g.due ?? g.sb; if (d0 !== null) at(h, { id: n.id, mode: 'd', s0: d0, e0: d0, grp: g.due !== null ? 'due' : 'startBy' }) }
      return;
    }
    const r = barDates(n); if (!r) return;
    at(h, { id: n.id, mode: n.type === 'task' ? tg.closest<HTMLElement>('[data-h]')?.dataset.h || 'm' : 'd', s0: r[0], e0: r[1] });
    return;
  }
  const p = tg.closest<HTMLElement>('.tlp'); if (!p || tg.closest('.sg,.tsum,.tln,.tko,.gcaps')) return;
  const g = drawn.geo, r = p.getBoundingClientRect(), i = Math.floor((e.clientY - r.top) / g.RH2), n = C.map[g.ids[i]!];
  if (!n || n.type !== 'task' && !isGrp(n) || n.startBy || n.due || isGrp(n) && tlDates(C, n).length) return;
  const d0 = g.lo + Math.floor((e.clientX - r.left) / g.ppd), el = document.createElement('div');
  el.className = 'tk draw'; el.style.cssText = `left:${(d0 - g.lo) * g.ppd}px;width:${Math.max(6, g.ppd)}px;top:${i * g.RH2 + 3}px`; p.appendChild(el);
  at(el, { id: n.id, mode: 'n', s0: d0, e0: d0, ...(isGrp(n) ? { grp: 'both' as const } : {}) });
}

// ---------------------------------------------------------------- clicks and keys (handlers.js)
function onClick(e: MouseEvent) {
  const tg = e.target as HTMLElement;
  if (noClick) { noClick = false; return }
  if (tg.closest('a[href]')) return;
  const g = tg.closest<HTMLElement>('[data-gtog]');
  if (g) { e.stopPropagation(); const id = g.dataset.gtog!, c = store.get().v.gCol; setGCol(c.includes(id) ? c.filter(x => x !== id) : [...c, id]); return }
  const b = tg.closest<HTMLElement>('[data-tl]');
  if (b) { const a = b.dataset.tl!; editView(S => { if (a === 'toggle') { S.tl.open = !S.tl.open; tl.reset = true } else if (a === 'only') S.tl.only = !S.tl.only; else if (a.startsWith('l-')) { if (a === 'l-none') delete S.tl.lanes; else S.tl.lanes = a === 'l-team' ? 'team' : 'owner' } else { S.tl.zoom = a.slice(2); tl.reset = true } }); return }
  const el = tg.closest<HTMLElement>('[data-id]');
  if (el) { e.stopPropagation(); if (e.shiftKey) mselToggle(el.dataset.id!); else if (isMark(el) && !e.metaKey && !e.ctrlKey) pickMark(el.dataset.id!); else openItem(el.dataset.id!, { full: e.metaKey || e.ctrlKey, el, toggle: true }) }
}
/** A milestone's or external's marker: a click opens its task picker (#564), not its fields. */
const isMark = (el: HTMLElement) => el.matches('.tmk') && store.get().plan.C.isP(el.dataset.id!);
/** Arrow Left and Right on a bar or marker, as a drag does: its dates a day earlier or later (Shift: a week); with Alt
 * only a bar's end, never before its start. */
function dateKey(e: KeyboardEvent, el: HTMLElement): boolean {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.ctrlKey || e.metaKey || !el.matches('[data-tdrag]')) return false;
  const st = store.get(), id = el.dataset.id!, n = st.plan.C.map[id], g = st.plan.C.gd[id]; if (!n || !canEdit(st)) return false;
  const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 7 : 1), end = e.altKey;
  if (isGrp(n)) {
    if (!g || !grpSet(g)) return false;
    if (g.sb !== null && g.due !== null) { const a = Math.min(g.sb, g.due), b = Math.max(g.sb, g.due), to = end ? Math.max(a, b + d) : b + d; if (to !== b) grpCommit(id, 'both', end ? a : a + d, to) }
    else if (!end) { const v = (g.due ?? g.sb)! + d; grpCommit(id, g.due !== null ? 'due' : 'startBy', v, v) }
    return true;
  }
  const r = barDates(n); if (!r) return false;
  if (n.type !== 'task') { if (!end) barCommit(id, 'd', r[0] + d, r[0] + d) }
  else if (end) { const to = Math.max(r[0], r[1] + d); if (to !== r[1]) barCommit(id, 'e', r[0], to) }
  else barCommit(id, 'm', r[0] + d, r[1] + d);
  return true;
}
function onKey(e: KeyboardEvent) {
  const el = (e.target as HTMLElement).closest<HTMLElement>('.tll,.tk,.tko,.tmk,.tsum'); if (!el || e.target !== el) return;
  if (dateKey(e, el)) { e.preventDefault(); e.stopPropagation(); return }
  if (!(e.key === 'Enter' || e.key === ' ')) return;
  e.preventDefault(); e.stopPropagation();
  if (isMark(el) && !e.shiftKey) { pickMark(el.dataset.id!); return }
  openItem(el.dataset.id!, { full: e.shiftKey, el, key: true });
}

// ---------------------------------------------------------------- drawing
function Head({ S, full, range, open }: { S: Plan; full: boolean; range: string; open: boolean }) {
  const t = S.tl;
  return <div className={full ? 'tlh full' : 'tlh'}>
    {full ? null : <button className="car" data-tl="toggle" aria-expanded={t.open} aria-label={`${t.open ? 'Collapse' : 'Expand'} timeline`} data-tip={t.open ? 'Collapse the timeline' : 'Expand the timeline'}><Ico n={t.open ? 'chev-down' : 'chev-right'} /></button>}
    <b>{full ? 'Gantt' : 'Timeline'}</b><span className="muted">{range}</span>
    {open ? <><span className="tlsp"></span><Segmented aria-label="Timeline scale" attr="data-tl" data={k => 'z-' + k} value={t.zoom} choices={Object.entries(ZO).map(([k, o]) => ({ v: k, label: o.label }))} /><button className="btn sm" data-tl="only" aria-pressed={t.only}>Dated<span className="tl-w">{' items only'}</span></button>
      {full ? <Segmented aria-label="Swimlanes" id="tl-lanes" attr="data-tl" data={k => 'l-' + k} value={t.lanes ?? 'none'} choices={LANES} /> : null}{full ? <SuggestDates /> : null}</> : null}
  </div>;
}

/** The handle a line is dragged from (#564), shown while its bar or external is pointed at. */
const Grip = ({ id, tip, up }: { id: string; tip: string; up?: boolean }) => <i className={'tlgrip' + (up ? ' up' : '')} data-cn={id} data-tip={tip}></i>;
function TaskBar({ C, n, y, X, ppd, T, ms, out, edit }: { edit: boolean; C: Computed; n: Item; y: number; X: (d: number) => number; ppd: number; T: number; ms: boolean; out?: string }) {
  const f = C.df[n.id] || {}, L = useStore(s => s.plan.S.statuses) ?? DEF_ST;
  const sb = dn(n.startBy), du = dn(n.due), st = dn(n.startedOn), dd = dn(n.doneOn), done = n.status === 'done', { s0, e0, segs } = taskBar(n, T);
  const what = stOf(L, n).name, dt = datesTip(sb, du, st, dd, done);
  const tip = `${C.lbl[n.id]} ${n.name}. ${what}` + (heldUp(C, n) ? held(C, n.id) ? '. Held up by blocked work' : '. Held up by its external blocker' : '') + (dt ? '. ' + dt : '') + (f.od ? `. ${days(f.od)} past its target end` : '') + (f.ls ? `. Should have started ${days(f.ls)} ago` : '') + (out ? `. Owner out: ${out}` : '');
  const seg = (base: number) => segs.map(([a, b, c]) => <i key={a + c} className={'sg ' + c} style={{ left: px(X(a) - base), width: px(Math.max(4, (b - a + 1) * ppd)) }}></i>);
  if (s0 !== null) return <div data-tip={tip} className={'tk' + (isBlocked(n) ? ' blk' : heldUp(C, n) ? ' chain' : '') + (ms ? ' msel' : '')} data-id={n.id} data-tdrag={n.id} role="button" tabIndex={0} aria-label={tip} style={{ left: px(X(s0)), width: px(Math.max(6, (e0! - s0 + 1) * ppd)), top: px(y + 6) }}>{seg(X(s0))}<i className="th l" data-h="s"></i><i className="th r" data-h="e"></i>{edit ? <Grip id={n.id} tip="Drag onto a milestone that needs this task" /> : null}</div>;
  const sp = barSpan(n, T); if (!sp) return null;
  return <div data-tip={tip} className="tko" data-id={n.id} role="button" tabIndex={0} aria-label={tip} style={{ left: px(X(sp.a)), width: px(Math.max(4, (sp.b - sp.a + 1) * ppd)), top: px(y + 6) }}>{seg(X(sp.a))}{edit ? <Grip id={n.id} tip="Drag onto a milestone that needs this task" /> : null}</div>;
}

/** The days an item's marks stand on: due, and an external item's delivery. */
const markDays = (n: Item): [due: number | null, delivered: number | null] => [dn(n.due), n.type === 'ext' && n.status === 'delivered' ? dn(n.doneOn) : null];
const isDay = (d: number | null) => d !== null;

/** row: the days of every mark on this row, its own included; last: the bottom row, where there's no room under it. */
function Marks({ C, n, y, X, ppd, row, edit, last }: { edit: boolean; last: boolean; C: Computed; n: Item; y: number; X: (d: number) => number; ppd: number; row: readonly number[] }) {
  const f = C.df[n.id] || {}, [d, dd] = markDays(n), cls = n.type === 'ms' ? 'dia' : 'xq';
  const tip = `${C.lbl[n.id]} ${n.name}. ${LBL[C.eff[n.id]!]}. ${[tipD('Due', n.due), tipD('delivered', dd !== null ? n.doneOn : '')].filter(Boolean).join(', ')}${f.od ? `. ${days(f.od)} past due` : ''}`;
  // On the marker its lines leave: the delivered one once there is one.
  const grip = edit && n.type === 'ext' && !n.xref ? <Grip id={n.id} tip="Drag onto a task held up until this is delivered" up={last} /> : null, pick = n.type === 'ms' ? 'Click to choose the tasks it requires' : 'Click to choose the tasks it holds up';
  const at = (day: number) => { const { l, r } = markReach(day, row, ppd); return { left: px(X(day) + ppd / 2 - 8), top: px(y + 7), '--hit-l': l === undefined ? undefined : px(l), '--hit-r': r === undefined ? undefined : px(r) } as CSSProperties };
  return <>
    {d !== null && dd !== null && d !== dd ? <i className="tln" style={{ left: px(X(Math.min(d, dd)) + ppd / 2), width: px(Math.abs(dd - d) * ppd), top: px(y + 14) }}></i> : null}
    {d !== null ? <span data-tip={n.xref ? `${tip}. ${FOLLOWED_HINT}` : edit ? `${tip}. ${pick}. Drag to change the date` : tip} className={'tmk' + (f.od ? ' od' : '')} data-id={n.id} data-tdrag={n.id} role="button" tabIndex={0} aria-label={tip} style={at(d)}><span className={`${cls} ${dd !== null ? '' : C.eff[n.id]}`}></span>{dd === null ? grip : null}</span> : null}
    {dd !== null ? <span data-tip={edit ? `${tip}. ${pick}` : tip} className="tmk" data-id={n.id} role="button" tabIndex={0} aria-label={tip} style={at(dd)}><span className={`${cls} delivered`}></span>{grip}</span> : null}
  </>;
}

function Summary({ S, C, n, y, X, ppd }: { S: Plan; C: Computed; n: Item; y: number; X: (d: number) => number; ppd: number }) {
  const ds = tlDates(C, n), gd = C.gd[n.id], own = grpSet(gd); if (!ds.length && !own) return null;
  const a = Math.min(...ds), b = Math.max(...ds), ob = n.type === 'obj', ts = tasksUnder(C, n), x = X(a), wd = Math.max(6, (b - a + 1) * ppd);
  const relPast = (f: Item): Release | null => { const rr = S.releases.find(r => r.id === f.rel), rd = rr ? dn(rr.due) : null, e = Math.max(...tlDates(C, f), -1e9); return rd !== null && e > rd ? rr! : null };
  // past: for an objective, how many of its features end after their release is due; for a feature, that release.
  let past: number | Release | null, nd: number, tot: number, late: number, risk: number, unit: string;
  if (ob) { const fs = featsOf(C, n).filter(f => tasksUnder(C, f).length); unit = fs.length === 1 ? 'feature' : 'features'; tot = fs.length; nd = fs.filter(f => featDone(C, f)).length; late = fs.filter(f => featLate(C, f)).length; risk = fs.filter(f => featRisk(C, f)).length; past = fs.filter(relPast).length }
  else { unit = ts.length === 1 ? 'task' : 'tasks'; tot = ts.length; nd = ts.filter(t => t.status === 'done').length; late = ts.filter(t => C.df[t.id]?.od || C.df[t.id]?.ls).length; risk = ts.filter(t => C.df[t.id]?.rk && !C.df[t.id]?.od).length; past = relPast(n) }
  const pct = tot ? Math.round(nd / tot * 100) : 0, cd = C.lbl[n.id], fc = ob ? null : fcol(C, n), done = `${cd} ${n.name}: ${nd} of ${tot} ${unit} done (${pct}%)`;
  // An objective or feature with no task drawn yet has only its own dates (own).
  const label = <><b>{tot ? `${nd} of ${tot} ${unit} done` : `No ${unit}`}</b>{ds.length ? ` · ${fr(a, b)}` : ''}
    {late ? <>{' · '}<span className="ltc">{`${late}${ob ? (late === 1 ? ' feature' : ' features') + ' with late work' : ' late'}`}</span></> : null}
    {risk ? <>{' · '}<span className="ltc">{`${risk}${ob ? (risk === 1 ? ' feature' : ' features') : ''} at risk`}</span></> : null}
    {past ? <>{' · '}<span className="ltc">{typeof past === 'number' ? `${past} ${past === 1 ? 'feature ends' : 'features end'} after release due` : `ends after ${past.name} due ${fd(dn(past.due)!)}`}</span></> : null}</>;
  const bar = (left: number, width: number, cls: string, tip: string, drag: boolean) => <div data-tip={tip} className={`tsum ${n.type}${cls}`} data-id={n.id} data-tdrag={drag ? n.id : undefined} role="button" aria-label={tip} tabIndex={0} style={{ left: px(left), width: px(width), top: px(y + (ob ? 8 : 10)) }}>
    <span className="hit"></span><i style={{ width: pct + '%' }}></i>{fc ? <b className="cap" style={{ background: fc }}></b> : null}{drag ? <><span className="th l" data-h="s"></span><span className="th r" data-h="e"></span></> : null}</div>;
  if (own) return <OwnSummary C={C} n={n} g={gd!} y={y} X={X} ppd={ppd} lateIn={!!(late || past)} label={label} tip={done} bar={bar} />;
  return <>
    {bar(x, wd, late || past ? ' late' : '', `${done}, ${fdPair(a, b).join(' – ')} by its tasks. Drag to set its own target start and end`, true)}
    <span className="tsl" style={{ left: px(x + wd + 10), top: px(y + 6) }}>{label}</span>
  </>;
}

/** An objective or feature with a Start or Due of its own (#557): that Start to Due as its bar (resized by its ends,
 * moved by its middle), or a lone marker for the one date it has, over a lighter band where its tasks run (from-to).
 * lateIn: late or past its release by its tasks, as the undated bar shows. */
function OwnSummary({ C, n, g, y, X, ppd, lateIn, label, tip, bar }: { C: Computed; n: Item; g: GrpDates; y: number; X: (d: number) => number; ppd: number; lateIn: boolean; label: ReactNode; tip: string;
  bar: (left: number, width: number, cls: string, tip: string, drag: boolean) => ReactNode }) {
  const flag = grpFlagT(C, g), st = lateIn || grpLate(g) ? ' late' : grpRisk(g) ? ' risk' : '', say = `${tip}. ${grpSay(g)}${flag ? '. ' + flag : ''}`;
  const one = g.due ?? g.sb!, [s0, e0] = g.sb !== null && g.due !== null ? [Math.min(g.sb, g.due), Math.max(g.sb, g.due)] : [one, one];
  const f0 = g.from ?? g.to, f1 = g.to ?? g.from, band = f0 !== null && f1 !== null ? [Math.min(f0, f1), Math.max(f0, f1)] as const : null;
  const both = g.sb !== null && g.due !== null, w = Math.max(6, (e0 - s0 + 1) * ppd), right = Math.max(both ? X(s0) + w : X(s0) + ppd / 2 + 7, band ? X(band[1] + 1) : 0);
  return <>
    {band ? <i className="tsband" style={{ left: px(X(band[0])), width: px(Math.max(4, (band[1] - band[0] + 1) * ppd)), top: px(y + 6) }}></i> : null}
    {both ? bar(X(s0), w, st, say, true)
      : <span data-tip={say} className={`tmk tgm${st}`} data-id={n.id} data-tdrag={n.id} role="button" aria-label={say} tabIndex={0} style={{ left: px(X(s0) + ppd / 2 - 7), top: px(y + 5) }}><span className={g.due !== null ? 'gdue' : 'gsta'}></span></span>}
    <span className="tsl" style={{ left: px(right + 10), top: px(y + 6) }}>{label}{flag ? <>{' · '}<span className="ltc">{flag.split(':')[0]}</span></> : null}</span>
  </>;
}

/** The timeline box. full: the Gantt (its own row collapse, no box collapse, as tall as its rows); flat: the map's Priority rows (labels at the
 *  left edge). body and rz are the map's: its box height and resize handle. */
export function Timeline({ rows, W, LW, full, flat, body, rz }: { rows: Row[]; W: number; LW: number; full: boolean; flat?: boolean; body?: TlBody; rz?: ReactNode }) {
  const P = usePlan(), { S, C, oo } = P, msel = useStore(s => s.v.msel), gCol = useStore(s => s.v.gCol), rf = useRaidFlags(), edit = useCanEdit(), xr = useStore(s => s.cur?.xrefs);
  const spans = compared.use()?.spans;
  // P, not S: S changes in place, and P is new after every edit, S.tl's included.
  const L = useMemo(() => tlLayout(P.S, P.C, rows, W, LW, full, body), [P, rows, W, LW, full, body]), { list, lo, hi, ppd, z, T } = L;
  const N = useMemo(() => L.open ? tlLines(P.C, L) : null, [P, L]);
  const rangeTxt = list.length ? `${mY(L.lo0)} – ${mY(L.hi0)}` : 'No dates yet';
  const props = { className: 'tl', style: { width: px(W) } as CSSProperties, onClick, onKeyDown: onKey, onPointerDown: tdStart };
  useLayoutEffect(() => { drawn.geo = L.open ? { lo, ppd, RH2: L.RH2, ids: L.ids } : null });
  // The Gantt's rows near the window when there are many; the map's timeline scrolls in a box of its own and draws them all.
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), sel = useStore(s => s.v.sel);
  // Tab goes down the labels, then along the bars.
  const rl = useMemo((): RowList => ({ ids: L.ids, kind: () => 'row', stops: [() => true, i => { const n = L.list[i]!; return isHead(n) ? !!n.hid?.length : tlItemDates(P.C, n).length > 0 }] }), [L, P]);
  const { on, parts, measure, shown } = useRows(rl, box, { root: inner, all: full && L.open ? list.length : 0, pins: [sel ?? undefined], guess: () => L.RH2 });
  useLayoutEffect(() => { if (!full) return; shownRows.gantt = shown; return () => { delete shownRows.gantt } }, [full, shown]);
  // Rows drawn while the Gantt is scrolled sideways: their pinned labels follow.
  useLayoutEffect(() => { if (on) hsFit('gantt') });
  if (!L.open) return <div {...props}><Head S={S} full={full} range={rangeTxt} open={false} /></div>;
  const X = (d: number) => (d - lo) * ppd, ax: ReactNode[] = [], gl: ReactNode[] = [];
  for (const { u, cls, n, a, b, now } of tlUnits(L)) {
    const txt = cls === 'up' ? (u === 'month' ? mYfit(n, (b - a) * ppd) : uLabel(n, u)) : uLabel(n, u);
    ax.push(<span key={cls + n} className={`tlu ${cls}${now ? ' now' : ''}`} style={{ left: px(X(a)), width: px((b - a) * ppd) }}>{txt}</span>);
    if (cls === 'lo') gl.push(<i key={'g' + n} className="tlg" style={{ left: px(X(n)) }}></i>);
  }
  if (z.bot === 'day') for (let n = lo; n < hi; n++) { const w = dObj(n).getUTCDay(); if (w === 0 || w === 6) gl.push(<i key={'w' + n} className="tlw" style={{ left: px(X(n)), width: px(ppd) }}></i>) }
  S.releases.forEach(r => { const d = dn(r.due); if (d !== null && d >= lo && d < hi) gl.push(<i key={'r' + r.id} data-tip={`${r.name} due ${fd(d)}`} className="tlr" role="img" aria-label={`${r.name} due ${fd(d)}`} style={{ left: px(X(d) + ppd / 2) }}></i>) });
  const tx = X(T) + ppd / 2;
  gl.push(<i key="t" data-tip={`Today, ${fd(T)}`} className="tlt" role="img" aria-label={`Today, ${fd(T)}`} style={{ left: px(tx - 1) }}></i>);
  // Baseline compare (#335), on the Gantt only: a thin bar under each row at the dates it had in the baseline.
  const cmp = full ? spans : undefined;
  const baseBar = (n: Item, y: number) => { const s = cmp?.[n.id]; if (!s) return null; const tip = `Baseline: ${s[0] === s[1] ? fd(s[0]) : fr(s[0], s[1])}`; return <i className="tbase" data-tip={tip} role="img" aria-label={`${C.lbl[n.id]} ${tip}`} style={{ left: px(X(s[0])), width: px(Math.max(4, (s[1] - s[0] + 1) * ppd)), top: px(y + L.RH2 - 6) }}></i> };
  const bars = parts.map(p => {
    if ('gap' in p) return null;
    const i = p.row, n = list[i]!, y = i * L.RH2;
    if (isHead(n)) { const hid = n.hid || [], row = hid.flatMap(markDays).filter(isDay); return <div key={n.id} data-index={i}>{hid.map(m => <Marks key={m.id} C={C} n={m} y={y} X={X} ppd={ppd} row={row} edit={edit} last={i === list.length - 1} />)}</div> }
    return <div key={n.id} data-index={i}>{baseBar(n, y)}{n.type === 'task' ? <TaskBar C={C} n={n} y={y} X={X} ppd={ppd} T={T} ms={msel.includes(n.id)} out={oo.get(n.id)} edit={edit} /> : n.type === 'ms' || n.type === 'ext' ? <Marks C={C} n={n} y={y} X={X} ppd={ppd} row={markDays(n).filter(isDay)} edit={edit} last={i === list.length - 1} /> : <Summary S={S} C={C} n={n} y={y} X={X} ppd={ppd} />}</div>;
  });
  const car = (id: string, open: boolean, what: string) => <button type="button" className="car" data-gtog={id} aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${what}`} data-tip={open ? 'Collapse' : 'Expand'}><Ico n={open ? 'chev-down' : 'chev-right'} /></button>;
  const row = (i: number) => ({ className: 'tlrow', 'data-index': i, ref: measure });
  const lab = parts.map(p => { if ('gap' in p) return <div key={p.k} aria-hidden="true" style={{ height: px(p.gap) }}></div>; const i = p.row, n = list[i]!; return n.type === 'lane' ? <div key={n.id} {...row(i)}><div className="tll tlsec tllane" style={{ width: px(LW) }}><Ico n={S.tl.lanes === 'team' ? 'users' : 'user'} /><span className="nm">{n.name}</span></div></div>
    : isHead(n) ? <div key={n.id} {...row(i)}><div className="tll tlsec" style={{ width: px(LW) }}>{car(n.id, !n.hid, SEC[n.type as keyof typeof SEC])}<span className="nm">{SEC[n.type as keyof typeof SEC]}</span></div></div>
    : <div key={n.id} {...row(i)}><div className={'tll ' + n.type + (msel.includes(n.id) ? ' msel' : '')} data-id={n.id} role="group" aria-roledescription="item row" aria-describedby="row-hint" tabIndex={0} aria-label={rowLbl(C, n, xr?.[n.id]?.state === 'unavailable')} style={{ width: px(LW), paddingLeft: px(6 + (flat ? 0 : lvlOf(C, n)) * 14) }}>{full && (n.type === 'obj' || n.type === 'feat') ? car(n.id, !gCol.includes(n.id), `${C.lbl[n.id]} ${n.name || 'Untitled'}`) : null}<Fcs C={C} n={n} /><KindGlyph C={C} n={n} /><span className={'cd' + idk(C, n.id)}>{C.lbl[n.id]}</span><span className="nm">{n.name || 'Untitled'}</span>{n.xref ? <XrefFlag id={n.id} /> : null}<RaidFlag f={rf.get(n.id)} />{oo.has(n.id) ? <OwnerOut tip={oo.get(n.id)!} /> : null}</div></div> });
  return <div {...props}>
    <Head S={S} full={full} range={rangeTxt} open />
    {list.length ? <div className="tlb" style={full || !body ? undefined : (body.max ? { maxHeight: px(L.tb) } : { height: px(L.tb) })}><div className="tli" ref={inner} style={{ width: px(LW + L.span) }}><div className="tla"><div className="tlc" style={{ width: px(LW) }}>Calendar</div><div className="tlx" style={{ width: px(L.span) }}>{ax}</div></div><div ref={box} className={on ? 'win' : undefined}>{lab}</div><div className="tlp" style={{ left: px(LW), top: px(TLA_H), width: px(L.span), height: px(L.H2) }}>{gl}{N ? <TimelineLines N={N} W={L.span} H={L.H2} /> : null}{bars}</div></div></div>
      : <p className="empty">Add target or actual start and end dates to tasks, or due dates to milestones and external items, to see them here.</p>}
    {full || !list.length ? null : rz}
  </div>;
}
