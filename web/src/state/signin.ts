// Leaving as the person signed in: signing out, and demo sign-in's switch to another sample person.
import { auth } from './api';
import { flushLayouts } from './dashboard';
import { K, LS } from './prefs';
import { flush, startOver, store, toast } from './store';

/** Saves what is still waiting while the server takes it as this person's. false: the save needs an answer first (the
 * conflict dialog). */
async function settled(): Promise<boolean> {
  await Promise.all([flush(), flushLayouts()]);
  return store.get().conflict === null;
}
export async function signOut() {
  if (!await settled()) return;
  try { await auth.logout() } catch (e) { toast('Couldn\'t sign out: ' + (e as Error).message); return }
  startOver();
}
export async function switchDemo(id: string) {
  if (!await settled()) return;
  LS.set(K.demo, id);
  startOver();
}
