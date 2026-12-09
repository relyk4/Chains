// The width an SVG chart draws at (#378, #383): its figure's width in pixels, kept up to date as the box resizes, so
// the chart's text stays the small-text size on a phone.
import { useLayoutEffect, useRef, useState } from 'react';

/** A ref for the chart's figure and its width: `initial` before the first measure, never below `min`. */
export function useChartWidth(initial: number, min: number) {
  const ref = useRef<HTMLElement>(null), [w, setW] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(min, Math.floor(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return [ref, w] as const;
}
