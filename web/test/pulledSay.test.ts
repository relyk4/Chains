// The message after someone else's save is loaded (model/pulledSay.ts).
import { expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { pulledSay } from '../src/model/pulledSay';

const plan = (sp?: number, name = 'A') => norm({ title: 'P', items: [{ id: 't', type: 'task', name, ...(sp === undefined ? {} : { sp }) }] })!;

test('a Scrum poker save names its points; one taken back says nothing, and never names the label (#647)', () => {
  const say = (a: ReturnType<typeof plan>, b: ReturnType<typeof plan>, by: string) => pulledSay(a, b, by, '12:56 PM');
  expect(say(plan(), plan(5), 'Mo via Scrum poker')).toBe('Mo set 5 SP via Scrum poker');
  expect(say(plan(5), plan(), 'Mo via Scrum poker undo')).toBe('Mo cleared the points via Scrum poker');
  expect(say(plan(5), plan(5), 'Mo via Scrum poker undo')).toBeNull();
  // The same plan with a field set on this page, so in another place in the item.
  const here = plan(5), { sp, ...rest } = here.items[0]!;
  here.items[0] = { sp, ...rest } as typeof here.items[0];
  expect(say(here, plan(5), 'Mo via Scrum poker undo')).toBeNull();
  expect(say(plan(5), plan(5, 'B'), 'Mo via Scrum poker undo')).toBe('Updated with Mo\'s changes (12:56 PM)');
  expect(say(plan(5), plan(8), 'me')).toBe('Updated with someone else\'s changes (12:56 PM)');
});
