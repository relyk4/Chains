// Works out a token's colour in one theme from the stylesheets, and the WCAG contrast of two, so a test can pin the
// pairs that carry text. Reads the forms tokens.css uses: hex, rgb(), var(), light-dark(), color-mix() in srgb or oklab.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Theme = 'light' | 'dark';
/** Red, green, blue and alpha, each 0 to 1. */
type Rgba = [number, number, number, number];

const read = (f: string) => readFileSync(join(import.meta.dir, '..', 'src', 'styles', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const TOKENS = new Map([...(read('radix.css') + read('tokens.css')).matchAll(/(?<=[{;\s])(--[\w-]+):([^;}]+)/g)].map(m => [m[1]!, m[2]!.trim()] as const).reverse());

/** A token's value as written. */
export function token(name: string) {
  const v = TOKENS.get(name);
  if (!v) throw new Error('no token ' + name);
  return v;
}
/** The arguments of a CSS function, split at its own commas only. */
function args(s: string) {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++; else if (s[i] === ')') depth--;
    else if (s[i] === ',' && !depth) { out.push(s.slice(from, i).trim()); from = i + 1 }
  }
  return [...out, s.slice(from).trim()];
}
const lin = (c: number) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const gam = (c: number) => Math.min(1, Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
function toLab([r, g, b]: Rgba): number[] {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab([L, a, b]: number[]): number[] {
  const l = (L! + 0.3963377774 * a! + 0.2158037573 * b!) ** 3, m = (L! - 0.1055613458 * a! - 0.0638541728 * b!) ** 3, s = (L! - 0.0894841775 * a! - 1.291485548 * b!) ** 3;
  return [gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), gam(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)];
}
/** A CSS colour, as tokens.css writes them, in `theme`. */
export function colour(css: string, theme: Theme): Rgba {
  const s = css.trim(), fn = /^([\w-]+)\((.*)\)$/s.exec(s);
  if (s === 'transparent') return [0, 0, 0, 0];
  if (s.startsWith('#')) {
    const h = s.length < 6 ? [...s.slice(1)].map(c => c + c).join('') : s.slice(1), n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    return [n(0), n(2), n(4), h.length > 6 ? n(6) : 1];
  }
  if (!fn) throw new Error('not a colour: ' + s);
  const a = args(fn[2]!);
  if (fn[1] === 'rgb') { const [r, g, b, al] = fn[2]!.split(/[\s/]+/).map(Number); return [r! / 255, g! / 255, b! / 255, al ?? 1] }
  if (fn[1] === 'var') return colour(token(a[0]!), theme);
  if (fn[1] === 'light-dark') return colour(a[theme === 'light' ? 0 : 1]!, theme);
  if (fn[1] !== 'color-mix') throw new Error('not a colour: ' + s);
  const part = (p: string) => { const m = /^(.*?)(?:\s+([\d.]+)%)?$/s.exec(p)!; return { c: colour(m[1]!, theme), w: m[2] ? +m[2] / 100 : null } };
  const x = part(a[1]!), y = part(a[2]!), w = x.w ?? (y.w === null ? 0.5 : 1 - y.w), al = x.c[3] * w + y.c[3] * (1 - w);
  if (!al) return [0, 0, 0, 0];
  const lab = a[0] === 'in oklab', p = lab ? toLab(x.c) : x.c, q = lab ? toLab(y.c) : y.c;
  const mix = [0, 1, 2].map(i => (p[i]! * x.c[3] * w + q[i]! * y.c[3] * (1 - w)) / al), [r, g, b] = lab ? fromLab(mix) : mix;
  return [r!, g!, b!, al];
}
/** `top` painted over an opaque `under`. */
export const over = (top: Rgba, under: Rgba): Rgba => [0, 1, 2].map(i => top[i]! * top[3] + under[i]! * (1 - top[3])).concat(1) as Rgba;
const lum = ([r, g, b]: Rgba) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** The WCAG contrast ratio of two opaque colours. */
export function contrast(a: Rgba, b: Rgba) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
/** The contrast of text `fg` on the grounds in `bg`, painted bottom first, in `theme`. */
export const ratio = (fg: string, bg: string[], theme: Theme) => {
  const g = bg.map(c => colour(c, theme)).reduce((under, top) => over(top, under));
  return contrast(over(colour(fg, theme), g), g);
};
/** APCA lightness contrast (0.1.9, W3 constants) of text `fg` on the grounds in `bg`, painted bottom first, in `theme`: unlike the
 * WCAG ratio it says how well light text on a dark ground reads. */
export function lc(fg: string, bg: string[], theme: Theme) {
  const y = (c: Rgba) => { const v = 0.2126729 * c[0] ** 2.4 + 0.7151522 * c[1] ** 2.4 + 0.072175 * c[2] ** 2.4; return v < 0.022 ? v + (0.022 - v) ** 1.414 : v };
  const g = bg.map(c => colour(c, theme)).reduce((under, top) => over(top, under)), T = y(over(colour(fg, theme), g)), B = y(g);
  const s = 1.14 * (B > T ? B ** 0.56 - T ** 0.57 : T ** 0.62 - B ** 0.65);
  return s < 0.1 ? 0 : (s - 0.027) * 100;
}
/** What a stylesheet's rule for exactly `selector` sets `prop` to. */
export function decl(file: string, selector: string, prop: string) {
  for (const m of read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const v = m[1]!.trim() === selector && new RegExp(`(?:^|;)\\s*${prop}:([^;]+)`).exec(m[2]!);
    if (v) return v[1]!.trim();
  }
  throw new Error(`no ${prop} on ${selector} in ${file}`);
}
