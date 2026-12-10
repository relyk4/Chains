// Labels on items (#382): stored shape, the filter, Grid view filter and group, Board lanes, import.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { boardLanes, boardTasks, ALL } from '../src/model/board';
import { labelColor, normLabels, parseLabels } from '../src/model/labels';
import { viewRows } from '../src/model/gridView';
import { DEFAULT_VIEW } from '../src/model/gridCols';
import { buildImport, impApply } from '../src/model/import';
import { PAL } from '../src/styles/palette';
import { syncApply } from '../src/model/sync';
import type { Flt, ViewCtx } from '../src/model/types';

const V = (flt: Partial<Flt> = {}): ViewCtx => ({ sel: null, selRel: null, focus: null, flt: { hide: [], compact: true, ...flt }, view: 'board', relHide: null, relPage: null });
const S = () => norm({ title: 'P', items: [
  { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
  { id: 'a', type: 'task', name: 'A', parent: 'f', labels: ['Backend', ' backend ', 'UI'] },
  { id: 'b', type: 'task', name: 'B', parent: 'f', labels: ['ui'] },
  { id: 'c', type: 'task', name: 'C', parent: 'f', labels: [] },
] })!;

describe('labels', () => {
  test('norm keeps the first spelling of each, trimmed, and leaves the field out when empty; old plans have none', () => {
    const P = S();
    expect(P.items.find(i => i.id === 'a')!.labels).toEqual(['Backend', 'UI']);
    expect('labels' in P.items.find(i => i.id === 'c')!).toBe(false);
    expect(normLabels([1, '', 'x'.repeat(50), ...Array.from({ length: 30 }, (_, i) => 'l' + i)])).toHaveLength(20);
    expect(parseLabels('a, b,,A')).toEqual(['a', 'b']);
  });
  test('a label has one palette colour whatever its case', () => {
    expect(PAL).toContain(labelColor('Backend'));
    expect(labelColor('Backend')).toBe(labelColor(' backend'));
    expect(normLabels(['needs design', 'Needs-Design'])).toEqual(['needs design']);
  });
  test('the filter keeps tasks with any picked label, in any case; the empty label is the tasks with none', () => {
    const shown = (labels: string[]) => { const { C } = recalc(S(), V({ labels })); return C.order.filter(t => C.fs!.has(t.id)).map(t => t.id) };
    expect(shown(['ui'])).toEqual(['a', 'b']);
    expect(shown(['BACKEND', ''])).toEqual(['a', 'c']);
  });
  test('Grid views filter and group by label (the first one)', () => {
    const P = S(), { C } = recalc(P, V()), rows = (v: Partial<typeof DEFAULT_VIEW>) => viewRows(P, C, { ...DEFAULT_VIEW, id: 'x', ...v }, null, new Set()).rows.map(r => 'gh' in r ? '#' + r.label : r.id);
    expect(rows({ filt: { label: ['backend'] }, group: 'none' })).toEqual(['a']);
    expect(rows({ group: 'label', filt: { type: ['task'] } })).toEqual(['#Backend', 'a', '#ui', 'b', '#No label', 'c']);
  });
  test('Board swimlanes by first label, A to Z, no label last', () => {
    const { C } = recalc(S(), V());
    expect(boardLanes(C, boardTasks(C, ALL), 'label').map(l => [l.name, l.n])).toEqual([['Backend', 1], ['ui', 1], ['No label', 1]]);
  });
  test('import reads Labels, leaving out the Jira download\'s type markers', () => {
    const P = S(), b = buildImport({ m: { name: 0, labels: 1, key: 2 }, head: ['Summary', 'Labels', 'Issue key'], rows: [['A2', 'one, two', 'K-1'], ['M', 'relyk-milestone', 'K-2']], place: { obj: { name: 'O' }, feat: { name: 'F' } } });
    impApply(P, b);
    expect(P.items.find(i => i.key === 'K-1')!.labels).toEqual(['one', 'two']);
    expect(P.items.find(i => i.key === 'K-2')!.labels).toBeUndefined();
  });
  test('a live sync replaces labels only from a tracker that owns them (Jira, GitLab), not GitHub', () => {
    const run = (owns: string[]) => {
      const P = S(); P.items.find(i => i.id === 'a')!.key = 'K-1';
      syncApply(P, { label: 'T', owns, records: [{ key: 'K-1', title: 'A', type: 'Story', status: '', status_category: 'todo', assignee: '', due: '', start: '', done: '', parent_key: '', blocks: [], labels: ['bug'], release: '' }] });
      return P.items.find(i => i.key === 'K-1')!.labels;
    };
    expect(run(['name', 'status'])).toEqual(['Backend', 'UI']);
    expect(run(['name', 'labels'])).toEqual(['bug']);
  });

  test('a synced label holding a comma stays one label, and story points follow only when sent (#538)', () => {
    const P = S(), a = P.items.find(i => i.id === 'a')!; a.key = 'g/p#1'; a.sp = 3;
    const r = { key: 'g/p#1', title: 'A', type: 'issue', labels: ['needs, review', 'ui'] };
    syncApply(P, { label: 'GitLab', owns: ['name', 'labels', 'sp'], records: [{ ...r, sp: null }] });
    expect([a.labels, a.sp]).toEqual([['needs, review', 'ui'], 3]);
    syncApply(P, { label: 'GitLab', owns: ['name', 'labels', 'sp'], records: [{ ...r, sp: 5 }] });
    expect(a.sp).toBe(5);
  });
});
