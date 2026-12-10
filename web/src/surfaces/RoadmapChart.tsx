// The High-level roadmap's drawing (#397): lane names down the left, then one SVG of the time axis, lanes, phase bars
// as arrows, markers with their labels under the bars, and the dashed Time now line. Read only in the Status report
// (no onPick). Roadmap-only entries drag to move (bars also resize at either end); each drag has a keyboard twin: the
// arrow keys move a focused entry a week (Shift: a day), Alt+arrows move a bar's end, Enter opens it.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { fd, fr, uLabel } from '../model/core';
import { RAGS } from '../model/report';
import { RM_KINDS } from '../model/roadmap';
import { LBL_IN, LBL_OUT, rmLayout, RMS, type RmLaneShown, type RmPlaced, type RmShownAll } from '../model/roadmapView';
import { shiftEntry } from '../state/roadmap';
import { palCss } from '../styles/palette';
import { useChartWidth } from '../ui/chartWidth';

/** A drag in progress: which entry, which part (the whole entry, or a bar's start or end) and how many days so far. */
interface Drag { id: string; part: 'move' | 'a' | 'b'; x0: number; dd: number }
const tone = (c: string) => ({ '--c': palCss(c) }) as CSSProperties;
// A five-pointed star around (0, 10), radius 9 out and 4 in.
const STAR = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 4 : 9.5, t = Math.PI / 5 * i - Math.PI / 2; return `${(r * Math.cos(t)).toFixed(2)},${(10 + r * Math.sin(t)).toFixed(2)}` }).join(' ');

/** A marker's state as a glyph beside it (colour is never the only cue) and in words for the screen reader. */
const GLYPH: Record<string, string> = { reached: 'check', decided: 'check', released: 'check', late: 'alert', risk: 'alert', open: 'clock', gone: 'unlink' };
const STATE: Record<string, string> = { reached: 'reached', decided: 'decided', released: 'released', late: 'late', risk: 'at risk', open: 'open', active: 'in progress', gone: 'deleted' };

function says(p: RmPlaced, moves: boolean) {
  const e = p.e, when = e.a === null ? 'no date' : e.kind === 'bar' ? fr(e.a, e.b ?? e.a) : fd(e.a);
  // The name starts with the words on screen (WCAG 2.5.3): the label, then a marker's second line.
  return `${e.label}${e.sub ? ', ' + e.sub : ''}. ${RM_KINDS[e.kind]}, ${when}${e.kind !== 'bar' && STATE[e.state] ? ', ' + STATE[e.state] : ''}, ${RAGS[e.rag]}${e.gone ? '. Its plan item was deleted' : e.linked ? '. Follows the plan' : ''}${moves ? '. Arrow keys move it' : ''}`;
}

