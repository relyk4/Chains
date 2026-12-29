// The Gantt view (views.js renderGantt): the timeline at full height, scrolling sideways with the page's scrollbar.
import { leftOf, placeOf } from '../ui/hold';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { rowsVisible } from '../model/compute';
import { ganttLanes } from '../model/timeline';
import { usePlan, useStore } from '../state/hooks';
import { Hsb, hsFit, hsSet, useHScroll } from '../state/hscroll';
import { ganttLW } from '../state/sizes';
import { tl, Timeline, tlLayout } from './Timeline';

/** The width of a view's box, kept up to date (wiring.js re-rendered the views on resize). */
function useBoxWidth(id: string, on: boolean) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = document.getElementById(id); if (!el || !on) return;
    // Measuring the box needs it laid out; the first width lands before paint.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setW(el.clientWidth);
    const o = new ResizeObserver(() => setW(el.clientWidth)); o.observe(el);
    return () => o.disconnect();
  }, [id, on]);
  return w;
}

export function Gantt() {
  const { S, C } = usePlan(), on = useStore(s => s.v.view) === 'gantt', gCol = useStore(s => s.v.gCol), bw = useBoxWidth('ganttv', on), cur = useStore(s => s.cur?.id);
  const W = bw || 1000, LW = ganttLW(W);
  // Its own collapsed rows (#244), never the map's.
  // Swimlanes (#399) open every group, so a lane holds all of its tasks; the sections keep their collapse.
  const lanes = S.tl.lanes;
  const rows = useMemo(() => !on ? [] : lanes ? ganttLanes(rowsVisible(S, C, { col: new Set(gCol.filter(id => id.startsWith('__'))) }), lanes) : rowsVisible(S, C, { col: new Set(gCol) }), [on, S, C, gCol, lanes]);
  useHScroll('gantt');
  const was = useRef(false);
  // The first time, opening the view puts today in the middle of the dates; after that it keeps its sideways place.
  useLayoutEffect(() => {
    if (on && !was.current) tl.reset = !leftOf(placeOf(cur, 'gantt'));
    was.current = on;
    if (!on) return;
    hsFit('gantt');
    if (bw && tl.reset && document.querySelector('#ganttv .tlb')) { hsSet('gantt', tlLayout(S, C, rows, W, LW, true).tx - LW - (W - LW) / 2); tl.reset = false }
  });
  return <div id="ganttv" className="ganttv" hidden={!on} role="tabpanel" aria-labelledby="tab-gantt">
    {on ? <Timeline rows={rows} W={W} LW={LW} full flat={!!lanes} /> : null}
    <Hsb />
  </div>;
}
