// The value axis and labels the line charts share (Burndown, Metrics, the release forecast): gridlines at nice steps
// from 0 to the top, and text labels along the foot.
import { niceStep } from '../model/velocity';

/** A chart's height and the margins around its plot area. */
export interface Frame { H: number; LEFT: number; RIGHT: number; TOP: number; BOTTOM: number }
export const FRAME: Frame = { H: 200, LEFT: 36, RIGHT: 12, TOP: 16, BOTTOM: 28 };

/** Gridlines, a whole number apart since the charts count things, and the scale for 0 to `max` (at least 1): the ticks and the y of a value. */
export function scale(max: number, f: Frame = FRAME): { ticks: number[]; y: (v: number) => number } {
  const m = Math.max(1, max), step = Math.max(1, niceStep(m)), top = Math.ceil(m / step) * step, ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  return { ticks, y: (v: number) => f.TOP + (f.H - f.TOP - f.BOTTOM) * (1 - v / top) };
}

export interface AxisLabel { x: number; t: string; anchor?: 'start' | 'middle' | 'end' }

export function Axis({ w, ticks, y, labels, f = FRAME }: { w: number; ticks: readonly number[]; y: (v: number) => number; labels: readonly AxisLabel[]; f?: Frame }) {
  return <>
    {ticks.map(t => <g key={t}><line className="vel-grid" x1={f.LEFT} x2={w - f.RIGHT} y1={y(t)} y2={y(t)} /><text className="vel-ax" x={f.LEFT - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text></g>)}
    {labels.map(l => <text key={l.t} className="vel-ax" x={l.x} y={f.H - 8} textAnchor={l.anchor ?? 'middle'}>{l.t}</text>)}
  </>;
}
