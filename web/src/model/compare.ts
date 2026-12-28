// Baseline compare (#335): what changed between an earlier version of a plan (the baseline) and the plan now. Pure, so
// the map, Gantt, Grid and the Status report (#332) all read the same answer.
//
// comparePlans(base, now) returns:
// - items: one ItemDiff per item that was added, removed or changed, in the plan's order now, then the removed ones in
//   the baseline's order. Items that didn't change aren't listed.
// - byId: the same diffs by item id.
// - spans: the baseline's dated span [first, last] (day numbers, as tlItemDates()) of each item in both plans whose span
//   changed, for the Gantt's baseline bars.
// - totals: counts over items (see Totals).
// Steps are computed, never stored (AGENTS.md), so each plan is run through planCalc(), the plan half of recalc().
import { dn } from './core';
import { planCalc } from './compute';
import { tlItemDates } from './timeline';
import type { Computed, Item, ItemType, LinkType, Plan } from './types';

/** The date fields compared, in the order the Grid shows them. */
export const DATE_KEYS = ['startBy', 'due', 'startedOn', 'doneOn'] as const;
export type DateKey = typeof DATE_KEYS[number];

/** A text field's value in the baseline (from) and now (to); '' for empty. */
export interface FieldChange { from: string; to: string }
/** A step move. delta is to − from: positive moved later, negative earlier. */
export interface StepChange { from: number; to: number; delta: number }
/** One link (what the item waits on): the other end's id and its label in the plan it's in, the type and the lag. */
export interface LinkRef { id: string; label: string; type: LinkType; lag: number }

export interface ItemDiff {
  id: string; type: ItemType;
  /** Its name and label (outline number or ticket key) now; for a removed item, the baseline's. */
  name: string; label: string;
  /** added: not in the baseline; removed: not in the plan now; changed: in both, with at least one change below. */
  kind: 'added' | 'removed' | 'changed';
  /** Tasks, milestones and externals whose step moved. */
  step?: StepChange;
  /** Its step in the baseline, for a milestone or external that waits on nothing now and so has no step (#623). */
  unplaced?: number;
  /** Each date field that changed. */
  dates?: Partial<Record<DateKey, FieldChange>>;
  owner?: FieldChange;
  /** The stored status (todo/doing/done/blocked; an external's pending/committed/atrisk/blocked/delivered). */
  status?: FieldChange;
  /** Moved under another objective or feature: the old and new parent's labels ('' for none). */
  parent?: FieldChange;
  /** Its type changed (a task made a milestone, say): the old and new ItemType. */
  itemType?: { from: ItemType; to: ItemType };
  /** Links it has now and didn't have (a changed type or lag counts as one removed and one added). */
  linksAdded: LinkRef[];
  linksRemoved: LinkRef[];
}

export interface Totals {
  /** Items whose step moved later or earlier. */
  later: number; earlier: number;
  /** Items that had a step and have none now. */
  unplaced: number;
  added: number; removed: number;
  /** Items (in both plans) with a changed date, owner, status, parent or type, and links added or removed over all
   * items. */
  dates: number; owner: number; status: number; parent: number; itemType: number; linksAdded: number; linksRemoved: number;
  /** Items in both plans with any change. */
  changed: number;
}

export interface Comparison { items: ItemDiff[]; byId: Record<string, ItemDiff>; spans: Record<string, [number, number]>; totals: Totals }

const linkKey = (l: { id: string; type: string; lag: number }) => `${l.id} ${l.type} ${l.lag}`;
const links = (C: Computed, n: Item): LinkRef[] => C.own(n).map(l => ({ id: l.id, label: C.lbl[l.id] ?? '', type: l.type, lag: l.lag }));
const fc = (a: string | undefined, b: string | undefined): FieldChange | undefined => (a || '') === (b || '') ? undefined : { from: a || '', to: b || '' };

