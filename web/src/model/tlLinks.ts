// Milestone and external dependency lines on the timeline (#564), pure so they can be tested: the tasks each milestone
// requires and each external holds up, as straight, square-cornered lines between their rows, with conflicts, words for
// the tooltip and stubs for ends that aren't drawn; and the edits the timeline's pickers and drags make to those links.
// surfaces/TlLinks.tsx draws them behind the bars.
import { dn, fd, link } from './core';
import { isHead } from './timeline';
import type { Computed, Item, LinkType, Plan, Row } from './types';

export type Pt = [number, number];
/** One line: its corner points, with an arrowhead at the last when arrow; late in the conflict colour. key: the marker's
 * and the task's ids ("m>t"), or the marker's id and "up", "down" or "stub". at: which end of the task's bar it meets. */
export interface TlLine { key: string; pts: Pt[]; arrow: boolean; late: boolean; tip: string; at?: 's' | 'f' }
/** The tasks at the other end of a marker's links that aren't drawn ("1.2.3 (no dates)"), listed beside it at x, y. */
export interface TlStubs { id: string; x: number; y: number; ends: { id: string; txt: string }[] }

/** A task's bar on the timeline: target start to end (the one it has, alone), null with neither. */
export function tkSpan(n: Item): [number, number] | null {
  const sb = dn(n.startBy), du = dn(n.due), s0 = sb ?? du, e0 = du ?? sb;
  return s0 === null || e0 === null ? null : s0 > e0 ? [e0, s0] : [s0, e0];
}
/** "a", "a and b", "a, b and c". */
const andList = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
/** How far a line steps out past a bar's end before it turns, and how close an end may come to the upright line and
 * still run straight to it. */
const STEP = 8, NEAR = 4;
/** Where a marker's lines meet it, down from its row's top: the milestone's diamond points, the external's square edges. */
const TIP = { ms: [5, 24], ext: [7, 22] } as const;

/**
 * The lines of every drawn milestone and external, given the drawn rows (tlGeometry's list), X (a day to its left edge
 * in pixels), ppd and the row height RH. A milestone gets a line from the end of each task it requires, along that
 * task's row to its date, then up (or down) one shared upright into its diamond; an external one shared upright from
 * its square, then along each task's row into the bar's start (can't start until delivered: a link into the start) or
 * end. An end on the wrong side of the upright steps out past it and runs back along the gap between rows. Plain
 * task-to-task links aren't drawn. Muted lines come first, so conflicts are drawn over them.
 */
