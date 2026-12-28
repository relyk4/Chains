// What the keyboard shortcuts (Keys.tsx) and the command palette (Find.tsx) run (#256): the same actions as the
// buttons and menus, through the same functions, so permissions and confirmations stay as they are.
import { tasksUnder } from '../model/compute';
import type { View } from '../model/types';
import { addHome, addItem } from '../state/actions';
import { cell } from '../state/cell';
import { go } from '../state/items';
import { onItemPage } from '../state/itemRoute';
import { inSettings, leaveSettings, openSettings } from '../state/route';
import { addDecision, showDecisions } from '../state/decisions';
import { showRoadmap } from '../state/roadmap';
import { showReport } from '../state/report';
import { showObjectives } from '../state/objectives';
import { showNews } from '../state/news';
import { addRaid, showRaid } from '../state/raid';
import { KEY } from '../state/shortcuts';
import { showView } from '../state/ooo';
import { canEdit, canRedo, canUndo, redo, setLines, setTags, setView, store, toast, undo, VIEW_ONLY } from '../state/store';
import { mselAll } from './Bulk';
import { openItem } from './QuickEdit';

/** The item Delete asks about, from the Delete key. */
export const delAsk = cell<string | null>(null);
/** The shortcuts sheet open (Find.tsx shows it). */
export const keysOpen = cell(false);

const planShown = () => { const s = store.get(); return !!s.cur && !s.v.calendar && !s.v.poker && !s.v.retro && s.v.tool === null && !s.v.pio && !s.v.decisions && !s.v.raid && !s.v.report && !s.v.roadmap && !s.v.portfolio && !inSettings() && !onItemPage() };

export function goView(view: View) {
  if (!store.get().cur || !leaveSettings()) return;
  const v = store.get().v;
  setView({ view, calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, portfolio: false, relPage: view === 'rel' ? null : v.relPage });
  if (view === 'grid') requestAnimationFrame(() => document.querySelector<HTMLElement>('#gridv .gt')?.focus({ preventScroll: true }));
}
/** The sidebar's Calendar or Scrum poker button, so its rules (signed in, module on, Settings' hold) apply. */
const press = (id: string) => { const b = document.getElementById(id); if (b) b.click(); return !!b };
export const goCalendar = () => press('cal-btn');
export const goPoker = () => press('pk-btn');
export const goRetros = () => press('rt-btn');
export const goStandup = () => press('su-btn');
export const goHealth = () => press('hc-btn');
export const goIdeas = () => press('id-btn');
export const goSettings = () => openSettings();

/** False, and says so, on a plan you can only view: the key asks nothing it would then refuse (#631). */
const mayEdit = () => canEdit(store.get()) || (toast(VIEW_ONLY), false);

export function newTask() {
  if (!planShown() || !mayEdit()) return;
  const { plan: { C } } = store.get(), home = addHome(C, selItem(), 'task');
  if (!home) { toast('Add a feature first: a task goes in a feature.'); return }
  addItem('task', home.id);
}
/** The Grid's selected cell, while the Grid has focus. */
const gridCell = () => document.activeElement?.matches('#gridv, .gt') ? document.querySelector<HTMLElement>('#gridv td.gsel') : null;
/** The item with keyboard focus: a map row or mark, or the row of the Grid's selected cell. */
function focusItem() {
  const a = document.activeElement;
  return gridCell()?.dataset.id ?? (a?.matches('#grid [data-id]') ? (a as HTMLElement).dataset.id : undefined);
}
/** What the item keys act on: the item with focus, before one that was only left selected (#610). */
export const selItem = () => { const s = store.get(), id = focusItem() ?? s.v.sel; return planShown() && id && s.plan.C.map[id] ? id : null };
export function editSel() { const id = selItem(); if (id) openItem(id, { full: true, key: true }) }
export function openSel() {
  const id = selItem(); if (!id) return;
  openItem(id, { el: document.querySelector(`[data-id="${id}"]`), key: true });
}
export function linkSel() {
  const id = selItem(); if (!id) return false;
  if (!mayEdit()) return true;
  openItem(id, { full: true });
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('f-pick')?.click()));
  return true;
}
/** Delete asks about one item: not from a Grid cell that is worked out, nor with rows picked for bulk changes, whose bar
 * has its own Delete. */
export function delSel() {
  const s = store.get(), id = selItem(), k = gridCell()?.dataset.k;
  if (!id || s.v.msel.length || k !== undefined && k !== 'name' && k !== 'status') return;
  if (mayEdit()) delAsk.set(id);
}
/** The Delete confirmation's text, as the item menu's Delete says it. */
export function delText(id: string) {
  const C = store.get().plan.C, n = C.map[id]; if (!n) return '';
  if (n.type !== 'obj' && n.type !== 'feat') return `Delete ${C.lbl[id]}`;
  const k = tasksUnder(C, n).length;
  return `Delete ${C.lbl[id]} with ${k} ${k === 1 ? 'task' : 'tasks'}`;
}

