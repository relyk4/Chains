// Where What's new sends people (#988, #990): each place a step names, through the same functions as the buttons and keys, so
// the rules for getting there (Settings' hold, modules) stay as they are.
import { meetingFor, whyNot, type Entry, type NewsPlace, type Seat, type Step } from '../model/news';
import { chatOn } from '../state/chat';
import { openItemPage } from '../state/itemRoute';
import { putOffNews, readNews } from '../state/news';
import { showObjectives } from '../state/objectives';
import type { Page } from '../state/page';
import { planModOn } from '../state/planModules';
import { showRoadmap } from '../state/roadmap';
import { leaveSettings } from '../state/route';
import { canEdit, store, toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { keepPlace, leftAt, tour } from '../state/tour';
import { goPoker, goRetros, goStandup, goView } from './commands';

/** What whoever is here may do, now. */
export function seatNow(): Seat {
  const s = store.get(), p = people.get(), plan = s.cur !== null;
  return { plan, items: plan && s.plan.S.items.length > 0, edit: plan && canEdit(s), team: !!p && p.me.team_id !== null, mouse: !window.matchMedia?.('(pointer:coarse)').matches,
    module: id => id === 'roadmap' ? planModOn(id) : moduleOn(p, id), chat: id => chatOn(p, id) };
}

const MEETINGS: readonly Page[] = ['standup', 'pio', 'poker', 'retro'];
/** Is this page the place? */
export const isPlace = (at: NewsPlace, page: Page, view: string) => at === 'meeting' ? MEETINGS.includes(page) : at === 'item' || at === 'roadmap' ? page === at : page === 'plan' && view === at;

const MEET = { standup: goStandup, objectives: () => showObjectives(), poker: goPoker, retros: goRetros };
/** Goes there. When that can't be done any more (a module turned off meanwhile, the plan emptied), it says why, and false. */
function goPlace(at: NewsPlace): boolean {
  const seat = seatNow(), why = whyNot(at, seat);
  if (why) { toast(why); return false }
  if (!leaveSettings()) return false;
  if (at === 'meeting') MEET[meetingFor(seat)!]();
  else if (at === 'roadmap') showRoadmap();
  else if (at === 'item') {
    // A task with something before it, so its page has a map to show; else any item.
    const { S, C } = store.get().plan;
    openItemPage((C.order.find(x => x.deps.length) ?? C.order[0] ?? S.items[0]!).id);
  } else goView(at);
  return true;
}

/** Shows a step, going to its place unless that is where we are. */
export function goStep(id: string, steps: readonly Step[], step: number, from: Page) {
  const to = steps[step]; if (!to) return;
  if (!isPlace(to.go, from, store.get().v.view) && !goPlace(to.go)) return;
  tour.set({ id, step: to.id }); keepPlace(id, to.id);
}
/** Starts an entry's tour, or carries on where it was left. steps: the ones for whoever is here. */
export function startTour({ entry, steps }: { entry: Entry; steps: readonly Step[] }, from: Page) { readNews([entry.id]); goStep(entry.id, steps, Math.max(0, steps.findIndex(s => s.id === leftAt(entry.id))), from) }
/** Ends it, and offers nothing more today. done: all of it was seen, so it starts over next time. */
export function endTour(done: boolean) { const t = tour.get(); if (!t) return; if (done) keepPlace(t.id, ''); tour.set(null); putOffNews() }
