// Leaving as the person signed in: signing out, and demo sign-in's switch to another sample person.
import { auth } from './api';
import { cell } from './cell';
import { flushLayouts } from './dashboard';
import { K, LS } from './prefs';
import { flush, startOver, store, toast, unsaved } from './store';

/** Plan edits couldn't be saved: whether to leave without them (LeaveUnsaved.tsx). what: the button's words. */
export const leaveAsk = cell<{ what: string; go: () => void } | null>(null);

/** Saves what is still waiting while the server takes it as this person's, then goes. A save that needs an answer first
 * (the conflict dialog) stays; one that failed asks. */
async function leave(what: string, go: () => void) {
  await Promise.all([flush(), flushLayouts()]);
  if (store.get().conflict !== null) return;
  if (unsaved()) leaveAsk.set({ what, go }); else go();
}
export const signOut = () => leave('Sign out', () => {
  auth.logout().then(() => startOver(), (e: Error) => toast.err('Couldn\'t sign out: ' + e.message));
});
export const switchDemo = (id: string) => leave('Switch person', () => { LS.set(K.demo, id); startOver() });
