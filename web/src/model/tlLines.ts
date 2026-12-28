// The timeline's connection lines (#564): each milestone's from the tasks it requires, each external's to the tasks it
// holds up. Pure: tlLines() turns the drawn geometry (tlGeometry()) and the plan's links into paths, labels and their
// words; surfaces/TimelineLines.tsx draws them. Straight segments only, square corners.
//   milestone: from a task's end along its row to the milestone's date, then one shared upright line into the diamond.
//   external: one shared upright line out of the marker, then along each task's row into its start or its end.
// An end on the far side of the upright line is reached through the gap between two rows.
import { dn, fd, pl } from './core';
import { barSpan, isHead, type tlGeometry } from './timeline';
import type { Computed, Item, Link } from './types';

/** A line, or the part of a marker's lines they share (task null). late: its dates conflict. */
export interface TlLine { m: string; task: string | null; d: string; late: boolean; arrow: boolean; tip: string }
/** An end that isn't drawn: a short line from (or to) the other end, with a label opening the item. */
interface TlEnd { id: string; txt: string; tip: string }
/** x: where the label starts (side R) or ends (side L); more: ends past the first MAX, in the last label's hint. */
export interface TlStub { key: string; x: number; y: number; side: 'L' | 'R'; ends: TlEnd[]; more: TlEnd[] }
interface TlLines { lines: TlLine[]; stubs: TlStub[] }

type Geo = Pick<ReturnType<typeof tlGeometry>, 'list' | 'lo' | 'ppd' | 'RH2' | 'span' | 'T'>;
/** One connection: the task t waits on, or is required by, the marker m through link l. */
interface Conn { t: Item; l: Link }
interface Mark { n: Item; row: number; x: number }

// Pixels: a marker's half height, the arrowhead's room before a bar, how far a line leaves a bar's end before it turns,
// a label's stub, how near an end counts as meeting the upright line, and how far below the middle a line meets an end.
const HALF = { ms: 9, ext: 7 }, HEAD = 10, OUT = 8, STUB = 14, MEET = 3, END_DY = 4;
/** Labels one stub shows, how many tasks a hint names, and a label's drawn width for its text (to keep labels apart). */
const MAX = 2, NAMES = 6, wide = (s: string) => s.length * 7 + 14;

const isEnd = (l: Link) => l.type[1] === 'F';
const list = (xs: string[]) => { const s = xs.length > NAMES ? [...xs.slice(0, NAMES), `${xs.length - NAMES} more`] : xs; return s.length < 2 ? s.join('') : `${s.slice(0, -1).join(', ')} and ${s.at(-1)}` };
/** The day an external is expected, or was delivered: the marker its lines leave from. */
const extDay = (n: Item) => (n.status === 'delivered' ? dn(n.doneOn) : null) ?? dn(n.due);

/** Why a connection's dates conflict, '' when they don't: the task is planned to start (or finish) before the external
 * it waits on is expected, or to finish after its milestone is due. A satisfied link has nothing left to conflict with. */
function clash(C: Computed, m: Item, { t, l }: Conn): string {
  if (C.sat(l)) return '';
  const s = dn(t.startBy), e = dn(t.due), at = m.type === 'ext' ? extDay(m) : dn(m.due); if (at === null) return '';
  const start = m.type === 'ext' ? !isEnd(l) && s !== null : l.type[0] === 'S' && s !== null || e === null, day = start ? s : e;
  if (day === null || (m.type === 'ext' ? day >= at : day <= at)) return '';
  return `Conflict: ${C.lbl[t.id]} is planned to ${start ? 'start' : 'finish'} ${fd(day)}, but ${C.lbl[m.id]} is ${m.type === 'ext' ? 'expected' : 'due'} ${fd(at)}`;
}
/** An external's connection in words. */
function extSay(C: Computed, m: Item, { t, l }: Conn): string {
  const at = extDay(m), v = isEnd(l) ? 'finish' : 'start', T = C.lbl[t.id], X = C.lbl[m.id], bk = l.st === 'blocked' ? '. The link is marked blocked' : '';
  return C.sat(l) ? `${T} can ${v}: ${X} was delivered${at === null ? '' : ' ' + fd(at)}${bk}` : `${T} can't ${v} until ${X} is delivered${at === null ? '' : ` (expected ${fd(at)})`}${bk}`;
}
/** What a milestone is waiting for, in words. */
function msSay(C: Computed, m: Item, cs: Conn[]): string {
  const rest = C.links(m).filter(l => !C.isT(l.id)).map(l => C.lbl[l.id]!);
  return `${C.lbl[m.id]} is achieved when ${list(cs.map(c => C.lbl[c.t.id]!))} ${cs.length === 1 ? 'is' : 'are'} done · ${cs.filter(c => C.sat(c.l)).length} of ${cs.length} done${rest.length ? ` · also needs ${list(rest)}` : ''}`;
}