/** Items in outline order as the Map and the Grid list them, skipping what a collapsed parent hides. */
function outline(): string[] {
  const { S, C } = store.get().plan, out: string[] = [], seen = new Set<string>();
  const walk = (p: string) => (C.kids[p] || []).forEach(n => { out.push(n.id); seen.add(n.id); if (!n.collapsed) walk(n.id) });
  walk('root');
  for (const n of S.items) if (!seen.has(n.id) && (n.type === 'ms' || n.type === 'ext') && !C.map[n.parent!]) out.push(n.id);
  return out;
}
/** Arrow keys on the Map and the Grid: Up and Down the previous or next item; on the Map Left the parent, Right the first child. */
export function moveSel(k: string): boolean {
  // The side panel follows only if it's open.
  const v = store.get().v, view = v.view, id = selItem(), open = !!v.sel && v.drShut !== v.sel;
  if (!id || view !== 'map' && view !== 'grid') return false;
  const C = store.get().plan.C, n = C.map[id]!;
  let to: string | undefined;
  if (k === 'ArrowUp' || k === 'ArrowDown') { const o = outline(), i = o.indexOf(id); to = i < 0 ? undefined : o[i + (k === 'ArrowDown' ? 1 : -1)] }
  else if (view === 'map') to = k === 'ArrowLeft' ? (n.parent && C.map[n.parent] ? n.parent : undefined) : C.kids[id]?.[0]?.id;
  if (!to) return view === 'map' || k === 'ArrowUp' || k === 'ArrowDown';
  go(to); if (!open) setView({ drShut: to });
  // A moved selection takes focus with it, so Enter opens the row now selected.
  if (view === 'map') requestAnimationFrame(() => document.querySelector<HTMLElement>(`#grid .lr[data-id="${to}"]`)?.focus({ preventScroll: true }));
  return true;
}

const click = (id: string) => (document.getElementById(id) as HTMLButtonElement | null)?.click();
const onCal = (id?: string) => () => { const s = store.get(); if (!s.v.calendar || inSettings()) return false; if (!id) return true; const b = document.getElementById(id) as HTMLButtonElement | null; return !!b && !b.disabled };
/** The Calendar's keys: Today, previous and next, and the Week, Month and Year tabs. */
export const CAL: Record<string, () => void> = { t: () => click('cal-today'), '[': () => click('cal-prev'), ']': () => click('cal-next'), w: () => showView('week'), m: () => showView('month'), y: () => showView('year') };
export const toggleLines = () => { const v = store.get().v; if (planShown() && v.view === 'map') setLines(!v.linesOn) };
export const toggleTags = () => { const v = store.get().v; if (planShown() && v.view !== 'rel' && v.linesOn) setTags(!v.tagsOn) };

