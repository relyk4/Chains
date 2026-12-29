// Which screen fills the main area. View flags can be on together (the Calendar stays set under a Decision log), so
// App and the rail both read this one answer: the screen shown and the one rail row marked as the page (#514).
import { showDecisions, useDecOn } from './decisions';
import { useStore } from './hooks';
import { planModOn, type PlanModule } from './planModules';
import { showRaid, useRaidOn } from './raid';
import { showReport, useRepOn } from './report';
import { showRoadmap, useRmOn } from './roadmap';
import { store } from './store';
import { useItemRoute } from './itemRoute';
import { useSettingsRoute } from './route';
import { moduleOn, people } from './team';

export type Page = 'settings' | 'item' | 'poker' | 'retro' | 'standup' | 'health' | 'ideas' | 'dashboard' | 'news' | 'pio' | 'calendar' | 'decisions' | 'raid' | 'report' | 'roadmap' | 'portfolio' | 'plan';
/** The open plan's pages that are tabs of its tab row without being one of its stored views (#1066): each is a view
 * flag of its own, so the plan's `view` keeps its eight values. */
export type PlanPage = 'decisions' | 'raid' | 'report' | 'roadmap';
const MOD: Record<PlanPage, PlanModule> = { decisions: 'decisions', raid: 'raid', report: 'reports', roadmap: 'roadmap' };
const SHOW: Record<PlanPage, () => void> = { decisions: () => showDecisions(), raid: () => showRaid(), report: showReport, roadmap: showRoadmap };
/** Is the page there to go to: a plan is open and the page's module is on. */
export const hasPlanPage = (p: PlanPage) => !!store.get().cur && planModOn(MOD[p]);
/** Show the page, as its tab does. */
export const showPlanPage = (p: PlanPage) => SHOW[p]();
/** The pages there are, in the tab row's order. */
export function usePlanPages(): PlanPage[] {
  const on: Record<PlanPage, boolean> = { decisions: useDecOn(), raid: useRaidOn(), report: useRepOn(), roadmap: useRmOn() };
  return (Object.keys(on) as PlanPage[]).filter(p => on[p]);
}

export function usePage(): Page {
  const set = useSettingsRoute(), item = useItemRoute() !== null, p = people.use(), decOn = useDecOn(), raidOn = useRaidOn(), repOn = useRepOn(), rmOn = useRmOn();
  const poker = useStore(s => s.v.poker), retro = useStore(s => s.v.retro), tool = useStore(s => s.v.tool), pio = useStore(s => s.v.pio), cal = useStore(s => s.v.calendar);
  const dec = useStore(s => s.v.decisions), raid = useStore(s => s.v.raid), rep = useStore(s => s.v.report), rm = useStore(s => s.v.roadmap), pf = useStore(s => s.v.portfolio);
  const cur = useStore(s => s.cur) !== null, calOn = moduleOn(p, 'calendar');
  if (set !== null) return 'settings';
  if (item) return 'item';
  if (poker && moduleOn(p, 'poker')) return 'poker';
  if (retro && moduleOn(p, 'retros')) return 'retro';
  if (tool === 'standup' && moduleOn(p, 'standup')) return 'standup';
  if (tool === 'health' && moduleOn(p, 'health')) return 'health';
  if (tool === 'ideas' && moduleOn(p, 'ideas')) return 'ideas';
  if (tool === 'dashboard' && p) return 'dashboard';
  if (tool === 'news') return 'news';
  if (pio && calOn && moduleOn(p, 'objectives')) return 'pio';
  if (cal && calOn) return 'calendar';
  if (cur && dec && decOn) return 'decisions';
  if (cur && raid && raidOn) return 'raid';
  if (cur && rep && repOn) return 'report';
  if (cur && rm && rmOn) return 'roadmap';
  if (pf) return 'portfolio';
  return 'plan';
}
