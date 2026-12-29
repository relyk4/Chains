// Exporting the map (#334, decision 108), and the drawing the roadmap's export (#397) shares: a PNG of the whole map, and a PDF through the browser's print. The map is HTML
// boxes plus SVG lines, so the image is the map's own DOM: a copy of #grid, with the page's stylesheet and the theme's
// tokens, inside an SVG <foreignObject>, drawn on a canvas. Loading it from a data: URL keeps the canvas untainted; the
// CSP's img-src allows data: and blob:. The PDF prints that image cut into landscape pages, each on its own canvas.
import { MONTHS } from '../model/core';
import { xmlSafe } from '../model/export';
import { download } from './api';
import { fileSafe } from '../model/fileName';
import { store, toast } from './store';

/** Canvas limits: 16384px a side, and 16.7M pixels in all (iOS Safari's, the smallest of the browsers'). */
const SIDE = 16384, AREA = 16_777_216, MIN = 0.5;
/** A landscape page's printable area in CSS pixels (Letter and A4 with the browser's margins), under the header. */
export const PW = 960;
const PH = 640;
/** Less than this share of a page spilling onto the next page across is fitted to the width instead. */
const SLIVER = 1 / 3;
/** The smallest scale the PDF prints the map at, so it stays readable. */
const PMIN = 0.6;
// Elements the sideways scroll slides with an inline transform (hscroll.ts); the copy shows the map from its start.
const SLID = '.labels,.corner,.lr.rlh,.tl';
const NS = 'http://www.w3.org/1999/xhtml';
const TOO_BIG = 'The map is too large for an image. Export it as a PDF, which splits it across pages, or collapse rows, filter or zoom out.';
const FAIL = "Couldn't draw the map as an image.";

/** The page's CSS, as text (all same-origin sheets). */
function cssText() {
  let t = '';
  for (const s of Array.from(document.styleSheets)) {
    try { for (const r of Array.from(s.cssRules)) t += r.cssText + '\n' } catch { /* a sheet we can't read has no map rules */ }
  }
  return t;
}

/** The tokens and inherited text styles of the theme the image uses, as an inline style; bg reads the background with
 * that theme on. */
