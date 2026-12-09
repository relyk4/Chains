// Automation rules (#414): "when a task's status becomes X / it gets label L, then set status / add or remove a label /
// set the owner / clear the sprint". They run in the page right after the edit that triggered them, inside the same
// mutate(), so the edit and what the rules did are one Undo step and one save. One pass over what the edit itself
// changed: a rule's own effect never triggers another rule (or itself), so rules can't loop.
import { labKey, normLabels } from './labels';
import type { Item, Plan } from './types';

export type RuleWhen = 'status' | 'label';
export type RuleThen = 'status' | 'add' | 'drop' | 'owner' | 'unsprint';
/** when + wv (a status or a label), then + tv (a status, a label, an owner; unused for unsprint); off: kept but not run. */
export interface Rule { id: string; when: RuleWhen; wv: string; then: RuleThen; tv: string; off?: true }

export const RULE_WHEN: readonly (readonly [RuleWhen, string])[] = [['status', 'its status becomes'], ['label', 'it gets the label']];
export const RULE_THEN: readonly (readonly [RuleThen, string])[] = [['status', 'set its status to'], ['add', 'add the label'], ['drop', 'remove the label'], ['owner', 'set its owner to'], ['unsprint', 'take it out of its sprint']];
export const RULE_ST = ['todo', 'doing', 'blocked', 'done'] as const;
export const MAX_RULES = 20;
const WHENS = new Set<string>(RULE_WHEN.map(w => w[0])), THENS = new Set<string>(RULE_THEN.map(t => t[0]));

/** The plan's rules as stored: complete ones only, at most MAX_RULES; undefined for none. */
export function normRules(v: unknown, sid: (x: unknown) => string): Rule[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: Rule[] = [], seen = new Set<string>();
  for (const r of v as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object' || !WHENS.has(String(r.when)) || !THENS.has(String(r.then))) continue;
    const id = sid(r.id), when = r.when as RuleWhen, then = r.then as RuleThen;
    const wv = String(r.wv ?? '').trim().slice(0, 40), tv = String(r.tv ?? '').trim().slice(0, then === 'owner' ? 80 : 40);
    if (!id || seen.has(id) || (when === 'status' && !(RULE_ST as readonly string[]).includes(wv)) || (when === 'label' && !wv)) continue;
    if ((then === 'status' && !(RULE_ST as readonly string[]).includes(tv)) || ((then === 'add' || then === 'drop') && !tv)) continue;
    seen.add(id); out.push({ id, when, wv, then, tv: then === 'unsprint' ? '' : tv, ...r.off === true ? { off: true as const } : {} });
    if (out.length >= MAX_RULES) break;
  }
  return out.length ? out : undefined;
}

/** What rules look at, per task, before an edit. */
export type RuleSnap = Map<string, { status: string; labels: Set<string> }>;
export const ruleSnap = (S: Plan): RuleSnap => new Map(S.items.filter(i => i.type === 'task').map(i => [i.id, { status: i.status, labels: new Set((i.labels ?? []).map(labKey)) }]));

/** The field-lock group (#421) a rule's action writes to; labels aren't lockable. */
export const ruleLock = (t: RuleThen): string | null => t === 'status' ? 'status' : t === 'owner' ? 'owner' : t === 'unsprint' ? 'sprint' : null;

/** Runs the plan's rules on what changed since `before` (tasks that existed then); setStatus stamps the dates a status
 * change implies. An action writing to a group in `locked` (the field locks binding this person) is skipped and
 * listed in `skipped`, while the edit that set it off stands. Returns the tasks a rule changed. */
export function runRules(S: Plan, before: RuleSnap, setStatus: (it: Item, v: string) => void, locked: readonly string[] = [], skipped: Rule[] = []): Item[] {
  const on = (S.rules ?? []).filter(r => !r.off);
  if (!on.length) return [];
  const hit: Item[] = [];
  for (const it of S.items) {
    const b = it.type === 'task' ? before.get(it.id) : undefined;
    if (!b) continue;
    // The triggers read this edit's change only, all decided before any rule acts.
    const lab = new Set((it.labels ?? []).map(labKey)), fired = on.filter(r => r.when === 'status' ? it.status === r.wv && b.status !== r.wv : lab.has(labKey(r.wv)) && !b.labels.has(labKey(r.wv)));
    if (!fired.length) continue;
    const was = JSON.stringify(it);
    for (const r of fired) {
      const g = ruleLock(r.then);
      if (g && locked.includes(g)) { if (!skipped.includes(r)) skipped.push(r); continue }
      act(it, r, setStatus);
    }
    if (JSON.stringify(it) !== was) hit.push(it);
  }
  return hit;
}

function act(it: Item, r: Rule, setStatus: (it: Item, v: string) => void) {
  if (r.then === 'status') { if (it.status !== r.tv) setStatus(it, r.tv) }
  else if (r.then === 'add') { const l = normLabels([...it.labels ?? [], r.tv]); it.labels = l }
  else if (r.then === 'drop') { const l = (it.labels ?? []).filter(x => labKey(x) !== labKey(r.tv)); if (l.length) it.labels = l; else delete it.labels }
  else if (r.then === 'owner') { if (it.owner !== r.tv) { it.owner = r.tv; delete it.ownerId } }
  else delete it.sprint;
}
