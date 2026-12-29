// What each kind of High-level roadmap entry looks like (#397, #554), drawn at its own origin: a bar from its left and
// top, a symbol around its centre line from its top, a note from its left, a line and an arrow where they are. Each
// takes its colour (--c), fill (solid, hatched, outline, fade) and name position from the entry; RoadmapChart.tsx
// places them and makes them move.
import type { CSSProperties, ReactNode } from 'react';
import { RM_SIZE, symDefault } from '../model/roadmap';
import { arrowHead, barTip, besideGap, chartName, labelScale, LBL_OUT, RM_GLYPH, rmWhen, RMS, subLine, subText, type RmArrowLaid, type RmShown } from '../model/roadmapView';
import type { RmLabelAt, RmSymShape } from '../model/types';
import { onFill, palCss } from '../styles/palette';

export const tone = (c: string, ink?: string) => ({ '--c': palCss(c), ...(ink ? { '--ink-own': palCss(ink) } : {}) }) as CSSProperties;
/** A bar's colours: tone(), and in dark mode the fill and words that read on it. */
export function barTone(c: string, ink?: string) {
  const { words, fill } = onFill(c);
  return { ...tone(c, ink), '--cf': `light-dark(${palCss(c)},${palCss(fill)})`, '--on': `light-dark(var(--onfill),${words})` } as CSSProperties;
}

/** The fill's paint server, defined inside the entry so it takes the entry's --c: diagonal stripes or a fade. */
function Paint({ id, fill, down }: { id: string; fill: RmShown['fill']; down?: boolean }) {
  if (fill === 'hatch') return <defs><pattern id={id} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect className="rm-hb" width={6} height={6} /><line className="rm-hl" x1={0} y1={0} x2={0} y2={6} /></pattern></defs>;
  if (fill === 'fade') return <defs><linearGradient id={id} x1={0} y1={0} x2={down ? 0 : 1} y2={down ? 1 : 0}>
    <stop offset="0" className="rm-g0" /><stop offset="1" className="rm-g1" /></linearGradient></defs>;
  return null;
}
const paintOf = (id: string, fill: RmShown['fill']) => fill === 'hatch' || fill === 'fade' ? { fill: `url(#${id})` } : undefined;

/** A label's lines: the name, a marker's second line, the dates when shown. */
function lines(e: RmShown, withSub: boolean, name = chartName(e)) {
  const out: [string, string][] = [];
  if (name) out.push(['n', name]);
  const sub = withSub ? subLine(e) : '';
  if (sub) out.push(['s', sub]);
  if (e.dates) out.push(['d', rmWhen(e)]);
  return out;
}

/** Text lines centred on cy, lh apart; from x on (start) or up to it (end) when not where the class puts them. */
function Lines({ ls, x, cy, lh, cls, anchor }: { ls: [string, string][]; x: number; cy: number; lh: number; cls: string; anchor?: 'start' | 'end' }) {
  const at = anchor === 'start' ? ' rm-ts' : anchor === 'end' ? ' rm-te' : '';
  return <>{ls.map(([k, t], i) => <text key={k} className={`${cls} rm-t-${k}${at}`} x={x} y={cy + (i - (ls.length - 1) / 2) * lh}>{t}</text>)}</>;
}

