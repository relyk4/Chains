// Plan actions shared by several surfaces (actions.js and handlers.js). Each goes through mutate() or editView().
// Surfaces that are only one control's handler keep it in the component instead.
import { nextRelName, nid } from '../model/core';
import { compute, FST, featsOf, taskState } from '../model/compute';
import { newItem, type AddPut } from '../model/addAt';
import type { Computed, Item, ItemType, Release } from '../model/types';
import { editView, gReveal, mutate, setGCol, setView, store, toast, ZMAX, ZMIN, ZSTEPS } from './store';
import { K, LS } from './prefs';
import { reveal, showFirst } from './items';

/** Where Add > Feature or Task puts the new item: under the selection's objective or feature, else the last one. */
export function addHome(C: Computed, sel: string | null, type: 'feat' | 'task'): Item | null {
  const objs = (C.kids.root || []).filter(o => o.type === 'obj'), last = <T>(a: T[]) => a[a.length - 1] || null;
  let n = sel ? C.map[sel] : undefined;
  if (type === 'feat') { while (n && n.type !== 'obj') n = C.map[n.parent!]; return n || last(objs) }
  while (n && n.type !== 'feat' && n.type !== 'obj') n = C.map[n.parent!];
  return (n && n.type === 'obj' ? last(featsOf(C, n)) : n) || last(objs.flatMap(o => featsOf(C, o)));
}
/** Adds an item, opens its groups and section, and selects it; `after` puts it right after that item, else last. */
export function addItem(type: ItemType, parent?: string | null, after?: string) {
  const it = newItem(type); it.parent = parent || null;
  const v = store.get().v;
  const ok = mutate((S, C) => { const at = after ? S.items.findIndex(i => i.id === after) : -1; if (at < 0) S.items.push(it); else S.items.splice(at + 1, 0, it); if (v.view === 'gantt') return true; for (let p = parent ? C.map[parent] : undefined; p; p = C.map[p.parent!]) p.collapsed = false; if (type === 'ms') S.msCollapsed = false; if (type === 'ext') S.extCollapsed = false; return true });
  if (!ok) return; // refused (view only, or a field lock), and said so
  if (v.view === 'gantt') gReveal([it.id]);
  setView({ sel: it.id, selRel: null, view: v.view === 'rel' ? 'map' : v.view });
  requestAnimationFrame(() => { nameFocus(); reveal(it.id) });
  fltNote(it);
}
/** Adds an item where put() places it (right-click Add › Above or Below, #219), in one Undo step. Returns its id; the
 * caller opens it. */
export function addAt(type: ItemType, put: AddPut) {
  const it = newItem(type);
  mutate(S => { S.items.push(it); put(S, compute(S), it.id) });
  fltNote(it);
  return it.id;
}
// The status filter keeps the selected item visible; say so, or the new task seems to vanish once it's closed.
function fltNote(it: Item) {
  const { C } = store.get().plan, flt = store.get().v.flt, fh = it.type === 'task' && C.fs && FST.find(f => f[0] === taskState(C, it) && flt.hide.includes(f[0]));
  if (fh) toast(`The filter hides "${fh[1]}" tasks, so ${C.lbl[it.id]} shows only while it's open. Clear the filter to keep it in view.`);
}
/** A new item or release opens with its name selected, ready to type over. */
// After the Add menu's own focus return (Radix restores its trigger in a timeout when the menu unmounts).
export const nameFocus = () => setTimeout(() => { const n = document.getElementById('f-name') as HTMLInputElement | null; if (n) { n.focus(); n.select() } });
/** On Releases it opens the new release's page; elsewhere (the map's Add menu) the view stays and its editor opens (#615). */
export function addRel() {
  const r: Release = { id: nid(), name: nextRelName(store.get().plan.S.releases), target: '', status: 'planned', notes: '' };
  mutate(S => { S.releases.push(r) });
  setView(store.get().v.view === 'rel' ? { relPage: r.id, selRel: r.id, sel: null } : { selRel: r.id, sel: null });
  requestAnimationFrame(nameFocus);
}
/** Full screen on or off: the browser's when it allows it, and the page's own either way (the sidebar and header
 * hidden, #app.fullmap). The map's Full screen and the roadmap's Present (#571). */
export function setFull(on: boolean) {
  const de = document.documentElement;
  try { if (on && !document.fullscreenElement && de.requestFullscreen) Promise.resolve(de.requestFullscreen()).catch(() => {}); else if (!on && document.fullscreenElement) Promise.resolve(document.exitFullscreen()).catch(() => {}) } catch { /* not allowed here: the in-page full screen still applies */ }
  setView({ full: on });
}
export function openRel(id: string | null) { setView({ view: 'rel', relPage: id || null, sel: null, selRel: null, calOpen: false, railOpen: false, calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, portfolio: false }) }
export function expandAll() { if (store.get().v.view === 'gantt') { setGCol([]); return } editView(S => { S.items.forEach(i => i.collapsed = false); S.msCollapsed = false; S.extCollapsed = false; S.relCollapsed = false }) }
/** Collapses every feature and expands every objective, in the Gantt's own rows when it's open (#244). */
export function collapseFeatures() { if (store.get().v.view === 'gantt') { setGCol([...store.get().v.gCol.filter(k => k.startsWith('__')), ...store.get().plan.S.items.filter(i => i.type === 'feat').map(i => i.id)]); return } editView(S => S.items.forEach(i => { if (i.type === 'feat') i.collapsed = true; if (i.type === 'obj') i.collapsed = false })) }
export function unnudge() {
  const ls = store.get().plan.S.items.flatMap(i => i.deps.filter(l => l.nudge));
  if (!ls.length) { toast('No lines have been moved by hand.'); return }
  mutate(S => S.items.forEach(i => i.deps.forEach(l => { delete l.nudge })));
  toast(`${ls.length === 1 ? '1 line is' : ls.length + ' lines are'} back on automatic routing. Undo brings ${ls.length === 1 ? 'it' : 'them'} back.`);
}
/** A summary chip or bar part: highlight its items and show the first, or clear the highlight when it's already on. Only
 * the map can show one, so another view gives way to it. */
export function toggleFocus(k: string) {
  // From one of the plan's own pages the click goes to the map, as from another view (#1066).
  const v = store.get().v, on = v.focus !== k || v.view !== 'map' || v.decisions || v.raid || v.report || v.roadmap;
  setView({ focus: on ? k : null, sel: null, selRel: null, view: 'map', decisions: false, raid: false, report: false, roadmap: false });
  if (on) requestAnimationFrame(() => showFirst('#grid .chart :is(.b,.mk,.xk):not(.dim)'));
}
export function zoomBy(dir: 1 | -1) {
  const z = store.get().v.mapZ, next = dir > 0 ? ZSTEPS.find(s => s > z + .005) ?? ZMAX : [...ZSTEPS].reverse().find(s => s < z - .005) ?? ZMIN;
  zoomTo(next);
}
export function zoomTo(z: number) { LS.set(K.mapzoom, String(z)); setView({ mapZ: z }) }
