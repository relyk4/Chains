// An SVG any program can draw (#577): elements with plain attributes and nothing that needs a browser. The page's
// computed styles go in, and out come hex colours with their opacity, a halo as a second text under the first (instead
// of paint-order) and a text's baseline worked out (instead of dominant-baseline). state/plainSvg.ts reads the page.
import { xmlSafe } from './export';

export interface SvgNode { tag: string; at: Record<string, string | number | undefined>; kids: (SvgNode | string)[] }
/** Computed style values by property name. */
export type Look = Readonly<Record<string, string>>;

const r2 = (n: number) => Math.round(n * 100) / 100;
const esc = (s: string) => xmlSafe(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The element as text; attributes without a value are left out, numbers kept to two decimals. */
export function svgText(n: SvgNode): string {
  const at = Object.entries(n.at).map(([k, v]) => v === undefined || v === '' ? '' : ` ${k}="${esc(String(typeof v === 'number' ? r2(v) : v))}"`).join('');
  return n.kids.length ? `<${n.tag}${at}>${n.kids.map(k => typeof k === 'string' ? esc(k) : svgText(k)).join('')}</${n.tag}>` : `<${n.tag}${at}/>`;
}

/** An OKLab colour as sRGB, each channel 0 to 1 (CSS Color 4). */
function okRgb(L: number, a: number, b: number): number[] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map(x => x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
}
/** A computed colour, rgb(…), rgba(…), or what color-mix() computes to, color(srgb …) or oklab(…), as a hex colour and
 * its opacity; null when there is nothing to see. */
export function plainColor(v: string): { c: string; a: number } | null {
  const m = /^(rgba?|color|oklab)\((srgb )?([^)]*)\)$/.exec(v.trim());
  if (!m) return null;
  const n = m[3]!.split(/[\s,/]+/).filter(Boolean).map(x => x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x)), a = n[3] ?? 1;
  if (n.length < 3 || !(a > 0)) return null;
  const k = m[1]!.startsWith('rgb') ? 1 : 255, rgb = m[1] === 'oklab' ? okRgb(n[0]!, n[1]!, n[2]!) : n.slice(0, 3);
  return { c: '#' + rgb.map(x => Math.max(0, Math.min(255, Math.round(x * k))).toString(16).padStart(2, '0')).join(''), a };
}
/** A fill's or stroke's attributes: a colour, or a paint server (a pattern or gradient) by its id. */
function ink(k: 'fill' | 'stroke', s: Look): SvgNode['at'] | null {
  const v = s[k] ?? '', u = /^url\(["']?(#[^"')]+)["']?\)/.exec(v), c = u ? { c: `url(${u[1]})`, a: 1 } : plainColor(v), a = (c?.a ?? 0) * parseFloat(s[k + '-opacity'] || '1');
  return c && a > 0 ? { [k]: c.c, [k + '-opacity']: a < 1 ? a : undefined } : null;
}
/** A shape's paint as attributes, or null when it can't be seen (the wide strokes things are picked by). */
export function paint(s: Look): SvgNode['at'] | null {
  const f = ink('fill', s), w = parseFloat(s['stroke-width'] || '1'), l = w > 0 ? ink('stroke', s) : null, d = s['stroke-dasharray'] ?? 'none', cap = s['stroke-linecap'], join = s['stroke-linejoin'];
  if (!f && !l) return null;
  return { ...(f ?? { fill: 'none' }), ...(l ? { ...l, 'stroke-width': w, 'stroke-dasharray': d === 'none' ? undefined : d.replace(/px/g, ''),
    'stroke-linecap': cap === 'butt' ? undefined : cap, 'stroke-linejoin': join === 'miter' ? undefined : join } : {}) };
}

