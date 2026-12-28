// Whether the item editor shows docked beside the Backlog's list (#743) rather than as the drawer over the page: on the
// Backlog, with room on the page for both, unless Full editor or Ctrl/Cmd+click opened the item in the drawer (v.drFull).
// No import of the page or its address here: the map's drawing code loads this file, and its tests have no window.
import { useSyncExternalStore } from 'react';
import { store, type ViewState } from './store';

/** The page beside the sidebar narrower than this has no room for both. */
export const DOCK_MIN = 900;
let wide: boolean | null = null;
const measure = () => { wide = (document.querySelector('.main')?.clientWidth || innerWidth) >= DOCK_MIN };
const roomy = () => { if (wide === null) measure(); return !!wide };
function onResize(f: () => void) {
  const on = () => { measure(); f() }, rail = document.getElementById('rail'), ro = new ResizeObserver(on);
  // The sidebar folded, dragged wider or hidden changes the page's width without the window's.
  if (rail) ro.observe(rail);
  addEventListener('resize', on); measure();
  return () => { ro.disconnect(); removeEventListener('resize', on) };
}
/** The Backlog has room for the docked panel. */
export const useDockRoom = () => useSyncExternalStore(onResize, roomy);

/** The open item belongs to the dock rather than the drawer, room allowing; whether or not Esc has shut it. */
export const inDock = (v: ViewState) => v.view === 'backlog' && v.sel !== null && v.drFull !== v.sel && !v.selRel;
/** The panel is open beside the Backlog now. */
export const dockOpen = () => { const { v } = store.get(); return roomy() && inDock(v) && v.drShut !== v.sel };
