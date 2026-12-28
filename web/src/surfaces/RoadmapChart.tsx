// The High-level roadmap's drawing (#397): lane names down the left, then one SVG of the time axis, lanes, entries
// (RoadmapShapes.tsx), the arrows between them and the dashed Time now line, each entry in its layer. Read only in the
// Status report (no pick). While editing (#554), drag an entry anywhere: across for its dates (a roadmap-only one, or
// after a confirm a bar linked to objectives and features, #557, whose Start and Due it then changes),
// up or down to place it by hand, into another lane too; drag a bar's ends for its dates and its bottom edge for its
// height, a line's ends, or the dot at an entry's right onto another entry for an arrow. Each drag has a keyboard twin:
// the arrow keys move a focused entry a week (Shift: a day) or up and down, Alt with them a bar's end or its size;
// Enter opens it, Delete removes it. A double click on an empty spot in a lane adds a bar from that day (#571). Above
// the chart, the caption an exported, printed or presented roadmap carries; under it, the legend and the key dates
// (RoadmapFoot.tsx).
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { isoDay } from '../../../shared/dates';
import { fd, fr, uLabel } from '../model/core';
import { RAGS } from '../model/report';
import { isMark, MAX_Y, MIN_LANE, RM_KINDS } from '../model/roadmap';
import { ARROW_Z, barFits, besideGap, chartName, chartScroll, dropIn, dropZ, fitName, nameRoom, nudgeIn, rmLayout, RMS, rmWhen, subLine, subText, zOf, type RmLaneLaid, type RmLaneShown, type RmPlaced, type RmShownAll } from '../model/roadmapView';
import type { RmArrow } from '../model/types';
import { addArrow, addEntry, askDates, deleteEntry, dropEntry, sayStays, setArrow, sizeLane, type RmDrop } from '../state/roadmap';
import { textMeter } from '../state/textMeter';
import { useChartWidth } from '../ui/chartWidth';
import { RoadmapFoot } from './RoadmapFoot';
import { ArrowBody, BarBody, LineBody, MarkBody, markTip, TextBody, tone } from './RoadmapShapes';

/** A drag in progress: which entry, which part (the whole, a bar's start, end or bottom edge, a line's start or end,
 * or its arrow dot), how far in pixels, and for an arrow the point it has reached and the entry under it. */
type Part = 'move' | 'a' | 'b' | 'h' | 'p1' | 'p2' | 'link';
interface Drag { id: string; part: Part; x0: number; y0: number; dx: number; dy: number; px: number; py: number; to: string | null }

/** A marker's state in words for the screen reader. */
const STATE: Record<string, string> = { reached: 'reached', decided: 'decided', released: 'released', late: 'late', risk: 'at risk', open: 'open', active: 'in progress', gone: 'deleted' };

function says(p: RmPlaced, moves: boolean) {
  const e = p.e, when = e.a === null ? 'no date' : e.kind === 'bar' || e.kind === 'line' ? fr(e.a, e.b ?? e.a) : fd(e.a);
  // The name starts with the words on screen (WCAG 2.5.3): the label, then a marker's second line, said even when the
  // chart leaves it off.
  // A short name of its own is on screen instead, so it leads.
  const full = e.label || RM_KINDS[e.kind], seen = e.short?.replace(/…$/, ''), name = seen && !full.startsWith(seen) ? `${e.short}, ${full}` : full;
  const plain = e.kind === 'text' || e.kind === 'line' || e.kind === 'sym';
  return `${name}${subText(e) ? ', ' + subText(e) : ''}. ${RM_KINDS[e.kind]}, ${when}${isMark(e.kind) && STATE[e.state] ? ', ' + STATE[e.state] : ''}${plain ? '' : ', ' + RAGS[e.rag]}${e.pct === undefined ? '' : `, ${e.pct}% done`}${e.gone ? '. Its plan item was deleted' : e.grp ? '. Follows the dates of its objectives and features; moving it changes them' : e.sets ? '. Follows the plan; moving it changes its date there' : e.linked ? '. Follows the plan' : ''}${moves ? '. Arrow keys move it' : ''}`;
}

