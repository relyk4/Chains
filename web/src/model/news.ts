// What's new (#988, decision 279): one list of entries, tours for new people and updates for what changed, and the rules
// for who gets which. How far a person has got is state/news.ts; the card and the page are surfaces/News.tsx.
import type { NewsSeen } from '../../../shared/news';

/** Where a step happens (surfaces/newsGo.ts). */
export type NewsPlace = 'map' | 'grid' | 'gantt' | 'backlog' | 'item' | 'meeting' | 'roadmap';
/** What someone needs to do the thing. Left out: everyone gets it. */
export interface Need {
  /** May change the open plan; plan: has one open, which may be view only. */
  edit?: true; plan?: true;
  /** Is on a team. */
  team?: true;
  /** A mouse: a drag from something that shows on hover, or a key. Left out on a touch screen. */
  mouse?: true;
  /** A module that is on for them. */
  module?: 'calendar' | 'roadmap';
  /** A meeting with chat. */
  chat?: true;
}
/** Who is looking: what they may do here, now. */
export interface Seat { plan: boolean; edit: boolean; team: boolean; mouse: boolean; chat: boolean; module: (id: string) => boolean }

/** A picture of it, taken by tests/visual/pictures.ts from sample data into web/pictures. */
export interface Picture {
  name: string;
  /** What it shows, for someone who can't see it. */
  alt: string;
  /** It also plays, for this many seconds: only where the movement is the point. */
  moves?: number;
}

/** One stop of a tour: a place in the app, and the control there it points at. */
export interface Step {
  go: NewsPlace;
  /** A CSS selector for the control; the first one that shows. smoke-news.mjs fails when a step's is gone. */
  at: string;
  title: string;
  /** What to do there, in a sentence or two. */
  text: string;
  /** For this step alone, on top of what the entry needs. */
  need?: Need;
  /** Which of the entry's pictures shows it: one that moves is offered beside the control, a still only when the control isn't there. */
  pic?: number;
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
  pictures: readonly Picture[];
  /** Show me: at least one step anyone who gets the entry gets. */
  steps: readonly Step[];
}

/**
 * Every entry, oldest first. A person's start is a place in this list, so only ever add at the end: never move, insert or
 * remove one. A change that explains itself needs no entry.
 */
