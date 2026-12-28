// The Status report (#332): what a plan looks like now and what moved since an earlier version, as plain rows ready to
// show. Pure, so the page can save the result as it is: a saved report is this object frozen, read back as sent.
// Every rule is an existing one: the comparison is comparePlans() (#335), late and at risk are the map's Late and At
// risk focus (C.df's od, ls and rk, and lateHeld()), and an overdue RAID entry is raidLate().
import { isoDay } from '../../../shared/dates';
import { DATE_LABELS } from '../../../shared/plan';
import { dn, live, fd, KIND, RAIDT, raidLate, DST, XSL } from './core';
import { linksText } from './textLinks';
import { grpFlagT, grpSay } from './grpDates';
import { extProgress, flagT, lateHeld, msProgress, planCalc, taskCounts } from './compute';
import { comparePlans, stepTxt, type ItemDiff } from './compare';
import type { Computed, Item, ItemType, Plan } from './types';
import type { Burn } from './burndown';
import type { RmShownAll } from './roadmapView';

export type Rag = 'red' | 'amber' | 'green';
export const RAGS: Record<Rag, string> = { red: 'Red', amber: 'Amber', green: 'Green' };
/** A RAG status as a chip: its classes, on the shared status tones (docs/DESIGN.md, Chip). */
export const ragChip = (r: Rag) => `chip rag ${r}${r === 'red' ? ' bad' : r === 'green' ? ' ok' : ''}`;

/** One line of a section: the item's label and name, its type and owner, and what to say about it. */
export interface ReportRow { id: string; type: ItemType | 'raid' | 'dec'; label: string; name: string; owner: string; note: string }

export interface Progress {
  tasks: number; done: number; doing: number; blocked: number; todo: number;
  /** Done tasks as a whole percentage of all tasks; 0 with none. */
  pct: number;
  ms: number; msDone: number; ext: number; extDone: number;
}

export interface ReportData {
  /** The plan's title and the day the report is as of (the plan's as-of date, else today), YYYY-MM-DD. */
  title: string; asof: string;
  progress: Progress;
  finished: ReportRow[]; slipped: ReportRow[]; added: ReportRow[]; removed: ReportRow[];
  milestones: ReportRow[]; externals: ReportRow[];
  /** Late and at-risk objectives and features by their own Due (#557), with their dates; absent on reports saved before. */
  groups?: ReportRow[];
  /** Present while Risks & issues is on: open entries (new and overdue ones noted), and the counts. */
  raid?: { open: number; added: number; overdue: number; rows: ReportRow[] };
  /** Present while the Decision log is on: decisions decided since. */
  decisions?: ReportRow[];
  /** Present when the report includes the sprint burndown (#378), as it was when made. */
  burn?: Burn;
  /** Present when the report includes the High-level roadmap (#397), drawn as it was when made: the stakeholder view. */
  roadmap?: RmShownAll;
}

const leaf = (n: Item) => n.type === 'task' || n.type === 'ms' || n.type === 'ext';
const row = (C: Computed, n: Item, note: string): ReportRow => ({ id: n.id, type: n.type, label: C.lbl[n.id] ?? '', name: n.name || 'Untitled', owner: n.owner, note });
const day = (v: string) => { const d = dn(v); return d === null ? '' : fd(d) };

/** Late or at risk in the Grid download's words (flagT()), or held up by late work; '' when none. */
function flag(C: Computed, id: string): string {
  const f = C.df[id] ?? {};
  return !f.od && !f.ls && lateHeld(C, id) ? 'Held up by late work' : flagT(C, f);
}

/** What slipped on a changed item: its step moved later, or its target start or end moved later (a milestone's Due, an
 * external's Expected date). '' when neither. */
function slip(d: ItemDiff): string {
  const out: string[] = [];
  if (d.step && d.step.delta > 0) out.push(`Step ${d.step.from} to ${d.step.to} (${stepTxt(d.step.delta)})`);
  for (const [k, l] of [['startBy', DATE_LABELS.startBy], ['due', d.type === 'ms' ? 'Due' : d.type === 'ext' ? 'Expected' : DATE_LABELS.due]] as const) {
    const c = d.dates?.[k], a = c && dn(c.from), b = c && dn(c.to);
    if (c && a !== null && a !== undefined && b !== null && b !== undefined && b > a) out.push(`${l} ${day(c.from)} to ${day(c.to)}`);
  }
  return out.join('; ');
}

