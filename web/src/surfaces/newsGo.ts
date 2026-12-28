// Where What's new sends people (#988, #990): each place a step names, through the same functions as the buttons and keys, so
// the rules for getting there (Settings' hold, modules) stay as they are.
import type { NewsPlace, Step } from '../model/news';
import { openItemPage } from '../state/itemRoute';
import { putOffNews, readNews } from '../state/news';
import { showObjectives } from '../state/objectives';
import { showRoadmap } from '../state/roadmap';
import { leaveSettings } from '../state/route';
import type { Page } from '../state/page';
import { store } from '../state/store';
import { chatOn } from '../state/chat';
import { people } from '../state/team';
import { keepPlace, leftAt, tour } from '../state/tour';
import type { Mine } from './newsMine';
import { goPoker, goRetros, goStandup, goView } from './commands';

/** The meeting whose page has a chat to show at once; Scrum poker and Retrospectives have one once a session is open. */
function meeting() {
  const p = people.get(), on = (m: string) => chatOn(p, m);
  if (on('standup')) goStandup(); else if (on('objectives') && leaveSettings()) showObjectives(); else if (on('poker')) goPoker(); else goRetros();
}
/** A task with something before it, so its page has a map to show; else any item. */
function item() {
  const { S, C } = store.get().plan, t = C.order.find(x => x.deps.length) ?? C.order[0] ?? S.items[0];
  if (t && leaveSettings()) openItemPage(t.id);
}

const MEETINGS: readonly Page[] = ['standup', 'pio', 'poker', 'retro'];
/** Is this page the place? */
export const isPlace = (at: NewsPlace, page: Page, view: string) => at === 'meeting' ? MEETINGS.includes(page) : at === 'item' || at === 'roadmap' ? page === at : page === 'plan' && view === at;

function goPlace(at: NewsPlace) {
  if (at === 'meeting') meeting(); else if (at === 'item') item(); else if (at === 'roadmap') { if (leaveSettings()) showRoadmap() } else goView(at);
}

/** Shows a step, going to its place unless that is where we are. */
export function goStep(id: string, steps: readonly Step[], step: number, from: Page) {
  const to = steps[step]; if (!to) return;
  if (!isPlace(to.go, from, store.get().v.view)) goPlace(to.go);
  tour.set({ id, step }); keepPlace(id, step);
}
/** Starts an entry's tour, or carries on where it was left. steps: the ones for whoever is here. */
export function startTour({ entry, steps }: Mine, from: Page) { readNews([entry.id]); goStep(entry.id, steps, Math.min(leftAt(entry.id), steps.length - 1), from) }
/** Ends it, and offers nothing more today. done: all of it was seen, so it starts over next time. */
export function endTour(done: boolean) { const t = tour.get(); if (!t) return; if (done) keepPlace(t.id, 0); tour.set(null); putOffNews() }
