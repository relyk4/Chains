// The dependency map's drawing (map.js renderBoard): step headers, the timeline and Releases row in the sticky header,
// the Work breakdown rows, bars, markers, link lines and tags. mapStage() routes the links and places their tags;
// layoutMap() returns the #grid content and the geometry (geo) the drags and hovers read. Pure apart from what it's
// given; the component measures.
import type { CSSProperties, ReactNode } from 'react';
import { checkTxt, days, dn, fd, LBL, lagTxt, nzSig, pl, RST, tag, tkKey, TYPES, type RaidFlagInfo } from '../model/core';
import { extProgress, featsOf, focusSet, held, heldSay, heldUp, idk, inTop, itemState, lateHeld, linkState, lvlOf, msProgress, placedIn, rkTxt, rowsVisible, sayLink, selChain, stepsShown, tasksUnder, stateSay, whyHidden } from '../model/compute';
import { fanOut, laneOut, poly, route, tagAt, type Port, type Pt, type Route, type RouteTask } from '../model/links';
import { PtGrid } from '../model/ptgrid';
import type { Computed, Item, Link, Nudge, Plan, RelStat, Row, ViewCtx } from '../model/types';
import { gateTxt } from '../model/items';
import { grpFlagT, grpLate, grpRisk, grpSay, grpSet } from '../model/grpDates';
import { viaPairs, type Via } from '../model/via';
import { kl } from '../state/platform';
import type { ViewState } from '../state/store';

import { lbMax, LBMIN, LBNARROW, lbWidth, stClamp, stMin, tlBody, tlMax, TLMIN, type Sizes } from '../state/sizes';
import { LateFlag, OwnerOut } from '../ui/controls';
import { RaidFlag } from './raidparts';
import { Ico } from '../ui/Icon';
import { fcol, Fcs, featDone, KindGlyph, rowLbl, Tk } from './rowbits';
import type { XrefInfo } from '../state/api';
import { BrokenFlag } from './Xref';
import { relLeft, relLeftShort } from '../state/releases';
import { Timeline, tlLayout } from './Timeline';
import type { Comparison } from '../model/compare';
import { cmpLayer } from './mapCompare';

/** Layout options for an item's own map (#754): only these rows and steps, with no Work breakdown column, timeline or
 * Releases row, no link tags or saved nudges, markers named beside themselves, and each line told in words. Without them (null) the map
 * is the plan's. */
export interface MapOnly { rows: Item[]; steps: number[] }

/** The view fields link routing and tag placement read: MapView memoizes mapStage() on them. ro only words a line's tip. */
export type LinkV = Pick<ViewState, 'sel' | 'selRel' | 'focus' | 'flt' | 'prioRows' | 'linesOn' | 'tagsOn' | 'mapZ'> & Pick<ViewCtx, 'who'> & { ro?: boolean };
/** The view fields that only restyle the map: layoutMap() reads them on top of a stage. */
/** What only restyles or labels rows, so never reroutes: critOn, msel, the RAID flags (#328), the follow links (#621)
 * and ro, a plan you can only view: no add buttons, grips or drag tips (#631). */
type StyleV = Pick<ViewState, 'critOn' | 'msel'> & { rf: ReadonlyMap<string, RaidFlagInfo>; xr?: Record<string, XrefInfo>; ro?: boolean };
type MapV = LinkV & StyleV;

interface PtGeo { l: number; r: number; y: number; h: number; row: number }
export interface GeoLine { l: Link; n: Item; draw: (nz?: Nudge) => [Route, string, Pt[]]; R: Route; tg: ((p: Pt[]) => [number, number]) | null; th: (() => HTMLElement) | null; i: number }
export interface Geo {
  W: number; LW: number; LW0: number; X0: number; CW: number; CW0: number; w0: number[]; ex: number[]; cu: (x: number) => number; cx: (u: number) => number;
  H: number; N: number; HH: number; vs: number[]; RH: number; pt: Record<string, PtGeo>; lines: GeoLine[]; TB: number; TBH: number; tx: number; gw: number; ids: readonly string[];
}
/** t: the index of its route in the stage's RT (lines between the same rows, steps and type share one). */
interface MapLine { l: Link; n: Item; m: Item; r: number; vis: boolean; t: number; draw?: GeoLine['draw']; R?: Route; pa?: string; pts?: Pt[] }
/** A link with one end hidden by the sprint filter (#552), drawn as a stub from the shown end (id) to a ghost of the
 * other (o) on id's row; out: o waits on id. */
interface GhostEnd { id: string; o: string; l: Link; out: boolean }
/** The ghosts on one side of a row: a stub from sx to x, where the first ghost starts. */
interface GhostRow { row: number; side: 'L' | 'R'; sx: number; x: number; ends: GhostEnd[] }
/** A via line (#552): t its route in the stage's RT, as MapLine's. */
interface ViaLine extends Via { t: number; pa?: string; pts?: Pt[] }
/** At most this many ghosts on one side of a row, or hidden items named in a via's tip; a "+N" after them counts the
 * rest. */
const GHOSTS = 3;
/** Links left undrawn because an end is inside a collapsed row (#240), by that row's index: link key → the other end's label. */
type HidLinks = Record<number, { out: Map<string, string>; in: Map<string, string> }>;

/** core.js sepHandle: a resize edge, a focusable separator when it has a value. */
function Sep({ cls, o, tip, a, ...extra }: { cls: string; o: 'v' | 'h'; tip: string; a?: { label: string; min?: number; max?: number; now: number } | false; style?: CSSProperties; 'data-ci'?: number }) {
  const aria = a ? { role: 'separator', tabIndex: 0, 'aria-orientation': o === 'v' ? 'vertical' : 'horizontal', 'aria-label': a.label, 'aria-valuemin': a.min, 'aria-valuemax': a.max, 'aria-valuenow': a.now } as const : { 'aria-hidden': true } as const;
  return <div data-tip={tip} className={`${cls} sep sep-${o}`} {...aria} {...extra}></div>;
}
const MK = ['FS', 'SS', 'FF', 'SF', 'bk', 'ok', 'ovd', 'via'];
/** core.js DEFS: the arrowheads, a plain and a chain (c) one per link type and state. */
const Defs = () => <defs>{MK.flatMap(c => [
  <marker key={c} id={'m' + c} viewBox="0 0 8 8" refX="8" refY="4" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path className={'ah ' + c} d="M0,0L8,4L0,8z" /></marker>,
  <marker key={c + 'c'} id={'m' + c + 'c'} viewBox="0 0 8 8" refX="5" refY="4" markerWidth="13" markerHeight="13" markerUnits="userSpaceOnUse" orient="auto"><path className={'ah ' + c} d="M0,0L8,4L0,8z" /></marker>])}</defs>;

/** Left padding of a Work breakdown row at outline level lvl. The first 14px hold the reorder grip. */
export const rowPad = (lvl: number, W: number, zf: number) => (14 + lvl * (W < 600 ? 10 : 18)) * zf;
/** A collapsible section row (Milestones, External dependencies, Releases): tog is its TOGK key. */
function SecRow({ tog, cls, open, name, meta, style, extra, tip }: { tog: string; cls: string; open: boolean; name: string; meta: string; style: CSSProperties; extra?: ReactNode; tip?: string }) {
  return <div data-tip={tip} className={`lr ${cls}`} data-tog={tog} role="button" tabIndex={0} aria-expanded={open} style={style}><span className="car" aria-hidden="true"><Ico n={open ? 'chev-down' : 'chev-right'} /></span><span className="nm">{name}</span><span className="ow">{meta}</span>{extra}</div>;
}
const lbHtml = (w: number, W: number, kb: boolean) => <Sep cls="lbw" o="v" tip="Drag to resize the Work breakdown column. Double-click to reset it" a={kb && { label: 'Work breakdown column width', min: LBMIN, max: Math.max(w, lbMax(W)), now: w }} />;

const latePill = (C: Computed, id: string) => {
  const f = C.df[id]; if (!f || !(f.od || f.ls || f.rk)) return null;
  return <LateFlag od={f.od} ls={f.ls} rk={f.rk} tips={{ od: `Overdue by ${days(f.od || 0)}`, ls: `Its step started ${days(f.ls || 0)} ago, but it hasn't started yet`, rk: f.rk ? (f.their ? 'The external team says this is at risk' : rkTxt(C, f)) : undefined }} />;
};
/** One quiet meta per Work breakdown row: a date flag if there is one, else the owner, a milestone's note or an
 * external's state; a broken follow link (#621) before all. */
