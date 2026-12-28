// Constants, date helpers and the plan model: mk, sample, blank, norm. Ported from the classic core.js (kept in web/test/classic/); pure, no DOM.
// test/golden.test.ts runs the classic core.js beside this module and asserts both give the same results.
import type { CheckItem, Decision, DecStatus, Item, ItemType, Repeat, Level, Link, LinkType, Nudge, Plan, Raid, RaidStatus, RaidType, Release, Roam } from './types';
import { DEFAULT_ID, DUES, FLAGS, GCOL, GROUPS, ST_KEYS, TYPE_KEYS, CWMIN, CWMAX } from './gridCols';
import type { GridView, GVFilt, TlLanes } from './types';
import { PAL } from '../styles/palette';
import { bareDay, dayPair, isoDay, MON, monDay, today, yearDay, yearPair, ymdNum } from '../../../shared/dates';
import { xrefOf } from '../../../shared/xref';
import { CF, normCustom, normFields } from './fields';
import { LINK_DEF, MAX_SP, statusDef } from '../../../shared/plan';
import { normBoard } from './board';
import { normStory } from './storymap';
import { normScore } from './score';
import { normLabels } from './labels';
import { normRules } from './rules';
import { DEF_ST, normStatuses, tidySt, type PStatus } from './statuses';
import { normFilters } from './query';
import { okHrs, roundHrs, TIME_KEYS } from './time';
import { normRmView, normRoadmap } from './roadmap';
const isObj = (v: unknown): v is object => !!v && typeof v === 'object';

