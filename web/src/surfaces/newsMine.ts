// Which of What's new's entries (#988) are for whoever is here, on the plan that is open.
import { ENTRIES, stepsFor, unread, type Entry, type Step } from '../model/news';
import { useCanEdit, useStore } from '../state/hooks';
import { news } from '../state/news';
import { usePlanModOn } from '../state/planModules';
import { people } from '../state/team';
import { seatNow } from './newsGo';

/** An entry for you, with the steps of its tour that are. */
export interface Mine { entry: Entry; steps: Step[] }
/** The entries for you, oldest first, and which of them are new to you. */
export function useNews(): { mine: Mine[]; fresh: Set<string> } {
  const seen = news.use();
  // What seatNow() reads: it is asked again when any of it changes.
  people.use(); useCanEdit(); usePlanModOn('roadmap'); useStore(s => s.cur !== null && s.plan.S.items.length > 0); useStore(s => s.cur !== null);
  const seat = seatNow(), all = unread(ENTRIES, seen), mine = ENTRIES.map(entry => ({ entry, steps: stepsFor(entry, seat) })).filter(m => m.steps.length);
  return { mine, fresh: new Set(mine.filter(m => all.has(m.entry.id)).map(m => m.entry.id)) };
}