/** The span of an item's dates (a group: its tasks'), or null with none. */
function span(C: Computed, n: Item): [number, number] | null { const ds = tlItemDates(C, n); return ds.length ? [Math.min(...ds), Math.max(...ds)] : null }

/** Compares the baseline B with the plan now N. base may be given already computed (bc) to skip its planCalc(). */
export function comparePlans(B: Plan, N: Plan, bc?: Computed, nc?: Computed): Comparison {
  const CB = bc ?? planCalc(B), CN = nc ?? planCalc(N);
  const items: ItemDiff[] = [], byId: Record<string, ItemDiff> = {}, spans: Record<string, [number, number]> = {};
  const T: Totals = { later: 0, earlier: 0, unplaced: 0, added: 0, removed: 0, dates: 0, owner: 0, status: 0, parent: 0, itemType: 0, linksAdded: 0, linksRemoved: 0, changed: 0 };
  const put = (d: ItemDiff) => { items.push(d); byId[d.id] = d };
  for (const n of N.items) {
    const b = CB.map[n.id], la = links(CN, n);
    const base = { id: n.id, type: n.type, name: n.name, label: CN.lbl[n.id] ?? '' };
    if (!b) { T.added++; T.linksAdded += la.length; put({ ...base, kind: 'added', linksAdded: la, linksRemoved: [] }); continue }
    const d: ItemDiff = { ...base, kind: 'changed', linksAdded: [], linksRemoved: [] };
    const s0 = CB.step[n.id], s1 = CN.step[n.id];
    if (s0 && s1 === 0) { d.unplaced = s0; T.unplaced++ }
    else if (s0 !== undefined && s1 !== undefined && s0 !== s1) { d.step = { from: s0, to: s1, delta: s1 - s0 }; if (s1 > s0) T.later++; else T.earlier++ }
    // A following external's status and dates are another plan's, filled in on open (#380): not this plan's change.
    const fw = !!(b.xref || n.xref);
    for (const k of DATE_KEYS) { const c = fw ? undefined : fc(b[k], n[k]); if (c && dn(c.from) !== dn(c.to)) (d.dates ??= {})[k] = c }
    if (d.dates) T.dates++;
    d.owner = fc(b.owner, n.owner); if (d.owner) T.owner++; else delete d.owner;
    d.status = fw ? undefined : fc(b.status, n.status); if (d.status) T.status++; else delete d.status;
    if ((b.parent || '') !== (n.parent || '')) { d.parent = { from: b.parent ? CB.lbl[b.parent] ?? '' : '', to: n.parent ? CN.lbl[n.parent] ?? '' : '' }; T.parent++ }
    if (b.type !== n.type) { d.itemType = { from: b.type, to: n.type }; T.itemType++ }
    const s0s = span(CB, b), s1s = span(CN, n);
    if (s0s && (!s1s || s0s[0] !== s1s[0] || s0s[1] !== s1s[1])) spans[n.id] = s0s;
    const lb = links(CB, b), kb = new Set(lb.map(linkKey)), kn = new Set(la.map(linkKey));
    d.linksAdded = la.filter(l => !kb.has(linkKey(l))); d.linksRemoved = lb.filter(l => !kn.has(linkKey(l)));
    T.linksAdded += d.linksAdded.length; T.linksRemoved += d.linksRemoved.length;
    if (d.step || d.unplaced || d.dates || d.owner || d.status || d.parent || d.itemType || d.linksAdded.length || d.linksRemoved.length) { T.changed++; put(d) }
  }
  for (const b of B.items) {
    if (CN.map[b.id]) continue;
    const lb = links(CB, b); T.removed++; T.linksRemoved += lb.length;
    put({ id: b.id, type: b.type, name: b.name, label: CB.lbl[b.id] ?? '', kind: 'removed', linksAdded: [], linksRemoved: lb });
  }
  return { items, byId, spans, totals: T };
}

/** A step move as people read it: "+2" later, "−1" earlier (a real minus sign). */
export const stepTxt = (d: number) => (d > 0 ? '+' : '−') + Math.abs(d);
