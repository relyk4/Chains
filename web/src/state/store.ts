// The one store: the plan S, computed C, the open plan, the plan list, saving, and every piece of view state.
// Components read it through the hooks in hooks.ts and change it only through the actions here:
// - mutate(fn): every plan edit (AGENTS.md rule 5). Takes an Undo snapshot, recomputes, autosaves.
// - beginEdit() + soft(fn): typing in a field. One Undo snapshot per field visit, a debounced recompute and save.
// - setView(patch): view-only state (selection, filters, zoom…). Never saved with the plan, never in Undo.
// Saving: PUT with base_rev, 409 opens the conflict dialog and holds autosave; the server keeps view-only saves without
// a new rev and writes the field-level change log (docs/ARCHITECTURE.md, Saving).
import { blank, norm } from '../model/core';
import { addrPlan } from '../model/addr';
import { itemAddr } from '../model/itemAddr';
import { starter } from '../model/starter';
import { FST, inTop, planCalc, viewCalc } from '../model/compute';
import { ownerOutTips, type OwnerOutData } from '../model/ownerout';
import { NAMELESS, pulledSay } from '../model/pulledSay';
import { planDelta, type Delta } from '../model/conflict';
import { stacked, type ToastAct, type ToastMsg } from '../model/toastStack';
import { putBackSay, takeLocked, withoutLocked } from '../model/putBack';
import type { Computed, Flt, Plan, ViewCtx, Who } from '../model/types';
import { api, ApiError, db, setDemoId, setLocal, setSignin, user, type DemoPerson, type PlanDoc, type PlanLevel, type PlanMeta, type XrefInfo } from './api';
import { applyTheme, K, LS, person, SS, type Theme } from './prefs';
import { KEY } from './shortcuts';
import { VIEW_KEYS } from '../../../shared/plan';
import { dayAt, monDay } from '../../../shared/dates';
import { lockedChange, lockedChanges, lockedSay } from '../../../shared/locks';

type Timer = ReturnType<typeof setTimeout> | undefined;

/** A team page that fills the main area instead of the plan (#386 Standup, #405 Health check, #390 Ideas). */
export type TeamTool = 'standup' | 'health' | 'ideas' | 'dashboard' | 'news';
export interface ViewState extends ViewCtx {
  /** The map's Rows switch: Priority instead of Breakdown (#73). Per viewer and plan. */
  prioRows: boolean;
  /** The Gantt's collapsed objective and feature ids and section keys (#244), apart from the map's. Per viewer and plan. */
  gCol: string[];
  /** The item `sel` shows in quick edit instead of the drawer (surfaces/QuickEdit.tsx); quick edit only while it equals sel. */
  qe: string | null;
  /** Quick edit dragged out of the way: its top left in the window, held until it closes (#179). */
  qePos: { x: number; y: number } | null;
  /** Quick edit collapsed to its header (#179); cleared when it closes. */
  qeMin: boolean;
  /** The drawer was closed with Escape while sel stays selected: equal to sel then. A second Escape clears sel. */
  drShut: string | null;
  /** The item opened in the full drawer on the Backlog, where others open docked beside the list (#743): equal to sel then. */
  drFull: string | null;
  /** Items picked with Shift+click or Ctrl/Cmd+A for the bulk bar (surfaces/Bulk.tsx), in the order picked. Never saved. */
  msel: string[];
  critOn: boolean; linesOn: boolean; tagsOn: boolean;
  /** Plan settings open in the drawer; History panel open. */
  calOpen: boolean; histOpen: boolean;
  /** The summary's "need attention" list open on phones. */
  /** Map zoom, 0.5 to 2 (planner.mapzoom). */
  mapZ: number;
  /** Full screen map (#app.fullmap); the rail shown over the page on phones (#app.railopen). */
  full: boolean; railOpen: boolean;
  /** Quick find open (Ctrl/Cmd+K, /, View > Find an item). */
  findOpen: boolean;
  /** The Import dialog open (rail > Import). */
  importOpen: boolean;
  /** The Calendar fills the main area instead of the plan (#103); picking a plan switches back. Behind a sign-in only. */
  calendar: boolean;
  /** Scrum poker fills the main area instead (#157), like the Calendar; picking a plan switches back. */
  poker: boolean;
  /** Retrospectives (#329) fill the main area the same way. */
  retro: boolean;
  /** A team tool (#386 Standup) fills the main area the same way; null: none. */
  tool: TeamTool | null;
  /** The open plan's Decision log fills the main area instead (#330), with selDec in its details panel. */
  decisions: boolean; selDec: string | null;
  /** The open plan's Risks & issues log, the same way (#328), with selRaid in its details panel. */
  raid: boolean; selRaid: string | null;
  /** The open plan's Status report (#332), the same way, showing the saved report selRep (null: the one being written). */
  report: boolean; selRep: number | null;
  /** The open plan's High-level roadmap (#397), the same way. */
  roadmap: boolean;
  /** The Objectives page (#357), the same way; its team and period are objPick (state/objectives.ts). Behind a sign-in only. */
  pio: boolean;
  /** The Portfolio page (#379): several plans on one timeline, read only. Every way back to the plan clears it. */
  portfolio: boolean;
  /** The Board's sprint pick (#374): a sprint's name, ALL or NO_SPRINT (model/board.ts); null: the current sprint. */
  bdSprint: string | null;
}
interface Cur { id: string; rev: number; name: string; archived?: boolean; updated?: number; my?: PlanLevel; manage?: boolean; locks?: string[]; owner?: boolean; team?: number | null;
  /** Set when the plan is a scenario (#409): the live plan's id. */
  scenario?: { of: string };
  /** The open plan's links into other plans (#380), by external item id, as the server read them. */
  xrefs?: Record<string, XrefInfo> }
/** retry: not saved, and the page tries again by itself (#618). */
export interface SaveLine { text: string; cls: '' | 'saving' | 'pend' | 'ok' | 'err' | 'conflict'; tip: string; retry?: true }
export interface AppState {
  /** S and C together, replaced on every commit so hooks see a new object. S itself is edited in place by mutate(). */
  plan: { S: Plan; C: Computed; oo: ReadonlyMap<string, string> };
  v: ViewState;
  /** GET /api/ooo/out (#200), null without a sign-in or the Calendar; plan.oo is the open plan's tasks it flags. */
  ownerOut: OwnerOutData | null;
  /** People & teams for the team and My work filters (#333), null without a sign-in. */
  who: Who | null;
  cur: Cur | null;
  plans: PlanMeta[]; archList: PlanMeta[]; showArch: boolean;
  /** up: whether the server answered the last request (#686): a failed save or check marks it down, any answer up.
   * ver: '' until /api/health answers; the server's version after. */
  server: { up: boolean; ver: string };
  /** The plans could not be loaded at start (#686): the server's reason, or '' when it can't be reached; said in place of
   * a plan while the page tries again. null once they loaded. */
  bootErr: string | null;
  /** Start-up hasn't opened a plan yet (#639): the page shows that it is loading, with nothing to edit. */
  loading: boolean;
  /** Behind a sign-in, this person has no plan to open (#770): the page says so in place of a plan and makes none,
   * since a plan made for them would be in everyone's list. Until a plan opens. */
  noPlans: boolean;
  /** The sign-in proxy's name for this browser (store.js db.signin/who), or null without one. */
  signin: string | null;
  /** Built-in sign-in (--local-accounts, #395): how this browser is signed in, or null without it. */
  localVia: 'local' | 'proxy' | null;
  /** Built-in sign-in needs a form before the app: first-run setup, sign in, or changing a temporary password. */
  gate: 'setup' | 'signin' | 'change' | null;
  /** --sign-out-url: where Sign out goes, or null when the server has none. */
  signOut: string | null;
  /** Demo sign-in (--demo-users): the sample people and the chosen one's id; null without it. */
  demo: { people: DemoPerson[]; id: string } | null;
  /** Bumped when someone else's version loaded and changed the plan's Live sync link. */
  pulled: number;
  save: SaveLine;
  /** Set while a 409 waits on the conflict dialog: its message. */
  conflict: string | null;
  /** The conflict dialog's comparison (#690): what the saved copy and this page each changed since this page's last
   * save or load, null while it loads; err when their copy couldn't be loaded. */
  clashDelta: { by: string; theirs: Delta[]; mine: Delta[] } | { err: string } | null;
  /** The messages on screen, oldest first; past TOASTS_MAX they wait for a place. */
  toasts: readonly ToastMsg[];
  me: string; theme: Theme;
  /** Whether the sample note was dismissed for the open plan. */
  noteX: boolean;
}