export function tlLinks(C: Computed, list: readonly Row[], X: (d: number) => number, ppd: number, RH: number): { lines: TlLine[]; stubs: TlStubs[] } {
  const row = new Map<string, number>(), head = new Set<number>();
  list.forEach((r, i) => { if (isHead(r)) { head.add(i); for (const m of r.hid || []) row.set(m.id, i) } else row.set(r.id, i) });
  const lines: TlLine[] = [], stubs: TlStubs[] = [], nm = (n: Item) => `${C.lbl[n.id]} ${n.name || 'Untitled'}`;
  const marks: [Item, Item[]][] = [
    ...C.mss.map(m => [m, C.own(m).filter(l => C.isT(l.id)).map(l => C.map[l.id]!)] as [Item, Item[]]),
    ...C.exts.map(x => [x, (C.succ[x.id] || []).filter(id => C.isT(id)).map(id => C.map[id]!)] as [Item, Item[]]),
  ];
  for (const [m, ts] of marks) {
    // The lines leave from its due (expected) date, else from when it was delivered.
    const j = row.get(m.id), dl = m.type === 'ext' && m.status === 'delivered' ? dn(m.doneOn) : null, d = dn(m.due) ?? dl;
    if (j === undefined || d === null || !ts.length) continue;
    const ms = m.type === 'ms', top = j * RH, xm = X(d) + ppd / 2 - 0.5, tip = TIP[ms ? 'ms' : 'ext'], ends: TlStubs['ends'] = [];
    const nd = ts.filter(t => t.status === 'done').length, okM = C.done(m.id), due = dn(m.due);
    const sum = ms ? `${nm(m)} is achieved when ${andList(ts.map(t => C.lbl[t.id]!))} ${ts.length === 1 ? 'is' : 'are'} done · ${nd} of ${ts.length} done`
      : `${nm(m)} holds up ${andList(ts.map(t => C.lbl[t.id]!))}${okM ? ' · delivered' : due !== null ? ` · expected ${fd(due)}` : ''}`;
    // The furthest row each upright reaches, above and below the marker.
    let up = Infinity, down = -Infinity;
    for (const t of ts) {
      const i = row.get(t.id), sp = tkSpan(t);
      if (i === undefined || sp === null) { ends.push({ id: t.id, txt: `${C.lbl[t.id]} (${sp ? 'hidden' : 'no dates'})` }); continue }
      const yc = i * RH + RH / 2, xa = X(sp[0]), xb = xa + Math.max(6, (sp[1] - sp[0] + 1) * ppd), gy = i > j ? i * RH : (i + 1) * RH;
      let pts: Pt[], late: boolean, say: string, at: 's' | 'f';
      if (ms) {
        at = 'f'; late = !okM && t.status !== 'done' && sp[1] > d;
        pts = xb <= xm - NEAR ? [[xb, yc], [xm, yc]] : [[xb, yc], [xb + STEP, yc], [xb + STEP, gy], [xm, gy]];
        say = late ? `Conflict: ${nm(t)} is planned to finish ${fd(sp[1])}, after ${nm(m)} is due ${fd(d)}` : sum;
      } else {
        const l = C.links(t).find(x => x.id === m.id)!, fs = l.type[1] === 'S', verb = fs ? 'start' : 'finish', on = fs ? sp[0] : sp[1];
        at = fs ? 's' : 'f'; late = !okM && t.status !== 'done' && (!fs || !C.started(t.id)) && d > on;
        pts = fs ? (xa >= xm + NEAR ? [[xm, yc], [xa, yc]] : [[xm, gy], [xa - STEP, gy], [xa - STEP, yc], [xa, yc]])
          : (xb <= xm - NEAR ? [[xm, yc], [xb, yc]] : [[xm, gy], [xb + STEP, gy], [xb + STEP, yc], [xb, yc]]);
        const inh = !t.deps.includes(l) ? ` · set on feature ${C.lbl[t.parent!]}` : '';
        say = (late ? `Conflict: ${nm(t)} is planned to ${verb} ${fd(on)}, but ${nm(m)} is expected ${fd(d)}`
          : okM ? `${nm(m)} is delivered, so ${nm(t)} can ${verb}` : `${nm(t)} can't ${verb} until ${nm(m)} is delivered${due !== null ? ` (expected ${fd(due)})` : ''}`) + inh;
      }
      const jy = (ms ? pts.at(-1)! : pts[0]!)[1];
      if (i > j) down = Math.max(down, jy); else up = Math.min(up, jy);
      lines.push({ key: `${m.id}>${t.id}`, pts, arrow: !ms, late, tip: say, at });
    }
    // A milestone's uprights end in an arrowhead at its diamond; an external's leave its square.
    if (down > -Infinity) lines.push({ key: m.id + ':down', pts: ms ? [[xm, down], [xm, top + tip[1]]] : [[xm, top + tip[1]], [xm, down]], arrow: ms, late: false, tip: sum });
    if (up < Infinity) lines.push({ key: m.id + ':up', pts: ms ? [[xm, up], [xm, top + tip[0]]] : [[xm, top + tip[0]], [xm, up]], arrow: ms, late: false, tip: sum });
    // A collapsed section's row holds several markers, with no room for words beside one.
    if (ends.length && !head.has(j)) {
      const xr = X(Math.max(d, dl ?? d)) + ppd / 2 + 9, yc = top + RH / 2;
      lines.push({ key: m.id + ':stub', pts: ms ? [[xr + 14, yc], [xr, yc]] : [[xr, yc], [xr + 14, yc]], arrow: true, late: false, tip: sum });
      stubs.push({ id: m.id, x: xr + 18, y: top, ends });
    }
  }
  return { lines: [...lines.filter(l => !l.late), ...lines.filter(l => l.late)], stubs };
}

/** SVG path data through pts; with an arrowhead, the line stops at its base. */
export function pathD(pts: readonly Pt[], arrow: boolean, A = 6): string {
  const p = pts.map(q => [...q] as Pt);
  if (arrow && p.length > 1) { const [x1, y1] = p.at(-2)!, e = p.at(-1)!, len = Math.hypot(e[0] - x1, e[1] - y1) || 1, k = Math.min(A, len) / len; e[0] -= (e[0] - x1) * k; e[1] -= (e[1] - y1) * k }
  return p.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
}
/** A small filled arrowhead at the last point, pointing along the last piece. */
export function arrowD(pts: readonly Pt[], A = 6, W = 3.5): string {
  const [x1, y1] = pts.at(-2)!, [x, y] = pts.at(-1)!, len = Math.hypot(x - x1, y - y1) || 1, ux = (x - x1) / len, uy = (y - y1) / len;
  return `M${x} ${y}L${x - ux * A - uy * W} ${y - uy * A + ux * W}L${x - ux * A + uy * W} ${y - uy * A - ux * W}Z`;
}

/** Ticks (on) or unticks a task in a milestone's Requires, inside mutate(): a finish-to-start link in its deps. */
export function setNeeds(S: Plan, msId: string, taskId: string, on: boolean) {
  const m = S.items.find(i => i.id === msId); if (!m) return;
  const has = m.deps.some(l => l.id === taskId);
  if (on && !has) m.deps = [...m.deps, link(taskId)];
  else if (!on && has) m.deps = m.deps.filter(l => l.id !== taskId);
}
/** Holds a task up until an external is delivered, inside mutate(): 's' it can't start until then (FS), 'f' it can't
 * finish (FF), null not at all. Switching between them changes only the link's type, so a blocked link stays blocked. */
export function setHold(S: Plan, extId: string, taskId: string, at: 's' | 'f' | null) {
  const t = S.items.find(i => i.id === taskId); if (!t) return;
  const l = t.deps.find(x => x.id === extId);
  if (at === null) { if (l) t.deps = t.deps.filter(x => x !== l); return }
  const type: LinkType = at === 's' ? 'FS' : 'FF';
  if (!l) t.deps = [...t.deps, link(extId, type)];
  else if (l.type[1] !== type[1]) l.type = type;
}
