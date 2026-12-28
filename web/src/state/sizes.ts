// Per-viewer map sizes (sizes.js): the Work breakdown column width (planner.lbw), the default step width
// (planner.stepw), the map timeline's height (planner.tlh), the side panel widths (planner.drw, planner.hpw) and the
// Grid's Name column width (planner.gnw, #91).
// Each is a width at 100% zoom or null for the default. A step's own width is plan data (S.stepW, through mutate);
// stLive is the one being dragged. Changing any of these re-renders the map through useSizes(); never per frame
// from a pointer move: drags batch to one set per animation frame.
import { useSyncExternalStore } from 'react';
import { K, LS } from './prefs';
import { setView, store } from './store';

export const LBMIN = 120, LBNARROW = 240, TLMIN = 103, DRMIN = 440, GNMIN = 160;
// Room for two columns of whole dates in the docked panel, with the list still in its wide layout at 1440.
const BKMIN = 420;
const STMIN = 60, TLAUTO = 380, GNDEF = 320, GNNARROW = 220;
// Geometry the stylesheet and the scripts both use is defined here once and written onto <html> as custom properties
// for the CSS: --dr-min a side panel's least width, --bk-min the Backlog's docked one's, --gn-def the Grid's default Name column, --tla-h the timeline's
// header height (.tla).
export const TLA_H = 42;
{ const r = document.documentElement.style; r.setProperty('--dr-min', DRMIN + 'px'); r.setProperty('--bk-min', BKMIN + 'px'); r.setProperty('--gn-def', GNDEF + 'px'); r.setProperty('--tla-h', TLA_H + 'px') }
/** The Grid Name cell's left padding at tree level lvl (its Add row sits a little deeper). */
export const gridPad = (lvl: number, add?: boolean) => (add ? 12 : 8) + lvl * 20;
/** The Gantt's label column, narrower when its pane (W) is. */
export const ganttLW = (W: number) => W < 700 ? 190 : 320;
/** drw: the drawer, hpw: History, bkw: the item panel docked in the Backlog (#743). */
export type PanelKey = 'drw' | 'hpw' | 'bkw';
/** Each panel's least width, and the most, as a share of the window: the Backlog's leaves its list room beside it. */
const PMIN: Record<PanelKey, number> = { drw: DRMIN, hpw: DRMIN, bkw: BKMIN }, PMAX: Record<PanelKey, number> = { drw: .7, hpw: .7, bkw: .5 };
export const drMin = (k: PanelKey) => PMIN[k];
export interface Sizes { gnW: number | null; lbW: number | null; stDef: number | null; tlH: number | null; stLive: { k: number; w: number } | null; pnW: Record<PanelKey, number | null> }

const num = (k: string) => { const v = parseFloat(LS.get(k) || ''); return Number.isFinite(v) ? v : null };
const load = (): Sizes => {
  const gn = num('planner.gnw'), lb = num('planner.lbw'), st = num('planner.stepw'), tl = num('planner.tlh'), pw = (k: PanelKey) => { const v = num('planner.' + k); return v === null ? null : Math.max(PMIN[k], Math.round(v)) };
  return { gnW: gn === null ? null : Math.max(GNMIN, Math.round(gn)), lbW: lb === null ? null : Math.max(LBMIN, lb), stDef: st === null ? null : stClamp(st), tlH: tl === null ? null : Math.max(TLMIN, Math.round(tl)), stLive: null, pnW: { drw: pw('drw'), hpw: pw('hpw'), bkw: pw('bkw') } };
};
export const stClamp = (v: number) => Math.max(STMIN, Math.round(v));

let sz: Sizes = load();
const subs = new Set<() => void>();
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } };
function put(p: Partial<Sizes>) { sz = { ...sz, ...p }; for (const f of subs) f() }
export const sizes = () => sz;
export const useSizes = () => useSyncExternalStore(sub, sizes);

