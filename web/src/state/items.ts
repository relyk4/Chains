// Item actions from actions.js that the editor, the map and other views trigger: moveTo, moveGate, moveRelGate,
// placeItem, del, move, prioMove, go and reveal. Each edit goes through mutate().
import { allowTxt, delApply, delPlan, gateTxt, markAt, markRows, moveSib, placeItem as place, placeMark, prioAt, prioPut, shiftPins, stepPin, stepPins } from '../model/items';
import { inTop, tasksUnder } from '../model/compute';
import { mk, nid } from '../model/core';
import type { Computed, Item, ItemType, Plan } from '../model/types';
import { whenView } from './itemRoute';
import { shownRows } from './shownRows';
import { editView, gReveal, mutate, setView, store, toast } from './store';

export { gateTxt, allowTxt };
type Also = (S: Plan, C: Computed) => void;
const st = () => store.get().plan;
const touch = () => setView({});

export { place as placeItem };

// A move says what it did only once mutate() went through: refused, what mutate() said (a field lock, view only) stays.
/** Pins a task to step tgt (or unpins it at the earliest its links allow). also: a row change made in the same edit. */
export function moveTo(id: string, tgt: number, also?: Also) {
  const { C } = st(), t = C.map[id]; if (!t || t.type !== 'task') return; const mn = C.minOf(id), rest = () => also ? mutate(also) : touch();
  if (tgt < mn) { toast(`${C.lbl[id]} can't move before step ${mn}: ${C.whyMin(id)}.`); rest(); return }
  if (tgt === C.step[id] && (t.earliest || 0) === (tgt > mn ? tgt : 0)) { rest(); return }
  if (!mutate((S, C) => { t.earliest = tgt > mn ? tgt : null; also?.(S, C); return true })) return;
  toast(tgt > mn ? `${C.lbl[id]} pinned to step ${tgt}. Its links allow step ${mn}.` : `${C.lbl[id]} moved to step ${tgt}, the earliest its links allow.`);
}
/** Pins a milestone or external to the gate after step tgt; an earlier target snaps to the earliest its links allow. */
export function moveGate(id: string, tgt: number, also?: Also) {
  const { C } = st(), n = C.map[id]; if (!n || !C.isP(id)) return; const mn = C.minOf(id), { at: g, pin } = stepPin(C, id, tgt);
  if (tgt === C.step[id] && (n.gate || null) === pin) { if (also) mutate(also); else touch(); return }
  if ((n.gate || null) === pin && !also) touch();
  else if (!mutate((S, C) => { if ((n.gate || null) !== pin) n.gate = pin; also?.(S, C); return true })) return;
  toast(tgt < mn ? `${C.lbl[id]} snapped to ${gateTxt(mn)}, the earliest its links allow: ${C.whyMin(id)}.` : pin ? `${C.lbl[id]} pinned to ${gateTxt(g)}. ${allowTxt(mn)}.` : `${C.lbl[id]} moved to ${gateTxt(g)}, the earliest its links allow.`);
}
/** Moves several items to one typed step in one edit (#506): tasks to step tgt, milestones and externals to the gate
 * after it, each snapping to the earliest its links allow; followed items, features and objectives are left alone. */
