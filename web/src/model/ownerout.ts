// Tasks whose owner is out (#200): which tasks of a plan to flag, from the server's GET /api/ooo/out. Pure, no DOM.
import { outIn, taskSpan, type OutRun } from '../../../shared/ownerout';
import { dn, fr } from './core';
import type { Item, Plan } from './types';

export interface OutPerson { id: number; name: string; login: string }
/** GET /api/ooo/out: on, the admin's switch; the people the user may see; their runs of days out from today. */
export interface OwnerOutData { on: boolean; today: string; sprint: { name: string; start: string; end: string } | null; people: OutPerson[]; out: OutRun[] }

const NONE: ReadonlyMap<string, string> = new Map();

/** The person a task's owner is: the one picked (ownerId), else one whose name or sign-in id is the owner text exactly. */
export function ownerOf<P extends OutPerson>(it: Pick<Item, 'owner' | 'ownerId'>, people: readonly P[]): P | null {
  const o = it.owner.trim();
  return (it.ownerId !== undefined ? people.find(p => p.id === it.ownerId) : undefined)
    ?? (o ? people.find(p => p.name === o || p.login.toLowerCase() === o.toLowerCase()) : undefined) ?? null;
}

/** Each flagged task's id with its tip ("Alex is out Dec 8–12"). Empty with no data, the admin's switch off, or the
 * plan's switch off. */
export function ownerOutTips(S: Plan, d: OwnerOutData | null): ReadonlyMap<string, string> {
  if (!d?.on || S.ownerOut === false || !d.out.length) return NONE;
  const runs = new Map<number, OutRun[]>();
  for (const r of d.out) { const a = runs.get(r.person_id); if (a) a.push(r); else runs.set(r.person_id, [r]) }
  const m = new Map<string, string>();
  for (const it of S.items) {
    if (it.type !== 'task') continue;
    const p = ownerOf(it, d.people), rs = p && runs.get(p.id);
    const span = rs && taskSpan(it, d.today, d.sprint);
    const r = span && outIn(rs, span[0], span[1]);
    if (r) m.set(it.id, `${p.name} is out ${fr(dn(r.start)!, dn(r.end)!)}`);
  }
  return m.size ? m : NONE;
}
