// A tour of What's new (#990, decision 281): goes to each step's place, rings the real control and says beside it what to do.
// The app stays usable meanwhile: nothing is covered or locked. Without the control (a narrow window, a view with nothing in
// it) the step stands on its own, with its picture.
import * as PO from '@radix-ui/react-popover';
import { useEffect, useRef, useState } from 'react';
import type { Picture, Step } from '../model/news';
import { useStore } from '../state/hooks';
import type { Page } from '../state/page';
import { tour } from '../state/tour';
import { IconButton } from '../ui/controls';
import { inFlow, POP_PAD } from '../ui/menus';
import { endTour, goStep, isPlace } from './newsGo';
import { useNews } from './newsMine';
import { NewsPicture } from './NewsPicture';

export function Tour({ page }: { page: Page }) {
  const at = tour.use(), { mine } = useNews(), m = at && mine.find(x => x.entry.id === at.id);
  if (!m) return null;
  const n = Math.min(at.step, m.steps.length - 1), step = m.steps[n]!;
  return <Stop key={`${at.id}:${n}`} step={step} n={n} of={m.steps.length} page={page} pic={step.pic === undefined ? undefined : m.entry.pictures[step.pic]} go={i => goStep(at.id, m.steps, i, page)} />;
}

interface Box { x: number; y: number; w: number; h: number }
const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find(e => e.checkVisibility?.({ visibilityProperty: true }) ?? true);
/** How often a page still settling is asked for the control, and for how many asks before the step does without. */
const ASK = 120, ASKS = 15;

/** Where the control is, followed as the page scrolls and redraws; null once it is given up on, undefined until then. */
function useBox(sel: string, here: boolean): Box | null | undefined {
  const [box, setBox] = useState<Box | null>();
  useEffect(() => {
    if (!here) return;
    let asked = 0, met = false;
    const look = () => {
      const e = shown(sel);
      if (!e) { if (++asked >= ASKS) setBox(null); return }
      if (!met) { met = true; e.scrollIntoView?.({ block: 'center', inline: 'nearest' }) }
      asked = 0;
      const r = e.getBoundingClientRect();
      setBox(b => b && b.x === r.x && b.y === r.y && b.w === r.width && b.h === r.height ? b : { x: r.x, y: r.y, w: r.width, h: r.height });
    };
    const first = requestAnimationFrame(look), t = setInterval(look, ASK);
    window.addEventListener('scroll', look, { capture: true, passive: true }); window.addEventListener('resize', look);
    return () => { cancelAnimationFrame(first); clearInterval(t); window.removeEventListener('scroll', look, { capture: true }); window.removeEventListener('resize', look) };
  }, [sel, here]);
  return box;
}

function Stop({ step, n, of, page, pic, go }: { step: Step; n: number; of: number; page: Page; pic: Picture | undefined; go: (step: number) => void }) {
  const view = useStore(s => s.v.view), here = isPlace(step.go, page, view), box = useBox(step.at, here), been = useRef(false), next = useRef<HTMLButtonElement>(null), last = n === of - 1;
  // Going somewhere else is leaving the tour: it doesn't follow or pull back, and keeps its place.
  useEffect(() => { if (here) been.current = true; else if (been.current) endTour(false) }, [here]);
  /** Focus goes to the control it was about, or to the page when that can't take it. */
  const end = (done: boolean) => {
    const e = shown(step.at); endTour(done);
    e?.focus({ preventScroll: true }); if (!e || document.activeElement !== e) document.querySelector<HTMLElement>('#views, main[tabindex]')?.focus({ preventScroll: true });
  };
  if (box === undefined) return null;
  return <PO.Root open>
    <PO.Anchor asChild><span className={'tour-ring' + (box ? '' : ' none')} aria-hidden="true" style={box ? { left: box.x, top: box.y, width: box.w, height: box.h } : undefined} /></PO.Anchor>
    <PO.Portal><PO.Content id="tour" className="menu tour" aria-labelledby="tour-t" aria-describedby="tour-p" side="bottom" align="start" sideOffset={12} collisionPadding={POP_PAD} sticky="always" style={inFlow('popover')} data-found={!!box}
      onOpenAutoFocus={e => { e.preventDefault(); next.current?.focus({ preventScroll: true }) }} onCloseAutoFocus={e => e.preventDefault()}
      onEscapeKeyDown={e => { e.preventDefault(); end(false) }} onInteractOutside={e => e.preventDefault()}>
      <div className="tour-hd"><h2 id="tour-t">{step.title}</h2><IconButton icon="x" className="sm" id="tour-x" label="Close the tour" onClick={() => end(false)} /></div>
      <p id="tour-p">{step.text}</p>
      {pic && (!box || pic.moves) ? <NewsPicture pic={pic} /> : null}
      <div className="btns">
        {of > 1 ? <span className="meta" role="status">{`${n + 1} of ${of}`}</span> : null}<span className="grow" />
        {n ? <button type="button" className="btn sm" id="tour-back" onClick={() => go(n - 1)}>Back</button> : null}
        <button type="button" className="btn sm pri" id="tour-next" ref={next} onClick={() => { if (last) end(true); else go(n + 1) }}>{last ? 'Done' : 'Next'}</button>
      </div>
    </PO.Content></PO.Portal>
  </PO.Root>;
}
