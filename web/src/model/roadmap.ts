// The High-level roadmap (#397): the plan's optional `roadmap`, made whole by norm(), and the sample plan's roadmap.
// Roadmap-only entries live here and nowhere else: compute, sync, Send changes, the CSV, capacity and the Status
// report's rows all read `items` and `releases`, never `roadmap`. What the page draws from it is roadmapView.ts.
import { PAL, palNow } from '../styles/palette';
import { dn, okd, XSL } from './core';
import { isoDay, today } from '../../../shared/dates';
import type { Rag } from './report';
import type { Plan, RmEntry, RmKind, RmLane, RmView, RmZoom, Roadmap } from './types';

export const RM_KINDS: Record<RmKind, string> = { bar: 'Bar', rel: 'Release', ms: 'Milestone', ext: 'External dependency', dec: 'Decision' };
export const RM_ZOOMS: Record<RmZoom, string> = { month: 'Months', quarter: 'Quarters', year: 'Years' };
export const MAX_LANES = 50, MAX_ENTRIES = 1000, MAX_LINKS = 50;
// The RAG keys (report.ts RAGS), here so norm() doesn't load the report and compute modules.
const isRag = (v: unknown): v is Rag => v === 'red' || v === 'amber' || v === 'green';
const txt = (v: unknown, n: number) => typeof v === 'string' ? v.slice(0, n) : '';
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** A stored colour as a PAL hex (an earlier palette's becomes today's), else def. */
const hex = (v: unknown, def: string) => { const s = typeof v === 'string' ? palNow(v.toLowerCase()) : ''; return /^#[0-9a-f]{6}$/.test(s) ? s : def };
/** A lane's default colour: the palette in turn. */
export const laneColor = (i: number) => PAL[i % PAL.length]!;

/** One stored entry made whole, or null when it can't be one. Links to ids the plan no longer holds are kept, so the
 * entry can say its item is gone. */
function normEntry(o: Record<string, unknown>, sid: (x: unknown) => string, lanes: readonly RmLane[]): RmEntry | null {
  const kind = String(o.kind) as RmKind;
  if (!o.id || !Object.hasOwn(RM_KINDS, kind)) return null;
  const lane = lanes.find(l => l.id === sid(o.lane ?? '')) ?? lanes[0]!;
  let start = okd(o.start), end = kind === 'bar' ? okd(o.end) : '';
  if (start && end && end < start) [start, end] = [end, start];
  const e: RmEntry = { id: sid(o.id), lane: lane.id, kind, label: txt(o.label, 200), start, end };
  const ls = Array.isArray(o.links) ? o.links.filter(x => typeof x === 'string' && x) : [];
  const links = [...new Set(ls.map(sid))].slice(0, kind === 'bar' ? MAX_LINKS : 1);
  if (links.length) e.links = links;
  if (kind === 'bar') e.color = hex(o.color, lane.color);
  if (isRag(o.rag)) e.rag = o.rag;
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
  return e;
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
    const ln: RmLane = { id, name: txt(l.name, 200), color: hex(l.color, laneColor(lanes.length)) };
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
  const out: Roadmap = { lanes, entries };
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

/** The sample plan's roadmap: three stakeholder lanes over its objectives, features, markers and a decision, plus a
 * few roadmap-only entries, so the page shows every kind. */
export function sampleRoadmap(S: Plan): Roadmap {
  const by = (name: string) => S.items.find(i => i.name === name)?.id ?? '', rel = (p: string) => S.releases.find(r => r.name.startsWith(p))?.id ?? '';
  const T = dn(S.cal.asof) ?? dn(today())!, d = (n: number) => isoDay(T + n);
  const link = (...ids: string[]) => { const l = ids.filter(Boolean); return l.length ? { links: l } : {} };
  const lanes: RmLane[] = [{ id: 'rl1', name: 'Customer onboarding', color: PAL[0]! }, { id: 'rl2', name: 'Data platform', color: PAL[1]! }, { id: 'rl3', name: 'Go-live readiness', color: PAL[5]! }];
  const e = (id: string, lane: string, kind: RmKind, o: Partial<RmEntry>): RmEntry => ({ id, lane, kind, label: '', start: '', end: '', ...o });
  return { lanes, entries: [
    e('re1', 'rl1', 'bar', { ...link(by('Connector framework'), by('Source connectors')), label: 'Connect source systems', color: PAL[0]! }),
    e('re2', 'rl1', 'bar', { label: 'Pilot customer workshops', start: d(14), end: d(45), color: PAL[7]!, rag: 'amber' }),
    e('re3', 'rl1', 'rel', link(rel('R1'))),
    e('re4', 'rl2', 'bar', { ...link(by('Query service'), by('Access control')), color: PAL[3]! }),
    e('re5', 'rl2', 'bar', { ...link(by('Validation layer')), color: PAL[2]! }),
    e('re6', 'rl2', 'ext', link(by('Identity service v2.3 release'))),
    e('re7', 'rl2', 'dec', { label: 'Choose the reporting tool', start: d(21), from: 'Steering board', dec: 'open' }),
    e('re8', 'rl3', 'bar', { ...link(by('Monitoring')), color: PAL[5]! }),
    e('re9', 'rl3', 'bar', { label: 'Train support staff', start: d(50), end: d(75), color: PAL[9]! }),
    e('re10', 'rl3', 'ms', link(by('Accreditation package submitted'))),
    e('re11', 'rl3', 'ext', { label: 'Vendor support contract signed', start: d(40), team: 'Procurement', ref: 'PO-1182', xs: 'committed' }),
  ] };
}