const lrMeta = (C: Computed, it: Item, ef: string, brk: boolean) => {
  if (brk) return <BrokenFlag />;
  const lp = it.type === 'ext' && !C.df[it.id]?.od && C.df[it.id]?.their ? null : latePill(C, it.id); if (lp && it.type !== 'obj' && it.type !== 'feat') return lp;
  const t = it.type === 'ext' ? LBL[ef] : it.type === 'ms' ? it.target : it.owner; return t ? <span className="ow">{t}</span> : null;
};
const dateTip = (C: Computed, id: string) => { const f = C.df[id] || {}; return (f.od ? `. Overdue ${days(f.od)}` : '') + (f.ls ? `. Late start ${days(f.ls)}` : '') + (f.rk && !f.their ? `. At risk: ${rkTxt(C, f)}` : '') };
const objCount = (C: Computed, o: Item) => { const fs = featsOf(C, o); return { n: fs.length, d: fs.filter(f => featDone(C, f)).length } };
/** The collapsed row's hint for the links it hides (#240): a link icon and the count; a click expands the row (tog). */
const linkHint = (h: HidLinks[number] | undefined, tog: string) => {
  if (!h) return null; const n = h.out.size + h.in.size;
  const ends = (m: Map<string, string>) => { const s = [...new Set(m.values())]; return s.length > 5 ? `${s.slice(0, 5).join(', ')} and ${s.length - 5} more` : s.join(', ') };
  const part = (m: Map<string, string>, w: string) => m.size ? `${m.size} ${w} ${ends(m)}` : '';
  const tip = `${n} ${n === 1 ? 'link' : 'links'} hidden while collapsed: ${[part(h.out, 'out to'), part(h.in, 'in from')].filter(Boolean).join('; ')}. Click to expand`;
  return <button className="lhc" data-tog={tog} data-tip={tip} aria-label={tip}><Ico n="link" />{String(n)}</button>;
};

/** Width at 100% zoom of the widest ticket key shown on a task bar (0 when none is), measured in the page. */
export function keyW(taskLabel: Plan['taskLabel'], C: Computed) {
  const ks = taskLabel === 'key' ? C.order.map(t => tkKey(t) || C.lbl[t.id]!) : C.order.filter(t => C.lbl[t.id] !== C.code[t.id]).map(t => C.lbl[t.id]!); if (!ks.length) return 0;
  const m = document.createElement('span'); m.style.cssText = 'position:absolute;visibility:hidden;font-size:13px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap';
  for (const k of ks) { const d = document.createElement('div'); d.textContent = k; m.appendChild(d) }
  document.body.appendChild(m); const w = m.getBoundingClientRect().width; m.remove();
  return Math.min(156, Math.ceil(w));
}

interface Layout { body: ReactNode; style: CSSProperties; cls: string; geo: Geo; tlTx: number }

/** Sizes, columns, rows and the focus/chain sets every later stage reads. */
function mapBase(S: Plan, C: Computed, v: LinkV, sz: Sizes, W: number, KW0: number, oo: ReadonlyMap<string, string>, only: MapOnly | null) {
  const zf = v.mapZ, sel = v.sel, selRel = v.selRel;
  const N = C.N, X0 = 18 * zf, LW0 = only ? 0 : lbWidth(W), LW = Math.round(LW0 * zf), FV = C.fs, vs = only?.steps ?? stepsShown(C, v.flt), NC = Math.max(1, vs.length), RH = Math.round(42 * zf), P = 14 * zf, D = 10 * zf;
  // The room after the last step: the name beside a marker there needs more than its due date does.
  const tail = only?.rows.some(r => r.type !== 'task' && C.step[r.id]! >= vs[vs.length - 1]!) ? 240 : 28;
  const TW = S.taskW ? S.taskW * zf : 0, SM = stMin(S.taskW), KW = TW ? 0 : KW0;
  const stOwn = (k: number) => sz.stLive && sz.stLive.k === k ? sz.stLive.w : Math.max(0, +(S.stepW?.[k] ?? 0) || 0);
  const CW0 = Math.max(sz.stDef === null ? Math.max(W < 600 ? 126 : 146, Math.floor((W - LW0 - 18 - tail) / NC)) : stClamp(sz.stDef), KW ? KW + 68 : 0, SM), CW = Math.round(CW0 * zf);
  const w0 = vs.map(k => { const o = stOwn(k); return o ? Math.max(SM, o) : CW0 }), cws = vs.length ? w0.map(w => Math.round(w * zf)) : [CW], ex = [0]; cws.forEach((w, i) => ex.push(ex[i]! + w));
  const bc = Array<number>(N + 2).fill(0); { const vset = new Set(vs); let k = 0; for (let g = 0; g <= N + 1; g++) { if (vset.has(g)) k++; bc[g] = k } }
  const bx = (g: number) => ex[bc[Math.max(0, Math.min(N + 1, g))]!]!;
  const bL = (s: number) => bx(s - 1) + P, bR = (s: number) => TW ? bx(s - 1) + P + TW : bx(s) - P;
  const gap = (j: number): [number, number] => { j = Math.max(0, Math.min(NC, j)); return [j > 0 ? ex[j - 1]! + P + (TW || cws[j - 1]! - 2 * P) : -P, ex[j]! + P] };
  const cu = (x: number) => { if (x < 0) return x / cws[0]!; for (let i = 0; i < cws.length; i++) if (x < ex[i + 1]!) return i + (x - ex[i]!) / cws[i]!; return cws.length + (x - ex[cws.length]!) / CW };
  const cx = (u: number) => { const i = Math.floor(u); return u < 0 ? u * cws[0]! : i >= cws.length ? ex[cws.length]! + (u - cws.length) * CW : ex[i]! + (u - i) * cws[i]! };
  const step = (id: string) => C.step[id]!, map = C.map;
  // Releases row (#45): each release with tasks sits on the gate after its last task's step, or the later gate it's pinned to.
  const RL = only ? [] : C.rel, rcol = !!S.relCollapsed, rgs = new Map<number, RelStat[]>(); RL.forEach(x => { if (x.at) { const k = bx(x.at); if (!rgs.has(k)) rgs.set(k, []); rgs.get(k)!.push(x) } });
  const SH = Math.round(50 * zf), RRH = RL.length ? Math.round((rcol ? 30 : 8 + 16 * Math.max(2, ...[...rgs.values()].map(g => g.length))) * zf) : 0;
  const PM = v.prioRows, rows: Row[] = only?.rows ?? rowsVisible(S, C, { prio: PM });
  const body = { h: tlBody(), max: sz.tlH === null };
  const TLg = tlLayout(S, C, rows, W, LW, false, body);
  const H = Math.max(rows.length, 1) * RH, F = focusSet(C, v), rx = selRel ? C.rel.find(x => x.r.id === selRel) : undefined, SC = selChain(C, sel);
  const ri: Record<string, number> = {}; rows.forEach((r, i) => ri[r.id] = i); const kinds = rows.map(r => r.type), occ: [number, number][] = [];
  const free = (r: number, x: number, w: number) => { const o = occ[r]; return !o || x + w / 2 + 3 < o[0] || x - w / 2 - 3 > o[1] };
  const cy = (i: number) => i * RH + RH / 2;
  return { S, C, v, oo, only, tail, W, zf, sel, selRel, N, X0, LW0, LW, FV, vs, NC, RH, P, D, TW, SM, stOwn, CW0, CW, w0, cws, ex, bc, bx, bL, bR, gap, cu, cx, step, map, RL, rcol, rgs, SH, RRH, PM, rows, body, TLg, H, F, rx, SC, ri, kinds, occ, free, cy };
}
type Base = ReturnType<typeof mapBase>;
export type MapBase = Base;
/** A stage with the restyling view fields added: what rows and markers read. */
type Ctx = Base & { v: MapV };

/** Where each row's bar, span or marker sits (occ), which tag placement keeps tags off. */
function rowOcc({ C, zf, P, bx, bL, bR, step, rows, occ }: Base) {
  rows.forEach((row, i) => {
    if (row.type === 'exth' || row.type === 'nph' || row.type === 'msh') return;
    const it = row as Item;
    if (it.type === 'task') { const s = step(it.id); occ[i] = [bL(s), bR(s)] }
    else if (it.type === 'ext') occ[i] = [0, bx(step(it.id)) + 150 * zf];
    else if (it.type === 'ms') { const g = step(it.id); occ[i] = [bx(g) - 10 * zf, bx(g) + (it.due ? 110 : 10) * zf] }
    else {
      // An objective's or feature's own Due tag (#557) sits after its span, or at the left with no tasks yet.
      const ss = tasksUnder(C, it).map(t => step(t.id)), tag = it.due ? 100 * zf : 0;
      if (ss.length) occ[i] = [bx(Math.min(...ss) - 1) + P / 2, bx(Math.max(...ss)) - P / 2 + tag]; else if (tag) occ[i] = [bx(0), bx(0) + P / 2 + tag];
    }
  });
}

