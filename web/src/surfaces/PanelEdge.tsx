// A side panel's resize edge: Left/Right widen and narrow it, as dragging does, and pressing it twice resets it. A sibling
// of its panel, so the panel's re-renders keep it.
import { useEffect, useReducer } from 'react';
import { drMax, drMin, drNow, setPanelW, sizes, useSizes, type PanelKey } from '../state/sizes';
import { Resizer } from '../ui/Resizer';

export function PanelEdge({ pw, controls, label }: { pw: PanelKey; controls: string; label: string }) {
  useSizes(); const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { addEventListener('resize', force); return () => removeEventListener('resize', force) }, []);
  return <Resizer className="drh" data-pw={pw} data-tip="Drag to resize the panel. Double-click to reset it" aria-controls={controls} label={label} grow={-1}
    now={drNow(pw)} min={drMin(pw)} max={drMax(pw)} onStep={n => setPanelW(pw, n)} onReset={() => setPanelW(pw, null)}
    sizing={() => { const was = sizes().pnW[pw]; return { from: drNow(pw), to: n => setPanelW(pw, n), end: ok => { if (!ok) setPanelW(pw, was, true) } } }} />;
}
