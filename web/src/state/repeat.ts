// Recurring tasks (#413): after every plan edit, a repeating task just marked done gets its next copy, in the same Undo
// step. Sprints advance along the plan team's Calendar when it has one.
import { spawnRepeats } from '../model/repeat';
import { calNames } from './planCal';
import { afterEdit, toast } from './store';

afterEdit(S => {
  const cs = spawnRepeats(S, calNames.get()?.sprints ?? null);
  if (cs.length) toast(cs.length === 1 ? `Added the next "${cs[0]!.name || 'Untitled'}": it repeats` : `Added the next copy of ${cs.length} repeating tasks`);
});
