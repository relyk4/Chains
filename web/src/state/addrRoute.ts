// Every page has an address (#649; the addresses themselves: model/addr.ts). What is on screen is still the store's
// view state; this file keeps the address bar in step with it, both ways:
// - the person goes somewhere in the app: the address follows and the browser's history gains an entry, so Back and
//   Forward walk through the pages they saw;
// - the address changes (Back, Forward, a bookmark, a pasted link, a reload): the page it names is shown, its plan
//   opened first through openPlan like any other.
// Settings (route.ts) and an item's page (itemRoute.ts) keep their own entries on top of these, and step back off them
// as before; a poker session's and a retro board's invite links stay theirs (poker.ts, retro.ts).
import { parseAddr, planHash, teamHash, type Addr } from '../model/addr';
import { openRel } from './actions';
import { closeDialogs } from './dialogs';
import { entryHash, holdStep, keepEntry, stepHeld, undone } from './steps';
import { showDecisions } from './decisions';
import { itemReturning, leavingItem } from './itemRoute';
import { showNews } from './news';
import { showObjectives } from './objectives';
import { hasPlanPage, hasTeamPage, pageNow, type Page } from './page';
import { pokerSession, showPoker } from './poker';
import { showRaid } from './raid';
import { showReport } from './report';
import { retroBoard, showRetros } from './retro';
import { showRoadmap } from './roadmap';
import { inSettings, leavingSettings, openSettings, settingsHold } from './route';
import { lastMove, leaveField, lostPlans, newMove, openLinked, setView, store, toast, type ViewState } from './store';
import { people } from './team';

const INVITE = /^#(poker|retro)=([\w-]{1,64})$/;
/** Every page that stands in place of the plan's view, off; and what a page leaves shut as it opens. */
const OFF = { calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, portfolio: false } satisfies Partial<ViewState>;
const SHUT = { railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false } satisfies Partial<ViewState>;
const GONE = 'That address is for a page that isn\'t here: it was turned off, deleted, or isn\'t open to you. This is the nearest one.';

// ready: start-up is over, so there is a page to give an address to. landing: the move that is loading the plan of an address;
// while it is the latest one, the address isn't rewritten from a half-way state. asked: the address last shown, until it is known
// whether its page is there (who is signed in loads after the plan). held: an invite link that poker.ts or retro.ts is
// still joining, and the address the page had then; it stays in the address bar until the person goes somewhere.
// fresh: an entry was added in this turn; an action made of several steps (a plan opened, then a release in it) goes
// on in the same turn, and its later steps take that entry's place, so the whole action is one step of Back.
// landed: a step of Back or Forward has changed the address and its hashchange is still to come (a moment later, and
// other work, such as a poll's answer, can run in between); until then the screen is behind the address, not ahead.
let ready = false, landing = 0, queued = false, byApp = false, fresh = false, asked: Addr | null = null, held: { hash: string; was: string } | null = null;
let landed: { hash: string; at: number } | null = null;
const LAND_MS = 1000;
const note = () => { if (!landed) keepEntry() };
// The section of Settings its hold's message is in, once the step off it is undone.
let goTo: string | null = null;

/** Is it still unknown which Team pages and plan pages this person has? */
const loading = () => store.get().signin !== null && people.get() === null;
const pageOf = (a: Addr): Page => a.at === 'team' ? a.page : a.at !== 'plan' ? a.at : a.tab === 'decisions' || a.tab === 'raid' || a.tab === 'report' || a.tab === 'roadmap' ? a.tab : 'plan';

