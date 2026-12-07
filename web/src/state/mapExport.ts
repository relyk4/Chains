// Exporting the map (#334, decision 108): a PNG of the whole map, and a PDF through the browser's print. The map is HTML
// boxes plus SVG lines, so the image is the map's own DOM: a copy of #grid, with the page's stylesheet and the theme's
// tokens, inside an SVG <foreignObject>, drawn on a canvas. Loading it from a data: URL keeps the canvas untainted; the
// CSP's img-src allows data: and blob:. The PDF prints that image cut into landscape pages, each on its own canvas.
import { MONTHS } from '../model/core';
import { xmlSafe } from '../model/export';
import { download, fileSafe } from './api';
import { store, toast } from './store';

/** Canvas limits: 16384px a side, and 16.7M pixels in all (iOS Safari's, the smallest of the browsers'). */
const SIDE = 16384, AREA = 16_777_216, MIN = 0.5;
/** A landscape page's printable area in CSS pixels (Letter and A4 with the browser's margins), under the header. */
const PW = 960, PH = 640;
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

/** The tokens and inherited text styles of the theme the image uses, as an inline style. */
function themeStyle(light: boolean, board: HTMLElement) {
  const root = document.documentElement, was = root.dataset.theme;
  // Switching the theme and back before the next paint shows nothing on screen.
  if (light) root.dataset.theme = 'light';
  try {
    const rs = getComputedStyle(root), bs = getComputedStyle(document.body), bd = getComputedStyle(board);
    let vars = '';
    for (let i = 0; i < rs.length; i++) { const p = rs.item(i); if (p.startsWith('--')) vars += `${p}:${rs.getPropertyValue(p)};` }
    const th = store.get().theme, dark = !light && (th === 'dark' || th === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    return `${vars}color-scheme:${dark ? 'dark' : 'light'};font-family:${bs.fontFamily};font-size:${bs.fontSize};line-height:${bs.lineHeight};color:${bs.color};background:${bd.backgroundColor}`;
  } finally {
    if (light) { if (was === undefined) delete root.dataset.theme; else root.dataset.theme = was }
  }
}

/** The SVG document of the whole map and its size in CSS pixels, or null when the map isn't on screen. */
function mapSvg(light: boolean): { svg: string; w: number; h: number } | null {
  const grid = document.getElementById('grid'), board = document.getElementById('board');
  if (!grid || !board || board.hidden) return null;
  const w = Math.ceil(grid.offsetWidth), h = Math.ceil(grid.offsetHeight);
  if (!w || !h) return null;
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
  wrap.setAttribute('style', `${themeStyle(light, board)};width:${w}px;height:${h}px;overflow:hidden;--stk:0px;border:0;border-radius:0`);
  const st = document.createElementNS(NS, 'style'); st.textContent = cssText();
  wrap.append(st, copy);
  const body = new XMLSerializer().serializeToString(wrap);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>${syms}</defs><foreignObject x="0" y="0" width="${w}" height="${h}">${body}</foreignObject></svg>`;
  return { svg: xmlSafe(svg), w, h };
}

/** The map as a loaded image, or a message saying why not. */
async function mapImage(light: boolean): Promise<{ img: HTMLImageElement; w: number; h: number } | string> {
  const m = mapSvg(light);
  if (!m) return 'Open the Dependency map to export it.';
  const img = new Image();
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  img.onload = () => resolve(); img.onerror = () => reject(new Error('load'));
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(m.svg);
  try { await promise } catch { return FAIL }
  return { img, w: m.w, h: m.h };
}

/** Draws the part of img at (x, y, w, h) at scale s onto a new canvas, as a PNG blob (null when the browser can't). */
async function slice(img: HTMLImageElement, x: number, y: number, w: number, h: number, s: number) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
  const { promise, resolve } = Promise.withResolvers<Blob | null>();
  c.toBlob(resolve, 'image/png');
  return promise;
}

const fname = () => 'relyk-chains-' + fileSafe(store.get().plan.S.title) + '-map';

/** Downloads the whole map as a PNG, at 2× when the browser's canvas allows it, down to 0.5×. */
export async function exportPng(light: boolean) {
  toast('Exporting the map…');
  const r = await mapImage(light);
  if (typeof r === 'string') { toast(r); return }
  const s = Math.min(2, SIDE / r.w, SIDE / r.h, Math.sqrt(AREA / (r.w * r.h)));
  if (s < MIN) { toast(TOO_BIG); return }
  const blob = await slice(r.img, 0, 0, r.w, r.h, s);
  if (!blob) { toast(TOO_BIG); return }
  download(fname() + '.png', blob, 'image/png');
  if (s < 2) toast(`The map is large, so the image is at ${Math.round(s * 100) / 100}× instead of 2×. For a sharper copy, export it as a PDF.`);
}

/** Undoes the last PDF export's print page; set while one is up. */
let undoPrint: (() => void) | null = null;

/**
 * Prints the map in the light theme on landscape pages under the plan name and status date. The map is fitted to the
 * page's width down to 0.6×, wider maps go on across pages too, and a tall one runs down as many pages as it needs.
 */
export async function exportPdf() {
  undoPrint?.();
  toast('Preparing the map for print…');
  const r = await mapImage(true);
  if (typeof r === 'string') { toast(r); return }
  const s = Math.max(0.6, Math.min(1, PW / r.w)), sw = PW / s, sh = PH / s;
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
  for (let y = 0; y < r.h; y += sh) {
    for (let x = 0; x < r.w; x += sw) {
      // Print at 2× the page's pixels so text stays sharp on paper.
      const blob = await slice(r.img, x, y, Math.min(sw, r.w - x), Math.min(sh, r.h - y), 2 * s);
      if (undoPrint !== done) return;
      if (!blob) { done(); toast(FAIL); return }
      const u = URL.createObjectURL(blob); urls.push(u);
      const pg = document.createElement('section'); pg.className = 'pm-page';
      const hd = document.createElement('h1'); hd.textContent = head;
      const img = document.createElement('img'); img.src = u; img.alt = 'Dependency map'; img.style.width = Math.min(sw, r.w - x) * s + 'px';
      pg.append(hd, img); box.append(pg); imgs.push(img);
    }
  }
  document.body.append(box);
  try { await Promise.all(imgs.map(i => i.decode())) } catch { done(); toast(FAIL); return }
  document.head.append(page); document.documentElement.classList.add('pmap');
  addEventListener('afterprint', done); mq.addEventListener('change', onMq);
  print();
}