/** A line of text at (x, y) on its baseline: its halo first, when its style strokes it under its fill. */
export function textAt(t: string, x: number, y: number, s: Look): SvgNode[] {
  const p = paint(s), anchor = s['text-anchor'];
  if (!t || !p) return [];
  const at = { x, y, 'font-family': s['font-family'], 'font-size': parseFloat(s['font-size'] || '16'), 'font-weight': s['font-weight'] === '400' ? undefined : s['font-weight'], 'text-anchor': anchor === 'start' ? undefined : anchor };
  const { fill, 'fill-opacity': fo, ...line } = p, node = (o: SvgNode['at']): SvgNode => ({ tag: 'text', at: { ...at, ...o }, kids: [t] });
  const face = node({ fill, 'fill-opacity': fo });
  return !line.stroke ? [face] : s['paint-order']?.startsWith('stroke') ? [node({ fill: 'none', ...line }), face] : [node(p)];
}
/** From a text's middle to its baseline, by its font's ascent and descent. */
export const middleToBase = (asc: number, desc: number) => (asc - desc) / 2;

/** A box as CSS draws one: its background, borders (one outline when all four are alike, else each side) and an inset
 * stripe down its left. */
export function boxAt(x: number, y: number, w: number, h: number, s: Look): SvgNode[] {
  const out: SvgNode[] = [], sides = ['top', 'right', 'bottom', 'left'] as const, bg = plainColor(s['background-color'] ?? ''), r = parseFloat(s['border-top-left-radius'] || '0');
  const b = sides.map(k => ({ w: s[`border-${k}-style`] === 'none' ? 0 : parseFloat(s[`border-${k}-width`] || '0'), c: plainColor(s[`border-${k}-color`] ?? ''), d: s[`border-${k}-style`] === 'dashed' }));
  const [t] = b, all = t!.w > 0 && !!t!.c && b.every(q => q.w === t!.w && q.c?.c === t!.c!.c), i = all ? t!.w / 2 : 0;
  const rect = (x0: number, y0: number, w0: number, h0: number, at: SvgNode['at']) => { if (w0 > 0 && h0 > 0) out.push({ tag: 'rect', at: { x: x0, y: y0, width: w0, height: h0, ...at }, kids: [] }) };
  const fill = (c: { c: string; a: number }) => ({ fill: c.c, 'fill-opacity': c.a < 1 ? c.a : undefined });
  if (bg || all) rect(x + i, y + i, w - 2 * i, h - 2 * i, { rx: r > i ? r - i : undefined, ...(bg ? fill(bg) : { fill: 'none' }),
    ...(all ? { stroke: t!.c!.c, 'stroke-opacity': t!.c!.a < 1 ? t!.c!.a : undefined, 'stroke-width': t!.w, 'stroke-dasharray': t!.d ? `${3 * t!.w} ${2 * t!.w}` : undefined } : {}) });
  const bar = /^(.*\)) (\d[\d.]*)px 0px 0px 0px inset$/.exec(s['box-shadow'] ?? ''), bc = bar ? plainColor(bar[1]!) : null;
  if (bar && bc) rect(x, y, parseFloat(bar[2]!), h, fill(bc));
  if (!all) b.forEach((q, k) => { if (q.c) rect(k === 1 ? x + w - q.w : x, k === 2 ? y + h - q.w : y, k % 2 ? q.w : w, k % 2 ? h : q.w, fill(q.c)) });
  return out;
}

/** One line of text as laid out: its characters, each with its right edge, from x; its top and height. */
export interface TextLine { chars: string[]; ends: number[]; x: number; top: number; h: number }
/** The lines that show inside a box that hides what runs past its right or bottom edge: a line under the edge is dropped,
 * and the last one kept, or one too wide, ends in "…" (dots wide). */
export function clipLines(ls: readonly TextLine[], right: number, bottom: number, dots: number): TextLine[] {
  const kept = ls.filter(l => l.top + l.h <= bottom + 2);
  return kept.map((l, i) => {
    const wide = (l.ends.at(-1) ?? 0) > right + 1, more = i === kept.length - 1 && kept.length < ls.length;
    if (!wide && !more) return l;
    let n = l.chars.length;
    while (n && l.ends[n - 1]! + dots > right) n--;
    const head = l.chars.slice(0, n).join('').trimEnd();
    return { ...l, chars: [head + '…'], ends: [(l.ends[n - 1] ?? l.x) + dots] };
  });
}