/** Every milestone's and external's connections to tasks, a feature's own links counting for each of its tasks. */
function connections(C: Computed): Map<Item, Conn[]> {
  const by = new Map<Item, Conn[]>(), add = (m: Item, c: Conn) => { const a = by.get(m); if (a) a.push(c); else by.set(m, [c]) };
  for (const m of C.mss) for (const l of C.links(m)) if (C.isT(l.id)) add(m, { t: C.map[l.id]!, l });
  for (const t of C.order) for (const l of C.links(t)) if (C.isX(l.id)) add(C.map[l.id]!, { t, l });
  return by;
}

/** Labels in one row keep apart. put() finds room for one w wide left of l or right of r: on side, then the other, then
 * past what's there; with stay (a task's end, where the side says which end), past what's there before the other side. */
function placer(span: number) {
  const taken = new Map<number, [number, number][]>();
  const take = (row: number, a: number, b: number) => { const r = taken.get(row); if (r) r.push([a, b]); else taken.set(row, [[a, b]]) };
  const put = (row: number, l: number, r: number, w: number, side: 'L' | 'R', stay: boolean): { side: 'L' | 'R'; x: number } => {
    const used = taken.get(row) || [], hit = (x: number) => used.find(([a, b]) => x < b && a < x + w), other = side === 'L' ? 'R' : 'L';
    for (const [s, past] of stay ? [[side, true], [other, true]] as const : [[side, false], [other, false], [side, true], [other, true]] as const) {
      let x = s === 'L' ? l - w : r;
      if (past) for (let h = hit(x); h; h = hit(x)) x = s === 'L' ? h[0] - w - 2 : h[1] + 2;
      if (x < 0 || x + w > span || hit(x)) continue;
      take(row, x, x + w); return { side: s, x: s === 'L' ? x + w : x };
    }
    return { side, x: side === 'L' ? l : r };
  };
  return { take, put };
}