export const ENTRIES: readonly Entry[] = [
  { id: 'welcome', kind: 'welcome', date: '2026-12-27', title: 'Find your way around', need: { plan: true },
    text: 'A short tour of your plan: the Dependency map, adding a task, linking two tasks, dates, search and the keyboard shortcuts.',
    pictures: [{ name: 'map', alt: 'The Dependency map: tasks as boxes along the days, with lines from each to what waits on it' }],
    steps: [
      { go: 'map', at: '#tab-map', title: 'The Dependency map', pic: 0,
        text: 'Every task is a box, and a line runs from it to each one that waits for it. Read it left to right: what is on the left comes first.' },
      { go: 'map', at: '#add-btn', title: 'Add a task', need: { edit: true },
        text: 'Add puts a task, feature or milestone in the plan. Type its name and carry on: the rest can wait.' },
      { go: 'map', at: '#grid .b[data-id]', title: 'Link two tasks', need: { edit: true },
        text: 'Click a task to open it. Under Links, choose what it waits on, and the line is drawn for you.' },
      { go: 'gantt', at: '.tk[data-tdrag]', title: 'Set the dates', need: { edit: true },
        text: 'On the Gantt each bar is a task. Drag a bar to move it, or either end to change how long it takes.' },
      { go: 'map', at: '#srch-box', title: 'Find anything',
        text: 'Search finds plans, tasks and people, and does things too: type what you want to do.' },
      { go: 'map', at: '#srch-box', title: 'Faster with the keyboard', need: { mouse: true },
        text: 'Press ? on any page to see every keyboard shortcut. What\'s new, at the foot of the sidebar, has this tour again.' },
    ] },
  { id: 'gantt-links', kind: 'update', date: '2026-12-27', title: 'Drag to link on the Gantt', need: { edit: true, mouse: true },
    text: 'Point at a task\'s bar and drag the handle at its end onto a milestone: the milestone then waits for that task. An external item has a handle too.',
    pictures: [{ name: 'gantt-links', alt: 'The handle at the end of a task\'s bar is dragged onto Launch day, and a line joins them', moves: 5 }],
    steps: [
      { go: 'gantt', at: '.tk[data-tdrag]', title: 'Drag from the end of a bar', pic: 0,
        text: 'Point at a bar: a handle appears at its end. Drag it onto a milestone, and the milestone waits for that task.' },
    ] },
  { id: 'grid-paste', kind: 'update', date: '2026-12-28', title: 'Edit many cells at once in the Grid', need: { edit: true, mouse: true },
    text: 'Select a block of cells, then copy, paste or fill down, as in a spreadsheet. It works to and from Excel too.',
    pictures: [{ name: 'grid-paste', alt: 'One owner is copied in the Grid and pasted over the three tasks below', moves: 7 }],
    steps: [
      { go: 'grid', at: '#gridv td.ed[data-k=owner]', title: 'Select, copy, paste', pic: 0,
        text: 'Click a cell, then Shift and click another for a block. Copy it, click where it should go, and paste.' },
      { go: 'grid', at: '#gridv td.ed[data-k=owner]', title: 'Fill down',
        text: 'Select a cell and the ones below it, then press Ctrl+D (Cmd+D on a Mac) to repeat the top one in all of them.' },
    ] },
  { id: 'item-page', kind: 'update', date: '2026-12-28', title: 'A page for every item', need: { plan: true },
    text: 'Any task, feature or milestone opens as a page of its own, with its details, links and comments, and a small map of what it waits on and what waits on it.',
    pictures: [{ name: 'item-page', alt: 'A task\'s own page: its name, status and details, with people and dates at the side' },
      { name: 'item-map', alt: 'The small map on a task\'s page: what it waits on to its left, what waits on it to its right' }],
    steps: [
      { go: 'item', at: '#itp-h', title: 'The item\'s own page', pic: 0,
        text: 'Everything about it in one place, at an address you can send. Click a name in the details to change it.' },
      { go: 'item', at: '[data-isec=map]', title: 'What it waits on', pic: 1,
        text: 'This small map shows what comes before it and after it. Whole chain draws everything that leads here.' },
    ] },
  { id: 'backlog-sprints', kind: 'update', date: '2026-12-28', title: 'Plan sprints in the Backlog', need: { edit: true, team: true, module: 'calendar' },
    text: 'The Backlog lists each sprint with its tasks and points. Drag a task into a sprint to plan it.',
    pictures: [{ name: 'backlog-sprints', alt: 'A task is dragged from Sprint 9 into Sprint 10', moves: 5 }],
    steps: [
      { go: 'backlog', at: '#bk-sp-new', title: 'Start with a sprint', pic: 0,
        text: 'Create sprint adds one for the team. Then drag tasks into it from the Backlog below; the points add up as you go.' },
    ] },
  { id: 'meeting-chat', kind: 'update', date: '2026-12-28', title: 'Chat in your meetings', need: { team: true, chat: true },
    text: 'Scrum poker, Retrospectives, Standup and Objectives have a chat beside them, for everyone in the meeting. It goes when the meeting ends.',
    pictures: [{ name: 'meeting-chat', alt: 'Three people chatting beside the day\'s Standup' }],
    steps: [
      { go: 'meeting', at: '#chat-btn', title: 'Open the chat', pic: 0,
        text: 'Everyone in the meeting sees it, and it is gone when the meeting ends.' },
    ] },
  { id: 'roadmap-export', kind: 'update', date: '2026-12-28', title: 'Send the roadmap as a picture', need: { plan: true, module: 'roadmap' },
    text: 'Export on the High-level roadmap downloads it as a PNG or SVG picture, or prints it to paper or PDF.',
    pictures: [{ name: 'roadmap-export', alt: 'The High-level roadmap with its Export menu open: PNG, SVG, or print' }],
    steps: [
      { go: 'roadmap', at: '#rm-exp-btn', title: 'Export', pic: 0,
        text: 'Choose PNG or SVG for a picture, or Print for paper or a PDF. It comes out as the roadmap looks now.' },
    ] },
];

/** Can someone in this seat do what the entry or step needs? */
export const suits = (n: Need, s: Seat) => (!n.edit || s.edit) && (!n.plan || s.plan) && (!n.team || s.team) && (!n.mouse || s.mouse) && (!n.chat || s.chat) && (!n.module || s.module(n.module));

/** Which of the entries are new to someone: not read, and for an update, out since their first visit. A tour is only for
 * someone who came after What's new did (a start of 0 was here before it). None until their progress is known. */
export function unread(all: readonly Entry[], p: NewsSeen | null): Set<string> {
  const start = p?.start; if (!p || start === undefined || start === null) return new Set();
  return new Set(all.filter((e, i) => !p.seen.includes(e.id) && (e.kind === 'welcome' ? start > 0 : i >= start)).map(e => e.id));
}
