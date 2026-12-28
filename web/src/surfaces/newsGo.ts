// Where What's new sends people (#988): each place an entry names, through the same functions as the buttons and keys, so
// the rules for getting there (Settings' hold, modules) stay as they are.
import { meetingFor, whyNot, type NewsPlace, type Seat } from '../model/news';
import { chatOn } from '../state/chat';
import { openItemPage } from '../state/itemRoute';
import { showObjectives } from '../state/objectives';
import { planModOn } from '../state/planModules';
import { showRoadmap } from '../state/roadmap';
import { leaveSettings } from '../state/route';
import { canEdit, store, toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { goPoker, goRetros, goStandup, goView } from './commands';

/** What whoever is here may do, now. */
export function seatNow(): Seat {
  const s = store.get(), p = people.get(), plan = s.cur !== null;
  return { plan, items: plan && s.plan.S.items.length > 0, edit: plan && canEdit(s), team: !!p && p.me.team_id !== null, mouse: !window.matchMedia?.('(pointer:coarse)').matches,
    module: id => id === 'roadmap' ? planModOn(id) : moduleOn(p, id), chat: id => chatOn(p, id) };
}

const MEET = { standup: goStandup, objectives: () => showObjectives(), poker: goPoker, retros: goRetros };
/** Goes there. When that can't be done any more (a module turned off meanwhile, the plan emptied), it says why. */
export function goPlace(at: NewsPlace) {
  const seat = seatNow(), why = whyNot(at, seat);
  if (why) { toast(why); return }
  if (!leaveSettings()) return;
  if (at === 'meeting') MEET[meetingFor(seat)!]();
  else if (at === 'roadmap') showRoadmap();
  else if (at === 'item') {
    // A task with something before it, so its page has a map to show; else any item.
    const { S, C } = store.get().plan;
    openItemPage((C.order.find(x => x.deps.length) ?? C.order[0] ?? S.items[0]!).id);
  } else goView(at);
}
