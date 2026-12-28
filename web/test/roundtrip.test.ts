// The app's own downloads imported back (#661): the CSV into an empty plan gives the plan again, as far as a CSV holds
// it, and the "For Jira" file into the plan it came from changes nothing.
import { describe, expect, test } from 'bun:test';
import { blank, link, mk, norm, sample } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { csv, jiraCsv, JMARK } from '../src/model/export';
import { buildImport, impApply, impDry, impNotes, impResults, impSummary, parseCSV, unguard } from '../src/model/import';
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
    expect([b.miss, b.loops.length, b.unread, b.items.filter(i => i.auto).length]).toEqual([0, 0, 0, 0]);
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

describe('the CSV download into the plan it came from (#860)', () => {
  /** plan() with a milestone and an external under a feature, as the sample has, and what else could come back changed:
   * two milestones of one name, two objectives of one name, notes that link to an item, a label with a comma, spaces at
   * the ends of a name, and a custom field. */
  const full = () => {
    const S = plan(), f = S.items.find(i => i.type === 'feat')!, t = S.items.filter(i => i.type === 'task'), o = S.items.find(i => i.type === 'obj')!;
    S.fields = [{ id: 'cf1', name: 'Risk level', type: 'text' }];
    t[2]!.custom = { cf1: 'High' }; t[2]!.notes = `See [[item:${t[0]!.id}]] first\n`; t[3]!.labels = ['a, b']; t[4]!.name += ' ';
    S.items.push(mk('gate1', 'ms', f.id, 'Gate', { owner: 'Ana', due: '2027-05-01' }), mk('gate2', 'ms', null, 'Gate', { owner: 'Ben', due: '2027-06-01' }),
      mk('obj2', 'obj', null, o.name, { owner: 'Someone else' }), mk('feat2', 'feat', 'obj2', f.name, { owner: 'Dee' }), mk('task2', 'task', 'feat2', 'Under the second', { deps: [link('gate1'), link('gate2')] }));
    return S;
  };
  test('changes nothing: every row says No change, and there is no second copy', () => {
    for (const S of [norm(sample())!, plan(), full(), { ...full(), itemIds: 'key' as const }]) {
      expect(S.items.some(i => (i.type === 'ms' || i.type === 'ext') && i.parent)).toBe(true);
      const was = clone(S), s = { ...src(csv(S, calc(S))), ...(S.fields ? { fields: S.fields } : {}) }, b = buildImport(s), r = impResults(S, b);
      expect(b.items.filter(i => !r.get(i.id)!.same).map(i => i.name)).toEqual([]);
      expect(impSummary(b, S)).toBe('Nothing to add, nothing to update.');
      // With only the second Gate ticked, it is still the plan's second Gate.
      const at = s.rows.findLastIndex(r => r[2] === 'Gate');
      if (at >= 0) expect(impDry(S, buildImport({ ...s, pick: new Set([at]) })).upd.map(([e]) => e.id)).toEqual(['gate2']);
      impApply(S, b);
      expect(S).toEqual(was);
    }
  });
  test('a date changed in the sheet lands on the milestone under the feature, which stays there', () => {
    const S = full(), rows = parseCSV(csv(S, calc(S))), due = rows[0]!.indexOf('Target end');
    rows.find(r => r[2] === 'Gate')![due] = '2027-05-15';
    const x = impApply(S, buildImport({ ...fromFile(rows), place })), g = S.items.find(i => i.id === 'gate1')!;
    expect([x.add.length, [...x.ch], g.due, g.parent, S.items.find(i => i.id === 'gate2')!.due]).toEqual([0, ['gate1'], '2027-05-15', S.items.find(i => i.type === 'feat')!.id, '2027-06-01']);
  });
  /** The plan's own CSV with its rows changed by hand, and what importing it back does to the items called Gate. */
  const gates = (S: Plan, change: (rows: string[][], at: (h: string) => number) => string[][]) => {
    const rows = parseCSV(csv(S, calc(S))), x = impApply(S, buildImport({ ...fromFile(change(rows, h => rows[0]!.indexOf(h))), place }));
    return { all: S.items.filter(i => i.name === 'Gate').map(i => `${/^gate/.test(i.id) ? i.id : 'new'} ${i.owner} ${i.due}`), ch: x.ch.size, amb: x.amb.size };
  };
  const was = ['gate1 Ana 2027-05-01', 'gate2 Ben 2027-06-01'];
  const at = (r: string[], n: string, h: (h: string) => number) => r[h('Name')] === n, set = (r: string[], h: (h: string) => number, v: Record<string, string>) => { for (const [k, x] of Object.entries(v)) r[k === '' ? 0 : h(k)] = x };
  test('milestones of one name: the outline number tells, when the file has as many and no row equals the other (#860)', () => {
    const two = (f: (a: string[], b: string[], h: (h: string) => number) => void) => (rows: string[][], h: (h: string) => number) => { const [a, b] = rows.filter(r => at(r, 'Gate', h)); f(a!, b!, h); return rows };
    expect(gates(full(), two((a, _b, h) => set(a, h, { Owner: 'Di', 'Target end': '2027-05-09' })))).toEqual({ all: ['gate1 Di 2027-05-09', was[1]!], ch: 1, amb: 0 });
    // Each moved to where the other was, or one to where the other is: either could be meant, so nothing is touched.
    const S = full(); S.items.find(i => i.id === 'gate2')!.owner = 'Ana'; const both = ['gate1 Ana 2027-05-01', 'gate2 Ana 2027-06-01'];
    expect(gates(S, two((a, b, h) => { set(a, h, { 'Target end': '2027-06-01' }); set(b, h, { 'Target end': '2027-07-01' }) }))).toEqual({ all: both, ch: 0, amb: 2 });
    // The rows in another order, with and without their numbers: nothing changes.
    for (const num of [true, false]) expect(gates(full(), (rows, h) => {
      const [a, b] = rows.flatMap((r, i) => at(r, 'Gate', h) ? [i] : []) as [number, number]; [rows[a], rows[b]] = [rows[b]!, rows[a]!]; if (!num) rows[a]![0] = rows[b]![0] = ''; return rows;
    })).toEqual({ all: was, ch: 0, amb: 0 });
    // Without a number only a row that equals one of them is it; an edited one is nobody's.
    expect(gates(full(), two((a, b, h) => { a[0] = b[0] = ''; set(b, h, { 'Target end': '2027-08-01' }) }))).toEqual({ all: was, ch: 0, amb: 1 });
    // A row deleted, or one written: the file no longer has as many, so the numbers prove nothing.
    expect(gates(full(), (rows, h) => { const l = rows.filter(r => !(at(r, 'Gate', h) && r[h('Owner')] === 'Ana')); set(l.find(r => at(r, 'Gate', h))!, h, { 'Target end': '2027-09-01' }); return l })).toEqual({ all: was, ch: 0, amb: 1 });
  });
  test('a file from before the plan got a second item of the name changes neither (#860)', () => {
    const S = full(); S.items = S.items.filter(i => i.id !== 'gate1'); for (const i of S.items) i.deps = i.deps.filter(l => l.id !== 'gate1');
    const rows = parseCSV(csv(S, calc(S))), h = (c: string) => rows[0]!.indexOf(c), g = rows.find(r => at(r, 'Gate', h))!; set(g, h, { 'Target end': '2027-09-01', Notes: 'Old' });
    S.items.unshift(mk('gate0', 'ms', null, 'Gate', { owner: 'New', due: '2028-01-01' }));
    const b = buildImport({ ...fromFile(rows), place }), x = impApply(S, b), of = (id: string) => { const i = S.items.find(i => i.id === id)!; return [i.due, i.notes] };
    expect([of('gate0'), of('gate2'), x.add.length]).toEqual([['2028-01-01', ''], ['2027-06-01', ''], 0]);
    expect(impNotes(b, x)).toContain('1 row could be more than one item in this plan (Gate) and will be skipped: nothing is changed or added for it. To import it, give the items different names, or each the same ticket key in the plan and in the file.');
  });
  /** Two objectives A and B with a feature "API" each, A's with the key K-1, and two tasks "Test" in A's. */
  const twins = () => norm({ ...blank(), items: [mk('a', 'obj', null, 'A', { owner: 'Ana' }), mk('b', 'obj', null, 'B'), mk('b2', 'obj', null, 'B', { owner: 'Bo' }), mk('fa', 'feat', 'a', 'API', { key: 'K-1', owner: 'Ann' }), mk('fb', 'feat', 'b', 'API', { owner: 'Bob' }),
    mk('t1', 'task', 'fa', 'Test', { owner: 'T1', due: '2027-01-08', notes: 'one' }), mk('t2', 'task', 'fa', 'Test', { owner: 'T2', due: '2027-02-08', notes: 'two' }), mk('u', 'task', 'fb', 'Ship')] })!;
  const back = (S: Plan, change: (rows: string[][], h: (h: string) => number) => string[][]) => {
    const was = new Map(S.items.map(i => [i.id, JSON.stringify(i)])), rows = parseCSV(csv(S, calc(S))), b = buildImport({ ...fromFile(change(rows, h => rows[0]!.indexOf(h))), place }), x = impApply(S, b);
    return { ch: S.items.filter(i => was.has(i.id) && was.get(i.id) !== JSON.stringify(i)).map(i => i.id), add: x.add.map(i => i.name), amb: b.items.filter(i => x.amb.has(i.id)).map(i => i.name), skip: x.skip.size };
  };
  test('tasks, features and objectives of one name follow the same rule (#860)', () => {
    const tests = (rows: string[][], h: (h: string) => number) => rows.flatMap((r, i) => at(r, 'Test', h) ? [i] : []) as [number, number];
    expect(back(twins(), (rows, h) => { const [a, b] = tests(rows, h); [rows[a], rows[b]] = [rows[b]!, rows[a]!]; return rows })).toEqual({ ch: [], add: [], amb: [], skip: 0 });
    expect(back(twins(), (rows, h) => { rows.splice(tests(rows, h)[0], 1); return rows })).toEqual({ ch: [], add: [], amb: ['Test'], skip: 1 });
    expect(back(twins(), (rows, h) => { set(rows[tests(rows, h)[1]]!, h, { Owner: 'Zed' }); return rows })).toEqual({ ch: ['t2'], add: [], amb: [], skip: 0 });
    // One of two objectives loses its owner in the sheet, and then reads as the other: both are left, with the rows under them.
    expect(back(twins(), (rows, h) => { set(rows.find(r => at(r, 'B', h) && r[h('Owner')] === 'Bo')!, h, { Owner: '' }); return rows })).toEqual({ ch: [], add: [], amb: ['B', 'B', 'API'], skip: 4 });
    // The feature's key changed: it is not the other objective's feature of that name, whose row still finds it.
    expect(back(twins(), (rows, h) => { set(rows.find(r => r[h('Ticket key')] === 'K-1')!, h, { 'Ticket key': 'K-9' }); return rows })).toEqual({ ch: [], add: ['API', 'Test', 'Test'], amb: [], skip: 0 });
    // The same with that row gone: then it could be, so nothing is done with it or the two tasks under it.
    expect(back(twins(), (rows, h) => { set(rows.find(r => r[h('Ticket key')] === 'K-1')!, h, { 'Ticket key': 'K-9' }); return rows.filter(r => !(at(r, 'API', h) && r[h('Owner')] === 'Bob') && !at(r, 'Ship', h)) })).toEqual({ ch: [], add: [], amb: ['API'], skip: 3 });
  });
  test('items alike in every field come back as they are, and edits never land on another item: random plans (#860)', () => {
    let seed = 860, landed = 0; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n }, of = <T,>(xs: readonly T[]) => xs[rnd(xs.length)]!;
    const NAMES = ['Gate', 'API', 'Test'], WHO = ['', 'Ana', 'Ben'], DAYS = ['', '2027-05-01', '2027-06-01'], NOTES = ['', 'Same'], RELS = ['', '', 'r1', 'r2'];
    for (let run = 0; run < 150; run++) {
      const items: Item[] = [], put = (type: Item['type'], parent: string | null) => { const id = `i${items.length}`; items.push(mk(id, type, parent, of(NAMES), { owner: of(WHO), due: of(DAYS), notes: of(NOTES), rel: of(RELS) })); return id };
      for (let o = 0; o < 2; o++) { const oid = put('obj', null); for (let f = rnd(3); f >= 0; f--) { const fid = put('feat', oid); for (let t = rnd(4); t > 0; t--) put('task', fid); if (rnd(2)) put('ms', fid) } }
      put('ms', null); put('ext', null); put('ext', null);
      const ts = items.filter(i => i.type === 'task'); for (const t of ts) if (!rnd(3)) { const d = of(items.filter(i => i.type === 'ms' || i.type === 'ext')); t.deps = [link(d.id)] }
      const S = norm({ ...blank(), items, releases: ['r1', 'r2'].map(id => ({ id, name: id, target: '', status: 'planned', notes: '' })) })!, C = calc(S), text = csv(S, C), byCode = new Map(S.items.map(i => [C.code[i.id]!, i.id]));
      const b = buildImport(src(text)), r = impResults(S, b);
      expect([run, b.items.filter(i => !r.get(i.id)!.same).map(i => i.name)]).toEqual([run, []]);
      const go = (num: boolean) => {
        const rows = parseCSV(text), h = (c: string) => rows[0]!.indexOf(c), want = new Map<string, Record<string, string>>();
        for (const row of rows.slice(1)) {
          const id = byCode.get(row[0]!)!, e: Record<string, string> = {};
          if (!rnd(3)) { const [c, f, v] = of([['Owner', 'owner', of(WHO)], ['Target end', 'due', of(DAYS)], ['Notes', 'notes', of(NOTES)]] as const); if (row[h(c)] !== v) { row[h(c)] = v; if (v) e[f] = v } }
          want.set(id, e); if (!num) row[0] = '';
        }
        const Q = clone(S), x = impApply(Q, buildImport({ ...fromFile(rows), place })); landed += x.ch.size;
        expect([run, num, x.add.length, Q.items.length]).toEqual([run, num, 0, S.items.length]);
        for (const i of S.items) { const now = Q.items.find(q => q.id === i.id)!; expect([JSON.stringify(i), JSON.stringify({ ...i, ...want.get(i.id) })]).toContain(JSON.stringify(now)) }
      };
      go(true); go(false);
    }
    expect(landed).toBeGreaterThan(200);
  }, 60000);
  test('a release changed in the sheet is not applied, and the notes say so (#860)', () => {
    const S = plan(), rows = parseCSV(csv(S, calc(S))), h = (c: string) => rows[0]!.indexOf(c), rel = rows.find(r => r[1] === 'Release')!, was = clone(S.releases);
    const b0 = buildImport({ ...fromFile(clone(rows)), place }); expect(impNotes(b0, impDry(S, b0)).filter(n => n.includes('release'))).toEqual([]);
    rel[h('Target end')] = '2029-01-31'; const b = buildImport({ ...fromFile(rows), place });
    expect(impNotes(b, impApply(S, b))).toContain(`1 release differs from the plan (${rel[2]}). An import doesn't change releases: change it in the plan.`);
    expect(S.releases).toEqual(was);
  });
  test('an empty Status cell leaves the status, for milestones, externals and tasks (#860)', () => {
    const S = full(), by = (n: string) => S.items.find(i => i.name === n)!, t = S.items.find(i => i.type === 'task')!;
    S.items.push(mk('m9', 'ms', null, 'Signed', { status: 'done' }), mk('x9', 'ext', null, 'Hardware', { status: 'delivered' })); Object.assign(t, { status: 'done', startedOn: '2027-01-04', doneOn: '2027-01-08' }); delete t.st;
    const rows = parseCSV(csv(S, calc(S))), at = (h: string) => rows[0]!.indexOf(h);
    for (const r of rows) if (['Signed', 'Hardware', t.name].includes(r[2]!)) { r[at('Status')] = ''; r[at('State')] = '' }
    const x = impApply(S, buildImport({ ...fromFile(rows), ...(S.fields ? { fields: S.fields } : {}), place }));
    expect([by('Signed').status, by('Hardware').status, t.status, t.doneOn, [...x.ch]]).toEqual(['done', 'delivered', 'done', '2027-01-08', []]);
    // The same from any other file with a Status column.
    const P = norm({ ...blank(), items: [mk('o', 'obj', null, 'O'), mk('f', 'feat', 'o', 'F'), mk('a', 'task', 'f', 'A', { status: 'doing', key: 'K-1' }), mk('b', 'task', 'f', 'B', { status: 'doing', key: 'K-2' })] })!;
    impApply(P, buildImport(src('Name,Key,Status\nA,K-1,\nB,K-2,Done\n')));
    expect(P.items.filter(i => i.type === 'task').map(i => i.status)).toEqual(['doing', 'done']);
  });
  test('ticking only some rows updates the items the whole file would: the second of two objectives, a task under it (#860)', () => {
    const S = full(), rows = parseCSV(csv(S, calc(S))), own = rows[0]!.indexOf('Owner');
    const second = rows.find(r => r[own] === 'Someone else')!, under = rows.find(r => r[2] === 'Under the second')!; second[own] = 'Fay'; under[own] = 'Gus';
    const f = fromFile(rows), full0 = buildImport({ ...f, place }), res = impResults(S, full0), has = new Map(full0.rowItem.flatMap((id, ri) => { const e = res.get(id)?.e; return e ? [[ri, e] as const] : [] }));
    const only = (name: string, owner: string) => { const P = clone(S), at = f.rows.findIndex(r => r[2] === name && r[own] === owner), x = impApply(P, buildImport({ ...f, place, pick: new Set([at]), has })); return [x.add.length, [...x.ch].map(id => `${id} ${P.items.find(i => i.id === id)!.owner}`)] };
    expect(only(second[2]!, 'Fay')).toEqual([0, ['obj2 Fay']]);
    expect(only('Under the second', 'Gus')).toEqual([0, ['task2 Gus']]);
  });
  test('a Level typed as the page names it, now or before (#678), is an external item as External is', () => {
    const S = plan(), C = calc(S), text = csv(S, C), into = (t: string) => { const P: Plan = { ...blank(), items: [] }; impApply(P, buildImport(src(t))); return shape(P, calc(P)) };
    expect(text.match(/,External,/g)?.length).toBe(C.exts.length);
    for (const w of ['External dependency', 'External item']) expect(into(text.replace(/,External,/g, `,${w},`))).toEqual(shape(S, C));
  });
  test('an edited External blocker, milestone target and external\'s team and ticket are applied (#860)', () => {
    const S = full(), t = S.items.find(i => i.type === 'task')!; S.items.push(mk('m9', 'ms', null, 'Signed', { target: 'Sprint 1' }), mk('x9', 'ext', null, 'Hardware', { team: 'Ops', ref: 'OPS-1' }));
    const rows = parseCSV(csv(S, calc(S))), at = (h: string) => rows[0]!.indexOf(h), row = (n: string) => rows.find(r => r[2] === n)!;
    row('Signed')[at('Target text or team')] = 'Sprint 2'; row('Hardware')[at('Target text or team')] = 'IT'; row('Hardware')[at('External blocker')] = 'OPS-2'; row(t.name)[at('External blocker')] = 'Waiting for legal';
    const x = impApply(S, buildImport({ ...fromFile(rows), ...(S.fields ? { fields: S.fields } : {}), place })), by = (id: string) => S.items.find(i => i.id === id)!;
    expect([by('m9').target, by('x9').team, by('x9').ref, t.blocker, x.ch.size, x.add.length]).toEqual(['Sprint 2', 'IT', 'OPS-2', 'Waiting for legal', 3, 0]);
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
