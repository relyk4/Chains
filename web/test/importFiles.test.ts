// Files that are not what the Import dialog expects (#652): a CSV cut off inside a quoted cell, a binary file under a
// .csv name, and a plan file whose items have lost their place. Fixtures in tests/imports.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compute } from '../src/model/compute';
import { norm, sample } from '../src/model/core';
import { isText, parseCSV, readCSV } from '../src/model/import';
import { repairPlan } from '../src/model/importOwn';

const file = (f: string) => readFileSync(join(import.meta.dir, '..', '..', 'tests', 'imports', f), 'utf8');

describe('a damaged or wrong file (#652)', () => {
  test('a CSV that ends inside a quoted cell keeps the rows above it and says how many lines were lost', () => {
    const { rows, cut } = readCSV(file('unclosed-quote.csv'));
    expect([rows.map(r => r[0]), cut]).toEqual([['Summary', 'Good row'], { line: 3, lines: 4 }]);
    // A quoted cell that closes, line break and all, is a cell; so is a quote opened on the very last line.
    expect(readCSV('Summary,Notes\nA,"two\nlines"\nB,\n')).toEqual({ rows: [['Summary', 'Notes'], ['A', 'two\nlines'], ['B', '']], cut: null });
    expect(readCSV('Summary\nA\n"B')).toEqual({ rows: [['Summary'], ['A']], cut: { line: 3, lines: 1 } });
    expect(parseCSV(file('unclosed-quote.csv')).length).toBe(2);
  });
  test('an image under a .csv name is not text; a sheet with tabs, line ends and accents is', () => {
    expect([isText(file('png-renamed.csv')), isText('Name\tOwner\r\nCafé rénovation – phase 1\tZoë\n\u001a'), isText(file('azure-devops.csv'))]).toEqual([false, true, true]);
  });
  test('a plan file whose items lost their place is repaired, and says what was done', () => {
    const P = norm(JSON.parse(file('plan-orphans.json')))!, n = P.items.length, say = repairPlan(P);
    expect(say).toBe('3 items had no place in the plan and are now under "Unplaced items"; 1 item shared an id with another and got a new one; 2 links to itself or to an item that is not in the file were dropped; 1 date that does not exist was cleared');
    const C = compute(P), by = (name: string) => P.items.find(i => i.name === name)!, up = (name: string) => P.items.find(i => i.id === by(name).parent)!.name;
    // Every item is somewhere a view shows it: an objective at the top, a feature under one, a task under a feature.
    expect([C.order.length, C.feats.length, (C.kids.root ?? []).filter(i => i.type === 'obj').length, P.items.length]).toEqual([4, 3, 2, n + 2]);
    expect([up('Task with a missing parent'), up('Task with no parent'), up('Feature with no parent'), up('Task under the loose feature'), up('Placed task')]).toEqual(['Ungrouped', 'Ungrouped', 'Unplaced items', 'Feature with no parent', 'Feature']);
    expect([new Set(P.items.map(i => i.id)).size, by('Placed task').due, by('Placed task').deps.map(l => l.id)]).toEqual([P.items.length, '', [by('Task with no parent').id]]);
    // What the repair made is a plan norm() keeps as it is.
    expect(norm(JSON.parse(JSON.stringify(P)))).toEqual(P);
  });
  test('a sound plan needs no repair and is left as it is', () => {
    const P = norm(sample())!, was = JSON.stringify(P);
    expect([repairPlan(P), JSON.stringify(P)]).toEqual(['', was]);
  });
});
