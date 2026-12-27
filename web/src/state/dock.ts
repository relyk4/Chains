// Whether the item editor shows docked beside the Backlog's list (#743) rather than as the drawer over the page: on the
// Backlog, in a window with room for both, unless Full editor or Ctrl/Cmd+click opened the item in the drawer (v.drFull).
// No import of the page or its address here: the map's drawing code loads this file, and its tests have no window.
import { useSyncExternalStore } from 'react';
import { store, type ViewState } from './store';

/** Narrower than this there is no room beside the list. */
export const DOCK_MIN = 900;
const onResize = (f: () => void) => { addEventListener('resize', f); return () => removeEventListener('resize', f) };
const roomy = () => innerWidth >= DOCK_MIN;
/** The Backlog has room for the docked panel. */
export const useDockRoom = () => useSyncExternalStore(onResize, roomy);

/** The open item belongs to the dock rather than the drawer, room allowing; whether or not Esc has shut it. */
export const inDock = (v: ViewState) => v.view === 'backlog' && v.sel !== null && v.drFull !== v.sel && !v.selRel;
/** The panel is open beside the Backlog now. */
export const dockOpen = () => { const { v } = store.get(); return roomy() && inDock(v) && v.drShut !== v.sel };
