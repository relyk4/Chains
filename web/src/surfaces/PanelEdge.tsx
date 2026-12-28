// A side panel's resize edge (sizes.js drD): drag it or press Left/Right (Shift: 50px); a second press within 500ms
// resets the width. A sibling of its panel, so the panel's re-renders keep it. Width is redrawn once per frame.
import { useEffect, useReducer, useRef } from 'react';
import { drMax, drMin, drNow, setPanelW, sizes, useSizes, type PanelKey } from '../state/sizes';
import { Tip } from '../ui/Tip';

let tap: { k: PanelKey; ts: number; x: number } | null = null;
export function PanelEdge({ pw, controls, label }: { pw: PanelKey; controls: string; label: string }) {
  useSizes(); const [, force] = useReducer((n: number) => n + 1, 0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = ref.current!, ac = new AbortController(), o = { signal: ac.signal };
    let d: { x0: number; w0: number; w: number; prev: number | null; on: boolean } | null = null, raf = 0;
    const end = (cancel: boolean) => {
      if (!d) return; const s = d; d = null; cancelAnimationFrame(raf); raf = 0;
      if (!s.on) return; tap = null; document.documentElement.classList.remove('drdrag');
      if (cancel) setPanelW(pw, s.prev, true); else setPanelW(pw, s.w);
    };
    h.addEventListener('pointerdown', e => {
      e.stopPropagation(); if (e.button !== 0) return; e.preventDefault();
      const t = tap, dbl = t && t.k === pw && e.timeStamp - t.ts < 500 && Math.abs(e.clientX - t.x) < 6; tap = dbl ? null : { k: pw, ts: e.timeStamp, x: e.clientX };
      if (dbl) setPanelW(pw, null);
      d = { x0: e.clientX, w0: drNow(pw), w: drNow(pw), prev: sizes().pnW[pw], on: false };
    }, o);
    h.addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); setPanelW(pw, drNow(pw) + (e.key === 'ArrowLeft' ? 1 : -1) * (e.shiftKey ? 50 : 10)) }, o);
    addEventListener('pointermove', (e: PointerEvent) => {
      if (!d) return;
      if (!d.on) { if (Math.abs(e.clientX - d.x0) < 3) return; d.on = true; document.documentElement.classList.add('drdrag') }
      e.preventDefault(); d.w = d.w0 - (e.clientX - d.x0);
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (d) setPanelW(pw, d.w) });
    }, { ...o, passive: false });
    addEventListener('resize', force, o);
    addEventListener('pointerup', () => end(false), o);
    addEventListener('pointercancel', () => end(true), o);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && d) { e.preventDefault(); e.stopImmediatePropagation(); end(true) } }, { ...o, capture: true });
    return () => ac.abort();
  }, [pw]);
  return <Tip tip="Drag to resize the panel. Double-click to reset it"><div ref={ref} className="drh sep sep-v" data-pw={pw} role="separator" tabIndex={0} aria-orientation="vertical" aria-controls={controls} aria-label={label} aria-valuemin={drMin(pw)} aria-valuemax={drMax(pw)} aria-valuenow={drNow(pw)}></div></Tip>;
}