/** The Work breakdown labels, row backgrounds, bars, spans and markers. */
/** The row helpers: chain/release chips and tips, and the milestone and external markers (they record pt). */
function rowBits(K: Ctx) {
  const { C, v, only, zf, sel, F, LW0, bx, step, rx, SC, cy } = K;
  const rxP = new Set(rx && F ? [...rx.need].filter(d => !rx.ids.has(d)) : []), rxN = rx ? rx.r.name || 'Untitled release' : '', rdn = (id: string) => rx && F && rx.ids.has(id) && C.done(id) ? ' rdn' : '';
  const preTip = (id: string) => rxP.has(id) ? `. Needed for ${rxN}, outside the release` : '';
  const prePill = (id: string) => rxP.has(id) ? <i data-tip={`Needed for ${rxN}. It isn't in the release, but it must be done before the release can ship`} className="chip dir rpre">Needed</i> : null;
  const cdir = (id: string) => !SC || SC.base.has(id) ? '' : SC.up.has(id) ? 'fup' : SC.down.has(id) ? 'fdn' : '', dirTip = (id: string) => cdir(id) ? `. ${cdir(id) === 'fup' ? 'Upstream' : 'Downstream'} of ${C.lbl[sel!]}` : '';
  const dirPill = (id: string) => { const c = cdir(id); return c ? <i data-tip={c === 'fup' ? `Upstream: ${C.lbl[sel!]} waits on this` : `Downstream: this waits on ${C.lbl[sel!]}`} className={`chip dir ${c}`}>{(c === 'fup' ? 'Up' : 'Down') + (LW0 < 300 ? '' : 'stream')}</i> : null };
  const brokenOf = (id: string) => v.xr?.[id]?.state === 'unavailable';
  const mv = v.ro ? '' : '. Drag to move';
  const pt: Record<string, PtGeo> = {}, ptM = (id: string, i: number) => { const x = bx(step(id)); pt[id] = { l: x - 16 * zf, r: x + 16 * zf, y: cy(i), h: 20 * zf, row: i } };
  const msMark = (m: Item, i: number, key: string) => {
    ptM(m.id, i); const g = step(m.id), ef = C.eff[m.id]!, cls = [ef, lateHeld(C, m.id) ? 'lchain' : '', held(C, m.id) ? 'chain' : '', C.df[m.id]?.od ? 'late' : C.df[m.id]?.rk ? 'risk' : '', v.critOn && C.crit.has(m.id) ? 'crit' : '', sel === m.id ? 'on' : '', v.msel.includes(m.id) ? 'msel' : '', cdir(m.id), F && !F.has(m.id) ? 'dim' : ''].join(' ');
    return <div key={key} data-tip={`${C.lbl[m.id]} ${m.name}: ${LBL[ef]}, gate after step ${g}${m.gate ? ' (pinned)' : ''}${dirTip(m.id)}${preTip(m.id)}${mv}`} aria-label={`${C.lbl[m.id]} ${m.name}: ${LBL[ef]}, gate after step ${g}${m.gate ? ' (pinned)' : ''}${dirTip(m.id)}${preTip(m.id)}${mv}`} {...mark(K, m.id)} className={`mk ${cls}`} data-id={m.id} style={{ left: bx(g) - 7.5 * zf, top: cy(i) - 7.5 * zf }}></div>;
  };
  /** A milestone's, external's, objective's or feature's date after its marker or span; late and dim default to its own date flag and the focus. */
  const dueTag = (n: Item, i: number, x: number, late = !!C.df[n.id]?.od, dim = !!F && !F.has(n.id)) => { const dl = n.type === 'ext' && n.status === 'delivered' ? (n.doneOn ? 'Delivered ' + fd(dn(n.doneOn)!) : '') : n.due ? (n.type === 'ext' || n.type === 'ms' ? 'Due ' : 'Target end ') + fd(dn(n.due)!) : ''; if (only && C.isP(n.id)) return <span key={'xd' + n.id} className="xd named" style={{ left: x, top: cy(i) - 9 * zf }}><b>{C.lbl[n.id]}</b>{' ' + (n.name || 'Untitled')}{dl ? <span className={late ? 'late' : undefined}>{' · ' + dl}</span> : null}</span>; return dl ? <span key={'xd' + n.id} className={`xd${late ? ' late' : ''}${dim ? ' dim' : ''}`} style={{ left: x, top: cy(i) - 9 * zf }}>{dl}</span> : null };
  const xMark = (x: Item, i: number, bar: boolean, key: string) => {
    ptM(x.id, i); const g = step(x.id), ef = C.eff[x.id]!, f = C.df[x.id] || {}, dm = F && !F.has(x.id) ? ' dim' : '', brk = brokenOf(x.id), cls = [ef, brk ? 'brk' : '', lateHeld(C, x.id) ? 'lchain' : '', f.od ? 'late' : '', v.critOn && C.crit.has(x.id) ? 'crit' : '', sel === x.id ? 'on' : '', v.msel.includes(x.id) ? 'msel' : '', cdir(x.id)].join(' ');
    const tip = `${C.lbl[x.id]} ${x.name}${x.team ? ' (' + x.team + ')' : ''}: ${brk ? 'Broken link' : LBL[ef]}${x.due ? ', due ' + fd(dn(x.due)!) : ''}${dirTip(x.id)}${preTip(x.id)}`;
    return [bar && g > 0 ? <div key={key + 'b'} data-tip={tip} role="img" aria-label={tip} className={`xb ${ef}${dm}`} data-id={x.id} style={{ left: 0, width: Math.max(0, bx(g) - 12 * zf), top: cy(i) - 4 * zf }}></div> : null,
      <div key={key} data-tip={`${tip}${x.gate ? `, pinned to ${gateTxt(g)}` : ''}${mv}`} aria-label={`${tip}${x.gate ? `, pinned to ${gateTxt(g)}` : ''}${mv}`} {...mark(K, x.id)} className={`xk ${cls}${dm}`} data-id={x.id} style={{ left: bx(g) - 7 * zf, top: cy(i) - 7 * zf }}></div>];
  };
  return { pt, rxP, rdn, preTip, prePill, cdir, dirTip, dirPill, msMark, dueTag, xMark, brokenOf };
}