const NOW = 'Status date';

export function RoadmapChart({ v, pick, laneTools, corner, cap, edit = false }: {
  v: RmShownAll; pick?: (id: string) => void; laneTools?: (l: RmLaneShown, i: number) => ReactNode; corner?: ReactNode; cap?: ReactNode; edit?: boolean;
}) {
  const [box, width] = useChartWidth(960, 360), svg = useRef<SVGSVGElement>(null), [tw, setTw] = useState<ReadonlyMap<string, number> | null>(null);
  const uid = useId().replace(/\W/g, '');
  // Labels are measured in the chart's own font, so bars and markers keep clear of each other's text; where nothing can
  // measure text (jsdom), an average character width stands in.
  useLayoutEffect(() => {
    const tell = textMeter(svg.current), w = new Map<string, number>();
    if (!tell) return;
    for (const l of v.lanes) for (const e of l.entries) for (const t of [e.label, e.short, subLine(e), e.dates ? rmWhen(e) : '']) if (t && !w.has(t)) w.set(t, tell(t));
    w.set(NOW, tell(NOW));
    setTw(w);
  }, [v]);
  const width0 = (s: string) => tw?.get(s) ?? s.length * RMS.CH, nowW = width0(NOW);
  // A lane's bottom edge dragged (#554): its height so far, drawn live; set on release.
  const [laneDrag, setLaneDrag] = useState<LaneDrag | null>(null);
  // An arrow dragged sideways (#554): the day its upright leg is on so far, drawn live; set on release.
  const [arrowDrag, setArrowDrag] = useState<{ id: string; x0: number; leg: string | null } | null>(null), arrowMoved = useRef(false);
  const vv = useMemo(() => {
    let out = laneDrag ? { ...v, lanes: v.lanes.map(l => l.id === laneDrag.id ? { ...l, h: laneDrag.h } : l) } : v;
    const ad = arrowDrag, leg = ad?.leg;
    if (ad && leg && out.arrows) out = { ...out, arrows: out.arrows.map(a => a.id === ad.id ? { ...a, leg } : a) };
    return out;
  }, [v, laneDrag, arrowDrag]);
  const L = useMemo(() => rmLayout(vv, width, tw ? s => tw.get(s) ?? s.length * RMS.CH : undefined), [vv, width, tw]);
  // A roadmap wider than its box opens at Time now, not years before it (#605).
  const seen = useRef<{ lo: number; ppd: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current, now = { lo: v.lo, ppd: L.ppd };
    if (!el) return;
    const to = chartScroll(seen.current, now, el.scrollLeft, el.clientWidth - L.lw, L.tx);
    seen.current = now;
    if (to !== null) scrollAcross(el, to);
  }, [box, v.lo, L.ppd, L.lw, L.tx]);
  const [drag, setDrag] = useState<Drag | null>(null), moved = useRef(false);
  const laneOf = useMemo(() => new Map(L.lanes.flatMap(l => l.placed.map(p => [p.e.id, l] as const))), [L]);
  const { HEAD } = RMS, H = L.H + 26;
  // A linked bar over objectives and features (#557) is dated too, and a linked release, milestone or external (#571):
  // their days are the plan's, so a drop asks before changing them there.
  // An open decision's Needed by is its own even when linked (#571), so it moves like a roadmap-only entry's.
  const inPlan = (p: RmPlaced) => !!p.e.grp || !!p.e.sets;
  const can = edit && !!pick, canDate = (p: RmPlaced) => can && (!p.e.linked || inPlan(p) || !!p.e.own);
  const drop = (p: RmPlaced, ch: RmDrop) => { if (inPlan(p) && (ch.da || ch.db)) askDates(p.e.id, ch); else dropEntry(p.e.id, ch) };
  /** A drop that moves the entry, on top of whatever it lands on. */
  const land = (p: RmPlaced, ch: RmDrop) => { const z = dropZ(v, p.e.id, ch, width, width0); drop(p, z === undefined ? ch : { ...ch, z }) };
  const days = (dx: number) => Math.round(dx / L.ppd);
  /** The days a drag has taken an entry across. One whose days are the plan's stays on its day while it is dragged
   * more down than across, so placing it never asks to change its date. */
  const across = (p: RmPlaced, part: Part, dx: number, dy: number) => !canDate(p) || (inPlan(p) && part === 'move' && Math.abs(dy) > Math.abs(dx)) ? 0 : days(dx);
  // An arrow's leg stands on the day under the pointer; a click without a drag opens the entry it comes from.
  const legAt = (clientX: number) => isoDay(Math.max(v.lo, Math.min(v.hi - 1, v.lo + Math.floor((clientX - (svg.current?.getBoundingClientRect().left ?? 0)) / L.ppd))));
  const arrowDown = (id: string) => (ev: PointerEvent<SVGElement>) => {
    if (ev.button !== 0) return;
    ev.stopPropagation(); ev.currentTarget.setPointerCapture(ev.pointerId); arrowMoved.current = false;
    setArrowDrag({ id, x0: ev.clientX, leg: null });
  };
  const arrowMove = (ev: PointerEvent<SVGElement>) => {
    if (!arrowDrag) return;
    if (Math.abs(ev.clientX - arrowDrag.x0) > 3) arrowMoved.current = true;
    const leg = arrowMoved.current ? legAt(ev.clientX) : null;
    if (leg && leg !== arrowDrag.leg) setArrowDrag({ ...arrowDrag, leg });
  };
  const arrowUp = (a: RmArrow) => () => {
    const leg = arrowDrag?.leg;
    setArrowDrag(null);
    if (arrowMoved.current && leg) setArrow(a.id, x => { x.leg = leg }); else pick?.(a.from);
  };

  const down = (p: RmPlaced, part: Part) => (ev: PointerEvent<SVGElement>) => {
    if (!can || ev.button !== 0) return;
    if ((part === 'a' || part === 'b') && !canDate(p)) return;
    ev.stopPropagation(); ev.currentTarget.setPointerCapture(ev.pointerId); moved.current = false;
    const r = svg.current?.getBoundingClientRect();
    setDrag({ id: p.e.id, part, x0: ev.clientX, y0: ev.clientY, dx: 0, dy: 0, px: ev.clientX - (r?.left ?? 0), py: ev.clientY - (r?.top ?? 0), to: null });
  };
  const move = (ev: PointerEvent<SVGElement>) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x0, dy = ev.clientY - drag.y0, r = svg.current?.getBoundingClientRect();
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved.current = true;
    let to: string | null = null;
    if (drag.part === 'link') {
      const at = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-rm]')?.getAttribute('data-rm') ?? null;
      to = at && at !== drag.id ? at : null;
    }
    setDrag({ ...drag, dx, dy, px: ev.clientX - (r?.left ?? 0), py: ev.clientY - (r?.top ?? 0), to });
  };
  const up = (p: RmPlaced) => () => {
    if (!drag) return;
    const { id, part, dx, dy, to } = drag, l = laneOf.get(id);
    setDrag(null);
    if (!moved.current || !l) return;
    const dd = across(p, part, dx, dy);
    if (part === 'move' && !canDate(p) && Math.abs(dx) > Math.abs(dy)) sayStays(p.e);
    if (part === 'link') { if (to) addArrow(id, to); return }
    if (part === 'a') drop(p, { da: dd });
    else if (part === 'b') drop(p, { db: dd });
    else if (part === 'h') dropEntry(id, { h: p.h + dy });
    else if (p.e.kind === 'line') {
      // Its middle says which lane a line is in too (#602), whether the whole line or one end was dragged.
      const y1 = part === 'p2' ? p.y : p.y + dy, y2 = (p.y2 ?? p.y) + (part === 'p1' ? 0 : dy), ch = { da: part === 'p2' ? 0 : dd, db: part === 'p1' ? 0 : dd, ...dropIn(L.lanes, y1, y2) };
      if (part === 'move') land(p, ch); else dropEntry(id, ch);
    } else if (Math.abs(dy) >= 4) {
      // Up or down places it by hand, in the lane its middle is dropped in.
      const { lane, y } = dropIn(L.lanes, p.y + dy, p.y + dy + p.h);
      land(p, { da: dd, db: dd, lane, y });
    } else if (dd) land(p, { da: dd, db: dd });
  };
  // The entries are drawn by layer but read lane by lane, left to right: one of them is the Tab stop, and Tab and
  // Shift+Tab walk the rest in reading order (#610).
  const order = useMemo(() => L.lanes.flatMap(l => [...l.placed].sort((a, b) => a.x - b.x || a.y - b.y).map(p => p.e.id)), [L]);
  const [at, setAt] = useState<string | null>(null), stop = at && order.includes(at) ? at : order[0];
  const key = (p: RmPlaced) => (ev: KeyboardEvent) => {
    if (ev.key === 'Tab') {
      const to = order[order.indexOf(p.e.id) + (ev.shiftKey ? -1 : 1)], el = to && svg.current?.querySelector<SVGElement>(`[data-rm="${to}"]`);
      if (el) { ev.preventDefault(); el.focus() }
      return;
    }
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick?.(p.e.id); return }
    if (can && (ev.key === 'Delete' || ev.key === 'Backspace')) { ev.preventDefault(); deleteEntry(p.e.id); return }
    const l = laneOf.get(p.e.id);
    if (!can || !l || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) return;
    ev.preventDefault();
    const n = ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 1;
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      const by = n * (ev.shiftKey ? 1 : 8);
      if (ev.altKey) dropEntry(p.e.id, { h: p.h + by });
      else {
        const to = nudgeIn(v, p.e.id, by, width, width0);
        if (to) land(p, p.e.kind === 'line' ? to : { lane: to.lane, y: to.y });
      }
      return;
    }
    if (!canDate(p)) { sayStays(p.e); return }
    const d = n * (ev.shiftKey ? 1 : 7);
    if (ev.altKey && (p.e.kind === 'bar' || p.e.kind === 'line')) drop(p, { db: d }); else land(p, { da: d, db: d });
  };
  /** tip: what the entry leaves off, shown on hover and on focus. */
  const common = (p: RmPlaced, tip?: string) => ({ 'data-tip': tip, ...(pick ? {
    tabIndex: p.e.id === stop ? 0 : -1, onFocus: () => setAt(p.e.id), role: 'button', 'aria-label': says(p, can), 'data-rm': p.e.id, onKeyDown: key(p), onPointerMove: move, onPointerUp: up(p), onPointerCancel: () => setDrag(null),
    onClick: () => { if (!moved.current) pick(p.e.id); moved.current = false },
  } : { 'aria-label': says(p, false), role: 'img', 'data-rm': p.e.id }) });
  /** How far the drag has taken an entry so far: across by whole days (only one whose dates are its own), down freely. */
  const shift = (p: RmPlaced) => drag?.id === p.e.id ? { x: across(p, drag.part, drag.dx, drag.dy) * L.ppd, y: drag.dy, part: drag.part } : { x: 0, y: 0, part: 'move' as Part };
  const cls = (p: RmPlaced, base: string) => `${base}${p.e.ink ? ' inked' : ''}${can ? ' mov' : ''}${drag?.id === p.e.id ? ' drag' : ''}${drag?.to === p.e.id ? ' target' : ''}`;
  /** The dot at an entry's right: drag it onto another entry for an arrow. */
  const linkDot = (p: RmPlaced, x: number, y: number) => can && p.e.kind !== 'line' ? <circle className="rm-lk rm-act" cx={x} cy={y} r={5} onPointerDown={down(p, 'link')} /> : null;

  function bar(p: RmPlaced) {
    const s = shift(p), e = p.e;
    const x = s.part === 'move' || s.part === 'a' ? p.x + s.x : p.x, y = s.part === 'move' ? p.y + s.y : p.y;
    const w = Math.max(8, s.part === 'a' ? p.w - s.x : s.part === 'b' ? p.w + s.x : p.w), h = s.part === 'h' ? Math.max(12, p.h + s.y) : p.h;
    // While a bar's end is dragged, its label moves in or out as the bar's width allows.
    const lp = e.lp ?? (s.part === 'move' ? p.lp : barFits(width0(e.label), h, w, e.shape) ? 'in' : 'above');
    const name = fitName(e.label, width0(e.label), nameRoom(lp, { x, w, h, shape: e.shape }, L.span));
    return <g key={e.id} className={cls(p, 'rm-bar' + (e.gone ? ' gone' : '') + (e.fill ? ' f-' + e.fill : ''))} style={tone(e.color, e.ink)} transform={`translate(${x},${y})`} onPointerDown={down(p, 'move')} {...common(p, name === e.label ? undefined : e.label)}>
      <BarBody e={e} name={name} w={w} h={h} lp={lp} uid={uid + e.id} />
      {can ? <>{canDate(p) ? <><rect className="rm-rz rm-act" x={-3} y={0} width={8} height={h} onPointerDown={down(p, 'a')} />
        <rect className="rm-rz rm-act" x={w - 5} y={0} width={8} height={h} onPointerDown={down(p, 'b')} /></> : null}
        <rect className="rm-rzh rm-act" x={6} y={h - 4} width={Math.max(0, w - 12)} height={8} onPointerDown={down(p, 'h')} />
        {linkDot(p, w + 8, h / 2)}</> : null}
    </g>;
  }
  function mark(p: RmPlaced) {
    const s = shift(p), e = p.e, size = s.part === 'h' ? Math.max(10, p.h + s.y) : p.h, own = e.paint ? ' own' : '';
    return <g key={e.id} className={cls(p, `rm-mk k-${e.kind} ${e.state}${own}`)} style={tone(e.paint ?? 'var(--mark)', e.ink)} transform={`translate(${p.x + s.x},${p.y + (s.part === 'move' ? s.y : 0)})`}
      onPointerDown={down(p, 'move')} {...common(p, markTip(e))}>
      <MarkBody e={e} s={size} lp={p.lp} lx={p.lx} flip={p.flip} uid={uid + e.id} />
      {/* The dot for an arrow comes after a name on its right. */}
      {linkDot(p, p.lp === 'right' && !p.flip ? size / 2 + besideGap(e) + width0(chartName(e)) + 10 : size / 2 + 18, size / 2)}
    </g>;
  }
  function note(p: RmPlaced) {
    const s = shift(p), e = p.e, w = Math.min(p.w, L.span - p.x), text = fitName(e.label, p.w, L.span - p.x);
    return <g key={e.id} className={cls(p, 'rm-note')} style={tone(e.paint ?? 'var(--ink)')} transform={`translate(${p.x + s.x},${p.y + s.y})`} onPointerDown={down(p, 'move')} {...common(p, text === e.label ? undefined : e.label)}>
      <TextBody e={e} text={text} w={w} h={p.h} />{linkDot(p, w + 8, p.h / 2)}
    </g>;
  }
  function line(p: RmPlaced) {
    const s = shift(p), e = p.e, m = s.part === 'move';
    const x1 = p.x + (m || s.part === 'p1' ? s.x : 0), y1 = p.y + (m || s.part === 'p1' ? s.y : 0);
    const x2 = (p.x2 ?? p.x) + (m || s.part === 'p2' ? s.x : 0), y2 = (p.y2 ?? p.y) + (m || s.part === 'p2' ? s.y : 0);
    return <g key={e.id} className={cls(p, 'rm-line')} style={tone(e.paint ?? 'var(--mute)')} onPointerDown={down(p, 'move')} {...common(p)}>
      <LineBody e={e} x1={x1} y1={y1} x2={x2} y2={y2} w={p.h} />
      {can ? <><circle className="rm-pt rm-act" cx={x1} cy={y1} r={6} onPointerDown={down(p, 'p1')} /><circle className="rm-pt rm-act" cx={x2} cy={y2} r={6} onPointerDown={down(p, 'p2')} /></> : null}
    </g>;
  }

  // Everything in its layer: lower first, the same layer in the order laid out.
  const layers: [number, ReactNode][] = [];
  for (const l of L.lanes) for (const p of l.placed) layers.push([zOf(p.e), p.e.kind === 'bar' ? bar(p) : p.e.kind === 'line' ? line(p) : p.e.kind === 'text' ? note(p) : mark(p)]);
  for (const a of L.arrows) {
    const id = a.a.id;
    layers.push([ARROW_Z, <g key={'a' + id} className={'rm-arw' + (arrowDrag?.id === id ? ' drag' : '')} data-rm-arrow={id} style={tone(a.a.color ?? 'var(--mark)')}>
      <ArrowBody a={a} />
      {can ? <path className="rm-ahit" d={a.d} onPointerDown={arrowDown(id)} onPointerMove={arrowMove} onPointerUp={arrowUp(a.a)} onPointerCancel={() => setArrowDrag(null)}
        data-tip="Drag sideways to move this arrow; click to open the entry it comes from" data-tipat="" /> : null}
    </g>]);
  }
  layers.sort((a, b) => a[0] - b[0]);
  const from = drag?.part === 'link' ? L.lanes.flatMap(l => l.placed).find(p => p.e.id === drag.id) : undefined;
  // Weeks start on Mondays, so a month seldom starts on a column's edge: its line then stays in the header's top row
  // rather than cutting a week in two.
  const edges = new Set(L.units.filter(c => c.cls === 'lo').map(c => c.a));

  return <figure className="rm-scroll" ref={box} aria-label="Roadmap">
    <div className={'rm-in' + (L.lw < RMS.LW ? ' narrow' : '')} id="rm-in" style={{ width: L.lw + L.span }}>
      {cap ? <div className="rm-cap rm-stick" style={{ width }}><div className="rm-capi">{cap}</div></div> : null}
      <div className="rm-row">
      <div className="rm-lanes" style={{ width: L.lw }}>
        <div className="rm-corner" style={{ height: HEAD }}>{corner}</div>
        {L.lanes.map((l, i) => <div key={l.lane.id} className={'rm-lh' + (l.lane.folded ? ' folded' : '')} data-lane={l.lane.id} style={{ height: l.h, ...tone(l.lane.color) }}>
          <span className="rm-ln"><span className="rm-lnm" {...clampName(l, L.lw < RMS.LW)}>{l.lane.name || 'Untitled lane'}</span>
            {l.off ? <span className="rm-off">{l.lane.folded ? `${l.off} folded` : `${l.off} out of range`}</span> : null}</span>
          {laneTools?.(l.lane, i)}
          {can && !l.lane.folded ? <LaneEdge l={l} drag={laneDrag} setDrag={setLaneDrag} /> : null}
        </div>)}
      </div>
      <svg ref={svg} className="rm-svg" width={L.span} height={H} aria-label="Roadmap time axis">
        {L.units.map(c => { const x = L.x(c.a), w = (c.b - c.a) * L.ppd, top = c.cls === 'up', y = top ? 0 : v.zoom === 'year' ? 0 : HEAD / 2;
          const say = top && c.u === 'month' ? `${uLabel(c.n, 'month')} ${uLabel(c.n, 'year')}` : uLabel(c.n, c.u);
          return <g key={c.cls + c.n} className={'rm-u ' + c.cls + (c.now ? ' now' : '')}>
            <rect x={x} y={y} width={w} height={top || v.zoom !== 'year' ? HEAD / 2 : HEAD} />
            <text x={x + (c.u === 'day' ? 4 : 6)} y={y + (top || v.zoom !== 'year' ? HEAD / 4 : HEAD / 2)}>{say}</text>
          </g> })}
        {L.lanes.map((l, i) => <rect key={l.lane.id} className={'rm-lb' + (i % 2 ? ' odd' : '') + (l.lane.fill ? ' tint' : '')} style={l.lane.fill ? tone(l.lane.fill) : undefined} x={0} y={l.y} width={L.span} height={l.h}
          onDoubleClick={can && !l.lane.folded ? ev => addEntry('bar', l.lane.id, legAt(ev.clientX)) : undefined} />)}
        {/* Every column's border runs from the header to the foot of the last lane, over the lanes' backgrounds; where a
            top-row unit (a month, a year) starts on a column's edge, the line is heavier. */}
        <g className="rm-gridg" aria-hidden="true">{L.units.filter(c => c.a > v.lo).map(c => <line key={c.cls + c.n} className={'rm-grid ' + c.cls} x1={L.x(c.a)} x2={L.x(c.a)}
          y1={c.cls === 'up' || v.zoom === 'year' ? 0 : HEAD / 2} y2={c.cls === 'lo' || edges.has(c.a) ? L.H : HEAD / 2} />)}</g>
        {L.tx === null ? null : <g className="rm-now"><line x1={L.tx} x2={L.tx} y1={HEAD / 2} y2={L.H} /><text x={Math.max(nowW / 2, Math.min(L.span - nowW / 2, L.tx))} y={L.H + 16}>{NOW}</text></g>}
        {layers.map(([, n]) => n)}
        {from && drag ? <line className="rm-linking" x1={isMark(from.e.kind) ? from.x + from.h / 2 : from.x + from.w} y1={from.y + from.h / 2} x2={drag.px} y2={drag.py} /> : null}
      </svg>
      </div>
      <RoadmapFoot v={v} width={width} />
    </div>
  </figure>;
}

