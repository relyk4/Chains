// Grid views (#187): the column list and view constants. Imports only fields.ts of the model, so core.ts (normView) can
// use it without an import cycle; filtering, sorting and grouping are in gridView.ts.
import type { CField, GridView, GVFilt, GVGroup, ItemType, Plan } from './types';
import { CF, cfOfKey } from './fields';

export interface GCol { k: string; l: string; w: number; d?: 1 }
/** Every Grid column, in Default's order. A column added later shows in Default and unticked in saved views. */
export const GCOLS: GCol[] = [
  { k: 'name', l: 'Name', w: 0 }, { k: 'key', l: 'Ticket', w: 110 }, { k: 'kind', l: 'Type', w: 120 }, { k: 'parent', l: 'Parent', w: 180 }, { k: 'owner', l: 'Owner', w: 130 },
  { k: 'status', l: 'Status', w: 150 }, { k: 'startBy', l: 'Target start', w: 112, d: 1 }, { k: 'due', l: 'Target end', w: 112, d: 1 }, { k: 'startedOn', l: 'Actual start', w: 112, d: 1 }, { k: 'doneOn', l: 'Actual end', w: 112, d: 1 },
  { k: 'rel', l: 'Release', w: 150 }, { k: 'pi', l: 'PI', w: 110 }, { k: 'sprint', l: 'Sprint', w: 130 }, { k: 'labels', l: 'Labels', w: 160 }, { k: 'deps', l: 'Depends on', w: 230 }, { k: 'step', l: 'Step', w: 64 }, { k: 'prio', l: 'Priority', w: 84 }, { k: 'score', l: 'Score', w: 84 }, { k: 'sp', l: 'Story points', w: 96 }, { k: 'est', l: 'Estimate', w: 90 }, { k: 'logged', l: 'Logged', w: 90 }, { k: 'left', l: 'Remaining', w: 100 }, { k: 'check', l: 'Checklist', w: 96 }, { k: 'flags', l: 'Flags', w: 190 }, { k: 'notes', l: 'Notes', w: 280 }];
/** Null prototype: a stored key like 'toString' or '__proto__' finds nothing. */
export const GCOL: Record<string, GCol> = Object.assign(Object.create(null) as Record<string, GCol>, Object.fromEntries(GCOLS.map(c => [c.k, c])));
/** A column's width limits when dragged; the Name column keeps its own (#91). */
export const CWMIN = 48, CWMAX = 800;

export const GROUPS: [GVGroup, string][] = [['tree', 'Breakdown'], ['none', 'None'], ['owner', 'Owner'], ['status', 'Status'], ['rel', 'Release'], ['step', 'Step'], ['pi', 'PI'], ['sprint', 'Sprint'], ['label', 'Label']];
/** Status keys in the order filters and groups list them: tasks', then milestones', then external items'. */
export const ST_KEYS = ['ready', 'waiting', 'doing', 'blocked', 'done', 'open', 'reached', 'pending', 'committed', 'atrisk', 'delivered'];
export const TYPE_KEYS: ItemType[] = ['obj', 'feat', 'task', 'ms', 'ext'];
export const DUES: [Exclude<GVFilt['due'], undefined>, string][] = [['overdue', 'Past it'], ['week', 'This week'], ['2w', 'Next 2 weeks'], ['range', 'Between dates'], ['none', 'None']];
export const FLAGS: [string, string][] = [['late', 'Late'], ['risk', 'At risk'], ['blocked', 'Blocked'], ['held', 'Held up']];

export const DEFAULT_ID = 'default';
export const DEFAULT_VIEW: GridView = { id: DEFAULT_ID, name: 'Default', cols: GCOLS.map(c => ({ k: c.k })), sort: [], filt: {}, group: 'tree' };
/** A custom field's column (#360): its name as the header, dates in a date picker. */
const cfCol = (f: CField): GCol => ({ k: CF + f.id, l: f.name, w: f.type === 'text' ? 200 : 130, ...(f.type === 'date' ? { d: 1 as const } : {}) });
/** A column by key: a Grid column, or a custom field the plan has; undefined for a field since removed. */
export function gcol(S: Plan, k: string): GCol | undefined { if (GCOL[k]) return k === 'score' && !S.score ? undefined : GCOL[k]; const f = cfOfKey(S, k); return f && cfCol(f) }
/** Every column the plan can show: the Grid's (Score only with a scoring model, #388), then its custom fields'. */
export function allCols(S: Plan): GCol[] { const g = S.score ? GCOLS : GCOLS.filter(c => c.k !== 'score'); return S.fields?.length ? [...g, ...S.fields.map(cfCol)] : g }
// Keyed by the fields list itself: every change to the fields replaces the list (CustomFields.tsx, sync), never edits it.
const defs = new WeakMap<CField[], GridView>();
/** Default for this plan: every column, its custom fields last. The same object while the fields list is. */
export function defaultView(S: Plan): GridView {
  const fs = S.fields; if (!fs?.length) return DEFAULT_VIEW;
  let v = defs.get(fs); if (!v) { v = { ...DEFAULT_VIEW, cols: [...DEFAULT_VIEW.cols, ...fs.map(f => ({ k: CF + f.id }))] }; defs.set(fs, v) }
  return v;
}

/** Whether two views show the same thing (their id and name aside). */
export const sameView = (a: GridView, b: GridView) => JSON.stringify([a.cols, a.sort, a.filt, a.group, a.wrap ?? null, !!a.dense]) === JSON.stringify([b.cols, b.sort, b.filt, b.group, b.wrap ?? null, !!b.dense]);
export const filtCount = (f: GVFilt) => (f.status ? 1 : 0) + (f.type ? 1 : 0) + (f.owner ? 1 : 0) + (f.rel ? 1 : 0) + (f.under ? 1 : 0) + (f.pi ? 1 : 0) + (f.sprint ? 1 : 0) + (f.label ? 1 : 0) + (f.st ? 1 : 0) + (f.q ? 1 : 0) + (f.due ? 1 : 0) + (f.flags ? 1 : 0) + (f.text ? 1 : 0);