/** On an item's own map no row beside a mark opens it, so the mark takes the focus itself. */
const mark = ({ only, sel }: Ctx, id: string) => only && id !== sel ? { role: 'link', tabIndex: 0 } : { role: 'img' };
function mapRows(K: Ctx, hid: HidLinks) {
  const { S, C, v, oo, W, zf, sel, F, FV, PM, RH, P, D, TW, bx, bL, bR, step, map, rows, H, cy } = K;
  const { pt, rxP, rdn, preTip, prePill, cdir, dirTip, dirPill, msMark, dueTag, xMark, brokenOf } = rowBits(K);
  const grpIn = (it: Item) => !F || tasksUnder(C, it).some(t => F.has(t.id));
  const L: ReactNode[] = [], B: ReactNode[] = [], BG: ReactNode[] = [], G: ReactNode[] = [];
  const padSt = (h: number, lvl = 0): CSSProperties => ({ height: h, paddingLeft: rowPad(lvl, W, zf) });
  rows.forEach((row, i) => {
    const y = i * RH;
    if (row.type === 'exth') {
      // The heading counts the plan's every external item, as the plan summary does (#595); the section lists its own.
      BG.push(<div key={'bg' + row.id} className="rbg exth" style={{ top: y, height: RH }}></div>); const xs = C.exts.filter(x => PM || inTop(x)), xp = extProgress(C);
      L.push(<SecRow key={row.id} tog="__ext" cls="exth" open={!S.extCollapsed} name="External items" meta={`${xp.done} of ${xp.all} delivered`} style={padSt(RH)} extra={linkHint(hid[i], '__ext')} />);
      if (S.extCollapsed) xs.filter(x => !FV || FV.has(x.id)).forEach(x => B.push(xMark(x, i, false, 'x' + x.id))); return;
    }
    if (row.type === 'nph') {
      BG.push(<div key={'bg' + row.id} className="rbg nph" style={{ top: y, height: RH }}></div>); const n = C.order.filter(t => !C.rank[t.id]).length;
      L.push(<div key={row.id} data-tip={'Tasks with no priority yet, in outline order' + (v.ro ? '' : '. Drag a task here to take it off the priority list')} className="lr nph" style={padSt(RH)}><span className="nm">Not prioritised</span><span className="ow">{`${n} ${n === 1 ? 'task' : 'tasks'}`}</span></div>); return;
    }
    BG.push(<div key={'bg' + row.id} className={`rbg ${row.type}`} style={{ top: y, height: RH }}></div>);
    if (row.type === 'msh') {
      const ms = C.mss.filter(m => PM || inTop(m)), mp = msProgress(C);
      L.push(<SecRow key={row.id} tog="__ms" cls="msh" open={!S.msCollapsed} name="Milestones" meta={`${mp.done} of ${mp.all} reached`} style={padSt(RH)} extra={linkHint(hid[i], '__ms')} />);
      if (S.msCollapsed) ms.filter(m => !FV || FV.has(m.id)).forEach(m => B.push(msMark(m, i, 'm' + m.id))); return;
    }
    const it = row as Item;
    const lvl = PM ? 0 : lvlOf(C, it), cd = C.lbl[it.id]!, pad = rowPad(lvl, W, zf), leaf = it.type === 'task' || it.type === 'ms' || it.type === 'ext';
    const dim = (leaf ? F && !F.has(it.id) : !grpIn(it)) ? ' dim' : '', on = (sel === it.id ? ' on' : '') + (v.msel.includes(it.id) ? ' msel' : '');
    const ef = itemState(C, it), chn = leaf && (held(C, it.id) || heldUp(C, it)) ? ' chain' : '';
    const relN = it.type === 'task' ? S.releases.find(r => r.id === C.relOf[it.id])?.name : it.type === 'feat' ? S.releases.find(r => r.id === it.rel)?.name : '';
    const icon = leaf ? <KindGlyph C={C} n={it} rich broken={brokenOf(it.id)} /> : <button className="car" data-tog={it.id} aria-expanded={!it.collapsed} aria-label={`${it.collapsed ? 'Expand' : 'Collapse'} ${cd}`} data-tip={it.collapsed ? 'Expand' : 'Collapse'}><Ico n={it.collapsed ? 'chev-right' : 'chev-down'} /></button>;
    const add = !v.ro && (it.type === 'obj' || it.type === 'feat') ? <button data-tip={`Add ${it.type === 'obj' ? 'feature' : 'task'} to ${cd} ${it.name || 'Untitled'}`} className="lra" data-addto={it.id} aria-label={`Add ${it.type === 'obj' ? 'feature' : 'task'} to ${cd} ${it.name || 'Untitled'}`}><Ico n="plus" /></button> : null;
    const rk = PM && C.rank[it.id], fp = PM && it.type === 'task' ? map[it.parent!] : undefined, fc = fcol(C, it);
    const fpl = fp ? <i data-tip={`Feature: ${C.lbl[fp.id]} ${fp.name}`} className="fpl" style={fc ? { '--fpc': fc } as CSSProperties : undefined}><b>{C.lbl[fp.id]}</b><span>{fp.name || 'Untitled'}</span></i> : null;
    L.push(<div key={it.id} className={`lr ${it.type}${PM ? ' pm' : ''}${on}${dim}${rdn(it.id)}`} data-id={it.id} role="group" aria-roledescription="item row" aria-describedby="row-hint" tabIndex={0} aria-label={rowLbl(C, it, brokenOf(it.id))} style={{ height: RH, paddingLeft: pad }}>
      <Fcs C={C} n={it} />
      {v.ro || PM && it.type !== 'task' ? null : <span data-tip={`Drag up or down to ${PM ? 'change its priority' : 'reorder'}. Or use Move up and Move down in its editor`} className="grip" style={{ left: pad - 13 * zf }} aria-hidden="true"><Ico n="grip" /></span>}
      {rk ? <span data-tip={`Priority ${rk}`} className="prk">{`${rk} ·`}</span> : null}
      {icon}
      {idk(C, it.id) ? <Tk S={S} it={it} cls="cd idk">{cd}</Tk> : <span className="cd">{cd}</span>}
      {it.key && !(S.itemIds === 'key' && (it.type === 'feat' || it.type === 'task')) ? <Tk S={S} it={it} cls="ky">{it.key}</Tk> : null}
      <span className="nm" data-tip={it.name || 'Untitled'} data-tipcut="">{it.name || 'Untitled'}</span>{fpl}{dirPill(it.id)}{prePill(it.id)}{linkHint(hid[i], it.id)}<RaidFlag f={v.rf.get(it.id)} />{oo.has(it.id) ? <>{latePill(C, it.id)}<OwnerOut tip={oo.get(it.id)!} /></> : lrMeta(C, it, ef, brokenOf(it.id))}{add}
    </div>);
    if (it.type === 'task') {
      const s = step(it.id), h = Math.round(RH - 14 * zf); pt[it.id] = { l: bL(s), r: bR(s), y: cy(i), h, row: i };
      const df = C.df[it.id] || {}, cls = [ef, lateHeld(C, it.id) ? 'lchain' : '', chn, C.warn[it.id] ? 'warn' : '', df.ls ? 'lstart' : '', df.od ? 'over' : df.rk ? 'risk' : '', v.critOn && C.crit.has(it.id) ? 'crit' : '', rxP.has(it.id) ? 'rpre' : '', rdn(it.id), cdir(it.id), on, dim].join(' ');
      const st: CSSProperties = { left: bL(s), top: y + 7 * zf, width: TW || bx(s) - bx(s - 1) - 2 * P, height: h, lineHeight: `${h - 3}px` }; if (fc) (st as Record<string, string | number>)['--fc'] = `inset 0 4px 0 ${fc}`;
      const say = stateSay(C, it) + heldSay(C, it);
      const spT = (it.sp === undefined ? '' : `, ${pl(it.sp, 'story point')}`) + (it.check?.length ? `, checklist ${checkTxt(it)}` : '') + (it.repeat ? ', repeats' : '');
      B.push(<div key={it.id} data-tip={`${cd} ${it.name}: ${say}${spT}${relN ? ', ' + relN : ''}${C.warn[it.id] ? '. Status breaks a link' : ''}${dateTip(C, it.id)}${oo.has(it.id) ? '. Owner out: ' + oo.get(it.id)! : ''}${dirTip(it.id)}${preTip(it.id)}`} {...mark(K, it.id)} aria-label={`${cd} ${it.name}: ${say}${spT}${relN ? ', ' + relN : ''}${C.warn[it.id] ? '. Status breaks a link' : ''}${dateTip(C, it.id)}${oo.has(it.id) ? '. Owner out: ' + oo.get(it.id)! : ''}${dirTip(it.id)}${preTip(it.id)}`} className={`b ${cls}`} data-id={it.id} style={st}>
        {it.sp !== undefined ? <span className="bsp">{it.sp}</span> : null}
        {S.taskLabel === 'key' ? <span className="cd">{tkKey(it) || cd}</span> : <><span className="cd">{cd}</span>{it.name}</>}
      </div>);
    } else if (it.type === 'ext') {
      B.push(xMark(it, i, true, it.id), dueTag(it, i, bx(step(it.id)) + 16 * zf));
    } else if (it.type === 'ms') {
      B.push(msMark(it, i, it.id), dueTag(it, i, bx(step(it.id)) + 16 * zf));
      const g = step(it.id); G.push(<line key={it.id} className={`g ${ef}${chn}${dim}`} x1={bx(g)} y1={cy(i) + D} x2={bx(g)} y2={H} />);
    } else {
      if (it.collapsed) placedIn(C, it).filter(n => !FV || FV.has(n.id)).forEach(n => B.push(n.type === 'ms' ? msMark(n, i, 'p' + n.id) : xMark(n, i, false, 'p' + n.id)));
      // Its own Start and Due (#557): a Due tag after the span, in its tip with where the tasks run, late or at risk.
      const ts = tasksUnder(C, it), g = C.gd[it.id], gl = grpLate(g); if (!ts.length) { B.push(dueTag(it, i, bx(0) + P / 2, gl, !!dim)); return }
      const gf = grpFlagT(C, g), gt = grpSet(g) ? `. ${grpSay(g!, '; ')}${gf ? '. ' + gf : ''}` : '', gc = gl ? ' late' : grpRisk(g) ? ' risk' : '';
      const ss = ts.map(t => step(t.id)), a = Math.min(...ss), z = Math.max(...ss), d = ts.filter(t => t.status === 'done').length, h = Math.round(RH - 20 * zf), l = bx(a - 1) + P / 2, w = Math.max(24 * zf, bx(z) - bx(a - 1) - P);
      if (it.type === 'obj') {
        const oc = objCount(C, it), ct = `${oc.d} of ${oc.n} ${oc.n === 1 ? 'feature' : 'features'} done`;
        B.push(<div key={it.id} data-tip={`${cd} spans steps ${a} to ${z}. ${ct}${gt}`} role="img" aria-label={`${cd} spans steps ${a} to ${z}. ${ct}${gt}`} className={`sp obj${gc}${on}${dim}`} data-id={it.id} style={{ '--p': `${oc.n ? Math.round(oc.d / oc.n * 100) : 0}%`, left: l, top: y + 4 * zf, width: w, height: RH - 8 * zf } as CSSProperties}><span>{ct}</span></div>);
      } else B.push(<div key={it.id} data-tip={`${cd} spans steps ${a} to ${z}${gt}`} role="img" aria-label={`${cd} spans steps ${a} to ${z}${gt}`} className={`sp feat${gc}${on}${dim}`} data-id={it.id} style={{ ...(fc ? { background: `color-mix(in srgb,${fc} 14%,var(--bg))`, boxShadow: `inset 4px 0 0 ${fc}` } : {}), left: l, top: y + 10 * zf, width: w, height: h, lineHeight: `${h}px` }}>{`${d} of ${ts.length} done`}</div>);
      B.push(dueTag(it, i, l + w + 6 * zf, gl, !!dim));
    }
  });
  return { L, B, BG, G, pt };
}

