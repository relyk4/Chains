// What stakeholders watch for on the High-level roadmap (#571), worked out from what it draws (RmShownAll) so the
// page, a saved Status report, print and the exported picture all say the same: the key dates still to come or
// overdue, how far off each is, and which symbols, status dots and lines the legend has to explain.
import { dObj, fd } from './core';
import { isKey, symDefault } from './roadmap';
import type { RmShown, RmShownAll } from './roadmapView';

type KeyKind = 'rel' | 'ms' | 'ext' | 'dec';
/** The key dates the legend names by their shape; a decision has its own line. */
type ShapeKind = Exclude<KeyKind, 'dec'>;
/** One key date not yet met. day: its date in words, with the year when it isn't the status day's; note: who it's
 * needed from, or what the plan says of it; flag: late (past its day, or the plan says it will be) or at risk; away:
 * how far off it is, flag included ("in 3 weeks", "Late · in 2 weeks", "5 days overdue"). */
export interface RmKeyDate { id: string; kind: KeyKind; label: string; note: string; a: number; day: string; flag: '' | 'late' | 'risk'; away: string }
/** The key dates to list: the decisions still needed, the releases still to cut, then milestones and external
 * dependencies, each soonest first. */
export interface RmKeyDates { decs: RmKeyDate[]; rels: RmKeyDate[]; rest: RmKeyDate[] }

/** How far off a day is, d days from the status day: "in 3 weeks", "today", "2 weeks ago"; late and past, "overdue". */
export function rmAway(d: number, late = false) {
  const n = Math.abs(d), s = n < 14 ? `${n} day${n === 1 ? '' : 's'}` : n < 70 ? `${Math.round(n / 7)} weeks` : `${Math.round(n / 30.44)} months`;
  return d === 0 ? 'today' : d > 0 ? 'in ' + s : s + (late ? ' overdue' : ' ago');
}

/** States that need no one's attention any more. */
const MET: Record<string, true> = { released: true, reached: true, decided: true, gone: true };

/** The key dates not yet met that fall before the end of the range shown: those in it, and late ones from before it (an
 * overdue decision matters most once it has scrolled out of sight). A decision counts only while it is open; a decision
 * the Decision log hides from you (no state) is left out. */
export function keyDates(v: RmShownAll): RmKeyDates {
  const out: RmKeyDates = { decs: [], rels: [], rest: [] }, year = dObj(v.T).getUTCFullYear();
  for (const l of v.lanes) for (const e of l.entries) {
    const k = e.kind, late = e.state === 'late';
    if (!isKey(k) || e.a === null || e.a >= v.hi || MET[e.state] || (e.a < v.lo && !late) || (k === 'dec' && !late && e.state !== 'open')) continue;
    const d = e.a - v.T, y = dObj(e.a).getUTCFullYear(), flag = late ? 'late' : e.state === 'risk' ? 'risk' : '';
    const away = late && d < 0 ? rmAway(d, true) : `${flag === 'late' ? 'Late · ' : flag === 'risk' ? 'At risk · ' : ''}${rmAway(d)}`;
    (k === 'dec' ? out.decs : k === 'rel' ? out.rels : out.rest).push({ id: e.id, kind: k, label: e.label, note: e.sub, a: e.a, day: y === year ? fd(e.a) : `${fd(e.a)}, ${y}`, flag, away });
  }
  for (const xs of [out.decs, out.rels, out.rest]) xs.sort((p, q) => p.a - q.a);
  return out;
}

/** What the legend explains, each only when the chart shows it: the marker kinds drawn in their usual shape and
 * look, a decision still needed, a key date met or late, the bars' status dots and progress strips, the Time now line. */
export interface RmLegend { kinds: ShapeKind[]; open: boolean; met: boolean; late: boolean; rag: boolean; pct: boolean; now: boolean }
export function legendOf(v: RmShownAll): RmLegend {
  const kinds = new Set<ShapeKind>(), out: RmLegend = { kinds: [], open: false, met: false, late: false, rag: false, pct: false, now: v.T >= v.lo && v.T < v.hi };
  const usual = (e: RmShown) => !e.paint && (!e.shape || e.shape === symDefault(e.kind));
  for (const l of v.lanes) if (!l.folded) for (const e of l.entries) {
    if (e.a === null || e.a >= v.hi || (e.b ?? e.a) < v.lo) continue;
    if (e.kind === 'bar') { out.rag = true; if (e.pct !== undefined) out.pct = true; continue }
    if (!isKey(e.kind) || !usual(e)) continue;
    // An open decision has its own line (the yellow star); the other kinds are named by their shape.
    if (e.kind === 'dec' && (e.state === 'open' || e.state === 'late')) out.open = true; else if (e.kind !== 'dec') kinds.add(e.kind);
    if (e.state === 'released' || e.state === 'reached' || e.state === 'decided') out.met = true;
    if (e.state === 'late' || e.state === 'risk') out.late = true;
  }
  out.kinds = (['rel', 'ms', 'ext'] as const).filter(k => kinds.has(k));
  return out;
}
