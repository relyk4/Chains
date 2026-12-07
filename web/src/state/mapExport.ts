// Exporting the map (#334): a PNG of the whole map, and a PDF through the browser's print. The map is HTML boxes plus
// SVG lines, so the PNG is the map's own DOM: a copy of #grid, with the page's stylesheet and the theme's tokens,
// inside an SVG <foreignObject>, drawn on a canvas. Loading it from a data: URL keeps the canvas untainted; the CSP's
// img-src allows data: and blob:. The PDF prints that image on a landscape page under the plan name and date.
import { fd } from '../model/core';
import { download, fileSafe } from './api';
import { store, toast } from './store';

/** Canvas limits: 16384px a side, and 16.7M pixels in all (iOS Safari's, the smallest of the browsers'). */
const SIDE = 16384, AREA = 16_777_216, MIN = 0.5;
// Elements the sideways scroll slides with an inline transform (hscroll.ts); the copy shows the map from its start.
const SLID = '.labels,.corner,.lr.rlh,.tl';
const NS = 'http://www.w3.org/1999/xhtml';

/** The page's CSS, as text (all same-origin sheets). */
function cssText() {
  let t = '';
  for (const s of Array.from(document.styleSheets)) {
    try { for (const r of Array.from(s.cssRules)) t += r.cssText + '\n' } catch { /* a sheet we can't read has no map rules */ }
  }
  return t;
}

/** The SVG document of the whole map and its size in CSS pixels, or null when the map isn't on screen. */
function mapSvg(light: boolean): { svg: string; w: number; h: number } | null {
  const grid = document.getElementById('grid'), board = document.getElementById('board');
  if (!grid || !board || board.hidden) return null;
  const w = Math.ceil(grid.offsetWidth), h = Math.ceil(grid.offsetHeight);
  if (!w || !h) return null;
  const root = document.documentElement, was = root.dataset.theme;
  // The tokens are read with the theme the image uses; switching and back before the next paint shows nothing.
  if (light) root.dataset.theme = 'light';
  const rs = getComputedStyle(root), bs = getComputedStyle(document.body), bd = getComputedStyle(board);
  let vars = '';
  for (let i = 0; i < rs.length; i++) { const p = rs.item(i); if (p.startsWith('--')) vars += `${p}:${rs.getPropertyValue(p)};` }
  const dark = !light && (was === 'dark' || was !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches), scheme = dark ? 'dark' : 'light';
  const base = `${vars}color-scheme:${scheme};font-family:${bs.fontFamily};font-size:${bs.fontSize};line-height:${bs.lineHeight};color:${bs.color};background:${bd.backgroundColor};width:${w}px;height:${h}px;overflow:hidden;--stk:0px`;
  if (light) { if (was === undefined) delete root.dataset.theme; else root.dataset.theme = was }

  const copy = grid.cloneNode(true) as HTMLElement;
  copy.style.transform = '';
  for (const e of copy.querySelectorAll<HTMLElement>(SLID)) e.style.transform = '';
  // Link handles and drag labels belong to editing, not to the picture.
  for (const e of copy.querySelectorAll('.lkh,.lke,.lkt')) e.remove();
  // Icons point into the page's sprite; the image carries the symbols it uses.
  const ids = new Set<string>();
  for (const u of copy.querySelectorAll('use')) { const r = u.getAttribute('href'); if (r?.startsWith('#')) ids.add(r.slice(1)) }
  const syms = [...ids].map(id => document.getElementById(id)?.outerHTML ?? '').join('');

  const wrap = document.createElementNS(NS, 'div');
  wrap.setAttribute('class', 'board');
  wrap.setAttribute('style', base + ';border:0;border-radius:0');
  const st = document.createElementNS(NS, 'style'); st.textContent = cssText();
  wrap.append(st, copy);
  const body = new XMLSerializer().serializeToString(wrap);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>${syms}</defs><foreignObject x="0" y="0" width="${w}" height="${h}">${body}</foreignObject></svg>`;
  return { svg, w, h };
}

/** The scale the canvas can take: 2× when it fits the browser's limits, less down to MIN, else 0. */
function fitScale(w: number, h: number) {
  const s = Math.min(2, SIDE / w, SIDE / h, Math.sqrt(AREA / (w * h)));
  return s >= MIN ? s : 0;
}

/** The map as a PNG blob, or a message saying why not. */
async function mapPng(light: boolean): Promise<{ blob: Blob; scale: number } | string> {
  const m = mapSvg(light);
  if (!m) return 'Open the Dependency map to export it.';
  const scale = fitScale(m.w, m.h);
  if (!scale) return 'The map is too large for an image. Collapse rows, filter or zoom out, then try again.';
  const img = new Image();
  const { promise: loaded, resolve, reject } = Promise.withResolvers<void>();
  img.onload = () => resolve(); img.onerror = () => reject(new Error('load'));
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(m.svg);
  try { await loaded } catch { return "Couldn't draw the map as an image." }
  const c = document.createElement('canvas');
  c.width = Math.round(m.w * scale); c.height = Math.round(m.h * scale);
  const g = c.getContext('2d');
  if (!g) return "Couldn't draw the map as an image.";
  g.scale(scale, scale); g.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
  return blob ? { blob, scale } : 'The map is too large for an image. Collapse rows, filter or zoom out, then try again.';
}

const fname = () => 'relyk-chains-' + fileSafe(store.get().plan.S.title) + '-map';

/** Downloads the whole map as a PNG, at 2× when the browser allows it. */
export async function exportPng(light: boolean) {
  const r = await mapPng(light);
  if (typeof r === 'string') { toast(r); return }
  download(fname() + '.png', r.blob, 'image/png');
  if (r.scale < 2) toast(`The map is large, so the image is at ${Math.round(r.scale * 100) / 100}× instead of 2×.`);
}

/** Prints the map, in the light theme, on a landscape page under the plan name and the status date. */
export async function exportPdf() {
  const r = await mapPng(true);
  if (typeof r === 'string') { toast(r); return }
  const { S, C } = store.get().plan, url = URL.createObjectURL(r.blob);
  const box = document.createElement('div'); box.id = 'print-map';
  const hd = document.createElement('h1'); hd.textContent = `${S.title} · ${fd(C.T)}`;
  const img = document.createElement('img'); img.src = url; img.alt = 'Dependency map';
  // @page can't be scoped to a class, so the landscape page exists only while the map prints.
  const page = document.createElement('style'); page.textContent = '@page{size:landscape}';
  box.append(hd, img); document.body.append(box); document.head.append(page); document.documentElement.classList.add('pmap');
  const done = () => { document.documentElement.classList.remove('pmap'); box.remove(); page.remove(); URL.revokeObjectURL(url); removeEventListener('afterprint', done) };
  addEventListener('afterprint', done);
  await img.decode().catch(() => undefined);
  print();
}
