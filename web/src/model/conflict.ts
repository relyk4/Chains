// What a copy of a plan changed since the copy it started from (#690), for the conflict dialog to say what differs
// between the saved copy and this page's: which items, which fields, from what to what. Pure.
import { DATE_LABELS, VIEW_KEYS } from '../../../shared/plan';
import { XSL } from './core';
import { DEF_ST } from './statuses';
import type { Plan } from './types';

/** One change: the item (id '' for the plan itself), its name, the field's name, and the values before and after
 * ('' for an item added or deleted, whose `field` says so). */
export interface Delta { id: string; name: string; field: string; from: string; to: string }

/** Item fields by the words the page uses; any other changed field reads "Other details". */
const FIELD: Record<string, string> = {
  name: 'Name', owner: 'Owner', status: 'Status', st: 'Status', ...DATE_LABELS, notes: 'Notes', blocker: 'External blocker',
  deps: 'Dependencies', parent: 'Place', after: 'Place', rel: 'Release', sp: 'Story points', pi: 'PI', sprint: 'Sprint', labels: 'Labels',
  target: 'Target', key: 'Ticket key', team: 'Team', check: 'Checklist', custom: 'Custom fields', est: 'Estimate', left: 'Left', earliest: 'Step', gate: 'Step',
};
/** Plan fields other than items, by name; any other reads "Plan settings". */
const PLAN: Record<string, string> = {
  title: 'Plan name', releases: 'Releases', prio: 'Priority order', decisions: 'Decision log', raid: 'Risks & issues', roadmap: 'High-level roadmap',
  fields: 'Custom fields', statuses: 'Statuses', filters: 'Saved filters', gridViews: 'Grid views', rules: 'Automation rules',
};
/** Not told: view state, and what live sync keeps for itself on an item (synced). */
const SKIP = new Set<string>(['items', 'collapsed', 'synced', ...VIEW_KEYS]);
const MAX = 60;

/** A value as a short line of text. */
function say(k: string, v: unknown): string {
  if (v === undefined || v === null || v === '' || Array.isArray(v) && !v.length) return 'nothing';
  const s = k === 'status' && typeof v === 'string' ? DEF_ST.find(x => x.id === v)?.name ?? XSL[v] ?? v : typeof v === 'string' ? v : Array.isArray(v) && v.every(x => typeof x === 'string') ? v.join(', ') : 'changed';
  return s.length > MAX ? s.slice(0, MAX - 1) + '…' : s;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

/** What `next` changed from `base`: per item, each field (several fields under one name count once), then items added
 * and deleted, then plan-wide parts. */
export function planDelta(base: Plan, next: Plan): Delta[] {
  const was = new Map(base.items.map(i => [i.id, i])), now = new Set(next.items.map(i => i.id)), out: Delta[] = [];
  for (const i of next.items) {
    const o = was.get(i.id);
    if (!o) { out.push({ id: i.id, name: i.name, field: 'Added', from: '', to: '' }); continue }
    const a = new Map<string, unknown>(Object.entries(o)), b = new Map<string, unknown>(Object.entries(i)), seen = new Set<string>();
    for (const k of new Set([...a.keys(), ...b.keys()])) {
      if (SKIP.has(k) || same(a.get(k), b.get(k))) continue;
      const field = FIELD[k] ?? 'Other details';
      if (seen.has(field)) continue; seen.add(field);
      out.push({ id: i.id, name: o.name, field, from: say(k, a.get(k)), to: say(k, b.get(k)) });
    }
  }
  for (const o of base.items) if (!now.has(o.id)) out.push({ id: o.id, name: o.name, field: 'Deleted', from: '', to: '' });
  const a = new Map<string, unknown>(Object.entries(base)), b = new Map<string, unknown>(Object.entries(next)), seen = new Set<string>();
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    if (SKIP.has(k) || same(a.get(k), b.get(k))) continue;
    const field = PLAN[k] ?? 'Plan settings';
    if (seen.has(field)) continue; seen.add(field);
    out.push(k === 'title' ? { id: '', name: '', field, from: say(k, a.get(k)), to: say(k, b.get(k)) } : { id: '', name: '', field, from: '', to: '' });
  }
  return out;
}
