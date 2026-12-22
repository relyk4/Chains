// PI and sprint on items (#336): kept by norm(), read by the import, filtered and grouped in Grid views.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { csv } from '../src/model/export';
import { DEFAULT_VIEW } from '../src/model/gridCols';
import { viewRows, type GHead } from '../src/model/gridView';
import { buildImport, guessMap, impApply, parseCSV } from '../src/model/import';
import { syncApply } from '../src/model/sync';
import type { GridView, Plan, Row, ViewCtx } from '../src/model/types';

const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };
const plan = (items: unknown[]) => norm({ title: 'P', items })!;

describe('norm()', () => {
  test('keeps a trimmed PI and sprint on tasks, features and milestones', () => {
    const S = plan([{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o', pi: 'PI 3' },
      { id: 't', type: 'task', name: 'T', parent: 'f', pi: ' PI 3 ', sprint: 'Sprint 7 ' }, { id: 'm', type: 'ms', name: 'M', sprint: 'Sprint 8' }]);
    const by = Object.fromEntries(S.items.map(i => [i.id, i]));
    expect([by.f!.pi, by.f!.sprint, by.t!.pi, by.t!.sprint, by.m!.sprint]).toEqual(['PI 3', undefined, 'PI 3', 'Sprint 7', 'Sprint 8']);
  });
  test('an old plan opens unchanged: no PI or sprint keys appear', () => {
    const S = plan([{ id: 't', type: 'task', name: 'T' }]);
    expect('pi' in S.items[0]! || 'sprint' in S.items[0]!).toBe(false);
  });
  test('drops blanks, non-text and the fields on objectives and externals, and cuts overlong text to 120', () => {
    const S = plan([{ id: 'o', type: 'obj', name: 'O', pi: 'PI 1' }, { id: 'x', type: 'ext', name: 'X', sprint: 'S 1' },
      { id: 't', type: 'task', name: 'T', pi: '  ', sprint: 7 }, { id: 'u', type: 'task', name: 'U', sprint: 'x'.repeat(300) }]);
    expect(S.items.map(i => [i.pi, i.sprint])).toEqual([[undefined, undefined], [undefined, undefined], [undefined, undefined], [undefined, 'x'.repeat(120)]]);
  });
  test('a Grid view keeps its PI and sprint filters and grouping', () => {
    const S = norm({ title: 'P', items: [], gridViews: [{ id: 'v', name: 'V', cols: [], filt: { pi: ['PI 1', ''], sprint: ['Sprint 2'] }, group: 'sprint' }] })!;
    expect([S.gridViews![0]!.filt, S.gridViews![0]!.group]).toEqual([{ pi: ['PI 1', ''], sprint: ['Sprint 2'] }, 'sprint']);
  });
});

describe('import', () => {
  // Jira repeats the Sprint column once per sprint an issue was in, oldest first.
  const file = 'Summary,Issue key,Issue Type,Sprint,Sprint,PI\nEpic one,P-1,Epic,,,PI 4\nStory,P-2,Story,Sprint 1,Sprint 2,PI 4\nOther,P-3,Story,,,\n';
  const built = () => { const rows = parseCSV(file), head = rows.shift()!; return buildImport({ head, rows, m: guessMap(head), place: { feat: { name: 'Ungrouped' }, obj: { name: 'Imported' } } }) };
  test('fills PI, and Sprint from the last Sprint column', () => {
    const by = Object.fromEntries(built().items.map(i => [i.key, i]));
    expect([by['P-1']!.pi, by['P-2']!.pi, by['P-2']!.sprint, by['P-3']!.pi, by['P-3']!.sprint]).toEqual(['PI 4', 'PI 4', 'Sprint 2', undefined, undefined]);
  });
  test('importing again updates the sprint and keeps one the file leaves blank', () => {
    const S = plan([{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
      { id: 'a', type: 'task', name: 'Story', parent: 'f', key: 'P-2', sprint: 'Sprint 0' }, { id: 'b', type: 'task', name: 'Other', parent: 'f', key: 'P-3', sprint: 'Sprint 9' }]);
    impApply(S, built());
    const by = Object.fromEntries(S.items.map(i => [i.id, i]));
    expect([by.a!.sprint, by.b!.sprint]).toEqual(['Sprint 2', 'Sprint 9']);
  });
});

describe('live sync', () => {
  test('with Jira owning the sprint, a blank one clears it (back in the backlog)', () => {
    const S = plan([{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
      { id: 'a', type: 'task', name: 'A', parent: 'f', key: 'P-1', sprint: 'Sprint 1' }, { id: 'b', type: 'task', name: 'B', parent: 'f', key: 'P-2' }]);
    const recs = [{ key: 'P-1', title: 'A', type: 'Story', sprint: '' }, { key: 'P-2', title: 'B', type: 'Story', sprint: 'Sprint 4' }];
    syncApply(S, { label: 'Jira', owns: ['sprint'], records: recs });
    expect(S.items.filter(i => i.type === 'task').map(i => i.sprint)).toEqual([undefined, 'Sprint 4']);
  });
});

describe('Grid views and CSV', () => {
  const S: Plan = plan([{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
    { id: 'a', type: 'task', name: 'A', parent: 'f', sprint: 'Sprint 10', pi: 'PI 2' }, { id: 'b', type: 'task', name: 'B', parent: 'f', sprint: 'Sprint 9', pi: 'PI 1' },
    { id: 'c', type: 'task', name: 'C', parent: 'f' }]);
  const C = recalc(S, VC).C, view = (v: Partial<GridView>): GridView => ({ ...DEFAULT_VIEW, id: 'v', ...v });
  const ids = (rows: (Row | GHead)[]) => rows.map(r => 'gh' in r ? `[${r.label} ${r.n}]` : r.id);
  test('Group by Sprint orders sprints naturally, with no sprint last', () => {
    expect(ids(viewRows(S, C, view({ group: 'sprint', filt: { type: ['task'] } }), null, new Set()).rows)).toEqual(['[Sprint 9 1]', 'b', '[Sprint 10 1]', 'a', '[No sprint 1]', 'c']);
  });
  test('with the Calendar\'s names, groups follow its order, then names not on it', () => {
    expect(ids(viewRows(S, C, view({ group: 'sprint', filt: { type: ['task'] } }), null, new Set(), { pis: [], sprints: ['Sprint 10'] }).rows)).toEqual(['[Sprint 10 1]', 'a', '[Sprint 9 1]', 'b', '[No sprint 1]', 'c']);
  });
  test('the PI filter keeps the picked PIs, and "" the items with none', () => {
    expect(ids(viewRows(S, C, view({ group: 'none', filt: { pi: ['PI 2', ''], type: ['task'] } }), null, new Set()).rows)).toEqual(['a', 'c']);
  });
  test('the CSV carries PI and Sprint', () => {
    const lines = csv(S, C).split('\n');
    // Ticket key (#661) is the column after them.
    expect(lines[0]!.endsWith(',PI,Sprint,Labels,Ticket key')).toBe(true);
    expect(lines.find(l => l.includes(',A,'))!.endsWith(',PI 2,Sprint 10,,')).toBe(true);
  });
});
