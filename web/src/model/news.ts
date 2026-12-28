// What's new (#988, decision 279): one list of entries, tours for new people and updates for what changed, and the rules
// for who gets which. How far a person has got is state/news.ts; the card and the page are surfaces/News.tsx.
import type { NewsSeen } from '../../../shared/news';

/** Where an entry goes (surfaces/newsGo.ts). */
export type NewsPlace = 'map' | 'grid' | 'gantt' | 'backlog' | 'item' | 'meeting' | 'roadmap';
/** What someone needs to do the thing, on top of a way to its place. Left out: everyone who can get there has it. */
export interface Need {
  /** May change the open plan. */
  edit?: true;
  /** Is on a team. */
  team?: true;
  /** A mouse: a drag from something that shows on hover, or a key. Left out on a touch screen. */
  mouse?: true;
  /** The team's Calendar is on: its sprints. */
  calendar?: true;
}
/** Who is looking: what they may do here, now. */
export interface Seat {
  /** A plan is open, which may be view only; items: it has some. */
  plan: boolean; items: boolean; edit: boolean; team: boolean; mouse: boolean;
  /** Is a module on for them? */
  module: (id: string) => boolean;
  /** Has its meeting a chat? */
  chat: (id: string) => boolean;
}
/** The meetings with a chat, the ones that show it at once first: Scrum poker and Retrospectives have one once a session
 * is open. */
const MEETINGS = ['standup', 'objectives', 'poker', 'retros'] as const;
/** The meeting to show the chat in, or none. Objectives are part of the Calendar. */
export const meetingFor = (s: Seat) => MEETINGS.find(m => s.module(m) && s.chat(m) && (m !== 'objectives' || s.module('calendar')));

const NO_PLAN = 'Open a plan first.';
/** Why someone can't get to a place, or '' when they can: what offers an entry and what its Show me does ask the same. */
export function whyNot(at: NewsPlace, s: Seat): string {
  if (at === 'meeting') return meetingFor(s) ? '' : 'No meeting with a chat is turned on for you.';
  if (!s.plan) return NO_PLAN;
  if (at === 'item') return s.items ? '' : 'This plan has nothing in it yet. Add a task, and it has a page.';
  return at !== 'roadmap' || s.module('roadmap') ? '' : 'The High-level roadmap is turned off for you.';
}

/** A picture of it, taken by tests/visual/pictures.ts from sample data into web/pictures. */
export interface Picture {
  name: string;
  /** What it shows, for someone who can't see it. */
  alt: string;
  /** It also plays, for this many seconds: only where the movement is the point. */
  moves?: number;
}

export interface Entry {
  /** Kept in people's progress: never change or reuse one. */
  id: string;
  /** welcome shows a new person round; update tells people what changed. */
  kind: 'welcome' | 'update';
  /** The day it came out, YYYY-MM-DD. */
  date: string;
  title: string;
  /** One or two plain sentences: what the reader can now do. */
  text: string;
  need: Need;
  place: NewsPlace;
  pictures: readonly Picture[];
}

/**
 * Every entry, oldest first. A person's start is a place in this list, so only ever add at the end: never move, insert or
 * remove one. A change that explains itself needs no entry.
 */
export const ENTRIES: readonly Entry[] = [
  { id: 'welcome', kind: 'welcome', date: '2026-12-27', title: 'Find your way around', place: 'map', need: {},
    text: 'A short tour of your plan: the Dependency map, adding a task, linking two tasks, dates, search and the keyboard shortcuts.',
    pictures: [{ name: 'map', alt: 'The Dependency map: tasks as boxes from left to right, with a line from each to what waits on it' }] },
  { id: 'gantt-links', kind: 'update', date: '2026-12-27', title: 'Drag to link on the Gantt', place: 'gantt', need: { edit: true, mouse: true },
    text: 'Point at a task\'s bar and drag the handle at its end onto a milestone: the milestone then waits for that task. An external item has a handle too.',
    pictures: [{ name: 'gantt-links', alt: 'The handle at the end of a task\'s bar is dragged onto Launch day, and a line joins them', moves: 6 }] },
  { id: 'grid-paste', kind: 'update', date: '2026-12-28', title: 'Edit many cells at once in the Grid', place: 'grid', need: { edit: true, mouse: true },
    text: 'Select a block of cells, then copy, paste or fill down, as in a spreadsheet. It works to and from Excel too.',
    pictures: [{ name: 'grid-paste', alt: 'One owner is copied in the Grid and pasted over the three tasks below', moves: 8 }] },
  { id: 'item-page', kind: 'update', date: '2026-12-28', title: 'A page for every item', place: 'item', need: {},
    text: 'Any task, feature or milestone opens as a page of its own, with its details, links and comments, and a small map of what it waits on and what waits on it.',
    pictures: [{ name: 'item-page', alt: 'A task\'s own page: its name, status and details, with people and dates at the side' },
      { name: 'item-map', alt: 'The small map on a task\'s page: what it waits on to its left, what waits on it to its right' }] },
  { id: 'backlog-sprints', kind: 'update', date: '2026-12-28', title: 'Plan sprints in the Backlog', place: 'backlog', need: { edit: true, team: true, calendar: true },
    text: 'The Backlog lists each sprint with its tasks and points. Drag a task into a sprint to plan it.',
    pictures: [{ name: 'backlog-sprints', alt: 'A task is dragged from Sprint 9 into Sprint 10', moves: 5 }] },
  { id: 'meeting-chat', kind: 'update', date: '2026-12-28', title: 'Chat in your meetings', place: 'meeting', need: { team: true },
    text: 'Scrum poker, Retrospectives, Standup and Objectives have a chat beside them, for everyone in the meeting. It goes when the meeting ends.',
    pictures: [{ name: 'meeting-chat', alt: 'Three people chatting beside the day\'s Standup' }] },
  { id: 'roadmap-export', kind: 'update', date: '2026-12-28', title: 'Send the roadmap as a picture', place: 'roadmap', need: {},
    text: 'Export on the High-level roadmap downloads it as a PNG or SVG picture, or prints it to paper or PDF.',
    pictures: [{ name: 'roadmap-export', alt: 'The High-level roadmap with its Export menu open: PNG, SVG, or print' }] },
];

/** Can someone in this seat get there, and do it? */
export const suits = (e: Pick<Entry, 'need' | 'place'>, s: Seat) => !whyNot(e.place, s) && (!e.need.edit || s.edit) && (!e.need.team || s.team) && (!e.need.mouse || s.mouse) && (!e.need.calendar || s.module('calendar'));

/** Which of the entries are new to someone: not read, and for an update, out since their first visit. A tour is only for
 * someone who came after What's new did (a start of 0 was here before it). None until their progress is known. */
export function unread(all: readonly Entry[], p: NewsSeen | null): Set<string> {
  const start = p?.start; if (!p || start === undefined || start === null) return new Set();
  return new Set(all.filter((e, i) => !p.seen.includes(e.id) && (e.kind === 'welcome' ? start > 0 : i >= start)).map(e => e.id));
}