// Work breakdown column.
export const lbMax = (W: number) => Math.max(LBMIN, Math.floor(W * .6 / store.get().v.mapZ));
const lbClamp = (v: number, W: number) => Math.min(lbMax(W), Math.max(LBMIN, Math.round(v)));
export const lbWidth = (W: number) => sz.lbW === null ? (W < 600 ? 170 : W < 900 ? 250 : 330) : lbClamp(sz.lbW, W);
export function setLbW(w: number | null, W: number) { const v = w === null ? null : lbClamp(w, W); LS.set('planner.lbw', v === null ? '' : String(v)); put({ lbW: v }) }
// The Grid's Name column: between GNMIN and 70% of the Grid's visible width (W); by default narrower in a narrow window
// (the window, not the Grid, so opening a side panel doesn't resize it), so Owner and Status stay in view.
export const gnMax = (W: number) => Math.max(GNMIN, Math.floor((W || 960) * .7));
export const gnWidth = (W: number) => Math.min(gnMax(W), Math.max(GNMIN, Math.round(sz.gnW ?? (innerWidth < 900 ? GNNARROW : GNDEF))));
/** Name column width to w (null: the default), within the limits unless exact (a cancelled drag restores as it was). */
export function setGnW(w: number | null, W: number, exact?: boolean) {
  const v = w === null || exact ? w : Math.min(gnMax(W), Math.max(GNMIN, Math.round(w)));
  LS.set('planner.gnw', v === null ? '' : String(v)); put({ gnW: v });
}
// Steps.
export const stMin = (taskW: number | null | undefined) => taskW ? taskW + 28 : STMIN;
export function setStDef(w: number | null) { const v = w === null ? null : stClamp(w); LS.set('planner.stepw', v === null ? '' : String(v)); put({ stDef: v }) }
export const setStLive = (l: Sizes['stLive']) => put({ stLive: l });
// Timeline height: the dated rows' box, kept within 70% of the window under the toolbar.
export const tlMax = () => Math.max(TLMIN, Math.floor((innerHeight - (parseFloat(document.documentElement.style.getPropertyValue('--stk')) || 0)) * .7) - 50);
const tlClamp = (v: number) => Math.min(tlMax(), Math.max(TLMIN, Math.round(v)));
export const tlBody = () => sz.tlH === null ? Math.min(TLAUTO, tlMax()) : tlClamp(sz.tlH);
export function setTlH(h: number | null) { const v = h === null ? null : tlClamp(h); LS.set('planner.tlh', v === null ? '' : String(v)); put({ tlH: v }) }
// Side panels: app.css keeps the width between the panel's least (PMIN) and its share of the window (PMAX); drMax/drNow work out the same numbers.
export const drMax = (k: PanelKey) => Math.max(PMIN[k], Math.floor(innerWidth * PMAX[k]));
export const drNow = (k: PanelKey) => Math.round(Math.min(innerWidth, Math.max(PMIN[k], Math.min(sz.pnW[k] ?? PMIN[k], innerWidth * PMAX[k]))));
function drApply(k: PanelKey) { const r = document.documentElement.style, v = sz.pnW[k]; if (v === null) r.removeProperty('--' + k); else r.setProperty('--' + k, v + 'px') }
/** Panel width k to w (null: the default), within the limits unless exact (a cancelled drag restores as it was). */
export function setPanelW(k: PanelKey, w: number | null, exact?: boolean) {
  const v = w === null || exact ? w : Math.min(drMax(k), Math.max(PMIN[k], Math.round(w)));
  put({ pnW: { ...sz.pnW, [k]: v } }); drApply(k); LS.set('planner.' + k, v === null ? '' : String(v));
}
drApply('drw'); drApply('hpw'); drApply('bkw');

/** Settings > Reset sizes and zoom: every size back to its default, live, and the keys cleared. */
export function resetSizes() {
  for (const k of K.sizes) LS.set(k, '');
  put({ gnW: null, lbW: null, stDef: null, tlH: null, stLive: null, pnW: { drw: null, hpw: null, bkw: null } }); drApply('drw'); drApply('hpw'); drApply('bkw');
  setView({ mapZ: 1 });
}
