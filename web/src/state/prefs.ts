// Per-browser preferences, under the classic page's localStorage keys so they carry over (AGENTS.md: stored names keep
// "planner" on purpose). Every key the app reads or writes is listed here; add new ones here too.
import { cell } from './cell';

/** The signed-in person's id, from the server's first reply that names them; 0 without a sign-in. What is stored per person
 * is kept under it. */
export const person = cell(0);

/** A key per person and plan; without a sign-in there is no person in it, as before people had their own (#679). */
const of = (what: string, p: number, id: string) => `planner.${what}.${p ? p + '.' : ''}${id}`;

export const K = {
  user: 'planner.user', theme: 'planner.theme', lines: 'planner.lines', tags: 'planner.tags', edmore: 'planner.edmore', edsec: 'planner.edsec', itemsec: 'planner.itemsec', itemmap: 'planner.itemmap',
  /** '1': the Grid's Notes column shows every note in full, wrapped (#184). */
  gnotes: 'planner.gnotes',
  mapzoom: 'planner.mapzoom', last: 'planner.last', namehint: 'planner.namehint', demo: 'planner.demo',
  plansRail: 'planner.plansrail', relRail: 'planner.relrail', pagesRail: 'planner.pagesrail', teamRail: 'planner.teamrail',
  /** What a plain click on a task, milestone or external opens: 'panel' for the drawer, anything else quick edit. */
  clickOpens: 'planner.clickopens',
  /** '0': single-key shortcuts off (#256, WCAG 2.1.4); Ctrl/Cmd keys, Esc, Enter, Delete and the arrows stay. */
  keys: 'planner.keys',
  /** The Ideas page's view (#422): 'board' (now/next/later) or 'matrix' (value/effort); absent: the list. */
  ideasView: 'planner.ideasview',
  /** The retro lobby's view (#394): 'list'; absent: the grid of board widgets. */
  retroView: 'planner.retroview',
  /** The Portfolio page's saved set of plan ids (#379), JSON; absent: every plan. */
  portfolio: 'planner.portfolio',
  /** Per person: Quick find's recent picks and searches (JSON {picks, qs}). */
  recent: (p: number) => 'planner.recents.' + p,
  /** Sizes reset by Settings > Map > Reset sizes and zoom (the side panel widths drw and hpw too). */
  sizes: ['planner.lbw', 'planner.gnw', 'planner.stepw', 'planner.tlh', 'planner.mapzoom', 'planner.drw', 'planner.hpw', 'planner.bkw'],
  /** Per plan: the status filter, the map's Rows switch, and the dismissed sample note. */
  flt: (id: string) => 'planner.flt.' + id, rows: (id: string) => 'planner.rows.' + id, notex: (id: string) => 'planner.notex.' + id,
  /** Per plan: the Gantt's collapsed rows (JSON ids, #244). */
  gcol: (id: string) => 'planner.gcol.' + id,
  /** Per plan: the time of the last live sync pull this browser applied. */
  syncseen: (id: string) => 'planner.syncseen.' + id,
  /** Per plan (#666): what the last live sync pulls had to say, kept on show in Live sync; JSON {int, scope,
   * holds, desc, kept} (model/sync.ts SyncKept). */
  syncsay: (id: string) => 'planner.syncsay.' + id,
  /** Per person and plan (#187): my private Grid views (JSON) and the id of the Grid view I last used. */
  gviews: (p: number, id: string) => of('gviews', p, id), gview: (p: number, id: string) => of('gview', p, id),
  /** Per person and plan (#387): my private saved filters, JSON. */
  qf: (p: number, id: string) => of('qf', p, id),
  /** Per plan (#746): the team's sprint names by id (JSON), as this browser last saw them. */
  spn: (id: string) => 'planner.spn.' + id,
  /** Per plan (#335): the version compared with, JSON {vid, note, ts}; absent with comparing off. */
  base: (id: string) => 'planner.base.' + id,
  /** What's new (#988): what this browser has read without a sign-in, JSON {start, seen}; and per person (0 without a sign-in) the
   * day its corner card was put off. */
  news: 'planner.news', newsLater: (p: number) => 'planner.newslater.' + p,
  /** Per person here (#990): the step each tour was left at, JSON {id: step}. */
  newsAt: (p: number) => 'planner.newsat.' + p,
  /** Session only: the integrations admin token. */
  intAdmin: 'planner.intadmin',
  /** Session only, per person and plan (#635): the Status report being written, JSON {rag, summary, burn, rm, since}. */
  rptDraft: (p: number, id: string) => `planner.report.${p}.${id}`,
  /** Session only: the person whose unsaved plan edits were dropped as someone else signed in, until the page has said so. */
  dropped: 'planner.dropped',
  /** Per signed-in person (#191, #209): the Calendar tab, the people the Week and Month views hide (JSON ids) and what
   * they show (JSON {hol, pto, holiday, ooo}); the Week view's days ("7" or "5") and hours shown (JSON {from, to}). */
  oooView: (p: number) => 'planner.oooview.' + p, oooHide: (p: number) => 'planner.ooohide.' + p, oooShow: (p: number) => 'planner.oooshow.' + p,
  weekMode: (p: number) => 'planner.weekmode.' + p, weekHours: (p: number) => 'planner.weekhours.' + p,
  /** Per signed-in person (#567): the Time off tab's Days off by month, JSON {fed, unit} (federal holidays counted;
   * 'h' or 'd' shown large). */
  toMonths: (p: number) => 'planner.tomonths.' + p,
  /** Per signed-in person and team (#486): this browser's copy of their dashboard layout (the server keeps it, #517),
   * JSON {widgets: [{id, kind, plan, w, tall, …}], synced}; absent: the team's default pins. */
  dash: (p: number, team: number) => `planner.dashboard.${p}.${team}`,
  /** Per signed-in person (#863): '1' keeps the chat panel open beside a meeting. */
  chatOpen: (p: number) => 'planner.chat.' + p,
  /** Per signed-in person (#863): the emoji picked last, newest first. */
  emoji: (p: number) => 'planner.emoji.' + p,
  /** Session only, per signed-in person and meeting (#863): the id of the newest chat message seen. */
  chatRead: (p: number, room: string) => `planner.chatread.${p}.${room}`,
} as const;