export function moveSteps(ids: readonly string[], tgt: number) {
  const { S, C } = st(), to = stepPins(S, C, ids, tgt); if (!to.size) return;
  if (to.size === 1) {
    const [id, p] = [...to][0]!;
    // Typed too early, it snaps to its earliest and says why; dragging (moveTo) refuses instead.
    if (!p.snap) { (C.isP(id) ? moveGate : moveTo)(id, tgt); return }
    if (!setPins(C, [[id, p]])) return;
    toast(`${C.lbl[id]} moved to ${C.isP(id) ? gateTxt(p.at) : 'step ' + p.at}, its earliest: ${C.whyMin(id)}.`); return;
  }
  const ch = setPins(C, [...to]); if (!ch) return;
  if (!ch.length) {
    const early = [...to.values()].filter(p => p.snap).length;
    if (early) toast(`Nothing moved: ${early === to.size ? `all ${early} are` : `${early} of ${to.size} ${early === 1 ? 'is' : 'are'}`} already on the earliest step their links allow.`);
    return;
  }
  // Counted by where each lands (#592): one pushed past tgt by another moved item changes step without a new pin.
  const got = new Set(ch.map(([id]) => id)), all = [...to].filter(([id, p]) => got.has(id) || C.step[id] !== p.at);
  const sn = all.filter(([, p]) => p.snap).length, mv = all.length - sn;
  toast([mv && `${mv} moved to step ${tgt}`, sn && `${sn} snapped to ${sn === 1 ? 'its' : 'their'} earliest step`].filter(Boolean).join('; ') + '.');
}
/** The first and last step a feature's or objective's tasks run at; null without tasks. */
export function groupSteps(C: Computed, it: Item): [number, number] | null {
  const ss = tasksUnder(C, it).map(t => C.step[t.id]!); return ss.length ? [Math.min(...ss), Math.max(...ss)] : null;
}
/** Moves a group's tasks d steps together, as one edit (#565). */
export function shiftSteps(ids: readonly string[], d: number) {
  const { S, C } = st(), was = new Map(ids.map(id => [id, C.step[id]])), to = shiftPins(S, C, ids, d), ch = setPins(C, [...to]); if (!ch) return;
  const now = st().C, mv = ids.filter(id => now.step[id] !== was.get(id)).length, sn = [...to.values()].filter(p => p.snap).length;
  const way = `1 step ${d < 0 ? 'earlier' : 'later'}`;
  toast(ch.length || mv ? `${mv} of ${ids.length} moved ${way}${sn ? `; ${sn} ${sn === 1 ? 'is' : 'are'} at the earliest step ${sn === 1 ? 'its' : 'their'} links allow` : ''}.` : `None can move ${way}: each is at the earliest step its links allow.`);
}
/** Unpins several items in one edit: each back to the earliest its links allow. */
export function unpinSteps(ids: readonly string[]) {
  const { S, C } = st(), ch = setPins(C, [...stepPins(S, C, ids, 0)]);
  if (ch?.length) toast(`${ch.length} back to auto.`);
}
/** Stores each changed pin in one mutate(); returns the entries that changed, or null when a field lock (#421) refused them,
 * whose message then stays. */
function setPins(C: Computed, to: [string, ReturnType<typeof stepPin>][]) {
  const ch = to.filter(([id, p]) => { const n = C.map[id]!; return ((n.type === 'task' ? n.earliest : n.gate) || null) !== p.pin });
  if (ch.length && !mutate(() => { for (const [id, p] of ch) { const n = C.map[id]!; if (n.type === 'task') n.earliest = p.pin; else n.gate = p.pin } return true })) return null;
  return ch;
}
/** Pins a release's map triangle to the gate after step tgt; it can't sit before the step its last task lands in. */
export function moveRelGate(id: string, tgt: number) {
  const { C } = st(), x = C.rel.find(x => x.r.id === id); if (!x || !x.land) return; const mn = x.land, g = Math.max(Math.min(tgt, C.N), mn), pin = g > mn ? g : null, nm = x.r.name || 'The release';
  if ((x.r.gate || null) === pin) touch(); else if (!mutate(() => { x.r.gate = pin; return true })) return;
  toast(tgt < mn ? `${nm} snapped to ${gateTxt(mn)}: its last task lands in step ${mn}.` : pin ? `${nm} pinned to ${gateTxt(g)}. Its last task lands in step ${mn}.` : `${nm} moved to ${gateTxt(g)}, where its last task lands.`);
}
export function del(id: string) {
  const { S, C } = st(), { gone, back } = delPlan(S, id), ms = back.some(i => i.type === 'ms'), xs = back.some(i => i.type === 'ext'), names = back.map(i => C.lbl[i.id]).join(', ');
  if (!mutate(S => { delApply(S, gone, back); return true })) return;
  setView({ sel: null });
  if (back.length) toast(`${names} ${back.length === 1 ? 'was' : 'were'} shown under it and ${back.length === 1 ? 'is' : 'are'} back in ${ms && xs ? 'their sections' : ms ? 'the Milestones section' : 'the External items section'} at the top.`);
}
/** Move up or down: past the sibling of its kind, or a milestone or external one row within its group (#175). */
export function move(id: string, dir: number) {
  const { S, C } = st();
  if (C.isP(id)) { const { g, k } = markAt(C, id); if (k + dir >= 0 && k + dir <= markRows(C, id, g).length) mutate((S, C) => placeMark(S, C, id, g, k + dir)); return }
  const o = moveSib(S, C, id, dir); if (!o) return;
  mutate((S, C) => place(S, C, id, C.map[id]!.parent, o.id, dir > 0));
}
export function prioMove(id: string, dir: number) {
  const { S, C } = st(), at = prioAt(S, C, id, dir); if (at === undefined) return;
  mutate((S, C) => prioPut(S, C, id, at));
}

