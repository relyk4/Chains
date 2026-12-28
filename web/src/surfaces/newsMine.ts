// Which of What's new's entries (#988) are for whoever is here, on the plan that is open.
import { ENTRIES, suits, unread, type Entry, type Seat, type Step } from '../model/news';
import { chatOn } from '../state/chat';
import { useCanEdit, useStore } from '../state/hooks';
import { news } from '../state/news';
import { usePlanModOn } from '../state/planModules';
import { moduleOn, people } from '../state/team';

const CHATS = ['poker', 'retros', 'standup', 'objectives'];
/** An entry for you, with the steps of its tour that are. */
export interface Mine { entry: Entry; steps: Step[] }
/** The entries for you, oldest first, and which of them are new to you. */
export function useNews(): { mine: Mine[]; fresh: Set<string> } {
  const p = people.use(), seen = news.use(), plan = useStore(s => s.cur !== null), edit = useCanEdit(), rm = usePlanModOn('roadmap');
  // Asked once a render: a tablet that gains a mouse is read again as anything else changes.
  const seat: Seat = { plan, edit: plan && edit, team: !!p && p.me.team_id !== null, mouse: !window.matchMedia?.('(pointer:coarse)').matches,
    chat: CHATS.some(m => moduleOn(p, m) && chatOn(p, m)), module: id => id === 'roadmap' ? rm : moduleOn(p, id) };
  const mine = ENTRIES.filter(e => suits(e.need, seat)).map(entry => ({ entry, steps: entry.steps.filter(s => !s.need || suits(s.need, seat)) })), all = unread(ENTRIES, seen);
  return { mine, fresh: new Set(mine.filter(m => all.has(m.entry.id)).map(m => m.entry.id)) };
}
