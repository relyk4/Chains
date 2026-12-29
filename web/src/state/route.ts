// Settings is a page at #settings (#250), so it can be linked to and Back leaves it. #settings/<section> scrolls to
// one section (int, mod, …); #settings/people is People & teams' own sub-page.
import { useSyncExternalStore } from 'react';
import { setView, store, type ViewState } from './store';
import { leaveItemPage } from './itemRoute';

const RE = /^#settings(?:\/(\w+))?$/;
const secOf = (h: string) => { const m = RE.exec(h); return m ? m[1] ?? '' : null };
const sub = (f: () => void) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) };
const hash = () => location.hash;

/** The Settings page's hold (unsaved integration edits, a team name typed but not added): asked before Settings is left
 *  for to (null: the plan or the Calendar; else a section). true lets it go; false holds; a section moves there instead
 *  (where the hold's message is). */
type Guard = (to: string | null) => boolean | string;
let guard: Guard | null = null;
export const setSettingsGuard = (g: Guard | null) => { guard = g };

// Each Settings entry in the history records in its state how many Settings entries lead up to it (set), counted from
// the one openSettings added; leaving steps Back past all of them, to where the person was. Opened from a typed or
// pasted address there is nothing of ours to step back to (set is 0), so leaving replaces the address instead.
// passing: a move already cleared with the guard is under way (a step Back lands a moment later), so it isn't asked
// again and a second close doesn't step again.
let passing = false, prevHash = location.hash, prevState: unknown = history.state;
const depth = () => (history.state as { set?: number } | null)?.set ?? 0;

// Where the person was when Settings opened: the page's scroll and the open item or panel, put back on return.
let back: { y: number; v: Partial<ViewState> } | null = null, restore = true;

const replace = (h: string) => { history.replaceState(history.state, '', h || location.pathname + location.search); dispatchEvent(new HashChangeEvent('hashchange')) };

addEventListener('hashchange', () => {
  const from = secOf(prevHash), to = secOf(location.hash);
  if (from !== null && from !== to && !passing && guard) {
    // The browser's Back, a typed address or the skip link: the hold puts Settings back.
    const r = guard(to === null ? null : to);
    if (r !== true) { history.pushState(prevState, '', typeof r === 'string' ? '#settings/' + r : prevHash); prevHash = location.hash; prevState = history.state; return }
  }
  passing = false;
  // A #settings link followed from inside Settings adds an entry without our count: one more than the one it left.
  if (to !== null && !depth() && from !== null) { const n = (prevState as { set?: number } | null)?.set ?? 0; if (n) history.replaceState({ ...(history.state as object | null), set: n + 1 }, '') }
  if (from !== null && to === null) {
    const b = back, r = restore; back = null; restore = true;
    if (b && r) { setView(b.v); requestAnimationFrame(() => scrollTo(0, b.y)) }
  }
  prevHash = location.hash; prevState = history.state;
});

/** null while Settings is not shown; else the section asked for ('' for none). */
export function useSettingsRoute(): string | null {
  return secOf(useSyncExternalStore(sub, hash));
}
/** Is the Settings page shown? For code outside React (the keyboard shortcuts). */
export const inSettings = () => secOf(location.hash) !== null;
/** Is the app itself moving out of or within Settings? The address changes only a moment later. */
export const leavingSettings = () => passing;

export function openSettings(sec = '') {
  const h = '#settings' + (sec ? '/' + sec : '');
  // Already in Settings: a move the app makes (to a section, or to the hold's message) isn't asked about.
  if (secOf(location.hash) !== null) { passing = true; replace(h); return }
  const v = store.get().v;
  back = { y: scrollY, v: { sel: v.sel, selRel: v.selRel, calOpen: v.calOpen, histOpen: v.histOpen } };
  setView({ railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
  history.pushState({ set: 1 }, '', h); dispatchEvent(new HashChangeEvent('hashchange'));
}

/** A sub-page of Settings (People & teams), one more history entry, so Back returns to the main page. */
export function openSettingsPage(sec: string) {
  const n = depth();
  passing = true;
  if (!n) { replace('#settings/' + sec); return }
  history.pushState({ set: n + 1 }, '', '#settings/' + sec); dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Back from a sub-page to the main Settings page. */
export function settingsHome() {
  passing = true;
  if (depth() > 1) history.back(); else replace('#settings');
}

/** Leaves Settings, already cleared with its hold. putBack: put the scroll and open item back, as Back does. */
export function closeSettings(putBack = true) {
  if (secOf(location.hash) === null || passing) return;
  passing = true; restore = putBack;
  const n = depth();
  if (n) history.go(-n); else replace('');
}

/** For anything that leaves Settings for somewhere else (a plan, a release, the Calendar, Find): asks the hold first.
 *  false: Settings stays (the hold says why); don't go on. */
export function leaveSettings(): boolean {
  if (secOf(location.hash) === null) { leaveItemPage(); return true }
  const r = guard ? guard(null) : true;
  if (r !== true) { if (typeof r === 'string') openSettings(r); return false }
  leaveItemPage(); closeSettings(false);
  return true;
}
