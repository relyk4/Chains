// Where What's new sends people (#988): each place an entry names, through the same functions as the buttons and keys, so
// the rules for getting there (Settings' hold, modules) stay as they are.
import type { NewsPlace } from '../model/news';
import { openItemPage } from '../state/itemRoute';
import { showObjectives } from '../state/objectives';
import { showRoadmap } from '../state/roadmap';
import { leaveSettings } from '../state/route';
import { store } from '../state/store';
import { chatOn } from '../state/chat';
import { people } from '../state/team';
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

export function goPlace(at: NewsPlace) {
  if (at === 'meeting') meeting(); else if (at === 'item') item(); else if (at === 'roadmap') { if (leaveSettings()) showRoadmap() } else goView(at);
}
