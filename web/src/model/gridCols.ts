// Grid views (#187): the column list and normView(), which norm() runs on a plan's `gridViews`. Imports no other
// model module, so core.ts can use it without an import cycle; filtering, sorting and grouping are in gridView.ts.
import type { GridView, GVFilt, GVGroup, ItemType } from './types';

export interface GCol { k: string; l: string; w: number; d?: 1 }
/** Every Grid column, in Default's order. A column added later shows in Default and unticked in saved views. */
export const GCOLS: GCol[] = [
  { k: 'name', l: 'Name', w: 0 }, { k: 'key', l: 'Ticket', w: 110 }, { k: 'kind', l: 'Type', w: 120 }, { k: 'owner', l: 'Owner', w: 130 },
  { k: 'status', l: 'Status', w: 150 }, { k: 'startBy', l: 'Start by', w: 112, d: 1 }, { k: 'due', l: 'Due', w: 112, d: 1 }, { k: 'startedOn', l: 'Started', w: 112, d: 1 }, { k: 'doneOn', l: 'Done', w: 112, d: 1 },
  { k: 'rel', l: 'Release', w: 150 }, { k: 'deps', l: 'Depends on', w: 230 }, { k: 'step', l: 'Step', w: 64 }, { k: 'prio', l: 'Priority', w: 84 }, { k: 'sp', l: 'Story points', w: 96 }, { k: 'flags', l: 'Flags', w: 190 }, { k: 'notes', l: 'Notes', w: 280 }];
export const GCOL: Record<string, GCol> = Object.fromEntries(GCOLS.map(c => [c.k, c]));
/** A column's width limits when dragged; the Name column keeps its own (#91). */
export const CWMIN = 48, CWMAX = 800;

export const GROUPS: [GVGroup, string][] = [['tree', 'Breakdown'], ['none', 'None'], ['owner', 'Owner'], ['status', 'Status'], ['rel', 'Release'], ['step', 'Step']];
/** Status keys in the order filters and groups list them: tasks', then milestones', then external items'. */
export const ST_KEYS = ['ready', 'waiting', 'doing', 'blocked', 'done', 'open', 'reached', 'pending', 'committed', 'atrisk', 'delivered'];
export const TYPE_KEYS: ItemType[] = ['obj', 'feat', 'task', 'ms', 'ext'];
export const DUES: [Exclude<GVFilt['due'], undefined>, string][] = [['overdue', 'Overdue'], ['week', 'Due this week'], ['2w', 'Due in the next 2 weeks'], ['range', 'Due between dates'], ['none', 'No due date']];
export const FLAGS: [string, string][] = [['late', 'Late'], ['risk', 'At risk'], ['blocked', 'Blocked'], ['held', 'Held up']];

export const DEFAULT_ID = 'default';
export const DEFAULT_VIEW: GridView = { id: DEFAULT_ID, name: 'Default', cols: GCOLS.map(c => ({ k: c.k })), sort: [], filt: {}, group: 'tree' };

const STR = (v: unknown, n: number) => String(v ?? '').slice(0, n);
const strs = (v: unknown, n = 200) => Array.isArray(v) ? [...new Set(v.map(x => STR(x, 200)))].slice(0, n) : [];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** One stored view made whole: unknown columns and values dropped, Name first. null when it isn't a view. */
export function normView(v: any, sid: (x: unknown) => string): GridView | null {
  if (!v || typeof v !== 'object' || !v.id) return null;
  const seen = new Set<string>(), cols: GridView['cols'] = [];
  for (const c of Array.isArray(v.cols) ? v.cols : []) {
    const k = String(c?.k ?? ''); if (!GCOL[k] || seen.has(k)) continue; seen.add(k);
    const w = Math.round(+c.w), o: GridView['cols'][number] = { k }; if (k !== 'name' && Number.isFinite(w) && w > 0) o.w = Math.max(CWMIN, Math.min(CWMAX, w)); cols.push(o);
  }
  if (!seen.has('name')) cols.unshift({ k: 'name' }); else if (cols[0]!.k !== 'name') { const i = cols.findIndex(c => c.k === 'name'); cols.unshift(...cols.splice(i, 1)) }
  const sk = new Set<string>(), sort = (Array.isArray(v.sort) ? v.sort : []).filter((s: any) => s && GCOL[s.k] && !sk.has(s.k) && sk.add(s.k)).slice(0, 3).map((s: any) => ({ k: String(s.k), dir: s.dir === 'desc' ? 'desc' as const : 'asc' as const }));
  const f = v.filt && typeof v.filt === 'object' ? v.filt : {}, filt: GVFilt = {};
  const st = strs(f.status).filter(s => ST_KEYS.includes(s)); if (st.length) filt.status = st;
  const ty = strs(f.type).filter(s => TYPE_KEYS.includes(s as ItemType)) as ItemType[]; if (ty.length) filt.type = ty;
  const ow = strs(f.owner); if (ow.length) filt.owner = ow;
  const rl = strs(f.rel); if (rl.length) filt.rel = rl.map(x => x && sid(x));
  const un = strs(f.under); if (un.length) filt.under = un.map(sid);
  if (DUES.some(d => d[0] === f.due)) filt.due = f.due;
  if (filt.due === 'range') { if (ISO.test(f.from)) filt.from = f.from; if (ISO.test(f.to)) filt.to = f.to }
  const fl = strs(f.flags).filter(s => FLAGS.some(x => x[0] === s)); if (fl.length) filt.flags = fl;
  const tx = STR(f.text, 200).trim(); if (tx) filt.text = tx;
  const o: GridView = { id: sid(v.id), name: STR(v.name, 80).trim() || 'Untitled view', cols, sort, filt, group: GROUPS.some(g => g[0] === v.group) ? v.group : 'tree' };
  if (typeof v.wrap === 'boolean') o.wrap = v.wrap; if (v.dense === true) o.dense = true;
  return o;
}
export const normViews = (vs: unknown, sid: (x: unknown) => string): GridView[] => {
  const seen = new Set<string>();
  return (Array.isArray(vs) ? vs : []).map(v => normView(v, sid)).filter((v): v is GridView => !!v && v.id !== DEFAULT_ID && !seen.has(v.id) && !!seen.add(v.id)).slice(0, 100);
};

/** Whether two views show the same thing (their id and name aside). */
export const sameView = (a: GridView, b: GridView) => JSON.stringify([a.cols, a.sort, a.filt, a.group, a.wrap ?? null, !!a.dense]) === JSON.stringify([b.cols, b.sort, b.filt, b.group, b.wrap ?? null, !!b.dense]);
export const filtCount = (f: GVFilt) => (f.status ? 1 : 0) + (f.type ? 1 : 0) + (f.owner ? 1 : 0) + (f.rel ? 1 : 0) + (f.under ? 1 : 0) + (f.due ? 1 : 0) + (f.flags ? 1 : 0) + (f.text ? 1 : 0);

