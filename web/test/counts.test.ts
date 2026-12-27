// One meaning per count (#595): blocked, held up, milestones reached and externals delivered agree between the plan
// summary's counts (model/compute.ts), the Board's Blocked column, the Grid's Flags filter and the Status report.
import { describe, expect, test } from 'bun:test';
import { sample } from '../src/model/core';
import { extProgress, lateCount, lateHeld, msProgress, recalc, taskCounts } from '../src/model/compute';
import { boardTasks, ALL } from '../src/model/board';
import { DEFAULT_VIEW } from '../src/model/gridCols';
import { viewRows } from '../src/model/gridView';
import { queryKeep } from '../src/model/query';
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
