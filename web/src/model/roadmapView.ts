// What the High-level roadmap (#397) draws, pure so it can be tested and frozen into a saved Status report: each entry
// resolved against the plan (a linked one's dates, name and RAG follow it live), the visible range, the overall RAG,
// and the layout in pixels: entries stacked clear of each other unless placed by hand (#554), lines, and the arrows
// between entries. surfaces/RoadmapChart.tsx draws from these.
import { isoDay } from '../../../shared/dates';
import { dn, fd, fr, RST, uNext, uStart, XSL } from './core';
import { lateHeld, tasksUnder, tlDates } from './compute';
import { grpOrderOk, grpSet, isGrp } from './grpDates';
import { isKey, isMark, MIN_LANE, RM_LINE_Y, RM_SIZE } from './roadmap';
import { tlUnits, type TlUnit } from './timeline';
import type { Rag } from './report';
import type { Computed, Item, Plan, RmArrow, RmBarShape, RmDash, RmEnds, RmEntry, RmFill, RmKind, RmLabelAt, RmSymShape, RmView, RmZoom, Roadmap } from './types';

/** An entry as drawn: a and b its first and last day (a marker's are the same; null when it has no date). rag: its
 * status; auto when it comes from the plan. gone: linked, but every item it pointed to is deleted. open: the linked
 * ids still there. state: the marker's look (reached, late, risk, released, active, open, decided).
 * How it looks (#554) is the entry's own (RmEntry), each optional so a Status report saved before draws as it did;
 * paint: a marker's, symbol's, note's or line's own colour (absent: its usual look). grp: a linked bar over objectives
 * and features only (#557), whose dates are theirs: dragging it changes their Start and Due (barDrag).
 * #571, each optional as well: when, a key date's day in words, leading its second line ("Jan 12", "Needed by Jan 7");
 * quiet, that second line (when and sub) is kept off the chart, where a marker shows only its name unless asked for
 * more: the key dates list and its tooltip say the rest; pct, how much of the work under a linked bar is done, 0 to
 * 100; own, linked, yet its date is the entry's own to move (an open decision's Needed by); short, a marker's or
 * symbol's name as the chart draws it when that isn't its whole name: the short one it was given, else the name cut at
 * a word (clipName); sets, a linked release, milestone or external, whose day is the plan's Due: moving it across
 * changes that, after you confirm (markDrag). */
export interface RmShown {
  id: string; kind: RmKind; label: string; sub: string; a: number | null; b: number | null; color: string;
  rag: Rag; auto: boolean; linked: boolean; gone: boolean; open: string[]; state: string; grp?: true;
  y?: number; y2?: number; h?: number; paint?: string; ink?: string; shape?: RmBarShape | RmSymShape; fill?: RmFill;
  lp?: RmLabelAt; dates?: boolean; z?: number; dash?: RmDash; ends?: RmEnds;
  when?: string; quiet?: true; pct?: number; own?: true; short?: string; sets?: true;
}
/** A marker's state as a glyph beside it (colour is never the only cue). */
export const RM_GLYPH: Record<string, string> = { reached: 'check', decided: 'check', released: 'check', late: 'alert', risk: 'alert', open: 'clock', gone: 'unlink' };
/** A marker's name is cut to this many characters, once it is more than a few over (cutting a word to add "…" gains
 * nothing). */
const NAME_MAX = 26, NAME_OVER = 4;
/** A name cut at a word to fit beside a marker (#571), with an ellipsis; a short one comes back as it is. */
export function clipName(s: string, max = NAME_MAX) {
  if (s.length <= max + NAME_OVER) return s;
  const head = s.slice(0, max + 1), sp = head.lastIndexOf(' ');
  return (sp >= max / 2 ? head.slice(0, sp) : head.slice(0, max)).replace(/[\s.,;:·-]+$/, '') + '…';
}
/** The name the chart draws for an entry. */
export const chartName = (e: Pick<RmShown, 'label' | 'short'>) => e.short ?? e.label;
/** A lane as drawn; h: its height set by hand, the least it is (RmLane). */
export interface RmLaneShown { id: string; name: string; color: string; fill?: string; h?: number; folded: boolean; entries: RmShown[] }
/** The whole roadmap as drawn: lanes, the arrows between entries, the range lo to hi (day numbers, hi exclusive), the
 * status day T. */
export interface RmShownAll { lanes: RmLaneShown[]; arrows?: RmArrow[]; rag: Rag; auto: boolean; lo: number; hi: number; T: number; zoom: RmZoom }

const RANK: Record<Rag, number> = { green: 0, amber: 1, red: 2 };
const worst = (rs: Iterable<Rag>) => { let w: Rag = 'green'; for (const r of rs) if (RANK[r] > RANK[w]) w = r; return w };

/** The first and last date of the work under items (as the Gantt dates them), null when none. */
export function rollup(C: Computed, ids: readonly string[]): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (const id of ids) { const n = C.map[id]; if (n) for (const d of tlDates(C, n)) { if (d < lo) lo = d; if (d > hi) hi = d } }
  return lo === Infinity ? null : [lo, hi];
}

/** One linked item's span on a bar (#557): an objective's or feature's own Start and Due, an end it hasn't set taken from
 * the roll-up of its work (rollup), kept so the span never turns round; anything else, and an objective or feature
 * with no dates of its own, its roll-up. null when it has no date at all. */
