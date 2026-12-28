// What an item's status can be, and what it can wait on: one answer for the item menu, the editor and search.
import { downOf, linkBase } from './compute';
import { XS } from './core';
import { statuses, stOf } from './statuses';
import type { Computed, Item, Plan } from './types';

/** The statuses a task, milestone or external can take, in order, each with its map mark's classes. */
export function statusChoices(S: Plan, n: Item): { v: string; l: string; mark: string }[] {
  if (n.type === 'ms') return [{ v: 'todo', l: 'When links are met', mark: 'dia' }, { v: 'done', l: 'Reached', mark: 'dia reached' }];
  if (n.type === 'ext') return XS.map(([v, l]) => ({ v, l, mark: 'xq ' + v }));
  return statuses(S).map(s => ({ v: s.id, l: s.name, mark: 'dot ' + s.cat }));
}
/** The one of those it has. */
export const statusNow = (S: Plan, n: Item) => n.type === 'ms' ? n.status === 'done' ? 'done' : 'todo' : n.type === 'task' ? stOf(statuses(S), n).id : n.status;

/** The items `it` could wait on, milestones and externals first, and those among them that would close a loop. */
export function linkChoices(C: Computed, it: Item): { list: Item[]; loops: ReadonlySet<string> } {
  const base = linkBase(C, it), own = new Set(base);
  return { list: [...C.mss, ...C.exts, ...C.order].filter(t => t.id !== it.id && !own.has(t.id)), loops: downOf(C, base) };
}
