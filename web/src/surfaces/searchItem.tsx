// Search's second and third steps (#994): what you can do with one item, then the values for a status, an owner, a sprint
// or a link. Backspace on an empty box goes a step back (Search.tsx). Each pick is one plan edit, one Undo step, by the
// same rules as the Grid's cells.
import type { ReactNode } from 'react';
import { planOwners, ownKey } from '../model/compute';
import { linkChoices, statusChoices, statusNow } from '../model/choices';
import { cellEditable } from '../model/gridEdit';
import { rankHits } from '../model/search';
import { setLink } from '../model/tlPick';
import type { Computed, Item, Plan } from '../model/types';
import { go } from '../state/items';
import { openItemPage } from '../state/itemRoute';
import { putCell } from '../state/cells';
import { calNames, sprintLbl } from '../state/planCal';
import { KEY } from '../state/shortcuts';
import { canEdit, mutate, newestToast, store, toast, undoThis } from '../state/store';
import { Avatar } from '../ui/Avatar';
import { sprintOpts } from './bkPickers';
import { delAsk, delText, editSel, openSel, planShown } from './commands';
import { capped, ico, leave, planOpt, type Ctx, type Group, type Opt } from './searchGroups';

type Step = 'status' | 'owner' | 'sprint' | 'link';
/** Which item, and which of its values is being picked; no step: its actions. from: the step before was the search, not the actions. */
export interface At { id: string; step?: Step; direct?: boolean }

export const itemName = (C: Computed, n: Item) => `${C.lbl[n.id] ?? ''} ${n.name || 'Untitled'}`.trim();
const ownerWord = (n: Item) => (n.type === 'ext' ? 'contact' : 'owner');
/** What the step asks, above the box. */
export function stepTitle(C: Computed, n: Item, step: Step | undefined) {
  const at = C.lbl[n.id] || n.name || 'this item';
  return !step ? `Actions for ${itemName(C, n)}` : step === 'link' ? `What does ${at} wait on?` : `${step === 'status' ? 'Status' : step === 'sprint' ? 'Sprint' : n.type === 'ext' ? 'Contact' : 'Owner'} of ${itemName(C, n)}`;
}
/** The heading over each step's rows; what they are for stands above the box. */
const HEAD: Record<Step | 'do', string> = { do: 'Actions', status: 'Statuses', owner: 'People', sprint: 'Sprints', link: 'Items' };
export const STEP_HINT: Record<Step, string> = { status: 'Pick a status', owner: 'Pick or type a name', sprint: 'Pick a sprint', link: 'Search for the item it waits on' };

/** Runs an edit; when it went in, says what it did, with Undo. An edit that was refused has said why itself. */
function edit(run: () => unknown, say: string) {
  const { plan, toasts } = store.get();
  run();
  const s = store.get();
  // The edit changes S in place; plan itself is new after each one.
  if (s.plan !== plan && newestToast(s.toasts)?.n === newestToast(toasts)?.n) toast(say, { label: 'Undo', run: undoThis(say.replace(/\.$/, '')) });
}

/** The steps an item offers: its fields that can be changed here, by the Grid's own rule. selected: the keys act on it. */
export function stepsOf(C: Computed, n: Item, on: (step: Step) => void, selected = false): Opt[] {
  if (!canEdit(store.get())) return [];
  const { S } = store.get().plan, can = (k: string) => cellEditable(n, k, false), at = C.lbl[n.id] || n.name;
  const row = (step: Step, icon: string, name: string, st: string, kbd?: string): Opt => ({ key: 'do-' + step, icon: ico(icon), name, st, kbd, next: true, label: `${name} ${at}${st ? ', now ' + st : ''}`, run: () => on(step) });
  return [
    ...(can('status') ? [row('status', 'status', 'Change status…', statusChoices(S, n).find(x => x.v === statusNow(S, n))?.l ?? '')] : []),
    ...(can('owner') ? [row('owner', 'user', `Change ${ownerWord(n)}…`, n.owner || 'No one')] : []),
    ...(can('sprint') ? [row('sprint', 'calendar', 'Move to sprint…', n.sprint ? sprintLbl(calNames.get(), n.sprint) : 'No sprint')] : []),
    ...(can('deps') ? [row('link', 'link', 'Add a link…', '', selected ? KEY.link : undefined)] : []),
  ];
}

/** The rows for the item search was opened on. Each acts on that one, whatever is selected by the time it is picked. */
export function selRows(runCmd: Ctx['runCmd'], C: Computed, n: Item, on: (step: Step) => void): Opt[] {
  const row = (key: string, icon: string, name: string, kbd: string, run: () => void): Opt => ({ key: 'sel-' + key, icon: ico(icon), name, kbd, label: `${name}: ${itemName(C, n)}`, run: () => runCmd(run) });
  return [
    ...(planShown() ? [row('open', 'pencil', 'Open the selection', 'Enter', () => openSel(n.id)), row('edit', 'panel', 'Edit the selection', KEY.edit, () => editSel(n.id))] : []),
    ...stepsOf(C, n, on, true),
    ...(canEdit(store.get()) ? [row('del', 'trash', 'Delete the selection', KEY.del, () => delAsk.set(n.id))] : []),
  ];
}

