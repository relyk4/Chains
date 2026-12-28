// Adding a task from the Backlog: the toolbar's quick add (first of all) and Create task at a section's foot (#742).
import { newItem } from '../model/addAt';
import { backlogAdd, UNPLANNED } from '../model/backlog';
import type { Item } from '../model/types';
import { calNames } from '../state/planCal';
import { mutate, store, toast } from '../state/store';
import { everyTask, secName } from './bkMove';

/** Adds a task named `text` to feature `home`: ranked last in section `to`, or first of all with to null. false when
 * nothing was added (a blank name, or an edit the plan refused). */
export function addTask(text: string, home: Item, to: string | null): boolean {
  const n = text.trim(); if (!n) return false;
  const it = newItem('task'), all = everyTask(); it.name = n.slice(0, 500); it.parent = home.id;
  const done = mutate((S, C) => { if (to === null) { S.items.push(it); S.prio = [it.id, ...S.prio] } else backlogAdd(S, C, all, it, to); return true });
  if (!done) return false;
  const fs = store.get().plan.C.fs, where = `${n} added to ${home.name || 'Untitled'}`;
  toast(fs && !fs.has(it.id) ? `${where}, but the filter hides it. Clear the filter to see it.`
    : to === null ? `${where}, at the top of the backlog` : `${where}, in ${to === UNPLANNED ? 'the Backlog' : secName(to, calNames.get())}`);
  return true;
}