const initView = (): ViewState => ({
  sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'map', relHide: null, relPage: null,
  prioRows: false, gCol: [], bdSprint: null, qe: null, qePos: null, qeMin: false, drShut: null, drFull: null, msel: [], critOn: false, linesOn: LS.get(K.lines) !== '0', tagsOn: LS.get(K.tags) === '1',
  calOpen: false, histOpen: false, mapZ: zClamp(parseFloat(LS.get(K.mapzoom) || '')), full: false, railOpen: false, findOpen: false, importOpen: false, calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, selDec: null, raid: false, report: false, selRep: null, roadmap: false, selRaid: null, portfolio: false,
});
export const ZMIN = .5, ZMAX = 2, ZSTEPS = [.5, .67, .75, .8, .9, 1, 1.1, 1.25, 1.5, 1.75, 2];
export const zClamp = (v: number) => Number.isFinite(v) ? Math.min(ZMAX, Math.max(ZMIN, v)) : 1;

/** C and the corrected view. With `keep` (the current plan), the plan didn't change: C's plan part and the owner-out
 * tips are reused. With `same` too, S didn't change at all (setView), so `keep` itself stays while the filter's and
 * "Hide the rest"'s sets come out the same, and views memoized on the plan don't redraw. editView changes S's view
 * fields, which the views draw, so it always gets a new plan object. */
function computeAll(S: Plan, v: ViewState, d: OwnerOutData | null = state.ownerOut, keep?: AppState['plan'], same = false, w: Who | null = state.who) {
  const oo = keep ? keep.oo : ownerOutTips(S, d), R = viewCalc(S, keep ? keep.C : planCalc(S), { ...v, oo, ooOn: !!d?.on && S.ownerOut !== false, who: w });
  const reuse = keep && same && setEq(R.C.fs, keep.C.fs) && setEq(R.C.hr, keep.C.hr);
  return { plan: reuse ? keep : { S, C: R.C, oo }, v: { ...v, sel: R.sel, selRel: R.selRel, relPage: R.relPage, relHide: R.relHide } };
}
/** Whether the filter leaves item id out by itself: the open item always shows, but only while it is open. */
export function filterHides(id: string): boolean {
  if (!state.plan.C.fs) return false;
  const { C: { fs } } = computeAll(state.plan.S, { ...state.v, sel: null, selRel: null }, state.ownerOut, state.plan).plan;
  return !!fs && !fs.has(id);
}
const setEq = (a: ReadonlySet<string> | null, b: ReadonlySet<string> | null) => a === b || !!a && !!b && a.size === b.size && [...a].every(x => b.has(x));

// ------------------------------------------------------------------ the store
let state: AppState;
const subs = new Set<() => void>();
function emit() { for (const f of subs) f() }
function set(p: Partial<AppState>) { state = { ...state, ...p }; emit() }
export const store = {
  get: () => state,
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } },
};
{
  const S = blank(), v = initView();
  state = { ...computeAll(S, v, null, undefined, false, null), ownerOut: null, who: null, cur: null, plans: [], archList: [], showArch: false, server: { up: false, ver: '' }, bootErr: null, loading: true, noPlans: false, signin: null, localVia: null, gate: null, signOut: null, demo: null, pulled: 0, save: { text: '', cls: '', tip: '' }, conflict: null, clashDelta: null, toasts: [], me: LS.get(K.user) || '', theme: applyTheme(LS.get(K.theme)), noteX: false };
}
/** Recompute C from S and the view, then publish. view: only view state changed (setView, editView), so the plan part
 * of C is reused; savePlan says whether S may hold anything new to save. */
function commit(S: Plan = state.plan.S, v: ViewState = state.v, view?: { savePlan: boolean }) {
  const was = S.view;
  S.view = v.view;
  let nv = v;
  if (nv.sel || nv.selRel) nv = { ...nv, calOpen: false };
  if (nv.drShut && nv.drShut !== nv.sel) nv = { ...nv, drShut: null };
  if (nv.drFull && nv.drFull !== nv.sel) nv = { ...nv, drFull: null };
  // The drawer and History share the right edge; an item in quick edit (qe === sel) leaves History open.
  if ((nv.sel && nv.qe !== nv.sel && nv.drShut !== nv.sel || nv.selRel || nv.calOpen) && nv.histOpen) nv = { ...nv, histOpen: false };
  // Quick edit's position and collapse last while it shows the same item: the next one opens placed and expanded.
  if ((nv.qePos || nv.qeMin) && (nv.qe !== state.v.qe || nv.qe !== nv.sel)) nv = { ...nv, qePos: null, qeMin: false };
  set(computeAll(S, nv, state.ownerOut, view && state.plan, view && !view.savePlan));
  if (!view) save(); else if (view.savePlan || was !== S.view) save(true);
}

// ------------------------------------------------------------------ edits
// Undo's steps, oldest first, and Redo's (#571): what Undo took back, until the next edit.
// histSaved: how many of hist's steps came before the last save, so a refused save knows each edit since (#829).
// histSending: the same for the save in flight. Both follow hist as its oldest steps drop off and Undo takes some back.
let hist: string[] = [], fut: string[] = [], histSaved = 0, histSending = 0;
function histPush(snap: string) {
  hist.push(snap); fut = [];
  while (hist.length > 80) { hist.shift(); histSaved = Math.max(0, histSaved - 1); histSending = Math.max(0, histSending - 1) }
}
/** How often the steps were dropped, since the plan was loaded again. */
let histGen = 0;
function histClear() { hist = []; fut = []; histSaved = 0; histSending = 0; histGen++ }
/** Whether this page may change the open plan: everything but a viewer (#375). Every edit control reads it through
 * useCanEdit(); mutate() and soft() refuse without it, so a control missed still can't change the plan. */
export const canEdit = (s: AppState) => s.cur?.my !== 'view';
export const VIEW_ONLY = 'You can only view this plan. Ask one of its managers for edit access.';
/** Follow-on edits a change implies (#413), in the same Undo step: f reads the plan before each mutate() and returns
 * what to run on it after, so it acts only on what this edit changed. */
type AfterEdit = (before: Plan) => (after: Plan) => void;
const afterEdits: AfterEdit[] = [];
export const afterEdit = (f: AfterEdit) => { afterEdits.push(f) };
/** Field locks (#421) that bind this page: an editor's, not a manager's. */
const locksOn = (s: AppState) => s.cur?.my === 'edit' && s.cur.locks?.length ? s.cur.locks : null;
/** After an edit: when it changed a locked field group, puts the plan back as it was (before) and says why. C is worked
 * out again from the plan put back (#626): the views read and edit items through C, so a C left on the edited items
 * would keep showing the refused value and take the next edit into a plan no longer on screen. */
function refused(before: string, locks: readonly string[] | null): boolean {
  const n = locks && lockedChange(JSON.parse(before), state.plan.S, locks);
  if (!n) return false;
  commit(JSON.parse(before) as Plan); toast(lockedSay(n) + '.');
  return true;
}
/** Every plan edit. fn edits S in place; its return value is passed back, or undefined when the plan is view only or the
 * edit (with what follows from it) touches a field locked for this person (#421). */