/** The address of what is on screen; null while Settings or an item's page is, which have their own. */
function want(): string | null {
  const { cur, v } = store.get(), p = pageNow(true), plan = cur?.id;
  switch (p) {
    case 'settings': case 'item': return null;
    case 'poker': { const s = pokerSession.get(); return s ? '#poker=' + s.s.id : teamHash(p) }
    case 'retro': { const b = retroBoard.get(); return b ? '#retro=' + b.b.id : teamHash(p) }
    case 'calendar': case 'pio': case 'standup': case 'health': case 'ideas': case 'dashboard': return teamHash(p);
    case 'news': return '#news';
    case 'portfolio': return '#portfolio';
    case 'decisions': return plan ? planHash(plan, p, v.selDec) : '';
    case 'raid': return plan ? planHash(plan, p, v.selRaid) : '';
    case 'report': return plan ? planHash(plan, p, v.selRep) : '';
    case 'roadmap': return plan ? planHash(plan, p) : '';
    case 'plan': return plan ? planHash(plan, v.view, v.view === 'rel' ? v.relPage : null) : '';
  }
}

/** Is what shows what address a asked for? w: the address of what shows. */
function shown(a: Addr, w: string) {
  if (pageNow() !== pageOf(a)) return false;
  if (a.at !== 'plan') return true;
  const now = parseAddr(w);
  return now?.at === 'plan' && now.plan === a.plan && (a.tab === null || now.tab === a.tab) && (a.id === null || a.tab === 'report' || now.id === a.id);
}

/** Is there anything at an address to go back to: not a page turned off, nor something deleted, since it was shown. */
function there(h: string): boolean {
  const a = parseAddr(h), inv = INVITE.exec(h), { cur, plan: { S } } = store.get();
  if (inv) return loading() || hasTeamPage(inv[1] as 'poker' | 'retro');
  if (!a) return false;
  if (a.at === 'team') return loading() || hasTeamPage(a.page);
  if (a.at !== 'plan') return true;
  if (a.plan !== cur?.id) return !lostPlans.has(a.plan);
  const p = pageOf(a);
  if ((p === 'decisions' || p === 'raid' || p === 'report' || p === 'roadmap') && !loading() && !hasPlanPage(p)) return false;
  const l = a.id === null ? null : a.tab === 'rel' ? S.releases : a.tab === 'decisions' ? S.decisions ?? [] : a.tab === 'raid' ? S.raid ?? [] : null;
  return !l || l.some(x => x.id === a.id);
}

/** Brings the address in step with the screen. fix: the address is being put right, not moved on from, so it takes
 * the place of the one there instead of adding an entry. */
function sync(fix = false) { queued = false; step(fix); note() }
function step(fix: boolean) {
  if (!ready || stepHeld() || landing === lastMove() || itemReturning.get()) return;
  const w = want(), h = location.hash;
  if (w === null) return;
  // No hashchange follows a step between two entries of one address, so this gives up after a moment.
  if (landed) { if (h === landed.hash && performance.now() - landed.at < LAND_MS) return; landed = null }
  if (held) {
    if (h === held.hash && w === held.was) { if (there(h)) return; toast(GONE); fix = true }
    held = null;
  }
  if (asked) {
    // Not known yet whether the page is there, and the person hasn't gone on: the address stays as it came.
    if (loading() && w === h) return;
    if (!loading()) { if (!shown(asked, w)) toast(GONE); fix = true }
    asked = null;
  }
  if (w === h) return;
  if (fix || fresh || !there(h)) history.replaceState(history.state, '', w || location.pathname + location.search);
  else { history.pushState(null, '', w); fresh = true; setTimeout(() => { fresh = false }) }
}
// Before anything else can happen: a step of Back that lands next must find the address already in step.
const queue = () => { if (!queued) { queued = true; queueMicrotask(sync) } };