/** The report for the plan now (N) since the baseline (B). raid / dec: whether those modules are on. */
export function buildReport(B: Plan, N: Plan, on: { raid: boolean; dec: boolean }, bc?: Computed, nc?: Computed): ReportData {
  const CB = bc ?? planCalc(B), CN = nc ?? planCalc(N), cmp = comparePlans(B, N, CB, CN);
  // Counted as the plan summary and the Board count them (#595).
  const c = taskCounts(CN), tasks = CN.order.length, msp = msProgress(CN), xp = extProgress(CN);
  const progress: Progress = {
    tasks, done: c.done, doing: c.doing, blocked: c.blocked, todo: c.ready + c.waiting,
    pct: tasks ? Math.round(c.done * 100 / tasks) : 0,
    ms: msp.all, msDone: msp.done, ext: xp.all, extDone: xp.done,
  };
  const order = [...CN.order, ...CN.mss, ...CN.exts].filter(leaf);
  const finished = order.filter(n => CN.done(n.id) && !(CB.map[n.id] && CB.done(n.id)))
    .map(n => row(CN, n, n.doneOn ? `Done ${day(n.doneOn)}` : n.type === 'ext' ? XSL.delivered ?? 'Delivered' : n.type === 'ms' ? 'Reached' : 'Done'));
  const slipped: ReportRow[] = [];
  for (const d of cmp.items) { const n = d.kind === 'changed' ? CN.map[d.id] : undefined, s = n && leaf(n) ? slip(d) : ''; if (n && s) slipped.push(row(CN, n, s)) }
  const added = cmp.items.filter(d => d.kind === 'added').map(d => row(CN, CN.map[d.id]!, KIND[d.type]));
  const removed = cmp.items.filter(d => d.kind === 'removed').map(d => row(CB, CB.map[d.id]!, KIND[d.type]));
  const flagged = (xs: Item[]) => xs.filter(n => !CN.done(n.id)).flatMap(n => { const f = flag(CN, n.id); return f ? [row(CN, n, n.due ? `${f}; due ${day(n.due)}` : f)] : [] });
  const asof = isoDay(CN.T);
  const groups = N.items.flatMap(n => { const g = CN.gd[n.id], f = grpFlagT(CN, g); return g && f ? [row(CN, n, `${f}; ${grpSay(g, ', ')}`)] : [] });
  const r: ReportData = { title: N.title, asof, progress, finished, slipped, added, removed, milestones: flagged(CN.mss), externals: flagged(CN.exts), groups };
  if (on.raid) {
    const was = new Set((B.raid ?? []).map(x => x.id)), open = live(N.raid).filter(x => x.status === 'open');
    const isNew = (id: string) => !was.has(id), late = (x: typeof open[number]) => raidLate(x, asof);
    r.raid = {
      open: open.length, added: open.filter(x => isNew(x.id)).length, overdue: open.filter(late).length,
      rows: open.map(x => ({ id: x.id, type: 'raid', label: RAIDT[x.type], name: x.title || 'Untitled', owner: x.owner,
        note: [isNew(x.id) ? 'New' : '', late(x) ? `Overdue, due ${day(x.due)}` : x.due ? `Due ${day(x.due)}` : ''].filter(Boolean).join('; ') })),
    };
  }
  if (on.dec) {
    const was = new Map((B.decisions ?? []).map(x => [x.id, x.status]));
    r.decisions = live(N.decisions).filter(x => x.status === 'decided' && was.get(x.id) !== 'decided')
      .map(x => ({ id: x.id, type: 'dec', label: x.date ? day(x.date) : '', name: x.title || 'Untitled', owner: x.by, note: linksText(x.decision, N, CN) }));
  }
  return r;
}

/** The Decisions table's column headers. A report saved before #638 has the status first and the date in the last column. */
export const decHeads = (rows: readonly ReportRow[]) => rows.some(x => x.label === DST.decided)
  ? ['Status', 'Decision', 'Decided by', 'Date and what was decided'] : ['Date', 'Decision', 'Decided by', 'What was decided'];

/** The version to compare with by default: the one the last saved report was made at, if it is still listed, else the
 * newest saved at or before 7 days before `now` (seconds), else the oldest. Versions come newest first, as History
 * lists them. */
export function defaultSince(vs: readonly { id: number; ts: number }[], lastAt: number | null, now: number): number | null {
  if (lastAt !== null && vs.some(v => v.id === lastAt)) return lastAt;
  const cut = now - 7 * 86400;
  return (vs.find(v => v.ts <= cut) ?? vs[vs.length - 1])?.id ?? null;
}