function actions(ctx: Ctx, C: Computed, n: Item, to: (at: At) => void): Opt[] {
  const ed = canEdit(store.get());
  return [
    { key: 'do-open', icon: ico('panel'), name: 'Open', kbd: 'Enter', label: `Open ${itemName(C, n)}`, run: () => leave(ctx.close, () => { go(n.id); setTimeout(() => document.getElementById('f-name')?.focus()) }) },
    { key: 'do-page', icon: ico('maximize'), name: 'Open its page', label: `Open the page of ${itemName(C, n)}`, run: () => leave(ctx.close, () => openItemPage(n.id)) },
    ...stepsOf(C, n, step => to({ id: n.id, step })),
    ...(ed ? [{ key: 'do-del', icon: ico('trash'), name: `${delText(n.id)}…`, kbd: KEY.del, label: `${delText(n.id)}…`, run: () => ctx.runCmd(() => delAsk.set(n.id)) }] : []),
  ];
}

const has = (ws: readonly string[], s: string) => { const t = s.toLowerCase(); return ws.every(w => t.includes(w)) };
/** The step's rows for what is typed. */
export function itemGroups(ctx: Ctx, C: Computed, S: Plan, at: At, to: (at: At) => void): Group[] {
  const n = C.map[at.id]; if (!n) return [{ key: 'it', title: 'Actions', total: 0, rows: [], note: 'This item is no longer in the plan, so nothing was changed.' }];
  const id = n.id, code = C.lbl[id] || n.name, typed = ctx.q.trim(), ws = typed.toLowerCase().split(/\s+/).filter(Boolean), title = HEAD[at.step ?? 'do'];
  const one = (key: string, icon: ReactNode, name: string, on: boolean, run: () => void): Opt => ({ key, icon, name, on, label: on ? `${name}, now` : name, run: () => { ctx.done(); if (!on) run() } });
  const put = (k: Step, v: string, l: string) => () => edit(() => putCell(id, k, v), `${code}: ${l}.`);
  const group = (rows: Opt[], note = 'Nothing matches.'): Group[] => [rows.length ? capped('it', title, rows, o => o, ctx) : { key: 'it', title, total: 0, rows: [], note }];
  if (!at.step) return group(actions(ctx, C, n, to).filter(o => has(ws, o.name)));
  if (at.step === 'status') {
    const cur = statusNow(S, n);
    return group(statusChoices(S, n).filter(x => has(ws, x.l)).map(x => one('v' + x.v, <span className="qf-ic"><span className={x.mark}></span></span>, x.l, x.v === cur, put('status', x.v, x.l))));
  }
  if (at.step === 'owner') {
    const ps = store.get().ownerOut?.people, all = planOwners(C, ps?.map(p => p.name)), cur = ownKey(n.owner);
    const rows = all.filter(o => has(ws, o)).map(o => one('v' + o, <Avatar name={o} size="sm" who={ps?.find(p => p.name === o)?.id ?? null} />, o, ownKey(o) === cur, put('owner', o, `now with ${o}`)));
    if (!ws.length || has(ws, 'No one')) rows.push(one('v', ico('user'), 'No one', !cur, put('owner', '', `no ${ownerWord(n)}`)));
    if (typed && !all.some(o => ownKey(o) === ownKey(typed))) rows.push(one('+', ico('plus'), `Use “${typed}”`, false, put('owner', typed, `now with ${typed}`)));
    return group(rows);
  }
  if (at.step === 'sprint') {
    const cur = n.sprint ?? '', own = sprintOpts(calNames.get(), cur);
    const opts = own ?? [...[...new Set(S.items.flatMap(i => i.sprint ? [i.sprint] : []))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(s => ({ v: s, l: s })), { v: '', l: 'No sprint' }];
    const rows = opts.filter(o => has(ws, o.l)).map(o => one('v' + o.v, ico(o.v ? 'calendar' : 'x'), o.l, o.v === cur, put('sprint', o.v, o.v ? `in ${o.l}` : 'in no sprint')));
    // Without the team's Calendar a sprint is free text, as in the editor.
    if (!own && typed && !opts.some(o => ownKey(o.l) === ownKey(typed))) rows.push(one('+', ico('plus'), `Use “${typed}”`, false, put('sprint', typed, `in ${typed}`)));
    return group(rows);
  }
  const { list, loops } = linkChoices(C, n), ok = new Set(list.flatMap(t => loops.has(t.id) || n.deps.some(l => l.id === t.id) ? [] : [t.id]));
  const hits = rankHits(ctx.pool.filter(h => h.kind === 'item' && ok.has(h.id)), ctx.query);
  if (!hits.length) return group([], ws.length ? 'Nothing it can wait on matches.' : 'There is nothing else for it to wait on.');
  return [capped('it', title, hits, h => ({ ...planOpt(h, ctx), item: undefined, run: () => { ctx.done(); edit(() => mutate(S => setLink(S, id, h.id, 'FS')), `${code} now waits on ${h.code || h.name}.`) } }), ctx)];
}
