// Connecting tasks to a milestone or an external from the timeline (#564): the pickers' rows, why a task can't be
// connected, and the change itself. These are the real links: a milestone's Requires (its own deps) and a task's
// Depends on (a dep on the external), so nothing new is stored.
import { FOLLOWED_HINT } from '../../../shared/xref';
import { link } from './core';
import { downOf, upOf } from './compute';
import type { Computed, Item, Link, LinkType, Plan } from './types';

/** Sets item to's own link on from: null takes it off, a type adds it or changes its type, keeping the lag, state, note
 * and route it has. */
export function setLink(S: Plan, to: string, from: string, type: LinkType | null) {
  const o = S.items.find(i => i.id === to); if (!o) return;
  const l = o.deps.find(x => x.id === from);
  if (type === null) o.deps = o.deps.filter(x => x.id !== from); else if (l) l.type = type; else o.deps = [...o.deps, link(from, type)];
}
/** Connects task t to milestone or external m (type null disconnects it): a milestone requires the task, a task waits
 * on the external, to start (FS) or to finish (FF). */
export const setMark = (S: Plan, m: Item, t: string, type: 'FS' | 'FF' | null) => m.type === 'ms' ? setLink(S, m.id, t, type) : setLink(S, t, m.id, type);

/** A task's connection to m: its own link (l), or the feature whose link reaches it (via); loop: a new one would make
 * one. */
export interface MarkTask { t: Item; l: Link | undefined; via: string | null; loop: boolean }
/** Says how each task stands to m. Built once per milestone or external, then asked per task. */
export function markTasks(C: Computed, m: Item): (t: Item) => MarkTask {
  // A milestone would wait on the task, so on nothing that waits on it; a task would wait on the external, so it can't be
  // anything the external waits on.
  const bad = m.type === 'ms' ? downOf(C, [m.id]) : upOf(C, [m.id]), own = new Map((m.type === 'ms' ? C.links(m) : []).map(l => [l.id, l]));
  return t => {
    if (m.type === 'ms') return { t, l: own.get(t.id), via: null, loop: bad.has(t.id) };
    const l = C.links(t).find(l => l.id === m.id), mine = !!l && t.deps.includes(l);
    return { t, l, via: l && !mine ? t.parent : null, loop: bad.has(t.id) };
  };
}
/** Why m's connections can't be changed at all, '' when they can. */
export const markLocked = (m: Item) => m.xref ? `${FOLLOWED_HINT}. Its connections can't be changed here either.` : '';
/** Why this one task's can't, '' when it can. */
export const markWhy = (C: Computed, x: MarkTask) => x.via ? `set on feature ${C.lbl[x.via]}` : x.loop && !x.l ? 'would create a loop' : '';
/** A connection in words, for the drag's message. */
export const markSay = (C: Computed, m: Item, t: string, type: 'FS' | 'FF') => m.type === 'ms' ? `${C.lbl[m.id]} is achieved when ${C.lbl[t]} is done` : `${C.lbl[t]} can't ${type === 'FF' ? 'finish' : 'start'} until ${C.lbl[m.id]} is delivered`;
