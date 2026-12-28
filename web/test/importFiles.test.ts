// Files that are not what the Import dialog expects (#652): a CSV cut off inside a quoted cell, a binary file under a
// .csv name, and a plan file whose items have lost their place. Fixtures in tests/imports.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compute } from '../src/model/compute';
import { norm, sample } from '../src/model/core';
import { buildImport, decodeText, guessMap, isText, parseCSV, readCSV } from '../src/model/import';
import { repairPlan } from '../src/model/importOwn';

const file = (f: string) => readFileSync(join(import.meta.dir, '..', '..', 'tests', 'imports', f), 'utf8');
const bytes = (f: string) => new Uint8Array(readFileSync(join(import.meta.dir, '..', '..', 'tests', 'imports', f)));

// The fixtures hold the same two rows three ways: Windows-1252 (Excel's plain "CSV"), UTF-16 with a byte-order mark
// (Excel's "Unicode Text", tab separated) and UTF-8 with one.
describe('a text file is read by its bytes (#656)', () => {
  const names = (f: string) => {
    const { text, enc } = decodeText(bytes(f)), rows = parseCSV(text), b = buildImport({ head: rows[0]!, rows: rows.slice(1), m: guessMap(rows[0]!, rows.slice(1)), place: { feat: { name: 'Ungrouped' }, obj: { name: 'X' } } });
    return [enc, rows[0]![0], ...b.items.filter(i => i.type !== 'obj').map(i => `${i.name}/${i.owner}`)];
  };
  const want = ['Name', 'Crème brûlée/', 'Café rénovation – phase 1/Zoë', 'Señor Müller’s review/José'];
  test('Excel\'s plain CSV (Windows-1252) keeps its accented letters and its dash', () => {
    expect(names('latin1.csv')).toEqual(['Windows-1252', ...want]);
    // Read as UTF-8, as file.text() does, every one of them is lost.
    expect(file('latin1.csv')).toContain('Caf\ufffd r\ufffdnovation \ufffd phase 1');
  });
  test('a byte-order mark decides: UTF-16 as Excel\'s Unicode Text, and UTF-8', () => {
    expect(names('utf16le.csv')).toEqual(['UTF-16', ...want]);
    expect(names('utf8-bom.csv')).toEqual(['UTF-8', ...want]);
  });
  test('without a mark: UTF-8 when the bytes are UTF-8, UTF-16 when every other byte is zero, else Windows-1252', () => {
    const enc = (b: number[]) => { const r = decodeText(new Uint8Array(b)); return [r.enc, r.text] };
    expect(enc([...new TextEncoder().encode('Zoë – ok')])).toEqual(['UTF-8', 'Zoë – ok']);
    expect(enc([0x5A, 0x6F, 0xEB])).toEqual(['Windows-1252', 'Zoë']);
    expect(enc([0x5A, 0, 0x6F, 0, 0xEB, 0])).toEqual(['UTF-16', 'Zoë']);
    expect(enc([0, 0x5A, 0, 0x6F, 0, 0xEB])).toEqual(['UTF-16', 'Zoë']);
    expect(enc([0xFE, 0xFF, 0, 0x5A])).toEqual(['UTF-16', 'Z']);
    expect(enc([])).toEqual(['UTF-8', '']);
    // One stray byte in a UTF-8 file (#861): only that letter is lost, and it is counted. Windows-1252 text in which two
    // letters happen to read as UTF-8 is still Windows-1252.
    expect(decodeText(new Uint8Array([...new TextEncoder().encode('Café rénovation '), 0xE9]))).toEqual({ text: 'Café rénovation \ufffd', enc: 'UTF-8', bad: 1 });
    // A byte-order mark says UTF-8 for sure; a stray byte after it is counted all the same.
    expect([[0xE9], []].map(end => decodeText(new Uint8Array([0xEF, 0xBB, 0xBF, 65, ...end])))).toEqual([{ text: 'A\ufffd', enc: 'UTF-8', bad: 1 }, { text: 'A', enc: 'UTF-8' }]);
    expect(enc([0xE9, 0x20, 0xE8, 0x20, 0xC3, 0xA9])).toEqual(['Windows-1252', 'é è Ã©']);
    // An image is not UTF-8, so it is read as Windows-1252, and what comes out is not text: still refused (#652).
    expect([decodeText(bytes('png-renamed.csv')).enc, isText(decodeText(bytes('png-renamed.csv')).text)]).toEqual(['Windows-1252', false]);
  });
});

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