interface Cmd { id: string; name: string; icon: string; key?: string; on: () => boolean; run: () => void }
const hasPlan = () => !!store.get().cur;
/** The open plan is yours to edit: what only changes it isn't offered to a viewer. */
const can = () => hasPlan() && canEdit(store.get());
/** The command palette's actions, by name. Each is offered only where it would do something. */
export const COMMANDS: Cmd[] = [
  { id: 'new-task', name: 'New task', icon: 'plus', key: KEY.newTask, on: () => planShown() && can(), run: newTask },
  { id: 'go-map', name: 'Go to Dependency map', icon: 'map', key: KEY.map, on: hasPlan, run: () => goView('map') },
  { id: 'go-grid', name: 'Go to Grid', icon: 'grid', key: KEY.grid, on: hasPlan, run: () => goView('grid') },
  { id: 'go-gantt', name: 'Go to Gantt', icon: 'gantt', key: KEY.gantt, on: hasPlan, run: () => goView('gantt') },
  { id: 'go-rel', name: 'Go to Releases', icon: 'flag', key: KEY.rel, on: hasPlan, run: () => goView('rel') },
  { id: 'go-board', name: 'Go to Board', icon: 'board', key: KEY.board, on: hasPlan, run: () => goView('board') },
  { id: 'go-backlog', name: 'Go to Backlog', icon: 'rank', key: KEY.backlog, on: hasPlan, run: () => goView('backlog') },
  { id: 'go-story', name: 'Go to Story map', icon: 'storymap', key: KEY.story, on: hasPlan, run: () => goView('story') },
  { id: 'go-metrics', name: 'Go to Metrics', icon: 'chart', key: KEY.metrics, on: hasPlan, run: () => goView('metrics') },
  { id: 'go-cal', name: 'Go to Calendar', icon: 'calendar', key: KEY.cal, on: () => !!document.getElementById('cal-btn'), run: goCalendar },
  { id: 'go-poker', name: 'Go to Scrum poker', icon: 'cards', key: KEY.poker, on: () => !!document.getElementById('pk-btn'), run: goPoker },
  { id: 'go-retros', name: 'Go to Retrospectives', icon: 'note', on: () => !!document.getElementById('rt-btn'), run: goRetros },
  { id: 'go-standup', name: 'Go to Standup', icon: 'coffee', on: () => !!document.getElementById('su-btn'), run: goStandup },
  { id: 'go-health', name: 'Go to Health check', icon: 'status', on: () => !!document.getElementById('hc-btn'), run: goHealth },
  { id: 'go-ideas', name: 'Go to Ideas', icon: 'help', on: () => !!document.getElementById('id-btn'), run: goIdeas },
  { id: 'go-objectives', name: 'Go to Objectives', icon: 'flag', on: () => !!document.getElementById('pio-btn'), run: () => { if (leaveSettings()) showObjectives() } },
  { id: 'go-decisions', name: 'Go to the Decision log', icon: 'scale', on: () => !!document.getElementById('dec-btn'), run: () => { if (leaveSettings()) showDecisions() } },
  { id: 'new-decision', name: 'New decision', icon: 'plus', on: () => can() && !!document.getElementById('dec-btn'), run: () => { if (leaveSettings()) addDecision() } },
  { id: 'go-raid', name: 'Go to Risks & issues', icon: 'alert', on: () => !!document.getElementById('raid-btn'), run: () => { if (leaveSettings()) showRaid() } },
  { id: 'new-raid', name: 'New risk or issue', icon: 'plus', on: () => can() && !!document.getElementById('raid-btn'), run: () => { if (leaveSettings()) addRaid() } },
  { id: 'go-roadmap', name: 'Go to the High-level roadmap', icon: 'gantt', on: () => !!document.getElementById('rm-btn'), run: () => { if (leaveSettings()) showRoadmap() } },
  { id: 'go-report', name: 'Go to the Status report', icon: 'list-checks', on: () => !!document.getElementById('rpt-btn'), run: () => { if (leaveSettings()) showReport() } },
  { id: 'go-news', name: 'Go to What\'s new', icon: 'megaphone', on: () => true, run: () => { if (leaveSettings()) showNews() } },
  { id: 'go-set', name: 'Go to Settings', icon: 'settings', key: KEY.settings, on: () => !inSettings(), run: goSettings },
  { id: 'undo', name: 'Undo', icon: 'undo', key: KEY.undo, on: () => can() && canUndo(), run: undo },
  { id: 'redo', name: 'Redo', icon: 'redo', key: KEY.redo, on: () => can() && canRedo(), run: redo },
  { id: 'open', name: 'Open the selection', icon: 'pencil', key: 'Enter', on: () => !!selItem(), run: openSel },
  { id: 'edit', name: 'Edit the selection', icon: 'panel', key: KEY.edit, on: () => !!selItem(), run: editSel },
  { id: 'link', name: 'Add a link to the selection', icon: 'link', key: KEY.link, on: () => can() && !!selItem(), run: () => { linkSel() } },
  { id: 'del', name: 'Delete the selection', icon: 'trash', key: KEY.del, on: () => can() && !!selItem(), run: delSel },
  { id: 'sel-all', name: 'Select all tasks, milestones and external items', icon: 'check', key: KEY.selAll, on: planShown, run: () => { mselAll() } },
  { id: 'lines', name: 'Dependency lines on or off', icon: 'link', key: KEY.lines, on: () => planShown() && store.get().v.view === 'map', run: toggleLines },
  { id: 'tags', name: 'Link tags on or off', icon: 'link', key: KEY.tags, on: () => planShown() && store.get().v.view !== 'rel' && store.get().v.linesOn, run: toggleTags },
  { id: 'cal-today', name: 'Calendar: today', icon: 'calendar', key: KEY.today, on: onCal('cal-today'), run: CAL.t! },
  { id: 'cal-prev', name: 'Calendar: previous', icon: 'chev-left', key: KEY.prev, on: onCal('cal-prev'), run: CAL['[']! },
  { id: 'cal-next', name: 'Calendar: next', icon: 'chev-right', key: KEY.next, on: onCal('cal-next'), run: CAL[']']! },
  { id: 'cal-week', name: 'Calendar: week', icon: 'calendar', key: KEY.week, on: onCal(), run: CAL.w! },
  { id: 'cal-month', name: 'Calendar: month', icon: 'calendar', key: KEY.month, on: onCal(), run: CAL.m! },
  { id: 'cal-year', name: 'Calendar: year', icon: 'calendar', key: KEY.year, on: onCal(), run: CAL.y! },
  { id: 'keys', name: 'Keyboard shortcuts', icon: 'help', key: KEY.sheet, on: () => true, run: () => keysOpen.set(true) },
];
