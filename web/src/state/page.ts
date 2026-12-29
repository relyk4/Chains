// Which screen fills the main area. View flags can be on together (the Calendar stays set under a Decision log), so
// App and the rail both read this one answer: the screen shown and the one rail row marked as the page (#514).
import { showDecisions, useDecOn } from './decisions';
import { useStore } from './hooks';
import { planModOn, type PlanModule } from './planModules';
import { showRaid, useRaidOn } from './raid';
import { showReport, useRepOn } from './report';
import { showRoadmap, useRmOn } from './roadmap';
import type { TeamPage } from '../model/addr';
import { store, type ViewState } from './store';
import { onItemPage, useItemRoute } from './itemRoute';
import { inSettings, useSettingsRoute } from './route';
import { moduleOn, people } from './team';

export type Page = 'settings' | 'item' | 'poker' | 'retro' | 'standup' | 'health' | 'ideas' | 'dashboard' | 'news' | 'pio' | 'calendar' | 'decisions' | 'raid' | 'report' | 'roadmap' | 'portfolio' | 'plan';
/** The open plan's pages that are tabs of its tab row without being one of its stored views (#1066): each is a view
 * flag of its own, so the plan's `view` keeps its eight values. */
export type PlanPage = 'decisions' | 'raid' | 'report' | 'roadmap';
const MOD: Record<PlanPage, PlanModule> = { decisions: 'decisions', raid: 'raid', report: 'reports', roadmap: 'roadmap' };
const SHOW: Record<PlanPage, () => void> = { decisions: () => showDecisions(), raid: () => showRaid(), report: showReport, roadmap: showRoadmap };
/** Is the page there to go to: a plan is open and the page's module is on. */
export const hasPlanPage = (p: PlanPage) => !!store.get().cur && planModOn(MOD[p]);
const TEAM_MOD: Record<TeamPage, string[]> = { calendar: ['calendar'], pio: ['calendar', 'objectives'], poker: ['poker'], retro: ['retros'], standup: ['standup'], health: ['health'], ideas: ['ideas'], dashboard: [] };
/** Is the Team page there to go to: someone is signed in and its modules are on. */
export const hasTeamPage = (t: TeamPage) => { const p = people.get(); return !!p && TEAM_MOD[t].every(id => moduleOn(p, id)) };
/** Show the page, as its tab does. */
export const showPlanPage = (p: PlanPage) => SHOW[p]();
/** The pages there are, in the tab row's order. */
export function usePlanPages(): PlanPage[] {
  const on: Record<PlanPage, boolean> = { decisions: useDecOn(), raid: useRaidOn(), report: useRepOn(), roadmap: useRmOn() };
  return (Object.keys(on) as PlanPage[]).filter(p => on[p]);
}

type Flags = Pick<ViewState, 'poker' | 'retro' | 'tool' | 'pio' | 'calendar' | 'decisions' | 'raid' | 'report' | 'roadmap' | 'portfolio'>;
/** over: Settings or an item's page is up. team: is the team module on for this person; signed: is anyone signed in;
 * mod: is the plan's page on. */
function pick(over: 'settings' | 'item' | null, cur: boolean, v: Flags, team: (id: string) => boolean, signed: boolean, mod: (p: PlanPage) => boolean): Page {
  if (over) return over;
  if (v.poker && team('poker')) return 'poker';
  if (v.retro && team('retros')) return 'retro';
  if (v.tool === 'standup' && team('standup')) return 'standup';
  if (v.tool === 'health' && team('health')) return 'health';
  if (v.tool === 'ideas' && team('ideas')) return 'ideas';
  if (v.tool === 'dashboard' && signed) return 'dashboard';
  if (v.tool === 'news') return 'news';
  if (v.pio && team('calendar') && team('objectives')) return 'pio';
  if (v.calendar && team('calendar')) return 'calendar';
  if (cur && v.decisions && mod('decisions')) return 'decisions';
  if (cur && v.raid && mod('raid')) return 'raid';
  if (cur && v.report && mod('report')) return 'report';
  if (cur && v.roadmap && mod('roadmap')) return 'roadmap';
  if (v.portfolio) return 'portfolio';
  return 'plan';
}
export function usePage(): Page {
  const set = useSettingsRoute(), item = useItemRoute() !== null, p = people.use(), on: Record<PlanPage, boolean> = { decisions: useDecOn(), raid: useRaidOn(), report: useRepOn(), roadmap: useRmOn() };
  const poker = useStore(s => s.v.poker), retro = useStore(s => s.v.retro), tool = useStore(s => s.v.tool), pio = useStore(s => s.v.pio), calendar = useStore(s => s.v.calendar);
  const decisions = useStore(s => s.v.decisions), raid = useStore(s => s.v.raid), report = useStore(s => s.v.report), roadmap = useStore(s => s.v.roadmap), portfolio = useStore(s => s.v.portfolio);
  const cur = useStore(s => s.cur) !== null;
  return pick(set !== null ? 'settings' : item ? 'item' : null, cur, { poker, retro, tool, pio, calendar, decisions, raid, report, roadmap, portfolio }, id => moduleOn(p, id), !!p, k => on[k]);
}
/** The same, asked once outside React (the address, state/addrRoute.ts). hopeful: while the signed-in person's modules
 * are still loading, a page that was asked for counts as there, so its address isn't given up before they are known. */
export function pageNow(hopeful = false): Page {
  const s = store.get(), p = people.get(), wait = hopeful && s.signin !== null && p === null;
  return pick(inSettings() ? 'settings' : onItemPage() ? 'item' : null, !!s.cur, s.v, id => wait || moduleOn(p, id), wait || !!p, k => wait || planModOn(MOD[k]));
}