/** Which links show and their routes (decision 9: the shapes are frozen). */
function mapLinks({ C, v, zf, map, rows, RH, P, D, bx, bL, bR, bc, gap, step, cy, F, FV, PM, SC, rx, ri }: Base) {
  const anc = (id: string) => { if (id in ri) return ri[id]!; const n = map[id]; if (!n) return -1; if (n.type === 'ms' && (PM || inTop(n))) return ri.__ms ?? -1; if (n.type === 'ext' && (PM || inTop(n))) return ri.__ext ?? -1; let p = map[n.parent!]; while (p && !(p.id in ri)) p = map[p.parent!]; return p ? ri[p.id]! : -1 };
  // A port is where a line attaches.
  const port = (id: string, side: string, row: number, tgt: boolean): Port => {
    const n = map[id]!, y = cy(row);
    if (n.type === 'ms' || n.type === 'ext') return { x: bx(step(id)), y, c: y, row, v: true, vd: D, ms: n.type === 'ms', d: 0, hh: 0, sl: 0 };
    const hh = Math.round(RH - (rows[row]!.type === 'task' ? 14 : 20) * zf) / 2, o = { y, c: y, row, hh, sl: Math.max(0, hh - 4 * zf), vd: 0 };
    if (n.type === 'feat') { const ss = tasksUnder(C, n).map(t => step(t.id)), a = Math.min(...ss), z = Math.max(...ss); return side === 'S' ? { ...o, x: bx(a - 1) + P / 2, d: tgt ? 1 : -1 } : { ...o, x: bx(z) - P / 2, d: tgt ? -1 : 1 } }
    const s = step(id), g = gap(bc[s]! - (side === 'S' ? 1 : 0)), m = g[1] - g[0];
    return side === 'S' ? { ...o, x: bL(s), d: tgt ? 1 : -1, m } : { ...o, x: bR(s), d: tgt ? -1 : 1, m };
  };
  const ls: MapLine[] = [], seen: Record<string, MapLine> = {}, rti: Record<string, number> = {}, RT: { a: Port; b: Port }[] = [], hid: HidLinks = {};
  const hide = (row: number, d: 'out' | 'in', k: string, other: string) => (hid[row] ??= { out: new Map(), in: new Map() })[d].set(k, C.lbl[other]!);
  const inF = (id: string) => !F || F.has(id) || (map[id]?.type === 'feat' && tasksUnder(C, map[id]).some(t => F.has(t.id)));
  const hasT = (s: Set<string>, id: string) => s.has(id) || (map[id]?.type === 'feat' && tasksUnder(C, map[id]).some(t => s.has(t.id)));
  const rank = (l: Link, n: Item) => hasT(SC!.base, n.id) || SC!.base.has(l.id) ? 2 : hasT(SC!.up, n.id) || (SC!.down.has(l.id) && hasT(SC!.down, n.id)) ? 1 : 0;
  const lhid = (l: Link, n: Item, r: number) => SC ? !r : !!(rx && F) && !(inF(l.id) && inF(n.id));
  const off = (l: Link, n: Item, r: number) => !v.linesOn && (lhid(l, n, r) || !SC && !(rx && F));
  // #552: with the sprint filter on, a link from a shown row to an item the filter hides ends in a ghost of it (gh).
  const SPF = !!FV && !!v.flt.sprints?.length, gh: GhostEnd[] = [], ghk = new Set<string>();
  for (const n of [...C.mss, ...C.exts, ...C.order, ...C.feats]) for (const l of C.own(n)) {
    if (n.type === 'feat' && !tasksUnder(C, n).length) continue;
    if (FV && (!FV.has(l.id) || !FV.has(n.id))) {
      const out = FV.has(l.id), id = out ? l.id : n.id, k = `${l.id}>${n.id}`;
      if (SPF && out !== FV.has(n.id) && id in ri && !ghk.has(k)) { ghk.add(k); gh.push({ id, o: out ? n.id : l.id, l, out }) }
      continue;
    }
    const ra = anc(l.id); if (ra < 0) continue;
    for (const m of PM && n.type === 'feat' ? tasksUnder(C, n).filter(t => t.id in ri) : [n]) {
      const rb = anc(m.id); if (rb < 0 || ra === rb) continue;
      const vis = l.id in ri && m.id in ri, k0 = ra + '.' + C.step[l.id] + '.' + rb + '.' + C.step[m.id] + '.' + l.type, k = k0 + '|' + nzSig(l.nudge), r = SC ? rank(l, m) : 0; if (off(l, m, r)) continue;
      // #240: a link with an end inside a collapsed row isn't drawn, unless it's on the selected item's chain; the row counts it.
      if (!vis && !r) { const lk = l.id + '>' + m.id; if (!(l.id in ri)) hide(ra, 'out', lk, m.id); if (!(m.id in ri)) hide(rb, 'in', lk, l.id); continue }
      if (k in seen) { const o = seen[k]!; if (r > o.r || (r === o.r && vis && !o.vis)) Object.assign(o, { l, n, m, r, vis }); continue }
      const t = rti[k0] ??= RT.push({ a: port(l.id, l.type[0]!, ra, false), b: port(m.id, l.type[1]!, rb, true) }) - 1;
      ls.push(seen[k] = { l, n, m, r, vis, t });
    }
  }
  // Shown rows that wait on each other only through hidden work get a via line between them, routed with the rest.
  const vias = SPF && FV ? viaPairs(C.succ, [...C.mss, ...C.exts, ...C.order].map(n => n.id), id => FV.has(id)).filter(x => x.a in ri && x.b in ri)
    .map((x): ViaLine => ({ ...x, t: RT.push({ a: port(x.a, 'F', ri[x.a]!, false), b: port(x.b, 'S', ri[x.b]!, true) }) - 1 })) : [];
  /** How a ghost or via line between a and b shows: '', ' dim', or null for not at all. A selection or a selected
   * release shows only what it highlights; with Dependency lines off nothing else shows. */
  const xvis = (a: string, b: string) => { const both = !F || F.has(a) && F.has(b); return SC || rx && F ? both ? '' : null : !v.linesOn ? null : both ? '' : ' dim' };
  return { ls, lhid, inF, hid, RT, gh, vias, xvis };
}
/** Where each row's ghosts sit (#552): beside the end of the shown item the link attaches to (an external's always
 * after it), past anything drawn there; occ grows to hold them, so link tags keep clear. */
function ghostRows({ C, v, zf, bL, bR, bx, step, map, occ, ri }: Base, gh: GhostEnd[]): GhostRow[] {
  const by = new Map<string, GhostRow>();
  /** Row's ghosts on a side, made on first use: the stub leaves item n's end (a marker's edge). */
  const at = (row: number, n: Item, side: GhostRow['side']) => {
    let r = by.get(row + side); if (r) return r;
    const o = occ[row] ?? [0, 0], s = step(n.id), L = side === 'L';
    const sx = n.type === 'ms' || n.type === 'ext' ? bx(s) + (L ? -8 : 8) * zf : n.type === 'task' ? L ? bL(s) : bR(s) : L ? o[0] : o[1];
    by.set(row + side, r = { row, side, sx, x: L ? Math.min(sx, o[0]) - 16 * zf : Math.max(sx, o[1]) + 16 * zf, ends: [] });
    return r;
  };
  for (const g of gh) { const n = map[g.id]!; at(ri[g.id]!, n, n.type === 'ext' || (g.out ? g.l.type[0] : g.l.type[1]) === 'F' ? 'R' : 'L').ends.push(g) }
  // Each ghost about as wide as its text ("1.2.3 · Sprint 6"), so tags keep off them.
  const wide = (r: GhostRow) => r.ends.slice(0, GHOSTS + 1).reduce((s, g) => s + ghostW(C, v, g.o) * zf, 0);
  // Ghosts with no room before the map's left edge go after the item, with any there.
  for (const r of [...by.values()]) if (r.side === 'L' && r.x - wide(r) < 0) { by.delete(r.row + 'L'); at(r.row, map[r.ends[0]!.id]!, 'R').ends.push(...r.ends) }
  for (const r of by.values()) {
    const w = wide(r), o = occ[r.row] ?? [r.x, r.x];
    occ[r.row] = r.side === 'L' ? [Math.min(o[0], r.x - w), o[1]] : [o[0], Math.max(o[1], r.x + w)];
  }
  return [...by.values()];
}
/** A ghost's text: the hidden item's id and why the filter hides it. */
const ghostTxt = (C: Computed, v: Pick<ViewCtx, 'flt' | 'who'>, id: string) => { const w = whyHidden(C, v, C.map[id]!).word; return C.lbl[id]! + (w ? ' · ' + w : '') };
/** About how wide a ghost is at 100%, with its gap. */
const ghostW = (C: Computed, v: Pick<ViewCtx, 'flt' | 'who'>, id: string) => ghostTxt(C, v, id).length * 7 + 18;
type Links = ReturnType<typeof mapLinks>;
/** Places tag li, w wide, on a line; cover scores what else a tag there would hide. */
type Spot = (pts: Pt[], w: number, li: number, cover?: (x: number, y: number) => number) => [number, number];

