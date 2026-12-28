// The editor drawer, aside#dr: an item's editor (every kind), a release's editor, or Plan settings. Ported from
// editor.js (renderDrawer, calForm, mapSet, depBlock, depCard, pickList, closeEditor, edBack), the drawer handlers in
// handlers.js, actions.js (moveRow, gateRow, relGateRow, underRow) and the outside click in wiring.js.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { KIND } from '../model/core';
import { usePlan, useStore } from '../state/hooks';
import { hsReveal } from '../state/hscroll';
import { setView, store, type ViewState } from '../state/store';
import { ItemEditor } from './ItemEditor';
import { ReleaseEditor } from './ReleaseEditor';
import { PlanSettings } from './PlanSettings';

// ------------------------------------------------------------------ open, close, focus return
/** Opens Plan settings; k scrolls a Live sync row into view. */
export function openCal(k?: number | null) {
  setView({ calOpen: true, sel: null, selRel: null, histOpen: false });
  if (k) requestAnimationFrame(() => document.getElementById('srow-' + k)?.scrollIntoView({ block: 'nearest' }));
}
/** Set by closeEditor() when it blurred a field in the editor, so focus still goes back once it closes. */
let backNext = false;
/** Closes the editor. A field in focus is blurred first, so its change handler commits it before the drawer empties. */
export function closeEditor() {
  const a = document.activeElement as HTMLElement | null, dr = document.getElementById('dr');
  if (a && dr && a !== dr && dr.contains(a)) { a.blur(); backNext = true }
  setView({ sel: null, selRel: null, calOpen: false });
}
/** Escape with an item's editor open: closes the drawer but keeps the item selected, and focus goes back to its row. */
export function shutEditor() {
  const v = store.get().v, a = document.activeElement as HTMLElement | null, dr = document.getElementById('dr');
  if (a && dr && a !== dr && dr.contains(a)) a.blur();
  setView({ drShut: v.sel });
  edBack(v, v.sel, null, false);
}
/** Focus goes back to where the editor was opened from (editor.js edBack). */
export function edBack(v: ViewState, id: string | null, rid: string | null, cal: boolean) {
  const q = (s: string) => document.querySelector<HTMLElement>(s);
  const el = id ? v.poker ? q('#pk-task') : (v.view === 'gantt' ? q(`#ganttv .tll[data-id="${id}"]`) : v.view === 'grid' ? q('#gridv') : v.view === 'map' ? q(`#grid .lr[data-id="${id}"]`) : v.view === 'board' ? q(`#kanv .kn-card[data-id="${id}"]`) : v.view === 'backlog' ? q(`#bkv .bk-row[data-id="${id}"]`) : v.view === 'story' ? q(`#smv .sm-card[data-id="${id}"]`) : null)
    : rid ? (v.view === 'map' && q(`#grid .rmk[data-rmk="${rid}"]`)) || (v.view === 'rel' && q('#relv [data-act="rel-edit"]')) || q(`#rail-rel-l [data-rp="${rid}"]`) : cal ? q('#more-btn') : null;
  if (el && !el.closest('[hidden]')) el.focus({ preventScroll: true });
}

/** A click outside the panels closes the editor and History (wiring.js outPress): a primary press and release that
 * didn't move, on the page, not in a panel or dialog. Keyboard clicks have no press and leave them open, and so does a
 * click that opens Import (#663), which offers the feature selected for the tasks a file brings. */
