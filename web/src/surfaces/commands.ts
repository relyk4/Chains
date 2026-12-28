// What the keyboard shortcuts (Keys.tsx) and the command palette (Find.tsx) run (#256): the same actions as the
// buttons and menus, through the same functions, so permissions and confirmations stay as they are.
import { tasksUnder } from '../model/compute';
import type { View } from '../model/types';
import { addHome, addItem } from '../state/actions';
import { cell } from '../state/cell';
import { go } from '../state/items';
import { onItemPage } from '../state/itemRoute';
import { inSettings, leaveSettings, openSettings } from '../state/route';
import { addDecision } from '../state/decisions';
import { hasPlanPage, showPlanPage, type PlanPage } from '../state/page';
import { showObjectives } from '../state/objectives';
import { showNews } from '../state/news';
import { addRaid } from '../state/raid';
import { KEY } from '../state/shortcuts';
import { showView } from '../state/ooo';
import { sprints } from '../state/sprints';
import { moduleOn, people } from '../state/team';
import { canEdit, canRedo, canUndo, redo, setLines, setTags, setView, store, toast, undo, VIEW_ONLY } from '../state/store';
import { mselAll } from './Bulk';
import { openItem } from './QuickEdit';

/** The item Delete asks about, from the Delete key. */
export const delAsk = cell<string | null>(null);
/** The item search was opened on: the one with focus, the selected one, or the one whose page it is. */
export const findItem = cell<string | null>(null);
/** The shortcuts sheet open (Find.tsx shows it). */
export const keysOpen = cell(false);

export const planShown = () => { const s = store.get(); return !!s.cur && !s.v.calendar && !s.v.poker && !s.v.retro && s.v.tool === null && !s.v.pio && !s.v.decisions && !s.v.raid && !s.v.report && !s.v.roadmap && !s.v.portfolio && !inSettings() && !onItemPage() };

