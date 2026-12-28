// The High-level roadmap (#397): the plan's optional `roadmap`, made whole by norm(), and the sample plan's roadmap.
// Roadmap-only entries live here and nowhere else: compute, sync, Send changes, the CSV, capacity and the Status
// report's rows all read `items` and `releases`, never `roadmap`. What the page draws from it is roadmapView.ts.
import { PAL, palNow } from '../styles/palette';
import { dn, okd, XSL } from './core';
import { isoDay, today } from '../../../shared/dates';
import type { Rag } from './report';
import type { Plan, RmArrow, RmBarShape, RmDash, RmEnds, RmEntry, RmFill, RmKind, RmLabelAt, RmLane, RmSymShape, RmView, RmZoom, Roadmap } from './types';

export const RM_KINDS: Record<RmKind, string> = { bar: 'Bar', rel: 'Release', ms: 'Milestone', ext: 'External dependency', dec: 'Decision', sym: 'Symbol', text: 'Text', line: 'Line' };
export const RM_ZOOMS: Record<RmZoom, string> = { day: 'Days', week: 'Weeks', month: 'Months', quarter: 'Quarters', year: 'Years' };
export const MAX_LANES = 50, MAX_ENTRIES = 1000, MAX_LINKS = 50, MAX_ARROWS = 1000;
/** How far from its lane's top an entry may be placed, in pixels, either way; also the tallest a lane is set by hand. */
export const MAX_Y = 4000;
/** Where a line lies in an empty lane, in pixels from its top. */
export const RM_LINE_Y = 12;
/** The most characters a name keeps, a note, and a short name. */
export const MAX_NAME = 200, MAX_NOTE = 1000, MAX_SHORT = 60;
/** A lane's least height in pixels. */
export const MIN_LANE = 44;
/** Sizes in pixels, [least, most, default] (#554): a bar's height, a marker's or symbol's, a note's text, a line's width. */
export const RM_SIZE = { bar: [12, 160, 24], mk: [10, 120, 20], text: [9, 72, 13], line: [1, 12, 2] } as const;
export const sizeOf = (k: RmKind) => k === 'bar' ? RM_SIZE.bar : k === 'text' ? RM_SIZE.text : k === 'line' ? RM_SIZE.line : RM_SIZE.mk;
/** The kinds drawn as a symbol: the markers and the free symbol. */
export const isMark = (k: RmKind) => k === 'rel' || k === 'ms' || k === 'ext' || k === 'dec' || k === 'sym';
/** The key dates (#571): the markers that stand for something due on a day, listed under the chart with that day. */
export const isKey = (k: RmKind): k is 'rel' | 'ms' | 'ext' | 'dec' => k === 'rel' || k === 'ms' || k === 'ext' || k === 'dec';
/** The lanes Build from the plan makes for the plan's key dates and its external dependencies (#571). */
export const KEY_LANE = 'Key dates', EXT_LANE = 'External dependencies';
/** The kinds that may link to the plan. */
export const linkable = (k: RmKind): k is Exclude<RmKind, 'sym' | 'text' | 'line'> => k !== 'sym' && k !== 'text' && k !== 'line';
export const RM_BAR_SHAPES: Record<RmBarShape, string> = { arrow: 'Arrow', rect: 'Box', round: 'Rounded' };
export const RM_SYM_SHAPES: Record<RmSymShape, string> = { diamond: 'Diamond', circle: 'Circle', square: 'Square', tri: 'Triangle', 'tri-down': 'Triangle down', star: 'Star', 'arrow-up': 'Arrow up', 'arrow-down': 'Arrow down' };
/** A symbol's shape when none is set: each marker keeps the one it always had. */
export const symDefault = (k: RmKind): RmSymShape => k === 'ext' ? 'square' : k === 'rel' ? 'tri-down' : k === 'dec' ? 'star' : 'diamond';
export const RM_FILLS: Record<RmFill, string> = { solid: 'Solid', hatch: 'Hatched', outline: 'Outline', fade: 'Fade' };
export const RM_LABEL_AT: Record<RmLabelAt, string> = { in: 'In', above: 'Above', below: 'Below', right: 'Beside', none: 'Hidden' };
export const RM_DASHES: Record<RmDash, string> = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' };
export const RM_ENDS: Record<RmEnds, string> = { none: 'None', end: 'At the end', both: 'Both ends' };
export const RM_ROUTES: Record<NonNullable<RmArrow['route']>, string> = { elbow: 'Right angles', straight: 'Straight', down: 'Down and across' };
// The RAG keys (report.ts RAGS), here so norm() doesn't load the report and compute modules.
const isRag = (v: unknown): v is Rag => v === 'red' || v === 'amber' || v === 'green';
const txt = (v: unknown, n: number) => typeof v === 'string' ? v.slice(0, n) : '';
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** A stored colour as a PAL hex (an earlier palette's becomes today's), else def. */
const hex = (v: unknown, def: string) => { const s = typeof v === 'string' ? palNow(v.toLowerCase()) : ''; return /^#[0-9a-f]{6}$/.test(s) ? s : def };
/** A whole number from lo to hi, or undefined when v isn't a number. */
const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : undefined;
/** v when it is one of rec's keys. */
const oneOf = <K extends string>(rec: Record<K, string>, v: unknown): K | undefined => typeof v === 'string' && Object.hasOwn(rec, v) ? v as K : undefined;
/** A lane's default colour: the palette in turn. */
export const laneColor = (i: number) => PAL[i % PAL.length]!;

/** One stored entry made whole, or null when it can't be one. Links to ids the plan no longer holds are kept, so the
 * entry can say its item is gone. */
function normEntry(o: Record<string, unknown>, sid: (x: unknown) => string, lanes: readonly RmLane[]): RmEntry | null {
  const kind = String(o.kind) as RmKind;
  if (!o.id || !Object.hasOwn(RM_KINDS, kind)) return null;
  const lane = lanes.find(l => l.id === sid(o.lane ?? '')) ?? lanes[0]!, line = kind === 'line';
  let start = okd(o.start), end = kind === 'bar' || line ? okd(o.end) : '';
  let y = num(o.y, -MAX_Y, MAX_Y), y2 = line ? num(o.y2, -MAX_Y, MAX_Y) : undefined;
  // A line runs from its start to its end: swapping its dates swaps which end is where.
  if (start && end && end < start) { [start, end] = [end, start]; if (line) [y, y2] = [y2, y] }
  if (line && !end) end = start;
  const e: RmEntry = { id: sid(o.id), lane: lane.id, kind, label: txt(o.label, kind === 'text' ? MAX_NOTE : MAX_NAME), start, end };
  const ls = linkable(kind) && Array.isArray(o.links) ? o.links.filter(x => typeof x === 'string' && x) : [];
  const links = [...new Set(ls.map(sid))].slice(0, kind === 'bar' ? MAX_LINKS : 1);
  if (links.length) e.links = links;
  if (kind === 'bar') e.color = hex(o.color, lane.color); else { const c = hex(o.color, ''); if (c) e.color = c }
  if (isRag(o.rag) && kind !== 'text' && !line) e.rag = o.rag;
  const was = txt(o.was, 200); if (was && links.length) e.was = was;
  if (kind === 'ext' && !links.length) {
    const team = txt(o.team, 200), ref = txt(o.ref, 200), xs = String(o.xs);
    if (team) e.team = team; if (ref) e.ref = ref;
    e.xs = Object.hasOwn(XSL, xs) ? xs : 'pending';
  }
  if (kind === 'dec') {
    if (!links.length) e.dec = o.dec === 'decided' ? 'decided' : 'open';
    const from = txt(o.from, 200); if (from) e.from = from;
  }
  if ((kind === 'rel' || kind === 'ms') && !links.length && o.done === true) e.done = true;
  if (isKey(kind)) { const short = txt(o.short, MAX_SHORT).trim(); if (short) e.short = short }
  normLook(e, o, y, y2);
  return e;
}

/** How an entry looks (#554), each field only when it's one the entry can have. */
function normLook(e: RmEntry, o: Record<string, unknown>, y: number | undefined, y2: number | undefined) {
  const k = e.kind, [lo, hi] = sizeOf(k), h = num(o.h, lo, hi), ink = hex(o.ink, ''), z = num(o.z, -100000, 100000);
  if (k === 'line') { e.y = y ?? RM_LINE_Y; e.y2 = y2 ?? e.y } else if (y !== undefined) e.y = y;
  if (h !== undefined) e.h = h;
  if (ink && k !== 'line') e.ink = ink;
  const shape = k === 'bar' ? oneOf(RM_BAR_SHAPES, o.shape) : isMark(k) ? oneOf(RM_SYM_SHAPES, o.shape) : undefined;
  if (shape) e.shape = shape;
  const fill = k === 'bar' || isMark(k) ? oneOf(RM_FILLS, o.fill) : undefined; if (fill) e.fill = fill;
  const lp = k === 'line' ? undefined : oneOf(RM_LABEL_AT, o.lp); if (lp) e.lp = lp;
  if (o.dates === true && (k === 'bar' || isMark(k))) e.dates = true;
  if (z !== undefined) e.z = z;
  if (k === 'line') { const d = oneOf(RM_DASHES, o.dash), n = oneOf(RM_ENDS, o.ends); if (d) e.dash = d; if (n) e.ends = n }
}

/** The arrows between entries that exist (lines take none), each pair once and never an entry to itself. */
function normArrows(v: unknown, sid: (x: unknown) => string, entries: readonly RmEntry[]): RmArrow[] {
  const ok = new Set(entries.filter(e => e.kind !== 'line').map(e => e.id)), ids = new Set<string>(), pairs = new Set<string>(), out: RmArrow[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    if (!isObj(x) || !x.id) continue;
    const id = sid(x.id), from = sid(x.from ?? ''), to = sid(x.to ?? ''), pair = from + '>' + to;
    if (ids.has(id) || from === to || !ok.has(from) || !ok.has(to) || pairs.has(pair)) continue;
    ids.add(id); pairs.add(pair);
    const a: RmArrow = { id, from, to }, c = hex(x.color, ''), d = oneOf(RM_DASHES, x.dash), r = oneOf(RM_ROUTES, x.route);
    if (c) a.color = c; if (d) a.dash = d; if (r) a.route = r;
    const leg = okd(x.leg); if (leg) a.leg = leg;
    out.push(a);
    if (out.length === MAX_ARROWS) break;
  }
  return out;
}

/** The stored roadmap made whole; undefined when there is none. Ids kept to [\w-]{1,64} as sid renames them (links
 * follow the items' renames), entries only in lanes that exist (else the first). */
export function normRoadmap(v: unknown, sid: (x: unknown) => string): Roadmap | undefined {
  if (!isObj(v)) return undefined;
  const seen = new Set<string>(), lanes: RmLane[] = [];
  for (const l of Array.isArray(v.lanes) ? v.lanes : []) {
    if (!isObj(l) || !l.id) continue;
    const id = sid(l.id);
    if (seen.has(id)) continue; seen.add(id);
    const ln: RmLane = { id, name: txt(l.name, MAX_NAME), color: hex(l.color, laneColor(lanes.length)) }, fill = hex(l.fill, ''), h = num(l.h, MIN_LANE, MAX_Y);
    if (fill) ln.fill = fill;
    if (h !== undefined) ln.h = h;
    lanes.push(ln);
    if (lanes.length === MAX_LANES) break;
  }
  const entries: RmEntry[] = [], ids = new Set<string>();
  if (lanes.length) for (const x of Array.isArray(v.entries) ? v.entries : []) {
    const e = isObj(x) ? normEntry(x, sid, lanes) : null;
    if (!e || ids.has(e.id)) continue;
    ids.add(e.id); entries.push(e);
    if (entries.length === MAX_ENTRIES) break;
  }
  const out: Roadmap = { lanes, entries }, arrows = normArrows(v.arrows, sid, entries);
  if (arrows.length) out.arrows = arrows;
  if (isRag(v.rag)) out.rag = v.rag;
  return out;
}

/** The longest range the roadmap shows, in days (ten years): a longer one would draw a column per month for ages. */
export const MAX_RANGE = 3653;
/** Is from to to (YYYY-MM-DD) a range the roadmap may show? */
export const okRange = (from: string, to: string) => { const a = dn(from), b = dn(to); return a !== null && b !== null && a <= b && b - a <= MAX_RANGE };

/** The stored roadmap view made whole; undefined when there is none. A range longer than MAX_RANGE is dropped. */
export function normRmView(v: unknown, sid: (x: unknown) => string): RmView | undefined {
  if (!isObj(v)) return undefined;
  const r = isObj(v.range) ? { from: okd(v.range.from), to: okd(v.range.to) } : null;
  const out: RmView = { zoom: Object.hasOwn(RM_ZOOMS, String(v.zoom)) ? v.zoom as RmZoom : 'month', range: r && okRange(r.from, r.to) ? r : null };
  const f = Array.isArray(v.folded) ? [...new Set(v.folded.filter(x => typeof x === 'string' && x).map(sid))].slice(0, MAX_LANES) : [];
  if (f.length) out.folded = f;
  return out;
}

/** The sample plan with its roadmap: core.sample() stays as the classic one (golden-tested). */
export function withRoadmap(S: Plan): Plan { S.roadmap = sampleRoadmap(S); return S }

/** The sample plan's roadmap: a Key dates lane (#571: its releases, a milestone, a decision to come and one overdue)
 * over three stakeholder lanes of its objectives and features, plus a few roadmap-only entries, a symbol, a note and
 * an arrow (#554), so the page shows every kind. */
export function sampleRoadmap(S: Plan): Roadmap {
  const by = (name: string) => S.items.find(i => i.name === name)?.id ?? '', rel = (p: string) => S.releases.find(r => r.name.startsWith(p))?.id ?? '';
  const T = dn(S.cal.asof) ?? dn(today())!, d = (n: number) => isoDay(T + n);
  const link = (...ids: string[]) => { const l = ids.filter(Boolean); return l.length ? { links: l } : {} };
  const lanes: RmLane[] = [{ id: 'rl0', name: KEY_LANE, color: PAL[9]! }, { id: 'rl1', name: 'Customer onboarding', color: PAL[0]! }, { id: 'rl2', name: 'Data platform', color: PAL[1]! }, { id: 'rl3', name: 'Go-live readiness', color: PAL[5]! }];
  const e = (id: string, lane: string, kind: RmKind, o: Partial<RmEntry>): RmEntry => ({ id, lane, kind, label: '', start: '', end: '', ...o });
  return { lanes, entries: [
    e('re1', 'rl1', 'bar', { ...link(by('Connector framework'), by('Source connectors')), label: 'Connect source systems', color: PAL[0]! }),
    e('re2', 'rl1', 'bar', { label: 'Pilot customer workshops', start: d(14), end: d(45), color: PAL[7]!, rag: 'amber' }),
    e('re14', 'rl0', 'rel', link(rel('R0'))),
    e('re3', 'rl0', 'rel', link(rel('R1'))),
    e('re15', 'rl0', 'rel', link(rel('R2'))),
    e('re16', 'rl0', 'dec', { label: 'Approve the data retention policy', short: 'Retention policy', start: d(-6), from: 'Security office', dec: 'open' }),
    e('re4', 'rl2', 'bar', { ...link(by('Query service'), by('Access control')), color: PAL[3]! }),
    e('re5', 'rl2', 'bar', { ...link(by('Validation layer')), color: PAL[2]! }),
    e('re6', 'rl2', 'ext', link(by('Identity service v2.3 release'))),
    e('re7', 'rl0', 'dec', { label: 'Choose the reporting tool', start: d(21), from: 'Steering board', dec: 'open' }),
    e('re8', 'rl3', 'bar', { ...link(by('Monitoring')), color: PAL[5]! }),
    e('re9', 'rl3', 'bar', { label: 'Train support staff', start: d(50), end: d(75), color: PAL[9]! }),
    e('re10', 'rl0', 'ms', { ...link(by('Accreditation package submitted')), short: 'Accreditation submitted' }),
    e('re11', 'rl3', 'ext', { label: 'Vendor support contract signed', start: d(40), team: 'Procurement', ref: 'PO-1182', xs: 'committed' }),
    e('re12', 'rl3', 'sym', { label: 'Go/no-go', start: d(62), shape: 'arrow-up', color: PAL[4]!, z: 30 }),
    e('re13', 'rl1', 'text', { label: 'Dates after the pilot are estimates', start: d(48) }),
  ], arrows: [{ id: 'ra1', from: 're2', to: 're9' }] };
}
