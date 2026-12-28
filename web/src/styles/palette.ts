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
/** A shown colour as CSS: a PAL colour becomes its --pal-N token, so dark mode can retune it (#158); any other is kept. */
export function palCss(c: string) {
  const i = PAL.indexOf(c);
  return i < 0 ? c : `var(--pal-${i + 1})`;
}
