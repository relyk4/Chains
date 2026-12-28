// What Live sync says about a tracker and after Send changes (#669).
import { expect, test } from 'bun:test';
import { ownsSay, sentSay } from '../src/model/sync';

test('Live sync claims only what each tracker sets and takes', () => {
  const gh = ownsSay('github', 'GitHub', ['name', 'status', 'owner']);
  expect(gh.pull).toStartWith("GitHub decides names, status and assignee; its issues have no dates or Blocks links, so those are the plan's own.");
  expect([gh.pull.includes('custom fields'), gh.send.includes('due')]).toEqual([false, false]);
  const gl = ownsSay('gitlab', 'GitLab', ['name', 'status', 'owner', 'due', 'labels', 'sp']);
  expect(gl.pull).toStartWith('GitLab decides names, status, assignee, due dates, labels and story points (and adds Blocks links).');
  expect([gl.pull.includes('custom fields'), gl.send]).toEqual([false, "this plan's status, assignee, due dates and Blocks links"]);
  const jira = ownsSay('jira', 'Jira', ['name', 'status', 'owner', 'due', 'labels', 'startBy', 'sprint']);
  expect(jira.pull).toContain('due dates, start dates, labels and sprints');
  expect(jira.pull).toContain('notes from the description and mapped custom fields');
});

test('after Send changes, the toast counts issues as the dialog did', () => {
  const ok = (id: string, field: string) => ({ item_id: id, key: 'P-' + id, field, ok: true, error: '' });
  expect(sentSay('Jira', 2, [ok('1', 'status'), ok('1', 'assignee'), ok('2', 'due')])).toBe('Sent 2 changes to Jira.');
  expect(sentSay('Jira', 1, [ok('1', 'status')])).toBe('Sent 1 change to Jira.');
  expect(sentSay('Jira', 4, [ok('1', 'status'), { ...ok('3', 'assignee'), ok: false, error: 'nobody' }, { ...ok('3', 'due'), ok: false, error: 'no' }]))
    .toBe('Sent 3 of 4 to Jira. 1 failed: P-3 assignee: nobody; P-3 due: no');
});
