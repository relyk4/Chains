// The one answer to "is this sprint current, or over" (#745) and what follows it on the page.
import { describe, expect, test } from 'bun:test';
import { activeSprint, currentSprint, hasEnded, pastEnd } from '../../shared/sprintstate';
import { burndown, idealLine } from '../src/model/burndown';
import { velocity } from '../src/model/velocity';

const S = (name: string, start: string, end: string, state?: 'planned' | 'active' | 'closed') => ({ name, start, end, state });
const DAY = '2027-01-20';

describe('a sprint by hand', () => {
  const list = [S('A', '2027-01-04', '2027-01-15', 'active'), S('B', '2027-01-18', '2027-01-29', 'planned')];
  test('stays current past its end until closed, whatever the dates of the next', () => {
    expect([activeSprint(list, DAY)?.name, currentSprint(list, DAY)?.name, hasEnded(list[0]!, DAY), pastEnd(list[0]!, DAY)]).toEqual(['A', 'A', false, true]);
  });
  test('closed early it has ended, and between sprints the next is the one to start on', () => {
    const l = [S('A', '2027-01-18', '2027-01-20', 'closed'), S('B', '2027-02-01', '2027-02-12', 'planned')];
    expect([hasEnded(l[0]!, DAY), activeSprint(l, DAY), currentSprint(l, DAY)?.name]).toEqual([true, null, 'B']);
  });
  test('by dates (no state) it goes by its days', () => {
    const l = [S('A', '2027-01-04', '2027-01-15'), S('B', '2027-01-18', '2027-01-29')];
    expect([hasEnded(l[0]!, DAY), activeSprint(l, DAY)?.name, pastEnd(l[0]!, DAY)]).toEqual([true, 'B', false]);
  });
  test('velocity leaves out the one past its end that nobody closed', () => {
    const t = (n: number) => ({ totals: { planned_sp: 10, available_sp: 10, completed_sp: n, completed_n: 1 } });
    const v = velocity([{ ...S('Z', '2026-12-21', '2026-12-31', 'closed'), ...t(8) }, { ...list[0]!, ...t(2) }, { ...list[1]!, ...t(0) }], DAY);
    expect([v.average, v.next?.name, v.current]).toEqual([8, 'B', false]);
  });
  test('its burndown goes on to today, and the ideal line still lands on its planned last day', () => {
    const b = burndown(list[0]!, [], [], DAY)!;
    expect([b.days.at(-1), b.end]).toEqual([DAY, '2027-01-15']);
    const line = idealLine(b);
    expect([b.days[line.length - 1], line.slice(b.days.indexOf('2027-01-15'))]).toEqual([DAY, [0, 0, 0, 0]]);
  });
});
