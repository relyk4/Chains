// Custom fields (#360): kept by norm(), read by the import, filled and sent by live sync, and exported.
import { describe, expect, test } from 'bun:test';
import { norm, normViews } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { csv, jiraCsv } from '../src/model/export';
import { buildImport, guessMap, impApply, parseCSV } from '../src/model/import';
import { syncApply, syncPending, type SyncField, type SyncRec } from '../src/model/sync';
import type { Plan, ViewCtx } from '../src/model/types';

const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };
const FIELDS = [{ id: 'ac', name: 'Acceptance criteria', type: 'text' }, { id: 'pts', name: 'Points', type: 'number' },
  { id: 'gate', name: 'Gate', type: 'date' }, { id: 'risk', name: 'Risk', type: 'select', options: ['Low', 'High'] }];
const items = (custom?: unknown) => [{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
  { id: 't', type: 'task', name: 'T', parent: 'f', key: 'PLAT-1', ...(custom ? { custom } : {}) }];
const plan = (custom?: unknown, fields: unknown = FIELDS) => norm({ title: 'P', fields, items: items(custom) })!;
const task = (S: Plan) => S.items.find(i => i.id === 't')!;

describe('norm()', () => {
  test('a plan from before custom fields gains neither key', () => {
    const S = norm({ title: 'P', items: items() })!;
    expect(['fields' in S, 'custom' in task(S)]).toEqual([false, false]);
  });
  test('fields are made whole: ids kept safe, names on one line, unknown types read as text, choices unique', () => {
    const S = norm({ title: 'P', items: items({ 'a b': 'x' }), fields: [{ id: 'a b', name: '  Two\nlines ', type: 'colour' }, { id: 'a b', name: 'Dup' },
      { name: 'No id' }, { id: 's', name: '', type: 'select', options: ['Hi', 'hi', ' ', 'Lo'] }] })!;
    const [a, s] = S.fields!;
    expect([S.fields!.length, a!.name, a!.type, s!.name, s!.options]).toEqual([2, 'Two lines', 'text', 'Untitled field', ['Hi', 'Lo']]);
    expect(a!.id).toMatch(/^[\w-]{1,64}$/);
    // The value follows its field's new id.
    expect(task(S).custom).toEqual({ [a!.id]: 'x' });
  });
  test('values must fit their field; values of fields the plan lacks are dropped', () => {
    expect(task(plan({ ac: 'Given…', pts: 3.5, gate: '2027-01-15', risk: 'high', gone: 'x' })).custom).toEqual({ ac: 'Given…', pts: 3.5, gate: '2027-01-15', risk: 'High' });
    expect(task(plan({ pts: 'many', gate: '15/01/2027', risk: 'Medium', ac: '  ' })).custom).toBeUndefined();
  });
  test('Grid views keep custom field columns and sorts', () => {
    const [v] = normViews([{ id: 'v', cols: [{ k: 'name' }, { k: 'cf:pts', w: 90 }, { k: 'cf:' }], sort: [{ k: 'cf:pts', dir: 'desc' }] }], x => String(x));
    expect([v!.cols, v!.sort]).toEqual([[{ k: 'name' }, { k: 'cf:pts', w: 90 }], [{ k: 'cf:pts', dir: 'desc' }]]);
  });
});

describe('import', () => {
  const file = 'Summary,Issue key,Acceptance criteria,Custom field (Risk),Gate,Points\nT,PLAT-1,Works offline,low,1/15/2027,two\nNew,PLAT-2,,High,,8\n';
  const built = (S: Plan) => { const rows = parseCSV(file), head = rows.shift()!; return buildImport({ head, rows, m: guessMap(head), fields: S.fields, place: { feat: { name: 'Ungrouped' }, obj: { name: 'Imported' } } }) };
  test('columns named like a field fill it; values that don\'t fit are left out; matched items keep values the file lacks', () => {
    const S = plan({ pts: 5 }), b = built(S);
    expect(b.skip).toEqual([]);
    impApply(S, b);
    expect(task(S).custom).toEqual({ ac: 'Works offline', risk: 'Low', gate: '2027-01-15', pts: 5 });
    expect(S.items.find(i => i.key === 'PLAT-2')!.custom).toEqual({ risk: 'High', pts: 8 });
  });
});

describe('live sync', () => {
  const fields: SyncField[] = [{ name: 'Acceptance criteria', type: 'text', write: true }, { name: 'Severity', type: 'select', write: false }];
  const rec = (custom: SyncRec['custom'], notes = ''): SyncRec => ({ key: 'PLAT-1', title: 'T', type: 'Story', status_category: 'todo', notes, custom });
  test('mapped fields are made, filled and followed, blanks included; a description fills the notes', () => {
    const S = norm({ title: 'P', items: items() })!;
    syncApply(S, { label: 'Jira', fields, records: [rec({ 'Acceptance criteria': 'Given a user', Severity: 'Major' }, '## Goal')] });
    const ac = S.fields!.find(f => f.name === 'Acceptance criteria')!, sev = S.fields!.find(f => f.name === 'Severity')!;
    expect([ac.type, sev.type, sev.options]).toEqual(['text', 'select', ['Major']]);
    expect([task(S).custom, task(S).notes]).toEqual([{ [ac.id]: 'Given a user', [sev.id]: 'Major' }, '## Goal']);
    const was = S.fields;
    syncApply(S, { label: 'Jira', fields, records: [rec({ Severity: 'Major' })] });
    expect([task(S).custom, task(S).notes, S.fields === was]).toEqual([{ [sev.id]: 'Major' }, '## Goal', true]);
  });
  test('Send changes carries writable fields that differ, and a cleared one as null', () => {
    const S = plan({ ac: 'Changed here ' }, [{ id: 'ac', name: 'Acceptance criteria', type: 'text' }, { id: 'sev', name: 'Severity', type: 'text' }]);
    task(S).custom!.sev = 'Minor';
    const st = { fields, records: [rec({ 'Acceptance criteria': 'Given a user', Severity: 'Major' })] };
    expect(syncPending(S, st, false).changes).toEqual([{ item_id: 't', key: 'PLAT-1', custom: { 'Acceptance criteria': 'Changed here ' } }]);
    delete task(S).custom;
    expect(syncPending(S, st, false).changes[0]!.custom).toEqual({ 'Acceptance criteria': null });
  });
});

test('CSV and Jira CSV downloads carry the fields as columns', () => {
  const S = plan({ ac: 'Works offline', pts: 2 }), C = recalc(S, VC).C;
  const head = (t: string) => parseCSV(t)[0]!.slice(-4), row = (t: string) => parseCSV(t).find(r => r.includes('T'))!.slice(-4);
  expect([head(csv(S, C)), row(csv(S, C))]).toEqual([['Acceptance criteria', 'Points', 'Gate', 'Risk'], ['Works offline', '2', '', '']]);
  expect([head(jiraCsv(S, C)), row(jiraCsv(S, C))]).toEqual([['Acceptance criteria', 'Points', 'Gate', 'Risk'], ['Works offline', '2', '', '']]);
});
