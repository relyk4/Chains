// What the page says after loading someone else's save of the open plan.
import { norm } from './core';
import { spText } from './poker';
import type { Plan } from './types';

/** Who a save is by when nobody gave a name: the page's own stand-in, the server's, or none. */
export const NAMELESS: ReadonlySet<string> = new Set(['me', 'unknown', '']);
/** A plan's content as norm() writes it, whatever order its fields were set in. */
const whole = (p: Plan) => JSON.stringify(norm(JSON.parse(JSON.stringify(p))));

/** The message for a save by `by` that turned `was` into `now`; null when there is nothing to say. A Scrum poker save
 * (#157) is by "Mo via Scrum poker" and names its points; points saved and taken back between two checks changed nothing
 * (#647). now: with this page's view state. */
export function pulledSay(was: Plan, now: Plan, by: string | undefined, time: string): string | null {
  const pk = /^(.+) via Scrum poker/.exec(by ?? '')?.[1];
  if (pk !== undefined) {
    if (whole(was) === whole(now)) return null;
    const old = new Map(was.items.map(i => [i.id, i.sp])), sp = now.items.filter(i => i.sp !== old.get(i.id));
    if (sp.length === 1) return sp[0]!.sp === undefined ? `${pk} cleared the points via Scrum poker` : `${pk} set ${spText(sp[0]!.sp)} SP via Scrum poker`;
  }
  const who = pk ?? by;
  return `Updated with ${who && !NAMELESS.has(who) ? who + "'s" : "someone else's"} changes (${time})`;
}
