// Other tools' CSV exports (#391): each fixture in tests/imports is recognised and read into levels, statuses, labels.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { blank } from '../src/model/core';
import { buildImport, impApply, parseCSV } from '../src/model/import';
import { fromFile } from '../src/model/importTools';
import { statuses, stOf } from '../src/model/statuses';
import type { Plan } from '../src/model/types';

const read = (f: string) => fromFile(parseCSV(readFileSync(join(import.meta.dir, '..', '..', 'tests', 'imports', f), 'utf8')));
const run = (f: string, P: Plan = { ...blank(), items: [] }) => {
  const t = read(f);
  impApply(P, buildImport({ ...t, place: { feat: { name: 'Ungrouped' }, obj: { name: 'Imported' } } }));
  const L = statuses(P), by = (n: string) => P.items.find(i => i.name === n)!;
  const row = (n: string) => { const it = by(n); return [it.type, it.type === 'task' ? stOf(L, it).name : '', it.owner ?? '', it.labels ?? []] };
  return { tool: t.tool?.name, P, by, row };
};

describe('importing other tools\' exports (#391)', () => {
  test('Azure DevOps: Epic over Feature over work items, by Parent; tags and the sprint\'s leaf', () => {
    const { tool, by, row } = run('azure-devops.csv');
    expect(tool).toBe('Azure DevOps');
    expect([by('Checkout revamp').type, by('Payments').type, by('Card form').parent]).toEqual(['obj', 'feat', by('Payments').id]);
    expect(row('Card form')).toEqual(['task', 'In progress', 'Ann Lee', ['UI', 'Payments']]);
    expect([row('Wire the API')[1], row('Old spike')[1], by('Card form').sprint, by('Card form').due]).toEqual(['Done', 'Done', 'Sprint 3', '2027-01-15']);
  });
  test('Trello: lists are statuses, label colours dropped, archived cards done', () => {
    const { tool, row } = run('trello.csv');
    expect(tool).toBe('Trello');
    expect(row('Write copy')).toEqual(['task', 'In progress', 'Ann Lee', ['Content', 'Urgent']]);
    expect([row('Pick photos'), row('Old idea')[1]]).toEqual([['task', 'Not started', 'Bo Chen', ['Design', 'Phase (2)']], 'Done']);
  });
  test('Asana: completed tasks done, Blocked By links, a subtask under its parent\'s feature', () => {
    const { tool, by, row } = run('asana.csv');
    expect(tool).toBe('Asana');
    expect([row('Launch site'), row('Buy domain')[1]]).toEqual([['task', 'In progress', 'Ann Lee', ['Web', 'Launch']], 'Done']);
    expect(by('Set up DNS').deps.map(d => d.id)).toEqual([by('Buy domain').id]);
    expect([by('Buy domain').type, by('Buy domain').parent]).toEqual(['task', by('Launch site').parent]);
  });
  test('Monday: Status, Person, Tags and a Timeline\'s two dates', () => {
    const { tool, by, row } = run('monday.csv');
    expect(tool).toBe('Monday');
    expect([row('Plan the event'), by('Plan the event').startBy, by('Plan the event').due]).toEqual([['task', 'In progress', 'Ann Lee', ['Events']], '2027-03-01', '2027-03-10']);
    expect([row('Book the venue')[1], row('Send invites')[1]]).toEqual(['Done', 'Blocked']);
  });
  test('Monday\'s board and group title rows and repeated headers are left out', () => {
    const { tool, P } = run('monday-groups.csv');
    expect([tool, P.items.filter(i => i.type === 'task').map(i => i.name)]).toEqual(['Monday', ['Plan the event', 'Send invites']]);
  });
  test('Shortcut: every story type a task, its epic a feature, the iteration its sprint', () => {
    const { tool, by, row } = run('shortcut.csv');
    expect(tool).toBe('Shortcut');
    expect([by('Onboarding').type, by('Sign-up form').parent, by('Sign-up form').sprint]).toEqual(['feat', by('Onboarding').id, 'Sprint 7']);
    expect([row('Sign-up form'), row('Fix email bug')[1], row('Clean up logs')[1]]).toEqual([['task', 'In progress', 'Ann Lee', ['frontend', 'signup']], 'Done', 'Not started']);
  });
  test('any other file is read as before', () => {
    const r = parseCSV('Summary,Issue key,Issue Type\nA,K-1,Story\n');
    expect(fromFile(r).tool).toBeNull();
  });
});
