// Tasks whose owner is out (#200): GET /api/ooo/out, loaded with the people lists (on sign-in, a demo switch and when
// the team change counter moves, #135) and after the user's own OOO changes (reloadOwnerOut from state/ooo.ts), not on
// Calendar navigation. Null without a
// sign-in or the Calendar module, so nothing is flagged.
import type { OwnerOutData } from '../model/ownerout';
import { api } from './api';
import { setOwnerOut, toast } from './store';
import { moduleOn, people } from './team';

let asked = 0;
async function load() {
  const n = ++asked;
  if (!moduleOn(people.get(), 'calendar')) { setOwnerOut(null); return }
  const d = await api<OwnerOutData>('GET', '/api/ooo/out');
  if (n === asked) setOwnerOut(d);
}
export const reloadOwnerOut = () => { load().catch((e: Error) => toast.err('Couldn\'t load who is out: ' + e.message)) };
people.subscribe(reloadOwnerOut);