/** Link cards opened to edit in the editor ("item>link"); go(id, from) opens the one it arrives through. */
export const edLk = new Set<string>();
let hsReveal: ((view: string, el: Element) => void) | null = null;
/** The map's horizontal scroller registers how to bring an element into view sideways (Scroll.hsReveal). */
export function setHsReveal(f: typeof hsReveal) { hsReveal = f }

/** Opens the collapsed rows and top sections that hold these items, so the current view shows them. Nothing to open:
 * nothing is written. */
export function expandTo(ids: string[]) {
  const v = store.get().v;
  // The Gantt has its own collapsed rows (#244).
  if (v.view === 'gantt') { gReveal(ids); return }
  const { S, C } = st();
  const tops = (n: Item) => inTop(n) || v.view === 'map' && v.prioRows;
  const shut = (n: Item | undefined) => {
    if (!n) return false;
    if (tops(n) && (n.type === 'ms' && S.msCollapsed || n.type === 'ext' && S.extCollapsed)) return true;
    for (let q = C.map[n.parent!]; q; q = C.map[q.parent!]) if (q.collapsed) return true;
    return false;
  };
  if (!ids.some(id => shut(C.map[id]))) return;
  // Collapsed rows and sections are view fields of the plan (VIEW_KEYS): saved, never in Undo.
  editView((S, C) => {
    for (const id of ids) {
      const n = C.map[id]; if (!n) continue;
      if (n.type === 'ms' && tops(n)) S.msCollapsed = false;
      if (n.type === 'ext' && tops(n)) S.extCollapsed = false;
      for (let q = C.map[n.parent!]; q; q = C.map[q.parent!]) q.collapsed = false;
    }
  });
}
/** Opens item id in the editor, expanding what hides it, and brings it into view. from: the link it was reached through. */
export function go(id: string, from?: string) {
  if (!st().C.map[id]) return;
  if (from) edLk.add(id + '>' + from);
  expandTo([id]);
  setView({ sel: id, selRel: null, calOpen: false, drShut: null, decisions: false, raid: false, report: false, roadmap: false, pio: false, portfolio: false });
  whenView(() => {
    reveal(id);
    if (from) { const el = document.getElementById('dep-' + from); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash') } }
  });
}
/** Brings an item into view in the current view: the page scrolls up or down, the view sideways. */
export function reveal(id: string) {
  const view = store.get().v.view, q = (s: string) => document.querySelector(s);
  if (view === 'board') { q(`#kanv .kn-card[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return }
  if (view === 'backlog') { q(`#bkv .bk-row[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }); return }
  if (view === 'story') { q(`#smv .sm-card[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return }
  shownRows[view]?.draw(id);
  const k = view === 'grid' || view === 'gantt' ? view : 'map';
  const el = k === 'grid' ? q(`#gridv td[data-id="${id}"]`) : k === 'gantt' ? q(`#ganttv .tll[data-id="${id}"]`) : q(`#grid .b[data-id="${id}"],#grid .mk[data-id="${id}"],#grid .xk[data-id="${id}"]`) || q(`#grid .lr[data-id="${id}"]`);
  if (el) { el.scrollIntoView({ block: 'nearest' }); hsReveal?.(k, el) }
}
/** Brings the first of these map items into view when none of them is (a summary count highlights them, #616). */
export function showFirst(q: string) {
  const els = [...document.querySelectorAll<HTMLElement>(q)], top = document.querySelector('#grid .ch')?.getBoundingClientRect().bottom ?? 0;
  if (!els.length || els.some(e => { const r = e.getBoundingClientRect(); return r.top >= top && r.bottom <= innerHeight })) return;
  const el = els.reduce((a, b) => b.getBoundingClientRect().top < a.getBoundingClientRect().top ? b : a);
  el.scrollIntoView({ block: 'center' }); hsReveal?.('map', el);
}
/** The Grid's Add rows: a new item at the end of its group, which opens if collapsed. */
export function addRow(type: ItemType, parent?: string): Item {
  const it = mk(nid(), type, parent || null, { obj: 'New objective', feat: 'New feature', task: 'New task', ms: 'New milestone', ext: 'New external item' }[type]);
  if (type === 'ext') it.status = 'pending';
  mutate((S, C) => { S.items.push(it); if (parent) C.map[parent]!.collapsed = false; if (type === 'ms') S.msCollapsed = false; if (type === 'ext') S.extCollapsed = false });
  return it;
}
