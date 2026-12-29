import { expect, test } from 'bun:test';
import { addrPlan, parseAddr, planHash, teamHash } from '../src/model/addr';

test("a plan page's address reads back as the plan, the tab and what is open on it", () => {
  expect(planHash('ad5096cf8795', 'grid')).toBe('#plan/ad5096cf8795/grid');
  expect(planHash('p', 'rel', 'r-1')).toBe('#plan/p/releases/r-1');
  expect(planHash('p', 'report', 12)).toBe('#plan/p/report/12');
  expect(parseAddr(planHash('p-1_a', 'story'))).toEqual({ at: 'plan', plan: 'p-1_a', tab: 'story', id: null });
  expect(parseAddr(planHash('p', 'raid', 'x_2'))).toEqual({ at: 'plan', plan: 'p', tab: 'raid', id: 'x_2' });
  expect(parseAddr('#plan/p')).toEqual({ at: 'plan', plan: 'p', tab: null, id: null });
  expect(addrPlan('#plan/p/decisions/d1')).toBe('p');
});
test('only a tab that can have something open keeps an id, and a saved report only a number', () => {
  expect(planHash('p', 'grid', 'x')).toBe('#plan/p/grid');
  expect(planHash('p', 'report', 'x')).toBe('#plan/p/report');
  expect(parseAddr('#plan/p/gantt/x')).toEqual({ at: 'plan', plan: 'p', tab: 'gantt', id: null });
  expect(parseAddr('#plan/p/report/x')).toEqual({ at: 'plan', plan: 'p', tab: 'report', id: null });
});
test("a tab this build doesn't know still opens its plan, on the view it was left on", () => {
  for (const w of ['later-page', 'constructor', 'tostring']) expect(parseAddr('#plan/p/' + w)).toEqual({ at: 'plan', plan: 'p', tab: null, id: null });
});
test('Portfolio, What\'s new and the Team pages have their own', () => {
  expect(parseAddr('#portfolio')).toEqual({ at: 'portfolio' });
  expect(parseAddr('#news')).toEqual({ at: 'news' });
  expect(teamHash('pio')).toBe('#team/objectives');
  expect(parseAddr(teamHash('retro'))).toEqual({ at: 'team', page: 'retro' });
});
test('anything else is no page: ids outside what norm() allows, and the addresses other files own', () => {
  for (const h of ['', '#', '#plan', '#plan/', '#plan//grid', '#plan/../grid', '#plan/p"]/grid', '#plan/' + 'p'.repeat(65), '#plan/p/grid/' + 'i'.repeat(65), '#plan/p/grid/x/y', '#team', '#team/constructor', '#team/nope',
    '#settings/int', '#item/p/i', '#poker=abc', '#retro=abc', '#Portfolio']) expect(parseAddr(h)).toBeNull();
  expect(addrPlan('#team/calendar')).toBeNull();
});
