// Plans can share a name (two "Sample plan"s); plan pickers tell those apart by when each was last updated.
import type { PlanMeta } from './api';
import { dtFmt } from './store';

type P = Pick<PlanMeta, 'id' | 'name' | 'updated'>;
const key = (name: string) => name.trim().toLowerCase() || 'untitled plan';

/** For a plan whose name another of `plans` shares, "updated Dec 10 5:50 PM"; for any other, ''. */
export function planDupNote(plans: readonly P[]): (p: P) => string {
  const n = new Map<string, number>();
  for (const p of plans) n.set(key(p.name), (n.get(key(p.name)) ?? 0) + 1);
  return p => (n.get(key(p.name)) ?? 0) > 1 ? `updated ${dtFmt(p.updated)}` : '';
}

/** Options for a one-line picker (Select): each plan's name, with the note after it when the name is shared. */
export function planOptions(plans: readonly P[]) {
  const note = planDupNote(plans);
  return plans.map(p => { const d = note(p); return { v: p.id, l: (p.name || 'Untitled plan') + (d ? ` · ${d}` : '') } });
}
