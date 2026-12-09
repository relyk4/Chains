// Automation rules (#414): after every plan edit, the plan's rules act on what that edit changed, in the same Undo step.
// For someone bound by field locks (#421), an action on a locked group is skipped (the edit itself stands) and said.
import { stampStatus } from '../model/core';
import { statuses } from '../model/statuses';
import { RULE_THEN, ruleSnap, runRules, type Rule } from '../model/rules';
import { afterEdit, store, toast } from './store';

const say = (r: Rule) => `${RULE_THEN.find(t => t[0] === r.then)![1]}${r.tv ? ' ' + r.tv : ''}`;

afterEdit(before => {
  if (!before.rules?.length) return () => {};
  const snap = ruleSnap(before), cur = store.get().cur, locked = cur?.my === 'edit' ? cur.locks ?? [] : [];
  return S => {
    const skipped: Rule[] = [], hit = runRules(S, snap, (it, v) => stampStatus(it, v, statuses(S)), locked, skipped);
    if (skipped.length) toast(`A rule couldn't ${skipped.map(say).join(', ')}: that field is locked on this plan`);
    else if (hit.length) toast(hit.length === 1 ? `A rule changed "${hit[0]!.name || 'Untitled'}"` : `Rules changed ${hit.length} tasks`);
  };
});
