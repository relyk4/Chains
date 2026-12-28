// What the charts share: the value axis (gridlines at nice steps from 0 to the top) and text labels along the foot, one per
// point for the line charts (Burndown, Metrics, the release forecast), one per band for the bars (Velocity, Health check).
import type { ReactNode } from 'react';
import { chartLabel, niceStep } from '../model/velocity';

/** A chart's height and the margins around its plot area. */
export interface Frame { H: number; LEFT: number; RIGHT: number; TOP: number; BOTTOM: number }
export const FRAME: Frame = { H: 200, LEFT: 36, RIGHT: 12, TOP: 16, BOTTOM: 28 };

/** Gridlines, a whole number apart since the charts count things, and the scale for 0 to `max` (at least 1): the ticks and the y of a value. */
export function scale(max: number, f: Frame = FRAME): { ticks: number[]; y: (v: number) => number } {
  const m = Math.max(1, max), step = Math.max(1, niceStep(m)), top = Math.ceil(m / step) * step, ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  return { ticks, y: (v: number) => f.TOP + (f.H - f.TOP - f.BOTTOM) * (1 - v / top) };
}

/** About how wide one character of a chart's text (--t-xs) is, and the space kept between two labels. */
const CHAR = 7.5, GAP = 8;
/** How wide a chart's text is, about. */
export const textW = (t: string) => t.length * CHAR;

export interface AxisLabel { x: number; t: string }

/** Of the labels at `at`, left to right, the most that have room in a chart w wide: every one, every second and so on,
 * counted back from the last. Each is centred on its x, or moved in from the chart's edge it would cross. `keep`, right of them, always shows, and those with no room beside it don't. */
export function fitLabels(at: readonly AxisLabel[], w: number, keep?: AxisLabel): (AxisLabel & { anchor: 'start' | 'middle' | 'end' })[] {
  const box = (l: AxisLabel) => {
    const half = textW(l.t) / 2, anchor = l.x - half < 0 ? 'start' as const : l.x + half > w ? 'end' as const : 'middle' as const;
    const x = anchor === 'start' ? 0 : anchor === 'end' ? w : l.x, from = anchor === 'start' ? 0 : anchor === 'end' ? w - 2 * half : x - half;
    return { x, t: l.t, anchor, from, to: from + 2 * half };
  };
  const own = keep ? [box(keep)] : [], all = at.map(box).filter(l => own.every(o => l.to + GAP <= o.from));
  for (let every = 1; ; every++) {
    const some = all.filter((_, i) => (all.length - 1 - i) % every === 0);
    if (some.every((l, i) => !i || some[i - 1]!.to + GAP <= l.from)) return [...some, ...own].map(({ x, t, anchor }) => ({ x, t, anchor }));
  }
}

/** `labels` are the candidates along the foot; fitLabels() picks those that have room. */
export function Axis({ w, ticks, y, labels, keep, f = FRAME }: { w: number; ticks: readonly number[]; y: (v: number) => number; labels: readonly AxisLabel[]; keep?: AxisLabel; f?: Frame }) {
  return <>
    {ticks.map(t => <g key={t}><line className="vel-grid" x1={f.LEFT} x2={w - f.RIGHT} y1={y(t)} y2={y(t)} /><text className="vel-ax" x={f.LEFT - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text></g>)}
    {fitLabels(labels, w, keep).map(l => <text key={l.x} className="vel-ax" x={l.x} y={f.H - 8} textAnchor={l.anchor}>{l.t}</text>)}
  </>;
}

/** Bars: a band per item, left to right, with what draw puts round its middle over its name. A name is cut to its room (the
 * tooltip has it whole), and where bands are narrower than a short one, only every second (third…) shows, back from the last. */
export function Bands<T extends { key: string | number; name: string }>({ w, f, items, draw }: { w: number; f: Frame; items: readonly T[]; draw: (item: T, mid: number, band: number) => ReactNode }) {
  const band = (w - f.LEFT - f.RIGHT) / items.length, every = Math.max(1, Math.ceil(CHAR * 8 / band));
  return items.map((it, i) => {
    const mid = f.LEFT + (i + 0.5) * band, lbl = chartLabel(it.name, Math.floor(band * every / CHAR));
    return <g key={it.key}>{draw(it, mid, band)}
      {(items.length - 1 - i) % every === 0 ? <text className="vel-ax" x={mid} y={f.H - 8} textAnchor="middle" data-tip={lbl === it.name ? undefined : it.name}>{lbl}</text> : null}</g>;
  });
}
