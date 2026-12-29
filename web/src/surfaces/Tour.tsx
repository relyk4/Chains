// A tour of What's new (#990, decision 281): goes to each step's place, rings the real control and says beside it what to do.
// The app stays usable meanwhile: nothing is covered or locked. Without the control (a narrow window, a view with nothing in
// it) the step stands on its own, with its picture.
import { useEffect, useRef, useState } from 'react';
import type { Picture, Step } from '../model/news';
import { useStore } from '../state/hooks';
import { hsReveal } from '../state/hscroll';
import type { Page } from '../state/page';
import { tour } from '../state/tour';
import { IconButton } from '../ui/controls';
import { PopAt } from '../ui/menus';
import { endTour, goStep, isPlace } from './newsGo';
import { useNews } from './newsMine';
import { NewsPicture } from './NewsPicture';

export function Tour({ page }: { page: Page }) {
  const at = tour.use(), { mine } = useNews(), m = at && mine.find(x => x.entry.id === at.id), n = m ? m.steps.findIndex(s => s.id === at.step) : -1, step = m?.steps[n];
  // Rights or a module taken away meanwhile: it ends, and doesn't come back by itself when they return.
  const over = !!at && !step;
  useEffect(() => { if (over) endTour(false) }, [over]);
  if (!m || !step) return null;
  return <Stop key={`${at.id}:${step.id}`} step={step} n={n} of={m.steps.length} page={page} pic={step.pic === undefined ? undefined : m.entry.pictures[step.pic]} go={i => goStep(at.id, m.steps, i, page)} />;
}

interface Box { x: number; y: number; w: number; h: number }
const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find(e => e.checkVisibility?.({ visibilityProperty: true }) ?? true);
/** How often a page still settling is asked for the control, and for how many asks before the step does without. */
const ASK = 120, ASKS = 15;
/** For how many looks after it is first seen a view may still be drawing itself. */
const SETTLE = 12;
/** Scrolls to it. The Map, Grid and Gantt go sideways by a scroller of their own. */
const bring = (e: HTMLElement, go: Step['go']) => { e.scrollIntoView?.({ block: e.offsetHeight > innerHeight / 2 ? 'start' : 'center' }); if (go === 'map' || go === 'grid' || go === 'gantt') hsReveal(go, e) };
/** Is it in the window from top to bottom, with nothing over its middle? */
const clear = (e: HTMLElement, r: DOMRect) => { if (r.top < 0 || r.bottom > innerHeight) return false; const top = document.elementFromPoint?.(r.x + r.width / 2, r.y + r.height / 2); return !!top && (e.contains(top) || top.contains(e)) };

/** Where the control is, followed as the page scrolls and redraws; null once it is given up on, undefined until then. */
function useBox({ at: sel, go }: Step, here: boolean): Box | null | undefined {
  const [box, setBox] = useState<Box | null>();
  useEffect(() => {
    if (!here) return;
    let asked = 0, met = 0;
    const look = () => {
      const e = shown(sel);
      if (!e) { if (++asked >= ASKS) setBox(null); return }
      asked = 0;
      let r = e.getBoundingClientRect();
      // Out of sight, it goes to the middle, clear of sticky headings and names; again while a view still drawing itself
      // moves it off, and not after that: the reader may scroll away.
      if (met < SETTLE && !clear(e, r)) { bring(e, go); r = e.getBoundingClientRect() }
      met++;
      setBox(b => b && b.x === r.x && b.y === r.y && b.w === r.width && b.h === r.height ? b : { x: r.x, y: r.y, w: r.width, h: r.height });
    };
    const first = requestAnimationFrame(look), t = setInterval(look, ASK);
    window.addEventListener('scroll', look, { capture: true, passive: true }); window.addEventListener('resize', look);
    return () => { cancelAnimationFrame(first); clearInterval(t); window.removeEventListener('scroll', look, { capture: true }); window.removeEventListener('resize', look) };
  }, [sel, go, here]);
  return box;
}

function Stop({ step, n, of, page, pic, go }: { step: Step; n: number; of: number; page: Page; pic: Picture | undefined; go: (step: number) => void }) {
  const view = useStore(s => s.v.view), here = isPlace(step.go, page, view), box = useBox(step, here), been = useRef(false), next = useRef<HTMLButtonElement>(null), last = n === of - 1;
  // Going somewhere else is leaving the tour: it doesn't follow or pull back, and keeps its place.
  useEffect(() => { if (here) been.current = true; else if (been.current) endTour(false) }, [here]);
  /** Focus stays where the reader put it, or goes to the control, a map box's row (it takes none itself), or the page. */
  const end = (done: boolean) => {
    const was = document.activeElement, e = shown(step.at), row = e?.dataset.id; endTour(done);
    if (was && was !== document.body && !was.closest('#tour')) return;
    for (const to of [e, row ? shown(`.lr[data-id="${row}"]`) : null, shown('#views, main[tabindex]')]) { to?.focus({ preventScroll: true }); if (to && document.activeElement === to) return }
  };
  if (box === undefined) return null;
  // Beside the top of a tall control, so there is room for the box under it.
  return <PopAt at={<span className={'tour-at' + (box ? '' : ' none')} aria-hidden="true" style={box ? { left: box.x, top: box.y, width: box.w, height: Math.min(box.h, innerHeight / 4) } : undefined}>{box ? <span className="tour-ring" style={{ height: box.h }} /> : null}</span>}
    id="tour" className="menu tour" aria-labelledby="tour-t" aria-describedby="tour-p" side={step.above ? 'top' : 'bottom'} sideOffset={12} sticky="always" data-found={!!box}
    onOpenAutoFocus={e => { e.preventDefault(); next.current?.focus({ preventScroll: true }) }} onCloseAutoFocus={e => e.preventDefault()}
    onEscapeKeyDown={e => { e.preventDefault(); end(false) }} onInteractOutside={e => e.preventDefault()}>
    <div className="tour-hd"><h2 id="tour-t">{step.title}</h2><IconButton icon="x" className="sm" id="tour-x" label="Close the tour" onClick={() => end(false)} /></div>
    <div className="tour-mid"><p id="tour-p">{step.text}</p>{pic && (!box || pic.moves) ? <NewsPicture pic={pic} /> : null}</div>
    <div className="btns">
      {of > 1 ? <span className="meta" role="status">{`${n + 1} of ${of}`}</span> : null}<span className="grow" />
      {n ? <button type="button" className="btn sm" id="tour-back" onClick={() => go(n - 1)}>Back</button> : null}
      <button type="button" className="btn sm pri" id="tour-next" ref={next} onClick={() => { if (last) end(true); else go(n + 1) }}>{last ? 'Done' : 'Next'}</button>
    </div>
  </PopAt>;
}