/** Everything routing reads, as one string: the same key routes every line the same way. Selecting an item changes
 * the lines' looks but seldom their routes, so the map keeps the routes it has for the key (#325). */
const routeKey = ({ zf, D, RH, P, NC, gap }: Base, RT: Links['RT']) => JSON.stringify([zf, D, RH, P, Array.from({ length: NC + 1 }, (_, j) => gap(j)), RT]);
/** Fans out the lines' ends and lays the routes into lanes, on copies of the route ends: the costliest part. */
export function mapRoutes({ K: { zf, D, RH, P, NC, gap }, lk: { RT: RT0 } }: MapPre): RouteTask[] {
  const RT = RT0.map(t => ({ a: { ...t.a }, b: { ...t.b }, ln: {} }) as RouteTask); fanOut(RT, zf, D);
  laneOut(RT, t => { t.R = route(t.a, t.b, t.ln, RH, {}, RH) }, Math.max(3, 5 * zf), x => { let b: number[] = [], bd = Infinity; for (let j = 0; j <= NC; j++) { const [l, h] = gap(j), d = x < l ? l - x : x > h ? x - h : 0; if (d < bd) { bd = d; b = [l + 3, h - 3, h - l - 2 * P] } } return b }, y => { const g = Math.round(y / RH) * RH, m = 7 * zf - 2; return [g - m, g + m] });
  return RT;
}
/** Each line's path along its route, with its nudge; the via lines' (#552), which take no nudge. */
function bindRoutes({ zf, RH, only }: Base, { ls, vias }: Links, RT: RouteTask[]) {
  for (const o of ls) { const { a, b, ln } = RT[o.t]!; o.draw = nz => { const z: Record<string, number> = {}; for (const q in nz || {}) z[q] = (nz as Record<string, number>)[q]! * zf; const R = route(a, b, ln, RH, z, RH); return [R, ...poly(R.p)] }; [o.R, o.pa, o.pts] = o.draw(only ? undefined : o.l.nudge) }
  for (const x of vias) { const { a, b, ln } = RT[x.t]!; [x.pa, x.pts] = poly(route(a, b, ln, RH, {}, RH).p) }
}

/** The link paths, their tags and the nudge handles; uc lists the lines on the critical path, for layoutMap(). Tags
 * are placed in order, each away from those placed before it and from line ends; the grids TG and TP hold both, so
 * hit() looks only at what is near. */
function drawLinks(K: Base, lk: Links, gr: GhostRow[]) {
  const { C, v, only, zf, SC, F, RH, X0, kinds, free } = K, { ls, lhid, inF } = lk;
  const E: ReactNode[] = [], T: ReactNode[] = [], uc: { li: number; dim: string; pa: string }[] = [];
  const NH: ReactNode[] = [], lines: GeoLine[] = [], tgs: number[][] = [], TH = 16 * zf + 5, tips = ls.filter(o => !lhid(o.l, o.m, o.r)).flatMap(o => [[...o.pts![0]!, 0], [...o.pts![o.pts!.length - 1]!, 1]]);
  const TG = new PtGrid(64 * zf, TH), TP = new PtGrid(64 * zf, TH); let tw = 0;
  for (const [x, y] of tips) TP.add(x!, y!);
  const ovl = (dx: number, dy: number, hw: number, hh: number) => Math.max(0, hw - Math.abs(dx)) * Math.max(0, hh - Math.abs(dy)) / 100;
  /** Where a tag w wide goes on the line through pts: away from the tags kept so far (other than line li's) and from
   * line ends. */
  const spot: Spot = (pts, w, li, cover) => {
    const hit = (x: number, y: number) => {
      let s = cover ? cover(x, y) : 0;
      // The reach is padded by 1 so rounding at a cell's edge can't drop a point; ovl() gives 0 past the real reach.
      for (const k of TG.near(x, y, (tw + w) / 2 + 4, TH + 1)) { const t = tgs[k]!; if (t[3] !== li) s += ovl(t[0]! - x, t[1]! - y, (t[2]! + w) / 2 + 3, TH) }
      for (const k of TP.near(x, y, w / 2 + 10, TH / 2 + 6)) { const [px, py, a] = tips[k]!; s += (a ? 6 : 1) * ovl(px! - x, py! - y, w / 2 + (a ? 9 : 3), TH / 2 + (a ? 5 : 0)) }
      return s;
    };
    const [x0, y] = tagAt(pts, w, RH, kinds, free, hit); return [Math.max(w / 2 + 3 - X0, x0), y];
  };
  const keep = (p: [number, number], w: number, li: number) => { tgs.push([...p, w, li]); TG.add(p[0], p[1]); tw = Math.max(tw, w) };
  // The ghosts (#552) take their room first, so tags keep off them.
  for (const r of gr) { let x = r.x; for (const g of r.ends.slice(0, GHOSTS + 1)) { const w = ghostW(C, v, g.o) * zf, d = r.side === 'L' ? -w : w; keep([x + d / 2, K.cy(r.row)], w, -1e9); x += d } }
  for (const { l, n, m, r, vis, draw, R, pa, pts } of SC ? ls.sort((x, y) => x.r - y.r) : ls) {
    const bk = l.st === 'blocked' || (!C.sat(l) && C.eff[l.id] === 'blocked'), sat = !bk && C.sat(l), ov = !bk && !sat && !!C.df[l.id]?.od, hd = lhid(l, m, r);
    const dim = hd ? ' hid' : !SC && F && !(inF(l.id) && inF(m.id)) ? ' dim' : '', cls = `${l.type}${bk ? ' bk' : ''}${sat ? ' sat' : ''}${ov ? ' ovd' : ''}${dim}${r > 0 ? ' cl' : ''}${r > 1 ? ' cl1' : ''}`;
    const tip = `${C.lbl[l.id]} → ${C.lbl[n.id]}: ${TYPES[l.type]}${l.lag ? `, lag ${lagTxt(l)}` : ''}, ${linkState(C, l)}${ov ? `, ${C.lbl[l.id]} is overdue` : ''}`, li = lines.length;
    if (only) {
      // On a feature's page: the row that stands for this line, by feature at both ends.
      const up = (i: Item) => i.type === 'task' ? i.parent : i.id, lkf = C.map[v.sel ?? '']?.type === 'feat' ? `${up(C.map[l.id]!)}>${up(n)}` : undefined;
      E.push(<path key={li} className={`e ${cls}`} data-lkey={`${l.id}>${n.id}`} data-lkm={`${l.id}>${m.id}`} data-lkf={lkf} d={pa} markerEnd={`url(#m${bk ? 'bk' : sat ? 'ok' : ov ? 'ovd' : l.type}${r > 0 ? 'c' : ''})`} />);
      // Its wide, clear twin takes the pointer and the focus.
      if (!hd) NH.push(<path key={li} className="mhit" data-lkey={`${l.id}>${n.id}`} data-lkm={`${l.id}>${m.id}`} data-lkf={lkf} data-li={li} d={pa} role="button" tabIndex={0} data-tip={sayLink(C, n, l)} aria-label={`${sayLink(C, n, l)} Show the link`} />);
      lines.push({ l, n, draw: draw!, R: R!, tg: null, th: null, i: li }); continue;
    }
    if (m.type === 'feat' ? tasksUnder(C, m).some(t => C.critE.has(l.id + '>' + t.id)) : C.critE.has(l.id + '>' + m.id)) uc.push({ li, dim, pa: pa! });
    E.push(<path key={li} className={`e ${cls}`} data-li={li} d={pa} markerEnd={`url(#m${bk ? 'bk' : sat ? 'ok' : ov ? 'ovd' : l.type}${r > 0 ? 'c' : ''})`}><title>{tip}</title></path>);
    let tg: GeoLine['tg'] = null, th: GeoLine['th'] = null;
    if (vis) {
      const tx = l.st === 'blocked' ? tag(l) : l.type + lagTxt(l), w = (tx.length * 8 + 10) * zf;
      tg = p => spot(p, w, li);
      if (v.tagsOn && v.linesOn || r > 0) {
        const p = tg(pts!); if (!dim.includes('hid')) keep(p, w, li);
        T.push(<span key={li} data-tip={tip} className={`tp lk ${cls}`} data-li={li} data-lk={n.id} data-from={l.id} role="button" tabIndex={0} aria-label={`Edit link: ${tip}`} style={{ left: p[0], top: p[1] }}>{tx}</span>);
      } else th = () => { const p = tg!(pts!), s = document.createElement('span'); s.className = `tp lk ${cls} tgh`; s.dataset.li = String(li); s.dataset.lk = n.id; s.dataset.from = l.id; s.title = tip; s.style.left = p[0] + 'px'; s.style.top = p[1] + 'px'; s.textContent = tx; return s };
    }
    lines.push({ l, n, draw: draw!, R: R!, tg, th, i: li });
    if (hd) continue;
    R!.ks.forEach((k, j) => {
      const lim = R!.lim[k]; if (!k || !lim || lim[2] - lim[1] < 1) return; const [x1, y1] = R!.p[j]!, [x2, y2] = R!.p[j + 1]!, vv = 'xab'.includes(k), adj = !!(l.nudge as Record<string, number> | undefined)?.[k];
      NH.push(<line key={li + k} className={`lnh ${vv ? 'v' : 'h'}`} data-li={li} data-k={k} x1={x1} y1={y1} x2={x2} y2={y2}><title>{v.ro ? tip : `${tip}. Drag ${vv ? 'left or right' : 'up or down'} to nudge this line${adj ? '; double-click to put it back' : ''}`}</title></line>);
    });
  }
  const GS = drawHidden(K, lk, gr, E, T, spot, keep);
  return { uc, NH, E, T, lines, GS };
}

