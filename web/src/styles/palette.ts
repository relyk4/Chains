// The feature palette: the colours a feature can take, stored on the item as a hex (so plans keep them), which is why
// they live here as values and not as CSS tokens. tokens.css mirrors them as --pal-1 … --pal-10 for the legend.
// Earlier palettes stay listed so a plan saved with one of their colours shows today's.
// Radix Colors, light steps (radix.css): Blue 10, Teal 10, Violet 10, Ruby 10, Amber 11, Grass 10, Lime 11, Plum 10,
// Cyan 10, Slate 11. Step 10 is the hover solid; Amber and Lime take 11, their 10 is too pale on white.
export const PAL = ['#0588f0', '#0d9b8a', '#654dc4', '#dc3b5d', '#ab6400', '#3e9b4f', '#5c7c2f', '#a144af', '#0797b9', '#60646c'];
/** What each is called, for screen readers and tooltips. */
export const PAL_NAMES = ['Blue', 'Teal', 'Violet', 'Red', 'Amber', 'Green', 'Olive', 'Plum', 'Cyan', 'Grey'];
/** Earlier palettes, oldest first, each in PAL's order. */
export const PAL_OLD = [['#2f6fdb', '#0c8599', '#7048e8', '#c2255c', '#f59f00', '#2b8a3e', '#5c940d', '#9c36b5', '#1098ad', '#495057'],
  ['#3673cb', '#038586', '#725abd', '#b64466', '#cd9130', '#3b874a', '#708c34', '#93499e', '#4391b1', '#535c66']];
/** A stored feature colour as shown: an earlier palette's colour becomes the same slot in PAL; any other is kept. */
export function palNow(c: string) {
  for (const p of PAL_OLD) { const i = p.indexOf(c); if (i >= 0) return PAL[i]! }
  return c;
}
/** How strong text of one luminance reads on a ground of another: APCA's Lc, as in test/colour.ts. */
function lc(text: string, ground: string) {
  const y = (h: string) => { const [r, g, b] = [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.4), v = 0.2126729 * r! + 0.7151522 * g! + 0.072175 * b!; return v < 0.022 ? v + (0.022 - v) ** 1.414 : v };
  const t = y(text), g = y(ground);
  return 114 * (g > t ? g ** 0.56 - t ** 0.57 : t ** 0.62 - g ** 0.65) - 2.7;
}
const WHITE = '#ffffff', DARK = '#111113';
/** A name on a bar of this colour in dark mode (#1094): its words, white or near-black, and the fill, made deeper when neither
 * reaches Lc 60 on it. White does on every PAL colour, also as tokens.css retunes them. */
export function onFill(c: string): { words: string; fill: string } {
  if (PAL.includes(c) || lc(WHITE, c) >= 60) return { words: WHITE, fill: c };
  if (lc(DARK, c) >= 60) return { words: DARK, fill: c };
  let fill = c;
  for (let k = 0.98; lc(WHITE, fill) < 60; k -= 0.02) fill = '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
  return { words: WHITE, fill };
}
/** A shown colour as CSS: a PAL colour becomes its --pal-N token, so dark mode can retune it (#158); any other is kept. */
export function palCss(c: string) {
  const i = PAL.indexOf(c);
  return i < 0 ? c : `var(--pal-${i + 1})`;
}
