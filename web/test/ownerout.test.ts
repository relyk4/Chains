// Tasks whose owner is out (#200): which person a task's owner is, and which tasks get a tip (model/ownerout.ts).
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { ownerOf } from '../../shared/ownerout';
import { ownerOutTips, type OwnerOutData, ownerChoices, readOwner } from '../src/model/ownerout';

const ALEX = { id: 1, name: 'Alex Kim', login: 'alex@corp.example' }, SAM = { id: 2, name: 'Sam Lee', login: 'Alex Kim' };
const PEOPLE = [ALEX, SAM];

describe('ownerOf', () => {
  test('the person picked wins over a name that matches someone else', () => {
    expect(ownerOf({ owner: 'Alex Kim', ownerId: 2 }, PEOPLE)).toBe(SAM);
  });
  test('a picked person who is gone falls back to the owner text', () => {
    expect(ownerOf({ owner: 'Alex Kim', ownerId: 99 }, PEOPLE)).toBe(ALEX);
  });
  test('the text matches a name exactly, before anyone\'s sign-in id; a sign-in id matches in any case', () => {
    expect(ownerOf({ owner: ' Alex Kim ' }, PEOPLE)).toBe(ALEX);
    expect(ownerOf({ owner: 'ALEX@corp.example' }, PEOPLE)).toBe(ALEX);
    expect(ownerOf({ owner: 'alex kim' }, PEOPLE)).toBe(SAM);
    expect(ownerOf({ owner: 'Alex' }, PEOPLE)).toBeNull();
    expect(ownerOf({ owner: '' }, PEOPLE)).toBeNull();
  });
});

describe('ownerOutTips', () => {
  const S = () => norm({
    title: 'P', items: [
      { id: 'f', type: 'feat', name: 'Feature', owner: 'Alex Kim', startBy: '2026-12-08', due: '2026-12-10' },
      { id: 'a', type: 'task', name: 'Overlaps', parent: 'f', owner: 'Alex Kim', startBy: '2026-12-08', due: '2026-12-10' },
      { id: 'b', type: 'task', name: 'Later', parent: 'f', owner: 'Alex Kim', startBy: '2026-12-21', due: '2026-12-22' },
      { id: 'c', type: 'task', name: 'Done', parent: 'f', owner: 'Alex Kim', status: 'done', startBy: '2026-12-08', due: '2026-12-10' },
      { id: 'd', type: 'task', name: 'Someone else', parent: 'f', owner: 'Sam Lee', startBy: '2026-12-08', due: '2026-12-10' },
      { id: 'e', type: 'task', name: 'No dates', parent: 'f', owner: 'Alex Kim' },
    ],
  })!;
  const data = (over: Partial<OwnerOutData> = {}): OwnerOutData => ({
    on: true, today: '2026-12-07', sprint: null, people: PEOPLE, out: [{ person_id: 1, start: '2026-12-09', end: '2026-12-11' }], ...over,
  });
  test('only open tasks whose dates meet their owner\'s days out are flagged, with who and when', () => {
    const m = ownerOutTips(S(), data());
    expect([...m.keys()]).toEqual(['a']);
    expect(m.get('a')).toMatch(/^Alex Kim is out Dec 9.+11$/);
  });
  test('a task with no dates is judged on the current sprint', () => {
    expect([...ownerOutTips(S(), data({ sprint: { name: 'S1', start: '2026-12-07', end: '2026-12-18' } })).keys()].sort()).toEqual(['a', 'e']);
  });
  test('nothing is flagged with the admin\'s switch off, the plan\'s switch off, or no data', () => {
    expect(ownerOutTips(S(), data({ on: false })).size).toBe(0);
    expect(ownerOutTips({ ...S(), ownerOut: false }, data()).size).toBe(0);
    expect(ownerOutTips(S(), null).size).toBe(0);
  });
});

describe('an owner box\'s text (#831)', () => {
  const ps = [{ id: 1, name: 'Mo Member', login: 'mo' }, { id: 2, name: 'Pat Manager', login: 'pat' }, { id: 3, name: 'Pat Manager', login: 'pat2' }];
  test('a name links whatever its capitals and spaces, and is kept as the person spells it', () => {
    for (const t of ['Mo Member', 'mo member', ' MO  member  ']) expect(readOwner(t, ps)).toEqual({ owner: 'Mo Member', id: 1 });
  });
  test('other text is kept without the spaces around it', () => {
    expect(readOwner('  Mo and Pat ', ps)).toEqual({ owner: 'Mo and Pat' });
    expect(readOwner('   ', ps)).toEqual({ owner: '' });
  });
  test('two people with one name are told apart by their sign-in id, and typing the name keeps the one linked', () => {
    expect(ownerChoices(ps).map(c => c.v)).toEqual(['Mo Member', 'Pat Manager (pat)', 'Pat Manager (pat2)']);
    expect(readOwner('Pat Manager (pat2)', ps)).toEqual({ owner: 'Pat Manager', id: 3 });
    expect(readOwner('pat manager', ps, 3).id).toBe(3);
    expect(readOwner('pat manager', ps).id).toBe(2);
  });
});
