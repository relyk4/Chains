// Download names (#662): the plan's name in any alphabet, and a toast that still tells one download from another.
import { expect, test } from 'bun:test';
import { fileSafe, shortFile } from '../src/model/fileName';

test('fileSafe() keeps letters of every alphabet and drops only what a file name cannot hold', () => {
  expect(['計画 Привет 🚀', 'Überblick Q4 Präsentation', 'My plan', 'A/B: "x" <y>|z?*\\', '  ', '', 'a\u0000b\u202ec', 'Q4 (draft) & more'].map(fileSafe))
    .toEqual(['計画-Привет-🚀', 'Überblick-Q4-Präsentation', 'My-plan', 'A-B-x-y-z', 'plan', 'plan', 'a-b-c', 'Q4-(draft)-&-more']);
  // Cut by whole characters, never through one.
  expect(fileSafe('🚀'.repeat(80))).toBe('🚀'.repeat(60));
});
test('shortFile() cuts the middle, so a plan\'s CSV, Jira CSV and plan file differ', () => {
  const n = (ext: string) => shortFile('relyk-chains-Überblick-Q4-Präsentation-für-alle' + ext);
  expect(new Set(['.csv', '-jira.csv', '.json'].map(n)).size).toBe(3);
  expect([n('-jira.csv'), shortFile('relyk-chains-Plan.csv')]).toEqual(['relyk-chains-Überblick…für-alle-jira.csv', 'relyk-chains-Plan.csv']);
});
