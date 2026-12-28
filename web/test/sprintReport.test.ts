// Sprint report and Complete sprint (#381): done and not done at the end, added after the start (new or moved in),
// removed (deleted or moved out), and moving the unfinished items on.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { planCalc } from '../src/model/compute';
import { completeSprint, completeText, sprintReport } from '../src/model/sprintReport';

const plan = (items: unknown[]) => norm({ title: 'P', items })!;
const t = (id: string, x: object = {}) => ({ id, type: 'task', name: id.toUpperCase(), sprint: 'S1', sp: 2, ...x });

const B = plan([t('a'), t('b'), t('c'), t('d'), t('e', { sprint: 'S2' })]);
const N = plan([t('a', { status: 'done', sp: 3 }), t('b', { status: 'doing' }), t('d', { sprint: 'S2' }), t('e'), t('f', { status: 'blocked' }), { id: 'm', type: 'ms', name: 'M', sprint: 'S1' }]);

describe('sprintReport', () => {
  test('splits the sprint into done, not done, added and removed', () => {
    const r = sprintReport('S1', B, N), ids = (xs: { id: string; note: string }[]) => xs.map(x => `${x.id}:${x.note}`);
    expect(ids(r.done)).toEqual(['a:']);
    expect(r.done[0]!.sp).toBe(3);
    expect(ids(r.notDone)).toEqual(['b:In progress', 'e:', 'f:Blocked', 'm:']);
    expect(ids(r.added)).toEqual(['e:Moved in', 'f:New', 'm:New']);
    expect(ids(r.removed)).toEqual(['c:Deleted', 'd:Moved out']);
  });

  test('without a version from before the start, only done and not done', () => {
    const r = sprintReport('S1', null, N);
    expect([r.done.length, r.notDone.length, r.added, r.removed]).toEqual([1, 4, [], []]);
  });
});

describe('completeText', () => {
  const sum = (P: ReturnType<typeof plan>) => { const r = sprintReport('S1', null, P); return completeText(r.done, r.notDone) };
  test('sums up done and not done, with their points', () => {
    expect(sum(plan([t('a', { status: 'done', sp: 3 }), t('b', { sp: 2.5 }), t('c')]))).toBe('1 task done (3 SP) · 2 not done (4.5 SP)');
    expect(sum(N)).toBe('1 item done (3 SP) · 4 not done (6 SP)');
    expect(sum(plan([t('a', { sp: undefined })]))).toBe('0 tasks done · 1 not done');
  });
});

describe('completeSprint', () => {
  test('moves only the unfinished items, to the next sprint or out of any', () => {
    const S = plan(N.items), C = planCalc(S);
    expect(completeSprint(S, C, 'S1', 'S2')).toBe(4);
    expect(S.items.map(n => n.sprint)).toEqual(['S1', 'S2', 'S2', 'S2', 'S2', 'S2']);
    const U = plan(N.items);
    expect(completeSprint(U, planCalc(U), 'S1', null)).toBe(4);
    expect(U.items.map(n => n.sprint ?? '')).toEqual(['S1', '', 'S2', '', '', '']);
  });
});
