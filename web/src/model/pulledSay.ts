// What the page says after loading someone else's save of the open plan.
import { spText } from './poker';
import type { Plan } from './types';

/** The message for a save by `by` that turned `was` into `now`; null when there is nothing to say. A Scrum poker save
 * (#157) is by "Mo via Scrum poker" and names its points; points saved and taken back between two checks changed nothing
 * (#647). same: the two plans hold the same, view state aside. */
export function pulledSay(was: Pick<Plan, 'items'>, now: Pick<Plan, 'items'>, by: string | undefined, same: boolean, time: string): string | null {
  const pk = /^(.+) via Scrum poker/.exec(by ?? '')?.[1];
  if (pk !== undefined) {
    if (same) return null;
    const old = new Map(was.items.map(i => [i.id, i.sp])), sp = now.items.filter(i => i.sp !== old.get(i.id));
    if (sp.length === 1) return sp[0]!.sp === undefined ? `${pk} cleared the points via Scrum poker` : `${pk} set ${spText(sp[0]!.sp)} SP via Scrum poker`;
  }
  const who = pk ?? by;
  return `Updated with ${who && who !== 'me' ? who + "'s" : "someone else's"} changes (${time})`;
}
