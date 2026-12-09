// Product discovery (#422): where an idea sits on the value/effort matrix.
import { expect, test } from 'bun:test';
import { quadrant } from '../src/model/discovery';

test('value and effort of 3 and up count as high; unscored ideas sit nowhere', () => {
  expect([quadrant(5, 1), quadrant(3, 3), quadrant(2, 2), quadrant(1, 5), quadrant(4, null), quadrant(null, 1)]).toEqual(['quick', 'bet', 'fill', 'sink', null, null]);
});
