// What the High-level roadmap (#397) draws, pure so it can be tested and frozen into a saved Status report: each entry
// resolved against the plan (a linked one's dates, name and RAG follow it live), the visible range, the overall RAG,
// and the layout in pixels. surfaces/RoadmapChart.tsx draws from these.
import { dn, RST, uNext, uStart, XSL } from './core';
import { lateHeld, tasksUnder, tlDates } from './compute';
import { tlUnits, type TlUnit } from './timeline';
import type { Rag } from './report';
import type { Computed, Item, Plan, RmEntry, RmKind, RmView, RmZoom, Roadmap } from './types';

/** An entry as drawn: a and b its first and last day (a marker's are the same; null when it has no date). rag: its
 * status; auto when it comes from the plan. gone: linked, but every item it pointed to is deleted. open: the linked
 * ids still there. state: the marker's look (reached, late, risk, released, active, open, decided). */
export interface RmShown {
  id: string; kind: RmKind; label: string; sub: string; a: number | null; b: number | null; color: string;
  rag: Rag; auto: boolean; linked: boolean; gone: boolean; open: string[]; state: string;
}
export interface RmLaneShown { id: string; name: string; color: string; folded: boolean; entries: RmShown[] }
/** The whole roadmap as drawn: lanes, the range lo to hi (day numbers, hi exclusive), the status day T. */
export interface RmShownAll { lanes: RmLaneShown[]; rag: Rag; auto: boolean; lo: number; hi: number; T: number; zoom: RmZoom }

const RANK: Record<Rag, number> = { green: 0, amber: 1, red: 2 };
const worst = (rs: Iterable<Rag>) => { let w: Rag = 'green'; for (const r of rs) if (RANK[r] > RANK[w]) w = r; return w };

/** A linked bar's dates: the first and last date of the work under its items (as the Gantt dates them), null when none. */
export function rollup(C: Computed, ids: readonly string[]): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (const id of ids) { const n = C.map[id]; if (n) for (const d of tlDates(C, n)) { if (d < lo) lo = d; if (d > hi) hi = d } }
  return lo === Infinity ? null : [lo, hi];
}

/** An item's RAG from the plan: late or blocked work is red, work at risk or held up by late work amber, else green. */
export function itemRag(C: Computed, n: Item): Rag {
  let r: Rag = 'green';
  for (const t of n.type === 'obj' || n.type === 'feat' ? tasksUnder(C, n) : [n]) {
    if (C.done(t.id)) continue;
    const f = C.df[t.id] ?? {};
    if (f.od || f.ls || t.status === 'blocked') return 'red';
    if (f.rk || t.status === 'atrisk' || lateHeld(C, t.id)) r = 'amber';
  }
  return r;
}

/** The whole plan's RAG by the same rule: the worst of its tasks, milestones and externals. A new Status report's default. */
export const planRag = (C: Computed): Rag => worst([...C.order, ...C.mss, ...C.exts].map(n => itemRag(C, n)));

const join = (...xs: (string | undefined)[]) => xs.filter(Boolean).join(' · ');
const decSub = (open: boolean, from?: string) => join(open ? 'Decision open' : 'Decided', from ? 'from ' + from : '');

/** What a linked entry takes from the plan, or null when none of its items is left. */
function fromPlan(S: Plan, C: Computed, e: RmEntry, ids: string[]): Pick<RmShown, 'label' | 'sub' | 'a' | 'b' | 'rag' | 'state'> | null {
  const id = ids[0]!;
  if (e.kind === 'rel') {
    const rs = C.rel.find(x => x.r.id === id); if (!rs) return null;
    const a = dn(rs.r.due) ?? rs.due ?? null;
    return { label: rs.r.name, sub: RST[rs.r.status] ?? '', a, b: a, rag: rs.od || rs.blk ? 'red' : rs.rk ? 'amber' : 'green', state: rs.r.status === 'released' ? 'released' : rs.od ? 'late' : rs.r.status };
  }
  if (e.kind === 'dec') {
    const d = S.decisions?.find(x => x.id === id); if (!d) return null;
    const open = d.status === 'proposed', a = dn(d.date);
    return { label: d.title || 'Untitled decision', sub: decSub(open, e.from), a, b: a, rag: open ? 'amber' : 'green', state: open ? 'open' : 'decided' };
  }
  const ns = ids.map(x => C.map[x]).filter((n): n is Item => !!n);
  if (!ns.length) return null;
  const rag = worst(ns.map(n => itemRag(C, n)));
  if (e.kind === 'bar') {
    const r = rollup(C, ns.map(n => n.id));
    return { label: ns.length > 1 ? `${ns[0]!.name} + ${ns.length - 1} more` : ns[0]!.name, sub: '', a: r?.[0] ?? null, b: r?.[1] ?? null, rag, state: '' };
  }
  const n = ns[0]!, a = dn(n.due) ?? dn(n.doneOn), f = C.df[n.id] ?? {};
  const state = C.done(n.id) ? 'reached' : f.od || f.ls ? 'late' : f.rk || n.status === 'atrisk' ? 'risk' : '';
  return { label: n.name, sub: n.type === 'ext' ? join(n.team, n.ref, XSL[n.status]) : C.done(n.id) ? 'Reached' : '', a, b: a, rag, state };
}