/** The sprint filter's hidden work (#552): each via line with its "via" tag (in E and T, tags placed by spot and kept
 * with keep, as link tags are), and each row's ghosts, returned. */
function drawHidden({ C, v, zf, RH, cy, occ }: Base, { vias, xvis }: Links, gr: GhostRow[], E: ReactNode[], T: ReactNode[], spot: Spot, keep: (p: [number, number], w: number, li: number) => void) {
  const nm = (id: string) => `${C.lbl[id]} ${C.map[id]!.name || 'Untitled'}`, why = (id: string) => { const t = whyHidden(C, v, C.map[id]!).tip; return t && t + ', ' };
  /** How much of the bars, markers and date text (occ) a tag w wide centred on x, y would cover. */
  const cover = (x: number, y: number, w: number) => {
    let s = 0;
    for (const r of [Math.floor(y / RH) - 1, Math.floor(y / RH), Math.floor(y / RH) + 1]) {
      const o = occ[r]; if (!o) continue;
      s += Math.max(0, Math.min(x + w / 2, o[1]) - Math.max(x - w / 2, o[0])) * Math.max(0, 8 * zf + RH / 2 - 7 * zf - Math.abs(y - cy(r))) / 100;
    }
    return s;
  };
  vias.forEach((x, i) => {
    const c = xvis(x.a, x.b); if (c === null) return;
    const tip = `${C.lbl[x.a]} → ${C.lbl[x.b]} through work the filter hides: ${x.via.slice(0, GHOSTS).map(id => { const w = whyHidden(C, v, C.map[id]!).word; return nm(id) + (w ? ` (${w})` : '') }).join(', ')}${x.via.length > GHOSTS ? `, +${x.via.length - GHOSTS} more` : ''}`;
    const tx = `via ${C.lbl[x.via[0]!]}${x.via.length > 1 ? ` +${x.via.length - 1}` : ''}`, w = (tx.length * 7 + 10) * zf, li = -1 - i, p = spot(x.pts!, w, li, (tx, ty) => cover(tx, ty, w));
    if (!c) keep(p, w, li);
    E.push(<path key={`v${x.a}>${x.b}`} className={`e via${c}`} d={x.pa} markerEnd="url(#mvia)"><title>{tip}</title></path>);
    T.push(<span key={`v${x.a}>${x.b}`} data-tip={tip} role="img" aria-label={tip} className={`tp vtg${c}`} data-via={x.b} style={{ left: p[0], top: p[1] }}>{tx}</span>);
  });
  const GS: ReactNode[] = [];
  for (const r of gr) {
    const ends = r.ends.map(g => ({ g, c: xvis(g.id, g.o) })).filter((e): e is { g: GhostEnd; c: string } => e.c !== null); if (!ends.length) continue;
    const y = cy(r.row), t = ends[0]!.g.l.type, dim = ends.every(e => e.c) ? ' dim' : '', ins = ends.every(e => !e.g.out), one = ins || ends.every(e => e.g.out);
    // The stub runs from the shown item to its ghosts, or from them into it; mixed, it has no arrowhead.
    E.push(<path key={`g${r.row}${r.side}`} className={`e ${t} gs${dim}`} d={ins ? `M${r.x},${y}H${r.sx}` : `M${r.sx},${y}H${r.x}`} markerEnd={one ? `url(#m${t})` : undefined} />);
    const tip = (g: GhostEnd) => `${nm(g.o)}: ${why(g.o)}hidden by the filter. ${g.out ? `It waits on ${C.lbl[g.id]}` : `${C.lbl[g.id]} waits on it`} (${TYPES[g.l.type]}). Click to open it`;
    const more = ends.slice(GHOSTS).map(e => e.g.o), mt = `${more.length} more hidden by the filter: ${more.map(id => ghostTxt(C, v, id)).join(', ')}`;
    GS.push(<div key={`g${r.row}${r.side}`} className={`gcaps ${r.side}`} style={{ left: r.x, top: y }}>
      {ends.slice(0, GHOSTS).map(({ g, c }) => <button key={g.o + (g.out ? '>' : '<')} type="button" className={`gcap${c}`} data-ghost={g.o} data-tip={tip(g)} aria-label={tip(g)}>{ghostTxt(C, v, g.o)}</button>)}
      {more.length ? <span className={`gcap more${dim}`} data-tip={mt} role="img" aria-label={mt}>{`+${more.length}`}</span> : null}
    </div>);
  }
  return GS;
}

