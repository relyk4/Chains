// Presence (#418, decision 151): who else has a plan open, from the page's own poll of the plan list. Each poll names
// the plan the page shows (GET /api/plans?open=<id>); a person counts as there until their page misses a few polls.
// Kept in memory only: nothing is written, and a restart starts empty. Only behind a sign-in, since without one there
// is nobody to name; and the list holds only plans you can view, so presence never shows on a hidden plan.
import type { Person } from "./access";

/** Seconds a person stays present after their page's last poll: three 10-second polls, and some slack. */
export const PRESENT_S = 35;

const open = new Map<string, Map<number, { name: string; at: number }>>();

/** Records that `me`'s page shows plan pid now, and only that plan (one page per person: the latest poll wins). Each
 * call sweeps out everyone whose page stopped polling, on every plan, so the map never outgrows who is really there. */
export function present(pid: string, me: Person, at: number) {
  for (const [k, m] of open) {
    for (const [id, v] of m) if (at - v.at > PRESENT_S || (id === me.id && k !== pid)) m.delete(id);
    if (!m.size) open.delete(k);
  }
  let m = open.get(pid);
  if (!m) { m = new Map(); open.set(pid, m) }
  m.set(me.id, { name: me.name || me.login, at });
}

/** A plan archived or deleted: nobody is on it any more. */
export function forget(pid: string) { open.delete(pid) }

/** Everyone else whose page showed pid within PRESENT_S, by name, who may still view it (sees: by person id; access
 * can change while they sit there). */
export function viewers(pid: string, me: Person, at: number, sees: (id: number) => boolean): { id: number; name: string }[] {
  const m = open.get(pid);
  if (!m) return [];
  const out: { id: number; name: string }[] = [];
  for (const [id, v] of m) if (id !== me.id && at - v.at <= PRESENT_S && sees(id)) out.push({ id, name: v.name });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

