// Other tools' CSV exports (#391): each fixture in tests/imports is recognised and read into levels, statuses, labels.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { blank } from '../src/model/core';
import { buildImport, guessMap, impApply, impSummary, parseCSV } from '../src/model/import';
import { impTree } from '../src/model/importPick';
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
});

// What the tools' own exports hold (#660), on fixtures in tests/imports written as each tool writes them.
describe('files from Jira, Azure DevOps, Asana and other tools (#660)', () => {
  const place = { feat: { name: 'Ungrouped' }, obj: { name: 'Imported' } };
  const built = (f: string) => { const t = read(f), s = { ...t, place }; return { t, s, b: buildImport(s) } };
  const csv = (f: string) => { const r = parseCSV(readFileSync(join(import.meta.dir, '..', '..', 'tests', 'imports', f), 'utf8')); return { head: r[0]!, rows: r.slice(1) } };
  test('a field is guessed from whole words, never from letters inside another word', () => {
    // No PI column: "Custom field (Epic Link)" holds the letters "pi", and is the epic the story belongs to.
    const j = csv('jira-all-fields.csv'), mj = guessMap(j.head, j.rows);
    expect([mj.pi, j.head[mj.feature!]]).toEqual([-1, 'Custom field (Epic Link)']);
    const P: Plan = { ...blank(), items: [] }; impApply(P, buildImport({ ...j, m: mj, place }));
    expect(P.items.filter(i => i.type === 'task').map(i => [i.pi ?? '', P.items.find(f => f.id === i.parent)!.name])).toEqual([['', 'Ingest pipeline'], ['', 'Ingest pipeline']]);
    // No date column: "Depends on" holds the letters "end".
    const p = csv('proto.csv'), mp = guessMap(p.head, p.rows);
    expect([mp.due, mp.startBy, mp.doneOn, p.head[mp.deps!]]).toEqual([-1, -1, -1, 'Depends on']);
    // "Done?" is a yes/no column, not the day the task was done; Finish is still the target end.
    const s = csv('smartsheet.csv'), ms = guessMap(s.head, s.rows);
    expect([ms.doneOn, s.head[ms.due!], s.head[ms.startBy!], s.head[ms.owner!]]).toEqual([-1, 'Finish', 'Start', 'Assigned To']);
    // Whole words still find a column, also in the plural, and a date column in words is kept.
    const g = guessMap(['Task', 'Owners', 'Planned start', 'Date done'], [['A', 'Ann', '2027-03-01', '2027-03-05']]);
    expect([g.owner, g.startBy, g.doneOn]).toEqual([1, 2, 3]);
  });
  test('headings that run two words together are read as their words are (#858)', () => {
    // Each heading, and the fields read from it ('' for a heading no field reads).
    const read = (t: string) => { const r = parseCSV(t), m = guessMap(r[0]!, r.slice(1)); return r[0]!.map((h, i) => `${h}: ${Object.keys(m).filter(f => m[f] === i).join(' ')}`) };
    expect(read('Id,TaskName,IssueType,ParentId,AssignedTo,Status,StartDate,DueDate,SprintName,Labels\n1,Checkout redesign,Epic,,Ana,In Progress,2027-01-04,2027-02-26,,web\n2,Cart page,Story,1,Ben,Done,2027-01-04,2027-01-15,Sprint 1,web\n'))
      .toEqual(['Id: key', 'TaskName: name', 'IssueType: type', 'ParentId: parent', 'AssignedTo: owner', 'Status: status', 'StartDate: startBy', 'DueDate: due', 'SprintName: sprint', 'Labels: labels']);
    expect(read('taskName,issueType,parentKey,startDate,dueDate\nA,Story,K-1,2027-01-04,2027-01-15\n')).toEqual(['taskName: name', 'issueType: type', 'parentKey: parent', 'startDate: startBy', 'dueDate: due']);
    expect(read('taskname,issuetype,PARENTID,startdate,DUEDATE,sprintname\nA,Story,1,2027-01-04,2027-01-15,S1\n')).toEqual(['taskname: name', 'issuetype: type', 'PARENTID: parent', 'startdate: startBy', 'DUEDATE: due', 'sprintname: sprint']);
    // With a space, an underscore or a dot, as before; a word inside another word still isn't one.
    expect(read('Task Name,start_date,Due.Date,Depends on,Custom field (Epic Link)\nA,2027-01-04,2027-01-15,,E\n')).toEqual(['Task Name: name', 'start_date: startBy', 'Due.Date: due', 'Depends on: deps', 'Custom field (Epic Link): feature']);
    // Name is not the sprint's name nor the ticket key when another column can be it; one sprint's id on many rows is no key.
    expect(read('Id,StoryTitle,SprintName\n1,A,S1\n')).toEqual(['Id: key', 'StoryTitle: name', 'SprintName: sprint']);
    expect(read('Id,Points,Work\n1,3,Cart page\n')).toEqual(['Id: key', 'Points: ', 'Work: name']);
    expect(read('TaskName,SprintId\nA,7\nB,7\n')).toEqual(['TaskName: name', 'SprintId: sprint']);
  });
  test('an id that repeats, whatever its heading, is not the ticket key, so no row is dropped (#858)', () => {
    for (const h of ['UserId', 'User ID', 'CreatedById', 'ContentTypeId', 'EpicId']) {
      const t = fromFile(parseCSV(`Title,${h},Status\nA,7,To Do\nB,7,To Do\nC,8,Done\n`)), b = buildImport({ ...t, place: { feat: { name: 'U' }, obj: { name: 'X' } } });
      expect([h, t.m.key, b.counts.task, b.dup]).toEqual([h, -1, 3, []]);
    }
    // One that never repeats may be the key, and a heading that is the field's own name is, repeats or not.
    expect([fromFile(parseCSV('Title,TaskId\nA,7\nB,8\n')).m.key, fromFile(parseCSV('Title,TicketKey\nA,K-1\nB,K-1\n')).m.key]).toEqual([1, 1]);
  });
  test('Asana: Blocked By names tasks, as Parent task does', () => {
    const { t, b } = built('asana-names.csv'), P: Plan = { ...blank(), items: [] };
    expect([t.tool?.name, impSummary(b, null), b.miss]).toEqual(['Asana', 'Found 1 objective, 1 feature, 4 tasks, 2 links and 0 releases.', 0]);
    impApply(P, b);
    const by = (n: string) => P.items.find(i => i.name === n)!, waits = (n: string) => by(n).deps.map(d => P.items.find(i => i.id === d.id)!.name);
    expect([waits('Shortlist vendors'), waits('Sign contract'), by('Call references').parent]).toEqual([['Research vendors'], ['Shortlist vendors'], by('Shortlist vendors').parent]);
    // A task's name may hold a comma; a name no task has is still counted as skipped.
    const h = 'Task ID,Name,Section/Column,Blocked By (Dependencies)\n', x = fromFile(parseCSV(h + '1,"Kick-off, on site",To do,\n2,Book room,To do,\n3,Send notes,To do,"Kick-off, on site, Book room, Nobody\'s task"\n'));
    const bx = buildImport({ ...x, place });
    expect([bx.nl, bx.miss, bx.items.find(i => i.name === 'Send notes')!.deps.length]).toEqual([2, 1, 2]);
  });
  test('Azure DevOps: the project alone is no sprint, and a PI in the path is the PI', () => {
    const { by } = run('azure-devops.csv'), ps = (n: string) => [by(n).sprint ?? '', by(n).pi ?? ''];
    expect([ps('Checkout revamp'), ps('Old spike'), ps('Card form'), ps('Reporting'), ps('Monthly report')]).toEqual([['', ''], ['', ''], ['Sprint 3', ''], ['', 'PI 27.1'], ['Sprint 4', 'PI 27.1']]);
  });
  test('"Not imported" names only the columns the import does not read', () => {
    expect(['azure-devops.csv', 'trello.csv', 'asana-names.csv', 'monday.csv', 'shortcut.csv'].map(f => built(f).b.skip)).toEqual([
      ['Area Path', 'Priority'], ['Card URL'], ['Created At', 'Last Modified', 'Assignee Email', 'Projects', 'Blocking (Dependencies)'], ['Subitems'], ['requester', 'estimate', 'workflow']]);
  });
  test('the row list shows the file\'s own type words', () => {
    const types = (f: string) => { const { s, b } = built(f); return impTree(b, s).filter(n => n.rows.length).map(n => `${n.type} ${n.ftype}`) };
    expect(types('azure-devops.csv').slice(0, 3)).toEqual(['obj Epic', 'feat Feature', 'task User Story']);
    expect(types('shortcut.csv')).toEqual(['task feature', 'task bug', 'task chore']);
  });
});

describe('files from no tool we know', () => {
  test('any other file is read as before', () => {
    const r = parseCSV('Summary,Issue key,Issue Type\nA,K-1,Story\n');
    expect(fromFile(r).tool).toBeNull();
  });
});
