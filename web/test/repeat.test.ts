// Recurring tasks (#413): the next copy when a repeating task is done.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { nextDate, nextSprint, spawnRepeats } from '../src/model/repeat';

const plan = (o: object) => norm({ items: [{ id: 'f', type: 'feat', name: 'F' }, { id: 't', type: 'task', parent: 'f', name: 'Weekly sync', owner: 'Jo', startBy: '2027-01-29', due: '2027-01-31', sprint: 'Sprint 4', sp: 1, key: 'UDM-1', ...o }, { id: 'u', type: 'task', parent: 'f', name: 'Other' }] })!;

describe('recurring tasks', () => {
  test('norm keeps a known repeat on tasks only', () => {
    expect(plan({ repeat: 'week' }).items[1]!.repeat).toBe('week');
    expect('repeat' in plan({ repeat: 'daily' }).items[1]!).toBe(false);
    expect('repeat' in norm({ items: [{ id: 'f', type: 'feat', repeat: 'week' }] })!.items[0]!).toBe(false);
  });
  test('only a done task repeats, once: the copy takes the repeat over', () => {
    const S = plan({ repeat: 'week' });
    expect(spawnRepeats(S, null)).toEqual([]);
    S.items[1]!.status = 'done'; S.items[1]!.doneOn = '2027-01-30';
    const [c] = spawnRepeats(S, null);
    expect(S.items.map(i => i.name)).toEqual(['F', 'Weekly sync', 'Weekly sync', 'Other']);
    expect(c).toMatchObject({ parent: 'f', owner: 'Jo', sp: 1, status: 'todo', doneOn: '', key: '', startBy: '2027-02-05', due: '2027-02-07', sprint: 'Sprint 4', repeat: 'week' });
    expect(c!.id).not.toBe('t'); expect(S.items[1]!.repeat).toBeUndefined();
    expect(spawnRepeats(S, null)).toEqual([]);
  });
  test('every sprint moves to the next sprint on the Calendar, else the next number', () => {
    const S = plan({ repeat: 'sprint', status: 'done' });
    expect(spawnRepeats(S, ['Sprint 3', 'Sprint 4', 'Sprint 4b'])[0]!.sprint).toBe('Sprint 4b');
    expect([nextSprint('Sprint 4', null), nextSprint('S9b', null), nextSprint('Last', ['Last']), nextSprint('Alpha', null)]).toEqual(['Sprint 5', 'S10b', '', '']);
  });
  test('dates move a week, two weeks or a month (to the month\'s last day when shorter)', () => {
    expect([nextDate('2027-01-31', 'week'), nextDate('2027-01-31', '2weeks'), nextDate('2027-01-31', 'month'), nextDate('2027-12-15', 'month'), nextDate('', 'week')])
      .toEqual(['2027-02-07', '2027-02-14', '2027-02-28', '2028-01-15', '']);
  });
});
