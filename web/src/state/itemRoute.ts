// An item's own page (#754) at #item/<plan>/<item>, built the way the Settings address is (route.ts): each page opened
// from the app is one history entry that records how many lead up to it, so Back goes to the item before and then to the
// view, and leaving steps back past them all. A page opened from a typed or pasted address has none to step back past
// (item is 0), so leaving it replaces the address.
import { useSyncExternalStore } from 'react';
import { itemAddr, itemHash } from '../model/itemAddr';
import { cell } from './cell';
import { pageHash } from './steps';
import { newMove, openPlan, setView, store, type ViewState } from './store';

const sub = (f: () => void) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) };
const at = () => itemAddr(pageHash());
const tell = () => dispatchEvent(new HashChangeEvent('hashchange'));
const inSet = () => pageHash().startsWith('#settings');
const depth = (s: unknown = history.state) => (s as { item?: number } | null)?.item ?? 0;

/** What an item's page puts away while it is up: what is selected, open panels, and any page shown in place of the view.
 * One of them set again means the person went somewhere else, so the page gives way (elsewhere). */
const CLEAR = {
  sel: null, selRel: null, qe: null, msel: [], drShut: null, drFull: null, calOpen: false, histOpen: false, calendar: false, poker: false, retro: false, tool: null, pio: false,
  decisions: false, raid: false, report: false, roadmap: false, portfolio: false, full: false, railOpen: false,
} satisfies Partial<ViewState>;
const elsewhere = ({ v } = store.get()) => !!(v.sel || v.selRel || v.calendar || v.poker || v.retro || v.tool || v.pio || v.decisions || v.raid || v.report || v.roadmap || v.portfolio);

/** Where the person was when the page opened: the plan, scroll, the view's state above, and what to focus on return. */
interface Back { plan: string | null; y: number; v: Partial<ViewState>; focus: string; row: string | null }
let back: Back | null = null, restore = true, then: (() => void) | null = null;
// going: a step back is under way and lands a moment later. drop: the page under Settings is to be left as it comes back.
let going = false, drop = false, prevHash = location.hash, prevState: unknown = history.state;
/** The plan the page was opened from is being opened again: what is on screen isn't yet where the person is (the
 * address waits for it, addrRoute.ts). */
export const itemReturning = cell(false);

/** Keeps where the person was, then puts it away for the page of item id. */
function putAway(id: string) {
  const v = store.get().v, a = document.activeElement;
  back = { plan: store.get().cur?.id ?? null, y: scrollY, v: Object.fromEntries((Object.keys(CLEAR) as (keyof typeof CLEAR)[]).filter(k => k !== 'railOpen').map(k => [k, v[k]])), focus: a?.id ?? '', row: v.sel ?? id };
  setView(CLEAR);
}
function putBack(b: Back) {
  // The address was another plan's: theirs opens again first.
  if (b.plan && store.get().cur?.id !== b.plan) { itemReturning.set(true); void openPlan(b.plan).then(ok => { if (ok) putBack(b); itemReturning.set(false) }); return }
  setView(b.v);
  requestAnimationFrame(() => { scrollTo(0, b.y); (document.getElementById(b.focus) ?? document.querySelector<HTMLElement>(`#views [data-id="${b.row}"][tabindex]`))?.focus({ preventScroll: true }) });
}

addEventListener('hashchange', () => {
  const from = itemAddr(prevHash), to = at();
  going = false;
  if (to) {
    // A link to another item followed from this page adds an entry without our count: one more than the one it left.
    if (from && !depth() && depth(prevState)) history.replaceState({ ...(history.state as object | null), item: depth(prevState) + 1 }, '');
    if (drop || back && elsewhere()) { drop = false; prevHash = location.hash; prevState = history.state; leaveItemPage(); return }
    if (!back) putAway(to.item);
  } else if (!inSet()) {
    drop = false;
    const b = back, r = restore, f = then; back = null; restore = true; then = null;
    // What comes next (f) is about the open plan, so there is no going back to another one.
    if (from && b && r && !(f && b.plan !== store.get().cur?.id)) putBack(b);
    if (from) f?.();
  }
  prevHash = location.hash; prevState = history.state;
});

// Anything in the app that shows an item, a panel's release or another page, or opens another plan, leaves the page.
let plan: string | null = null;
store.subscribe(() => {
  const s = store.get(), was = plan, a = at(); plan = s.cur?.id ?? null;
  if (a && !going && (elsewhere(s) || was && plan !== was && plan !== a.plan)) leaveItemPage();
});

/** The item page's address, or null while none is shown. */
export function useItemRoute() { return itemAddr(useSyncExternalStore(sub, pageHash)) }
/** Is an item's page shown? For code outside React (the keyboard shortcuts). */
export const onItemPage = () => at() !== null;

/** Is the page being left? The address changes only a moment later. */
export const leavingItem = () => going;
/** Runs f once the plan's view is drawn: on the next frame, or after an item's page or Settings has gone. */
export function whenView(f: () => void) {
  if (at() || inSet()) addEventListener('hashchange', () => whenView(f), { once: true }); else requestAnimationFrame(f);
}

/** Opens an item of the open plan as a page. */
export function openItemPage(id: string) {
  const cur = store.get().cur; if (!cur) return;
  const h = itemHash(cur.id, id), here = at(), n = depth(); if (h === location.hash) return;
  newMove(); if (!here) putAway(id);
  history.pushState({ item: here && !n ? 0 : n + 1 }, '', h); tell();
}
/** Leaves the page. back: put the view's scroll and selection back, as Back does. after: runs once the view is up again.
 * With Settings open over the page, it is left as Settings closes. */
export function leaveItemPage(back = false, after?: () => void) {
  if (!at()) { drop = inSet(); return }
  if (going) return;
  going = true; restore = back; then = after ?? null;
  const n = depth();
  if (n) history.go(-n); else { history.replaceState(history.state, '', location.pathname + location.search); tell() }
}
/** What the page was opened from, for its way back; null for the plan's own view. */
export function cameFrom(): string | null {
  const v = back?.v;
  return !v ? null : v.calendar ? 'Calendar' : v.poker ? 'Scrum poker' : v.retro ? 'Retrospectives' : v.tool === 'news' ? 'What\'s new' : v.tool ? 'Team tools' : v.pio ? 'Objectives' : v.decisions ? 'Decision log' : v.raid ? 'Risks & issues' : v.report ? 'Status report' : v.roadmap ? 'Roadmap' : v.portfolio ? 'Portfolio' : null;
}
