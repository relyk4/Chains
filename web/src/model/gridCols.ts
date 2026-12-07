// Grid views (#187): the column list and view constants. Imports no other model module, so core.ts (normView) can
// use it without an import cycle; filtering, sorting and grouping are in gridView.ts.
import type { GridView, GVFilt, GVGroup, ItemType } from './types';

export interface GCol { k: string; l: string; w: number; d?: 1 }
/** Every Grid column, in Default's order. A column added later shows in Default and unticked in saved views. */
export const GCOLS: GCol[] = [
  { k: 'name', l: 'Name', w: 0 }, { k: 'key', l: 'Ticket', w: 110 }, { k: 'kind', l: 'Type', w: 120 }, { k: 'owner', l: 'Owner', w: 130 },
  { k: 'status', l: 'Status', w: 150 }, { k: 'startBy', l: 'Start by', w: 112, d: 1 }, { k: 'due', l: 'Due', w: 112, d: 1 }, { k: 'startedOn', l: 'Started', w: 112, d: 1 }, { k: 'doneOn', l: 'Done', w: 112, d: 1 },
  { k: 'rel', l: 'Release', w: 150 }, { k: 'pi', l: 'PI', w: 110 }, { k: 'sprint', l: 'Sprint', w: 130 }, { k: 'deps', l: 'Depends on', w: 230 }, { k: 'step', l: 'Step', w: 64 }, { k: 'prio', l: 'Priority', w: 84 }, { k: 'sp', l: 'Story points', w: 96 }, { k: 'flags', l: 'Flags', w: 190 }, { k: 'notes', l: 'Notes', w: 280 }];
/** Null prototype: a stored key like 'toString' or '__proto__' finds nothing. */
export const GCOL: Record<string, GCol> = Object.assign(Object.create(null) as Record<string, GCol>, Object.fromEntries(GCOLS.map(c => [c.k, c])));
/** A column's width limits when dragged; the Name column keeps its own (#91). */
export const CWMIN = 48, CWMAX = 800;

export const GROUPS: [GVGroup, string][] = [['tree', 'Breakdown'], ['none', 'None'], ['owner', 'Owner'], ['status', 'Status'], ['rel', 'Release'], ['step', 'Step'], ['pi', 'PI'], ['sprint', 'Sprint']];
/** Status keys in the order filters and groups list them: tasks', then milestones', then external items'. */
export const ST_KEYS = ['ready', 'waiting', 'doing', 'blocked', 'done', 'open', 'reached', 'pending', 'committed', 'atrisk', 'delivered'];
export const TYPE_KEYS: ItemType[] = ['obj', 'feat', 'task', 'ms', 'ext'];
export const DUES: [Exclude<GVFilt['due'], undefined>, string][] = [['overdue', 'Overdue'], ['week', 'Due this week'], ['2w', 'Due in the next 2 weeks'], ['range', 'Due between dates'], ['none', 'No due date']];
export const FLAGS: [string, string][] = [['late', 'Late'], ['risk', 'At risk'], ['blocked', 'Blocked'], ['held', 'Held up']];

export const DEFAULT_ID = 'default';
export const DEFAULT_VIEW: GridView = { id: DEFAULT_ID, name: 'Default', cols: GCOLS.map(c => ({ k: c.k })), sort: [], filt: {}, group: 'tree' };

/** Whether two views show the same thing (their id and name aside). */
export const sameView = (a: GridView, b: GridView) => JSON.stringify([a.cols, a.sort, a.filt, a.group, a.wrap ?? null, !!a.dense]) === JSON.stringify([b.cols, b.sort, b.filt, b.group, b.wrap ?? null, !!b.dense]);
export const filtCount = (f: GVFilt) => (f.status ? 1 : 0) + (f.type ? 1 : 0) + (f.owner ? 1 : 0) + (f.rel ? 1 : 0) + (f.under ? 1 : 0) + (f.pi ? 1 : 0) + (f.sprint ? 1 : 0) + (f.due ? 1 : 0) + (f.flags ? 1 : 0) + (f.text ? 1 : 0);

