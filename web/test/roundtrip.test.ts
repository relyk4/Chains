// The app's own downloads imported back (#661): the CSV into an empty plan gives the plan again, as far as a CSV holds
// it, and the "For Jira" file into the plan it came from changes nothing.
import { describe, expect, test } from 'bun:test';
import { blank, link, norm, sample } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { csv, jiraCsv, JMARK } from '../src/model/export';
import { buildImport, impApply, impResults, parseCSV, unguard } from '../src/model/import';
import { fromFile } from '../src/model/importTools';
import type { Computed, Item, Plan, ViewCtx } from '../src/model/types';

const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'map', relHide: null, relPage: null };
const calc = (S: Plan) => recalc(S, VC).C;
const place = { feat: { name: 'Ungrouped' }, obj: { name: 'Imported work' } };
const src = (text: string) => ({ ...fromFile(parseCSV(text)), place });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** The sample plan with what the ticket's had: ticket keys on two tasks, a custom status in use, a label with a space,
 * PI and sprint, a lag, a start-to-start link, a link note, a blocked link and an external blocker. */
function plan(): Plan {
  const S = norm({ ...sample(), statuses: [{ id: 'todo', name: 'Not started', cat: 'todo' }, { id: 'doing', name: 'In progress', cat: 'doing' }, { id: 'rev', name: 'In Review', cat: 'doing' }, { id: 'blocked', name: 'Blocked', cat: 'blocked' }, { id: 'done', name: 'Done', cat: 'done' }] })!;
  const ts = S.items.filter(i => i.type === 'task'), a = S.items.find(i => i.name === 'Connector for system A')!;
  ts[0]!.key = 'SMP-3'; ts[1]!.key = 'SMP-8';
  Object.assign(a, { status: 'doing', st: 'rev', labels: ['two words', 'api'], pi: 'PI 27.1', sprint: 'Sprint 3', startedOn: '2027-01-11', doneOn: '' });
  const free = ts.filter(t => !t.deps.length && t !== ts[0]);
  free[0]!.deps = [link(ts[0]!.id, 'FS', 1), link(ts[1]!.id, 'SS', 0, 'auto', 'after the kick-off')];
  free[1]!.deps = [link(ts[0]!.id, 'FF', -2, 'blocked')]; free[1]!.blocker = 'Waiting for the vendor';
  return S;
}
/** What a plan holds that its CSV can carry, with ids replaced by where the item is: compared before and after. */
function shape(S: Plan, C: Computed) {
  const by = new Map(S.items.map(i => [i.id, i])), path = (i: Item | undefined): string => !i ? '' : `${i.parent ? path(by.get(i.parent)) + ' > ' : ''}${i.name}`, rel = (id: string) => S.releases.find(r => r.id === id)?.name ?? '';
  const top = (i: Item) => i.type === 'ms' || i.type === 'ext';
  return {
    items: S.items.map(i => ({
      at: top(i) ? i.name : path(i), type: i.type, owner: i.owner, key: i.key ?? '', status: i.status, startBy: i.startBy ?? '', due: i.due ?? '', startedOn: i.startedOn ?? '', doneOn: i.doneOn ?? '',
      blocker: i.blocker, labels: i.labels ?? [], pi: i.pi ?? '', sprint: i.sprint ?? '', rel: i.type === 'task' ? rel(C.relOf[i.id]!) : rel(i.rel ?? ''),
      target: i.target ?? '', team: i.team ?? '', ref: i.ref ?? '',
      deps: i.deps.filter(l => by.has(l.id)).map(l => [by.get(l.id)!.name, l.type, l.lag, l.st, l.note]).sort(),
    })).sort((a, b) => a.at.localeCompare(b.at)),
    releases: S.releases.map(r => ({ name: r.name, target: r.target, status: r.status, due: r.due ?? '', notes: r.notes })),
  };
}

