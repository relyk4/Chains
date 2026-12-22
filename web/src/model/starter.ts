// The starter plan (#836): the small plan a person with no plans gets, private to them behind a sign-in. Its tasks are
// short lessons: each name says what to try and its notes say how. The note above the plan (Main.tsx) says where the
// notes are. Dates are set from today, as the sample's are, so one task is always late.
import { dayNum, isoDay, today } from '../../../shared/dates';
import { PAL } from '../styles/palette';
import { link, mk, nid } from './core';
import type { Item, Plan } from './types';

/** who: the signed-in person's name, which the plan is named after and restricted to; null without a sign-in. */
export function starter(who: string | null): Plan {
  const t0 = dayNum(today())!, day = (n: number) => isoDay(t0 + n), rel = nid();
  const obj = nid(), first = nid(), order = nid(), welcome = nid(), done = nid(), dated = nid(), late = nid(), wait = nid(), both = nid(), add = nid(), own = nid();
  const task = (id: string, parent: string, name: string, notes: string, o: Partial<Item> = {}) => mk(id, 'task', parent, name, { ...o, notes });
  const mine = who === null ? '' : 'Only you can see this starter plan: More > Access… shares it with other people. ';
  return {
    title: who === null ? 'Starter plan' : `${who}'s starter plan`, starter: true, msCollapsed: false, extCollapsed: false, cal: { asof: '' }, tl: { open: false, zoom: 'weeks', only: true },
    releases: [{ id: rel, name: 'First release', target: '', status: 'planned', notes: 'A release groups the features that ship together. First steps is in this one: see the Releases tab.', due: day(10), gate: null }],
    prio: [],
    items: [
      mk(obj, 'obj', null, 'Learn the basics', { notes: 'An objective is what you want to reach. Its features and their tasks say how.' }),
      mk(first, 'feat', obj, 'First steps', { color: PAL[0], rel }),
      task(welcome, first, 'Start here: read my notes', 'Each task in this plan is something to try. Its name says what, and its notes say how.\n\n'
        + 'Click a task to change it in a small box. For its notes, click the panel button at the top of that box: the panel that opens has them under Notes.\n\n'
        + 'Nothing here is real work. Change anything: Undo, the arrow in the toolbar, puts it back.', { status: 'done', startedOn: day(-1), doneOn: day(-1) }),
      task(done, first, 'Mark me done', 'Click me and set Status to Done.\n\nThe summary above the plan counts me, and a task that waits for me can start.', { due: day(3) }),
      task(dated, first, 'Give me an end date', 'Click me and pick a Target end.\n\nThen open the Gantt tab: every task with dates is a bar there. The Grid tab shows the same plan as a table.'),
      task(late, first, 'I am late: fix me', 'My target end has passed and I am not done, so I am flagged late and the summary counts me.\n\n'
        + 'Move my Target end to a day you can make, or set my Status to Done.', { status: 'doing', startBy: day(-8), due: day(-2), startedOn: day(-8) }),
      mk(order, 'feat', obj, 'Order and dependencies', { color: PAL[1] }),
      task(wait, order, 'Make me wait for a task', 'Open me in the side panel: click me, then the panel button at the top of the box. Under Depends on, choose Add link and pick Mark me done.\n\n'
        + 'A line joins us on the map and I move one step to the right, because I can\'t start until that task is done.'),
      task(both, order, 'I wait for two tasks', 'The lines on the map are dependencies. I depend on Mark me done and Give me an end date, so I sit one step after them.\n\n'
        + 'Steps are worked out from the dependencies: they are the order of the work, not dates. Finish both tasks and I am ready to start.', { deps: [link(done), link(dated)] }),
      task(add, order, 'Add a task of your own', 'Use Add in the toolbar and choose Task, or press N. It goes into the feature you selected last.\n\n'
        + 'Add also makes features, objectives, milestones and things you need from other teams.'),
      task(own, order, 'Make your own plan', 'When you have seen enough, New plan at the top of the sidebar starts an empty plan, and Import brings one in from CSV, Excel or a plan file.\n\n'
        + 'Settings > Plans and storage > New sample plan makes a bigger example that uses every feature.\n\n'
        + mine + 'When you no longer need it, More > Archive plan puts it away.'),
      mk(nid(), 'ms', null, 'Basics learned', { due: day(14), deps: [link(both), link(add)], notes: 'A milestone is a point in time. It is reached when everything it depends on is done.' }),
    ],
  };
}