export function themeStyle(light: boolean, bg: (root: CSSStyleDeclaration) => string) {
  const root = document.documentElement, was = root.dataset.theme;
  // Switching the theme and back before the next paint shows nothing on screen.
  if (light) root.dataset.theme = 'light';
  try {
    const rs = getComputedStyle(root), bs = getComputedStyle(document.body);
    let vars = '';
    for (let i = 0; i < rs.length; i++) { const p = rs.item(i); if (p.startsWith('--')) vars += `${p}:${rs.getPropertyValue(p)};` }
    const th = store.get().theme, dark = !light && (th === 'dark' || th === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    // On white paper a chip keeps its ink outline.
    if (!dark) vars += '--chip-line:var(--mark);';
    return `${vars}color-scheme:${dark ? 'dark' : 'light'};font-family:${bs.fontFamily};font-size:${bs.fontSize};line-height:${bs.lineHeight};color:${bs.color};background:${bg(rs)}`;
  } finally {
    if (light) { if (was === undefined) delete root.dataset.theme; else root.dataset.theme = was }
  }
}

/**
 * A picture of el as an SVG document w × h: its copy (changed by prep) on a wrapper of class cls carrying the page's
 * CSS, the theme's tokens and the background bg reads, inside a <foreignObject>, with the sprite symbols its icons use.
 * The map's export and the roadmap's (#397) both draw from this.
 */
export function snapSvg(el: HTMLElement, w: number, h: number, o: { light: boolean; cls: string; bg: (root: CSSStyleDeclaration) => string; style?: string; prep?: (copy: HTMLElement) => void }) {
  const copy = el.cloneNode(true) as HTMLElement;
  o.prep?.(copy);
  // Icons point into the page's sprite; the image carries the symbols it uses.
  const ids = new Set<string>();
  for (const u of copy.querySelectorAll('use')) { const r = u.getAttribute('href'); if (r?.startsWith('#')) ids.add(r.slice(1)) }
  const syms = [...ids].map(id => document.getElementById(id)?.outerHTML ?? '').join('');
  const wrap = document.createElementNS(NS, 'div');
  wrap.setAttribute('class', o.cls);
  wrap.setAttribute('style', `${themeStyle(o.light, o.bg)};width:${w}px;height:${h}px;overflow:hidden;${o.style ?? ''}`);
  const st = document.createElementNS(NS, 'style'); st.textContent = cssText();
  wrap.append(st, copy);
  const body = new XMLSerializer().serializeToString(wrap);
  return xmlSafe(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>${syms}</defs><foreignObject x="0" y="0" width="${w}" height="${h}">${body}</foreignObject></svg>`);
}

/** An SVG document as a loaded image, or null when the browser can't draw it. */
export async function svgImage(svg: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  img.onload = () => resolve(); img.onerror = () => reject(new Error('load'));
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  try { await promise; return img } catch { return null }
}

interface MapSvg { svg: string; w: number; h: number; lw: number; rows: number[] }
/**
 * The SVG document of the whole map, its size in CSS pixels, the labels column's width and the bottom edge of every
 * row (for page breaks), or null when the map isn't on screen.
 */
function mapSvg(light: boolean): MapSvg | null {
  const grid = document.getElementById('grid'), board = document.getElementById('board');
  if (!grid || !board || board.hidden) return null;
  const w = Math.ceil(grid.offsetWidth), h = Math.ceil(grid.offsetHeight);
  if (!w || !h) return null;
  const top = grid.getBoundingClientRect().top, lw = grid.querySelector('.corner')?.getBoundingClientRect().width ?? 0;
  const rows = [...new Set([...grid.querySelectorAll('.hdr,.labels .lr')].map(e => Math.round(e.getBoundingClientRect().bottom - top)))].sort((a, b) => a - b);
  const svg = snapSvg(grid, w, h, { light, cls: 'board', bg: () => getComputedStyle(board).backgroundColor, style: '--stk:0px;border:0;border-radius:0', prep: copy => {
    copy.style.transform = '';
    for (const e of copy.querySelectorAll<HTMLElement>(SLID)) e.style.transform = '';
    // Link handles and drag labels belong to editing, not to the picture.
    for (const e of copy.querySelectorAll('.lkh,.lke,.lkt')) e.remove();
  } });
  return { svg, w, h, lw, rows };
}

/** The map as a loaded image, or a message saying why not. */
async function mapImage(light: boolean): Promise<(Omit<MapSvg, 'svg'> & { img: HTMLImageElement }) | string> {
  const m = mapSvg(light);
  if (!m) return 'Open the Dependency map to export it.';
  const img = await svgImage(m.svg);
  return img ? { img, w: m.w, h: m.h, lw: m.lw, rows: m.rows } : FAIL;
}

/**
 * Draws the strips of img at [x, w] (side by side, rows y to y + h) at scale s onto a new canvas, as a PNG blob (null
 * when the browser can't).
 */
export async function slice(img: HTMLImageElement, xs: [number, number][], y: number, h: number, s: number) {
  const c = document.createElement('canvas');
  c.width = Math.round(xs.reduce((a, [, w]) => a + w, 0) * s); c.height = Math.round(h * s);
  const g = c.getContext('2d');
  if (!g) return null;
  let dx = 0;
  for (const [x, w] of xs) { g.drawImage(img, x, y, w, h, dx, 0, w * s, h * s); dx += w * s }
  const { promise, resolve } = Promise.withResolvers<Blob | null>();
  c.toBlob(resolve, 'image/png');
  return promise;
}

const fname = () => 'relyk-chains-' + fileSafe(store.get().plan.S.title) + '-map';

/** The scale a w × h picture downloads at: 2× when the browser's canvas allows it, down to 0.5×; null below that. */
export function pngScale(w: number, h: number) {
  const s = Math.min(2, SIDE / w, SIDE / h, Math.sqrt(AREA / (w * h)));
  return s < MIN ? null : s;
}

/** Downloads the whole map as a PNG, at 2× when the browser's canvas allows it, down to 0.5×. */
export async function exportPng(light: boolean) {
  toast('Exporting the map…');
  const r = await mapImage(light);
  if (typeof r === 'string') { toast(r); return }
  const s = pngScale(r.w, r.h);
  if (s === null) { toast.err(TOO_BIG); return }
  const blob = await slice(r.img, [[0, r.w]], 0, r.h, s);
  if (!blob) { toast.err(TOO_BIG); return }
  download(fname() + '.png', blob, 'image/png');
  if (s < 2) toast(`The map is large, so the image is at ${Math.round(s * 100) / 100}× instead of 2×. For a sharper copy, export it as a PDF.`);
}

/** Undoes the last PDF export's print page; set while one is up. */
let undoPrint: (() => void) | null = null;

/**
 * Prints the map in the light theme on landscape pages under the plan name and status date. The map is fitted to the
 * page's width but never below 0.6×; a wider one goes on across pages, each repeating the labels column. When only a
 * sliver would spill onto a last page, it is shrunk to fit the pages before it, if that keeps it at 0.6× or more. A tall
 * one runs down as many pages as it needs, broken at row edges.
 */
export async function exportPdf() {
  undoPrint?.();
  toast('Preparing the map for print…');
  const r = await mapImage(true);
  if (typeof r === 'string') { toast(r); return }
  let s = Math.max(PMIN, Math.min(1, PW / r.w));
  // The chart width each page after the first shows beside the repeated labels, and what spills past the last full one.
  const more = PW / s - r.lw, over = r.w - PW / s;
  if (over > 0 && more > 0 && over % more > 0 && over % more < SLIVER * more) {
    // Shrink just enough that the full pages hold it all: n pages show PW/s, then n-1 strips beside the labels.
    const n = 1 + Math.floor(over / more), fit = PW * n / (r.w + (n - 1) * r.lw);
    if (fit >= PMIN) s = fit;
  }
  const sw = PW / s, sh = PH / s, cw = sw - r.lw;
  // Columns: the first page from 0; the rest the labels plus the next chart strip.
  const cols: [number, number][][] = [[[0, Math.min(sw, r.w)]]];
  for (let x = sw; x < r.w && cw > 0; x += cw) cols.push([[0, r.lw], [x, Math.min(cw, r.w - x)]]);
  // Rows: each page ends at the last row edge that fits, or cuts a row taller than a page.
  const ys: number[] = [0];
  while (ys[ys.length - 1]! < r.h) {
    const y = ys[ys.length - 1]!, fit = r.rows.filter(e => e > y && e <= y + sh).pop();
    ys.push(Math.min(r.h, fit ?? y + sh));
  }
  const { S, C } = store.get().plan, d = new Date(C.T * 864e5);
  const head = `${S.title} · ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  const box = document.createElement('div'); box.id = 'print-map';
  const urls: string[] = [];
  // @page can't be scoped to a class, so the landscape page exists only while the map prints.
  const page = document.createElement('style'); page.textContent = '@page{size:landscape}';
  const mq = matchMedia('print');
  const done = () => {
    document.documentElement.classList.remove('pmap'); box.remove(); page.remove(); for (const u of urls) URL.revokeObjectURL(u);
    removeEventListener('afterprint', done); mq.removeEventListener('change', onMq); undoPrint = null;
  };
  const onMq = (e: MediaQueryListEvent) => { if (!e.matches) done() };
  undoPrint = done;
  const imgs: HTMLImageElement[] = [];
  for (let i = 1; i < ys.length; i++) {
    for (const xs of cols) {
      // Print at 2× the page's pixels so text stays sharp on paper.
      const blob = await slice(r.img, xs, ys[i - 1]!, ys[i]! - ys[i - 1]!, 2 * s);
      if (undoPrint !== done) return;
      if (!blob) { done(); toast.err(FAIL); return }
      const u = URL.createObjectURL(blob); urls.push(u);
      const pg = document.createElement('section'); pg.className = 'pm-page';
      const hd = document.createElement('h1'); hd.textContent = head;
      const img = document.createElement('img'); img.src = u; img.alt = 'Dependency map'; img.style.width = xs.reduce((a, [, w]) => a + w, 0) * s + 'px';
      pg.append(hd, img); box.append(pg); imgs.push(img);
    }
  }
  document.body.append(box);
  try { await Promise.all(imgs.map(i => i.decode())) } catch { done(); toast.err(FAIL); return }
  document.head.append(page); document.documentElement.classList.add('pmap');
  addEventListener('afterprint', done); mq.addEventListener('change', onMq);
  print();
}
