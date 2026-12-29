import { expect, test } from 'bun:test';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { newsSeen } from '../../shared/news';
import { ENTRIES, meetingFor, stepsFor, unread, whyNot, type Seat } from '../src/model/news';

const seat = (o: Partial<Seat> = {}): Seat => ({ plan: true, items: true, edit: true, team: true, mouse: true, module: () => true, chat: () => true, ...o });
const ids = (s: Seat) => ENTRIES.filter(e => stepsFor(e, s).length).map(e => e.id);

test('entries are only added at the end, and progress can hold their ids', () => {
  const dates = ENTRIES.map(e => e.date);
  expect(dates).toEqual([...dates].sort());
  expect(newsSeen({ seen: ENTRIES.map(e => e.id) })?.seen).toHaveLength(ENTRIES.length);
});

// An entry offered is one whose Show me gets there, whoever is looking: every mix of plan, rights, modules and chats.
test('an entry is offered only to someone who can get to its place', () => {
  const MODS = ['calendar', 'standup', 'objectives', 'poker', 'retros', 'roadmap'], bit = (n: number, i: number) => (n >> i & 1) === 1;
  for (let n = 0; n < 2 ** 15; n++) {
    const s = seat({ plan: bit(n, 0), items: bit(n, 0) && bit(n, 1), edit: bit(n, 0) && bit(n, 2), team: bit(n, 3), mouse: bit(n, 4), module: id => bit(n, 5 + MODS.indexOf(id)), chat: id => id === 'retros' || bit(n, 10 + MODS.indexOf(id)) });
    for (const e of ENTRIES) for (const x of stepsFor(e, s)) {
      if (whyNot(x.go, s)) throw new Error(`${e.id} is offered, and ${whyNot(x.go, s)}`);
      if (x.go === 'meeting') { const m = meetingFor(s)!; if (!s.module(m) || !s.chat(m)) throw new Error(`${m} has no chat`) }
    }
  }
});

test('a person gets only what they can do', () => {
  expect(ids(seat())).toHaveLength(ENTRIES.length);
  expect(ids(seat({ edit: false }))).toEqual(['welcome', 'item-page', 'meeting-chat', 'roadmap-export', 'sidebar-search', 'plan-tabs', 'page-links', 'dark-mode']);
  expect(ids(seat({ items: false }))).toEqual(['welcome', 'backlog-sprints', 'meeting-chat', 'roadmap-export', 'sidebar-search', 'plan-tabs', 'page-links', 'dark-mode']);
  expect(ids(seat({ mouse: false }))).not.toContain('gantt-links');
  expect(ids(seat({ team: false }))).not.toContain('backlog-sprints');
  expect(ids(seat({ module: () => false }))).toEqual(['welcome', 'gantt-links', 'grid-paste', 'item-page', 'search-actions', 'undo-stays', 'sidebar-search', 'page-links', 'dark-mode']);
  expect(ids(seat({ plan: false, items: false, edit: false }))).toEqual(['meeting-chat']);
});

test('the chat is shown in a meeting that is on and has one', () => {
  expect(meetingFor(seat())).toBe('standup');
  expect(meetingFor(seat({ module: m => m !== 'standup' }))).toBe('objectives');
  expect(meetingFor(seat({ module: m => m !== 'standup' && m !== 'calendar' }))).toBe('poker');
  expect(meetingFor(seat({ chat: m => m === 'retros' }))).toBe('retros');
  expect(meetingFor(seat({ chat: () => false }))).toBeUndefined();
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
