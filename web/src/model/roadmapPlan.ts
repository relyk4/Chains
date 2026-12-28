// Build from the plan (#571): the lanes and linked entries that draw the plan as a stakeholder roadmap, so a roadmap
// starts from what the plan already knows instead of an empty page. Pure: state/roadmap.ts puts the result in the plan.
// Everything it makes is linked, so it follows the plan from then on, and nothing is made twice: what the roadmap
// already links to is left alone, which makes the same call the way to top a roadmap up as the plan grows.
import { isoDay } from '../../../shared/dates';
import { PAL } from '../styles/palette';
import { dn, live, mk, nid } from './core';
import { EXT_LANE, KEY_LANE, laneColor, MAX_ENTRIES, MAX_LANES } from './roadmap';
import { barSpan } from './roadmapView';
import type { Computed, Item, Plan, RmEntry, RmLane } from './types';

/** What the bars stand for: a lane per objective with a bar per feature, or one lane with a bar per objective. */
export type RmBars = 'feat' | 'obj';
/** How far off an open decision with no date in the log is first placed, in days: its Needed by is then set by hand. */
export const DEC_AHEAD = 14;
/** lanes: every lane afterwards, the new ones in place (Key dates on top); entries: the new ones only. undated: what
 * was left out for having no date in the plan; guessed: open decisions with no date, placed DEC_AHEAD days out. */
export interface RmBuild { lanes: RmLane[]; entries: RmEntry[]; undated: number; guessed: number }

/**
 * What the plan adds to its roadmap. keys: the key dates, in a Key dates lane on top (every dated release and
 * milestone, and each decision still open while you may see the Decision log, `dec`) and an External dependencies lane
 * at the foot; bars: the work (RmBars), dated as a linked bar is (barSpan). A lane is found by its name before one is
 * made, and made only when something goes in it. Stops at the most a roadmap holds (MAX_LANES: the last lane takes
 * the rest; MAX_ENTRIES).
 */
export function rmFromPlan(S: Plan, C: Computed, o: { keys: boolean; bars: RmBars | null; dec: boolean }, id: () => string = nid): RmBuild {
  const rm = S.roadmap, lanes = [...(rm?.lanes ?? [])], entries: RmEntry[] = [], room = MAX_ENTRIES - (rm?.entries.length ?? 0);
  // Release, decision and item ids are separate lists, so each is looked up in its own.
  const have = new Set((rm?.entries ?? []).flatMap(e => (e.links ?? []).map(l => (e.kind === 'rel' ? 'r:' : e.kind === 'dec' ? 'd:' : 'i:') + l)));
  let undated = 0, guessed = 0, hue = lanes.length;
  const laneOf = (name: string, o2: { color?: string; top?: boolean } = {}) => {
    const k = name.trim().toLowerCase(), l = lanes.find(x => x.name.trim().toLowerCase() === k);
    if (l) return l;
    if (lanes.length >= MAX_LANES) return lanes.at(-1)!;
    const n: RmLane = { id: id(), name: name.slice(0, 200), color: o2.color ?? laneColor(hue++) };
    if (o2.top) lanes.unshift(n); else lanes.push(n);
    return n;
  };
  /** One linked entry on day a (to b, a bar), unless the roadmap links to it already. a null: it has no date yet. */
  const put = (key: string, lane: () => RmLane, kind: RmEntry['kind'], link: string, was: string, a: number | null, b?: number) => {
    if (have.has(key)) return;
    if (a === null) { undated++; return }
    if (entries.length >= room) return;
    have.add(key);
    const l = lane();
    entries.push({ id: id(), lane: l.id, kind, label: '', start: isoDay(a), end: b === undefined ? '' : isoDay(b), links: [link], ...(was ? { was: was.slice(0, 200) } : {}), ...(kind === 'bar' ? { color: l.color } : {}) });
  };
  const keyLane = () => laneOf(KEY_LANE, { color: PAL[9], top: true }), mark = (n: Item, lane: () => RmLane) => put('i:' + n.id, lane, n.type === 'ext' ? 'ext' : 'ms', n.id, n.name, dn(n.due) ?? dn(n.doneOn));
  if (o.keys) {
    for (const rs of C.rel) put('r:' + rs.r.id, keyLane, 'rel', rs.r.id, rs.r.name, dn(rs.r.due) ?? rs.due ?? null);
    for (const n of C.mss) mark(n, keyLane);
    if (o.dec) for (const d of live(S.decisions)) if (d.status === 'proposed' && !have.has('d:' + d.id)) {
      // The log's date is when a decision was made, so an open one often has none: it needs a day to be drawn on.
      const a = dn(d.date);
      if (a === null) guessed++;
      put('d:' + d.id, keyLane, 'dec', d.id, d.title, a ?? C.T + DEC_AHEAD);
    }
  }
  const bar = (n: Item, lane: () => RmLane) => { const s = barSpan(C, [n]); put('i:' + n.id, lane, 'bar', n.id, n.name, s?.[0] ?? null, s?.[1]) };
  if (o.bars === 'obj') { const lane = () => laneOf('Objectives'); for (const n of S.items) if (n.type === 'obj') bar(n, lane) }
  if (o.bars === 'feat') {
    for (const ob of S.items) if (ob.type === 'obj') {
      const fs = (C.kids[ob.id] ?? []).filter(k => k.type === 'feat'), lane = () => laneOf(ob.name.trim() || 'Untitled objective');
      // An objective with no features is one bar itself.
      for (const n of fs.length ? fs : [ob]) bar(n, lane);
    }
    const rest = () => laneOf('Other work');
    for (const f of S.items) if (f.type === 'feat' && C.map[f.parent ?? '']?.type !== 'obj') bar(f, rest);
  }
  if (o.keys) { const lane = () => laneOf(EXT_LANE); for (const n of C.exts) mark(n, lane) }
  return { lanes, entries, undated, guessed };
}

/** The plan item Add to plan makes of a roadmap-only bar (an objective), milestone or external, at the entry's own dates:
 * a bar's Start and End become the objective's Target start and Target end (#604). */
export function rmItem(e: RmEntry, id: string, name: string): Item {
  const it = mk(id, e.kind === 'bar' ? 'obj' : e.kind === 'ext' ? 'ext' : 'ms', null, name);
  if (e.kind === 'bar') { it.startBy = e.start; it.due = e.end } else it.due = e.start;
  if (e.kind === 'ext') { it.status = e.xs ?? 'pending'; it.team = e.team ?? ''; it.ref = e.ref ?? '' }
  return it;
}