/** A bar w by h: its outline (arrow, box or rounded), fill, RAG dot and name where it goes, as far as it fits (name). */
export function BarBody({ e, name, w, h, lp, uid }: { e: RmShown; name: string; w: number; h: number; lp: RmLabelAt; uid: string }) {
  const tip = barTip(e.shape, h, w), k = labelScale(h), lh = RMS.LH * k, pid = uid + 'p', ls = lines(e, false, name);
  const two = lp === 'in' && ls.length > 1 && h >= 2 * lh + 4, inner = lp === 'in' ? (two ? ls : ls.slice(0, 1)) : [];
  const under = lp === 'in' && !two ? ls.slice(1) : [];
  const fs = k > 1 ? { fontSize: `${k}em` } : undefined, f = e.fill ?? 'solid';
  const outline = (cls?: string, style?: CSSProperties) => e.shape === 'rect' || e.shape === 'round' ? <rect className={cls} width={w} height={h} rx={e.shape === 'round' ? Math.min(h / 2, 10) : 2} style={style} />
    : <polygon className={cls} points={`0,0 ${w - tip},0 ${w},${h / 2} ${w - tip},${h} 0,${h}`} style={style} />;
  const r = Math.min(7, h / 2 - 2);
  return <>
    <Paint id={pid} fill={f} />
    {outline('rm-shape', paintOf(pid, f))}
    {/* How much of a linked bar's work is done (#571): a strip along its foot, cut to its outline. */}
    {e.pct !== undefined && h >= 16 ? <g className="rm-pg" clipPath={`url(#${uid}c)`} data-tip={`${e.pct}% of its work is done`}>
      <clipPath id={uid + 'c'}>{outline()}</clipPath>
      <rect className="rm-pgt" y={h - 4} width={w} height={4} /><rect className="rm-pgd" y={h - 4} width={w * e.pct / 100} height={4} /></g> : null}
    {r >= 4 ? <><circle className={'rm-rag ' + e.rag} cx={5 + r} cy={h / 2} r={r} /><text className="rm-ragl" x={5 + r} y={h / 2} aria-hidden="true">{e.rag[0]!.toUpperCase()}</text></> : null}
    <g style={fs}>
      {inner.length ? <Lines ls={inner} x={2 * r + 10} cy={h / 2} lh={lh} cls="rm-bl in" /> : null}
      {lp === 'above' ? <Lines ls={ls} x={2} cy={-2 - ls.length * lh / 2} lh={lh} cls="rm-bl" /> : null}
      {lp === 'below' ? <Lines ls={ls} x={2} cy={h + 2 + ls.length * lh / 2} lh={lh} cls="rm-bl" /> : null}
      {lp === 'right' ? <Lines ls={ls} x={w + 6} cy={h / 2} lh={lh} cls="rm-bl" /> : null}
    </g>
    {under.length ? <Lines ls={under} x={2} cy={h + 2 + RMS.LH / 2} lh={RMS.LH} cls="rm-bl" /> : null}
  </>;
}

/** A symbol's outline in a box s wide (centred on x 0) and s tall (from y 0). */
export function symPoints(shape: RmSymShape, s: number): ReactNode {
  const m = s / 2, r = s * 0.45;
  switch (shape) {
    case 'circle': return <circle className="rm-sym" cx={0} cy={m} r={s * 0.42} />;
    case 'square': return <rect className="rm-sym" x={-s * 0.36} y={m - s * 0.36} width={s * 0.72} height={s * 0.72} rx={2} />;
    case 'tri': return <polygon className="rm-sym" points={`${-r},${m + r * 0.8} ${r},${m + r * 0.8} 0,${m - r}`} />;
    case 'tri-down': return <polygon className="rm-sym" points={`${-r},${m - r * 0.75} ${r},${m - r * 0.75} 0,${m + r * 0.85}`} />;
    case 'star': return <polygon className="rm-sym rm-star" points={Array.from({ length: 10 }, (_, i) => { const q = i % 2 ? s * 0.22 : s * 0.5, t = Math.PI / 5 * i - Math.PI / 2; return `${(q * Math.cos(t)).toFixed(2)},${(m + q * Math.sin(t)).toFixed(2)}` }).join(' ')} />;
    case 'arrow-up': return <polygon className="rm-sym" points={`0,0 ${m},${m} ${s * 0.2},${m} ${s * 0.2},${s} ${-s * 0.2},${s} ${-s * 0.2},${m} ${-m},${m}`} />;
    case 'arrow-down': return <polygon className="rm-sym" points={`0,${s} ${m},${m} ${s * 0.2},${m} ${s * 0.2},0 ${-s * 0.2},0 ${-s * 0.2},${m} ${-m},${m}`} />;
    default: return <polygon className="rm-sym" points={`0,${m - r} ${r},${m} 0,${m + r} ${-r},${m}`} />;
  }
}

/** What the chart leaves off a marker (#571), for its tooltip: its whole name when a shorter one is drawn, and its
 * second line. Worded as in its accessible name, so a screen reader doesn't hear it twice. */
