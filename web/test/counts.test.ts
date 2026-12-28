// One meaning per count (#595): blocked, held up, milestones reached and externals delivered agree between the plan
// summary's counts (model/compute.ts), the Board's Blocked column, the Grid's Flags filter and the Status report.
import { describe, expect, test } from 'bun:test';
import { LBL, sample } from '../src/model/core';
import { extProgress, focusSet, heldSay, heldUp, lateCount, lateHeld, msProgress, recalc, stateSay, taskCounts, taskState } from '../src/model/compute';
import { boardTasks, ALL } from '../src/model/board';
import { csv } from '../src/model/export';
import { DEFAULT_VIEW } from '../src/model/gridCols';
import { viewRows } from '../src/model/gridView';
import { queryKeep } from '../src/model/query';
import { planPool } from '../src/model/search';
import { buildReport } from '../src/model/report';
import type { ItemType, Plan, Row, ViewCtx } from '../src/model/types';

const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };
// The sample's dates are set from today, as a new sample plan's are, so it always has late and held-up work.
const plan = (): Plan => sample();

describe('plan counts (#595)', () => {
  const S = plan(), C = recalc(S, VC).C, c = taskCounts(C), r = buildReport(plan(), S, { raid: false, dec: false }).progress;
  const flagged = (flag: string, type = ['task'] as ItemType[]) => viewRows(S, C, { ...DEFAULT_VIEW, id: 'v', group: 'none', filt: { flags: [flag], type } }, null, new Set()).rows
    .filter((x): x is Row => !('gh' in x)).map(x => x.id);
  const LEAVES: ItemType[] = ['task', 'ms', 'ext'];

  test('blocked: the summary, the Board column, the Grid filter and the Status report count the same tasks', () => {
    const board = boardTasks(C, ALL).filter(t => t.status === 'blocked').map(t => t.id);
    expect(c.blocked).toBe(board.length);
    expect(flagged('blocked')).toEqual(board);
    expect(r.blocked).toBe(c.blocked);
  });

  test('the Filter panel\'s Blocked and the query status:blocked are those tasks too (#816)', () => {
    const blocked = C.order.filter(t => t.status === 'blocked').map(t => t.id), others = ['ready', 'waiting', 'doing', 'done'];
    const shown = (flt: ViewCtx['flt']) => { const D = recalc(S, { ...VC, view: 'map', flt }).C; return D.order.filter(t => D.fs!.has(t.id)).map(t => t.id) };
    expect(shown({ hide: others, compact: true })).toEqual(blocked);
    expect(shown({ hide: [], compact: true, q: 'status:blocked' })).toEqual(blocked);
  });

  test('a task behind a blocked link is held up, not blocked', () => {
    const behind = C.order.filter(t => t.status !== 'blocked' && !C.done(t.id) && C.links(t).some(l => l.st === 'blocked')).map(t => t.id);
    expect(behind.length).toBeGreaterThan(0);
    for (const id of behind) expect(flagged('held')).toContain(id);
    expect(flagged('blocked').some(id => behind.includes(id))).toBe(false);
    // Flags > Held up also holds work held up by overdue work (#591), so it holds at least the summary's count.
    expect(flagged('held').length).toBeGreaterThanOrEqual(c.held);
  });

  test('search and the CSV\'s State say Blocked for those tasks only (#816)', () => {
    const blocked = C.order.filter(t => t.status === 'blocked');
    expect(planPool(S, C).filter(h => h.type === 'task' && h.st === LBL.blocked).map(h => h.id).sort()).toEqual(blocked.map(t => t.id).sort());
    const [head, ...rows] = csv(S, C).split('\n').map(l => l.split(',')), at = head!.indexOf('State');
    expect(rows.filter(l => l[1] === 'Task' && l[at] === LBL.blocked).map(l => l[0]).sort()).toEqual(blocked.map(t => C.lbl[t.id]!).sort());
  });

  test('a task only its external blocker holds back says so, and names no link (#816)', () => {
    const P = plan(); for (const i of P.items) i.deps = [];
    const t = recalc(P, VC).C.order.find(t => t.status === 'todo')!;
    t.blocker = 'Waiting on the vendor';
    const D = recalc(P, VC).C;
    expect([D.links(D.map[t.id]!).length, stateSay(D, D.map[t.id]!), heldUp(D, D.map[t.id]!)]).toEqual([0, 'To do, held up', true]);
    t.status = 'doing';
    const E = recalc(P, VC).C, n = E.map[t.id]!;
    expect(stateSay(E, n) + heldSay(E, n)).toBe('In progress, held up');
  });

  test('the Blocked and waiting pick keeps a started task that is held up, and drops the other started ones (#816)', () => {
    const P = plan(), L = recalc(P, VC).C.order, t = L.find(t => t.status === 'doing')!;
    t.blocker = 'Waiting on the vendor'; L.find(x => x !== t && x.status === 'todo')!.status = 'doing';
    const shown = (stuck: { stuck?: true }) => { const D = recalc(P, { ...VC, view: 'map', flt: { hide: ['ready', 'doing', 'done'], compact: true, ...stuck } }).C; return D.order.filter(x => D.fs!.has(x.id) && taskState(D, x) === 'doing') };
    expect(shown({ stuck: true }).map(x => x.id)).toContain(t.id);
    expect(shown({ stuck: true }).every(x => heldUp(recalc(P, VC).C, x))).toBe(true);
    expect(shown({})).toEqual([]);
  });

  test('the summary bar\'s parts highlight as many tasks as they count (#816)', () => {
    for (const k of ['ready', 'waiting', 'doing', 'done'] as const) expect([k, focusSet(C, { sel: null, selRel: null, focus: k })!.size]).toEqual([k, c[k]]);
  });

  test('the report\'s task states add up to the tasks', () => {
    expect(r.done + r.doing + r.blocked + r.todo).toBe(r.tasks);
    expect([r.done, r.doing, r.blocked]).toEqual([c.done, c.doing, c.blocked]);
  });

  test('late (#591): the summary\'s count, the Grid\'s Flags > Late and the query `late` find the same items', () => {
    const keep = queryKeep(S, C, 'late')!, byQuery = S.items.filter(i => LEAVES.includes(i.type) && keep(i)).map(i => i.id).sort();
    expect(byQuery.length).toBe(lateCount(C));
    expect(flagged('late', LEAVES).sort()).toEqual(byQuery);
  });

  test('work only held up by overdue work is under Held up, not Late', () => {
    const onlyHeld = [...C.order, ...C.mss, ...C.exts].filter(n => lateHeld(C, n.id) && !C.df[n.id]?.od && !C.df[n.id]?.ls).map(n => n.id);
    expect(onlyHeld.length).toBeGreaterThan(0);
    const held = flagged('held', LEAVES), late = flagged('late', LEAVES);
    for (const id of onlyHeld) { expect(held).toContain(id); expect(late).not.toContain(id) }
  });

  test('milestones and externals: every one of the plan\'s, including those shown under a feature', () => {
    const msUnder = C.mss.filter(m => m.parent).length, xUnder = C.exts.filter(x => x.parent).length;
    expect(msUnder + xUnder).toBeGreaterThan(0);
    expect(msProgress(C)).toEqual({ done: C.mss.filter(m => C.done(m.id)).length, all: S.items.filter(i => i.type === 'ms').length });
    expect(extProgress(C)).toEqual({ done: C.exts.filter(x => C.done(x.id)).length, all: S.items.filter(i => i.type === 'ext').length });
    expect([r.msDone, r.ms, r.extDone, r.ext]).toEqual([msProgress(C).done, msProgress(C).all, extProgress(C).done, extProgress(C).all]);
  });
});
