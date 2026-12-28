// Every item of a plan in one list, for the pickers that offer them all.
import { KIND } from './core';
import type { Computed, Item } from './types';

/** Milestones, externals, then the tree: each objective, its features and their tasks. */
export function outline(C: Computed): Item[] {
  const out: Item[] = [...C.mss, ...C.exts], seen = new Set(out.map(i => i.id));
  const walk = (p: string) => { for (const n of C.kids[p] ?? []) { if (!seen.has(n.id)) { seen.add(n.id); out.push(n) } walk(n.id) } };
  walk('root');
  return out;
}
/** An item in a plain list of names: its ID, its name and, for all but a task, what it is. */
export const outlineLabel = (C: Computed, it: Item) =>
  `${C.lbl[it.id] ? C.lbl[it.id] + ' ' : ''}${it.name || 'Untitled'}${it.type === 'task' ? '' : ` · ${KIND[it.type]}`}`;