export const LS = {
  get(k: string) { try { return localStorage.getItem(k) } catch { return null } },
  set(k: string, v: string) { try { localStorage.setItem(k, v) } catch { /* private mode or full: preferences just don't stick */ } },
  del(k: string) { try { localStorage.removeItem(k) } catch { /* as set */ } },
};
export const SS = {
  get(k: string) { try { return sessionStorage.getItem(k) || '' } catch { return '' } },
  set(k: string, v: string) { try { sessionStorage.setItem(k, v) } catch { /* as LS.set */ } },
  del(k: string) { try { sessionStorage.removeItem(k) } catch { /* as LS.set */ } },
};

// Recent picks and report drafts used to be kept without a person: nobody's now, so they go (#679).
LS.del('planner.recent');
try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('planner.rptdraft.')) SS.del(k) } catch { /* no storage */ }
// Private Grid views and saved filters kept without a person are the first person's to sign in here, all at once, so nobody
// loses theirs and nobody later sees them.
person.subscribe(() => {
  try {
    for (const k of Object.keys(localStorage)) {
      const m = /^planner\.(gviews|gview|qf)\.([^.]+)$/.exec(k); if (!m) continue;
      const mine = of(m[1]!, person.get(), m[2]!), v = LS.get(k);
      if (v !== null && LS.get(mine) === null) LS.set(mine, v);
      LS.del(k);
    }
  } catch { /* no storage */ }
});

export type Theme = 'system' | 'light' | 'dark';
/** System leaves data-theme off so CSS color-scheme follows the OS; the inline script in index.html applies it before paint. */
export function applyTheme(t: string | null): Theme {
  const v: Theme = t === 'light' || t === 'dark' ? t : 'system';
  const r = document.documentElement;
  if (v === 'system') delete r.dataset.theme; else r.dataset.theme = v;
  return v;
}
