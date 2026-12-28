import { expect, test } from 'bun:test';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { newsSeen } from '../../shared/news';
import { ENTRIES, suits, unread, type Seat } from '../src/model/news';

const seat = (o: Partial<Seat> = {}): Seat => ({ plan: true, edit: true, team: true, mouse: true, chat: true, module: () => true, ...o });
const ids = (s: Seat) => ENTRIES.filter(e => suits(e.need, s)).map(e => e.id);

test('entries are only added at the end, and progress can hold their ids', () => {
  const dates = ENTRIES.map(e => e.date);
  expect(dates).toEqual([...dates].sort());
  expect(newsSeen({ seen: ENTRIES.map(e => e.id) })?.seen).toHaveLength(ENTRIES.length);
});

test('a person gets only what they can do', () => {
  expect(ids(seat())).toHaveLength(ENTRIES.length);
  expect(ids(seat({ edit: false }))).not.toContain('grid-paste');
  expect(ids(seat({ mouse: false }))).not.toContain('gantt-links');
  expect(ids(seat({ team: false }))).not.toContain('backlog-sprints');
  expect(ids(seat({ module: () => false }))).not.toContain('roadmap-export');
  expect(ids(seat({ plan: false, edit: false, team: false, chat: false }))).toEqual([]);
});

test('older updates are not new to a new person, whose tour is; both the other way round for someone here before', () => {
  const n = ENTRIES.length, all = ENTRIES.map(e => e.id);
  expect(unread(ENTRIES, null).size).toBe(0);
  expect(unread(ENTRIES, { start: null, seen: [] }).size).toBe(0);
  expect([...unread(ENTRIES, { start: n, seen: [] })]).toEqual(['welcome']);
  expect([...unread(ENTRIES, { start: 0, seen: ['grid-paste'] })]).toEqual(all.filter(id => id !== 'welcome' && id !== 'grid-paste'));
  expect([...unread([...ENTRIES, { ...ENTRIES[1]!, id: 'later' }], { start: n, seen: ['welcome'] })]).toEqual(['later']);
});

test('every picture is there in light and dark, none is left over, and the set stays small', () => {
  const dir = join(import.meta.dir, '..', 'pictures');
  const want = ENTRIES.flatMap(e => e.pictures).flatMap(p => ['light', 'dark'].flatMap(t => [`${p.name}-${t}.webp`, ...p.moves ? [`${p.name}-${t}-play.webp`] : []]));
  expect(readdirSync(dir).sort()).toEqual([...new Set(want)].sort());
  expect(want.reduce((n, f) => n + statSync(join(dir, f)).size, 0)).toBeLessThan(3 * 1024 * 1024);
});