/** One entry as drawn. A linked one follows the plan, falling back to its own dates while the plan has none. dec:
 * whether you may see the Decision log; when you may not, a linked decision is a plain "Decision" at its own date,
 * with nothing from the log (its title, state or the name it had). */
export function showEntry(S: Plan, C: Computed, e: RmEntry, laneColor: string, dec: boolean): RmShown {
  const own = { a: dn(e.start), b: e.kind === 'bar' ? dn(e.end) ?? dn(e.start) : dn(e.start) };
  const base = { id: e.id, kind: e.kind, color: e.color ?? laneColor, linked: !!e.links };
  if (e.links && e.kind === 'dec' && !dec) return { ...base, ...own, label: 'Decision', sub: '', rag: 'green', auto: false, gone: false, open: [], state: '' };
  if (e.links) {
    const open = e.links.filter(x => e.kind === 'rel' ? S.releases.some(r => r.id === x) : e.kind === 'dec' ? S.decisions?.some(d => d.id === x) : !!C.map[x]);
    const p = open.length ? fromPlan(S, C, e, open) : null;
    if (p) return { ...base, ...p, label: e.label || p.label, a: p.a ?? own.a, b: p.b ?? own.b, rag: e.rag ?? p.rag, auto: !e.rag, gone: false, open };
    return { ...base, ...own, label: e.label || e.was || 'Deleted item', sub: 'Its plan item was deleted', rag: e.rag ?? 'green', auto: false, gone: true, open: [], state: 'gone' };
  }
  const open = e.kind === 'dec' ? e.dec !== 'decided' : false;
  const sub = e.kind === 'ext' ? join(e.team, e.ref, XSL[e.xs ?? 'pending']) : e.kind === 'dec' ? decSub(open, e.from) : '';
  const state = e.kind === 'dec' ? (open ? 'open' : 'decided') : e.kind === 'ext' && e.xs === 'delivered' ? 'reached' : '';
  return { ...base, ...own, label: e.label || 'Untitled', sub, rag: e.rag ?? (open ? 'amber' : 'green'), auto: false, gone: false, open: [], state };
}

/** The unit a zoom's columns are, and how many of them it shows at least. */
const UNIT: Record<RmZoom, [string, number]> = { month: ['month', 6], quarter: ['quarter', 4], year: ['year', 2] };

/** The roadmap as drawn on day T, viewed as `view` says: its range is the one set, else the entries and today with a
 * unit to spare each side, within ten years of T. The overall RAG is the one set, else the worst of the entries in
 * range. dec: whether you may see the Decision log (showEntry); drop leaves linked decisions out altogether while you
 * may not (a saved report's copy). */
export function showRoadmap(S: Plan, C: Computed, rm: Roadmap, T: number, o: { view?: RmView; dec: boolean; drop?: boolean }): RmShownAll {
  const view = o.view ?? { zoom: 'month', range: null }, folded = new Set(view.folded);
  const lanes = rm.lanes.map(l => ({ id: l.id, name: l.name, color: l.color, folded: folded.has(l.id), entries: [] as RmShown[] }));
  const at = new Map(lanes.map(l => [l.id, l]));
  for (const e of rm.entries) {
    const l = at.get(e.lane);
    if (l && !(o.drop && !o.dec && e.kind === 'dec' && e.links)) l.entries.push(showEntry(S, C, e, l.color, o.dec));
  }
  const [u, min] = UNIT[view.zoom], all = lanes.flatMap(l => l.entries);
  let lo: number, hi: number;
  if (view.range) { lo = dn(view.range.from)!; hi = dn(view.range.to)! + 1 } else {
    const ds = [T, ...all.flatMap(x => [x.a, x.b]).filter((d): d is number => d !== null)];
    lo = uStart(Math.max(T - 3653, Math.min(...ds)), u); hi = uNext(uStart(Math.min(T + 3653, Math.max(...ds)), u), u);
    let k = 0; for (let x = lo; x < hi; x = uNext(x, u)) k++;
    while (k++ < min) hi = uNext(hi, u);
  }
  const shown = all.filter(x => x.a !== null && x.a < hi && (x.b ?? x.a) >= lo);
  return { lanes, rag: rm.rag ?? worst(shown.map(x => x.rag)), auto: !rm.rag, lo, hi, T, zoom: view.zoom };
}

// ------------------------------------------------------------------ layout, in CSS pixels
/** Sizes: label column (narrower on a phone), header, bar height and gap, a marker row, lane padding, a folded lane, the width a character of
 * small text takes on average (to keep labels from overlapping without measuring them). */
export const RMS = { LW: 184, LW_NARROW: 124, HEAD: 48, BAR: 24, GAP: 6, MK: 56, PAD: 10, FOLD: 36, FOLD_NARROW: 64, CH: 6.4, MIN_H: 44 };
/** Pixels per day at each zoom, the least: the chart stretches to fill a wider box. */
export const RM_PPD: Record<RmZoom, number> = { month: 3.4, quarter: 1.3, year: 0.45 };

