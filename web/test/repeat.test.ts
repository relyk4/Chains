// Recurring tasks (#413): the next copy when a repeating task is done.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { doneBefore, nextDate, nextSprint, spawnRepeats } from '../src/model/repeat';

const plan = (o: object) => norm({ items: [{ id: 'f', type: 'feat', name: 'F' }, { id: 't', type: 'task', parent: 'f', name: 'Weekly sync', owner: 'Jo', startBy: '2027-01-29', due: '2027-01-31', sprint: 'Sprint 4', sp: 1, key: 'UDM-1', ...o }, { id: 'u', type: 'task', parent: 'f', name: 'Other' }] })!;

describe('recurring tasks', () => {
  test('norm keeps a known repeat on tasks only', () => {
    expect(plan({ repeat: 'week' }).items[1]!.repeat).toBe('week');
    expect('repeat' in plan({ repeat: 'daily' }).items[1]!).toBe(false);
    expect('repeat' in norm({ items: [{ id: 'f', type: 'feat', repeat: 'week' }] })!.items[0]!).toBe(false);
  });
  test('only a done task repeats, once: the copy takes the repeat over', () => {
    const S = plan({ repeat: 'week' }), open = doneBefore(S);
    expect(spawnRepeats(S, null, open)).toEqual([]);
    S.items[1]!.status = 'done'; S.items[1]!.doneOn = '2027-01-30';
    const [c] = spawnRepeats(S, null, open);
    expect(S.items.map(i => i.name)).toEqual(['F', 'Weekly sync', 'Weekly sync', 'Other']);
    expect(c).toMatchObject({ parent: 'f', owner: 'Jo', sp: 1, status: 'todo', doneOn: '', key: '', startBy: '2027-02-05', due: '2027-02-07', sprint: 'Sprint 4', repeat: 'week' });
    expect(c!.id).not.toBe('t'); expect(S.items[1]!.repeat).toBeUndefined();
    expect(spawnRepeats(S, null, doneBefore(S))).toEqual([]);
  });
  test('a task already done before the edit never spawns: loads, imports, restores, syncs', () => {
    const S = plan({ repeat: 'week', status: 'done' });
    expect(spawnRepeats(S, null, doneBefore(S))).toEqual([]);
    expect(S.items.length).toBe(3);
  });
  test('the copy starts fresh: checklist unticked, no time logged or left, the estimate kept', () => {
    const S = plan({ repeat: 'week', est: 4, logged: 3, left: 1, check: [{ id: 'a', t: 'Agenda', done: true }] }), open = doneBefore(S);
    S.items[1]!.status = 'done';
    const [c] = spawnRepeats(S, null, open);
    expect([c!.est, c!.logged, c!.left, c!.check]).toEqual([4, undefined, undefined, [{ id: 'a', t: 'Agenda' }]]);
    expect(S.items[1]!.check![0]!.done).toBe(true);
  });
  test('a monthly series keeps its day through short months', () => {
    const S = plan({ repeat: 'month', startBy: '', due: '2027-01-31' });
    let open = doneBefore(S); S.items[1]!.status = 'done';
    const [a] = spawnRepeats(S, null, open);
    expect([a!.due, a!.repeatDay]).toEqual(['2027-02-28', 31]);
    open = doneBefore(S); a!.status = 'done';
    expect(spawnRepeats(S, null, open)[0]!.due).toBe('2027-03-31');
  });
  test('a monthly task with both dates keeps both days and its length after a short month (#620)', () => {
    const S = plan({ repeat: 'month' });
    let open = doneBefore(S); S.items[1]!.status = 'done';
    const [a] = spawnRepeats(S, null, open);
    expect([a!.startBy, a!.due]).toEqual(['2027-02-28', '2027-02-28']);
    open = doneBefore(S); a!.status = 'done';
    const [b] = spawnRepeats(S, null, open);
    expect([b!.startBy, b!.due]).toEqual(['2027-03-29', '2027-03-31']);
    const n = norm(structuredClone({ items: S.items }))!.items.find(i => i.id === b!.id)!;
    expect([n.repeatDay, n.repeatStartDay]).toEqual([31, 29]);
  });
  test('every sprint moves to the next sprint on the Calendar, else the next number', () => {
    const S = plan({ repeat: 'sprint' }), open = doneBefore(S); S.items[1]!.status = 'done';
    expect(spawnRepeats(S, ['Sprint 3', 'Sprint 4', 'Sprint 4b'], open)[0]!.sprint).toBe('Sprint 4b');
    expect([nextSprint('Sprint 4', null), nextSprint('S9b', null), nextSprint('Last', ['Last']), nextSprint('Alpha', null)]).toEqual(['Sprint 5', 'S10b', '', '']);
  });
  test('dates move a week, two weeks or a month (to the month\'s last day when shorter)', () => {
    expect([nextDate('2027-01-31', 'week'), nextDate('2027-01-31', '2weeks'), nextDate('2027-01-31', 'month'), nextDate('2027-12-15', 'month'), nextDate('', 'week')])
      .toEqual(['2027-02-07', '2027-02-14', '2027-02-28', '2028-01-15', '']);
  });
});