export function itemSpan(C: Computed, n: Item): [number, number] | null {
  const r = rollup(C, [n.id]), g = isGrp(n) ? C.gd[n.id] : undefined;
  if (!g || !grpSet(g)) return r;
  const a = g.sb ?? (r ? Math.min(r[0], g.due!) : g.due!), b = g.due ?? (r ? Math.max(r[1], g.sb!) : g.sb!);
  return [Math.min(a, b), Math.max(a, b)];
}

/** A linked bar's dates (#557): the earliest to the latest of its items' spans (itemSpan), so a bar over objectives and
 * features follows their own Start and Due, and their roll-up while they have none (as before); null when none has a
 * date. */
export function barSpan(C: Computed, ns: readonly Item[]): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (const n of ns) { const s = itemSpan(C, n); if (s) { lo = Math.min(lo, s[0]); hi = Math.max(hi, s[1]) } }
  return lo === Infinity ? null : [lo, hi];
}

/** An objective's or feature's new Start and Due (YYYY-MM-DD) from dragging a linked bar. */
export interface GrpEdit { id: string; startBy: string; due: string }
/** What dragging a linked bar over objectives and features does to them (#557), da days at its start and db at its end:
 * - moved (da = db): each item's span (itemSpan, so one without dates gets them) shifts by the same days;
 * - its start dragged (db 0): the bar's new start N becomes the Start of the items that start where the bar does, and
 *   of any other that would start before N (the bar shrinking past it); the others keep theirs;
 * - its end dragged (da 0): the same with Due, at the bar's new end.
 * Returns each item that changes, with both its dates (an end that didn't move as it is stored), and the bar's new
 * span [a, b] for its own dates; null when the move would put an item's Due before its Start (GRP_ORDER), or the bar
 * has nothing to move. ids: the bar's open links; items that aren't objectives or features, or have no date, are left
 * alone. */
export function barDrag(C: Computed, ids: readonly string[], da: number, db: number): { edits: GrpEdit[]; a: number; b: number } | null {
  const ns = ids.map(id => C.map[id]).filter((n): n is Item => !!n && isGrp(n)), bar = barSpan(C, ns);
  if (!bar || (!da && !db)) return null;
  const move = da === db, N = bar[0] + da, M = bar[1] + db, edits: GrpEdit[] = [];
  if (N > M) return null;
  for (const n of ns) {
    const s = itemSpan(C, n); if (!s) continue;
    let [a, b] = s;
    if (move) { a += da; b += db }
    else if (da) a = a === bar[0] ? N : Math.max(a, N);
    else b = b === bar[1] ? M : Math.min(b, M);
    // Only an end that moved is written: one taken from the roll-up stays unset.
    const startBy = a === s[0] ? n.startBy : isoDay(a), due = b === s[1] ? n.due : isoDay(b);
    if (!grpOrderOk(startBy, due)) return null;
    if (startBy !== n.startBy || due !== n.due) edits.push({ id: n.id, startBy, due });
  }
  return { edits, a: N, b: M };
}

/** A linked release's, milestone's or external's new Due from moving its marker: the release's or item's id and name,
 * the day it shows now and the new one (YYYY-MM-DD). */
export interface DueEdit { id: string; rel: boolean; name: string; was: number; due: string }
/** What moving a linked release, milestone or external da days does (#571): its Due in the plan becomes the day it
 * shows now (its own Due, else the one its work gives a release, else when it was done) plus da, so the map, Grid,
 * Gantt and Releases follow. null when the entry isn't one of those, its item is gone, it has no day or doesn't move. */
