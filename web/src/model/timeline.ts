// The timeline's geometry (the Gantt view and the map's pinned timeline), pure so it can be tested: which rows it
// draws, its date range (objectives' and features' own Start and Due included), its sizes and the header's unit cells.
// surfaces/Timeline.tsx draws from these.
import { dn, uNext, uStart, ZO } from './core';
import { inTop, tlDates } from './compute';
import type { Computed, HeadRow, Item, Plan, Row, TlLanes } from './types';

export interface TlBody { h: number; max: boolean }
export const isHead = (r: Row): r is HeadRow => r.type === 'msh' || r.type === 'exth' || r.type === 'nph' || r.type === 'lane';
/** The dates an item draws on the timeline: tlDates(), plus an objective's or feature's own Start and Due (#557). */
export function tlItemDates(C: Computed, n: Item): number[] {
  const ds = tlDates(C, n), g = C.gd[n.id];
  if (g?.sb != null) ds.push(g.sb);
  if (g?.due != null) ds.push(g.due);
  return ds;
}
/** A row's dates: a collapsed Gantt section's are its items'. */
const rowDates = (C: Computed, r: Row) => isHead(r) ? (r.hid || []).flatMap(n => tlDates(C, n)) : tlItemDates(C, r);

/** What the timeline will draw: rows, date range and sizes, without drawing it. headH: the header's height (TLA_H);
 * body: the map's chosen box height. */
export function tlGeometry(S: Plan, C: Computed, rows: Row[], W: number, LW: number, full: boolean, headH: number, body?: TlBody) {
  const t = S.tl, z = ZO[t.zoom]!, T = C.T;
  // The Gantt keeps its Milestones and External dependencies headers, to collapse them (#244).
  // A section header goes with Dated items only when none of its items has a date.
  const dated = (r: HeadRow) => !t.only || (r.hid || rows.filter(n => !isHead(n) && n.type === (r.type === 'msh' ? 'ms' : 'ext') && inTop(n))).some(n => !isHead(n) && tlDates(C, n).length > 0);
  let list = rows.filter(r => isHead(r) ? full && r.type !== 'nph' && (r.type === 'lane' || dated(r)) : !t.only || tlItemDates(C, r).length > 0);
  // A swimlane none of whose tasks is left shows no heading.
  list = list.filter((r, i) => r.type !== 'lane' || (list[i + 1] !== undefined && !isHead(list[i + 1]!)));
  if (!list.some(r => !isHead(r) || r.hid)) list = [];
  const all = [...list.flatMap(n => rowDates(C, n)), ...S.releases.map(r => dn(r.due)).filter((v): v is number => v !== null), T];
  // ±10 years around the status date: one stray date (year 0002, 9999) would otherwise build millions of cells.
  const lo0 = Math.max(T - 3653, Math.min(...all)), hi0 = Math.min(T + 3653, Math.max(...all));
  const open = full || t.open;
  let ppd = z.ppd; const lo = uStart(lo0 - 2, z.bot); let hi = uNext(uStart(hi0 + 3, z.bot), z.bot);
  // Quarters stretch to fill the box (#594): at their own scale a plan of some months is a strip of slivers.
  if (z.bot === 'quarter') ppd = Math.max(ppd, (W - LW - 6) / (hi - lo));
  while ((hi - lo) * ppd < W - LW - 6 - 1e-6) hi = uNext(hi, z.bot);
  const span = Math.round((hi - lo) * ppd), RH2 = 30, H2 = Math.max(list.length, 1) * RH2;
  const tx = (T - lo) * ppd + ppd / 2;
  // The Gantt's is as tall as its rows (the page scrolls). The map's is as tall as its rows up to the box height
  // it's given, or exactly that height (max false).
  const tb = full || !body ? 0 : body.h, bh = full || !body ? headH + H2 + 3 : body.max ? Math.min(headH + 1 + H2, tb) : tb;
  return { z, T, list, lo0, hi0, open, lo, hi, ppd, span, RH2, H2, ids: list.map(n => n.id), tx: LW + tx, tb, bh, h: open ? (full ? 52 : 54) + (list.length ? bh : 48) : 36 };
}

/** A task's bar as drawn on day T: s0 to e0, its target dates' outline (null with neither), and segs over it: what's
 * done, in progress, past its target end or should have started, each from, to and its class. */