/** Step headers and their resize edges, the gap lines and the Releases row; BG gets the gap and release lines. */
function mapHeader({ C, only, tail, rows, zf, W, N, FV, LW0, LW, X0, NC, vs, ex, cws, w0, SM, stOwn, step, bx, H, F, selRel, RL, rcol, rgs, RRH }: Ctx, BG: ReactNode[]) {
  const per = Array<number>(N + 2).fill(0), lateS = Array<number>(N + 2).fill(0); (only ? rows.filter((r): r is Item => r.type === 'task') : C.order).forEach(t => { if (FV && !FV.has(t.id)) return; per[step(t.id)]!++; const f = C.df[t.id]!; if (f.ls || f.od) lateS[step(t.id)]!++ });
  // Step headers and their resize edges; each step's column line down the chart and the Releases row.
  // Column edges are positional: the nth line is the nth edge.
  // eslint-disable-next-line @eslint-react/no-array-index-key
  const CL = (p: string) => ex.map((x, i) => <i key={p + i} className="colln" style={{ left: x }}></i>);
  const stTitle = (k: number) => `Drag to resize step ${k}${stOwn(k) ? ' (its own width)' : ''}. ${kl('Shift drag')} resizes every step without its own width. Double-click to reset it`;
  const cols = vs.map((k, ci) => {
    const gp = ci > 0 && vs[ci - 1] !== k - 1; if (gp) BG.push(<div key={'gap' + k} className="gapl" style={{ left: ex[ci]! - 1, height: H }}></div>);
    const hn = k - vs[ci - 1]! - 1;
    return <div key={'ch' + k} data-tip={gp ? `${hn === 1 ? 'Step ' + (k - 1) + ' is' : 'Steps ' + (vs[ci - 1]! + 1) + ' to ' + (k - 1) + ' are'} hidden by the filter` : undefined} className={'ch' + (gp ? ' gap' : '')} data-step={k} style={{ width: cws[ci] }}><b>{`Step ${k}`}</b><span>{`${per[k]} ${per[k] === 1 ? 'task' : 'tasks'}`}{lateS[k] ? <>{' · '}<span className="ltc">{`${lateS[k]} late`}</span></> : null}</span></div>;
  });
  const stw = vs.map((k, i) => <Sep key={'stw' + k} cls="stw" o="v" tip={stTitle(k)} a={{ label: `Step ${k} width`, min: SM, now: w0[i]! }} data-ci={i} style={{ left: LW + X0 + ex[i + 1]! - 6 }} />);
  const last = vs[vs.length - 1]!, gw = only ? LW + X0 + ex[NC]! + tail * zf : LW + X0 + ex[NC]! + Math.max([...C.mss, ...C.exts].some(n => step(n.id) >= last) ? 120 : 28, RL.some(x => x.at >= last) ? 160 : 28) * zf;
  let RR: ReactNode = null;
  if (RL.length) {
    const x0 = LW + X0, TW2 = 18 * zf, TG = Math.max(6 * zf, 24 - TW2), gs = [...rgs].sort((a, b) => a[0] - b[0]).map(([k, xs]) => { const w = xs.length * TW2 + (xs.length - 1) * TG; return { xs, gx: x0 + k, l: x0 + k - w / 2, w } });
    const nm = (x: RelStat) => x.r.name || 'Untitled release', st = (x: RelStat) => x.r.status === 'released' ? 'Released' : x.od ? `Overdue ${x.od}d` : x.rk ? 'At risk' : x.due != null ? 'Due ' + fd(x.due) : RST[x.r.status]!;
    const why = (x: RelStat) => [x.after!.length ? `${x.after!.map(t => C.lbl[t.id]).join(', ')} due after the release date` : '', x.xlate!.length ? `waits on ${x.xlate!.map(d => C.lbl[d]).join(', ')}, expected after it` : ''].filter(Boolean).join('; ');
    const tip = (x: RelStat) => `${nm(x)}: ${RST[x.r.status]}${x.due != null ? `, due ${fd(x.due)}` : ''}${x.od ? `. Overdue by ${days(x.od)}` : ''}${x.rk ? `. At risk: ${why(x)}` : ''}. ${x.done} of ${pl(x.ts.length, 'task')} done. ${relLeft(x).map(p => p.t).join(', ') || 'Nothing left to do'}. Last task lands in step ${x.land}${x.at > x.land ? `; pinned to ${gateTxt(x.at)}` : ''}. Click to show what it still needs on the map, drag to move it`;
    const dimR = (x: RelStat) => selRel ? x.r.id !== selRel : !!F && ![...x.ids].some(id => F.has(id));
    const rgc = (x: RelStat) => `rgl ${x.r.status}${x.od ? ' late' : ''}${selRel === x.r.id ? ' on' : ''}${dimR(x) ? ' dim' : ''}`;
    const ty = rcol ? (RRH - 1 - 15 * zf) / 2 : 5 * zf, M: ReactNode[] = [];
    gs.forEach((g, j) => {
      g.xs.forEach((x, i) => {
        M.push(<i key={'rg' + x.r.id} className={rgc(x)} data-rg={x.r.id} style={{ left: g.gx - zf, top: ty + 15 * zf, height: RRH - 1 - ty - 15 * zf }}></i>,
          <button key={'rm' + x.r.id} data-tip={tip(x)} className={`rmk ${x.r.status}${x.od ? ' late' : x.rk ? ' risk' : ''}${selRel === x.r.id ? ' on' : ''}${dimR(x) ? ' dim' : ''}`} data-rmk={x.r.id} aria-label={tip(x)} style={{ left: g.l + i * (TW2 + TG), top: ty }}></button>);
      });
      if (rcol) return;
      const lx = g.l + g.w + 5 * zf, mx = (gs[j + 1] ? gs[j + 1]!.l - 8 * zf : gw - 4 * zf) - lx, one = g.xs.length === 1;
      M.push(<div key={'rml' + g.gx} className="rml" aria-hidden="true" style={{ left: lx, top: 4 * zf, maxWidth: Math.max(0, mx) }}>{g.xs.map(x => <span key={x.r.id} data-tip={tip(x)} className={`rmn${one ? ' r2' : ''}${dimR(x) ? ' dim' : ''}`} data-rmk={x.r.id}><b>{nm(x)}</b>{' '}<span>{x.od || x.rk ? <><span className="ltc">{st(x)}</span>{x.r.status === 'released' ? '' : ' · ' + relLeftShort(x)}</> : st(x) + (x.r.status === 'released' ? '' : ' · ' + relLeftShort(x))}</span></span>)}</div>);
    });
    RL.forEach(x => { if (x.at) BG.push(<div key={'rgl' + x.r.id} className={rgc(x)} data-rg={x.r.id} style={{ left: bx(x.at) - zf, height: H }}></div>) });
    const nd = RL.filter(x => !x.land), rd = RL.filter(x => x.r.status === 'released').length;
    RR = <div className="hrl" style={{ height: RRH }}><div className="rlg" style={{ left: x0, width: ex[NC]! + 1 }}>{CL('r')}</div>{M}
      <SecRow tog="__rel" cls="rlh" open={!rcol} name="Releases" meta={`${rd} of ${RL.length} released`} style={{ width: LW, paddingLeft: rowPad(0, W, zf) }} extra={lbHtml(LW0, W, false)} tip={nd.length ? nd.map(x => `${nm(x)} has no tasks yet, so it isn't on the map`).join('. ') : `${rcol ? 'Show' : 'Hide'} release names and dates`} /></div>;
  }
  return { CL, cols, stw, gw, RR };
}

/** Sizes, the lines and what their routes read (key): the part a change to critOn or msel doesn't redo. The map reruns
 * mapRoutes() only when key changes. */
interface MapPre { K: Base; lk: Links; gr: GhostRow[]; key: string }
export function mapPre(S: Plan, C: Computed, v: LinkV, sz: Sizes, W: number, KW0: number, oo: ReadonlyMap<string, string>, only: MapOnly | null = null): MapPre {
  const K = mapBase(S, C, v, sz, W, KW0, oo, only), lk = mapLinks(K); rowOcc(K);
  return { K, lk, gr: ghostRows(K, lk.gh), key: routeKey(K, lk.RT) };
}
/** The lines along routes made for the same key, and their tags. */
export function mapDraw({ K, lk, gr }: MapPre, RT: RouteTask[]) {
  bindRoutes(K, lk, RT);
  return { K, lk, dl: drawLinks(K, lk, gr) };
}
export type MapStage = ReturnType<typeof mapDraw>;
/** All three at once. */
export function mapStage(S: Plan, C: Computed, v: LinkV, sz: Sizes, W: number, KW0: number, oo: ReadonlyMap<string, string>) {
  const p = mapPre(S, C, v, sz, W, KW0, oo);
  return mapDraw(p, mapRoutes(p));
}

/** cmp: the baseline comparison (#335), drawn in its own layer over the bars. */
export function layoutMap({ K: K0, lk, dl }: MapStage, sv: StyleV, cmp: Comparison | null): Layout {
  const K: Ctx = { ...K0, v: { ...K0.v, ...sv } }, { W, only, zf, N, X0, LW0, LW, FV, NC, RH, CW0, CW, w0, ex, cu, cx, vs, SH, RRH, PM, rows, body, TLg, H, F, rx, SC } = K;
  const { L, B, BG, G, pt } = mapRows(K, lk.hid), { NH, E, T, lines } = dl, { CL, cols, stw, gw, RR } = mapHeader(K, BG);
  const U = sv.critOn ? dl.uc.map(({ li, dim, pa }) => <path key={'u' + li} className={`e u${dim}`} data-li={li} d={pa} />) : [];
  const rz = TLg.open && TLg.list.length ? <Sep cls="tlrz" o="h" tip="Drag to resize the timeline. Double-click to reset it" a={{ label: 'Timeline height', min: Math.min(TLMIN, TLg.bh), max: tlMax(), now: TLg.bh }} /> : null;
  const empty = FV ? <p className="empty">Nothing matches the filter. <button className="lnk2" data-fp="all">Show all</button></p> : <p className="empty">Add an objective to start.</p>;
  const chart = <div className="chart" style={{ left: LW + X0, top: only ? SH - 1 : undefined, width: ex[NC]! + 1, height: H }}>{CL('c')}{BG}
    <svg className="edges" width={ex[NC]} height={H} aria-hidden="true"><Defs />{G}{U}{E}</svg>
    <svg className={only ? 'edges mhits' : 'edges lnhs'} width={ex[NC]} height={H} aria-hidden={only ? undefined : true}>{NH}</svg>{cmp ? cmpLayer(K, cmp) : null}{B}{dl.GS}{T}</div>;
  const bodyEl = only ? <>
    <div className="hdr"><div className="hst" style={{ minHeight: SH - 2 }}><div style={{ flex: 'none', width: X0 }}></div>{cols}</div></div>
    <div style={{ height: H }}></div>{chart}
  </> : <>
    <div className="hdr">
      <div className="hst" style={{ minHeight: SH - 2 }}><div className="corner" style={{ width: LW }}>Work breakdown{lbHtml(LW0, W, true)}</div><div style={{ flex: 'none', width: X0 }}></div>{cols}{stw}</div>
      <Timeline rows={rows} W={W} LW={LW} full={false} flat={PM} body={body} rz={rz} />
      {RR}
    </div>
    <div className="labels" style={{ width: LW, minHeight: H }}>{L.length ? L : empty}{lbHtml(LW0, W, false)}</div>
    {chart}
  </>;
  const cls = 'grid' + (LW0 < LBNARROW ? ' lbn' : '') + (SC || (rx && F) ? ' sfo' : '');
  const geo: Geo = { W, LW, LW0, X0, CW, CW0, w0, ex: [...ex, ex[NC]! + CW], cu, cx, H, N, HH: only ? SH - 1 : SH + TLg.h + RRH, vs, RH, pt, lines, TB: TLg.tb, TBH: TLg.bh, tx: TLg.tx, gw, ids: rows.map(r => r.id) };
  return { body: bodyEl, style: { width: gw, '--z': zf } as CSSProperties, cls, geo, tlTx: TLg.tx };
}
