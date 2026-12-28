// A part of the page as an SVG that draws in any program (#577), not only a browser: no foreignObject, stylesheet, CSS
// variable or light-dark(). A copy of the part is laid out in the page for a moment, in the theme the picture uses, and
// each element is written out as it was laid out: a box as rectangles, text line by line on its baseline, an inline
// <svg> as its own shapes with their computed paint as attributes (model/svgOut.ts). The PNG keeps snapSvg()
// (mapExport.ts), which the browser itself draws.
import { boxAt, clipLines, middleToBase, paint, svgText, textAt, type Look, type SvgNode, type TextLine } from '../model/svgOut';
import { themeStyle } from './mapExport';

const NS = 'http://www.w3.org/2000/svg';
/** The attributes that say where a shape is; the rest (classes, roles, handlers' data) stay behind. */
const GEO = ['x', 'y', 'width', 'height', 'rx', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'd', 'points', 'transform', 'patternUnits', 'patternTransform', 'offset', 'id', 'clip-path'];
const PAINT = ['fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'paint-order'];
const FONT = ['font-family', 'font-size', 'font-weight', 'text-anchor'];
const SIDES = ['top', 'right', 'bottom', 'left'].flatMap(k => ['style', 'width', 'color'].map(p => `border-${k}-${p}`));
const look = (cs: CSSStyleDeclaration, ...ks: string[]): Look => Object.fromEntries(ks.map(k => [k, cs.getPropertyValue(k)]));
const node = (tag: string, at: SvgNode['at'] = {}, kids: SvgNode['kids'] = []): SvgNode => ({ tag, at, kids });

/** The box text is cut to, by the nearest element around it that hides what overflows. */
interface Clip { right: number; bottom: number }

/** Measures text in an element's font; the usual proportions stand in where nothing can (jsdom). */
function ruler() {
  const g = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d'), seen = new Map<string, { asc: number; desc: number; dots: number }>();
  return (cs: CSSStyleDeclaration) => {
    const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, had = seen.get(font), fs = parseFloat(cs.fontSize) || 16;
    if (had) return had;
    if (g) g.font = font;
    const m = g?.measureText('…'), out = m ? { asc: m.fontBoundingBoxAscent, desc: m.fontBoundingBoxDescent, dots: m.width } : { asc: fs * 0.93, desc: fs * 0.24, dots: fs * 0.6 };
    seen.set(font, out);
    return out;
  };
}

/** A text node's lines as the browser broke them. */
function linesOf(t: Text): TextLine[] {
  const r = document.createRange(), out: TextLine[] = [];
  let i = 0;
  for (const ch of t.data) {
    r.setStart(t, i); r.setEnd(t, i += ch.length);
    const b = r.getClientRects().item(0), l = out.at(-1), gap = !ch.trim();
    if (!b?.width) { if (l && !gap) { l.chars.push(ch); l.ends.push(l.ends.at(-1)!) } continue }
    if (l && Math.abs(b.top - l.top) < 2) { l.chars.push(ch); l.ends.push(b.right) } else if (!gap) out.push({ chars: [ch], ends: [b.right], x: b.left, top: b.top, h: b.height });
  }
  return out;
}

/** An SVG document of el as it looks on screen, changed by prep, in the light theme when asked, on the background bg
 * reads. cls: the class of the wrapper it is laid out in. */
export function plainSvg(el: HTMLElement, o: { light: boolean; cls: string; bg: (root: CSSStyleDeclaration) => string; prep?: (copy: HTMLElement) => void }) {
  const stage = document.createElement('div'), copy = el.cloneNode(true) as HTMLElement, rule = ruler();
  o.prep?.(copy);
  // An icon's shapes in place of its reference, so they take its colour.
  for (const u of copy.querySelectorAll('use')) {
    const sym = document.getElementById((u.getAttribute('href') ?? '').slice(1)), g = document.createElementNS(NS, 'g'), n = (k: string) => Number(u.getAttribute(k) ?? 0);
    const side = Number(sym?.getAttribute('viewBox')?.split(' ')[2] ?? 24);
    g.setAttribute('class', u.getAttribute('class') ?? ''); g.setAttribute('transform', `translate(${n('x')},${n('y')}) scale(${n('width') / side})`);
    for (const c of sym?.childNodes ?? []) g.append(c.cloneNode(true));
    u.replaceWith(g);
  }
  stage.className = o.cls;
  stage.setAttribute('style', `${themeStyle(o.light, o.bg)};line-height:inherit;position:fixed;left:0;top:0;width:max-content`);
  stage.append(copy);
  document.body.append(stage);
  try {
    const at = copy.getBoundingClientRect(), w = Math.ceil(copy.scrollWidth), h = Math.ceil(at.height);

    const shape = (e: Element): SvgNode[] => {
      const cs = getComputedStyle(e), tag = e.tagName;
      if (cs.display === 'none') return [];
      const geo = Object.fromEntries(GEO.map(k => [k, e.getAttribute(k) ?? undefined])), op = parseFloat(cs.opacity || '1'), opacity = op < 1 ? op : undefined;
      const kids = () => [...e.children].flatMap(shape);
      if (tag === 'text') return textAt(e.textContent ?? '', Number(geo.x), Number(geo.y) + (cs.dominantBaseline === 'central' ? middleToBase(rule(cs).asc, rule(cs).desc) : 0), look(cs, ...PAINT, ...FONT));
      if (tag === 'stop') { const c = paint({ fill: cs.getPropertyValue('stop-color'), 'fill-opacity': cs.getPropertyValue('stop-opacity') }); return [node('stop', { ...geo, 'stop-color': c?.fill ?? '#ffffff', 'stop-opacity': c ? c['fill-opacity'] : 0 })] }
      if (['g', 'defs', 'pattern', 'linearGradient', 'clipPath'].includes(tag)) {
        // The page's tooltips go with it as <title>s, which any viewer shows.
        const ks = kids(), tip = e.getAttribute('data-tip');
        return ks.length ? [node(tag, { ...geo, opacity }, tip ? [node('title', {}, [tip]), ...ks] : ks)] : [];
      }
      // Inside a clip only the outline counts.
      if (e.parentElement?.tagName === 'clipPath') return [node(tag, geo)];
      const p = paint(look(cs, ...PAINT));
      return p ? [node(tag, { ...geo, ...p, opacity })] : [];
    };
    const html = (e: Element, clip: Clip | null): SvgNode[] => {
      const cs = getComputedStyle(e);
      if (cs.display === 'none') return [];
      const b = e.getBoundingClientRect(), x = b.left - at.left, y = b.top - at.top;
      if (e.tagName === 'svg') { const ks = [...e.children].flatMap(shape); return ks.length ? [node('g', { transform: `translate(${Math.round(x * 100) / 100},${Math.round(y * 100) / 100})` }, ks)] : [] }
      const out = boxAt(x, y, b.width, b.height, look(cs, 'background-color', 'border-top-left-radius', 'box-shadow', ...SIDES)), m = rule(cs);
      const in2 = cs.overflowY === 'visible' && cs.overflowX === 'visible' ? clip : { right: b.right - parseFloat(cs.paddingRight || '0'), bottom: b.bottom };
      for (const c of e.childNodes) {
        if (c instanceof Element) { out.push(...html(c, in2)); continue }
        if (!(c instanceof Text)) continue;
        const ls = linesOf(c), s: Look = { ...look(cs, ...FONT), 'text-anchor': 'start', fill: cs.color };
        for (const l of in2 ? clipLines(ls, in2.right, in2.bottom, m.dots) : ls)
          out.push(...textAt(l.chars.join('').trimEnd(), l.x - at.left, l.top - at.top + (l.h - m.asc - m.desc) / 2 + m.asc, s));
      }
      return out;
    };
    const page = boxAt(0, 0, w, h, look(getComputedStyle(stage), 'background-color'));
    return svgText(node('svg', { xmlns: NS, width: w, height: h, viewBox: `0 0 ${w} ${h}` }, [...page, ...html(copy, null)]));
  } finally { stage.remove() }
}
