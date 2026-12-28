import { expect, test } from 'bun:test';
import { itemAddr, itemHash } from '../src/model/itemAddr';

test("an item page's address reads back as the plan and item it was made from", () => {
  expect(itemHash('ad5096cf8795', 'i7jmmojl')).toBe('#item/ad5096cf8795/i7jmmojl');
  expect(itemAddr(itemHash('p-1_a', 'x_2'))).toEqual({ plan: 'p-1_a', item: 'x_2' });
});
test('anything else is no item page', () => {
  for (const h of ['', '#item', '#item/p', '#item/p/', '#item//i', '#item/p/i/x', '#item/../i', '#item/p/i"]', '#item/p/' + 'i'.repeat(65), '#settings/int', '#items/p/i']) expect(itemAddr(h)).toBeNull();
});