function useOutsideClose() {
  useEffect(() => {
    let press: { x: number; y: number } | null = null;
    // #poker: a task's panel stays open beside a poker round while cards are picked (#809).
    const inPanel = (t: Element) => !t.isConnected || !!t.closest('#dr,#hp,.drh,.gnw,.ov,.lnh,.hsb,[role=dialog],#poker');
    const sig = () => { const v = store.get().v; return [v.sel, v.qe, v.selRel, v.calOpen, v.histOpen, v.importOpen].join() };
    const down = (e: PointerEvent) => { press = e.button === 0 && e.isPrimary !== false && !inPanel(e.target as Element) ? { x: e.clientX, y: e.clientY } : null };
    let tUp: number | undefined, tClose: number | undefined;
    const up = () => { clearTimeout(tUp); tUp = window.setTimeout(() => { press = null }, 0) }, cancel = () => { press = null };
    const click = (e: MouseEvent) => {
      const p = press; press = null; const v = store.get().v;
      if (!p || !(v.sel || v.selRel || v.calOpen || v.histOpen) || inPanel(e.target as Element) || Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 6) return;
      const k = sig();
      clearTimeout(tClose); tClose = window.setTimeout(() => { if (sig() !== k) return; const v = store.get().v; if (v.sel || v.selRel || v.calOpen) closeEditor(); if (store.get().v.histOpen) setView({ histOpen: false }) }, 0);
    };
    document.addEventListener('pointerdown', down, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', cancel, true); document.addEventListener('click', click, true);
    return () => { clearTimeout(tUp); clearTimeout(tClose); document.removeEventListener('pointerdown', down, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', cancel, true); document.removeEventListener('click', click, true) };
  }, []);
}

// ------------------------------------------------------------------ the drawer
export function Editor({ openSettings }: { openSettings: () => void }) {
  const { S, C } = usePlan(), sel = useStore(s => s.v.sel), qe = useStore(s => s.v.qe), shut = useStore(s => s.v.drShut), selRel = useStore(s => s.v.selRel), calOpen = useStore(s => s.v.calOpen);
  // An item in quick edit (v.qe) shows in its popover, not here.
  const it = sel && qe !== sel && shut !== sel ? C.map[sel] : undefined, rx = selRel ? C.rel.find(x => x.r.id === selRel) : undefined, open = !!(it || rx || calOpen);
  useOutsideClose();
  // Focus return: when the editor closes with focus inside it, focus goes back to where it was opened from.
  const was = useRef<[string | null, string | null, boolean]>([null, null, false]), ref = useRef<HTMLElement>(null), gone = useRef(false);
  useLayoutEffect(() => {
    const [id, rid, cal] = was.current, inside = !open && (backNext || gone.current);
    gone.current = false;
    if (!open) backNext = false;
    if (!open && (id || rid || cal) && inside) edBack(store.get().v, id, rid, cal);
    // The map ends at the drawer's edge on wide screens (map.css): bring the item's bar out from under it.
    if (it && it.id !== id && store.get().v.view === 'map') for (const b of document.querySelectorAll(`#grid .b[data-id="${it.id}"]`)) hsReveal('map', b);
    was.current = [it ? it.id : null, rx ? rx.r.id : null, calOpen && !it && !rx];
  });
  let body: ReactNode = null;
  if (calOpen && !it && !rx) body = <PlanSettings S={S} openSettings={openSettings} />;
  else if (rx) body = <ReleaseEditor key={rx.r.id} C={C} rx={rx} />;
  else if (it) body = <ItemEditor key={it.id} S={S} C={C} it={it} />;
  const name = it ? `Edit ${KIND[it.type].toLowerCase()} ${C.lbl[it.id] ?? ''}`.trim() : rx ? 'Edit release' : calOpen ? 'Plan settings' : 'Edit item';
  // The probe comes first: React removes children in order, so it reads focus before the fields go.
  return <aside id="dr" ref={ref} className={'panel' + (open ? ' open' : '')} aria-label={name}>{open ? <FocusProbe box={ref} onGone={x => { gone.current = x }} /> : null}{body}</aside>;
}
/** Records, as the drawer's fields unmount and before the commit removes them, whether focus was in them. */
function FocusProbe({ box, onGone }: { box: React.RefObject<HTMLElement | null>; onGone: (inside: boolean) => void }) {
  useLayoutEffect(() => () => onGone(!!box.current?.contains(document.activeElement)), [box, onGone]);
  return null;
}