export function mutate<T>(fn: (S: Plan, C: Computed) => T): T | undefined {
  if (!canEdit(state)) { toast(VIEW_ONLY); return undefined }
  const S = state.plan.S, before = JSON.stringify(S), locks = locksOn(state);
  const then = afterEdits.map(f => f(S));
  const r = fn(S, state.plan.C);
  for (const f of then) f(S);
  if (refused(before, locks)) return undefined;
  histPush(before);
  S.sample = false;
  commit(S);
  return r;
}
/** What mutate(fn) would do, on a copy: fn's result, and why the edit would be refused (null: it wouldn't). For an action
 * that changes something else first. */
export function rehearse<T>(fn: (S: Plan, C: Computed) => T): { r: T; no: string | null } {
  const before = JSON.stringify(state.plan.S), S = JSON.parse(before) as Plan, r = fn(S, state.plan.C);
  if (JSON.stringify(S) === before) return { r, no: null };
  const locks = locksOn(state), n = locks && lockedChange(state.plan.S, S, locks);
  return { r, no: !canEdit(state) ? VIEW_ONLY : n ? lockedSay(n) + '.' : null };
}
let stepping = () => {};
/** What to do before Undo or Redo changes the plan: a drag under way would land on another plan than it left. */
export const beforeStep = (f: () => void) => { stepping = f };
export function undo() {
  stepping();
  const h = hist.at(-1); if (!h || stepLocked(h)) return;
  hist.pop(); histSaved = Math.min(histSaved, hist.length); histSending = Math.min(histSending, hist.length); fut.push(JSON.stringify(state.plan.S)); commit(JSON.parse(h) as Plan); pend &&= h;
}
/** Whether going to this step of Undo or Redo would change a field locked since (#829); says so. */
function stepLocked(snap: string): boolean {
  const locks = locksOn(state), n = locks && lockedChange(state.plan.S, JSON.parse(snap), locks);
  if (n) toast(lockedSay(n) + '.');
  return !!n;
}
/** For the Undo in a message about the edit just made: takes that edit back while it is still the newest, else says that
 * `what` it did stays. */
export function undoThis(what: string): () => void {
  const h = hist.at(-1), gen = histGen;
  return onThisPlan(() => { 
    if (h !== undefined && hist.at(-1) === h) { undo(); return }
    toast(gen !== histGen ? `The plan was loaded again since, so this stays: ${what}. History has the versions before it.`
      : h !== undefined && hist.includes(h) ? `You changed something else since, so this stays: ${what}. ${KEY.undo} still undoes both, the newest first.`
      : `That is already undone: ${what}.`);
  });
}
export const canUndo = () => hist.length > 0;
/** Puts back the edit Undo last took away; a new edit ends what can be redone. */
export function redo() { stepping(); const f = fut.at(-1); if (!f || stepLocked(f)) return; fut.pop(); hist.push(JSON.stringify(state.plan.S)); commit(JSON.parse(f) as Plan); pend &&= f }
export const canRedo = () => fut.length > 0;

// Typing: beginEdit() on a field's focus remembers the plan; the first soft() edit pushes it to Undo, so one visit to a
// field is one Undo step. soft() publishes S at once (the field shows what was typed, with the last C, which is safe
// because typing changes values, never structure) and recomputes after a pause, as editor.js soft() did.
// Undo and Redo with the field still focused move the remembered plan too.
let pend: string | null = null, softT: Timer;
export function beginEdit() { pend = JSON.stringify(state.plan.S) }
export function soft(fn: (S: Plan) => void) {
  if (!canEdit(state)) { toast(VIEW_ONLY); return }
  const locks = locksOn(state), before = locks ? JSON.stringify(state.plan.S) : '';
  const S = state.plan.S; fn(S);
  if (refused(before, locks)) return;
  if (pend) { histPush(pend); pend = null }
  S.sample = false;
  set({ plan: { ...state.plan, S } });
  clearTimeout(softT); softT = setTimeout(() => commit(), 180);
}

/** Plan fields that are view state (VIEW_KEYS in shared/plan.ts, each item's collapsed): saved, but not in Undo, and the
 * server keeps such a save without a new rev, so browsing never causes conflicts. */
export function editView(fn: (S: Plan, C: Computed) => void) { fn(state.plan.S, state.plan.C); commit(state.plan.S, state.v, { savePlan: true }) }
/** Runs f each time a page comes on, however it was reached (its button, its address, Back): what starts its loading
 * hangs on this, not on the button. */
export function whenShown(is: (v: ViewState) => boolean, f: () => void) {
  let was = false;
  store.subscribe(() => { const now = is(state.v); if (now === was) return; was = now; if (now) f() });
}
/** What says where the person is: a page, a tab, or what is open on it. */
const PLACE = ['view', 'relPage', 'calendar', 'poker', 'retro', 'tool', 'pio', 'decisions', 'selDec', 'raid', 'selRaid', 'report', 'selRep', 'roadmap', 'portfolio'] as const;
// Each move to another place has a number, so a plan still loading when the person moves again never lands (#649).
let move = 0;
export const newMove = () => ++move;
/** The latest move's number. */
export const lastMove = () => move;
/** View-only state. Never in Undo; saved with the plan only where S keeps it (S.view). */
export function setView(p: Partial<ViewState>) {
  if (state.cur && !state.loading && PLACE.some(k => k in p && p[k] !== state.v[k])) newMove();
  commit(state.plan.S, { ...state.v, ...p, ...('sel' in p && !('qe' in p) ? { qe: null } : {}) }, { savePlan: false })
  // Highlighting a release on the Gantt opens the Gantt rows holding its tasks and what they wait on (#244): one picked
  // there, or one still picked as the Gantt opens (a release is picked on its own tab or the map, #1067).
  const rid = state.v.view === 'gantt' && (p.selRel || p.view === 'gantt') ? state.v.selRel : null, x = rid ? state.plan.C.rel.find(x => x.r.id === rid) : undefined;
  if (x) gReveal([...x.ids, ...x.need, ...x.up]);
}

// ------------------------------------------------------------------ toasts
// How long a message stays, and one with a button, so it can be reached; ui/Toasts.tsx draws and times them.
export const TOAST_MS = 4200, TOAST_ACT_MS = 8000;
let toastN = 0;
function addToast(m: Omit<ToastMsg, 'n'>) { set({ toasts: stacked(state.toasts, { ...m, n: ++toastN }) }) }
/** Show a message; with `act`, a button too. */
export function toast(msg: string, act?: ToastAct) { addToast({ msg, act }) }
/** Say that something failed. */
toast.err = (msg: string) => addToast({ msg, err: true });
export const newestToast = (xs: readonly ToastMsg[]) => xs.reduce<ToastMsg | undefined>((a, b) => (a && a.n > b.n ? a : b), undefined);
export function toastShut(n: number) { set({ toasts: state.toasts.filter(t => t.n !== n) }) }
/** Takes back the plain message (a cancelled drag's, which it was updating). */
export function toastClear() { if (state.toasts.some(t => !t.act && !t.err)) set({ toasts: state.toasts.filter(t => t.act || t.err) }) }
/** For a change that throws why it failed: that goes in a toast; true when it went through. */
export const orToast = (p: Promise<unknown>): Promise<boolean> => p.then(() => true, (e: Error) => { toast.err(e.message); return false });
/** run, only while the plan open now is still open: for a toast's Undo, which must never land in another plan. */
export function onThisPlan(run: () => void): () => void { const id = state.cur?.id; return () => { if (state.cur && state.cur.id === id) run() } }