/** Scrolls the chart's box sideways. */
function scrollAcross(el: HTMLElement, to: number) { el.scrollLeft = to }

/** How many lines of its name a lane shows, by its height and what else is in its column, and the whole name as a
 * tooltip when it's likely cut. Text sizes and gaps as in roadmap.css. */
function clampName(l: RmLaneLaid, narrow: boolean) {
  const n = l.lane.folded ? 1 : Math.max(1, Math.floor((l.h - 16 - (l.off ? 18 : 0) - (narrow ? 32 : 0)) / 19));
  return { style: { WebkitLineClamp: n }, 'data-tip': l.lane.name.length > n * 10 ? l.lane.name : undefined };
}

/** A lane's bottom edge being dragged: from y0 (the pointer's start), at height h0 then, h now. */
interface LaneDrag { id: string; y0: number; h0: number; h: number }

/** A lane's bottom edge, to drag for its height like a spreadsheet's row (#554): it can be made taller than its entries
 * need, never shorter, and it still grows to hold them. Its keyboard twin: the up and down arrows (Shift: a pixel);
 * Delete, or a double click, goes back to following the entries. */
function LaneEdge({ l, drag, setDrag }: { l: RmLaneLaid; drag: LaneDrag | null; setDrag: (d: LaneDrag | null) => void }) {
  const id = l.lane.id, name = l.lane.name || 'Untitled lane';
  const key = (ev: KeyboardEvent) => {
    const by = ev.shiftKey ? 1 : 8;
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); sizeLane(id, l.h + (ev.key === 'ArrowDown' ? by : -by), l.auto) }
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); sizeLane(id, null) }
  };
  return <div className="rm-lrz rm-act" role="separator" aria-orientation="horizontal" tabIndex={0} data-rm-lrz={id}
    aria-label={`Height of ${name}${l.lane.h ? ', set by hand' : ''}. Up and down arrows change it; Delete follows the entries again`}
    aria-valuenow={Math.round(l.h)} aria-valuemin={Math.round(l.auto)} aria-valuemax={MAX_Y} onKeyDown={key} onDoubleClick={() => sizeLane(id, null)}
    onPointerDown={(ev: PointerEvent<HTMLDivElement>) => { if (ev.button !== 0) return; ev.preventDefault(); ev.currentTarget.setPointerCapture(ev.pointerId); setDrag({ id, y0: ev.clientY, h0: l.h, h: l.h }) }}
    onPointerMove={ev => { if (drag?.id === id) setDrag({ ...drag, h: Math.max(MIN_LANE, drag.h0 + ev.clientY - drag.y0) }) }}
    onPointerUp={() => { if (drag?.id !== id) return; setDrag(null); if (Math.round(drag.h) !== Math.round(drag.h0)) sizeLane(id, drag.h, l.auto) }}
    onPointerCancel={() => setDrag(null)} />;
}