/** Shows the page of an address in the plan that is open. A page that isn't there for this person leaves things as they were. */
function show(a: Addr) {
  const { plan: { S }, v } = store.get();
  const was: Partial<ViewState> = { calendar: v.calendar, poker: v.poker, retro: v.retro, tool: v.tool, pio: v.pio, decisions: v.decisions, raid: v.raid, report: v.report, roadmap: v.roadmap, portfolio: v.portfolio };
  if (a.at === 'portfolio') setView({ ...OFF, ...SHUT, portfolio: true });
  else if (a.at === 'news') showNews();
  else if (a.at === 'team') {
    if (a.page === 'poker') showPoker(); else if (a.page === 'retro') showRetros(); else if (a.page === 'pio') showObjectives();
    else if (a.page === 'calendar') setView({ ...OFF, ...SHUT, calendar: true }); else setView({ ...OFF, ...SHUT, tool: a.page });
  } else if (a.tab === 'decisions') showDecisions(S.decisions?.some(d => d.id === a.id) ? a.id : null);
  else if (a.tab === 'raid') showRaid(S.raid?.some(r => r.id === a.id) ? a.id : null);
  else if (a.tab === 'report') showReport(a.id === null ? null : Number(a.id));
  else if (a.tab === 'roadmap') showRoadmap();
  else if (a.tab === 'rel') openRel(a.id);
  else setView({ ...OFF, railOpen: false, ...(a.tab ? { view: a.tab } : {}) });
  if (!loading() && pageNow() !== pageOf(a)) setView(was);
}

/** Shows the page an address names. first: at start-up, which has opened the address's plan already, or said why not. */
async function apply(a: Addr, first: boolean) {
  let ok = true;
  if (a.at === 'plan' && store.get().cur?.id !== a.plan) {
    const open = !first && openLinked(a.plan), mine = landing = lastMove();
    ok = await open;
    // The person has moved on: the address is that move's.
    if (mine !== lastMove()) return;
  }
  if (ok) { show(a); asked = a }
  // A plan that couldn't be opened just now keeps its entry; what is on screen gets its own again.
  landing = 0; sync(ok || first);
}

/** The address changed, or start-up ended at one. app: the app itself stepped back off Settings or an item's page. */
function arrive(app: boolean, first = false) {
  const h = location.hash, w = want();
  if (w === null) return;
  held = null;
  if (w === h) return;
  const a = parseAddr(h), inv = INVITE.exec(h);
  // A session or board already joined is shown again; another is joined by its own file, and the address waits for it.
  if (inv) { if (inv[1] === 'poker' && pokerSession.get()?.s.id === inv[2]) showPoker(); else if (inv[1] === 'retro' && retroBoard.get()?.b.id === inv[2]) showRetros(); else { held = { hash: h, was: w }; sync() } return }
  // Stepping off Settings or an item's page for somewhere else: where to is on screen already, or on its way.
  if (!a || app || itemReturning.get()) { sync(); return }
  void apply(a, first);
}

// A step back the app makes is told from the person's own Back before the two routes forget it (in their hashchange).
addEventListener('popstate', () => {
  if (stepHeld() && !undone()) return;
  // Back where it was, or between two entries of one address: nothing to show.
  if (location.hash === entryHash()) { landed = null; keepEntry(); return }
  byApp = leavingItem() || leavingSettings();
  const r = byApp || closeDialogs() && settingsHold(entryHash());
  if (r !== true) { goTo = r || null; holdStep(); return }
  landed = { hash: location.hash, at: performance.now() };
  // Before anything on the page goes: the field being typed in gives up its value, as when something is clicked.
  leaveField();
  // What another move was still loading isn't wanted now, the plan an item's page goes back to included. Settings opens over it.
  if (!byApp && !inSettings()) { newMove(); itemReturning.set(false) }
});
// First of all who hear it (capture): a step being undone is no move to any of them.
addEventListener('hashchange', e => { if (stepHeld()) e.stopImmediatePropagation() }, true);
addEventListener('hashchange', () => {
  const app = byApp, sec = goTo; byApp = false; landed = null; goTo = null;
  if (ready) arrive(app);
  note();
  if (sec) openSettings(sec);
});
store.subscribe(() => {
  if (ready) { queue(); return }
  const s = store.get();
  if (s.loading || s.gate !== null || s.bootErr !== null) return;
  // After the rest of start-up's last step, which this is called from.
  ready = true; queueMicrotask(() => arrive(false, true));
});
for (const c of [people, pokerSession, retroBoard, itemReturning]) c.subscribe(queue);
