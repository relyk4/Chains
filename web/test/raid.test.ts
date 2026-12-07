// Risks & issues (#328): norm() on the plan's optional `raid`, deleting an item, and search.
import { describe, expect, test } from 'bun:test';
import { norm, raidFlags, raidLate } from '../src/model/core';
import { buildReport } from '../src/model/report';
import { delApply } from '../src/model/items';
import { planPool } from '../src/model/search';
import { recalc } from '../src/model/compute';
import type { Raid, ViewCtx } from '../src/model/types';
import { parseQuery, matches } from '../../shared/search';

const items = [{ id: 'o1', type: 'obj', name: 'O' }, { id: 't1', type: 'task', parent: 'o1', name: 'Load' }, { id: 't2', type: 'task', parent: 'o1', name: 'Ship' }];
const risk = (o: Record<string, unknown> = {}) => ({ id: 'r1', type: 'risk', title: 'Vendor late', owner: 'Jo', due: '2030-01-10', impact: 'high', likelihood: 'medium',
  status: 'open', roam: 'owned', notes: 'The feed may slip', items: ['t1'], ...o });

describe('norm() raid', () => {
  test('a plan without entries has none, and gains no field', () => {
    expect('raid' in norm({ items })!).toBe(false);
    expect('raid' in norm({ items, raid: [] })!).toBe(false);
    expect('raid' in norm({ items, raid: 'x' })!).toBe(false);
  });

  test('a whole entry comes through as it is', () => {
    expect(norm({ items, raid: [risk()] })!.raid as unknown[]).toEqual([risk()]);
  });

  test('missing fields default; unknown type, status and levels fall back; bad dates drop', () => {
    expect(norm({ items, raid: [{ id: 'r1', type: 'constructor', status: 'maybe', impact: 'huge', due: '10/01/2030', title: 5, items: 'x' }] })!.raid)
      .toEqual([{ id: 'r1', type: 'risk', title: '', owner: '', due: '', impact: '', likelihood: '', status: 'open', notes: '', items: [] }]);
  });

  test('ROAM stays on risks only; links only to items the plan holds; ids are made safe', () => {
    const S = norm({ items, raid: [risk({ id: 'a b', type: 'issue', items: ['t1', 't1', 'gone', 'toString'] })] })!;
    const [r] = S.raid!;
    expect(r!.id).toMatch(/^[\w-]{1,64}$/);
    expect([r!.roam, r!.items]).toEqual([undefined, ['t1']]);
  });
});

describe('raid entries', () => {
  test('overdue only while open and past the due date', () => {
    const r = risk() as Raid;
    expect([raidLate(r, '2030-01-11'), raidLate(r, '2030-01-10'), raidLate({ ...r, status: 'closed' }, '2030-02-01'), raidLate({ ...r, due: '' }, '2030-02-01')]).toEqual([true, false, false, false]);
  });

  test('deleting an item unlinks it and keeps the entry', () => {
    const S = norm({ items, raid: [risk({ items: ['t1', 't2'] })] })!;
    delApply(S, new Set(['t1']), []);
    expect(S.raid!.map(r => r.items)).toEqual([['t2']]);
  });

  test('search finds an entry by a word in its notes, only while the module is on, and late ones with `late`', () => {
    const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };
    const S = norm({ items, raid: [risk()] })!, C = recalc(S, VC).C, q = parseQuery('feed');
    expect(planPool(S, C, false, true).filter(h => matches(h.f, q)).map(h => [h.kind, h.id])).toEqual([['raid', 'r1']]);
    expect(planPool(S, C).filter(h => matches(h.f, q))).toEqual([]);
    expect(planPool(S, C, false, true).filter(h => matches(h.f, parseQuery('type:raid status:owned'))).map(h => h.id)).toEqual(['r1']);
    expect(planPool(S, C, false, true, '2030-02-01').filter(h => h.kind === 'raid' && matches(h.f, parseQuery('late'))).map(h => h.id)).toEqual(['r1']);
  });
});

describe('archived entries (#355)', () => {
  const dec = (o: Record<string, unknown> = {}) => ({ id: 'd1', title: 'Use the feed', date: '2030-01-02', by: 'Jo', decision: '', why: 'cheaper feed', options: '', status: 'decided', items: ['t1'], ...o });
  const S = norm({ items, cal: { asof: '2030-02-01' }, raid: [risk(), risk({ id: 'r2', title: 'Put away', archived: true })], decisions: [dec(), dec({ id: 'd2', archived: true })] })!;

  test('norm() keeps the flag only when true, and adds none to old entries', () => {
    const T = norm({ items, raid: [risk({ archived: 'yes' }), risk({ id: 'r2', archived: true })], decisions: [dec({ archived: 1 })] })!;
    expect(T.raid!.map(r => 'archived' in r ? r.archived : 'none')).toEqual(['none', true]);
    expect('archived' in T.decisions![0]!).toBe(false);
  });

  test('flags count only the unarchived open entries', () => {
    expect([...raidFlags(S.raid!, '2030-02-01')]).toEqual([['t1', { n: 1, late: 1, tip: 'Risk: Vendor late (overdue)' }]]);
    expect(raidFlags(S.raid!, '2030-02-01', 't1').get('t1')?.n).toBe(1);
  });

  test('search leaves them out', () => {
    const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };
    const C = recalc(S, VC).C, q = parseQuery('feed');
    expect(planPool(S, C, true, true).filter(h => matches(h.f, q)).map(h => h.id)).toEqual(['d1', 'r1']);
  });

  test("the Status report's open counts and decisions leave them out", () => {
    const B = norm({ items, cal: { asof: '2030-02-01' } })!, r = buildReport(B, S, { raid: true, dec: true });
    expect([r.raid?.open, r.raid?.added, r.raid?.overdue, r.raid?.rows.map(x => x.id), r.decisions?.map(x => x.id)]).toEqual([1, 1, 1, ['r1'], ['d1']]);
  });
});