describe('the CSV download imports back (#661)', () => {
  test('into an empty plan it gives the same items, tree, links, keys and releases', () => {
    const S = plan(), C = calc(S), text = csv(S, C), s = src(text), b = buildImport(s);
    expect(s.tool?.name).toBe('Relyk Chains');
    const P: Plan = { ...blank(), items: [] }; impApply(P, b);
    expect(shape(P, calc(P))).toEqual(shape(S, C));
    expect([b.miss, b.loop, b.unread, b.items.filter(i => i.auto).length]).toEqual([0, 0, 0, 0]);
  });
  test('the ticket keys are in a column whatever Item IDs shows, and a link to 1.1.1 is not read as row 1', () => {
    for (const ids of ['outline', 'key'] as const) {
      const S = plan(); S.itemIds = ids;
      const C = calc(S), rows = parseCSV(csv(S, C)), k = rows[0]!.indexOf('Ticket key');
      expect(rows.slice(1).filter(r => r[k]).map(r => r[k])).toEqual(['SMP-3', 'SMP-8']);
      const P: Plan = { ...blank(), items: [] }; impApply(P, buildImport(src(csv(S, C))));
      expect(shape(P, calc(P)).items.map(i => i.deps)).toEqual(shape(S, C).items.map(i => i.deps));
    }
  });
  test('a CSV downloaded before the Ticket key column still imports as the plan it was', () => {
    const S = plan(), C = calc(S), rows = parseCSV(csv(S, C)), k = rows[0]!.indexOf('Ticket key');
    const old = rows.map(r => r.filter((_, i) => i !== k).map(v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n');
    const P: Plan = { ...blank(), items: [] }; impApply(P, buildImport(src(old)));
    const want = shape(S, C); for (const i of want.items) i.key = '';
    expect(shape(P, calc(P))).toEqual(want);
  });
});

describe('the "For Jira" download imports back (#661)', () => {
  test('into the plan it came from it changes nothing: a custom status and a label with a space stay', () => {
    const S = plan(), was = clone(S), b = buildImport(src(jiraCsv(S, calc(S))));
    expect([...impResults(S, b).values()].filter(r => !r.same).length).toBe(0);
    const x = impApply(S, b);
    expect([x.add.length, x.ch.size]).toEqual([0, 0]);
    expect(S).toEqual(was);
  });
  test('a description never starts with an apostrophe, and one a spreadsheet kept is not read as the note', () => {
    const S = plan(), C = calc(S), text = jiraCsv(S, C), bare = S.items.find(i => i.type === 'task' && !i.notes)!;
    expect(text).not.toContain(`'${JMARK}`);
    const rows = parseCSV(text), d = rows[0]!.indexOf('Description'), row = rows.find(r => r[rows[0]!.indexOf('Relyk Chains id')] === bare.id)!;
    expect(row[d]!.trimStart().startsWith(JMARK)).toBe(true);
    // An older download saved by Excel as .xlsx: the cell is text that starts with the guard's apostrophe, which the
    // sheet reader drops as the CSV reader does (xlsx.ts), so the marker is found and nothing is left as the note.
    const head = ['Summary', 'Issue Type', 'Description'], cells = [`'${JMARK}\nStep 1`, `Real note\n\n${JMARK}\nStep 2`].map(unguard);
    const b = buildImport({ head, rows: [['A', 'Task', cells[0]!], ['B', 'Task', cells[1]!]], m: fromFile([head]).m, place });
    expect(b.items.filter(i => i.type === 'task').map(i => i.notes)).toEqual(['', 'Real note']);
  });
  test('into a new plan PI, sprint and the actual dates come along, and the dialog names what does not', () => {
    const S = plan(), s = fromFile(parseCSV(jiraCsv(S, calc(S)))), P: Plan = { ...blank(), items: [] };
    impApply(P, buildImport({ ...s, place }));
    const a = P.items.find(i => i.name === 'Connector for system A')!, done = S.items.filter(i => i.type === 'task' && i.doneOn).map(i => [i.name, i.startedOn, i.doneOn]);
    expect([a.pi, a.sprint, a.startedOn, a.status]).toEqual(['PI 27.1', 'Sprint 3', '2027-01-11', 'doing']);
    expect(P.items.filter(i => i.type === 'task' && i.doneOn).map(i => [i.name, i.startedOn, i.doneOn])).toEqual(done);
    expect(s.lost).toMatch(/^This is Relyk Chains' own "For Jira" file\. It does not hold the whole plan: /);
    for (const w of ['release', 'milestone', 'external', 'lag', 'custom field', 'Plan file (JSON)']) expect(s.lost).toContain(w);
  });
});
