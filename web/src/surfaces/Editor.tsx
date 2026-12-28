// The editor, aside#dr: an item's editor (every kind), a release's editor, or Plan settings, in a drawer over the page.
// On the Backlog an item's editor docks beside the list instead (EditorDock, #743): the same aside, in another place. Ported from
// editor.js (renderDrawer, calForm, mapSet, depBlock, depCard, pickList, closeEditor, edBack), the drawer handlers in
// handlers.js, actions.js (moveRow, gateRow, relGateRow, underRow) and the outside click in wiring.js.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { KIND } from '../model/core';
import { inDock, useDockRoom } from '../state/dock';
import { usePlan, useStore } from '../state/hooks';
import { hsReveal } from '../state/hscroll';
import { setView, store, type ViewState } from '../state/store';
import { ItemEditor } from './ItemEditor';
import { ReleaseEditor } from './ReleaseEditor';
import { PanelEdge } from './PanelEdge';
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
  // On the Backlog a field left just now may have moved the row, so focus waits for it to be drawn in its new place.
  if (v.view === 'backlog') requestAnimationFrame(() => edBack(v, v.sel, null, false)); else edBack(v, v.sel, null, false);
}
/** Focus goes back to where the editor was opened from (editor.js edBack). */
export function edBack(v: ViewState, id: string | null, rid: string | null, cal: boolean) {
  const q = (s: string) => document.querySelector<HTMLElement>(s);
  const el = id ? v.poker ? q('#pk-task') : (v.view === 'gantt' ? q(`#ganttv .tll[data-id="${id}"]`) : v.view === 'grid' ? q('#gridv .gt') : v.view === 'map' ? q(`#grid .lr[data-id="${id}"]`) ?? q(`#grid [data-ghost="${id}"]`) : v.view === 'board' ? q(`#kanv .kn-card[data-id="${id}"]`) : v.view === 'backlog' ? q(`#bkv .bk-row[data-id="${id}"] .bk-name`) ?? q(`#bkv [data-bk-fd="${id}"]`) : v.view === 'story' ? q(`#smv .sm-card[data-id="${id}"]`) : null)
    : rid ? (v.view === 'map' && q(`#grid .rmk[data-rmk="${rid}"]`)) || (v.view === 'rel' && (q('#relv [data-act="rel-edit"]') ?? q(`#relv .rr[data-rel="${rid}"]`))) || q('#tab-rel') : cal ? q('#more-btn') : null;
  if (el && !el.closest('[hidden]')) el.focus({ preventScroll: true });
}

/** A click outside the panels closes the editor and History (wiring.js outPress): a primary press and release that
 * didn't move, on the page, not in a panel or dialog. Keyboard clicks have no press and leave them open, and so does a
 * click that opens Import (#663), which offers the feature selected for the tasks a file brings. The Backlog's docked
 * panel stays through any click: the list beside it is there to be used (#743). */