export const markTip = (e: RmShown) => [e.short ? e.label : '', e.quiet ? subText(e) : ''].filter(Boolean).join(', ') || undefined;

/** A marker or symbol s tall: its shape, its state's glyph, and its name, second line and dates where they go; flip:
 * a name beside it is on its left. */
export function MarkBody({ e, s, lp, lx, flip, uid }: { e: RmShown; s: number; lp: RmLabelAt; lx: number; flip?: boolean; uid: string }) {
  const pid = uid + 'p', ls = lines(e, true), n = ls.length, lh = RMS.LH, f = e.fill;
  const sym = symPoints((e.shape as RmSymShape | undefined) ?? symDefault(e.kind), s);
  const glyph = RM_GLYPH[e.state];
  return <>
    <Paint id={pid} fill={f} down />
    <rect className="rm-hit" x={-Math.max(12, s / 2)} y={0} width={Math.max(24, s)} height={s} />
    <g className={'rm-symg' + (f ? ' f-' + f : '')} style={paintOf(pid, f)}>{sym}</g>
    {/* The state's glyph sits off the shape's top right corner, within the gap above its row. */}
    {glyph ? <use className="rm-gly" href={'#i-' + glyph} x={s / 2 + 1} y={-4} width={11} height={11} /> : null}
    {lp === 'below' ? <Lines ls={ls} x={lx} cy={s + 4 + n * lh / 2} lh={lh} cls="rm-ml" /> : null}
    {lp === 'above' ? <Lines ls={ls} x={lx} cy={-4 - n * lh / 2} lh={lh} cls="rm-ml" /> : null}
    {lp === 'in' ? <Lines ls={ls} x={0} cy={s / 2} lh={lh} cls="rm-ml" /> : null}
    {lp === 'right' ? <Lines ls={ls} x={flip ? -s / 2 - LBL_OUT : s / 2 + besideGap(e)} cy={s / 2} lh={lh} cls="rm-ml" anchor={flip ? 'end' : 'start'} /> : null}
  </>;
}

/** A note: its text at its size, from its left, as far as it fits (text). */
export function TextBody({ e, text, w, h }: { e: RmShown; text: string; w: number; h: number }) {
  return <><rect className="rm-hit" x={-2} y={0} width={Math.max(0, w + 4)} height={h} />
    <text className="rm-tx" x={0} y={h / 2} style={{ fontSize: e.h ?? RM_SIZE.text[2] }}>{text}</text></>;
}

/** A line's dashes for its style, in proportion to its width. */
const dashOf = (d: RmShown['dash'], w: number) => d === 'dashed' ? `${w * 4} ${w * 3}` : d === 'dotted' ? `0.1 ${w * 2.5}` : undefined;

/** A line from (x1, y1) to (x2, y2), w wide, with its arrowheads and a wider invisible stroke to pick it by. */
export function LineBody({ e, x1, y1, x2, y2, w }: { e: RmShown; x1: number; y1: number; x2: number; y2: number; w: number }) {
  const ang = Math.atan2(y2 - y1, x2 - x1), s = 6 + w * 2, ends = e.ends ?? 'none';
  return <>
    <line className="rm-hitl" x1={x1} y1={y1} x2={x2} y2={y2} />
    <line className={'rm-ln' + (e.dash === 'dotted' ? ' dot' : '')} x1={x1} y1={y1} x2={x2} y2={y2} style={{ strokeWidth: w, strokeDasharray: dashOf(e.dash, w) }} />
    {ends !== 'none' ? <polygon className="rm-lhd" points={arrowHead(x2, y2, ang, s)} /> : null}
    {ends === 'both' ? <polygon className="rm-lhd" points={arrowHead(x1, y1, ang + Math.PI, s)} /> : null}
  </>;
}

/** An arrow between two entries. */
export function ArrowBody({ a }: { a: RmArrowLaid }) {
  return <><path className="rm-ap" d={a.d} style={{ strokeDasharray: dashOf(a.a.dash, 1.5) }} /><polygon className="rm-ah" points={a.head} /></>;
}
