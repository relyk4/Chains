// Tasks whose owner is out (#200): which tasks of a plan to flag, from the server's GET /api/ooo/out. Pure, no DOM.
import { outIn, ownerOf, taskSpan, type OutRun } from '../../../shared/ownerout';
import { dn, fr } from './core';
import type { Plan } from './types';

export interface OutPerson { id: number; name: string; login: string }
/** GET /api/ooo/out: on, the admin's switch; the people the user may see; their runs of days out from today. */
export interface OwnerOutData { on: boolean; today: string; sprint: { name: string; start: string; end: string } | null; people: OutPerson[]; out: OutRun[] }

const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
/** The same but for capitals and spaces. */
export const sameText = (a: string, b: string) => plain(a) === plain(b);
/** What an owner box's list offers for each person: their name, with the sign-in id when two share it. */
export function ownerChoices(ps: readonly OutPerson[]): { p: OutPerson; v: string }[] {
  const n = new Map<string, number>();
  for (const p of ps) n.set(plain(p.name), (n.get(plain(p.name)) ?? 0) + 1);
  return ps.map(p => ({ p, v: n.get(plain(p.name))! > 1 ? `${p.name} (${p.login})` : p.name }));
}
/** The owner a typed or picked text means, whatever its capitals and spaces: a person (`was`, the one linked now, when
 * several share the name), else the text itself. */
export function readOwner(text: string, ps: readonly OutPerson[], was?: number): { owner: string; id?: number } {
  const k = plain(text), same = ps.filter(p => plain(p.name) === k);
  const p = ownerChoices(ps).find(c => plain(c.v) === k && c.v !== c.p.name)?.p ?? same.find(p => p.id === was) ?? same[0];
  return p ? { owner: p.name, id: p.id } : { owner: text.trim() };
}

const NONE: ReadonlyMap<string, string> = new Map();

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
