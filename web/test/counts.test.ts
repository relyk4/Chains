// One meaning per count (#595): blocked, held up, milestones reached and externals delivered agree between the plan
// summary's counts (model/compute.ts), the Board's Blocked column, the Grid's Flags filter and the Status report.
import { describe, expect, test } from 'bun:test';
import { sample } from '../src/model/core';
import { extProgress, msProgress, recalc, taskCounts } from '../src/model/compute';
import { boardTasks, ALL } from '../src/model/board';
import { DEFAULT_VIEW } from '../src/model/gridCols';
import { viewRows } from '../src/model/gridView';
import { buildReport } from '../src/model/report';
import type { Plan, Row, ViewCtx } from '../src/model/types';

const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };
const plan = (): Plan => { const s = sample(); s.cal.asof = '2026-12-03'; return s };

describe('plan counts (#595)', () => {
  const S = plan(), C = recalc(S, VC).C, c = taskCounts(C), r = buildReport(plan(), S, { raid: false, dec: false }).progress;
  const flagged = (flag: string) => viewRows(S, C, { ...DEFAULT_VIEW, id: 'v', group: 'none', filt: { flags: [flag], type: ['task'] } }, null, new Set()).rows
    .filter((x): x is Row => !('gh' in x)).map(x => x.id);

  test('blocked: the summary, the Board column, the Grid filter and the Status report count the same tasks', () => {
    const board = boardTasks(C, ALL).filter(t => t.status === 'blocked').map(t => t.id);
    expect(c.blocked).toBe(board.length);
    expect(flagged('blocked')).toEqual(board);
    expect(r.blocked).toBe(c.blocked);
  });

  test('a task behind a blocked link is held up, not blocked', () => {
    const behind = C.order.filter(t => t.status !== 'blocked' && !C.done(t.id) && C.links(t).some(l => l.st === 'blocked')).map(t => t.id);
    expect(behind.length).toBeGreaterThan(0);
    for (const id of behind) expect(flagged('held')).toContain(id);
    expect(flagged('blocked').some(id => behind.includes(id))).toBe(false);
    expect(c.held).toBe(flagged('held').length);
  });

  test('the report\'s task states add up to the tasks', () => {
    expect(r.done + r.doing + r.blocked + r.todo).toBe(r.tasks);
    expect([r.done, r.doing, r.blocked]).toEqual([c.done, c.doing, c.blocked]);
  });

  test('milestones and externals: every one of the plan\'s, including those shown under a feature', () => {
    const msUnder = C.mss.filter(m => m.parent).length, xUnder = C.exts.filter(x => x.parent).length;
    expect(msUnder + xUnder).toBeGreaterThan(0);
    expect(msProgress(C)).toEqual({ done: C.mss.filter(m => C.done(m.id)).length, all: S.items.filter(i => i.type === 'ms').length });
    expect(extProgress(C)).toEqual({ done: C.exts.filter(x => C.done(x.id)).length, all: S.items.filter(i => i.type === 'ext').length });
    expect([r.msDone, r.ms, r.extDone, r.ext]).toEqual([msProgress(C).done, msProgress(C).all, extProgress(C).done, extProgress(C).all]);
  });
});
