// Golden tests for import and live sync: the classic import.js and sync.js model functions, sliced out of their files and
// run in a vm beside core.js, against the TS port on the same rows. Made-up ids are renamed to positions before comparing.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import * as core from '../src/model/core';
import * as cm from '../src/model/compute';
import * as ex from '../src/model/export';
import * as im from '../src/model/import';
import * as ip from '../src/model/importPick';
import * as sy from '../src/model/sync';
import { eq } from '../../shared/eq';
import type { Plan } from '../src/model/types';

const ROOT = join(import.meta.dir, '..', '..'), JS = join(import.meta.dir, 'classic');
const slice = (f: string, from: string, to: string) => { const s = readFileSync(join(JS, f), 'utf8'); return s.slice(s.indexOf(from), s.indexOf(to)) };
/** core.js plus import.js's model part (and sync.js's, on request) in a fresh context. */
function classic() {
  const ctx: any = { document: { querySelector: () => null, addEventListener() {} }, Store: { relPage: null }, console, Date, Math, JSON, Set, Map, Object, Array, String, Number, TextDecoder };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(JS, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  vm.runInContext(slice('import.js', 'const IMP=', 'function impPreview') + ';this.Import={IFIELDS,parseCSV,pdate,pstatus,guessMap,buildImport,impMatch,impApply,JMARK};', ctx);
  vm.runInContext(slice('sync.js', 'function syncRows', 'const syncSeenKey') + slice('sync.js', 'const SYST=', 'let syncOut=') + ';this.Sync={syncRows,syncApply,syncGone,syncPending};', ctx);
  return ctx;
}
const put = (ctx: any, name: string, v: unknown) => { ctx.__v = v; vm.runInContext(name + '=__v', ctx) };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** JSON with every id from these lists (in order) renamed to its position. Items' labels (#382) are left out: the
 * classic scripts have none (labels.test.ts covers them). */
function canon(v: unknown, ...lists: { id: string }[][]) {
  const m = new Map<string, string>(); lists.forEach((l, k) => l.forEach((x, n) => { if (!m.has(x.id)) m.set(x.id, `#${k}.${n}`) }));
  return JSON.parse(JSON.stringify(v, (k, x) => k === 'labels' && Array.isArray(x) || k === 'stn' || k === 'blank' ? undefined : typeof x === 'string' && m.has(x) ? m.get(x) : x));
}
// objName is the classic import.js's; the port takes place.
// PI and Sprint (#336) stay unmapped here: import.js doesn't have them (pisprint.test.ts covers them).
const src = (rows: string[][], objName: string, m?: im.FieldMap) => ({ head: rows[0]!.map(h => String(h).trim()), rows: rows.slice(1), m: m || { ...im.guessMap(rows[0]!.map(h => String(h).trim())), pi: -1, sprint: -1 }, objName, place: { feat: { name: 'Ungrouped' }, obj: { name: objName } } });
// What the classic import.js has no counterpart for (the preview's row map, links cut by picking rows, rows placed by
// place, the counts of dates left out, #653) is left out.
// import.js counts a link left out for making a loop with the missing entries; the port counts it on its own (#659).
const builtOut = (b: any) => canon({ ...b, miss: b.miss + (b.loops?.length ?? 0), loops: undefined, cut: undefined, rowItem: undefined, rowDeps: undefined, refs: undefined, loose: undefined, at: undefined, dup: undefined, held: undefined, all: undefined, unread: undefined, endFirst: undefined, lags: undefined, cfBad: undefined }, b.items, b.rels);

const jira = readFileSync(join(ROOT, 'tests', 'jira-export.csv'), 'utf8');
const smp = () => core.norm(core.sample())!;
const jiraOf = (S: Plan) => ex.jiraCsv(S, cm.recalc(S, { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'map', relHide: null, relPage: null }).C);
/** The Jira download as it was before #661 added columns the classic import.js doesn't know (the status's own name,
 * sprint, PI, the actual dates): the file both imports are compared on. test/roundtrip.test.ts covers the new ones. */
const jiraBefore = (S: Plan) => { const rows = im.parseCSV(jiraOf(S)), drop = new Set(rows[0]!.flatMap((h, i) => (ex.JIRA_MORE as readonly string[]).includes(h) ? [i] : [])); return ex.csvText(rows.map(r => r.filter((_, i) => !drop.has(i))), '\r\n') };
const CSVS: [string, string][] = [
  ['jira export', jira],
  ['sample plan Jira download', jiraBefore(smp())],
  // A day-first column and a start after its end read differently on purpose (#653); "dates read for sure" covers them.
  ['plain sheet', 'Task name,Owner,Start,Finish,Predecessors,Status,Feature,Notes\nDesign,Ann,3/4/2027,3/14/2027,,Done,UI,"multi\nline"\nBuild,Bo,4/15/2027,2027-05-01,1FS;3,in progress,UI,\nTest,,04-May-27,46600,2 SS,blocked,QA,=1+1\nShip,,,,"1, 2, 9",,QA,\'=x\n'],
  ['semicolons and tabs', 'name;deps;type\nA;;epic\nB;A-1;story\n'],
  ['tabbed', 'Summary\tIssue key\tIssue Type\tParent\nE\tK-1\tEpic\t\nS\tK-2\tStory\tK-1\nSub\tK-3\tSub-task\tK-2\n'],
];

describe('dates read for sure (#653)', () => {
  const build = (csv: string) => im.buildImport(src(im.parseCSV(csv), 'X'));
  test('a date that does not exist, a bare number or words are not read as some other day', () => {
    for (const v of ['2027-02-29', '2027-13-45', '12', '19999', 'next Tuesday', '02/30/2027', '31-Feb-2027']) expect(im.pdate(v)).toBe('');
    expect([im.pdate('05.03.2027'), im.pdate('25-03-2027'), im.pdate('2028-02-29')]).toEqual(['2027-03-05', '2027-03-25', '2028-02-29']);
  });
  test('a column is read one way round: one day-first date makes the whole column day first', () => {
    const b = build('Summary,Due date\nA,25/03/2027\nB,05/03/2027\n');
    expect(b.items.filter(i => i.type === 'task').map(i => i.due)).toEqual(['2027-03-25', '2027-03-05']);
    expect(build('Summary,Due date\nA,03/25/2027\nB,05/03/2027\n').items.filter(i => i.type === 'task').map(i => i.due)).toEqual(['2027-03-25', '2027-05-03']);
  });
  test('dates that cannot be read are left empty and counted in the notes', () => {
    const b = build('Summary,Due date\nA,12\nB,next Tuesday\nC,2027-02-29\nD,2027-03-01\n');
    expect([b.unread, b.items.filter(i => i.type === 'task').map(i => i.due)]).toEqual([3, ['', '', '', '2027-03-01']]);
    expect(im.impNotes(b)).toContain('3 dates could not be read for sure and will be left empty. Dates read best as 2027-03-31.');
  });
  test('an end before its start leaves the start empty for tasks and features alike, with a note', () => {
    const b = build('Summary,Issue Type,Target start,Target end,Actual start,Actual end\nDC-3,Task,2027-02-10,2027-02-01,2027-02-12,2027-02-11\nDC-4,Epic,2027-05-10,2027-05-01,,\n');
    const by = (n: string) => b.items.find(i => i.name === n)!;
    expect([by('DC-3').startBy, by('DC-3').due, by('DC-3').startedOn, by('DC-3').doneOn, by('DC-4').startBy, by('DC-4').due]).toEqual(['', '2027-02-01', '', '2027-02-11', '', '2027-05-01']);
    expect(im.impNotes(b)).toContain('2 items have an end before their start; the start will be left empty.');
  });
});

describe('a status that says it is not done (#657)', () => {
  test('Not Done, Incomplete, Undone and Abandoned come in as not started; done words still read as done', () => {
    expect(['Not Done', 'Incomplete', 'Undone', 'Abandoned', 'Not completed', 'Unresolved', 'Unfinished'].map(im.pstatus)).toEqual(Array(7).fill('todo'));
    expect(['Done', 'Complete', 'Completed', 'Closed', 'Resolved', 'Released', 'Finished', 'Accepted'].map(im.pstatus)).toEqual(Array(8).fill('done'));
  });
  test('Hide done keeps them, and the import makes them not started', () => {
    const rows = im.parseCSV('Summary,Status\nA,Not Done\nB,Incomplete\nC,Undone\nD,Abandoned\nE,Done\n'), s = src(rows, 'X');
    expect(s.rows.map(r => im.rowDone(r, s.m))).toEqual([false, false, false, false, true]);
    expect(im.buildImport(s).items.filter(i => i.type === 'task').map(i => i.status)).toEqual(['todo', 'todo', 'todo', 'todo', 'done']);
  });
});

describe('a link that would make a loop with the plan\'s own links (#659)', () => {
  const made = { feat: { name: 'Ungrouped' }, obj: { name: 'Imported work' } };
  const csv = (t: string, fid?: string) => { const r = im.parseCSV(t); return { head: r[0]!, rows: r.slice(1), m: im.guessMap(r[0]!), place: fid ? { ...made, feat: { id: fid } } : made } };
  // The ticket's plan: C (UDM-22) waits on B (UDM-21), which waits on A (UDM-11).
  const plan = () => { const P: Plan = { ...core.blank(), items: [] }; im.impApply(P, im.buildImport(csv('Summary,Issue key,Issue Type,Parent,Depends on\nEpic,UDM-1,Epic,,\nA,UDM-11,Story,UDM-1,\nB,UDM-21,Story,UDM-1,UDM-11\nC,UDM-22,Story,UDM-1,UDM-21\n'))); return P };
  const by = (P: Plan, k: string) => P.items.find(i => i.key === k)!, nLinks = (P: Plan) => P.items.reduce((s, i) => s + i.deps.length, 0);
  const waits = (P: Plan, k: string) => by(P, k).deps.map(l => P.items.find(i => i.id === l.id)!.key);
  /** Whether some item of P waits on itself. */
  const looped = (P: Plan) => { const C = cm.compute(P); return P.items.some(i => cm.downOf(C, [i.id]).has(i.id)) };
  test('A waits on C from the file is left out and counted; the summary\'s links are the links the plan gains', () => {
    const P = plan(), n0 = nLinks(P), b = im.buildImport(csv('Summary,Issue key,Depends on\nA v2,UDM-11,UDM-22\nC,UDM-22,\nD,UDM-30,UDM-11\n', by(P, 'UDM-1').id));
    expect(im.impSummary(b, P)).toBe('Will add 1 task to Epic and 1 link. No objectives or features created. 1 already in this plan will be updated.');
    expect(im.impNotes(b, im.impDry(P, b))).toContain('1 link would make a loop and will be skipped: UDM-11 waits on UDM-22.');
    const x = im.impApply(P, b);
    expect([x.loops, nLinks(P) - n0, waits(P, 'UDM-11'), waits(P, 'UDM-30'), by(P, 'UDM-11').name, looped(P)]).toEqual([['UDM-11 waits on UDM-22'], 1, [], ['UDM-11'], 'A v2', false]);
    // The preview's Result column: C is unchanged, as the link to it wasn't made.
    const Q = plan(), b2 = im.buildImport(csv('Summary,Issue key,Depends on\nA,UDM-11,UDM-22\nC,UDM-22,\n')), r = im.impResults(Q, b2);
    expect(b2.items.filter(i => i.key).map(i => r.get(i.id)!.same)).toEqual([true, true]);
  });
  test('a loop that runs through an item the file adds is caught too', () => {
    // A waits on N (new) and N waits on C, which waits on B, which waits on A.
    const P = plan(), b = im.buildImport(csv('Summary,Issue key,Depends on\nA,UDM-11,UDM-40\nN,UDM-40,UDM-22\nC,UDM-22,\n', by(P, 'UDM-1').id));
    expect(im.impSummary(b, P)).toMatch(/^Will add 1 task to Epic and 1 link\./);
    const x = im.impApply(P, b);
    expect([x.loops, waits(P, 'UDM-11'), waits(P, 'UDM-40'), looped(P)]).toEqual([['UDM-40 waits on UDM-22'], ['UDM-40'], [], false]);
  });
  test('a feature that would wait on what waits on its own task is caught', () => {
    const P = plan(), b = im.buildImport(csv('Summary,Issue key,Issue Type,Depends on\nEpic,UDM-1,Epic,UDM-22\nC,UDM-22,Story,\n'));
    const x = im.impApply(P, b);
    expect([x.loops, by(P, 'UDM-1').deps, looped(P)]).toEqual([['UDM-1 waits on UDM-22'], [], false]);
  });
  test('a link that makes no loop still comes in, and a loop inside the file says the same thing', () => {
    const P = plan(), x = im.impApply(P, im.buildImport(csv('Summary,Issue key,Depends on\nC,UDM-22,UDM-11\nA,UDM-11,\n')));
    expect([x.loops, waits(P, 'UDM-22')]).toEqual([[], ['UDM-21', 'UDM-11']]);
    const b = im.buildImport(csv('Summary,Issue key,Depends on\nA,K-1,K-2\nB,K-2,K-1\n'));
    expect([b.nl, b.loops, b.miss, im.impNotes(b).filter(n => /link|dependency/.test(n))]).toEqual([1, ['K-2 waits on K-1'], 0, ['1 link would make a loop and will be skipped: K-2 waits on K-1.']]);
  });
});

describe('small things around links (#861)', () => {
  const build = (t: string) => { const r = im.parseCSV(t); return im.buildImport({ head: r[0]!, rows: r.slice(1), m: im.guessMap(r[0]!, r.slice(1)), place: { feat: { name: 'Ungrouped' }, obj: { name: 'X' } } }) };
  test('a task that depends on itself is a loop of one, not a dependency that names no item', () => {
    const b = build('Name,Key,Depends on\nSelf loop,UDM-50,UDM-50\nNo key,,2\n');
    expect([b.miss, im.impNotes(b)]).toEqual([0, ['2 links would make a loop and will be skipped: UDM-50 waits on itself, No key waits on itself.']]);
    // Into a plan, a row matched by its name may name the plan's own key for it.
    const P: Plan = { ...core.blank(), items: [] }; im.impApply(P, build('Name,Key,Feature\nA,K-1,F\n'));
    const c = build('Name,Feature,Depends on\nA,F,K-1\n');
    expect([im.impNotes(c, im.impDry(P, c)), im.impIdle(im.impDry(P, c))]).toEqual([['1 link would make a loop and will be skipped: K-1 waits on itself.'], true]);
  });
  test('a link Jira names on both of its rows is named once, and more than five are counted', () => {
    const b = build('Summary,Issue key,Inward issue link (Blocks),Outward issue link (Blocks)\nA,K-1,K-2,K-2\nB,K-2,K-1,K-1\n');
    expect([b.nl, b.loops]).toEqual([1, ['K-2 waits on K-1']]);
    const many = build('Name,Key,Depends on\n' + [1, 2, 3, 4, 5, 6, 7].map(i => `T${i},K-${i},K-${i}`).join('\n'));
    expect(im.impNotes(many)[0]).toMatch(/^7 links would make a loop and will be skipped: K-1 waits on itself, .*, K-5 waits on itself and 2 more\.$/);
  });
  test('headings Blocks, Predecessor and Successors are read, and Successors keeps the link type', () => {
    const fields = (h: string[]) => { const m = im.guessMap(h); return [m.deps, m.blocks] };
    expect([['Name', 'Blocks'], ['Name', 'Predecessor'], ['Name', 'Successors'], ['Name', 'Blocked by', 'Blocks']].map(fields)).toEqual([[-1, 1], [1, -1], [-1, 1], [1, 2]]);
    // Only the inward column: "Blocks" inside its heading is not the other end of the link.
    expect(fields(['Summary', 'Inward issue link (Blocks)', 'Inward issue link (Blocks deploy)'])).toEqual([1, -1]);
    const b = build('Task name,Successors\nDesign,"2SS, 3"\nBuild,\nShip,\n'), t = (n: string) => b.items.find(i => i.name === n)!;
    expect(['Build', 'Ship'].map(n => t(n).deps.map(l => [l.id === t('Design').id, l.type]))).toEqual([[[true, 'SS']], [[true, 'FS']]]);
  });
  test('lags, and values that are not among a custom field\'s choices, are named as left out (#662)', () => {
    const t = im.parseCSV('Task name,Predecessors,Risk level,Points\nDesign,,High,3\nBuild,1FS +2d,Purple,many\nShip,"2SS-1w, 1FS+0d",purple,\nSign off,3,Purple,5\n');
    const fields = [{ id: 'r', name: 'Risk level', type: 'select' as const, options: ['Low', 'High'] }, { id: 'p', name: 'Points', type: 'number' as const }];
    const s = { head: t[0]!, rows: t.slice(1), m: im.guessMap(t[0]!, t.slice(1)), place: { feat: { name: 'U' }, obj: { name: 'X' } }, fields }, b = im.buildImport(s);
    expect([b.nl, b.lags, im.impNotes(b)]).toEqual([4, ['1FS +2d', '2SS-1w'], [
      '2 lags will be left out (1FS +2d, 2SS-1w): the links come in without them, since a plan counts lag in steps, not in days.',
      '3 "Risk level" values are not among that field\'s choices and will be left out: Purple, purple.', '1 "Points" value is not a number and will be left out: many.']]);
    // One link given on both its rows, as MS Project does, has one lag.
    expect(build('Name,Key,Predecessors,Successors\nA,K-1,,K-2FS+2d\nB,K-2,K-1FS+2d,\n').lags).toEqual(['K-1FS+2d']);
    // Only the ticked rows' own are counted; keys with a dash and a note after a key are no lags.
    expect(im.buildImport({ ...s, pick: new Set([0, 3]) }).lags).toEqual([]);
    expect(build('Name,Key,Depends on\nA,K-1,\nB,K-2,K-1\nC,K-3,K-2 - 4 days of review\n').lags).toEqual([]);
  });
  test('impIdle(): only a file that changes nothing at all is nothing to import; a new release is something', () => {
    const P: Plan = { ...core.blank(), items: [] }, t = 'Name,Key,Feature,Release\nA,K-1,F,\n'; im.impApply(P, build(t));
    const idle = (s: string) => { const b = build(s); return im.impIdle(im.impDry(P, b)) };
    expect([idle(t), idle(t.replace('A,', 'A v2,')), idle(t + 'B,K-2,F,\n'), idle(t.replace(',F,', ',F,R1'))]).toEqual([true, false, false, false]);
  });
});

// The weekly refresh: the same tracker export imported again into the plan made from it. Fixtures in tests/imports.
describe('importing again into this plan (#663)', () => {
  const made = { feat: { name: 'Ungrouped' }, obj: { name: 'Imported work' } };
  const file = (f: string, o: Partial<im.ImportSrc> = {}): im.ImportSrc => { const r = im.parseCSV(readFileSync(join(ROOT, 'tests', 'imports', f), 'utf8')); return { head: r[0]!, rows: r.slice(1), m: im.guessMap(r[0]!), place: made, ...o } };
  const plan = () => { const P: Plan = { ...core.blank(), items: [] }; im.impApply(P, im.buildImport(file('again-plan.csv'))); return P };
  const by = (P: Plan, k: string) => P.items.find(i => i.key === k)!, row = (s: im.ImportSrc, k: string) => s.rows.findIndex(r => r[s.m.key!] === k);
  /** How many of P's items differ from their copy in `was`. */
  const changed = (P: Plan, was: Plan) => was.items.filter(i => JSON.stringify(i) !== JSON.stringify(P.items.find(x => x.id === i.id))).length;
  test('the summary and the result count the items that change, not the ones that match', () => {
    const P = plan(), same = im.buildImport(file('again-plan.csv'));
    expect(im.impSummary(same, P)).toBe('Nothing to add, nothing to update.');
    expect([...im.impResults(P, same).values()].every(r => r.same)).toBe(true);
    const was = clone(P), b = im.buildImport(file('again-v2.csv'));
    expect(im.impSummary(b, P)).toBe('Will add 1 task to Query API and 1 link. No objectives or features created. 3 already in this plan will be updated.');
    const x = im.impApply(P, b);
    expect([x.add.length, x.ch.size, changed(P, was), P.items.length - was.items.length]).toEqual([1, 3, 3, 1]);
  });
  test('a group the import makes up but never creates is not listed, and nothing asks where it should go', () => {
    // Poller and Retry name no feature; Dead letter queue names one the sample plan has.
    const S = smp(), f = S.items.find(i => i.name === 'Source connectors')!.id, s = file('again-tasks.csv', { place: { feat: { id: f }, obj: { name: 'again-tasks' } } });
    const b = im.buildImport(s), r = im.impResults(S, b), gone = new Set(b.items.filter(i => !r.get(i.id)!.e && !r.get(i.id)!.add).map(i => i.id));
    expect(b.items.filter(i => gone.has(i.id)).map(i => [i.type, i.name])).toEqual([['obj', 'again-tasks']]);
    expect(ip.impTree(b, s, gone).map(n => n.name)).toEqual(['Poller', 'Retry', 'Source connectors', 'Dead letter queue']);
    expect(im.impLoose(b, r)).toEqual({ feat: true, obj: false });
    // Once the three tasks are in the plan, the same file adds nothing. Poller and Retry matched by name in the feature
    // chosen, so that choice stays; with ticket keys they match wherever they are and nothing is asked.
    im.impApply(S, b);
    const b2 = im.buildImport(s), r2 = im.impResults(S, b2);
    expect([im.impLoose(b2, r2), b2.items.filter(i => r2.get(i.id)!.add).length, im.impSummary(b2, S)]).toEqual([{ feat: true, obj: false }, 0, 'Nothing to add, nothing to update.']);
    S.items.find(i => i.name === 'Poller')!.key = 'T-1'; S.items.find(i => i.name === 'Retry')!.key = 'T-2';
    const t = im.parseCSV('Summary,Issue key\nPoller,T-1\nRetry,T-2\n'), b3 = im.buildImport({ head: t[0]!, rows: t.slice(1), m: im.guessMap(t[0]!), place: made });
    expect(im.impLoose(b3, im.impResults(S, b3))).toEqual({ feat: false, obj: false });
  });
  test('a feature the file only names never renames the plan\'s feature', () => {
    const S = smp(), s = file('again-tasks.csv'); s.rows[2]![2] = 'SOURCE CONNECTORS';
    const x = im.impApply(S, im.buildImport(s));
    expect([S.items.some(i => i.name === 'Source connectors'), S.items.some(i => i.name === 'SOURCE CONNECTORS'), x.ch.size]).toEqual([true, false, 0]);
  });
  test('Only new: a new task keeps its link to a task already in the plan, which is not touched', () => {
    const P = plan(), was = clone(P), s = file('again-v2.csv'), full = im.buildImport(s), r = im.impResults(P, full);
    // Only new unticks every row whose item the plan has; `has` says which plan item each of those rows is.
    const pick = new Set([row(s, 'UDM-23')]), has = new Map(s.rows.flatMap((_, ri) => { const e = r.get(full.rowItem[ri]!)?.e; return e && !pick.has(ri) ? [[ri, e] as const] : [] }));
    const b = im.buildImport({ ...s, pick, has });
    expect([b.nl, b.cut]).toEqual([1, 0]);
    expect(im.impSummary(b, P, 7)).toBe('Will add 1 task to Query API and 1 link. No objectives or features created. 7 rows not selected.');
    im.impApply(P, b);
    expect([by(P, 'UDM-23').deps.map(l => l.id), changed(P, was)]).toEqual([[by(P, 'UDM-22').id], 0]);
    // The other way round (a task of the plan would wait on the new one) would change the plan's task: still cut.
    const t = 'Summary,Issue key,Inward issue link (Blocks)\nGraphQL layer,UDM-22,UDM-30\nNew,UDM-30,\n', rows = im.parseCSV(t), s2 = { head: rows[0]!, rows: rows.slice(1), m: im.guessMap(rows[0]!), place: { ...made, feat: { id: by(P, 'UDM-20').id } } };
    const b2 = im.buildImport({ ...s2, pick: new Set([1]), has: new Map([[0, by(P, 'UDM-22').id]]) });
    expect([b2.nl, b2.cut]).toEqual([0, 1]);
  });
  test('a file of new rows only: Depends on and Blocks find the plan\'s items by ticket key (#862)', () => {
    const P = plan(), top = (t: string) => { const r = im.parseCSV(t); return im.buildImport({ head: r[0]!, rows: r.slice(1), m: im.guessMap(r[0]!, r.slice(1)), place: made }) };
    const make = () => top('Name,Key,Type,Feature,Depends on\nCache layer,UDM-60,Story,Query API,udm-22\nCache rules,UDM-61,Story,Query API,"UDM-60, UDM-21SS, UDM-99"\n');
    const b = make();
    expect([im.impSummary(b, P), im.impNotes(b, im.impDry(P, b))]).toEqual(['Will add 2 tasks to Query API and 3 links. No objectives or features created.', ['1 dependency entry names no item in the file or in this plan and will be skipped.']]);
    expect(im.impNotes(b)).toEqual(['3 dependency entries name no item in the file and will be skipped.']);
    im.impApply(P, b);
    const waits = (k: string) => by(P, k).deps.map(l => [P.items.find(i => i.id === l.id)!.key, l.type]);
    expect([waits('UDM-60'), waits('UDM-61')]).toEqual([[['UDM-22', 'FS']], [['UDM-60', 'FS'], ['UDM-21', 'SS']]]);
    // Again: the links are there, so nothing changes and nothing is said to be missing but the unknown key.
    expect([im.impSummary(make(), P), im.impDry(P, make()).found]).toEqual(['Nothing to add, nothing to update.', 2]);
    // Blocks gives the plan's own task the link, which is a change to it; one that would close a loop is left out.
    const c = top('Name,Key,Type,Feature,Depends on,Outward issue link (Blocks)\nSchema v2,UDM-70,Story,Query API,,UDM-12\nLoop,UDM-71,Story,Query API,UDM-22,UDM-21\n'), x = im.impApply(P, c);
    expect([waits('UDM-12'), waits('UDM-71'), waits('UDM-21'), x.loops, x.ch.size]).toEqual([[['UDM-70', 'FS']], [['UDM-22', 'FS']], [['UDM-11', 'FS']], ['UDM-21 waits on UDM-71'], 1]);
  });
  test('only a whole entry is a key of the plan\'s, and a number is a key of the file\'s, else the plan\'s, else a row\'s number (#862)', () => {
    const P = plan(), file = (t: string) => { const r = im.parseCSV(t); return im.buildImport({ head: r[0]!, rows: r.slice(1), m: im.guessMap(r[0]!, r.slice(1)), place: made }) };
    const got = (Q: Plan, t: string) => { const b = file(t), x = im.impDry(Q, b); return [b.nl, b.miss, x.found, x.links.map(([, l]) => [Q.items.find(i => i.id === l.id)?.key ?? 'new', l.type])] };
    expect(got(P, 'Name,Key,Depends on\nA,K-1,"acme/udm-22#14, see UDM-21, UDM-21 first"\n')).toEqual([0, 3, 0, []]);
    expect(got(P, 'Name,Key,Depends on\nA,K-1,"UDM-22SS +2d, udm-21 FF"\n')).toEqual([0, 2, 2, [['UDM-22', 'SS'], ['UDM-21', 'FF']]]);
    // Smartsheet and MS Project: tickets numbered 1001…, Predecessors by row. So too with one such key among Jira's.
    for (const k of ['1001', 'K-1']) expect(got(P, `Name,Key,Predecessors\nA,${k},\nB,1002,1\nC,1003,"2SS, 1003"\n`)).toEqual([2, 0, 0, [['new', 'FS'], ['new', 'SS']]]);
    // Tickets numbered 1, 2…: "2" is the plan's ticket 2, not the file's second row; "1" is nobody's, so the first row.
    by(P, 'UDM-22').key = '2'; expect(got(P, 'Name,Key,Depends on\nA,7,2\nB,8,"7, 1"\nC,9,1\n')).toEqual([2, 0, 0, [['new', 'FS'], ['new', 'FS'], ['2', 'FS']]]);
    const lp = file('Name,Key,Depends on\nA,7,2\nB,8,7\n'); expect([im.impNotes(lp).length, im.impNotes(lp, im.impDry(P, lp))]).toEqual([1, []]);
    // The row's own key as well as its number: that link stays beside the one to the plan's ticket.
    expect(got(P, 'Name,Key,Depends on\nA,7,"2, 8"\nB,8,\n')).toEqual([1, 0, 0, [['new', 'FS'], ['2', 'FS']]]);
    // Two of the plan's tasks with one key: neither is linked, and it is said.
    by(P, 'UDM-21').key = '2'; expect(got(P, 'Name,Key,Depends on\nA,7,2\nB,8,\n')).toEqual([1, 0, -1, []]);
  });
  test('a key twice in the file is one item: the second row is skipped and named', () => {
    const P = plan(), s = file('again-edge.csv'), b = im.buildImport(s);
    expect([b.dup, b.items.filter(i => i.key === 'UDM-22').length]).toEqual([[[4, 'UDM-22']], 1]);
    expect(im.impNotes(b)).toContain('1 row repeats a ticket key from a row above it (UDM-22) and will be skipped: a ticket key is one item. If that column is not a ticket key, set Ticket key to "Not in file".');
    expect(ip.impTree(b, s).filter(n => n.why).map(n => [n.key, n.why])).toEqual([['UDM-22', 'dup']]);
    im.impApply(P, b);
    expect(P.items.filter(i => i.key === 'UDM-22').map(i => i.owner)).toEqual(['First Owner']);
  });
  test('a key the plan uses on another kind of item is flagged; a match ignoring case keeps the plan\'s key; a reopened task loses its actual end', () => {
    const P = plan(), b = im.buildImport(file('again-edge.csv')), d = im.impDry(P, b), epic = b.items.find(i => i.key === 'UDM-21')!;
    expect([epic.type, [...d.clash].map(([id, e]) => [id, e.type]), im.impResults(P, b).get(epic.id)!.clash]).toEqual(['feat', [[epic.id, 'task']], 'task']);
    expect(im.impNotes(b, d)).toContain('1 row has a ticket key that another kind of item in this plan already uses (UDM-21); it will be added as a new item. Uncheck it to leave it out.');
    expect([by(P, 'UDM-12').status, by(P, 'UDM-12').doneOn]).toEqual(['done', '2027-01-28']);
    im.impApply(P, b);
    expect([P.items.some(i => i.key === 'udm-11'), by(P, 'UDM-11').doneOn, by(P, 'UDM-12').status, by(P, 'UDM-12').doneOn]).toEqual([false, '2027-01-14', 'todo', '']);
  });
});

describe('import matches import.js', () => {
  test('parseCSV(), pdate(), pstatus()', () => {
    const O = classic().Import;
    for (const [, t] of CSVS) expect(im.parseCSV(t)).toEqual(clone(O.parseCSV(t)));
    // A bare number such as 19999 isn't a date any more (#653): "dates read for sure" covers it.
    for (const v of ['2027-01-05x', '45000', '45000.5', '3/4/27', '13/4/2027', '2/30/2027', '15/Jan/27 12:00 AM', '1 March 2027', 'March 3, 2027', 'nope', '', null])
      expect(im.pdate(v)).toBe(O.pdate(v));
    for (const v of ['Closed', 'In Review', 'On hold', 'Backlog', '', null]) expect(im.pstatus(v)).toBe(O.pstatus(v));
  });
  for (const [name, t] of CSVS) test('buildImport(): ' + name, () => {
    const O = classic().Import, rows = im.parseCSV(t);
    // PI and Sprint (#336) are fields import.js doesn't have.
    const m = im.guessMap(rows[0]!);
    expect(m).toEqual({ ...clone(O.guessMap(rows[0])), pi: m.pi, sprint: m.sprint });
    expect(builtOut(im.buildImport(src(rows, 'Imported work')))).toEqual(builtOut(clone(O.buildImport(src(rows, 'Imported work')))));
  });
  for (const [name, t] of CSVS) test('impApply() into a new plan and again into it: ' + name, () => {
    const old = classic(), rows = im.parseCSV(t);
    const run = (I: any, P: Plan) => { const a = I.impApply(P, I.buildImport(src(rows, 'X'))); const b = I.impApply(P, I.buildImport(src(rows, 'X'))); return { a: [a.upd.length, a.add.length], b: [b.upd.length, b.add.length], P } };
    const mine = run(im, { ...core.blank(), items: [] }), theirs = clone(run(old.Import, { ...old.Core.blank(), items: [] }));
    expect(canon(mine, mine.P.items, mine.P.releases)).toEqual(canon(theirs, theirs.P.items, theirs.P.releases));
  });
  test('impApply() with a new owner drops the person picked before; the same owner keeps them (#200)', () => {
    const csv = (o1: string, o2: string) => im.parseCSV(`Summary,Issue key,Issue Type,Assignee\nE,K-1,Epic,\nOne,K-2,Story,${o1}\nTwo,K-3,Story,${o2}\n`);
    const P: Plan = { ...core.blank(), items: [] };
    im.impApply(P, im.buildImport(src(csv('Ann', 'Bo'), 'X')));
    const one = P.items.find(i => i.key === 'K-2')!, two = P.items.find(i => i.key === 'K-3')!;
    one.ownerId = 7; two.ownerId = 8;
    im.impApply(P, im.buildImport(src(csv('Cy', 'Bo'), 'X')));
    expect([one.owner, two.owner, two.ownerId]).toEqual(['Cy', 'Bo', 8]);
    expect('ownerId' in one).toBe(false);
  });

  test('the Jira download brings back the release of an objective, a milestone and an external (#565)', () => {
    const S = smp(), pick = ['obj', 'ms', 'ext'].map(t => S.items.find(i => i.type === t)!); for (const i of pick) i.rel = S.releases[0]!.id;
    const rows = im.parseCSV(jiraOf(S)), P = clone(S); for (const i of P.items) if (pick.some(p => p.id === i.id)) i.rel = '';
    im.impApply(P, im.buildImport(src(rows, 'X')));
    expect(pick.map(p => P.items.find(i => i.id === p.id)!.rel)).toEqual(pick.map(() => S.releases[0]!.id));
  });
  test('impApply() into the sample plan from its own Jira download changes nothing', () => {
    const old = classic(), S = smp(), rows = im.parseCSV(jiraOf(S));
    const P = clone(S), x = im.impApply(P, im.buildImport(src(rows, 'X')));
    const Q = clone(S); put(old, 'S', Q); const y = old.Import.impApply(Q, old.Import.buildImport(src(rows, 'X')));
    expect([x.upd.length, x.add.length]).toEqual([y.upd.length, y.add.length]);
    expect(x.add.length).toBe(0);
    expect(canon(P, P.items, P.releases)).toEqual(canon(clone(Q), Q.items, Q.releases));
    expect(im.impSummary(im.buildImport(src(rows, 'X')), S)).toBe('Nothing to add, nothing to update.');
  });
});

describe('live sync matches sync.js', () => {
  const rec = (key: string, title: string, type: string, cat: string, o: Partial<sy.SyncRec> = {}): sy.SyncRec => ({ key, title, type, status: '', status_category: cat, assignee: '', due: '', start: '', done: '', parent_key: '', blocks: [], labels: [], release: '', url: 'http://jira.example/browse/' + key, ...o });
  const pull = (): sy.SyncState & { records: sy.SyncRec[] } => ({ label: 'Jira', owns: ['name', 'status', 'owner', 'due'], records: [rec('SYN-1', 'Epic one', 'Epic', 'doing'), rec('SYN-2', 'Story two', 'Story', 'done', { parent_key: 'SYN-1', assignee: 'Kim', due: '2027-05-01', blocks: ['SYN-3'] }), rec('SYN-3', 'Story three', 'Story', 'todo', { parent_key: 'SYN-1', release: 'R9' }), rec('S1-T1', 'Renamed', 'Story', 'done', { assignee: '' })] });
  test('syncApply() three times, syncGone(), syncPending()', () => {
    const old = classic(), S = smp(); S.items.find(i => i.type === 'task')!.key = 'S1-T1'; S.items.filter(i => i.type === 'task')[1]!.key = 'GONE-1';
    const steps = (Sy: any, P: Plan) => {
      const st = pull(), out: any[] = [];
      Sy.syncApply(P, st); out.push(clone(P)); Sy.syncApply(P, st); out.push(JSON.stringify(P) === JSON.stringify(out[0]));
      st.records[1]!.assignee = ''; st.records[1]!.due = ''; st.records[1]!.title = 'Story 2'; Sy.syncApply(P, st); out.push(clone(P));
      out.push(Sy.syncGone(P, st).map((i: any) => i.key));
      P.items.find(i => i.key === 'SYN-3')!.status = 'doing'; P.items.find(i => i.key === 'SYN-2')!.owner = 'Lee';
      // held (#667) is new: the classic Send said nothing about Blocked.
      out.push(Sy === sy ? { ...sy.syncPending(P, st, true), held: undefined, left: undefined } : (put(old, 'S', P), old.Sync.syncPending(st, true)));
      return { out, P };
    };
    const A = clone(S); put(old, 'S', A);
    const theirs = clone(steps(old.Sync, A)), mine = steps(sy, clone(S));
    expect(canon(mine, mine.P.items, mine.P.releases)).toEqual(canon(theirs, theirs.P.items, theirs.P.releases));
    expect(mine.out[1]).toBe(true);
  });
  /** A hand-built plan of features, one objective each or all in one, with the tasks named, and the tracker's issues for it. */
  const T = (key: string, title: string, type: string, parent_key = '') => rec(key, title, type, 'todo', { parent_key });
  const built = (feats: [string, string, string[]][]) => core.norm({ ...core.blank(), items: [...[...new Set(feats.map(f => f[0]))].map(o => core.mk(o, 'obj', null, o)), ...feats.flatMap(([o, f, ts], i) => [core.mk(`f${i}`, 'feat', o, f), ...ts.map((t, j) => core.mk(`f${i}t${j}`, 'task', `f${i}`, t))])] })!;
  const keys = (P: Plan) => P.items.map(i => `${i.id} ${i.key}`), jr = (records: sy.SyncRec[]) => ({ label: 'Jira', owns: ['name', 'status', 'owner', 'due'], records });
  test('the first pull gives a hand-built plan its keys, with the same names in every feature or objective (#860)', () => {
    const P = built([['O', 'Web', ['Build', 'Testing']], ['O', 'App', ['Testing']], ['O', 'API', ['Testing']]]), st = jr([T('I-1', 'O', 'Initiative'), T('W', 'Web', 'Epic', 'I-1'), T('A', 'App', 'Epic', 'I-1'), T('P', 'API', 'Epic', 'I-1'), T('W-1', 'Build', 'Story', 'W'), T('W-2', 'Testing', 'Story', 'W'), T('A-1', 'Testing', 'Story', 'A'), T('P-1', 'Testing', 'Story', 'P')]);
    const x = sy.syncApply(P, st);
    expect([x.add.length, x.say, keys(P)]).toEqual([0, [], ['O I-1', 'f0 W', 'f0t0 W-1', 'f0t1 W-2', 'f1 A', 'f1t0 A-1', 'f2 P', 'f2t0 P-1']]);
    const o = sy.syncPending(P, st, true); expect([o.create, o.left]).toEqual([[], '']);
    // "API" under each of two objectives, and a "Testing" written later into a synced plan.
    const Q = built([['O', 'API', ['Build']], ['R', 'API', ['Build']]]), two = jr([T('I-1', 'O', 'Initiative'), T('I-2', 'R', 'Initiative'), T('X', 'API', 'Epic', 'I-1'), T('Y', 'API', 'Epic', 'I-2'), T('X-1', 'Build', 'Story', 'X'), T('Y-1', 'Build', 'Story', 'Y')]);
    expect([sy.syncApply(Q, two).add.length, keys(Q)]).toEqual([0, ['O I-1', 'R I-2', 'f0 X', 'f0t0 X-1', 'f1 Y', 'f1t0 Y-1']]);
    P.items.push(core.mk('new', 'task', 'f0', 'Docs')); P.items.push(core.mk('new2', 'task', 'f1', 'Docs')); st.records.push(T('W-3', 'Docs', 'Story', 'W'));
    expect([sy.syncApply(P, st).add.length, keys(P).slice(-2)]).toEqual([0, ['new W-3', 'new2 ']]);
  });
  test('two issues that could be one task are added, the task is named, and Send creates nothing for it (#860)', () => {
    const P = built([['O', 'Web', ['Testing']]]), st = jr([T('I-1', 'O', 'Initiative'), T('W', 'Web', 'Epic', 'I-1'), T('W-1', 'Testing', 'Story', 'W'), T('W-2', 'Testing', 'Story', 'W')]);
    const say = sy.unlinkedSay(['Testing'], 'Jira'), x = sy.syncApply(P, st); expect(say).toContain('has the name: Testing.');
    expect([x.add.map(i => i.key), P.items.find(i => i.id === 'f0t0')!.key, x.say, x.holds]).toEqual([['W-1', 'W-2'], '', [say], [say]]);
    // Stored and read back, and at every later pull, it is the same.
    const Q = core.norm(clone(P))!, was = clone(Q), y = sy.syncApply(Q, st); expect([y.add.length, y.say, Q]).toEqual([0, [say], was]);
    const o = sy.syncPending(Q, st, true); expect([o.create, o.say, o.left]).toEqual([[], [], say]);
    // Another name makes it a task of its own; so does a key, or the added ones going.
    const old = Q.items.find(i => i.id === 'f0t0')!; old.name = 'Smoke test'; expect([sy.syncPending(Q, st, true).create, sy.syncPending(Q, st, true).left]).toEqual([[{ item_id: 'f0t0' }], '']);
    // Two epics of one feature's name: neither the feature's tasks are sent.
    const R = built([['O', 'API', ['Build']]]), ep = jr([T('I-1', 'O', 'Initiative'), T('X', 'API', 'Epic', 'I-1'), T('Y', 'API', 'Epic', 'I-1')]);
    expect(sy.syncApply(R, ep).say).toEqual([sy.unlinkedSay(['API'], 'Jira')]); const s = sy.syncPending(R, ep, true); expect([s.create, s.left]).toEqual([[], sy.unlinkedSay(['Build'], 'Jira')]);
  });
  test('a link from the tracker that would make a loop with the plan\'s own is left out and said (#659)', () => {
    const P = smp(), st = pull(); sy.syncApply(P, st);
    const two = P.items.find(i => i.key === 'SYN-2')!, three = P.items.find(i => i.key === 'SYN-3')!;
    expect(three.deps.map(l => l.id)).toEqual([two.id]);
    // The plan's link is the other way round now; the tracker still says SYN-2 blocks SYN-3.
    three.deps = []; two.deps = [core.link(three.id, 'FS')];
    const x = sy.syncApply(P, st);
    expect([three.deps, x.say]).toEqual([[], ['1 link from Jira would make a loop and was skipped.']]);
  });
  // #667, the ticket's case: PLAT-12 "Profile page" is In progress in Jira and is set to Blocked in the plan.
  describe('Blocked set in the plan is the plan\'s own (#667)', () => {
    const jira = (cat = 'doing', status = 'In Progress') => ({ ...pull(), int: 'jira', records: [rec('PLAT-10', 'Account portal', 'Epic', 'doing'), rec('PLAT-12', 'Profile page', 'Story', cat, { status, parent_key: 'PLAT-10' })] });
    const linked = () => { const P: Plan = { ...core.blank(), items: [] }; sy.syncApply(P, jira()); return { P, t: P.items.find(i => i.key === 'PLAT-12')! } };
    const held = 'Blocked was set in this plan for PLAT-12 and stays, whatever Jira says, until you change the status here or the issue is done.';
    test('a pull with nothing changed in Jira keeps it, and says so', () => {
      const { P, t } = linked(); expect(t.status).toBe('doing');
      core.stampStatus(t, 'blocked'); t.startedOn = '2027-01-11';
      const before = JSON.stringify(P), x = sy.syncApply(P, jira());
      expect([t.status, x.say, JSON.stringify(P) === before]).toEqual(['blocked', [held], true]);
      // Jira moving it between To Do and In Progress changes nothing either, the actual start included.
      expect([sy.syncApply(P, jira('todo', 'To Do')).say, t.status, t.startedOn]).toEqual([[held], 'blocked', '2027-01-11']);
    });
    test('Send changes sends nothing for it and names it', () => {
      const { P, t } = linked(); t.status = 'blocked';
      const o = sy.syncPending(P, jira(), false);
      expect([o.changes, o.say, o.held, sy.heldSay(o.held, 'Jira')]).toEqual([[], [], ['PLAT-12'], 'Blocked is not sent: it is this plan\'s own mark, and Jira keeps its status for PLAT-12.']);
      t.status = 'doing'; expect([sy.syncPending(P, jira(), false).held, sy.heldSay([], 'Jira')]).toEqual([[], '']);
    });
    test('it goes when the status is changed in the plan, or when Jira says Done', () => {
      const a = linked(); a.t.status = 'blocked'; sy.syncApply(a.P, jira());
      a.t.status = 'todo';
      expect([sy.syncApply(a.P, jira()).say, a.t.status]).toEqual([[], 'doing']);
      const b = linked(); b.t.status = 'blocked';
      expect([sy.syncApply(b.P, jira('done', 'Done')).say, b.t.status]).toEqual([[], 'done']);
    });
    test('a Blocked that Jira brought (a status named Blocked) still follows Jira', () => {
      const { P, t } = linked();
      expect([sy.syncApply(P, jira('doing', 'Blocked')).say, t.status, t.synced, sy.syncPending(P, jira('doing', 'Blocked'), false).held]).toEqual([[], 'blocked', { blocked: true }, []]);
      // The mark survives a save and a reload, and goes with the status.
      expect(core.norm(JSON.parse(JSON.stringify(P)))!.items.find(i => i.key === 'PLAT-12')!.synced).toEqual({ blocked: true });
      expect([sy.syncApply(P, jira()).say, t.status, t.synced]).toEqual([[], 'doing', undefined]);
      expect(core.norm({ ...JSON.parse(JSON.stringify(P)), items: P.items.map(i => i.key === 'PLAT-12' ? { ...i, synced: { blocked: true } } : i) })!.items.find(i => i.key === 'PLAT-12')!.synced).toBeUndefined();
    });
    test('set in the plan, it outlives Jira\'s own Blocked', () => {
      const { P, t } = linked(); core.stampStatus(t, 'blocked');
      expect([sy.syncApply(P, jira('doing', 'Blocked')).say, t.status]).toEqual([[], 'blocked']);
      // The mark survives a save and a reload.
      const R = core.norm(clone(P))!, r = R.items.find(i => i.key === 'PLAT-12')!;
      expect([r.synced, sy.syncApply(R, jira()).say, r.status]).toEqual([{ blocked: 'plan' }, [held], 'blocked']);
      // One held by a pull is the plan's from then on, however it was set.
      const o = linked(); o.t.status = 'blocked'; sy.syncApply(o.P, jira()); sy.syncApply(o.P, jira('doing', 'Blocked')); sy.syncApply(o.P, jira());
      expect(o.t.status).toBe('blocked');
      // Done in Jira still wins.
      expect([sy.syncApply(R, jira('done', 'Done')).say, r.status, r.synced]).toEqual([[], 'done', undefined]);
    });
    test('an unmarked Blocked from before the mark follows Jira when Jira says Blocked too', () => {
      const { P, t } = linked(); t.status = 'blocked'; sy.syncApply(P, jira('doing', 'Blocked')); sy.syncApply(P, jira());
      expect(t.status).toBe('doing');
    });
    test('a status picked in the plan ends the tracker\'s hold on Blocked', () => {
      const { P, t } = linked(); sy.syncApply(P, jira('doing', 'Blocked'));
      core.stampStatus(t, 'doing'); expect(t.synced).toBeUndefined();
      core.stampStatus(t, 'blocked');
      expect([sy.syncApply(P, jira()).say, t.status]).toEqual([[held], 'blocked']);
    });
    test('a pull that changes nothing after a reload counts nothing as updated', () => {
      const legal = [{ id: 'todo', name: 'Not started', cat: 'todo' as const }, { id: 'doing', name: 'In progress', cat: 'doing' as const }, { id: 'blocked', name: 'Blocked', cat: 'blocked' as const }, { id: 'legal', name: 'With legal', cat: 'blocked' as const }, { id: 'done', name: 'Done', cat: 'done' as const }];
      const again = (P: Plan, st: ReturnType<typeof jira>) => { const R = core.norm(clone(P))!, was = clone(R); sy.syncApply(R, st); return [eq(R, was), sy.syncUpdated(was.items, R.items)] };
      const noted = (st: ReturnType<typeof jira>) => { st.records[1]!.notes = 'What the page shows'; return st };
      // Jira's own Blocked on an issue with a description, then the plan's own by a status of its own.
      const a = linked(), blocked = noted(jira('doing', 'Blocked')); sy.syncApply(a.P, blocked);
      expect([a.t.synced?.blocked, again(a.P, blocked)]).toEqual([true, [true, 0]]);
      const b = linked(), doing = noted(jira()); b.P.statuses = legal; sy.syncApply(b.P, doing); core.stampStatus(b.t, 'legal', legal);
      expect([again(b.P, doing), again(b.P, blocked)]).toEqual([[true, 0], [true, 0]]);
      // A real change still counts.
      expect(again(a.P, noted(jira()))).toEqual([false, 1]);
    });
    test('a plan with its own statuses keeps the Blocked status it named', () => {
      const { P, t } = linked();
      P.statuses = [{ id: 'todo', name: 'Not started', cat: 'todo' }, { id: 'doing', name: 'In progress', cat: 'doing' }, { id: 'blocked', name: 'Blocked', cat: 'blocked' }, { id: 'legal', name: 'With legal', cat: 'blocked' }, { id: 'done', name: 'Done', cat: 'done' }];
      t.status = 'blocked'; t.st = 'legal';
      expect([sy.syncApply(P, jira()).say, t.status, t.st]).toEqual([[held], 'blocked', 'legal']);
    });
  });
  test('an epic\'s Start and Due fill its feature, follow the tracker, and a changed one is sent (#557)', () => {
    const st = { ...pull(), owns: ['name', 'status', 'owner', 'due', 'startBy'] };
    st.records[0] = { ...st.records[0]!, start: '2027-03-01', due: '2027-04-30' };
    const P = smp(); sy.syncApply(P, st);
    const f = () => P.items.find(i => i.key === 'SYN-1')!;
    expect([f().type, f().startBy, f().due]).toEqual(['feat', '2027-03-01', '2027-04-30']);
    expect(sy.syncPending(P, st, false).changes).toEqual([]);
    f().due = '2027-05-15'; f().startBy = '2027-03-08';
    expect(sy.syncPending(P, st, false).changes).toEqual([{ item_id: f().id, key: 'SYN-1', due: '2027-05-15', start: '2027-03-08' }]);
    // Due before Start: Due is kept, Start dropped.
    st.records[0] = { ...st.records[0]!, start: '2027-06-01', due: '2027-05-01' }; sy.syncApply(P, st);
    expect([f().startBy, f().due]).toEqual(['', '2027-05-01']);
    // A tracker that owns neither (GitHub) leaves a feature's own dates alone and sends none.
    f().startBy = '2027-04-01'; const gh = { ...st, owns: ['name', 'status', 'owner'], int: 'github' }; sy.syncApply(P, gh);
    expect([f().startBy, f().due, sy.syncPending(P, gh, false).changes]).toEqual(['2027-04-01', '2027-05-01', []]);
  });
});

// A deliberate fix, not parity: classic import.js keys its lookups by names from the file in plain {} objects, so a
// row named "__proto__" writes key, owner and notes onto Object.prototype. The port uses Maps (web/ARCHITECTURE.md).
describe('names from a file or a tracker never touch Object.prototype', () => {
  const clean = () => expect(Object.keys(Object.prototype)).toEqual([]);
  test('a CSV with an objective, feature and release named __proto__', () => {
    const t = 'Summary,Issue key,Issue Type,Parent,Objective,Feature,Fix Version/s,Assignee,Description\n__proto__,K-1,Initiative,,,,,Ann,obj notes\nF,K-2,Epic,,__proto__,,__proto__,Bo,feat notes\nT,K-3,Story,,__proto__,__proto__,__proto__,Cy,task notes\n';
    const P: Plan = { ...core.blank(), items: [] }, b = im.buildImport(src(im.parseCSV(t), 'X'));
    im.impApply(P, b); clean();
    expect(P.items.map(i => [i.type, i.name])).toEqual(expect.arrayContaining([['obj', '__proto__'], ['task', 'T']]));
    expect(P.releases.map(r => r.name)).toEqual(['__proto__']);
    expect(P.items.find(i => i.name === 'T')!.rel).toBe(P.releases[0]!.id);
  });
  test('a sync pull with an epic, parent and release named __proto__', () => {
    const r = (key: string, title: string, type: string, o: Partial<sy.SyncRec> = {}): sy.SyncRec => ({ key, title, type, status_category: '__proto__', ...o });
    const P = smp(), n = P.items.length;
    sy.syncApply(P, { label: 'Jira', records: [r('__proto__', '__proto__', 'Epic', { assignee: 'Ann' }), r('P-2', 'Story', 'Story', { parent_key: '__proto__', release: '__proto__' })] }); clean();
    expect(P.items.length).toBe(n + 3); // the epic, the story and the "From Jira" objective holding the epic
    expect(P.items.find(i => i.name === 'Story')!.parent).toBe(P.items.find(i => i.key === '__proto__')!.id);
  });
});

// Picking rows in Import's preview (#186): beyond classic import.js, which always imported every row.
describe('picking rows', () => {
  const J = () => src(im.parseCSV(jira), 'X'), all = (s: im.ImportSrc) => new Set(s.rows.map((_, i) => i));
  const ri = (s: im.ImportSrc, key: string) => s.rows.findIndex(r => r[1] === key);
  test('every row picked makes the same items, links and releases as no pick', () => {
    // Under a pick the groups the import makes up only place rows (ctx), so they aren't counted as updated.
    const noCtx = (b: im.Built) => builtOut(JSON.parse(JSON.stringify(b, (k, v: unknown) => k === 'ctx' ? undefined : v)));
    for (const [, t] of CSVS) { const s = src(im.parseCSV(t), 'X'); expect(noCtx(im.buildImport({ ...s, pick: all(s) }))).toEqual(noCtx(im.buildImport(s))) }
  });
  test('a row not picked makes nothing; its links are cut once each, not counted as missing', () => {
    const s = J(), pick = all(s); pick.delete(ri(s, 'PLAT-11'));
    const b = im.buildImport({ ...s, pick }), whole = im.buildImport(s);
    expect(b.items.some(i => i.key === 'PLAT-11')).toBe(false);
    // PLAT-11 blocks PLAT-12 and PLAT-21 (the second named on both rows); PLAT-21 still blocks PLAT-30.
    expect([whole.nl, b.nl, b.cut, b.miss]).toEqual([3, 1, 2, whole.miss]);
    expect(im.impSummary(b, null, 1)).toMatch(/^Will import .* 1 row not selected; 2 links to or from them will be skipped\.$/);
  });
  test('into a new plan, the groups above a picked row are made too', () => {
    const s = J(), P: Plan = { ...core.blank(), items: [] };
    im.impApply(P, im.buildImport({ ...s, pick: new Set([ri(s, 'PLAT-12')]) }));
    expect(P.items.map(i => i.key).sort()).toEqual(['INI-1', 'PLAT-10', 'PLAT-12']);
  });
  test('into this plan, a group not picked places a picked row without being updated', () => {
    const s = J(), P: Plan = { ...core.blank(), items: [] }; im.impApply(P, im.buildImport(s));
    const epic = P.items.find(i => i.key === 'PLAT-10')!; epic.owner = 'Someone else';
    const b = im.buildImport({ ...s, pick: new Set([ri(s, 'PLAT-12')]) });
    expect(b.counts).toEqual({ obj: 0, feat: 0, task: 1, ms: 0, ext: 0 });
    const x = im.impApply(P, b);
    expect([x.upd.map(([e]) => e.key), x.add.length, epic.owner]).toEqual([['PLAT-12'], 0, 'Someone else']);
  });
  test('impResults() says what each item would do, and changes nothing', () => {
    const s = J(), P: Plan = { ...core.blank(), items: [] }; im.impApply(P, im.buildImport(s));
    P.items.find(i => i.key === 'PLAT-12')!.owner = 'Someone else'; P.items.splice(P.items.findIndex(i => i.key === 'PLAT-30'), 1);
    const before = JSON.stringify(P), b = im.buildImport(s), r = im.impResults(P, b), of = (k: string) => r.get(b.items.find(i => i.key === k)!.id)!;
    expect([!!of('PLAT-11').e && of('PLAT-11').same, !!of('PLAT-12').e && !of('PLAT-12').same, of('PLAT-30').e]).toEqual([true, true, '']);
    expect(JSON.stringify(P)).toBe(before);
  });
  test('the tree, and how ticks spread to what is under and above a row', () => {
    const s = J(), b = im.buildImport(s), nodes = ip.impTree(b, s), at = (k: string) => nodes.findIndex(n => (n.key || n.name) === k), yes = () => true;
    expect(nodes.map(n => `${n.depth}${n.key || n.name}`)).toEqual(['0INI-1', '1PLAT-10', '2PLAT-11', '2PLAT-12', '2PLAT-13', '0X', '1PLAT-20', '2PLAT-21', '1Ungrouped', '2PLAT-30']);
    expect([nodes[nodes[at('PLAT-13')]!.par]!.name, nodes[at('PLAT-11')]!.done, nodes[at('PLAT-12')]!.done]).toEqual(['Account portal', true, false]);
    let T: ip.Ticks = { on: all(s), own: new Set() };
    const st = (k: string) => ip.tickState(nodes, T.on)[at(k)];
    // Unticking the only task of a feature unticks the feature, unless it was ticked on purpose.
    T = ip.setTicks(nodes, T, [at('PLAT-21')], false, yes); expect(st('PLAT-20')).toBe(0);
    T = ip.setTicks(nodes, T, [at('PLAT-20')], true, yes, true); expect(st('PLAT-21')).toBe(2);
    T = ip.setTicks(nodes, T, [at('PLAT-21')], false, yes); expect(st('PLAT-20')).toBe(1);
    // A group unticks what's under it; ticking a row ticks the groups above it that need, and only them.
    T = ip.setTicks(nodes, T, [at('PLAT-10')], false, yes); expect([st('INI-1'), st('PLAT-12')]).toEqual([0, 0]);
    T = ip.setTicks(nodes, T, [at('PLAT-12')], true, j => j !== at('INI-1'));
    expect([st('INI-1'), st('PLAT-10'), st('PLAT-11')]).toEqual([1, 1, 0]);
    expect(ip.tickParents(nodes, T).on.has(ri(s, 'INI-1'))).toBe(true);
  });
  test('Only new unticks just the rows of the items already in the plan, not what is under or above them', () => {
    const s = J(), b = im.buildImport(s), nodes = ip.impTree(b, s), at = (k: string) => nodes.findIndex(n => (n.key || n.name) === k), yes = () => true;
    let T: ip.Ticks = ip.setTicks(nodes, { on: all(s), own: new Set() }, [at('PLAT-10')], true, yes, true);
    T = ip.untickOnly(nodes, T, [at('PLAT-10'), at('PLAT-13')]);
    const st = (k: string) => ip.tickState(nodes, T.on)[at(k)];
    expect([st('INI-1'), st('PLAT-11'), st('PLAT-12'), st('PLAT-13'), st('PLAT-21')]).toEqual([1, 2, 2, 0, 2]);
    expect(T.on.has(ri(s, 'PLAT-10'))).toBe(false);
    // Its own rows are no longer "ticked on purpose", so unticking the rest under it unticks it with them.
    expect(T.own.has(ri(s, 'PLAT-10'))).toBe(false);
    expect(T.on.has(ri(s, 'INI-1'))).toBe(true);
  });
});

// Into this plan (#239): rows go under the features and objectives already there, or where the dialog says.
describe('placing rows', () => {
  const S0 = () => smp(), id = (S: Plan, name: string) => S.items.find(i => i.name === name)!.id, groups = (S: Plan) => S.items.filter(i => i.type === 'obj' || i.type === 'feat').length;
  const csv = (t: string, place: im.Place, under?: Map<number, im.Under>) => { const r = im.parseCSV(t); return { head: r[0]!, rows: r.slice(1), m: im.guessMap(r[0]!), place, under } };
  const made = { feat: { name: 'Ungrouped' }, obj: { name: 'Imported work' } };
  test('a feature named in the file goes under the plan\'s feature of that name, whatever objective it sits in', () => {
    const S = S0(), n = groups(S), b = im.buildImport(csv('Summary,Status,Feature\nPoller,To Do,Source connectors\nRetry,Done,source connectors\n', made));
    expect(b.loose).toEqual({ feat: false, obj: true });
    const x = im.impApply(S, b);
    expect([x.add.map(i => i.name), groups(S)]).toEqual([['Poller', 'Retry'], n]);
    expect(S.items.filter(i => i.name === 'Poller' || i.name === 'Retry').every(i => i.parent === id(S, 'Source connectors'))).toBe(true);
  });
  test('so does an objective named in the file, and a feature row under it', () => {
    const S = S0(), n = groups(S), x = im.impApply(S, im.buildImport(csv('Summary,Issue Type,Objective\nNew area,Epic,Operational readiness\n', made)));
    expect([x.add.map(i => [i.type, i.name, i.parent]), groups(S)]).toEqual([[['feat', 'New area', id(S, 'Operational readiness')]], n + 1]);
  });
  test('tasks with no feature go in the feature place names, or a new one in the objective it names', () => {
    const t = 'Summary,Status\nA,To Do\nB,Done\n';
    let S = S0(); const n = groups(S), f = id(S, 'Source connectors'), lbl = cm.recalc(S, { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'map', relHide: null, relPage: null }).C.lbl;
    let b = im.buildImport(csv(t, { feat: { id: f }, obj: { name: 'Unused' } }));
    expect([b.loose, b.counts.obj, b.counts.feat]).toEqual([{ feat: true, obj: false }, 0, 0]);
    expect(im.impSummary(b, S, 0, lbl)).toBe('Will add 2 tasks to 1.2 Source connectors. No objectives or features created.');
    im.impApply(S, b); expect([groups(S), S.items.filter(i => i.parent === f).map(i => i.name).slice(-2)]).toEqual([n, ['A', 'B']]);
    // Importing it again updates them.
    expect(im.impApply(S, im.buildImport(csv(t, { feat: { id: f }, obj: { name: 'Unused' } }))).add).toEqual([]);
    S = S0(); b = im.buildImport(csv(t, { feat: { name: 'Inbox' }, obj: { id: id(S, 'Operational readiness') } }));
    expect(b.loose).toEqual({ feat: true, obj: true });
    const x = im.impApply(S, b);
    expect(x.add.map(i => [i.type, i.name])).toEqual([['feat', 'Inbox'], ['task', 'A'], ['task', 'B']]);
    expect(S.items.find(i => i.name === 'Inbox')!.parent).toBe(id(S, 'Operational readiness'));
  });
  test('a row\'s picked parent wins, when it fits the row', () => {
    const S = S0(), t = 'Summary,Issue key,Issue Type,Parent,Feature\nE,K-1,Epic,,\nA,K-2,Story,,Source connectors\nB,K-3,Story,,Source connectors\nC,K-4,Story,K-1,\n';
    const under = new Map<number, im.Under>([[1, { id: id(S, 'Monitoring'), type: 'feat' }], [2, { row: 0 }], [3, { id: id(S, 'Monitoring'), type: 'obj' }], [0, { id: id(S, 'Operational readiness'), type: 'obj' }]]);
    im.impApply(S, im.buildImport(csv(t, made, under)));
    const par = (k: string) => S.items.find(i => i.id === S.items.find(i => i.key === k)!.parent)!.name;
    // C's pick is an objective, which doesn't fit a task: it stays under its epic.
    expect(['K-1', 'K-2', 'K-3', 'K-4'].map(par)).toEqual(['Operational readiness', 'Monitoring', 'E', 'E']);
  });
  test('a name on two of the plan\'s features matches neither, and says so', () => {
    const S = S0(); S.items.push(core.mk('dup', 'feat', id(S, 'Operational readiness'), 'Source connectors'));
    const b = im.buildImport(csv('Summary,Feature\nA,Source connectors\n', made)), r = im.impResults(S, b), g = b.items.find(i => i.type === 'feat')!;
    expect([r.get(g.id)!.amb, r.get(g.id)!.e]).toEqual([true, '']);
  });
});

describe("objectives' and features' own Start and Due (#557)", () => {
  const plan = () => core.norm({ title: 'G', cal: { asof: '2030-03-10' }, items: [
    { id: 'o', type: 'obj', name: 'Obj', startBy: '2030-01-01', due: '2030-06-30' }, { id: 'f', type: 'feat', name: 'Feat', parent: 'o', due: '2030-03-05' },
    { id: 't', type: 'task', name: 'Task', parent: 'f', due: '2030-03-02' }] })!;
  test('the CSV download writes them with the flag, and importing it makes them again', () => {
    const S = plan(), rows = im.parseCSV(ex.csv(S, cm.planCalc(S))), h = rows[0]!, at = (n: string) => rows.find(r => r[2] === n)!;
    expect([h.indexOf('Target start'), h.indexOf('Target end'), h.indexOf('Date flag')].map(i => at('Feat')[i])).toEqual(['', '2030-03-05', 'Overdue 5 days']);
    expect(at('Obj')[h.indexOf('Target start')]).toBe('2030-01-01');
    const b = im.buildImport(src(rows, 'X')), by = (n: string) => b.items.find(i => i.name === n)!;
    expect([by('Obj').startBy, by('Obj').due, by('Feat').startBy, by('Feat').due]).toEqual(['2030-01-01', '2030-06-30', '', '2030-03-05']);
  });
  test('a row whose Due is before its Start keeps just the Due, as sync does; so does re-import', () => {
    const rows = [['Level', 'Name', 'Start by', 'Due'], ['Objective', 'Obj', '2030-05-01', '2030-04-01'], ['Feature', 'Feat', '', '2029-01-01']];
    const b = im.buildImport(src(rows, 'X')), o = b.items.find(i => i.name === 'Obj')!;
    expect([o.startBy, o.due]).toEqual(['', '2030-04-01']);
    const P = plan(); im.impApply(P, im.buildImport(src(rows, 'X')));
    const f = P.items.find(i => i.id === 'f')!, ob = P.items.find(i => i.id === 'o')!;
    expect([ob.startBy, ob.due, f.due]).toEqual(['2030-01-01', '2030-04-01', '2029-01-01']);
    const Q = plan(); im.impApply(Q, im.buildImport(src([['Level', 'Name', 'Due'], ['Objective', 'Obj', '2029-12-01']], 'X')));
    expect(Q.items.find(i => i.id === 'o')!.startBy).toBe('');
  });
});

describe('date columns by their new and old names (#562)', () => {
  const F = ['startBy', 'due', 'startedOn', 'doneOn'];
  test('Target/Actual start and end, and the old Start by, Due, Started and Done, map to the same fields', () => {
    for (const h of [['Name', 'Status', 'Target start', 'Target end', 'Actual start', 'Actual end'], ['Name', 'Status', 'Start by', 'Due', 'Started', 'Done']]) {
      const m = im.guessMap(h);
      expect(F.map(f => m[f])).toEqual([2, 3, 4, 5]);
      expect(m.status).toBe(1);
    }
  });
  test('a task\'s four dates come back from the CSV download', () => {
    const S = core.norm({ title: 'D', items: [{ id: 'o', type: 'obj', name: 'Obj' }, { id: 'f', type: 'feat', name: 'Feat', parent: 'o' },
      { id: 't', type: 'task', name: 'Task', parent: 'f', status: 'done', startBy: '2030-01-01', due: '2030-01-09', startedOn: '2030-01-02', doneOn: '2030-01-08' }] })!;
    const rows = im.parseCSV(ex.csv(S, cm.planCalc(S))), t = im.buildImport(src(rows, 'X')).items.find(i => i.name === 'Task')!;
    expect(F.map(f => t[f as keyof typeof t])).toEqual(['2030-01-01', '2030-01-09', '2030-01-02', '2030-01-08']);
  });
});