export function RoadmapChart({ v, pick, laneTools, edit = false }: {
  v: RmShownAll; pick?: (id: string) => void; laneTools?: (l: RmLaneShown, i: number) => ReactNode; edit?: boolean;
}) {
  const [box, width] = useChartWidth(960, 360), svg = useRef<SVGSVGElement>(null), [tw, setTw] = useState<ReadonlyMap<string, number> | null>(null);
  // Labels are measured in the chart's own font, so bars and markers keep clear of each other's text; where nothing can
  // measure text (jsdom), an average character width stands in.
  useLayoutEffect(() => {
    const el = svg.current, g = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d');
    if (!el || !g) return;
    const cs = getComputedStyle(el), w = new Map<string, number>();
    g.font = `600 ${cs.fontSize} ${cs.fontFamily}`;
    for (const l of v.lanes) for (const e of l.entries) for (const t of [e.label, e.sub]) if (t && !w.has(t)) w.set(t, g.measureText(t).width);
    setTw(w);
  }, [v]);
  const L = useMemo(() => rmLayout(v, width, tw ? s => tw.get(s) ?? s.length * RMS.CH : undefined), [v, width, tw]);
  const [drag, setDrag] = useState<Drag | null>(null), moved = useRef(false);
  const { HEAD, BAR } = RMS, H = L.H + 26;
  const can = (p: RmPlaced) => edit && !!pick && !p.e.linked;
  const down = (p: RmPlaced, part: Drag['part']) => (ev: PointerEvent<SVGElement>) => {
    if (!can(p) || ev.button !== 0) return;
    ev.stopPropagation(); ev.currentTarget.setPointerCapture(ev.pointerId); moved.current = false;
    setDrag({ id: p.e.id, part, x0: ev.clientX, dd: 0 });
  };
  const move = (ev: PointerEvent<SVGElement>) => {
    if (!drag) return;
    const dd = Math.round((ev.clientX - drag.x0) / L.ppd);
    if (dd || Math.abs(ev.clientX - drag.x0) > 3) moved.current = true;
    if (dd !== drag.dd) setDrag({ ...drag, dd });
  };
  const up = () => {
    if (!drag) return;
    const { id, part, dd } = drag; setDrag(null);
    if (dd) shiftEntry(id, part === 'b' ? 0 : dd, part === 'a' ? 0 : dd);
  };
  const key = (p: RmPlaced) => (ev: KeyboardEvent) => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick?.(p.e.id); return }
    if (!can(p) || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return;
    ev.preventDefault();
    const n = (ev.key === 'ArrowLeft' ? -1 : 1) * (ev.shiftKey ? 1 : 7);
    if (ev.altKey && p.e.kind === 'bar') shiftEntry(p.e.id, 0, n); else shiftEntry(p.e.id, n, n);
  };
  const common = (p: RmPlaced) => pick ? {
    tabIndex: 0, role: 'button', 'aria-label': says(p, can(p)), 'data-rm': p.e.id, onKeyDown: key(p), onPointerMove: move, onPointerUp: up, onPointerCancel: () => setDrag(null),
    onClick: () => { if (!moved.current) pick(p.e.id); moved.current = false },
  } : { 'aria-label': says(p, false), role: 'img', 'data-rm': p.e.id };
  const off = (p: RmPlaced) => drag?.id === p.e.id ? drag.dd * L.ppd : 0;

  function bar(p: RmPlaced) {
    const d = off(p), part = drag?.id === p.e.id ? drag.part : 'move';
    const x = part === 'b' ? p.x : p.x + d, w = Math.max(8, part === 'a' ? p.w - d : part === 'b' ? p.w + d : p.w), ah = Math.min(10, w / 2);
    // While a bar's end is dragged, its label moves in or out as the bar's width allows.
    const inside = part === 'move' ? p.inside : (tw?.get(p.e.label) ?? p.e.label.length * RMS.CH) + LBL_IN <= w, e = p.e, mov = can(p);
    return <g key={e.id} className={'rm-bar' + (e.gone ? ' gone' : '') + (mov ? ' mov' : '') + (drag?.id === e.id ? ' drag' : '')} style={tone(e.color)}
      transform={`translate(${x},${p.y})`} onPointerDown={down(p, 'move')} {...common(p)}>
      <polygon className="rm-shape" points={`0,0 ${w - ah},0 ${w},${BAR / 2} ${w - ah},${BAR} 0,${BAR}`} />
      <circle className={'rm-rag ' + e.rag} cx={12} cy={BAR / 2} r={7} /><text className="rm-ragl" x={12} y={BAR / 2} aria-hidden="true">{e.rag[0]!.toUpperCase()}</text>
      <text className={inside ? 'rm-bl in' : 'rm-bl'} x={inside ? 24 : w + LBL_OUT} y={BAR / 2}>{e.label}</text>
      {mov ? <><rect className="rm-rz rm-act" x={-3} y={0} width={8} height={BAR} onPointerDown={down(p, 'a')} />
        <rect className="rm-rz rm-act" x={w - 5} y={0} width={8} height={BAR} onPointerDown={down(p, 'b')} /></> : null}
    </g>;
  }
  function marker(p: RmPlaced) {
    const e = p.e, k = e.kind;
    return <g key={e.id} className={`rm-mk k-${k} ${e.state}${can(p) ? ' mov' : ''}${drag?.id === e.id ? ' drag' : ''}`} transform={`translate(${p.x + off(p)},${p.y})`}
      onPointerDown={down(p, 'move')} {...common(p)}>
      <rect className="rm-hit" x={-12} y={0} width={24} height={20} />
      {k === 'ms' ? <rect className="rm-sym" x={-6} y={4} width={12} height={12} transform="rotate(45 0 10)" />
        : k === 'ext' ? <rect className="rm-sym" x={-7} y={3} width={14} height={14} rx={2} />
          : k === 'rel' ? <polygon className="rm-sym" points="-9,3 9,3 0,17" />
            : <polygon className="rm-sym" points={STAR} />}
      {GLYPH[e.state] ? <use className="rm-gly" href={'#i-' + GLYPH[e.state]} x={9} y={-2} width={11} height={11} /> : null}
      <text className="rm-ml" x={p.lx} y={31}>{e.label}</text>
      {e.sub ? <text className="rm-ms" x={p.lx} y={44}>{e.sub}</text> : null}
    </g>;
  }
  return <figure className="rm-scroll" ref={box} aria-label="Roadmap">
    <div className={'rm-in' + (L.lw < RMS.LW ? ' narrow' : '')} id="rm-in" style={{ width: L.lw + L.span }}>
      <div className="rm-lanes" style={{ width: L.lw }}>
        <div className="rm-corner" style={{ height: HEAD }} />
        {L.lanes.map((l, i) => <div key={l.lane.id} className={'rm-lh' + (l.lane.folded ? ' folded' : '')} data-lane={l.lane.id} style={{ height: l.h, ...tone(l.lane.color) }}>
          <span className="rm-ln">{l.lane.name || 'Untitled lane'}</span>
          {l.off ? <span className="rm-off">{l.lane.folded ? `${l.off} folded` : `${l.off} out of range`}</span> : null}
          {laneTools?.(l.lane, i)}
        </div>)}
      </div>
      <svg ref={svg} className="rm-svg" width={L.span} height={H} aria-label="Roadmap time axis">
        {L.units.map(c => { const x = L.x(c.a), w = (c.b - c.a) * L.ppd, top = c.cls === 'up', y = top ? 0 : v.zoom === 'year' ? 0 : HEAD / 2;
          return <g key={c.cls + c.n} className={'rm-u ' + c.cls + (c.now ? ' now' : '')}>
            <rect x={x} y={y} width={w} height={top || v.zoom !== 'year' ? HEAD / 2 : HEAD} />
            <text x={x + 6} y={y + (top || v.zoom !== 'year' ? HEAD / 4 : HEAD / 2)}>{uLabel(c.n, c.u)}</text>
            {top ? null : <line className="rm-grid" x1={x} x2={x} y1={HEAD} y2={L.H} />}
          </g> })}
        {L.lanes.map((l, i) => <rect key={l.lane.id} className={'rm-lb' + (i % 2 ? ' odd' : '')} x={0} y={l.y} width={L.span} height={l.h} />)}
        {L.tx === null ? null : <g className="rm-now"><line x1={L.tx} x2={L.tx} y1={HEAD / 2} y2={L.H} /><text x={L.tx} y={L.H + 16}>Time now</text></g>}
        {L.lanes.flatMap(l => l.placed.map(p => p.e.kind === 'bar' ? bar(p) : marker(p)))}
      </svg>
    </div>
  </figure>;
}