let uid = Date.now() % 1e6;
export const nid = () => 'i' + (uid++).toString(36) + Math.random().toString(36).slice(2, 5);
export const TYPES: Record<string, string> = { FS: 'Finish to start', SS: 'Start to start', FF: 'Finish to finish', SF: 'Start to finish' };
export const LBL: Record<string, string> = { done: 'Done', doing: 'In progress', ready: 'Ready to start', waiting: 'To do, waiting on a link', blocked: 'Blocked', reached: 'Reached', open: 'Open', pending: 'Not delivered', committed: 'Committed', atrisk: 'At risk', delivered: 'Delivered' };
export const RST: Record<string, string> = { planned: 'Planned', active: 'In progress', released: 'Released' };
/** The map's collapsible top sections: the row's data-tog id and the plan field holding whether it's collapsed. */
export const TOGK = { __ms: 'msCollapsed', __ext: 'extCollapsed', __rel: 'relCollapsed' } as const;
export const KIND: Record<ItemType, string> = { obj: 'Objective', feat: 'Feature', task: 'Task', ms: 'Milestone', ext: 'External dependency' };
export const XS: [string, string][] = [['pending', 'Not delivered yet'], ['committed', 'Committed to a date'], ['atrisk', 'At risk (their call)'], ['blocked', 'Blocked'], ['delivered', 'Delivered']];
const XSV = XS.map(x => x[0]);
export const XSL: Record<string, string> = Object.fromEntries(XS);
export const lagTxt = (l: Pick<Link, 'lag'>) => l.lag ? (l.lag > 0 ? '+' : '−') + Math.abs(l.lag) : '';
export const tag = (l: Link) => l.type + lagTxt(l) + (l.st === 'blocked' ? ' blocked' : '');
export const clampLag = (v: unknown) => { const n = Math.round(+(v as number)); return Number.isFinite(n) ? Math.max(-9, Math.min(9, n)) : 0 };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const okd = (v: unknown) => ISO.test(String(v ?? '')) ? String(v) : '';
/** A YYYY-MM-DD date as a day number (days since 1970-01-01, UTC); null when it isn't one. Feb 31 rolls over (golden-tested). */
export const dn = (v: unknown): number | null => { if (!ISO.test(String(v ?? ''))) return null; const [y, m, d] = String(v).split('-').map(Number) as [number, number, number]; return ymdNum(y, m, d) };
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Weekday names, Monday first (shared/dates weekday() numbering). */
export const DOW = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** A day number as every date is written (#611): "Mar 7", with its year when it isn't the current one. */
export const fd = (n: number) => monDay(isoDay(n));
/** The two ends of a range in day numbers (shared/dates dayPair()). */
export const fdPair = (a: number, b: number) => dayPair(isoDay(a), isoDay(b));
const range = (day: typeof monDay, pair: typeof dayPair) => (a: number, b: number) => { const A = isoDay(a), B = isoDay(b); return a === b ? day(A) : A.slice(0, 7) === B.slice(0, 7) ? `${bareDay(A)}–${day(B).slice(4)}` : pair(A, B).join(' – ') };
/** A range in day numbers: "Mar 2–20", "Mar 2 – Apr 3", with years as dayPair() has them. */
export const fr = range(monDay, dayPair);
/** fr() that always says its year: "Jan 1 – Jun 30, 2027", "Dec 17, 2026 – Dec 17, 2027". */
export const frYear = range(yearDay, yearPair);
/** "1 day", "3 days"; `many` for irregular plurals. */
export const pl = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const days = (n: number) => pl(n, 'day');
/** Typed text that is only spaces as empty (#614), so a name of spaces reads "Untitled" as an empty one does; anything
 * else as typed. */
export const unspace = (v: string) => v.trim() ? v : '';
/** Whether two typed names are one name to a person (#588): trimmed, in any case. PIs and sprints must differ by it,
 * as plan items keep them by name. */
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A new release's name (#615): R and the number after the highest R number in use, so a deleted release never
 * brings back a name already taken ("R3" after R0, R1, R2; "R4" after R2, R3). */
export const nextRelName = (rs: Pick<Release, 'name'>[]) => 'R' + (Math.max(0, ...rs.map(r => { const m = /^\s*R(\d+)\b/i.exec(r.name); return m ? +m[1]! + 1 : 0 })) || 1);
const defCal = () => ({ asof: '' });
interface Zoom { label: string; ppd: number; bot: string; top: string }
export const ZO: Record<string, Zoom> = { days: { label: 'Days', ppd: 28, bot: 'day', top: 'month' }, weeks: { label: 'Weeks', ppd: 9, bot: 'week', top: 'month' }, months: { label: 'Months', ppd: 2.6, bot: 'month', top: 'year' }, quarters: { label: 'Quarters', ppd: 1, bot: 'quarter', top: 'year' } };
export const dObj = (n: number) => new Date(n * 864e5);
const U = (Y: number, M: number) => Math.round(Date.UTC(Y, M, 1) / 864e5);
export const uStart = (n: number, u: string) => { const d = dObj(n), y = d.getUTCFullYear(), m = d.getUTCMonth(); return u === 'day' ? n : u === 'week' ? n - ((d.getUTCDay() + 6) % 7) : u === 'month' ? U(y, m) : u === 'quarter' ? U(y, m - m % 3) : U(y, 0) };
export const uNext = (n: number, u: string) => { const d = dObj(n), y = d.getUTCFullYear(), m = d.getUTCMonth(); return u === 'day' ? n + 1 : u === 'week' ? n + 7 : u === 'month' ? U(y, m + 1) : u === 'quarter' ? U(y, m + 3) : U(y + 1, 0) };
export const uLabel = (n: number, u: string, top?: boolean) => { const d = dObj(n), m = d.getUTCMonth(), y = d.getUTCFullYear(); return u === 'day' ? String(d.getUTCDate()) : u === 'week' ? MON[m] + ' ' + d.getUTCDate() : u === 'month' ? (top ? '' : MON[m]!) : u === 'quarter' ? 'Q' + (Math.floor(m / 3) + 1) : String(y) };
export const link = (id: string, type: LinkType = LINK_DEF.type, lag: number = LINK_DEF.lag, st: Link['st'] = LINK_DEF.st, note: string = LINK_DEF.note): Link => ({ id, type, lag, st, note });
/** A link's optional nudge: where its line on the map was moved by hand, per piece (see route() in links.ts). */
const NZK = ['x', 'a', 'b', 'y', 's', 'e'] as const;
const normNudge = (v: unknown): Nudge | null => { if (!v || typeof v !== 'object') return null; const o: Nudge = {}; for (const k of NZK) { const n = Math.round(+(v as any)[k]); if (Number.isFinite(n) && n) o[k] = Math.max(-999, Math.min(999, n)) } return Object.keys(o).length ? o : null };
/** The same nudges give the same text; '' when there are none. */
export const nzSig = (n: Nudge | null | undefined) => { const s = NZK.map(k => n?.[k] || 0).join(); return /[^0,]/.test(s) ? s : '' };
/** A new item with every field defaulted. */
export const mk = (id: string, type: ItemType, parent: string | null, name: string, o: Partial<Item> = {}): Item => ({ id, type, parent, name, owner: o.owner || '', status: o.status || 'todo', deps: o.deps || [], blocker: o.blocker || '', earliest: o.earliest || null, gate: o.gate || null, collapsed: false, notes: o.notes || '', rel: o.rel || '', target: o.target || '', due: o.due || '', startBy: o.startBy || '', startedOn: o.startedOn || '', doneOn: o.doneOn || '', team: o.team || '', ref: o.ref || '', color: o.color || '', key: o.key || '', url: o.url || '', ...(o.pi ? { pi: o.pi } : {}), ...(o.sprint ? { sprint: o.sprint } : {}), ...(o.labels?.length ? { labels: o.labels } : {}) });
/** Ticket links. Only http(s) addresses count, so a typo or a script: address never becomes a link. */
export const okUrl = (v: unknown) => { const s = String(v ?? '').trim(); return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : '' };
/** The ticket an item points at: its key, or for an external item, their ticket or link. */
export const tkKey = (it: Item) => String((it.type === 'ext' ? it.ref : it.key) ?? '').trim();
/** Where an item's ticket opens: its link override, else the plan's ticket link address plus the key. '' when none. */
export const tkUrl = (S: Plan, it: Item) => { if (it.type === 'ms') return ''; const o = okUrl(it.url), k = tkKey(it); if (o || !k) return o; const a = okUrl(S.ticketUrl); return (it.type === 'ext' && okUrl(k)) || (a ? a + encodeURIComponent(k) : '') };

export function sample(): Plan {
 const items: Item[] = [], ids: Record<string, string> = {}, R0 = nid(), R1 = nid(), R2 = nid(), T0 = dn(today())!, rd = (n: number) => isoDay(T0 + n);
 const a = (code: string, type: ItemType, name: string, o: any = {}) => { const id = nid(); ids[code] = id; const p = type === 'ms' || type === 'ext' ? (o.under ? ids[o.under]! : null) : code.includes('.') ? ids[code.split('.').slice(0, -1).join('.')]! : null; const it = mk(id, type, p, name, { ...o, deps: (o.deps || []).map((d: any) => Array.isArray(d) ? link(ids[d[0]]!, d[1], d[2] || 0, d[3] || 'auto', d[4] || '') : link(ids[d]!)) }); if (o.earliest) it.earliest = o.earliest; items.push(it) };
 // milestones (gates)
 a('M1','ms','Dev environment ready',{owner:'Alex',status:'done',target:'Before PI planning',due:rd(-20),notes:'Marked reached by hand: it depended on work outside this plan.'});
 // external team dependencies
 a('X1','ext','Firewall rule change for source systems',{owner:'Pat Moreno',team:'Network team',status:'delivered',due:rd(-10),doneOn:rd(-12),ref:'NET-2291'});
 a('X2','ext','Identity service v2.3 release',{owner:'J. Rivera',team:'Platform team',status:'committed',due:rd(12),ref:'PLAT-412',notes:'Row-level access needs the new role claims that ship in v2.3. The whole Access control feature waits on it.'});
 a('X3','ext','Approved source extracts',{owner:'Data office lead',team:'Data office',status:'atrisk',due:rd(20),ref:'DO-88',gate:2,notes:'Data office warned the approval board may slip a sprint. Pinned after step 2 to line up with the board meeting.'});
 a('X4','ext','Shared logging cluster upgrade',{owner:'Ops on-call',team:'Ops team',status:'blocked',due:rd(-2),ref:'OPS-1177',notes:'Upgrade halted on a vendor licence issue. Dashboards cannot ship without it.'});
 // objective 1
 a('1','obj','Stand up data ingest',{owner:'Alex'});
 a('1.1','feat','Connector framework',{color:PAL[0],owner:'Sam',rel:R0});
 a('1.1.1','task','Define source schema contract',{owner:'Sam',status:'done',startBy:rd(-30),due:rd(-25),startedOn:rd(-30),doneOn:rd(-26)});
 a('1.1.2','task','Build connector framework',{owner:'Jo',status:'done',startBy:rd(-25),due:rd(-16),startedOn:rd(-24),doneOn:rd(-13),deps:['1.1.1','M1'],notes:'Finished three days after its due date.'});
 a('1.1.3','task','Framework developer guide',{owner:'Priya',status:'done',startBy:rd(-22),due:rd(-13),startedOn:rd(-20),doneOn:rd(-13),deps:[['1.1.2','FF',0,'auto','Guide can be written alongside, but closes only when the framework is done.']]});
 a('M2','ms','Foundations released',{owner:'Alex',due:rd(-10),deps:['1.1.1','1.1.2','1.1.3'],target:'Sprint 1',notes:'Reached automatically once every input was done.'});
 a('1.2','feat','Source connectors',{color:PAL[1],owner:'Jo',rel:R1});
 a('1.2.1','task','Request schema registry access',{owner:'Jo',status:'done',startBy:rd(-9),due:rd(-7),startedOn:rd(-8),doneOn:rd(-7)});
 a('X5','ext','Schema registry access granted',{owner:'Platform service desk',team:'Platform team',status:'pending',due:rd(14),ref:'PLAT-430',deps:['1.2.1'],under:'1.2',notes:'They needed our access request (1.2.1) before they could start. Shown under 1.2 Source connectors, the only feature that needs it.'});
 a('1.2.2','task','Connector for system A',{owner:'Jo',pi:'PI 1',sprint:'Sprint 2',labels:['backend'],status:'doing',startBy:rd(-6),due:rd(6),startedOn:rd(-4),deps:['1.1.2','X1']});
 a('1.2.3','task','Connector for system B',{owner:'Priya',pi:'PI 2',startBy:rd(10),due:rd(22),rel:R2,deps:['1.1.2',['1.2.2','SS',1,'auto','Start a step after system A starts so the pattern is proven.'],'X5'],notes:'Deferred to R2 at PI planning (this task overrides its feature release).'});
 a('1.3','feat','Validation layer',{color:PAL[2],owner:'Priya',rel:R1});
 a('1.3.1','task','Write validation rules',{owner:'Priya',pi:'PI 1',sprint:'Sprint 2',labels:['backend','quality'],status:'doing',startBy:rd(-5),due:rd(-1),startedOn:rd(-5),deps:['1.1.1']});
 a('1.3.2','task','Wire validation into pipeline',{owner:'Jo',pi:'PI 1',sprint:'Sprint 3',startBy:rd(8),due:rd(18),deps:['1.2.2','1.3.1','X3']});
 a('1.3.3','task','Reject queue and alerting',{owner:'Sam',startBy:rd(19),due:rd(28),deps:['1.3.2']});
 a('1.3.4','task','Retire legacy ingest feed',{owner:'Jo',startBy:rd(24),due:rd(33),deps:[['1.3.3','SF',0,'auto','Legacy feed cannot be switched off until the reject queue is running.']]});
 a('M3','ms','Ingest pipeline live',{owner:'Alex',due:rd(24),deps:['1.3.3'],target:'Sprint 3'});
 // objective 2
 a('2','obj','Deliver unified query API',{owner:'Lee'});
 a('2.1','feat','Query service',{color:PAL[3],owner:'Lee',rel:R2});
 a('2.1.1','task','API design review',{owner:'Lee',labels:['design'],status:'done',startBy:rd(-20),due:rd(-15),startedOn:rd(-20),doneOn:rd(-16)});
 a('2.1.2','task','Build read model tables',{owner:'Lee',startBy:rd(20),due:rd(34),deps:[['1.3.2','FS',0,'blocked','Schema change request pending with data owners.']]});
 a('2.1.3','task','Query endpoints',{owner:'Max',status:'doing',startBy:rd(-3),due:rd(40),startedOn:rd(-2),deps:['2.1.1',['2.1.2','FF',0,'auto','Endpoints can be built now but only finish once the tables exist.']]});
 a('2.1.4','task','Load and soak test',{owner:'Lee',startBy:rd(44),due:rd(50),earliest:8,deps:[['2.1.3','FS',1,'auto','One step of buffer after endpoints for test data prep.']],notes:'Pinned one step later than its links need, to line up with the perf environment booking.'});
 a('2.2','feat','Access control',{color:PAL[4],owner:'Max',rel:R2,deps:['X2']});
 a('2.2.1','task','Role mapping with security office',{owner:'Max',status:'blocked',startBy:rd(-10),due:rd(8),blocker:'Waiting on the approved role list from the security office'});
 a('2.2.2','task','Enforce row-level access',{owner:'Max',startBy:rd(36),due:rd(46),deps:['2.2.1','2.1.3']});
 a('2.2.3','task','Access audit report',{owner:'Lee',status:'done',startedOn:rd(-4),doneOn:rd(-1),due:rd(48),deps:[['2.2.2','FF']],notes:'Marked done early, before row-level access finished. The FF link flags the conflict.'});
 a('M4','ms','API feature complete',{owner:'Lee',due:rd(60),deps:['2.2.2','2.1.4'],target:'Sprint 5'});
 // objective 3
 a('3','obj','Operational readiness',{owner:'Alex'});
 a('3.1','feat','Monitoring',{color:PAL[5],owner:'Sam',rel:R1});
 a('3.1.1','task','Monitoring requirements',{owner:'Sam',status:'doing',startBy:rd(-7),due:rd(-3),startedOn:rd(-6)});
 a('M5','ms','Monitoring requirements signed off',{owner:'Sam',due:rd(-2),deps:['3.1.1'],target:'Sprint 2',under:'3.1'});
 a('3.1.2','task','Pipeline health dashboards',{owner:'Sam',startBy:rd(2),due:rd(20),deps:['M5','X4']});
 a('3.1.3','task','On-call runbook',{owner:'Alex',status:'doing',startBy:rd(-1),due:rd(36),startedOn:rd(-1),deps:[['3.1.2','FF']],notes:'Drafting now; cannot close until the dashboards are done.'});
 a('3.2','feat','Accreditation package',{color:PAL[9],owner:'Alex',rel:R2});
 a('3.2.1','task','Security scan and remediation',{owner:'Lee',startBy:rd(61),due:rd(68),deps:['M4']});
 a('3.2.2','task','Submit package',{owner:'Alex',startBy:rd(69),due:rd(74),deps:['3.2.1','3.1.3']});
 a('M6','ms','Accreditation package submitted',{owner:'Alex',due:rd(78),deps:['3.2.2'],target:'End of PI'});
 return {title:'PI dependency map',sample:true,msCollapsed:false,extCollapsed:false,cal:{asof:''},tl:{open:false,zoom:'weeks',only:true},
  releases:[{id:R0,name:'R0 Foundations',target:'Sprint 1',status:'released',notes:'Shipped.',due:rd(-8)},{id:R1,name:'R1 Ingest MVP',target:'End of sprint 3',status:'active',notes:'',due:rd(30)},{id:R2,name:'R2 Query API',target:'End of PI',status:'planned',notes:'',due:rd(76)}],
  // Priority order (#73): the open work ranked; the rest stays under "Not prioritized".
  prio:['2.2.1','1.3.1','1.2.2','3.1.1','2.1.3','1.3.2','1.2.3','3.1.2'].map(c=>ids[c]!),items};
}

export function blank(): Plan { const o = nid(), f = nid(), t = nid(); return { title: 'Untitled plan', msCollapsed: false, cal: defCal(), tl: { open: false, zoom: 'weeks', only: true }, releases: [], prio: [], items: [mk(o, 'obj', null, 'Objective 1'), mk(f, 'feat', o, 'Feature 1'), mk(t, 'task', f, 'First task')] } }
function normLinks(ds: unknown): Link[] { const seen = new Set<string>(); return (Array.isArray(ds) ? ds : []).map((l: any) => typeof l === 'string' ? { id: l } : l).filter((l: any) => l && l.id && !seen.has(String(l.id)) && seen.add(String(l.id))).map((l: any) => { const o = link(String(l.id), TYPES[l.type] ? l.type : LINK_DEF.type, clampLag(l.lag || LINK_DEF.lag), l.st === 'blocked' ? 'blocked' : LINK_DEF.st, String(l.note ?? LINK_DEF.note)), nz = normNudge(l.nudge); if (nz) o.nudge = nz; return o }) }
/** The task box width setting (#53) stays within TWMIN and TWMAX pixels at 100% zoom. */
export const TWMIN = 60, TWMAX = 400;
/** The status glyph class of a task (dot), milestone (diamond) or external (square). */
export const GLYPH: Partial<Record<string, string>> = { task: 'dot', ms: 'dia', ext: 'xq' };
/** Whether an item type has a PI and sprint (#336): tasks, features and milestones; objectives and other teams' items don't. */
export const hasPs = (t: ItemType) => t === 'task' || t === 'feat' || t === 'ms';
/** A PI or sprint name as stored: trimmed, at most 120 characters, '' for none. */
export const psName = (v: unknown) => typeof v === 'string' ? v.trim().slice(0, 120) : '';
/** How often a task can repeat (#413); model/repeat.ts names them. */
export const REPEAT_KEYS: readonly Repeat[] = ['week', '2weeks', 'month', 'sprint'];
/** Story points (#157), as in Capacity: 0 to MAX_SP in halves. */
export const okSp = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_SP && Number.isInteger(v * 2);
/** Why typed text can't be story points; '' when it can, blank (not estimated) included. */
export const spWhy = (s: string) => !s.trim() || okSp(Number(s)) ? '' : `Story points are a number from 0 to ${MAX_SP}, in halves (such as 0.5 or 3), or blank for none.`;
/** Checklist caps (#400): entries per item and characters per entry. */
export const CHECK_MAX = 100, CHECK_LEN = 500;
/** A stored checklist (#400): entries with text, ids kept to [\w-] (fresh when not), at most CHECK_MAX; undefined when none. */
export function normCheck(v: unknown): CheckItem[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const seen = new Set<string>(), out: CheckItem[] = [];
  for (const x of v.slice(0, CHECK_MAX)) {
    if (!isObj(x)) continue;
    const o = x as Record<string, unknown>; let id = String(o.id ?? '');
    if (!/^[\w-]{1,64}$/.test(id) || seen.has(id)) id = nid(); seen.add(id);
    out.push({ id, t: String(o.t ?? '').slice(0, CHECK_LEN), ...(o.done === true ? { done: true as const } : {}) });
  }
  return out.length ? out : undefined;
}
/** A checklist's progress, such as '2/5'; '' with none. */
export const checkTxt = (it: Item) => it.check?.length ? `${it.check.filter(c => c.done).length}/${it.check.length}` : '';
// ------------------------------------------------------------------ Grid views (#187), run by norm() on `gridViews`
const STR = (v: unknown, n: number) => String(v ?? '').slice(0, n);
const strs = (v: unknown, n = 200) => Array.isArray(v) ? [...new Set(v.map(x => STR(x, 200)))].slice(0, n) : [];
/** A stored column key: a Grid column, or a custom field's (#360) with its id kept to [\w-] as sid renames it; '' for neither.
 * A view may name a field the plan no longer has; the Grid skips it. */
const colKey = (v: unknown, sid: (x: unknown) => string) => { const k = String(v ?? ''); return GCOL[k] ? k : k.startsWith(CF) && k.length > CF.length ? CF + sid(k.slice(CF.length)) : '' };
/** One stored view made whole: unknown columns and values dropped, Name first. null when it isn't a view. */
function normView(v: any, sid: (x: unknown) => string): GridView | null {
  if (!v || typeof v !== 'object' || !v.id) return null;
  const seen = new Set<string>(), cols: GridView['cols'] = [];
  for (const c of Array.isArray(v.cols) ? v.cols : []) {
    const k = colKey(c?.k, sid); if (!k || seen.has(k)) continue; seen.add(k);
    const w = Math.round(+c.w), o: GridView['cols'][number] = { k }; if (k !== 'name' && Number.isFinite(w) && w > 0) o.w = Math.max(CWMIN, Math.min(CWMAX, w)); cols.push(o);
  }
  if (!seen.has('name')) cols.unshift({ k: 'name' }); else if (cols[0]!.k !== 'name') { const i = cols.findIndex(c => c.k === 'name'); cols.unshift(...cols.splice(i, 1)) }
  const sk = new Set<string>(), sort = (Array.isArray(v.sort) ? v.sort : []).map((s: any) => s && { k: colKey(s.k, sid), dir: s.dir }).filter((s: any) => s?.k && !sk.has(s.k) && sk.add(s.k)).slice(0, 3).map((s: any) => ({ k: String(s.k), dir: s.dir === 'desc' ? 'desc' as const : 'asc' as const }));
  const f = v.filt && typeof v.filt === 'object' ? v.filt : {}, filt: GVFilt = {};
  const st = strs(f.status).filter(s => ST_KEYS.includes(s)); if (st.length) filt.status = st;
  const ty = strs(f.type).filter(s => TYPE_KEYS.includes(s as ItemType)) as ItemType[]; if (ty.length) filt.type = ty;
  const ow = strs(f.owner); if (ow.length) filt.owner = ow;
  const rl = strs(f.rel); if (rl.length) filt.rel = rl.map(x => x && sid(x));
  const un = strs(f.under); if (un.length) filt.under = un.map(sid);
  const pi = strs(f.pi); if (pi.length) filt.pi = pi;
  const sp = strs(f.sprint); if (sp.length) filt.sprint = sp;
  const lb = strs(f.label); if (lb.length) filt.label = lb;
  const sx = strs(f.st); if (sx.length) filt.st = sx.map(sid);
  if (DUES.some(d => d[0] === f.due)) filt.due = f.due;
  if (filt.due === 'range') { if (ISO.test(String(f.from))) filt.from = f.from; if (ISO.test(String(f.to))) filt.to = f.to }
  const fl = strs(f.flags).filter(s => FLAGS.some(x => x[0] === s)); if (fl.length) filt.flags = fl;
  const tx = STR(f.text, 200).trim(); if (tx) filt.text = tx;
  const qx = STR(f.q, 200).trim(); if (qx) filt.q = qx;
  const o: GridView = { id: sid(v.id), name: STR(v.name, 80).trim() || 'Untitled view', cols, sort, filt, group: GROUPS.some(g => g[0] === v.group) ? v.group : 'tree' };
  if (typeof v.wrap === 'boolean') o.wrap = v.wrap; if (v.dense === true) o.dense = true;
  return o;
}
export const normViews = (vs: unknown, sid: (x: unknown) => string): GridView[] => {
  const seen = new Set<string>();
  return (Array.isArray(vs) ? vs : []).map(v => normView(v, sid)).filter((v): v is GridView => !!v && v.id !== DEFAULT_ID && !seen.has(v.id) && !!seen.add(v.id)).slice(0, 100);
};

// ------------------------------------------------------------------ the Decision log (#330), run by norm() on `decisions`
export const DST: Record<DecStatus, string> = { proposed: 'Proposed', decided: 'Decided', superseded: 'Superseded' };
/** The most characters each text field of a decision or a RAID entry holds (#634): norm() cuts to it, so the fields
 * stop there too, and what is shown is what is kept. */
export const LOG_MAX = { title: 200, by: 200, owner: 200, decision: 10000, why: 10000, options: 10000, notes: 10000 } as const;
const MAX_DEC = 1000, txt = (v: unknown, n: number) => typeof v === 'string' ? v.slice(0, n) : '';
/** Breaks each loop of replaced decisions (#881): a whole-plan save can store one, where every decision in it is
 * superseded and none is in force. The last link of a loop, followed from its first decision in the list, goes. */
function breakLoops(ds: readonly Decision[]): void {
  const by = new Map(ds.map(d => [d.id, d])), done = new Set<string>();
  for (const d of ds) {
    const path = new Set<string>();
    for (let at: Decision | undefined = d; at && !done.has(at.id); at = at.supersededBy ? by.get(at.supersededBy) : undefined) {
      path.add(at.id);
      if (at.supersededBy && path.has(at.supersededBy)) delete at.supersededBy;
    }
    for (const id of path) done.add(id);
  }
}
/** The stored decisions made whole: ids kept to [\w-]{1,64} (as sid renames them), links only to items the plan holds,
 * and a replacement only when it names another decision and closes no loop. */
export function normDecisions(ds: unknown, sid: (x: unknown) => string, has: (id: string) => boolean): Decision[] {
  const seen = new Set<string>(), out: Decision[] = [];
  for (const d of Array.isArray(ds) ? ds : []) {
    if (!d || typeof d !== 'object' || !(d as Decision).id) continue;
    const x = d as Record<string, unknown>, id = sid(x.id);
    if (seen.has(id)) continue; seen.add(id);
    const st = String(x.status), o: Decision = { id, title: txt(x.title, LOG_MAX.title), date: okd(x.date), by: txt(x.by, LOG_MAX.by), decision: txt(x.decision, LOG_MAX.decision), why: txt(x.why, LOG_MAX.why), options: txt(x.options, LOG_MAX.options),
      status: Object.hasOwn(DST, st) ? st as DecStatus : 'proposed', items: [...new Set(strs(x.items, 500).map(sid))].filter(has) };
    if (x.supersededBy) o.supersededBy = sid(x.supersededBy);
    if (x.archived === true) o.archived = true;
    out.push(o);
    if (out.length === MAX_DEC) break;
  }
  for (const o of out) if (o.supersededBy && (o.status !== 'superseded' || o.supersededBy === o.id || !seen.has(o.supersededBy))) delete o.supersededBy;
  breakLoops(out);
  return out;
}
/** The decisions `id` replaces, directly or through others (#633): naming any of them as its replacement would close a
 * loop with no decision in force, so *Replaced by* doesn't offer them and supersede() refuses them. */
export function replacedVia(ds: readonly Decision[] | undefined, id: string): Set<string> {
  const out = new Set<string>(), todo = [id];
  for (let at; (at = todo.pop()) !== undefined;) for (const d of ds ?? []) if (d.supersededBy === at && d.id !== id && !out.has(d.id)) { out.add(d.id); todo.push(d.id) }
  return out;
}

// ------------------------------------------------------------------ Risks & issues (#328), run by norm() on `raid`
export const RAIDT: Record<RaidType, string> = { risk: 'Risk', assumption: 'Assumption', issue: 'Issue', dependency: 'Dependency' };
export const RAIDS: Record<RaidStatus, string> = { open: 'Open', closed: 'Closed' };
export const ROAM: Record<Roam, string> = { resolved: 'Resolved', owned: 'Owned', accepted: 'Accepted', mitigated: 'Mitigated' };
export const LEVEL: Record<Level, string> = { low: 'Low', medium: 'Medium', high: 'High' };
const pick = <K extends string>(m: Record<K, string>, v: unknown): K | undefined => { const k = String(v); return Object.hasOwn(m, k) ? k as K : undefined };
/** The stored RAID entries made whole, like normDecisions(): ids kept to [\w-]{1,64}, links only to items the plan holds,
 * ROAM only on risks. */
export function normRaid(rs: unknown, sid: (x: unknown) => string, has: (id: string) => boolean): Raid[] {
  const seen = new Set<string>(), out: Raid[] = [];
  for (const r of Array.isArray(rs) ? rs : []) {
    if (!r || typeof r !== 'object' || !(r as Raid).id) continue;
    const x = r as Record<string, unknown>, id = sid(x.id);
    if (seen.has(id)) continue; seen.add(id);
    const type = pick(RAIDT, x.type) ?? 'risk', o: Raid = { id, type, title: txt(x.title, LOG_MAX.title), owner: txt(x.owner, LOG_MAX.owner), due: okd(x.due), impact: pick(LEVEL, x.impact) ?? '',
      likelihood: pick(LEVEL, x.likelihood) ?? '', status: pick(RAIDS, x.status) ?? 'open', notes: txt(x.notes, LOG_MAX.notes), items: [...new Set(strs(x.items, 500).map(sid))].filter(has) };
    const roam = pick(ROAM, x.roam); if (roam && type === 'risk') o.roam = roam;
    if (x.archived === true) o.archived = true;
    out.push(o);
    if (out.length === MAX_DEC) break;
  }
  return out;
}
/** Open and past its due date on `day` (YYYY-MM-DD). */
export const raidLate = (r: Raid, day: string) => r.status === 'open' && !!r.due && r.due < day;
/** A log's entries that aren't archived (#355): what flags, search and the Status report see. */
export const live = <T extends { archived?: true }>(xs: readonly T[] | undefined): T[] => (xs ?? []).filter(x => !x.archived);

/** An item's RAID flag: its open entries, how many are past due, and a tip naming them. */
export interface RaidFlagInfo { n: number; late: number; tip: string }
/** The flags, on day d, of the items the open, unarchived entries link to, or of `only` alone. */
export function raidFlags(raid: readonly Raid[], d: string, only?: string): Map<string, RaidFlagInfo> {
  const m = new Map<string, RaidFlagInfo>();
  for (const r of raid) {
    if (r.status !== 'open' || r.archived || (only && !r.items.includes(only))) continue;
    const late = raidLate(r, d), line = `${RAIDT[r.type]}: ${r.title.trim() || 'Untitled'}${late ? ' (overdue)' : ''}`;
    for (const id of only ? [only] : r.items) {
      const f = m.get(id); if (f) { f.n++; if (late) f.late++; f.tip += '\n' + line } else m.set(id, { n: 1, late: late ? 1 : 0, tip: line });
    }
  }
  return m;
}

/** A loaded or imported plan made whole and safe: unknown fields dropped, the rest defaulted. null when it isn't a plan. */
export function norm(s: any): Plan | null {
 if (!s || !Array.isArray(s.items)) return null;
 const items: Item[] = s.items.filter((i: any) => i && i.id && ['obj', 'feat', 'task', 'ms', 'ext'].includes(i.type)).map((i: any) => ({ id: String(i.id), type: i.type, parent: i.parent ? String(i.parent) : null, name: String(i.name ?? ''), owner: String(i.owner ?? ''), status: (i.type === 'ext' ? XSV : ['todo', 'doing', 'done', 'blocked']).includes(i.status) ? i.status : statusDef(i.type), deps: normLinks(i.deps), blocker: String(i.blocker ?? ''), earliest: +i.earliest > 0 ? Math.floor(+i.earliest) : null, gate: (i.type === 'ms' || i.type === 'ext') && +i.gate > 0 ? Math.floor(+i.gate) : null, collapsed: !!i.collapsed, notes: String(i.notes ?? ''), rel: String(i.rel ?? ''), target: String(i.target ?? ''), due: okd(i.due), startBy: okd(i.startBy), startedOn: okd(i.startedOn), doneOn: okd(i.doneOn), team: String(i.team ?? ''), ref: String(i.ref ?? ''), color: /^#[0-9a-fA-F]{6}$/.test(String(i.color ?? '')) ? String(i.color) : '', key: String(i.key ?? ''), url: String(i.url ?? ''), ...((i.type === 'ms' || i.type === 'ext') && typeof i.after === 'string' ? { after: i.after } : {}), ...(Number.isInteger(i.ownerId) && i.ownerId > 0 ? { ownerId: i.ownerId as number } : {}), ...(i.type === 'task' && okSp(i.sp) ? { sp: i.sp as number } : {}), ...(hasPs(i.type) && psName(i.pi) ? { pi: psName(i.pi) } : {}), ...(hasPs(i.type) && psName(i.sprint) ? { sprint: psName(i.sprint) } : {}), ...(normLabels(i.labels).length ? { labels: normLabels(i.labels) } : {}), ...(i.custom && typeof i.custom === 'object' ? { custom: i.custom } : {}), ...(i.type === 'task' && typeof i.st === 'string' && i.st ? { st: i.st } : {}), ...(i.synced && typeof i.synced === 'object' ? { synced: i.synced } : {}), ...(xrefOf(i) ? { xref: xrefOf(i)! } : {}), ...(i.type === 'task' && REPEAT_KEYS.includes(i.repeat) ? { repeat: i.repeat, ...(i.repeat === 'month' && Number.isInteger(i.repeatDay) && i.repeatDay >= 1 && i.repeatDay <= 31 ? { repeatDay: i.repeatDay } : {}), ...(i.repeat === 'month' && Number.isInteger(i.repeatStartDay) && i.repeatStartDay >= 1 && i.repeatStartDay <= 31 ? { repeatStartDay: i.repeatStartDay } : {}) } : {}), ...(c => c ? { check: c } : {})(normCheck(i.check)), ...(i.type === 'task' ? Object.fromEntries(TIME_KEYS.filter(k => okHrs(i[k])).map(k => [k, roundHrs(i[k])])) : {}) }));
 // Ids reach HTML attributes and selectors, so any id outside [\w-]{1,64} gets a fresh one; every reference to it follows.
 const ren = new Map<string, string>(), sid = (v: unknown) => { const s = String(v); if (/^[\w-]{1,64}$/.test(s)) return s; if (!ren.has(s)) ren.set(s, nid()); return ren.get(s)! };
 for (const i of items) { i.id = sid(i.id); if (i.parent) i.parent = sid(i.parent); for (const l of i.deps) l.id = sid(l.id); if (i.rel) i.rel = sid(i.rel); if (i.after) i.after = sid(i.after) }
 // A milestone or external may be shown under an objective or feature ("Show under"), on its own row there or between
 // objectives when it has `after` (#175). Any other parent puts it back in its top section.
 const ty: Record<string, string> = Object.fromEntries(items.map(i => [i.id, i.type]));
 for (const i of items) if ((i.type === 'ms' || i.type === 'ext') && i.parent && ty[i.parent] !== 'obj' && ty[i.parent] !== 'feat') { i.parent = null; delete i.after }
 const releases: Release[] = Array.isArray(s.releases) ? s.releases.filter((r: any) => r && r.id).map((r: any) => ({ id: String(r.id), name: String(r.name ?? ''), target: String(r.target ?? ''), status: RST[r.status] ? r.status : 'planned', notes: String(r.notes ?? ''), due: okd(r.due), gate: +r.gate > 0 ? Math.floor(+r.gate) : null })) : [];
 for (const r of releases) r.id = sid(r.id);
 const cal = { asof: okd((s.cal || {}).asof) }, t = s.tl || {}, tl = { open: !!t.open, zoom: ZO[t.zoom] ? t.zoom : 'weeks', only: t.only !== false, ...(t.lanes === 'owner' || t.lanes === 'team' ? { lanes: t.lanes as TlLanes } : {}) };
 const stepW: Record<string, number> = {}; if (s.stepW && typeof s.stepW === 'object') for (const [k, v] of Object.entries(s.stepW)) { const n = Math.round(+(v as number)); if (/^[1-9]\d*$/.test(k) && Number.isFinite(n) && n > 0) stepW[k] = n }
 const tw = Math.round(+s.taskW), taskW = Number.isFinite(tw) && tw > 0 ? Math.min(TWMAX, Math.max(TWMIN, tw)) : null;
 const prio = [...new Set<string>((Array.isArray(s.prio) ? s.prio : []).map(sid))].filter(id => ty[id] === 'task');
 const sy = s.sync && typeof s.sync === 'object' && /^[a-z]{1,32}$/.test(String(s.sync.int || '')) ? { int: String(s.sync.int), scope: String(s.sync.scope ?? '').slice(0, 2000) } : null;
 const gridViews = normViews(s.gridViews, sid), has = (id: string) => Object.hasOwn(ty, id), decisions = normDecisions(s.decisions, sid, has), raid = normRaid(s.raid, sid, has), roadmap = normRoadmap(s.roadmap, sid), rmView = normRmView(s.rmView, sid);
 // Custom values (#360) are keyed by field id, renamed as the field's own id is; values for fields gone are dropped.
 const board = normBoard(s.board), story = normStory(s.story), rules = normRules(s.rules, sid);
 // Custom statuses (#389): ids renamed as items' are; a task's st only when it names one of its category.
 const statuses = normStatuses(s.statuses, sid), SL = statuses ?? DEF_ST, filters = normFilters(s.filters, sid);
 for (const i of items) if (i.st !== undefined) { i.st = sid(i.st); tidySt(SL, i) }
 const fields = normFields(s.fields, sid), score = normScore(s.score, fields, sid), fid = (v: unknown) => v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [sid(k), x])) : undefined;
 for (const i of items) {
   const c = i.custom && normCustom(fid(i.custom), fields); if (c) i.custom = c; else delete i.custom;
   // Hashes of the last pull's values (#360), for fields the plan still has.
   const raw = i.synced as Record<string, unknown> | undefined; delete i.synced;
   if (raw) { const o: NonNullable<Item['synced']> = {}, hs = (v: unknown) => typeof v === 'string' && /^[0-9a-z]{1,13}$/.test(v), sc = Object.entries(fid(raw.custom) ?? {}).filter(([k, v]) => hs(v) && fields.some(f => f.id === k)) as [string, string][]; if (typeof raw.ticket === 'string' && raw.ticket.length <= 200 && raw.ticket) o.ticket = raw.ticket; if (hs(raw.notes)) o.notes = raw.notes as string; if (sc.length) o.custom = Object.fromEntries(sc); if ((raw.blocked === true || raw.blocked === 'plan') && i.type === 'task' && i.status === 'blocked') o.blocked = raw.blocked; if (raw.twin === true && !i.key.trim()) o.twin = true; if (Object.keys(o).length) i.synced = o }
 }
 // Jira mappings' plan field ids (#360), only for fields the plan has.
 const sf = sy && isObj(s.sync.fields) ? Object.entries(s.sync.fields as Record<string, unknown>).map(([k, v]) => [k.slice(0, 80), sid(v)] as const).filter(([, v]) => fields.some(f => f.id === v)).slice(0, 30) : [];
 const sync: Plan['sync'] = sy && sf.length ? { ...sy, fields: Object.fromEntries(sf) } : sy;
 return { title: String(s.title || 'Untitled plan'), view: ['map', 'grid', 'gantt', 'rel', 'board', 'backlog', 'metrics', 'story'].includes(s.view) ? s.view : 'map', relOpen: s.relOpen !== false, sample: !!s.sample, msCollapsed: !!s.msCollapsed, extCollapsed: !!s.extCollapsed, relCollapsed: !!s.relCollapsed, itemIds: s.itemIds === 'key' ? 'key' : 'outline', ticketUrl: String(s.ticketUrl ?? '').trim(), stepW, taskW, taskLabel: s.taskLabel === 'key' ? 'key' : 'full', cal, tl, releases, prio, sync, items, ...(s.starter === true ? { starter: true as const } : {}), ...(s.ownerOut === false ? { ownerOut: false as const } : {}), ...(gridViews.length ? { gridViews } : {}), ...(decisions.length ? { decisions } : {}), ...(raid.length ? { raid } : {}), ...(roadmap ? { roadmap } : {}), ...(rmView ? { rmView } : {}), ...(fields.length ? { fields } : {}), ...(board ? { board } : {}), ...(story ? { story } : {}), ...(rules ? { rules } : {}), ...(statuses ? { statuses } : {}), ...(filters.length ? { filters } : {}), ...(score ? { score } : {}) };
}

/** Who set a task's Blocked (synced.blocked, #667): a status picked in the plan is the plan's, whatever a pull brought. */
function markBlocked(it: Item) {
  if (it.status === 'blocked' && it.key?.trim()) { (it.synced ??= {}).blocked = 'plan'; return }
  if (it.synced) { delete it.synced.blocked; if (!Object.keys(it.synced).length) delete it.synced }
}
/** Sets an item's status and the dates it implies. A task's v is one of the plan's statuses (L, #389) or a category. td:
 * the day the dates take, today here; the server passes its own (#717). */
export function stampStatus(it: Item, v: string, L: readonly PStatus[] = DEF_ST, td = today()) {
  const ps = it.type === 'task' ? L.find(s => s.id === v) : undefined; if (ps) v = ps.cat;
  if (it.xref) return;
  it.status = v; if (v === 'done') it.blocker = '';
  if (it.type === 'task') { if (ps) it.st = ps.id; else delete it.st; tidySt(L, it); markBlocked(it) }
  if (it.type === 'ext') { if (v === 'delivered') { if (!it.doneOn) it.doneOn = td } else it.doneOn = '' }
  if (it.type === 'task') { if (v === 'doing') { if (!it.startedOn) it.startedOn = td; it.doneOn = '' } else if (v === 'done') { if (!it.startedOn) it.startedOn = td; if (!it.doneOn) it.doneOn = td } else if (v === 'todo') { it.startedOn = ''; it.doneOn = '' } else it.doneOn = '' }
}
