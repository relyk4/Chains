// Which screen fills the main area. View flags can be on together (the Calendar stays set under a Decision log), so
// App and the rail both read this one answer: the screen shown and the one rail row marked as the page (#514).
import { useDecOn } from './decisions';
import { useStore } from './hooks';
import { useRaidOn } from './raid';
import { useRepOn } from './report';
import { useRmOn } from './roadmap';
import { useItemRoute } from './itemRoute';
import { useSettingsRoute } from './route';
import { moduleOn, people } from './team';

export type Page = 'settings' | 'item' | 'poker' | 'retro' | 'standup' | 'health' | 'ideas' | 'dashboard' | 'news' | 'pio' | 'calendar' | 'decisions' | 'raid' | 'report' | 'roadmap' | 'portfolio' | 'plan';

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