// ------------------------------------------------------------------ preferences
export function setTheme(t: string) { const v = applyTheme(t); LS.set(K.theme, v); set({ theme: v }) }
/** Your name as typed (both name fields stay in step); saveMe() stores it when the field commits. */
export function typeMe(me: string) { if (state.signin === null) set({ me }) }
export function saveMe() { if (state.signin !== null) return; LS.set(K.user, state.me.trim()); toast('Name saved. Your next changes will show it in History.') }
export function setLines(on: boolean) { LS.set(K.lines, on ? '1' : '0'); setView({ linesOn: on }) }
export function setTags(on: boolean) { LS.set(K.tags, on ? '1' : ''); setView({ tagsOn: on }) }
/** New owner-out data (#200): flags and the filter follow, with nothing saved. */
export function setOwnerOut(d: OwnerOutData | null) { set({ ownerOut: d, ...computeAll(state.plan.S, state.v, d) }) }
/** New People & teams lists (#333): the team and My work filters follow, with nothing saved. */
export function setWho(w: Who | null) { set({ who: w, ...computeAll(state.plan.S, state.v, state.ownerOut, state.plan, false, w) }) }
/** Shows or hides the tasks in one state; picking states by hand ends the Blocked and waiting pick. */
export function setHide(k: string, show: boolean) {
  const flt = { ...state.v.flt }, h = new Set(flt.hide);
  delete flt.stuck;
  if (show) h.delete(k); else h.add(k);
  setFlt({ ...flt, hide: FST.map(f => f[0]).filter(x => h.has(x)) });
}
/** The filter's Show all: every part off, Close up empty steps kept. */
export function clearFlt() { setFlt({ hide: [], compact: state.v.flt.compact }) }
export function setFlt(flt: Flt) { if (state.cur) LS.set(K.flt(state.cur.id), JSON.stringify(flt)); setView({ flt }) }
export function setGCol(gCol: string[]) { if (state.cur) LS.set(K.gcol(state.cur.id), JSON.stringify(gCol)); setView({ gCol }) }
/** Expands in the Gantt only what hides these items there: their objectives and features, and a top section. */
export function gReveal(ids: string[]) {
  const { C } = state.plan, drop = new Set<string>();
  for (const id of ids) { const n = C.map[id]; if (!n) continue; if (inTop(n) && (n.type === 'ms' || n.type === 'ext')) drop.add(n.type === 'ms' ? '__ms' : '__ext'); for (let q = C.map[n.parent!]; q; q = C.map[q.parent!]) drop.add(q.id) }
  const g = state.v.gCol.filter(x => !drop.has(x)); if (g.length !== state.v.gCol.length) setGCol(g);
}
function gColLoad(id: string): string[] {
  let v: unknown = null; try { v = JSON.parse(LS.get(K.gcol(id)) || '[]') } catch { /* corrupt: all expanded */ }
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
export function setPrioRows(on: boolean) { if (state.cur) LS.set(K.rows(state.cur.id), on ? 'prio' : 'tree'); setView({ prioRows: on }) }
export function dismissNote() { if (state.cur) LS.set(K.notex(state.cur.id), '1'); set({ noteX: true }) }
const strs = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const nums = (v: unknown) => Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : [];
function fltLoad(id: string, S: Plan): Flt {
  let v: Partial<Flt> | null = null; try { v = JSON.parse(LS.get(K.flt(id)) || 'null') as Partial<Flt> | null } catch { /* corrupt: defaults */ }
  const rels = strs(v?.rels).filter(x => !x || S.releases.some(r => r.id === x)), feats = strs(v?.feats).filter(x => S.items.some(i => i.id === x));
  return { hide: Array.isArray(v?.hide) ? FST.map(f => f[0]).filter(k => v.hide!.includes(k)) : [], compact: !(v && v.compact === false), ...(v?.stuck === true ? { stuck: true } : {}), ...(v?.owner === true ? { owner: true } : {}),
    ...strs(v?.owners).length ? { owners: strs(v?.owners) } : {}, ...nums(v?.teams).length ? { teams: nums(v?.teams) } : {}, ...strs(v?.labels).length ? { labels: strs(v?.labels) } : {}, ...strs(v?.sts).filter(x => S.statuses?.some(s => s.id === x)).length ? { sts: strs(v?.sts).filter(x => S.statuses?.some(s => s.id === x)) } : {}, ...typeof v?.q === 'string' && v.q.trim() ? { q: v.q.slice(0, 200) } : {},
    ...v?.mine === true || typeof v?.mine === 'string' && v.mine.trim() ? { mine: v.mine } : {}, ...strs(v?.sprints).length ? { sprints: strs(v?.sprints) } : {}, ...rels.length ? { rels } : {}, ...feats.length ? { feats } : {} };
}

// ------------------------------------------------------------------ saving (store.js save/flush/saveNow)
export const tmFmt = (ts: number) => new Date(ts * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const mdFmt = (ts: number) => monDay(dayAt(ts));
export const dtFmt = (ts: number) => mdFmt(ts) + ', ' + tmFmt(ts);
export const ago = (ts: number) => { const s = Date.now() / 1000 - ts; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : mdFmt(ts) };
const setSave = (text: string, cls: SaveLine['cls'] = '', tip = '') => set({ save: { text, cls, tip } });
/** Whether a request failed because the server can't be reached, as opposed to the server refusing it. */
const unreachable = (e: unknown) => e instanceof ApiError && e.status === 0;
/** The server answered (or not): the account menu's line and Settings follow (#686). */
const reach = (up: boolean) => { if (state.server.up !== up) set({ server: { ...state.server, up } }) };

let lastSaved = '', saveT: Timer, savingP: Promise<void> | null = null, conflicted = false, goneId: string | null = null;
/** Schedules a save when S changed since the last one. view: only view fields changed, so the compare, a whole-plan
 * stringify, waits for flush(), which runs once for a burst of changes. */
function save(view = false) {
  // A viewer's page never saves, not even view state: the server would refuse it (#375).
  const cur = state.cur; if (!cur || conflicted || goneId === cur.id || !canEdit(state)) return;
  const S = state.plan.S;
  if (!view && JSON.stringify(S) === lastSaved) return;
  setSave('Unsaved changes', 'pend'); clearTimeout(saveT); saveT = setTimeout(flush, 900);
  if (view) return;
  const p = state.plans.find(p => p.id === cur.id); if (p && p.name !== S.title) set({ plans: state.plans.map(x => x === p ? { ...p, name: S.title } : x) });
}
/** Resolves once S is saved (or the save failed): waits for a save in flight, then saves what changed since. After a save
 * that put edits back for a lock (#829), what is left is saved too, before it resolves. */
export async function flush(force?: boolean) {
  clearTimeout(saveT);
  while (savingP) await savingP;
  const cur = state.cur;
  if (!cur || (conflicted && force !== true) || unsavable()) return;
  const s = JSON.stringify(state.plan.S); if (s === lastSaved && force !== true) { if (state.save.cls === 'pend') set({ save: savedSay({ ...cur, updated: cur.updated ?? 0, updated_by: state.plans.find(p => p.id === cur.id)?.updated_by }) }); return }
  conflicted = false; set({ conflict: null });
  let left = false;
  savingP = saveNow(s, force === true).then(r => { left = r });
  try { await savingP } finally { savingP = null }
  // Keep mine still saves over theirs, or the conflict dialog would open again; with nothing left to keep, theirs loads.
  if (left) await (force === true && !edited() ? poll() : flush(force));
}
/** The open plan can no longer be saved to: deleted, their access taken away, or view only now. */
const unsavable = () => !state.cur || goneId === state.cur.id || !canEdit(state);
/** The open plan is gone with edits unsaved: it stays on screen, so they can be exported. */
function setGone(id: string) {
  goneId = id; clearTimeout(saveT);
  setSave('Not saved: this plan was deleted, or you no longer have access', 'err');
  toast.err('This plan was deleted, or you no longer have access. Use Export, beside Import, to keep your changes.');
}
/** Saves s. true: edits were put back for a lock, so what is left is still to be saved. */
async function saveNow(s: string, force: boolean): Promise<boolean> {
  setSave('Saving…', 'saving'); const id = state.cur!.id; let again = true; histSending = hist.length;
  try {
    const r = await db.save(id, JSON.parse(s) as Plan, state.cur!.rev, force), ts = r.updated || Date.now() / 1000;
    reach(true);
    let plans = state.plans.map(p => p.id === id ? { ...p, updated: ts, updated_by: user() } : p);
    if (state.cur && state.cur.id === id) {
      lastSaved = s; histSaved = histSending; plans = plans.map(p => p.id === id ? { ...p, name: state.plan.S.title } : p);
      // A save with nothing new gets back the time of the last real change, which may be another day.
      const when = new Date(ts * 1000).toDateString() === new Date().toDateString() ? tmFmt(ts) : dtFmt(ts);
      set({ cur: { ...state.cur, rev: r.rev, updated: ts }, conflict: null, save: { text: 'Saved ' + when, cls: 'ok', tip: 'Saved ' + dtFmt(ts) } });
    }
    set({ plans: plans.sort((a, b) => b.updated - a.updated) });
  } catch (err) {
    again = false; reach(!unreachable(err)); if (!state.cur || state.cur.id !== id) return false;
    const e = err as ApiError;
    // Only view state was unsaved (a tab, a collapsed row): load their version, which keeps this page's view, not the dialog.
    if (e.status === 409) { if (!edited()) setTimeout(poll); else if (!conflicted) { conflicted = true; conflict(e.body) } }
    else if (e.status === 404) setGone(id);
    else if (!e.status || e.status >= 500) { set({ save: { text: 'Not saved: ' + (e.status ? e.message : 'cannot reach the server') + '. Retrying…', cls: 'err', tip: '', retry: true } }); saveT = setTimeout(flush, 5000) }
    else {
      const r = e.status === 403 ? await lockArrived(id, force) : 'other';
      if (r === 'other') setSave('Not saved: ' + e.message, 'err');
      return r === 'put back';
    }
  } finally { if (again && state.cur && JSON.stringify(state.plan.S) !== lastSaved) save() }
  return false;
}
// What the last put-back said, of which plan, until it has had its time on screen: another plan opening, or an action's
// own message, would take it away sooner, so they say it again.
let backSaid: { id: string; text: string; until: number } | null = null;
const backLeft = () => (backSaid && Date.now() < backSaid.until ? backSaid : null);
/** An action's own message, with what a put-back just before it said. */
export function toastWithBack(msg: string) { const b = backLeft(); toast(b ? `${msg} ${b.text}` : msg) }
/** A save was refused (403): when that is for a field lock this page hadn't heard of (#829), takes the lock in and puts the
 * edits it refuses back, keeping the others, so what is left saves. Undo starts over, so it can't bring them back. 'other':
 * it was refused for something else. keep: this was Keep mine, saving over someone else's copy. What the locks cover is
 * then taken from their copy, or a locked field they changed too would have every try refused. */
async function lockArrived(id: string, keep: boolean): Promise<'put back' | 'done' | 'other'> {
  const p = await db.get(id).catch(() => null);
  if (state.cur?.id !== id) return 'done';
  if (!p) return 'other';
  setAccess(p);
  if (!canEdit(state)) return 'done';
  const locks = locksOn(state); if (!locks) return 'other';
  const now = JSON.stringify(state.plan.S), title = state.plan.S.title;
  const r = lockedChange(JSON.parse(lastSaved), state.plan.S, locks) ? withoutLocked([lastSaved, ...hist.slice(histSaved), now], locks) : null;
  let S = r?.S ?? state.plan.S, say = r && putBackSay(r);
  const theirs = keep && unview(S) !== unview(JSON.parse(lastSaved) as Plan) ? norm(p.data) : null, over = theirs && lockedChanges(theirs, S, locks);
  if (over?.length) { S = takeLocked(S, theirs!, locks) ?? S; say ??= `${lockedSay(...over)}, so the saved copy's was kept.` }
  if (!say || JSON.stringify(S) === now) return 'other';
  histClear(); if (pend) pend = JSON.stringify(S);
  set({ save: savedSay({ ...p, updated: state.cur.updated ?? 0 }) });
  commit(S); toast(say); backSaid = { id, text: `${title}: ${say}`, until: Date.now() + TOAST_MS };
  return 'put back';
}
// The 409 that opened the conflict dialog: the server's rev and who saved it, for Keep mine.
let clash: Record<string, unknown> = {};
/** Opens the conflict dialog for a 409's body. Also used by Save version. */
export function conflict(b: Record<string, unknown>) {
  conflicted = true; clash = b;
  const name = typeof b.updated_by === 'string' ? b.updated_by : '', at = typeof b.updated === 'number' ? ' at ' + dtFmt(b.updated) : '';
  // Without a sign-in a save may carry no name, and is most often this person's own other tab (#772).
  const by = NAMELESS.has(name) ? 'the other copy' : name;
  set({ conflict: NAMELESS.has(name) ? `This plan was saved in another tab or browser${at} after you opened it.` : `${by} saved this plan${at} after you opened it.`, clashDelta: null, save: { text: 'Not saved: someone else changed this plan', cls: 'conflict', tip: '' } });
  void compareClash(by);
}
/** What the saved copy and this page each changed since the copy this page last saved or loaded (#690). */
async function compareClash(by: string) {
  const id = state.cur?.id, base = lastSaved ? norm(JSON.parse(lastSaved)) : null;
  if (!id || !base) return;
  try {
    const p = await db.get(id), theirs = norm(p.data);
    if (!theirs) throw new Error('the saved copy could not be read');
    if (conflicted && state.cur?.id === id) set({ clashDelta: { by, theirs: planDelta(base, theirs), mine: planDelta(base, state.plan.S) } });
  } catch (e) { if (conflicted && state.cur?.id === id) set({ clashDelta: { err: (e as Error).message } }) }
}
/** Conflict dialog: Load saved copy (drops local edits) or Keep mine (saves over it). A plan that is gone or view only by
 * now has no conflict left to settle: the dialog closes for good, or its answer would never go through and
 * leavePlan() would hold the person there. */
export async function conflictLoad() {
  set({ conflict: null }); const id = state.cur!.id;
  await openPlan(id, e => { if (isGone(e)) { conflicted = false; setGone(id) } else { toast.err('Could not open that plan: ' + e.message); conflict(clash) } });
  // The person moved on before it came: the question still stands.
  if (conflicted && state.conflict === null && state.cur?.id === id) conflict(clash);
}
const isGone = (e: unknown) => e instanceof ApiError && e.status === 404;
/** Their copy is kept as a named version first when it was saved by this same name (#617): another tab of yours, or
 * no sign-in, whose saves within a couple of minutes the server merges into one version, so saving over it would
 * leave it in none. A copy saved by someone else already has a version of its own. */
export async function conflictKeep() {
  set({ conflict: null });
  const id = state.cur!.id, b = clash;
  const moot = () => {
    if (!unsavable()) return false;
    conflicted = false;
    if (goneId === id) setGone(id); else toast.err('This plan is now view only for you, so your changes can\'t be saved. Use Export, beside Import, to keep them.');
    return true;
  };
  if (moot()) return;
  if (b.updated_by === user() && typeof b.rev === 'number') {
    try { await api('POST', `/api/plans/${encodeURIComponent(id)}/versions`, { note: 'Saved over by Keep mine', base_rev: b.rev }) }
    catch (e) {
      // Saved again meanwhile: ask again about that copy. Else theirs isn't kept, so it isn't saved over either.
      if (e instanceof ApiError && e.status === 409) conflict(e.body);
      else if (isGone(e)) { conflicted = false; setGone(id) }
      else { conflict(b); toast.err('Their copy couldn\'t be kept as a version, so yours wasn\'t saved over it: ' + (e as Error).message) }
      return;
    }
    if (state.cur?.id !== id || moot()) return;
  }
  await flush(true);
}
/** Plan edits, not only view state, that aren't saved. */
export const unsaved = () => state.cur !== null && edited();
let leaving = false;
/** Loads the page again for whoever is signed in now, so nothing on it is the last person's (#679). other: someone else
 * signed in meanwhile. Plan edits not saved by then can't be, as the server would put the new person's name on them: they
 * are dropped, and the page says so once it is back. */
export function startOver(other = false) {
  if (leaving) return;
  leaving = true; clearTimeout(saveT);
  if (other && unsaved()) SS.set(K.dropped, String(person.get()));
  SS.del(K.intAdmin);
  location.reload();
}
function sayDropped() {
  const was = SS.get(K.dropped); if (!was) return;
  SS.del(K.dropped);
  toast.err(was === String(person.get()) ? 'Your last plan changes weren\'t saved before someone else signed in here, so they were dropped.' : 'The person signed in here before you had plan changes that weren\'t saved. They were dropped.');
}
/** Leaves the field in focus, so a value still being typed goes in: some give it up only then. */
export function leaveField() { const a = document.activeElement; if (a instanceof HTMLElement && a.matches('input,textarea,[contenteditable]')) a.blur() }
addEventListener('beforeunload', e => { if (leaving || !state.cur) return; leaveField(); if (JSON.stringify(state.plan.S) !== lastSaved) { void flush(); e.preventDefault() } });
/** Import restoring a backup: the plan list again from the server. Someone who had no plans (#770) gets the first opened. */
export async function reloadPlans() {
  const plans = await db.list(false);
  set({ plans });
  if (state.noPlans && plans.length) await openPlan(plans[0]!.id);
}
/** Behind a sign-in: put the open plan in a team, or none (#102). Saved at once; not a plan edit, so not in Undo. */
export async function setPlanTeam(team: number | null) {
  const id = state.cur?.id; if (!id) return;
  try { const p = await db.patch(id, { team }); set({ plans: state.plans.map(x => x.id === id ? { ...x, team: p.team ?? null } : x) }) } catch (e) { toast.err((e as Error).message) }
}
/** History > Restore: the server's restored plan replaces S, and the plan before it stays in Undo. */
export function restored(data: unknown, rev: number) {
  histPush(JSON.stringify(state.plan.S));
  const S = norm(data) || state.plan.S; lastSaved = JSON.stringify(S); histSaved = hist.length;
  if (state.cur) set({ cur: { ...state.cur, rev } });
  commit(S);
}
/** A manager may rename, archive and delete the plan and change who has access (#375); without a sign-in, anyone. */
export const canManage = (s: AppState) => !s.cur?.my || s.cur.my === 'manage';
/** After the Access dialog saved: the plan list and this page follow at once. */
export async function accessChanged() {
  const id = state.cur?.id; if (!id) return;
  const list = await db.list(false), r = list.find(p => p.id === id);
  if (state.cur?.id !== id) return;
  set({ plans: list });
  // Handed to someone else with nothing left (#419): the Access dialog says so; the page leaves the plan.
  if (r) setAccess(r); else await planLost(id, false);
}
/** Plans that went away while this page was open: their addresses have nothing to go back to. */
export const lostPlans = new Set<string>();
/** The open plan is no longer there for this person (#692): deleted, or their access taken away (the server answers
 * both alike). The page leaves it for another plan, as Archive does, and says why. Unsaved edits keep it on screen
 * instead, so they can be exported. */
async function planLost(id: string, say: boolean) {
  if (goneId === id) return;
  lostPlans.add(id);
  const name = state.cur!.name;
  if (edited()) {
    setGone(id);
    return;
  }
  const rest = state.plans.filter(p => p.id !== id); set({ plans: rest, cur: null });
  await openBehind(rest[0]?.id);
  if (say) toast(`${name} was deleted, or you no longer have access to it.`);
}
/** Opens a plan (or, with none left, what lastGone() leaves) behind the team page on screen (Calendar, poker, a retro,
 * a tool, objectives, Portfolio): that page stays, only the plan behind it changes. */
async function openBehind(id: string | undefined) {
  const { calendar, poker, retro, tool, pio, portfolio } = state.v;
  if (id) await openPlan(id); else await lastGone();
  if (calendar || poker || retro || tool || pio || portfolio) setView({ calendar, poker, retro, tool, pio, portfolio });
}
/** The last plan in this person's list is gone (lost, deleted or archived). Without a sign-in a new empty one is made,
 * as ever. Behind one nothing is (#770): it would be saved in their name and open to everyone, so nothing is open and
 * the page says they have no plans, with New plan and Import. */
async function lastGone() {
  if (state.signin === null) { await newPlan(blank(), 'Untitled plan'); return }
  conflicted = false; histClear(); behind = false; lastSaved = '';
  set({ cur: null, noPlans: true, conflict: null, save: { text: '', cls: '', tip: '' } });
  // What showed the plan that is gone closes with it; a team page stays.
  commit(blank(), { ...state.v, sel: null, selRel: null, relPage: null, calOpen: false, histOpen: false, focus: null, msel: [], qe: null, flt: { hide: [], compact: true }, gCol: [], bdSprint: null,
    decisions: false, selDec: null, raid: false, report: false, selRep: null, roadmap: false, selRaid: null });
}
/** The open plan's access changed (#375). Edits waiting to save when it turns view only can't be saved: say so, and
 * drop them from the save line so it doesn't stay at Unsaved. */
function setAccess(r: PlanMeta) {
  const lost = r.my_access === 'view' && state.cur?.my !== 'view' && JSON.stringify(state.plan.S) !== lastSaved;
  set({ cur: { ...state.cur!, my: r.my_access, manage: r.manage_access, locks: r.locks, owner: r.owner, team: r.team } });
  if (!lost) return;
  clearTimeout(saveT); lastSaved = JSON.stringify(state.plan.S);
  set({ save: { text: 'View only: changes not saved', cls: 'err', tip: '' } });
  toast.err('This plan is now view only for you, so your unsaved changes can\'t be saved. Use Export, beside Import, to keep them, or ask one of its managers for edit access.');
}
/** Save version: take the new rev only if nothing else saved in between, or the next autosave would conflict. */
/** What the page shows of one external's link (#380) once it is linked here; null once unlinked. */
export function setXref(id: string, x: XrefInfo | null) {
  if (!state.cur) return;
  const xs = { ...state.cur.xrefs }; if (x) xs[id] = x; else delete xs[id];
  set({ cur: { ...state.cur, xrefs: xs } });
}
export function versionSaved(rev: number) { if (state.cur && rev === state.cur.rev + 1) set({ cur: { ...state.cur, rev } }) }
/** A 409 waits on the conflict dialog: autosave and live sync hold. */
export const isConflicted = () => conflicted;

// ------------------------------------------------------------------ plans
/** Before another plan takes this one's place: saves what is left, with the value still being typed, which a field gives
 * up only when it is left. false: someone else saved the plan too, and the dialog asks what to keep, so it stays open. */
export async function leavePlan(): Promise<boolean> {
  leaveField(); await flush();
  return !conflicted || unsavable();
}
/** false: it isn't open, for a reason onFail is told (in place of the toast), or because the person has moved on. */
export async function openPlan(id: string, onFail?: (e: Error) => void) {
  const mine = newMove();
  // Loading the saved copy (conflictLoad) opens the same plan: its dialog has been answered.
  if (state.cur && !await leavePlan() && state.cur?.id !== id) { onFail?.(new Error('Someone else saved the plan you were in too. Choose what to keep first, then try again.')); return false }
  if (mine !== move) return false;
  const said = backLeft();
  let p; try { p = await db.get(id) } catch (e) { if (mine !== move) return false; if (onFail) onFail(e as Error); else toast.err('Could not open that plan: ' + (e as Error).message); return false }
  if (mine !== move) return false;
  conflicted = false; histClear(); behind = false;
  // The last plan's messages (an Undo) go with it. The first plan of a visit leaves what was said while it loaded, such
  // as why an invite link didn't open (#671).
  if (state.cur) set({ toasts: [] });
  const S = norm(p.data) || blank(); if (!S.title) S.title = p.name;
  lastSaved = JSON.stringify(S); LS.set(K.last, p.id);
  const v: ViewState = { ...state.v, view: (S.view || 'map'), flt: fltLoad(p.id, S), prioRows: LS.get(K.rows(p.id)) === 'prio', gCol: gColLoad(p.id), bdSprint: null, sel: null, selRel: null, relPage: null, calOpen: false, focus: null, msel: [], calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, selDec: null, raid: false, report: false, selRep: null, roadmap: false, selRaid: null, portfolio: false };
  set({
    cur: { id: p.id, rev: p.rev, name: p.name, archived: p.archived, updated: p.updated, my: p.my_access, manage: p.manage_access, locks: p.locks, owner: p.owner, team: p.team, xrefs: p.xrefs, scenario: p.scenario_of ? { of: p.scenario_of } : undefined }, conflict: null, noteX: LS.get(K.notex(p.id)) === '1', noPlans: false,
    save: savedSay(p),
  });
  commit(S, { ...v, railOpen: false });
  // Edits of the plan just left were put back (#829): said here, as its own toast went with it.
  if (said && said.id !== p.id) toast(said.text);
  return true;
}
/** Opens the plan an address names (#649). One that is gone or isn't shared says so, in an item's page's words. */
export const openLinked = (id: string) => openPlan(id, e => {
  const none = e instanceof ApiError && (e.status === 404 || e.status === 403);
  if (none) lostPlans.add(id);
  toast.err(none ? 'You can\'t open the plan that address points to: it was deleted, or isn\'t shared with you. Ask the person who sent the link to give you access.' : 'Could not open that plan: ' + e.message);
});
/** The save line for a version loaded from the server: when it was saved, and by whom in its tooltip. */
function savedSay(p: PlanMeta): SaveLine {
  const today = (ts: number) => new Date(ts * 1000).toDateString() === new Date().toDateString();
  return { text: p.updated ? 'Saved ' + (today(p.updated) ? tmFmt(p.updated) : mdFmt(p.updated)) : '', cls: 'ok', tip: 'Saved ' + (p.updated ? dtFmt(p.updated) : '') + (p.updated_by ? ' by ' + p.updated_by : '') };
}

// ------------------------------------------------------------------ other people's saves (#56, store.js poll)
// While the tab is visible the page checks every POLL_MS, and at once when it becomes visible again. The check is the
// plan list, which carries each plan's rev but no plan data; the open plan is fetched only when its rev moved.
export const POLL_MS = 10000;
// pollP: the check running, if any. behind: the server has a newer rev that waits until the user is done editing.
let pollT: Timer | undefined, pollP: Promise<void> | null = null, behind = false;
// The server unreachable shows in the account menu (reach); anything else (a bad plan from the server, a bug) is said
// once until a check succeeds. Checks go on while it is unreachable, so the page sees it come back.
let pollSaid = false;
const pollFailed = (e: unknown) => { if (unreachable(e)) { reach(false); return } if (pollSaid) return; pollSaid = true; toast.err('Couldn\'t check for other people\'s changes: ' + (e as Error).message) };
// Until the plans have loaded (boot) there is nothing to check.
const polling = () => state.bootErr === null && state.gate === null;
function pollLater() { clearTimeout(pollT); if (polling() && document.visibilityState !== 'hidden') pollT = setTimeout(poll, POLL_MS) }
/** Resolves once the check, and any update it loads, is done. A check already running is shared, not doubled. */
function poll(): Promise<void> {
  clearTimeout(pollT);
  if (!pollP) pollP = pollRun().then(() => { pollSaid = false }, pollFailed).finally(() => { pollP = null; pollLater() });
  return pollP;
}
// A plan field (editor drawer, item page, quick edit, grid cell and its source, Backlog row, plan name) has focus: a redraw
// now could overwrite what is being typed.
const PLAN_FIELDS = '#dr,#itemp,#qe,#gridv,#gsp,#bkv,#ttl';
const typing = () => { const a = document.activeElement; return !!a && !!a.closest(PLAN_FIELDS) && a.matches('input:not([type=checkbox]):not([type=radio]),textarea,[contenteditable]') };
// The plan as the server compares saves, without view state (_view_strip in the server).
const unview = (s: Plan) => { const o: Record<string, unknown> = { ...s }; for (const k of VIEW_KEYS) delete o[k]; o.items = s.items.map(({ collapsed: _, ...i }) => i); return JSON.stringify(o) };
/** Unsaved edits beyond view state. */
const edited = () => { const s = JSON.stringify(state.plan.S); return s !== lastSaved && unview(state.plan.S) !== unview(JSON.parse(lastSaved) as Plan) };
/** Saves this page's edits and takes in what others changed, the plan's locks too; false when some edits are still unsaved. */
export async function upToDate(): Promise<boolean> {
  await flush();
  if (conflicted || edited()) return false;
  // A check already running may have asked before the latest change.
  if (pollP) await pollP;
  await poll();
  return true;
}
// Drags in progress (map, sizes) register here, so a version never loads under one.
const dragging: (() => boolean)[] = [];
export const pollBusyWhen = (f: () => boolean) => { dragging.push(f) };
export const dragBusy = () => dragging.some(f => f());
// Someone else's version waits while this page has edits of its own (autosave gets the 409 and the conflict dialog),
// a save in flight, a focused plan field or a drag.
const busy = () => !!savingP || conflicted || goneId === state.cur?.id || edited() || typing() || dragBusy();
async function pollRun() {
  if (!polling()) return;
  const [list, arch] = await Promise.all([db.list(false, state.cur?.id), state.showArch ? db.list(true) : null]);
  reach(true);
  const cur = state.cur, S = state.plan.S, had = state.plans.length;
  set({ plans: list.map(p => cur && p.id === cur.id ? { ...p, name: S.title } : p), ...(arch ? { archList: arch.map(p => cur && p.id === cur.id ? { ...p, name: S.title } : p) } : {}) });
  // Someone with no plans (#770) was given one: it opens, as losing the last one closed it.
  if (state.noPlans && !had && list.length) await openBehind(list[0]!.id);
  if (!cur) return;
  // An open plan missing from the list was archived, here or by someone else; it can still be edited. A scenario is in
  // neither list: its live plan is.
  const id = cur.id, home = cur.scenario?.of ?? id, has = (l: PlanMeta[]) => l.find(p => p.id === home);
  const old = has(list) ? null : arch || await db.list(true), r = list.find(p => p.id === id) || old?.find(p => p.id === id);
  const still = () => state.cur?.id === id;
  // In neither list: deleted, or this person's access was taken away (#692). The plan itself says so, since a plan
  // opened after the list was read isn't in it.
  if (old && !has(old)) {
    const gone = await db.get(home).then(() => false, (e: unknown) => e instanceof ApiError && e.status === 404);
    if (gone && still()) await planLost(id, true);
    return;
  }
  // Access or the field locks (#829) changed since (#375): the page follows at once, without waiting for a new rev.
  if (r && still() && (r.my_access !== state.cur!.my || r.manage_access !== state.cur!.manage || r.owner !== state.cur!.owner || r.team !== state.cur!.team || String(r.locks) !== String(state.cur!.locks))) setAccess(r);
  // Archived or restored since, here or by someone else: the page says which (#642).
  if (r && still() && !!r.archived !== !!state.cur!.archived) set({ cur: { ...state.cur!, archived: r.archived } });
  if (!r || !still() || !(r.rev > state.cur!.rev)) return;
  if (busy()) { behind = true; return }
  const p = await db.get(id);
  if (!still() || !(p.rev > state.cur!.rev)) return;
  if (busy()) { behind = true; return }
  pullIn(p);
}
// Loads someone else's version of the open plan, keeping what this page is looking at: view state in the plan, and the
// selection, editor, filters, zoom and scroll, which live outside it. Undo starts over, so it can't revert their changes.
function pullIn(p: PlanDoc) {
  const mine = state.plan.S, n = norm(p.data) || blank(), col = new Map(mine.items.map(i => [i.id, i.collapsed]));
  if (!n.title) n.title = p.name;
  // lastSaved is their version as stored, so view state that differs here is saved back as a view-only save.
  const theirs = JSON.stringify(n);
  // Kept as they are on this page: the view state in the plan (each item's collapsed is restored below).
  const keep = <K extends (typeof VIEW_KEYS)[number]>(k: K) => { if (k in mine) n[k] = mine[k]; else Reflect.deleteProperty(n, k) };
  for (const k of VIEW_KEYS) keep(k);
  for (const i of n.items) if (col.has(i.id)) i.collapsed = col.get(i.id)!;
  const syncChanged = JSON.stringify(n.sync) !== JSON.stringify(mine.sync);
  // A field already in focus (a dialog's) took its Undo copy before their change: without it there, its Undo would revert theirs.
  lastSaved = theirs; histClear(); behind = false; if (pend) pend = JSON.stringify(n);
  set({ cur: { ...state.cur!, rev: p.rev, name: p.name, archived: p.archived, updated: p.updated, xrefs: p.xrefs }, save: savedSay(p), ...(syncChanged ? { pulled: state.pulled + 1 } : {}) });
  commit(n);
  const say = pulledSay(mine, n, p.updated_by, tmFmt(p.updated || Date.now() / 1000));
  if (say) toast(say);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearTimeout(pollT); else void poll() });
// Leaving a plan field loads a version that waited for it.
document.addEventListener('focusout', e => { if (behind && e.target instanceof Element && e.target.closest(PLAN_FIELDS)) setTimeout(poll) });

// New plans are stored as norm() leaves them, or the first view-only save would differ in defaults and write a version (#300).
export async function newPlan(data: Plan | null, name?: string) {
  if (!await leavePlan()) return null;
  try { const p = await db.create(name || data?.title || 'Untitled plan', norm(data || blank()) ?? blank()); set({ plans: [p, ...state.plans] }); return await openPlan(p.id) ? p : null }
  catch (e) { toast.err('Could not create the plan: ' + (e as Error).message); return null }
}
export async function duplicatePlan() {
  if (!await leavePlan()) return;
  try { const p = await db.create(null, null, state.cur!.id); set({ plans: [p, ...state.plans] }); if (await openPlan(p.id)) toastWithBack('Copied. You are now editing the copy.') } catch (e) { toast.err((e as Error).message) }
}
export async function archivePlan() {
  if (!await leavePlan()) return;
  try {
    await db.patch(state.cur!.id, { archived: true }); const rest = state.plans.filter(p => p.id !== state.cur!.id); set({ plans: rest, cur: null });
    if (rest.length) await openPlan(rest[0]!.id); else await lastGone();
    // A new empty plan stands in for the last one (lastGone); say so, or it looks like it came from nowhere (#642).
    toastWithBack(`Plan archived${!rest.length && state.cur ? ', and a new empty one opened, as it was your only plan' : ''}. Find it with the archive button next to Plans in the sidebar.`);
  } catch (e) { toast.err((e as Error).message) }
}
export async function restorePlan(id: string) {
  try { await db.patch(id, { archived: false }); if (state.cur?.id === id) set({ cur: { ...state.cur, archived: false } }); set({ archList: state.archList.filter(p => p.id !== id), plans: await db.list(false) }); toast('Plan restored to the list.') } catch (e) { toast.err((e as Error).message) }
}
/** Deletes an archived plan for good. Open here (or one of its scenarios is): the next plan opens in its place. */
export async function deletePlan(id: string, name: string): Promise<string | null> {
  const here = state.cur?.id === id || state.cur?.scenario?.of === id;
  try {
    if (here) await flush();
    await db.del(id); lostPlans.add(id);
    set({ archList: state.archList.filter(p => p.id !== id) });
    if (here) { clearTimeout(saveT); set({ cur: null }); await openBehind(state.plans[0]?.id) }
    toast(`${name} was deleted for good.`);
    return null;
  } catch (e) { return 'Could not delete the plan: ' + (e as Error).message }
}
/** The archived plans, for search. A list that can't be read leaves the one there is. */
export async function loadArchived() { try { set({ archList: await db.list(true) }) } catch { /* the page's own check says when the server is gone */ } }
/** Goes to a plan's views; the open one is only shown, not read again. */
export function toPlan(id: string) {
  if (id !== state.cur?.id) void openPlan(id);
  else setView({ railOpen: false, calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, portfolio: false });
}
export async function toggleArchived() {
  const showArch = !state.showArch; let archList = state.archList;
  if (showArch) { try { archList = await db.list(true) } catch { archList = [] } }
  set({ showArch, archList });
}

/** The starter plan for an empty plan list (#836), in place of the sample start-up made before: a small plan whose
 * tasks are lessons. Without a sign-in whenever the list is empty, as the sample was. Behind one, once per person and
 * theirs alone (the server sees to both), so nobody else's list grows (#770). false when they have had theirs. */
async function firstPlan(): Promise<boolean> {
  const who = state.signin;
  if (who !== null && (await api<{ had_starter?: boolean }>('GET', '/api/me')).had_starter) return false;
  const S = norm(starter(who)) ?? blank();
  // Another tab of theirs made it in the meantime: the list has it.
  try { await api('POST', '/api/plans', { name: S.title, data: S, starter: true }) } catch (e) { if (!(e instanceof ApiError && e.status === 409)) throw e }
  return true;
}

/** How often start-up tries again while the plans can't be loaded (#686). */
export const BOOT_RETRY_MS = 5000;
let bootT: Timer, bootP: Promise<void> | null = null;
/** Start-up: the server's health, the plan list (an empty one gets the starter plan, #836; behind a sign-in only once
 * per person, after which an empty list stays empty and the page says so, #770), then the last plan opened. When
 * the plans can't be loaded the page says so in place of a plan (bootErr) and tries again every BOOT_RETRY_MS; Try
 * again runs it at once. A start-up already running is shared, not doubled. */
export function boot(): Promise<void> {
  clearTimeout(bootT);
  return bootP ??= bootRun().finally(() => { bootP = null });
}
function bootFailed(e: unknown) {
  const down = unreachable(e);
  set({ bootErr: down ? '' : (e as Error).message, loading: false, ...(down ? { server: { ...state.server, up: false } } : {}) });
  bootT = setTimeout(() => void boot(), BOOT_RETRY_MS);
}
async function bootRun() {
  try {
    const h = await db.health();
    let who = h.ok && h.signin === true ? String(h.user || '') : null, demo: AppState['demo'] = null;
    if (h.demo?.people.length) {
      // The health call carried no demo id yet: pick the one this browser chose last, else the first person.
      const ps = h.demo.people, p = ps.find(x => x.id === LS.get(K.demo)) ?? ps[0]!;
      setDemoId(p.id); who = p.name; demo = { people: ps, id: p.id };
    }
    const l = h.local, gate: AppState['gate'] = !l ? null : l.setup ? 'setup' : h.user == null ? 'signin' : l.must_change ? 'change' : null;
    setLocal(!!l);
    // Nothing else loads until the form is done: every other call would be refused.
    if (gate) { set({ server: { up: !!h.ok, ver: h.version || '' }, gate, bootErr: null, loading: false }); return }
    setSignin(who); set({ server: { up: !!h.ok, ver: h.version || '' }, signin: who, signOut: h.sign_out || null, localVia: l?.via ?? null, demo, ...(who !== null ? { me: who } : {}) });
  } catch (e) { bootFailed(e); return }
  // Seed only a list that loaded and is empty: a failed load must not add another sample plan to the server.
  let plans: PlanMeta[];
  try { plans = await db.list(false) } catch (e) { bootFailed(e); return }
  if (state.signin === null && !LS.get(K.user) && !LS.get(K.namehint)) setTimeout(() => { LS.set(K.namehint, '1'); toast('Add your name at the foot of the sidebar so history shows who changed what.') }, 600);
  if (!plans.length) {
    try { if (await firstPlan()) plans = await db.list(false) } catch (e) { toast.err('Could not create the first plan: ' + (e as Error).message) }
  }
  set({ plans, noPlans: !plans.length && state.signin !== null });
  // A plan's address (#649) opens that plan, an archived one too, and an item's page (#754) its own; the last one
  // opened otherwise, and when the address's plan can't be opened.
  const has = (id: string | null | undefined) => plans.find(p => p.id === id), linked = addrPlan(location.hash);
  if (!(linked && await openLinked(linked)) && plans.length) await openPlan((has(itemAddr(location.hash)?.plan) ?? has(LS.get(K.last)) ?? plans[0]!).id);
  // Only now, so the page goes straight from loading (or its message that the server can't be reached) to the plan.
  set({ bootErr: null, loading: false });
  sayDropped();
  pollLater();
}
