// Automation rules (#414): after every plan edit, the plan's rules act on what that edit changed, in the same Undo step.
import { ruleSnap, runRules } from '../model/rules';
import { stampStatus } from '../surfaces/ItemEditor';
import { afterEdit, toast } from './store';

afterEdit(before => {
  if (!before.rules?.length) return () => {};
  const snap = ruleSnap(before);
  return S => {
    const hit = runRules(S, snap, stampStatus);
    if (hit.length) toast(hit.length === 1 ? `A rule changed "${hit[0]!.name || 'Untitled'}"` : `Rules changed ${hit.length} tasks`);
  };
});
