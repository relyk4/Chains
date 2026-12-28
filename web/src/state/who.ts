// People & teams for the owner, team and My work filters (#333): everyone the signed-in person may see, with their
// team, loaded with the people lists (on sign-in, a demo switch and when the team change counter moves). Null without
// a sign-in, so the team filter doesn't show and My work asks for an owner.
import type { WhoP } from '../model/types';
import { api } from './api';
import { setWho, toast } from './store';
import { people } from './team';

let asked = 0;
async function load() {
  const n = ++asked, p = people.get();
  if (!p) { setWho(null); return }
  const all = await api<WhoP[]>('GET', '/api/people');
  if (n !== asked) return;
  const pick = ({ id, name, login, team_id }: WhoP): WhoP => ({ id, name, login, team_id });
  setWho({ people: all.map(pick), me: pick(p.me) });
}
people.subscribe(() => { load().catch((e: Error) => { setWho(null); toast.err('Couldn\'t load People & teams for the filter: ' + e.message) }) });