export function goView(view: View) {
  if (!store.get().cur || !leaveSettings()) return;
  const v = store.get().v;
  setView({ view, calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, portfolio: false, relPage: view === 'rel' ? null : v.relPage });
  if (view === 'grid') requestAnimationFrame(() => document.querySelector<HTMLElement>('#gridv .gt')?.focus({ preventScroll: true }));
}
/** One of the open plan's own pages (Decision log, Risks & issues, Status report, High-level roadmap), while it is on. */
export function goPage(p: PlanPage) { if (hasPlanPage(p) && leaveSettings()) showPlanPage(p) }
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
export function editSel(id = selItem()) { if (id) openItem(id, { full: true, key: true }) }
export function openSel(id = selItem()) {
  if (!id) return;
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
export const CAL = { today: () => click('cal-today'), prev: () => click('cal-prev'), next: () => click('cal-next'), week: () => showView('week'), month: () => showView('month'), year: () => showView('year') };
export const toggleLines = () => { const v = store.get().v; if (planShown() && v.view === 'map') setLines(!v.linesOn) };
export const toggleTags = () => { const v = store.get().v; if (planShown() && v.view !== 'rel' && v.linesOn) setTags(!v.tagsOn) };

/** The palette's groups of actions, in order. */
export const CMD_GROUPS = [['sel', 'Selection'], ['new', 'Create'], ['cal', 'Calendar'], ['go', 'Go to'], ['set', 'Settings'], ['view', 'Change'], ['help', 'Help']] as const;
/** words: what else it is found by. */
interface Cmd { id: string; g: (typeof CMD_GROUPS)[number][0]; words?: string; name: string; icon: string; key?: string; on: () => boolean; run: () => void }
const hasPlan = () => !!store.get().cur;
/** The open plan is yours to edit: what only changes it isn't offered to a viewer. */
const can = () => hasPlan() && canEdit(store.get());
/** Opens a panel of the open plan, from whatever page is up. */
const onPlan = (p: Parameters<typeof setView>[0]) => { if (!leaveSettings()) return; goView(store.get().v.view); setView(p) };
const there = (id: string) => () => !!document.getElementById(id);
const CAL_PAGES = [['team', 'Team', 'users'], ['week', 'Week', 'calendar'], ['month', 'Month', 'calendar'], ['year', 'Year', 'calendar'], ['timeoff', 'Time off', 'calendar'], ['cap', 'Capacity', 'chart'], ['work', 'Workload', 'chart']] as const;
/** The Calendar's tabs this person has (Calendar.tsx). */
const calPage = (v: (typeof CAL_PAGES)[number][0]) => people.get()?.me.role !== 'member' || v !== 'timeoff' && (v !== 'cap' || !!sprints.get()?.can_edit);
const signedIn = () => store.get().signin !== null;
/** The Settings page's sections (Settings.tsx), what is in each, and who has it. */
const SECTIONS: [string, string, string, () => boolean][] = [
  ['gen', 'General', 'your name theme dark light single-key shortcuts', () => true],
  ['map', 'Map', 'dependency lines link tags side panel clicking an item quick edit sizes zoom reset', () => true],
  ['plans', 'Plans and storage', 'server backup starter sample plan', () => true],
  ['mod', 'Modules', 'turn on off calendar poker retrospectives', signedIn],
  ['int', 'Integrations', 'jira github gitlab calendar webhook', () => true],
  ['people', 'People & teams', 'roles members activity', signedIn],
  ['tok', 'Access tokens', 'script ai assistant mcp', () => signedIn() && moduleOn(people.get(), 'tokens')],
  ['audit', 'Audit log', 'who changed', () => signedIn() && people.get()?.me.role === 'admin'],
];
/** The command palette's actions, by name. Each is offered only where it would do something. */
export const COMMANDS: Cmd[] = [
  { id: 'new-task', g: 'new', name: 'New task', icon: 'plus', key: KEY.newTask, on: () => planShown() && can(), run: newTask },
  { id: 'new-plan', g: 'new', name: 'New plan', icon: 'plus', on: there('new-plan'), run: () => { press('new-plan') } },
  { id: 'new-import', g: 'new', name: 'Import a plan or a list', words: 'csv excel jira backup file', icon: 'upload', on: there('imp-file'), run: () => { press('imp-file') } },
  { id: 'go-map', g: 'go', name: 'Go to Dependency map', icon: 'map', key: KEY.map, on: hasPlan, run: () => goView('map') },
  { id: 'go-grid', g: 'go', name: 'Go to Grid', icon: 'grid', key: KEY.grid, on: hasPlan, run: () => goView('grid') },
  { id: 'go-gantt', g: 'go', name: 'Go to Gantt', icon: 'gantt', key: KEY.gantt, on: hasPlan, run: () => goView('gantt') },
  { id: 'go-rel', g: 'go', name: 'Go to Releases', icon: 'flag', key: KEY.rel, on: hasPlan, run: () => goView('rel') },
  { id: 'go-board', g: 'go', name: 'Go to Board', icon: 'board', key: KEY.board, on: hasPlan, run: () => goView('board') },
  { id: 'go-backlog', g: 'go', name: 'Go to Backlog', icon: 'rank', key: KEY.backlog, on: hasPlan, run: () => goView('backlog') },
  { id: 'go-story', g: 'go', name: 'Go to Story map', icon: 'storymap', key: KEY.story, on: hasPlan, run: () => goView('story') },
  { id: 'go-metrics', g: 'go', name: 'Go to Metrics', icon: 'chart', key: KEY.metrics, on: hasPlan, run: () => goView('metrics') },
  { id: 'go-cal', g: 'go', name: 'Go to Calendar', icon: 'calendar', key: KEY.cal, on: () => !!document.getElementById('cal-btn'), run: goCalendar },
  { id: 'go-poker', g: 'go', name: 'Go to Scrum poker', icon: 'cards', key: KEY.poker, on: () => !!document.getElementById('pk-btn'), run: goPoker },
  { id: 'go-retros', g: 'go', name: 'Go to Retrospectives', icon: 'note', on: () => !!document.getElementById('rt-btn'), run: goRetros },
  { id: 'go-standup', g: 'go', name: 'Go to Standup', icon: 'coffee', on: () => !!document.getElementById('su-btn'), run: goStandup },
  { id: 'go-health', g: 'go', name: 'Go to Health check', icon: 'status', on: () => !!document.getElementById('hc-btn'), run: goHealth },
  { id: 'go-ideas', g: 'go', name: 'Go to Ideas', icon: 'help', on: () => !!document.getElementById('id-btn'), run: goIdeas },
  { id: 'go-objectives', g: 'go', name: 'Go to Objectives', icon: 'flag', on: () => !!document.getElementById('pio-btn'), run: () => { if (leaveSettings()) showObjectives() } },
  { id: 'go-decisions', g: 'go', name: 'Go to the Decision log', icon: 'scale', key: KEY.decisions, on: () => hasPlanPage('decisions'), run: () => goPage('decisions') },
  { id: 'new-decision', g: 'new', name: 'New decision', icon: 'plus', on: () => can() && hasPlanPage('decisions'), run: () => { if (leaveSettings()) addDecision() } },
  { id: 'go-raid', g: 'go', name: 'Go to Risks & issues', icon: 'alert', key: KEY.raid, on: () => hasPlanPage('raid'), run: () => goPage('raid') },
  { id: 'new-raid', g: 'new', name: 'New risk or issue', icon: 'plus', on: () => can() && hasPlanPage('raid'), run: () => { if (leaveSettings()) addRaid() } },
  { id: 'go-roadmap', g: 'go', name: 'Go to the High-level roadmap', icon: 'signpost', key: KEY.roadmap, on: () => hasPlanPage('roadmap'), run: () => goPage('roadmap') },
  { id: 'go-report', g: 'go', name: 'Go to the Status report', icon: 'list-checks', key: KEY.report, on: () => hasPlanPage('report'), run: () => goPage('report') },
  { id: 'go-portfolio', g: 'go', name: 'Go to Portfolio', icon: 'gantt', on: there('pf-btn'), run: () => { press('pf-btn') } },
  { id: 'go-dashboard', g: 'go', name: 'Go to Dashboard', icon: 'chart', on: there('db-btn'), run: () => { press('db-btn') } },
  ...CAL_PAGES.map(([v, l, icon]): Cmd => ({ id: 'go-cal-' + v, g: 'go', name: `Go to Calendar: ${l}`, icon, on: () => !!document.getElementById('cal-btn') && calPage(v), run: () => { goCalendar(); showView(v) } })),
  { id: 'go-inbox', g: 'go', name: 'Go to Inbox', icon: 'bell', on: there('inbox-btn'), run: () => { press('inbox-btn') } },
  { id: 'go-hist', g: 'go', name: 'Go to History', words: 'versions change log', icon: 'history', on: () => !!store.get().cur, run: () => onPlan({ histOpen: true, sel: null, selRel: null, calOpen: false }) },
  { id: 'go-news', g: 'go', name: 'Go to What\'s new', icon: 'megaphone', on: () => true, run: () => { if (leaveSettings()) showNews() } },
  { id: 'go-set', g: 'go', name: 'Go to Settings', icon: 'settings', key: KEY.settings, on: () => !inSettings(), run: goSettings },
  { id: 'set-plan', g: 'set', name: 'Plan settings', words: 'status date item ids ticket link address team scoring rules statuses fields step widths task box owner out live sync', icon: 'settings', on: hasPlan,
    run: () => onPlan({ calOpen: true, sel: null, selRel: null, histOpen: false }) },
  ...SECTIONS.map(([k, l, words, on]): Cmd => ({ id: 'set-' + k, g: 'set', name: `Settings: ${l}`, words, icon: 'settings', on, run: () => openSettings(k) })),
  { id: 'undo', g: 'view', name: 'Undo', icon: 'undo', key: KEY.undo, on: () => can() && canUndo(), run: undo },
  { id: 'redo', g: 'view', name: 'Redo', icon: 'redo', key: KEY.redo, on: () => can() && canRedo(), run: redo },
  { id: 'sel-all', g: 'view', name: 'Select all tasks, milestones and external items', icon: 'check', key: KEY.selAll, on: planShown, run: () => { mselAll() } },
  { id: 'lines', g: 'view', name: 'Dependency lines on or off', icon: 'link', key: KEY.lines, on: () => planShown() && store.get().v.view === 'map', run: toggleLines },
  { id: 'tags', g: 'view', name: 'Link tags on or off', icon: 'link', key: KEY.tags, on: () => planShown() && store.get().v.view !== 'rel' && store.get().v.linesOn, run: toggleTags },
  { id: 'cal-today', g: 'cal', name: 'Calendar: today', icon: 'calendar', key: KEY.today, on: onCal('cal-today'), run: CAL.today },
  { id: 'cal-prev', g: 'cal', name: 'Calendar: previous', icon: 'chev-left', key: KEY.prev, on: onCal('cal-prev'), run: CAL.prev },
  { id: 'cal-next', g: 'cal', name: 'Calendar: next', icon: 'chev-right', key: KEY.next, on: onCal('cal-next'), run: CAL.next },
  { id: 'cal-week', g: 'cal', name: 'Calendar: week', icon: 'calendar', key: KEY.week, on: onCal(), run: CAL.week },
  { id: 'cal-month', g: 'cal', name: 'Calendar: month', icon: 'calendar', key: KEY.month, on: onCal(), run: CAL.month },
  { id: 'cal-year', g: 'cal', name: 'Calendar: year', icon: 'calendar', key: KEY.year, on: onCal(), run: CAL.year },
  { id: 'keys', g: 'help', name: 'Keyboard shortcuts', icon: 'help', key: KEY.sheet, on: () => true, run: () => keysOpen.set(true) },
];
