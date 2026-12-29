// What's new (#988, decision 279): one list of entries, tours for new people and updates for what changed, and the rules
// for who gets which. How far a person has got is state/news.ts; the card and the page are surfaces/News.tsx.
import type { NewsSeen } from '../../../shared/news';

/** Where a step happens (surfaces/newsGo.ts). */
export type NewsPlace = 'map' | 'grid' | 'gantt' | 'backlog' | 'item' | 'meeting' | 'roadmap';
/** What someone needs to do the thing, on top of a way to its place. Left out: everyone who can get there has it. */
export interface Need {
  /** May change the open plan. */
  edit?: true;
  /** The open plan has something in it. */
  items?: true;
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

/** One stop of a tour: a place in the app, and the control there it points at. */
export interface Step {
  /** Kept as the place to carry on from, so one of its own within the entry. */
  id: string;
  go: NewsPlace;
  /** A CSS selector for the control; the first one that shows. smoke-news.mjs fails when a step's is gone. */
  at: string;
  title: string;
  /** What to do there, in a sentence or two. */
  text: string;
  /** The box goes over the control, where it would cover what the step is about. */
  above?: true;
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
  /** What Show me goes through. */
  steps: readonly Step[];
}

/**
 * Every entry, oldest first. A person's start is a place in this list, so only ever add at the end: never move, insert or
 * remove one. A change that explains itself needs no entry.
 */
export const ENTRIES: readonly Entry[] = [
  { id: 'welcome', kind: 'welcome', date: '2026-12-27', title: 'Find your way around', need: {},
    text: 'A short tour of your plan: the Dependency map, adding a task, linking two tasks, dates, search and the keyboard shortcuts.',
    pictures: [{ name: 'map', alt: 'The Dependency map: tasks as boxes from left to right, with a line from each to what waits on it' }],
    steps: [
      { id: 'map', go: 'map', at: '#tab-map', title: 'The Dependency map', pic: 0,
        text: 'Every task is a box, and a line runs from it to each one that waits for it. Read it left to right: what is on the left comes first.' },
      { id: 'add', go: 'map', at: '#add-btn', title: 'Add a task', need: { edit: true },
        text: 'Add puts a task, feature or milestone in the plan. Type its name and carry on: the rest can wait.' },
      { id: 'link', go: 'map', at: '#grid .b[data-id]', title: 'Link two tasks', need: { edit: true, items: true },
        text: 'Click a task to open it. Under Links, choose what it waits on, and the line is drawn for you.' },
      { id: 'dates', go: 'gantt', at: '.tk[data-tdrag]', title: 'Set the dates', need: { edit: true, items: true },
        text: 'On the Gantt each bar is a task. Drag a bar to move it, or either end to change how long it takes.' },
      { id: 'search', go: 'map', at: '#rail-srch, #srch-box', title: 'Find anything',
        text: 'Search finds plans, tasks and people, and does things too: type what you want to do.' },
      { id: 'keys', go: 'map', at: '#srch-box', title: 'Faster with the keyboard', need: { mouse: true },
        text: 'Press ? on any page to see every keyboard shortcut. What\'s new, at the foot of the sidebar, has this tour again.' },
    ] },
  { id: 'gantt-links', kind: 'update', date: '2026-12-27', title: 'Drag to link on the Gantt', need: { edit: true, items: true, mouse: true },
    text: 'Point at a task\'s bar and drag the handle at its end onto a milestone: the milestone then waits for that task. An external item has a handle too.',
    pictures: [{ name: 'gantt-links', alt: 'The handle at the end of a task\'s bar is dragged onto Launch day, and a line joins them', moves: 6 }],
    steps: [
      { id: 'drag', go: 'gantt', at: '.tk[data-tdrag]', title: 'Drag from the end of a bar', pic: 0,
        text: 'Point at a bar: a handle appears at its end. Drag it onto a milestone, and the milestone waits for that task.' },
    ] },
  { id: 'grid-paste', kind: 'update', date: '2026-12-28', title: 'Edit many cells at once in the Grid', need: { edit: true, items: true, mouse: true },
    text: 'Select a block of cells, then copy, paste or fill down, as in a spreadsheet. It works to and from Excel too.',
    pictures: [{ name: 'grid-paste', alt: 'One owner is copied in the Grid and pasted over the three tasks below', moves: 8 }],
    steps: [
      { id: 'paste', go: 'grid', at: '#gridv td.ed[data-k=owner]', title: 'Select, copy, paste', pic: 0,
        text: 'Click a cell, then Shift and click another for a block. Copy it, click where it should go, and paste.' },
      { id: 'fill', go: 'grid', at: '#gridv td.ed[data-k=owner]', title: 'Fill down',
        text: 'Select a cell and the ones below it, then press Ctrl+D (Cmd+D on a Mac) to repeat the top one in all of them.' },
    ] },
  { id: 'item-page', kind: 'update', date: '2026-12-28', title: 'A page for every item', need: {},
    text: 'Any task, feature or milestone opens as a page of its own, with its details, links and comments, and a small map of what it waits on and what waits on it.',
    pictures: [{ name: 'item-page', alt: 'A task\'s own page: its name, status and details, with people and dates at the side' },
      { name: 'item-map', alt: 'The small map on a task\'s page: what it waits on to its left, what waits on it to its right' }],
    steps: [
      { id: 'page', go: 'item', at: '#itp-h', title: 'The item\'s own page', pic: 0,
        text: 'Everything about it in one place, at an address you can send. Click a name in the details to change it.' },
      { id: 'chain', go: 'item', at: '[data-isec=map] h3 button', title: 'What it waits on', pic: 1, above: true,
        text: 'This small map shows what comes before it and after it. Whole chain draws everything that leads here.' },
    ] },
  { id: 'backlog-sprints', kind: 'update', date: '2026-12-28', title: 'Plan sprints in the Backlog', need: { edit: true, team: true, calendar: true },
    text: 'The Backlog lists each sprint with its tasks and points. Drag a task into a sprint to plan it.',
    pictures: [{ name: 'backlog-sprints', alt: 'A task is dragged from Sprint 9 into Sprint 10', moves: 5 }],
    steps: [
      { id: 'sprint', go: 'backlog', at: '#bk-sp-new', title: 'Start with a sprint', pic: 0,
        text: 'Create sprint adds one for the plan\'s team. Then drag tasks into it from the Backlog below; the points add up as you go.' },
    ] },
  { id: 'meeting-chat', kind: 'update', date: '2026-12-28', title: 'Chat in your meetings', need: { team: true },
    text: 'Scrum poker, Retrospectives, Standup and Objectives have a chat beside them, for everyone in the meeting. It goes when the meeting ends.',
    pictures: [{ name: 'meeting-chat', alt: 'Three people chatting beside the day\'s Standup' }],
    steps: [
      { id: 'chat', go: 'meeting', at: '#chat-btn', title: 'Open the chat', pic: 0,
        text: 'Everyone in the meeting sees it, and it is gone when the meeting ends.' },
    ] },
  { id: 'roadmap-export', kind: 'update', date: '2026-12-28', title: 'Send the roadmap as a picture', need: {},
    text: 'Export on the High-level roadmap downloads it as a PNG or SVG picture, or prints it to paper or PDF.',
    pictures: [{ name: 'roadmap-export', alt: 'The High-level roadmap with its Export menu open: PNG, SVG, or print' }],
    steps: [
      { id: 'export', go: 'roadmap', at: '#rm-exp-btn', title: 'Export', pic: 0,
        text: 'Choose PNG or SVG for a picture, or Print for paper or a PDF. It comes out as the roadmap looks now, once there is something on it.' },
    ] },
  { id: 'search-actions', kind: 'update', date: '2026-12-28', title: 'Change things from search', need: { edit: true, items: true },
    text: 'Find an item in search, then change its status, owner or sprint, or add a link, without opening it. Search goes to every page and setting too.',
    pictures: [{ name: 'search-actions', alt: 'Search showing what can be done to one task: open it, change its status, owner or sprint, add a link, delete it' }],
    steps: [
      { id: 'change', go: 'map', at: '#srch-box', title: 'Find it, then change it', pic: 0,
        text: 'Open search and type part of a task\'s name. With it marked, press Ctrl+K (Cmd+K on a Mac) or choose Actions, and pick what to do.' },
    ] },
  { id: 'undo-stays', kind: 'update', date: '2026-12-28', title: 'Undo stays until its time is up', need: { edit: true, items: true },
    text: 'Delete something, and the message with Undo no longer goes when the next one comes. Its time stands still while you point at it.',
    pictures: [{ name: 'undo-stays', alt: 'Two messages at the foot of the roadmap, one for each thing deleted, and each with its own Undo' }],
    steps: [
      { id: 'undo', go: 'map', at: '#undo', title: 'Two ways back', pic: 0,
        text: 'Undo in a message at the bottom takes back what it says; F8 goes to the newest one. When it has gone, this button goes back one edit at a time.' },
    ] },
  { id: 'sidebar-search', kind: 'update', date: '2026-12-29', title: 'Search from the sidebar', need: {},
    text: 'Search is now a button at the top of the sidebar, on every page. It finds your plans too, archived ones as well.',
    pictures: [{ name: 'sidebar-search', alt: 'The Search button at the top of the sidebar, under New plan, Import and Export' }],
    steps: [
      { id: 'search', go: 'map', at: '#rail-srch, #srch-box', title: 'Search', pic: 0,
        text: 'Press it and type part of a name: a task, a person or another plan. It opens the same search as Ctrl+K (Cmd+K on a Mac).' },
    ] },
  { id: 'plan-tabs', kind: 'update', date: '2026-12-29', title: 'Logs, report and roadmap are tabs of the plan', need: {},
    text: 'The Decision log, Risks & issues, Status report and High-level roadmap moved from the sidebar to the plan\'s row of tabs. Downloads moved too: Export is beside Import in the sidebar.',
    pictures: [{ name: 'plan-tabs', alt: 'The plan\'s tabs with More open: Decision log, Risks & issues, Status report and High-level roadmap are in it' }],
    steps: [
      { id: 'tab', go: 'roadmap', at: '#tab-roadmap', title: 'A tab like the others', pic: 0,
        text: 'The roadmap, the logs and the report are at the end of this row. Tabs that don\'t fit are under More.' },
    ] },
  { id: 'page-links', kind: 'update', date: '2026-12-29', title: 'Back, bookmarks and links to any page', need: {},
    text: 'Your browser\'s Back and Forward go through the pages you looked at, and Reload keeps your place. Bookmark a page, or copy its address for someone who can open the plan.',
    pictures: [{ name: 'page-links', alt: 'A browser\'s Back button and address bar over the plan\'s Decision log, with the address of that page in it' }],
    steps: [
      { id: 'address', go: 'grid', at: '#tab-grid', title: 'This page has an address', pic: 0,
        text: 'It is in your browser\'s address bar now: copy it to send someone here. Then press Back to go to where you were.' },
    ] },
  { id: 'dark-mode', kind: 'update', date: '2026-12-29', title: 'Dark mode is easier to read', need: {},
    text: 'In dark mode, words stand out more and the lines round them less. In both themes, small text is larger and fewer things are bold.',
    pictures: [{ name: 'dark-mode', alt: 'A plan\'s Backlog in dark mode: two sprints with their dates and points' }],
    steps: [
      { id: 'theme', go: 'map', at: '#acct-btn, #rail-tg', title: 'Choose your theme', pic: 0,
        text: 'Press your name at the foot of the sidebar and pick Light, Dark or System, which follows your computer.' },
    ] },
];

const can = (n: Need, s: Seat) => (!n.edit || s.edit) && (!n.items || s.items) && (!n.team || s.team) && (!n.mouse || s.mouse) && (!n.calendar || s.module('calendar'));
/** The steps of an entry that someone in this seat can get to and do. With none, the entry isn't for them. */
export const stepsFor = (e: Entry, s: Seat): Step[] => can(e.need, s) ? e.steps.filter(x => !whyNot(x.go, s) && can(x.need ?? {}, s)) : [];

/** Which of the entries are new to someone: not read, and for an update, out since their first visit. A tour is only for
 * someone who came after What's new did (a start of 0 was here before it). None until their progress is known. */
export function unread(all: readonly Entry[], p: NewsSeen | null): Set<string> {
  const start = p?.start; if (!p || start === undefined || start === null) return new Set();
  return new Set(all.filter((e, i) => !p.seen.includes(e.id) && (e.kind === 'welcome' ? start > 0 : i >= start)).map(e => e.id));
}