/** x and w: a bar's left and width, a marker's centre (w 0); lx: how far a marker's label is moved to stay inside;
 * inside: a bar's label fits in the bar (else it sits just after it, and counts as part of the bar). */
export interface RmPlaced { e: RmShown; x: number; w: number; y: number; lx: number; cut: boolean; inside: boolean }
/** A bar's label inside it needs room for the RAG dot before it and the arrow head after it. */
export const LBL_IN = 30, LBL_OUT = 6;
export interface RmLaneLaid { lane: RmLaneShown; y: number; h: number; placed: RmPlaced[]; off: number }
export interface RmLayout { lw: number; ppd: number; span: number; H: number; lanes: RmLaneLaid[]; units: TlUnit[]; tx: number | null; x: (d: number) => number }

/** Puts each extent [a, b) on the first row it fits in, returning its row. */
function packer() {
  const ends: number[] = [];
  return (a: number, b: number) => { let r = ends.findIndex(e => e + 8 <= a); if (r < 0) { r = ends.length; ends.push(b) } else ends[r] = b; return r };
}

/** Where everything goes for a chart area `width` wide (the label column included); tw: a label's width in pixels. Bars stack in rows within their
 * lane, markers in rows under them, each kept clear of its neighbours' labels; entries out of range count as `off`. */
export function rmLayout(v: RmShownAll, width: number, tw: (s: string) => number = s => s.length * RMS.CH): RmLayout {
  // On a phone the lane column narrows and a lane's name goes under its buttons, so a folded lane is taller.
  const { HEAD, BAR, GAP, MK, PAD, MIN_H } = RMS, narrow = width < 640, lw = narrow ? RMS.LW_NARROW : RMS.LW, FOLD = narrow ? RMS.FOLD_NARROW : RMS.FOLD;
  const ppd = Math.max(RM_PPD[v.zoom], (width - lw) / (v.hi - v.lo)), span = Math.round((v.hi - v.lo) * ppd);
  const x = (d: number) => (d - v.lo) * ppd;
  const tx = v.T >= v.lo && v.T < v.hi ? x(v.T) + ppd / 2 : null;
  let y = HEAD;
  const lanes = v.lanes.map(lane => {
    const inR = lane.entries.filter(e => e.a !== null && e.a < v.hi && (e.b ?? e.a) >= v.lo), off = lane.entries.length - inR.length;
    if (lane.folded) { const l = { lane, y, h: FOLD, placed: [], off: lane.entries.length }; y += FOLD; return l }
    const bars = inR.filter(e => e.kind === 'bar').sort((a, b) => a.a! - b.a!), mks = inR.filter(e => e.kind !== 'bar').sort((a, b) => a.a! - b.a!);
    const placed: RmPlaced[] = [], pb = packer(), pm = packer();
    let rows = 0, mrows = 0;
    for (const e of bars) {
      const x0 = Math.max(0, x(e.a!)), x1 = Math.min(span, x(e.b! + 1)), w = Math.max(8, x1 - x0), t = tw(e.label), inside = t + LBL_IN <= w;
      const r = pb(x0, x0 + (inside ? w : w + LBL_OUT + t)); rows = Math.max(rows, r + 1);
      placed.push({ e, x: x0, w, y: y + PAD + r * (BAR + GAP), lx: 0, cut: x(e.a!) < 0 || x(e.b! + 1) > span, inside });
    }
    const my = y + PAD + rows * (BAR + GAP);
    for (const e of mks) {
      const cx = x(e.a!) + ppd / 2, half = Math.max(10, Math.max(tw(e.label), tw(e.sub)) / 2 + 4);
      let lx = Math.max(half - cx, Math.min(0, span - cx - half));
      // A label across the Time now line is hard to read: slide it to the marker's side of the line, if it still fits.
      if (tx !== null && Math.abs(cx - tx) > 8 && cx + lx - half < tx && cx + lx + half > tx) {
        const m = cx > tx ? tx - cx + half + 4 : tx - cx - half - 4;
        if (cx + m - half >= 0 && cx + m + half <= span) lx = m;
      }
      const r = pm(cx + lx - half, cx + lx + half); mrows = Math.max(mrows, r + 1);
      placed.push({ e, x: cx, w: 0, y: my + r * MK, lx, cut: false, inside: false });
    }
    const h = Math.max(MIN_H, PAD * 2 + rows * (BAR + GAP) + mrows * MK - (mrows ? 0 : rows ? GAP : 0));
    const l = { lane, y, h, placed, off };
    y += h;
    return l;
  });
  const [u] = UNIT[v.zoom], units = tlUnits({ z: { top: 'year', bot: u }, lo: v.lo, hi: v.hi, T: v.T }).filter(c => v.zoom !== 'year' || c.cls === 'lo');
  return { lw, ppd, span, H: y, lanes, units, tx, x };
}
