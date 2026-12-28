// Who the page offers Delete for good (model/mayDelete.ts).
import { expect, test } from 'bun:test';
import { mayDelete } from '../src/model/mayDelete';

test('the owner, the team\'s PM and admins may delete a plan; everyone without a sign-in (#642)', () => {
  const open = { my: 'manage', owner: false, team: 1 };
  expect(mayDelete({}, null)).toBe(true);
  expect(mayDelete(open, { role: 'member', team_id: 1 })).toBe(false);
  expect(mayDelete({ ...open, owner: true }, { role: 'member', team_id: null })).toBe(true);
  expect([1, 2, null].map(t => mayDelete(open, { role: 'pm', team_id: t }))).toEqual([true, false, false]);
  expect(mayDelete({ ...open, team: null }, { role: 'pm', team_id: null })).toBe(false);
  expect(mayDelete(open, { role: 'admin', team_id: null })).toBe(true);
  // The server refuses whoever can't manage it, a team's PM too.
  expect(mayDelete({ ...open, my: 'edit' }, { role: 'pm', team_id: 1 })).toBe(false);
});