function useOutsideClose() {
  useEffect(() => {
    let press: { x: number; y: number } | null = null;
    // #poker: a task's panel stays open beside a poker round while cards are picked (#809).
    const inPanel = (t: Element) => !t.isConnected || !!t.closest('#dr,#hp,.drh,.gnw,.ov,.lnh,.hsb,.sug-m,[role=dialog],#poker');
    const sig = () => { const v = store.get().v; return [v.sel, v.drShut, v.qe, v.selRel, v.calOpen, v.histOpen, v.importOpen].join() };
    const down = (e: PointerEvent) => { press = e.button === 0 && e.isPrimary !== false && !inPanel(e.target as Element) ? { x: e.clientX, y: e.clientY } : null };
    let tUp: number | undefined, tClose: number | undefined;
    const up = () => { clearTimeout(tUp); tUp = window.setTimeout(() => { press = null }, 0) }, cancel = () => { press = null };
    const click = (e: MouseEvent) => {
      const p = press; press = null; const v = store.get().v;
      if (!p || document.querySelector('.bk-dock #dr') || !(v.sel || v.selRel || v.calOpen || v.histOpen) || inPanel(e.target as Element) || Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 6) return;
      const k = sig();
      clearTimeout(tClose); tClose = window.setTimeout(() => { if (sig() !== k) return; const v = store.get().v; if (v.sel || v.selRel || v.calOpen) closeEditor(); if (store.get().v.histOpen) setView({ histOpen: false }) }, 0);
    };
    document.addEventListener('pointerdown', down, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', cancel, true); document.addEventListener('click', click, true);
    return () => { clearTimeout(tUp); clearTimeout(tClose); document.removeEventListener('pointerdown', down, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', cancel, true); document.removeEventListener('click', click, true) };
  }, []);
}

// ------------------------------------------------------------------ the drawer
/** The open item shows in the Backlog's dock, room allowing, whether or not Esc has shut it. */
function useDocked() {
  const room = useDockRoom();
  return useStore(s => inDock(s.v)) && room;
}
/** planPage: the plan's own page is up, so an item can be docked in its Backlog, which the drawer then leaves alone. */
export function Editor({ openSettings, planPage }: { openSettings: () => void; planPage: boolean }) {
  const { S, C } = usePlan(), sel = useStore(s => s.v.sel), qe = useStore(s => s.v.qe), shut = useStore(s => s.v.drShut), selRel = useStore(s => s.v.selRel), calOpen = useStore(s => s.v.calOpen), docked = useDocked() && planPage;
  // An item in quick edit (v.qe) shows in its popover, not here.
  const it = sel && qe !== sel && shut !== sel ? C.map[sel] : undefined, rx = selRel ? C.rel.find(x => x.r.id === selRel) : undefined;
  useOutsideClose();
  if (docked) return null;
  let body: ReactNode = null;
  if (calOpen && !it && !rx) body = <PlanSettings S={S} openSettings={openSettings} />;
  else if (rx) body = <ReleaseEditor key={rx.r.id} C={C} rx={rx} />;
  else if (it) body = <ItemEditor key={it.id} S={S} C={C} it={it} />;
  const name = it ? `Edit ${KIND[it.type].toLowerCase()} ${C.lbl[it.id] ?? ''}`.trim() : rx ? 'Edit release' : calOpen ? 'Plan settings' : 'Edit item';
  return <Aside id={it?.id ?? null} rid={rx?.r.id ?? null} cal={calOpen && !it && !rx} name={name} body={body} />;
}
/** The item's editor docked beside the Backlog's list, with its own remembered width; nothing while none is open there. */
export function EditorDock() {
  const { S, C } = usePlan(), sel = useStore(s => s.v.sel), shut = useStore(s => s.v.drShut), docked = useDocked();
  const it = docked && sel && shut !== sel ? C.map[sel] : undefined;
  return <div className="bk-dock" hidden={!it}>
    <Aside dock id={it?.id ?? null} rid={null} cal={false} name="Task details" body={it ? <ItemEditor key={it.id} S={S} C={C} it={it} dock /> : null} />
    {it ? <PanelEdge pw="bkw" controls="dr" label="Details width" /> : null}
  </div>;
}
/** aside#dr around the editor `body` of item id, release rid or Plan settings (cal). */
function Aside({ id, rid, cal, name, body, dock }: { id: string | null; rid: string | null; cal: boolean; name: string; body: ReactNode; dock?: boolean }) {
  const open = body !== null;
  // Focus return: when the editor closes with focus inside it, focus goes back to where it was opened from.
  const was = useRef<[string | null, string | null, boolean]>([null, null, false]), ref = useRef<HTMLElement>(null), gone = useRef(false);
  useLayoutEffect(() => {
    const [i0, r0, c0] = was.current, inside = !open && (backNext || gone.current);
    gone.current = false;
    if (!open && !dock || !open && i0) backNext = false;
    if (!open && (i0 || r0 || c0) && inside) edBack(store.get().v, i0, r0, c0);
    // The map ends at the drawer's edge on wide screens (map.css): bring the item's bar out from under it.
    if (id && id !== i0 && store.get().v.view === 'map') for (const b of document.querySelectorAll(`#grid .b[data-id="${id}"]`)) hsReveal('map', b);
    was.current = [id, rid, cal];
  });
  // The docked aside is the page's #dr only while it's open; the drawer steps aside for it then.
  // The probe comes first: React removes children in order, so it reads focus before the fields go.
  return <aside id={dock && !open ? undefined : 'dr'} ref={ref} className={'panel' + (dock ? ' docked' : '') + (open ? ' open' : '')} aria-label={name}>{open ? <FocusProbe box={ref} onGone={x => { gone.current = x }} /> : null}{body}</aside>;
}
/** Records, as the drawer's fields unmount and before the commit removes them, whether focus was in them. */
function FocusProbe({ box, onGone }: { box: React.RefObject<HTMLElement | null>; onGone: (inside: boolean) => void }) {
  useLayoutEffect(() => () => onGone(!!box.current?.contains(document.activeElement)), [box, onGone]);
  return null;
}