export function tlLines(C: Computed, L: Geo): TlLines {
  const { lo, ppd, RH2: RH, T } = L, X = (d: number) => (d - lo) * ppd, cy = (row: number) => row * RH + RH / 2;
  const rowOf = new Map<string, number>(); L.list.forEach((r, i) => { if (isHead(r)) r.hid?.forEach(n => rowOf.set(n.id, i)); else rowOf.set(r.id, i) });
  const lines: TlLine[] = [], stubs: TlStub[] = [], P = placer(L.span);
  const dayOf = (m: Item) => m.type === 'ext' ? extDay(m) : dn(m.due);
  const mark = (n: Item): Mark | null => { const row = rowOf.get(n.id), d = dayOf(n); return row === undefined || d === null ? null : { n, row, x: Math.round(X(d) + ppd / 2) } };
  /** A task's drawn left and right edges; r0 where its outline ends, before an overrun. */
  const bar = (t: Item) => { const s = barSpan(t, T); return s && { l: Math.round(X(s.a)), r0: Math.round(Math.max(X(s.a) + 6, X(s.b + 1))), r: Math.round(Math.max(X(s.a) + 6, X(s.end + 1))) } };
  const end = (n: Item, dated: boolean, tip: string): TlEnd => ({ id: n.id, txt: `${C.lbl[n.id]} (${dated ? 'hidden' : 'no dates'})`, tip: `${tip}. ${C.lbl[n.id]} ${n.name || 'Untitled'} ${dated ? 'is hidden by a filter or a collapsed row' : 'has no dates'}. Click to open it` });
  /** A stub from x0 (l to r is what's drawn there) to its labels. into: which way the arrow points, toward the drawn end or the label. */
  const stub = (key: string, row: number, y: number, [l, r]: [number, number], prefer: 'L' | 'R', all: TlEnd[], into: boolean, ln: Omit<TlLine, 'd' | 'arrow'>, arrow = true, stay = false) => {
    const ends = all.slice(0, MAX), more = all.slice(MAX), w = [...ends.map(e => e.txt), ...(more.length ? [`+${more.length}`] : [])].reduce((s, t) => s + wide(t) + 2, 0);
    const { side, x } = P.put(row, l - STUB, r + STUB, w, prefer, stay), from = side === 'L' ? l : r;
    stubs.push({ key, x, y, side, ends, more });
    lines.push({ ...ln, d: into ? `M${x},${y}H${from}` : `M${from},${y}H${x}`, arrow });
  };

  const by = connections(C), marks = new Map<Item, Mark | null>();
  for (const m of by.keys()) { const k = mark(m); marks.set(m, k); if (k) P.take(k.row, k.x - HALF.ms, k.x + HALF.ms) }
  for (const m of [...C.mss, ...C.exts]) if (!by.has(m)) { const k = mark(m); if (k) P.take(k.row, k.x - HALF.ms, k.x + HALF.ms) }
  // Ends whose marker isn't drawn, gathered per side of the task's bar.
  const lone = new Map<string, { t: Item; side: 'L' | 'R'; into: boolean; m: string; ends: TlEnd[] }>();

  for (const [m, cs] of by) {
    const M = marks.get(m)!, ms = m.type === 'ms', whole = ms ? msSay(C, m, cs) : '', say = (c: Conn) => clash(C, m, c) || (ms ? whole : extSay(C, m, c));
    if (!M) {
      for (const c of cs) {
        if (!rowOf.has(c.t.id) || !barSpan(c.t, T)) continue;
        const side = ms || isEnd(c.l) ? 'R' : 'L', k = `${c.t.id}:${ms ? 'm' : 'x'}${side}`, e = end(m, dayOf(m) !== null, say(c)), g = lone.get(k);
        if (g) g.ends.push(e); else lone.set(k, { t: c.t, side, into: !ms, m: m.id, ends: [e] });
      }
      continue;
    }
    const gone: TlEnd[] = [], half = ms ? HALF.ms : HALF.ext;
    // The shared upright line, below the marker (1) and, for tasks drawn above it, above (-1): how far it reaches.
    const reach = { 1: M.row * RH, [-1]: M.row * RH } as Record<1 | -1, number>, via = { 1: [] as Conn[], [-1]: [] as Conn[] } as Record<1 | -1, Conn[]>;
    for (const c of cs) {
      const row = rowOf.get(c.t.id), b = bar(c.t);
      if (row === undefined) { gone.push(end(c.t, !!b, say(c))); continue }
      const dir = row > M.row ? 1 : -1, y = cy(row), gap = dir > 0 ? row * RH : (row + 1) * RH, ln = { m: m.id, task: c.t.id, late: !!clash(C, m, c), tip: say(c) };
      let at = y;
      if (!b) stub(`${m.id}>${c.t.id}`, row, y, [M.x, M.x], ms ? 'L' : 'R', [end(c.t, false, say(c))], ms, ln, !ms);
      else if (ms) {
        const near = b.r0 <= M.x + MEET;
        if (!near) at = gap;
        lines.push({ ...ln, arrow: false, d: near ? `M${Math.min(b.r0, M.x)},${y}H${M.x}` : `M${b.r0},${y}H${b.r0 + OUT}V${gap}H${M.x}` });
      } else {
        const fin = isEnd(c.l), ye = fin ? y + END_DY : y, ahead = fin ? M.x >= b.r0 + HEAD : M.x <= b.l - HEAD, x = fin ? b.r0 : b.l;
        at = ahead ? ye : gap;
        lines.push({ ...ln, arrow: true, d: ahead ? `M${M.x},${ye}H${x}` : `M${M.x},${gap}H${x + (fin ? HEAD : -HEAD)}V${ye}H${x}` });
      }
      via[dir].push(c); reach[dir] = dir > 0 ? Math.max(reach[1], at) : Math.min(reach[-1], at);
    }
    for (const dir of [1, -1] as const) if (via[dir].length) {
      const y0 = cy(M.row) + dir * half, says = [...new Set(via[dir].map(say))];
      lines.push({ m: m.id, task: null, late: via[dir].every(c => !!clash(C, m, c)), arrow: ms, d: ms ? `M${M.x},${reach[dir]}V${y0}` : `M${M.x},${y0}V${reach[dir]}`,
        tip: ms ? whole : says.length > NAMES ? [...says.slice(0, NAMES), `and ${pl(says.length - NAMES, 'more task')}`].join('\n') : says.join('\n') });
    }
    if (gone.length) stub(m.id, M.row, cy(M.row), [M.x - half, M.x + half], ms ? 'L' : 'R', gone, ms, { m: m.id, task: null, late: false, tip: ms ? whole : gone.map(e => e.tip).slice(0, NAMES).join('\n') });
  }
  for (const [k, { t, side, into, m, ends }] of lone) { const row = rowOf.get(t.id)!, b = bar(t)!, y = cy(row); stub(k, row, y, [b.l, b.r], side, ends, into, { m, task: t.id, late: false, tip: ends.map(e => e.tip).join('\n') }, true, true) }
  return { lines, stubs };
}
