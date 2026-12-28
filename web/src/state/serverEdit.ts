// A change the server itself makes to a plan (an idea promoted, a blocker raised, a retro action made a task), while that
// plan may be open here with edits of its own.
import { flush, openPlan, store, toast } from './store';

const openHere = (plan: string) => store.get().cur?.id === plan;

/** Before the change: your unsaved edits to the plan go first, so the server's save doesn't conflict with them. False, and
 * says so, while this tab holds a save conflict over the plan: the change would only deepen it. */
export async function planReady(plan: string): Promise<boolean> {
  if (!openHere(plan)) return true;
  await flush();
  if (!store.get().conflict) return true;
  toast('That plan has a save conflict here; choose Load or Keep first.');
  return false;
}
/** After it: the copy open here reloads at once (its Undo starts over), and the page it was made from stays shown. */
export async function planChanged(plan: string, show: () => void, said: string) {
  const open = openHere(plan);
  if (open && await openPlan(plan)) show();
  toast(said + (open ? ' The plan was reloaded, so Undo starts over.' : ''));
}