export function markDrag(S: Plan, C: Computed, e: RmEntry, da: number): DueEdit | null {
  const id = e.links?.[0], sh = id && da ? showEntry(S, C, e, '', true) : null;
  if (!id || !sh?.sets || sh.a === null) return null;
  const rel = e.kind === 'rel', name = rel ? S.releases.find(r => r.id === id)?.name : C.map[id]?.name;
  return { id, rel, name: name || 'Untitled', was: sh.a, due: isoDay(sh.a + da) };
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
/** All a marker says beyond its name (#571): its day in words, then what the plan or the entry says of it. */
export const subText = (e: Pick<RmShown, 'when' | 'sub'>) => join(e.when, e.sub);
/** A marker's second line on the chart: all of that, unless it is kept off (quiet). */
export const subLine = (e: Pick<RmShown, 'when' | 'sub' | 'quiet'>) => e.quiet ? '' : subText(e);
/** A decision's own words: who it's needed from, after its state unless its day says that already (dated). */
const decSub = (open: boolean, from: string | undefined, dated: boolean) => join(dated ? '' : open ? 'Decision open' : 'Decided', from ? 'from ' + from : '');
/** Has the entry a day to say (#571)? A key date with a date. */
const dated = (e: RmEntry, a: number | null) => isKey(e.kind) && a !== null;
/** A key date's day in words: a decision's says whether it is still needed or made. */
const whenOf = (e: RmEntry, a: number | null, state: string) => !dated(e, a) ? undefined : e.kind !== 'dec' ? fd(a!) : state === 'decided' ? 'Decided ' + fd(a!) : 'Needed by ' + fd(a!);
/** An open decision's look on day T: late once its day has passed (#571). */
const decState = (open: boolean, a: number | null, T: number): Pick<RmShown, 'rag' | 'state'> =>
  !open ? { rag: 'green', state: 'decided' } : a !== null && a < T ? { rag: 'red', state: 'late' } : { rag: 'amber', state: 'open' };

/** What a linked entry takes from the plan, or null when none of its items is left. */
function fromPlan(S: Plan, C: Computed, e: RmEntry, ids: string[]): Pick<RmShown, 'label' | 'sub' | 'a' | 'b' | 'rag' | 'state' | 'pct' | 'own'> | null {
  const id = ids[0]!;
  if (e.kind === 'rel') {
    const rs = C.rel.find(x => x.r.id === id); if (!rs) return null;
    const a = dn(rs.r.due) ?? rs.due ?? null;
    return { label: rs.r.name, sub: RST[rs.r.status] ?? '', a, b: a, rag: rs.od || rs.blk ? 'red' : rs.rk ? 'amber' : 'green', state: rs.r.status === 'released' ? 'released' : rs.od ? 'late' : rs.r.status };
  }
  if (e.kind === 'dec') {
    const d = S.decisions?.find(x => x.id === id); if (!d) return null;
    // Still open, it is needed by the entry's own day (the log's date is when a decision was made); made, the log says when.
    const open = d.status === 'proposed', a = open ? dn(e.start) ?? dn(d.date) : dn(d.date) ?? dn(e.start);
    return { label: d.title || 'Untitled decision', sub: decSub(open, e.from, dated(e, a)), a, b: a, ...decState(open, a, C.T), ...(open ? { own: true as const } : {}) };
  }
  const ns = ids.map(x => C.map[x]).filter((n): n is Item => !!n);
  if (!ns.length) return null;
  const rag = worst(ns.map(n => itemRag(C, n)));
  if (e.kind === 'bar') {
    const r = barSpan(C, ns), ts = new Set(ns.flatMap(n => isGrp(n) ? tasksUnder(C, n) : [n]).map(t => t.id));
    let done = 0; for (const t of ts) if (C.done(t)) done++;
    return { label: ns.length > 1 ? `${ns[0]!.name} + ${ns.length - 1} more` : ns[0]!.name, sub: '', a: r?.[0] ?? null, b: r?.[1] ?? null, rag, state: '', ...(ts.size ? { pct: Math.round(done * 100 / ts.size) } : {}) };
  }
  const n = ns[0]!, a = dn(n.due) ?? dn(n.doneOn), f = C.df[n.id] ?? {};
  const state = C.done(n.id) ? 'reached' : f.od || f.ls ? 'late' : f.rk || n.status === 'atrisk' ? 'risk' : '';
  return { label: n.name, sub: n.type === 'ext' ? join(n.team, n.ref, XSL[n.status]) : C.done(n.id) ? 'Reached' : '', a, b: a, rag, state };
}

/** One entry as drawn on the plan's status day. A linked one follows the plan, falling back to its own dates while the
 * plan has none; a linked bar over objectives and features their own Start and Due, else the dates of their work
 * (barSpan), with how much of it is done; a key date knows its day in words, drawn under its name only when asked for
 * (dates), and an open decision past its day is late (#571). A marker's or symbol's name goes beside it unless set
 * elsewhere, drawn short (its own short name, else cut when long). dec:
 * whether you may see the Decision log; when you may not, a linked decision is a plain "Decision" at its own date,
 * with nothing from the log (its title, state or the name it had) or of the entry's own words for it. */
export function showEntry(S: Plan, C: Computed, e: RmEntry, laneColor: string, dec: boolean): RmShown {
  const out = shown(S, C, e, laneColor, dec);
  if (!isMark(e.kind)) return out;
  const hid = !!e.links && e.kind === 'dec' && !dec, s = (!hid && e.short) || clipName(out.label);
  if (s !== out.label) out.short = s;
  return out;
}
function shown(S: Plan, C: Computed, e: RmEntry, laneColor: string, dec: boolean): RmShown {
  const own = { a: dn(e.start), b: e.kind === 'bar' || e.kind === 'line' ? dn(e.end) ?? dn(e.start) : dn(e.start) };
  // Undefined fields leave the saved Status report's copy (JSON) as small as it was.
  // A key date's day leads its second line (when), so it takes no line of its own; that line stays off the chart
  // (quiet) unless the entry asks for it, so a row of markers reads as names.
  const key = isKey(e.kind), base = { id: e.id, kind: e.kind, color: e.color ?? laneColor, linked: !!e.links, y: e.y, y2: e.y2, h: e.h, paint: e.kind === 'bar' ? undefined : e.color,
    ink: e.ink, shape: e.shape, fill: e.fill, lp: e.lp ?? (isMark(e.kind) ? 'right' as const : undefined), dates: key ? undefined : e.dates, z: e.z, dash: e.dash, ends: e.ends, quiet: key && !e.dates ? true as const : undefined };
  if (e.links && e.kind === 'dec' && !dec) return { ...base, ...own, label: 'Decision', sub: '', rag: 'green', auto: false, gone: false, open: [], state: '' };
  if (e.links) {
    const open = e.links.filter(x => e.kind === 'rel' ? S.releases.some(r => r.id === x) : e.kind === 'dec' ? S.decisions?.some(d => d.id === x) : !!C.map[x]);
    const p = open.length ? fromPlan(S, C, e, open) : null;
    if (p) {
      const a = p.a ?? own.a, out: RmShown = { ...base, ...p, label: e.label || p.label, a, b: p.b ?? own.b, when: whenOf(e, a, p.state), rag: e.rag ?? p.rag, auto: !e.rag, gone: false, open };
      // A bar over objectives and features only, dated from them, is dragged to change their dates.
      if (e.kind === 'bar' && p.a !== null && open.every(x => isGrp(C.map[x]!))) out.grp = true;
      // A release's, milestone's or external's day is a Due in the plan, which moving it sets.
      if (a !== null && (e.kind === 'rel' || ((e.kind === 'ms' || e.kind === 'ext') && C.map[open[0]!]?.type === e.kind))) out.sets = true;
      return out;
    }
    // That its item is gone is always said.
    return { ...base, ...own, quiet: undefined, label: e.label || e.was || 'Deleted item', sub: 'Its plan item was deleted', rag: e.rag ?? 'green', auto: false, gone: true, open: [], state: 'gone' };
  }
  // A roadmap-only release or milestone is out or reached once marked so (done); nothing else can tell.
  const ds = e.kind === 'dec' ? decState(e.dec !== 'decided', own.a, C.T) : null, met = e.done ? (e.kind === 'rel' ? 'released' : 'reached') : '';
  const sub = e.kind === 'ext' ? join(e.team, e.ref, XSL[e.xs ?? 'pending']) : ds ? decSub(e.dec !== 'decided', e.from, dated(e, own.a)) : met === 'released' ? RST.released! : met ? 'Reached' : '';
  const state = ds ? ds.state : e.kind === 'ext' && e.xs === 'delivered' ? 'reached' : met;
  // A symbol may go without a name; a note or line says what it is.
  const untitled = e.kind === 'text' ? 'Text' : e.kind === 'line' ? 'Line' : e.kind === 'sym' ? '' : 'Untitled';
  return { ...base, ...own, label: e.label || untitled, sub, when: whenOf(e, own.a, state), rag: e.rag ?? ds?.rag ?? 'green', auto: false, gone: false, open: [], state };
}

/** The unit a zoom's columns are, how many of them it shows at least, and the unit of the header's top row. */
const UNIT: Record<RmZoom, [string, number, string]> = {
  day: ['day', 21, 'month'], week: ['week', 8, 'month'], month: ['month', 6, 'year'], quarter: ['quarter', 4, 'year'], year: ['year', 2, 'year'] };

/** The roadmap as drawn on day T, viewed as `view` says: its range is the one set, else the entries and today with a
 * unit to spare each side, within ten years of T. The overall RAG is the one set, else the worst of the entries in
 * range. dec: whether you may see the Decision log (showEntry); drop leaves linked decisions out altogether while you
 * may not (a saved report's copy). */
export function showRoadmap(S: Plan, C: Computed, rm: Roadmap, T: number, o: { view?: RmView; dec: boolean; drop?: boolean }): RmShownAll {
  const view = o.view ?? { zoom: 'month', range: null }, folded = new Set(view.folded);
  const lanes = rm.lanes.map(l => ({ id: l.id, name: l.name, color: l.color, fill: l.fill, h: l.h, folded: folded.has(l.id), entries: [] as RmShown[] }));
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
  const out: RmShownAll = { lanes, rag: rm.rag ?? worst(shown.map(x => x.rag)), auto: !rm.rag, lo, hi, T, zoom: view.zoom };
  if (rm.arrows?.length) out.arrows = rm.arrows;
  return out;
}

// ------------------------------------------------------------------ layout, in CSS pixels
/** Sizes: label column (narrower on a phone), header, a bar's height and the gap between rows, lane padding, a folded
 * lane, the width a character of small text takes on average (to keep labels from overlapping without measuring
 * them), a lane's least height, a label line's height and the text size labels are measured in. */
export const RMS = { LW: 208, LW_NARROW: 124, HEAD: 48, BAR: 24, GAP: 6, PAD: 10, FOLD: 46, FOLD_NARROW: 80, CH: 6.4, MIN_H: MIN_LANE, LH: 14, FS: 13 };
/** Pixels per day at each zoom, the least: the chart stretches to fill a wider box. */
export const RM_PPD: Record<RmZoom, number> = { day: 24, week: 6, month: 3.4, quarter: 1.3, year: 0.45 };
/** A label's room after a bar or symbol it sits beside. */
export const LBL_OUT = 6;
/** Where a name starts on a marker's right, from its edge: past its state's glyph when it has one. */
export const besideGap = (e: Pick<RmShown, 'state'>) => RM_GLYPH[e.state] ? LBL_OUT + 10 : LBL_OUT;

/** The dates an entry shows under its name (#554): a span's first to last day, else its day. */
export const rmWhen = (e: RmShown) => e.a === null ? '' : (e.kind === 'bar' || e.kind === 'line') && e.b !== null ? fr(e.a, e.b) : fd(e.a);
/** An entry's layer: higher draws on top. Unless moved, bars lie lowest, then lines, markers and symbols, then notes;
 * the arrows between entries lie under them all (ARROW_Z). */
export const zOf = (e: { kind: RmKind; z?: number }) => e.z ?? (e.kind === 'line' ? 15 : e.kind === 'bar' ? 10 : e.kind === 'text' ? 30 : 20);
export const ARROW_Z = 0;
/** A bar's label grows with the bar, up to 1.3 times. */
export const labelScale = (h: number) => Math.max(1, Math.min(1.3, h / 30));
/** How far a bar's arrow point reaches back from its end; a box has none. */
export const barTip = (shape: RmShown['shape'], h: number, w: number) => shape === 'rect' || shape === 'round' ? 0 : Math.min(h / 2.4, w / 2);
/** Does a name nameW wide fit in a bar w wide and h tall, after the RAG dot and before the arrow point? */
export const barFits = (nameW: number, h: number, w: number, shape: RmShown['shape']) => nameW * labelScale(h) + 24 + Math.max(6, barTip(shape, h, w) - 4) <= w;
/** An arrowhead's points with its tip at (x, y), pointing at angle ang (radians), s long. */
export function arrowHead(x: number, y: number, ang: number, s = 8) {
  const c = Math.cos(ang), n = Math.sin(ang), w = s * 0.55;
  return ([[0, 0], [-s, -w], [-s, w]] as const).map(([u, v]) => `${r1(x + u * c - v * n)},${r1(y + u * n + v * c)}`).join(' ');
}
const r1 = (n: number) => Math.round(n * 10) / 10;

/** x and w: a bar's or note's left and width, a marker's centre (w 0) or a line's start; y and h: the top and height
 * of its shape (a line's start and width); lx: how far a marker's label is moved to stay inside; inside: a bar's label
 * is in it; lp: where its label goes; flip: a marker's name beside it is on its left; x2, y2: a line's end. */
export interface RmPlaced { e: RmShown; x: number; w: number; y: number; h: number; lx: number; cut: boolean; inside: boolean; lp: RmLabelAt; flip?: true; x2?: number; y2?: number }
/** A lane laid out: its top y and height h, at least `auto`, the height its entries need. */
export interface RmLaneLaid { lane: RmLaneShown; y: number; h: number; auto: number; placed: RmPlaced[]; off: number }
/** An arrow between entries: its path and its head's points. */
export interface RmArrowLaid { a: RmArrow; d: string; head: string }
export interface RmLayout { lw: number; ppd: number; span: number; H: number; lanes: RmLaneLaid[]; units: TlUnit[]; tx: number | null; x: (d: number) => number; arrows: RmArrowLaid[] }

/** What a lane is laid out against: the time scale, its width in pixels, the Time now line, a label's width. */
interface Ctx { x: (d: number) => number; ppd: number; span: number; tx: number | null; tw: (s: string) => number; lo: number; hi: number }
/** An entry's room: from left to right, its label's height above its shape, the shape's, its label's below; at: the
 * entry placed with its shape's top at that y. */
interface Box { left: number; right: number; above: number; h: number; below: number; at: (top: number) => RmPlaced }

/** Puts each extent [a, b) on the first row it fits in, returning its row. */
function packer() {
  const ends: number[] = [];
  return (a: number, b: number) => { let r = ends.findIndex(e => e + 8 <= a); if (r < 0) { r = ends.length; ends.push(b) } else ends[r] = b; return r };
}

function barBox(e: RmShown, c: Ctx): Box {
  const h = e.h ?? RMS.BAR, k = labelScale(h), x0 = Math.max(0, c.x(e.a!)), w = Math.max(8, Math.min(c.span, c.x(e.b! + 1)) - x0);
  const name = c.tw(e.label), when = e.dates ? c.tw(rmWhen(e)) : 0, LH = RMS.LH * k, n = e.dates ? 2 : 1;
  const lp: RmLabelAt = e.lp ?? (barFits(name, h, w, e.shape) ? 'in' : 'above');
  // Two lines inside need the height; else the dates go under the bar.
  const out = lp === 'in' && !!e.dates && h < 2 * LH + 4, t = Math.max(name * k, when);
  const reach = lp === 'right' ? w + LBL_OUT + t : lp === 'above' || lp === 'below' ? Math.max(w, t + 4) : out ? Math.max(w, when + 4) : w;
  const cut = c.x(e.a!) < 0 || c.x(e.b! + 1) > c.span;
  return { left: x0, right: x0 + reach, above: lp === 'above' ? n * LH + 2 : 0, h, below: lp === 'below' ? n * LH + 2 : out ? RMS.LH + 2 : 0,
    at: top => ({ e, x: x0, w, y: top, h, lx: 0, cut, inside: lp === 'in', lp }) };
}

/** How much room a bar's name has: in the bar, after its RAG dot and before its point; else to the chart's right end
 * (span) from where it starts. */
export function nameRoom(lp: RmLabelAt, b: { x: number; w: number; h: number; shape: RmShown['shape'] }, span: number): number {
  const room = lp === 'in' ? b.w - 24 - Math.max(6, barTip(b.shape, b.h, b.w) - 4) : lp === 'right' ? span - b.x - b.w - LBL_OUT : span - b.x - 2;
  return room / labelScale(b.h);
}
/** Splits text by what a reader sees as one character, so an emoji is never cut in half. */
const CHARS = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** A name w wide cut to its room, with an ellipsis; nothing when not even a letter fits. */
export function fitName(s: string, w: number, room: number): string {
  if (w <= room) return s;
  const cs = [...CHARS.segment(s)], n = Math.floor(cs.length * room / w) - 1;
  return n < 1 ? '' : s.slice(0, cs[n]!.index).trimEnd() + '…';
}
/** Where a chart that scrolls sideways goes when its scale or first day changes, or null to stay: opened or rescaled, to
 * Time now (tx) when that lies out of sight; with only the first day moved, it keeps the days in view. view: the
 * visible width of the time axis. */
export function chartScroll(was: { lo: number; ppd: number } | null, now: { lo: number; ppd: number }, left: number, view: number, tx: number | null): number | null {
  if (was?.ppd === now.ppd) return was.lo === now.lo ? null : left + (was.lo - now.lo) * now.ppd;
  return tx === null || tx <= view ? 0 : tx - view / 3;
}
/** A new line's height in its lane: under everything there, so it isn't drawn on a bar. */
export const lineSpot = (l: RmLaneLaid) => l.placed.length ? l.auto - RMS.PAD + RMS.GAP : RM_LINE_Y;

/** Does a label w wide and h tall fit in a symbol s wide? Its shape is narrower than its box. */
export const markFits = (w: number, h: number, s: number) => w <= s * 0.7 && h <= s * 0.7;

/** A marker's or symbol's room: its label (with a marker's second line and the dates) where it is set (under it in a
 * Status report saved before #571, which says nothing; beside it when set in a symbol too small to hold it, #603), moved to stay inside the chart and off the Time now line: one
 * above or below slides along, one beside goes to the left when the right has no room for it. */
function markBox(e: RmShown, c: Ctx): Box {
  const s = e.h ?? RM_SIZE.mk[2], cx = c.x(e.a!) + c.ppd / 2, sub = subLine(e), n = 1 + (sub ? 1 : 0) + (e.dates ? 1 : 0);
  const t = Math.max(c.tw(chartName(e)), sub ? c.tw(sub) : 0, e.dates ? c.tw(rmWhen(e)) : 0), block = n * RMS.LH + 4;
  const lp: RmLabelAt = e.lp === 'in' && !markFits(t, n * RMS.LH, s) ? 'right' : e.lp ?? 'below';
  let lx = 0, left = cx - s / 2, right = cx + s / 2, flip = false, tall = 0;
  if (lp === 'above' || lp === 'below') {
    const half = Math.max(s / 2, t / 2 + 4);
    lx = Math.max(half - cx, Math.min(0, c.span - cx - half));
    // A label across the Time now line is hard to read: slide it to the marker's side of the line, if it still fits.
    if (c.tx !== null && Math.abs(cx - c.tx) > 8 && cx + lx - half < c.tx && cx + lx + half > c.tx) {
      const m = cx > c.tx ? c.tx - cx + half + 4 : c.tx - cx - half - 4;
      if (cx + m - half >= 0 && cx + m + half <= c.span) lx = m;
    }
    left = cx + lx - half; right = cx + lx + half;
  } else if (lp === 'right') {
    const from = cx + s / 2 + besideGap(e), back = cx - s / 2 - LBL_OUT, tx = c.tx;
    const off = from + t > c.span || (tx !== null && from < tx && from + t > tx);
    flip = off && back - t >= 0 && !(tx !== null && back - t < tx && back > tx);
    if (flip) left = back - t; else right = from + t;
    // Lines taller than the shape take their room from the rows above and below.
    tall = Math.max(0, (n * RMS.LH - s) / 2);
  }
  return { left, right, above: lp === 'above' ? block : tall, h: s, below: lp === 'below' ? block : tall,
    at: top => ({ e, x: cx, w: 0, y: top, h: s, lx, cut: false, inside: false, lp, ...(flip ? { flip: true as const } : {}) }) };
}

/** A note's room: its text from its day on, as tall as its type. */
function textBox(e: RmShown, c: Ctx): Box {
  const fs = e.h ?? RM_SIZE.text[2], x0 = c.x(e.a!), w = c.tw(e.label) * fs / RMS.FS, h = Math.round(fs * 1.4);
  return { left: x0, right: x0 + w, above: 0, h, below: 0, at: top => ({ e, x: x0, w, y: top, h, lx: 0, cut: false, inside: false, lp: 'in' }) };
}

/** Puts the boxes in rows from top0 down from the lane's top y, each on the first row its extent fits, each row as
 * tall as its tallest box with the shapes lined up; returns where rows after them may start. */
function stackRows(boxes: Box[], y: number, top0: number, out: RmPlaced[]): number {
  const pk = packer(), row: number[] = [], up: number[] = [], rest: number[] = [];
  for (const b of boxes) { const r = pk(b.left, b.right); row.push(r); up[r] = Math.max(up[r] ?? 0, b.above); rest[r] = Math.max(rest[r] ?? 0, b.h + b.below) }
  const top: number[] = [];
  let t = top0;
  for (let r = 0; r < up.length; r++) { top[r] = t; t += up[r]! + rest[r]! + RMS.GAP }
  boxes.forEach((b, i) => { const r = row[i]!; out.push(b.at(y + top[r]! + up[r]!)) });
  return t;
}

/** The least height of a lane on a phone: its buttons, then its name on up to three lines (clampName() in RoadmapChart.tsx
 * counts them the same way), then how many entries are out of range. A line holds about 84px of measured text, as words
 * don't fill it. */
const nameH = (name: string, off: number, tw: Ctx['tw']) => 48 + 19 * Math.max(1, Math.min(3, Math.ceil(tw(name) / 84))) + (off ? 18 : 0);

/** One lane at y: bars stack in rows, markers, symbols and notes in rows under them, each kept clear of its
 * neighbours' labels; an entry placed by hand (y) and a line go where they were put, and the lane grows to hold them.
 * Entries out of range count as `off`. */
function layLane(lane: RmLaneShown, y: number, c: Ctx, narrow: boolean): RmLaneLaid {
  const inR = lane.entries.filter(e => e.a !== null && e.a < c.hi && (e.b ?? e.a) >= c.lo), off = lane.entries.length - inR.length;
  const FOLD = narrow ? RMS.FOLD_NARROW : RMS.FOLD;
  if (lane.folded) return { lane, y, h: FOLD, auto: FOLD, placed: [], off: lane.entries.length };
  const { PAD, GAP, MIN_H } = RMS, placed: RmPlaced[] = [], bars: Box[] = [], marks: Box[] = [];
  let bottom = 0;
  for (const e of [...inR].sort((a, b) => a.a! - b.a!)) {
    if (e.kind === 'line') {
      const y1 = e.y ?? RM_LINE_Y, y2 = e.y2 ?? y1, w = e.h ?? RM_SIZE.line[2];
      placed.push({ e, x: c.x(e.a!) + c.ppd / 2, w: 0, y: y + y1, h: w, lx: 0, cut: false, inside: false, lp: 'none', x2: c.x(e.b ?? e.a!) + c.ppd / 2, y2: y + y2 });
      bottom = Math.max(bottom, y1 + w, y2 + w);
      continue;
    }
    const b = e.kind === 'bar' ? barBox(e, c) : e.kind === 'text' ? textBox(e, c) : markBox(e, c);
    if (e.y === undefined) { (e.kind === 'bar' ? bars : marks).push(b); continue }
    placed.push(b.at(y + e.y));
    bottom = Math.max(bottom, e.y + b.h + b.below);
  }
  const end = stackRows(marks, y, stackRows(bars, y, PAD, placed), placed);
  // As tall as its entries need, or the height set by hand when that is more.
  const auto = Math.max(narrow ? nameH(lane.name, off, c.tw) : MIN_H, bars.length || marks.length ? end - GAP + PAD : 0, bottom + PAD);
  return { lane, y, h: Math.max(auto, lane.h ?? 0), auto, placed, off };
}

/** Where an arrow leaves an entry (its right) or reaches one (its left), at its middle. */
function side(p: RmPlaced, right: boolean): [number, number] {
  const cy = p.y + p.h / 2;
  if (isMark(p.e.kind)) return [p.x + (right ? 1 : -1) * (p.h / 2 + 2), cy];
  return [right ? p.x + p.w + 2 : p.x - 2, cy];
}

/** An arrow from p to q by its route: right angles, a straight line, or down from p's start and across to q.
 * Right angles draw it as a Gantt draws a dependency, with no detours: one upright leg at legX (where p ends unless
 * moved by hand; where it starts for a tree). Within p's width the leg leaves from p's bottom (or top, when q is
 * above), else across from p's side; within q's width it goes straight into q's top (or bottom), else across into q's
 * start (or end, when q lies before). Two entries in one row with no leg set are joined straight across. */
function arrowPath(p: RmPlaced, q: RmPlaced, route: NonNullable<RmArrow['route']>, legX?: number): { d: string; head: string } {
  const [pl, pcy] = side(p, false), [pr] = side(p, true), [ql, qcy] = side(q, false), [qr] = side(q, true);
  if (route === 'straight') {
    const ang = Math.atan2(qcy - pcy, ql - pr);
    return { d: `M${r1(pr)},${r1(pcy)} L${r1(ql - 6 * Math.cos(ang))},${r1(qcy - 6 * Math.sin(ang))}`, head: arrowHead(ql, qcy, ang) };
  }
  if (legX === undefined && route === 'elbow' && Math.abs(qcy - pcy) < 2 && ql >= pr + 8) return { d: `M${r1(pr)},${r1(pcy)} H${r1(ql - 6)}`, head: arrowHead(ql, qcy, 0) };
  // By default the leg drops from a bar's bottom edge just before its point (its start for a tree), a marker's centre.
  const mark = isMark(p.e.kind), X = r1(legX ?? (mark ? p.x : route === 'down' ? p.x + Math.min(10, p.w / 2) : p.x + Math.max(2, p.w - barTip(p.e.shape, p.h, p.w) - 4)));
  const below = qcy >= pcy;
  let d = X >= pl && X <= pr ? `M${X},${r1(below ? p.y + p.h : p.y)}` : `M${r1(X > pr ? pr : pl)},${r1(pcy)} H${X}`;
  if (X >= ql && X <= qr) {
    const ty = below ? q.y - 2 : q.y + q.h + 2;
    return { d: d + ` V${r1(ty + (below ? -6 : 6))}`, head: arrowHead(X, ty, below ? Math.PI / 2 : -Math.PI / 2) };
  }
  d += ` V${r1(qcy)}`;
  return X < ql ? { d: d + ` H${r1(ql - 6)}`, head: arrowHead(ql, qcy, 0) } : { d: d + ` H${r1(qr + 6)}`, head: arrowHead(qr, qcy, Math.PI) };
}

/** Where a drop leaves an entry: its lane (absent: the one it is in), its place from that lane's top, the days its first
 * and last day moved. */
export interface RmDropAt { lane?: string; y?: number; y2?: number; da?: number; db?: number }
/** What a drop from y1 to y2 (pixels from the chart's top: a shape's top and foot, a line's two ends) lands in: the open
 * lane its middle is in, else the nearest open one, and both places from that lane's top. */
export function dropIn(lanes: readonly RmLaneLaid[], y1: number, y2: number): { lane?: string; y: number; y2: number } {
  const open = lanes.filter(l => !l.lane.folded), m = (y1 + y2) / 2;
  const off = (x: RmLaneLaid) => Math.max(x.y - m, m - x.y - x.h, 0);
  const l = open.length ? open.reduce((a, b) => off(b) < off(a) ? b : a) : undefined;
  return { lane: l?.lane.id, y: y1 - (l?.y ?? 0), y2: y2 - (l?.y ?? 0) };
}
/** Where the arrow keys take an entry `by` pixels down (up when negative): as a drop there, into the lane its middle comes
 * to. The lane's own height is taken without the entry's place by hand, since a lane grows to hold what is pushed past
 * its foot and would never be left. */
export function nudgeIn(v: RmShownAll, id: string, by: number, width: number, tw?: (s: string) => number): { lane?: string; y: number; y2: number } | undefined {
  const lay = (x: RmShownAll) => rmLayout({ ...x, arrows: undefined }, width, tw).lanes;
  const now = lay(v), i = now.findIndex(l => l.placed.some(p => p.e.id === id)), own = now[i], p = own?.placed.find(p => p.e.id === id);
  if (!own || !p) return undefined;
  const auto = (e: RmShown) => { const x = { ...e }; delete x.y; delete x.y2; return x };
  const line = p.x2 !== undefined, y1 = p.y + by, y2 = line ? (p.y2 ?? p.y) + by : y1 + p.h;
  const free = lay({ ...v, lanes: v.lanes.map((l, j) => j === i ? { ...l, entries: l.entries.map(e => e.id === id ? auto(e) : e) } : l) });
  const to = dropIn(free, y1, y2), k = free.findIndex(l => l.lane.id === to.lane);
  // Only the way it is going: one already past its lane's foot isn't sent on by a press of Up.
  return (by < 0 ? k < i : k > i) ? to : { y: y1 - own.y, y2: y2 - own.y };
}
/** The layer an entry needs to be seen where it is dropped (#601): one above the highest entry it then lies on that would
 * cover it. Only entries whose kind lies as low as its own or lower count, so a bar dropped on a marker stays behind it.
 * Undefined when nothing covers it, when it was sent to the back and so means to lie under, or when it isn't placed by hand
 * and so stacks clear of the others. */
export function dropZ(v: RmShownAll, id: string, to: RmDropAt, width: number, tw?: (s: string) => number): number | undefined {
  const from = v.lanes.find(l => l.entries.some(e => e.id === id)), e0 = from?.entries.find(e => e.id === id);
  if (!from || !e0 || e0.a === null || zOf(e0) < zOf({ kind: e0.kind })) return undefined;
  const e = { ...e0, a: e0.a + (to.da ?? 0), b: (e0.b ?? e0.a) + (to.db ?? 0), y: to.y ?? e0.y, y2: to.y2 ?? e0.y2 }, lane = to.lane ?? from.id;
  if (e.y === undefined) return undefined;
  // Laid out as it will be: the entries it left behind may close up.
  const lanes = v.lanes.map(l => ({ ...l, entries: [...l.entries.filter(x => x !== e0), ...(l.id === lane ? [e] : [])] }));
  const all = rmLayout({ ...v, lanes, arrows: undefined }, width, tw).lanes.flatMap(l => l.placed), me = all.find(p => p.e === e);
  if (!me) return undefined;
  const at = shapeOf(me), base = zOf({ kind: e.kind });
  const zs = all.filter(p => p !== me && zOf({ kind: p.e.kind }) <= base && zOf(p.e) >= zOf(e) && meet(at, shapeOf(p))).map(p => zOf(p.e));
  return zs.length ? Math.max(...zs) + 1 : undefined;
}
/** The room an entry's shape takes, without its label: left, top, right, bottom. */
function shapeOf(p: RmPlaced): [number, number, number, number] {
  if (p.x2 !== undefined) { const y2 = p.y2 ?? p.y; return [Math.min(p.x, p.x2), Math.min(p.y, y2), Math.max(p.x, p.x2), Math.max(p.y, y2) + p.h] }
  return isMark(p.e.kind) ? [p.x - p.h / 2, p.y, p.x + p.h / 2, p.y + p.h] : [p.x, p.y, p.x + p.w, p.y + p.h];
}
const meet = (a: readonly number[], b: readonly number[]) => a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!;

/** The arrows whose ends are both drawn (not folded, out of range or lines); a leg moved by hand stands mid-day on its
 * day, or on the first or last day shown when its own is outside the time frame, where it can still be dragged. */
function layArrows(arrows: readonly RmArrow[] | undefined, lanes: readonly RmLaneLaid[], c: Pick<Ctx, 'x' | 'ppd' | 'lo' | 'hi'>): RmArrowLaid[] {
  if (!arrows?.length) return [];
  const at = new Map(lanes.flatMap(l => l.placed.map(p => [p.e.id, p] as const))), out: RmArrowLaid[] = [];
  for (const a of arrows) {
    const p = at.get(a.from), q = at.get(a.to), leg = a.leg ? dn(a.leg) : null;
    if (p && q && p.e.kind !== 'line' && q.e.kind !== 'line') out.push({ a, ...arrowPath(p, q, a.route ?? 'elbow', leg === null ? undefined : c.x(Math.max(c.lo, Math.min(c.hi - 1, leg))) + c.ppd / 2) });
  }
  return out;
}

/** Where everything goes for a chart area `width` wide (the label column included); tw: a label's width in pixels at
 * the chart's text size. */
export function rmLayout(v: RmShownAll, width: number, tw: (s: string) => number = s => s.length * RMS.CH): RmLayout {
  // On a phone the lane column narrows and a lane's name goes under its buttons, so a lane is at least tall enough for both.
  const narrow = width < 640, lw = narrow ? RMS.LW_NARROW : RMS.LW;
  const ppd = Math.max(RM_PPD[v.zoom], (width - lw) / (v.hi - v.lo)), span = Math.round((v.hi - v.lo) * ppd);
  const x = (d: number) => (d - v.lo) * ppd;
  const tx = v.T >= v.lo && v.T < v.hi ? x(v.T) + ppd / 2 : null, c: Ctx = { x, ppd, span, tx, tw, lo: v.lo, hi: v.hi };
  let y = RMS.HEAD;
  const lanes = v.lanes.map(lane => { const l = layLane(lane, y, c, narrow); y += l.h; return l });
  const [u, , top] = UNIT[v.zoom], units = tlUnits({ z: { top, bot: u }, lo: v.lo, hi: v.hi, T: v.T }).filter(c => v.zoom !== 'year' || c.cls === 'lo');
  return { lw, ppd, span, H: y, lanes, units, tx, x, arrows: layArrows(v.arrows, lanes, c) };
}
