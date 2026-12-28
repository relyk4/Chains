/** Measures text as an element sets it, in its font at a weight (600: the roadmap's labels); null where nothing can measure
 * text (jsdom). */
export function textMeter(el: Element | null | undefined, weight = 600): ((s: string) => number) | null {
  const g = !el || typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d');
  if (!el || !g) return null;
  const cs = getComputedStyle(el);
  g.font = `${weight} ${cs.fontSize} ${cs.fontFamily}`;
  return s => g.measureText(s).width;
}