export function taskBar(n: Item, T: number) {
  const sb = dn(n.startBy), du = dn(n.due), st = dn(n.startedOn), dd = dn(n.doneOn), done = n.status === 'done', started = done || n.status === 'doing' || st !== null;
  let s0 = sb ?? du, e0 = du ?? sb; if (s0 !== null && s0 > e0!) [s0, e0] = [e0, s0];
  const a0 = st ?? (done ? dd : n.status === 'doing' ? (s0 ?? T) : null), a1 = done ? (dd ?? a0) : (started ? T : null), segs: [number, number, string][] = [];
  if (a0 !== null && a1 !== null && a1 >= a0) { const c = done ? 'done' : 'prog'; if (du !== null && a1 > du) { if (du >= a0) segs.push([a0, du, c]); segs.push([Math.max(a0, du + 1), a1, 'over']) } else segs.push([a0, a1, c]) }
  if (!started && s0 !== null && T > s0) segs.push([s0, T, 'ls']);
  return { s0, e0, segs };
}
/** Where a task's bar runs, a to b (its outline, else what's done of it), and the last day drawn, an overrun's included;
 * null when it has no bar. */
export function barSpan(n: Item, T: number): { a: number; b: number; end: number } | null {
  const { s0, e0, segs } = taskBar(n, T), last = Math.max(...segs.map(s => s[1]));
  return s0 !== null ? { a: s0, b: e0!, end: Math.max(e0!, last) } : segs.length ? { a: segs[0]![0], b: last, end: last } : null;
}

export interface TlUnit { u: string; cls: 'up' | 'lo'; n: number; a: number; b: number; now: boolean }
/** The header's cells, top row ('up') then bottom ('lo'): unit start n, cut to the range as days a to b; now marks the
 * bottom cell holding today. A cell's left is (a - lo) * ppd, the same scale as the bars. */
export function tlUnits(L: { z: { top: string; bot: string }; lo: number; hi: number; T: number }): TlUnit[] {
  const { z, lo, hi, T } = L, out: TlUnit[] = [];
  for (const [u, cls] of [[z.top, 'up'], [z.bot, 'lo']] as const) for (let n = uStart(lo, u); n < hi; n = uNext(n, u)) {
    const next = uNext(n, u);
    out.push({ u, cls, n, a: Math.max(n, lo), b: Math.min(next, hi), now: cls === 'lo' && T >= n && T < next });
  }
  return out;
}

/** How far a mark on day d takes a press to its left and right, in px, when others stand on its row: half the way to the
 * nearest on another day, up to half of `box`; undefined when it has the whole box. */
export function markReach(d: number, days: readonly number[], ppd: number, box = 24): { l?: number; r?: number } {
  let l = box / 2, r = box / 2;
  for (const o of days) if (o < d) l = Math.min(l, (d - o) * ppd / 2); else if (o > d) r = Math.min(r, (o - d) * ppd / 2);
  return { l: l < box / 2 ? l : undefined, r: r < box / 2 ? r : undefined };
}

/** Gantt swimlanes (#399), display only: the milestone and external sections as they are, then a heading per owner (or
 * Team field) A to Z, the unassigned last, each over its tasks in plan order. rows: rowsVisible() with every group
 * open, so collapsing a feature doesn't hide its tasks from their lane. */
export function ganttLanes(rows: readonly Row[], by: TlLanes): Row[] {
  // One lane per person picked (ownerId), else per text, matched without case or spaces around; named by its first task.
  const out: Row[] = [], lanes = new Map<string, { name: string; ts: Item[] }>();
  for (const r of rows) {
    if (isHead(r) || r.type === 'ms' || r.type === 'ext') { out.push(r); continue }
    if (r.type !== 'task') continue;
    const name = (by === 'owner' ? r.owner : r.team).trim();
    const k = by === 'owner' && r.ownerId !== undefined ? 'person-' + r.ownerId : name.toLowerCase(), l = lanes.get(k);
    if (l) l.ts.push(r); else lanes.set(k, { name, ts: [r] });
  }
  const all = [...lanes].sort(([, a], [, b]) => (!a.name ? 1 : !b.name ? -1 : a.name.localeCompare(b.name)));
  for (const [k, l] of all) out.push({ id: '__lane:' + k, type: 'lane', name: l.name || (by === 'owner' ? 'No owner' : 'No team') }, ...l.ts);
  return out;
}
