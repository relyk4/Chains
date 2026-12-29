// Visual check: screenshots the same scripted states from a reference page (--old, for example the last classic release
// or a previous build) and this one (--new), and writes a pixel diff per state, plus a summary table. Dev-only.
//   <reference server> --port 8730 --data <empty temp folder> &
//   bun run server/main.ts --port 8731 --data <another empty temp folder> &
//   <reference server> --port 8732 --data <empty temp folder> --demo-users &
//   bun run server/main.ts --port 8733 --data <another empty temp folder> --demo-users &
//   cd web && bun run shoot [-- --old http://127.0.0.1:8730/ --new http://127.0.0.1:8731/ --only shell,settings-gen --admin-token <the servers'>]
// settings-int-unlocked needs the first two servers started with --integrations and one admin token (or
// PLANNER_INTEGRATIONS_ADMIN_TOKEN). The team states (the Calendar's tabs, Scrum poker) run against the --demo-users pair,
// --old-team and --new-team (8732 and 8733); pass --old-team '' to leave them out.
// Each plan state starts on a fresh copy of the sample plan, made through the API and deleted after, so a state that
// switches the view or adds items (view state is saved with the plan) never changes what the next one sees.
// Output: web/.shots/<state>-<theme>-<width>-{old,new,diff}.png and web/.shots/summary.md.
//
// Browser: headless Chromium through playwright-core (a web/ dev dependency that downloads no browser), using
// /usr/bin/chromium or $CHROMIUM. The omp browser is WebKit-only and can't run from a script; plain Chromium flags keep
// fonts and text rendering the same between the two pages, which is what matters here.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type * as PW from 'playwright-core';
import type { Browser, Page } from 'playwright-core';

const ROOT = join(import.meta.dir, '..', '..');
const { chromium } = createRequire(join(ROOT, 'web', 'package.json'))('playwright-core') as typeof PW;
const { values: o } = parseArgs({ options: { old: { type: 'string', default: 'http://127.0.0.1:8730/' }, new: { type: 'string', default: 'http://127.0.0.1:8731/' }, 'old-team': { type: 'string', default: 'http://127.0.0.1:8732/' }, 'new-team': { type: 'string', default: 'http://127.0.0.1:8733/' }, out: { type: 'string', default: join(ROOT, 'web', '.shots') }, only: { type: 'string', default: '' }, threshold: { type: 'string', default: '0.1' }, 'admin-token': { type: 'string', default: process.env.PLANNER_INTEGRATIONS_ADMIN_TOKEN || '' } } });

/** One API call; a failure stops the run with its status and text. `who` signs in as a demo person (--demo-users). */
async function api<T>(url: string, path: string, method = 'GET', body?: unknown, who?: string): Promise<T> {
  const r = await fetch(url + 'api/' + path, { method, headers: { 'Content-Type': 'application/json', 'X-User': 'Visual Test', ...(who ? { 'X-Demo-User': who } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${url}api/${path}: ${r.status} ${await r.text()}`);
  return await r.json() as T;
}
type Ctx = { url: string; init: Record<string, string>; hash: string; undo: (() => Promise<unknown>)[] };
/** Sets a state up on one server before its page loads (localStorage to add in `init`, the page's `hash`). Each thing
 * it makes registers its cleanup in `undo` as soon as it exists, so a prep that fails partway still cleans up. */
type Prep = (c: Ctx) => Promise<void>;
/** The full sample plan on a server, as `who` (a demo person) or as no one: its id. A build before #770 and #836 made
 * it on the first page load. Later ones open a starter plan (#836) or none (#770), so there it is made on purpose, from
 * Settings > Plans and storage, and the starter plan is archived and deleted: both pages then start from the same list. */
async function fullSample(url: string, who?: string): Promise<string> {
  const live = async () => (await api<{ id: string; name: string; archived?: boolean }[]>(url, 'plans', 'GET', undefined, who)).filter(p => !p.archived);
  const has = async () => (await live()).some(p => p.name === 'Sample plan');
  if (!await has()) {
    const ctx = await b.newContext();
    try {
      if (who) await ctx.addInitScript(w => localStorage.setItem('planner.demo', w), who);
      const p = await ctx.newPage();
      // The sample's dates count from the page's today, so it is made on the day the states are shot on: made on the real
      // day, it has nothing late then.
      await p.clock.setFixedTime(NOW);
      await p.goto(url); await p.waitForSelector('#noplans, #tal .ptx');
      if (!await has()) { await p.click('#app-set'); await p.click('#ap-sample'); await p.waitForFunction(() => document.querySelector<HTMLInputElement>('#ttl')?.value === 'Sample plan') }
    } finally { await ctx.close() }
  }
  const all = await live();
  for (const x of all) if (/starter plan$/i.test(x.name)) { await api(url, 'plans/' + x.id, 'PATCH', { archived: true }, who); await api(url, 'plans/' + x.id, 'DELETE', undefined, who) }
  return all.find(p => p.name === 'Sample plan')!.id;
}
// The sample plan of each server without a sign-in, archived once so only the fresh copies show in the sidebar.
const samples = new Map<string, Promise<{ name: string; data: unknown }>>();
const sample = (url: string) => samples.get(url) ?? (samples.set(url, (async () => {
  const id = await fullSample(url), p = await api<{ name: string; data: unknown }>(url, 'plans/' + id);
  await api(url, 'plans/' + id, 'PATCH', { archived: true });
  return { name: p.name, data: p.data };
})()), samples.get(url)!);
const freshPlan: Prep = async c => {
  const s = await sample(c.url), { id } = await api<{ id: string }>(c.url, 'plans', 'POST', s);
  c.undo.push(async () => { await api(c.url, 'plans/' + id, 'PATCH', { archived: true }); await api(c.url, 'plans/' + id, 'DELETE') });
  c.init['planner.last'] = id;
};
const MO = 'mo@demo.example', PAT = 'pat@demo.example', SAM = 'sam@demo.example';
// Each --demo-users server gets its sample plan once, as Mo: the team states open on it.
const teamSamples = new Map<string, Promise<string>>();
const teamSample = (url: string) => teamSamples.get(url) ?? (teamSamples.set(url, fullSample(url, MO)), teamSamples.get(url)!);
/** A Scrum poker session Pat started with three stories, Pat and Sam voted on the first; Mo (the page) joins it. */
const poker = (revealed: boolean): Prep => async c => {
  const { id } = await api<{ id: string }>(c.url, 'poker', 'POST', { name: 'Sprint 12 estimates' }, PAT), u = 'poker/' + id;
  c.undo.push(() => api(c.url, u + '/end', 'POST', {}, PAT));
  await api(c.url, u + '/stories', 'POST', { stories: [{ title: 'Sign-in page', desc: 'Email and password, with a reset link.' }, { title: 'Export the plan to CSV', desc: '' }, { title: 'Audit log', desc: '' }] }, PAT);
  await api(c.url, u + '/join', 'POST', {}, SAM);
  const { current: story } = await api<{ current: string }>(c.url, u, 'GET', undefined, PAT);
  await api(c.url, u + '/vote', 'POST', { card: '5', story }, PAT); await api(c.url, u + '/vote', 'POST', { card: '8', story }, SAM);
  if (revealed) await api(c.url, u + '/reveal', 'POST', { story }, PAT);
  c.hash = '#poker=' + id;
};
/** Signed in as Pat, the team's PM. */
/** Three chat messages (one each, under the send limit when states follow each other) in the meeting `prep` opened; `room` names it. */
const chatty = (prep: Prep, room: (c: Ctx) => string): Prep => async c => {
  await prep(c);
  for (const [who, text] of [[PAT, 'Morning all. Notes for the first one: https://example.com/wiki/extract'], [SAM, 'Is the validation part of it?'], [MO, 'No, that is the next story.\nThis one only loads the feed.']] as const) await api(c.url, 'chat/' + room(c), 'POST', { text }, who);
};
const openChat = async (p: Page) => { await p.click('#chat-btn'); await p.waitForSelector('.chat-m'); await p.waitForTimeout(300) };
const asPat: Prep = c => { c.init['planner.demo'] = PAT; return Promise.resolve() };
/** Pat on the team's sample plan, put in the team while the state runs, so its Backlog has the Calendar's sprints. */
const teamPlan: Prep = async c => {
  const id = await teamSample(c.url), team = (await api<{ login: string; team_id: number | null }[]>(c.url, 'people', 'GET', undefined, PAT)).find(p => p.login === PAT)!.team_id;
  await api(c.url, 'plans/' + id, 'PATCH', { team }, PAT);
  c.undo.push(() => api(c.url, 'plans/' + id, 'PATCH', { team: null }, PAT));
  c.init['planner.demo'] = PAT; c.init['planner.last'] = id;
};
/** teamPlan with the team's sprints started and closed by hand (#745), its current one as is, past its end, or closed.
 * A server from before #745 has no such state: it shows the plan as teamPlan leaves it. */
const byHand = (how: 'active' | 'past' | 'closed'): Prep => async c => {
  await teamPlan(c);
  type S = { id: number; state?: string; start: string; end: string };
  const l = await api<{ by_hand?: boolean; sprints: S[] }>(c.url, 'sprints', 'GET', undefined, PAT), s = l.sprints.find(x => x.state === 'active');
  if (l.by_hand === undefined || !s) return;
  const act = (path: string, m: string, b: unknown) => api(c.url, 'sprints/' + path, m, b, PAT);
  await act('mode', 'PUT', { by_hand: true });
  c.undo.push(async () => { if (how === 'closed') await act(s.id + '/reopen', 'POST', {}); await act(String(s.id), 'PATCH', { start: s.start, end: s.end }); await act('mode', 'PUT', { by_hand: false }) });
  if (how === 'past') { const y = new Date(Date.now() - 864e5).toLocaleDateString('en-CA'); await act(String(s.id), 'PATCH', { end: y > s.start ? y : s.start }) }
  if (how === 'closed') await act(s.id + '/close', 'POST', {});
};
const openPeople = async (p: Page) => { await p.evaluate(() => { location.hash = '#settings/people' }); await p.waitForSelector('#pt-tab-teams') };
const openTeam = async (p: Page) => { await openPeople(p); await press('#pt-tab-teams')(p); await press('#pt-teams [data-team] .pt-mo')(p); await p.waitForSelector('#pt-mem-list') };

/** The retro lobby (#394): Sam's open 4Ls board with cards, a finished default board and one for anyone signed in. */
const retros: Prep = async c => {
  const mk = async (body: unknown, who: string, cards: [string, string][], finish: boolean) => {
    const { id } = await api<{ id: string }>(c.url, 'retros', 'POST', body, who);
    c.undo.push(async () => { if (!finish) await api(c.url, `retros/${id}/finish`, 'POST', {}, who); await api(c.url, 'retros/' + id, 'DELETE', {}, who) });
    for (const [col, text] of cards) await api(c.url, `retros/${id}/cards`, 'POST', { col, text }, who);
    if (finish) await api(c.url, `retros/${id}/finish`, 'POST', {}, who);
  };
  await mk({ name: 'Sprint 11 retro' }, MO, [['well', 'Fast reviews'], ['well', 'Pairing'], ['improve', 'Flaky tests'], ['actions', 'Fix CI']], true);
  await mk({ name: 'Sprint 12 retro', template: '4ls' }, SAM, [['liked', 'Demo day'], ['liked', 'New board'], ['learned', 'Bun'], ['lacked', 'Specs'], ['longed', 'Quiet time']], false);
  await mk({ name: 'Release review', team_id: null }, PAT, [], false);
};
// Standup and Ideas (#505's reference modules for the shared parts): Sam has checked in today, with a blocker; two ideas.
const standup: Prep = async c => {
  const { today } = await api<{ today: string }>(c.url, 'standups', 'GET', undefined, SAM);
  await api(c.url, 'standups/' + today, 'PUT', { yesterday: 'Wired the import preview.', today: 'Soak test on staging.', mood: 4, blockers: [{ text: 'Waiting on staging access' }] }, SAM);
  c.undo.push(() => api(c.url, 'standups/' + today, 'DELETE', {}, SAM));
};
const ideaList: Prep = async c => {
  for (const [title, who] of [['Dark mode for reports', PAT], ['Export the board to CSV', SAM]] as const) {
    const { id } = await api<{ id: string }>(c.url, 'ideas', 'POST', { title, description: 'Asked for at the sprint review.', asked_by: '', team_id: null }, who);
    c.undo.push(() => api(c.url, 'ideas/' + id, 'DELETE', {}, who));
  }
};

/** A state: steps run on a page that has its plan open. Both pages share ids, so one script drives both. `team` states
 * run signed in as Mo on the --demo-users servers; `prep` (by default a fresh copy of the sample plan) runs first. */
interface State { name: string; run?: (p: Page) => Promise<void>; team?: boolean; prep?: Prep }
const settings = (k: string): State => ({ name: 'settings-' + k, run: async p => { await p.evaluate(s => { location.hash = '#settings/' + s }, k); await p.waitForSelector('#ap-' + k); if (k === 'int') await p.waitForSelector('#ap-intb .icard, #ap-intb .ilock'); await p.waitForTimeout(150) } });
const press = (sel: string) => async (p: Page) => { await p.evaluate(s => (document.querySelector(s) as HTMLElement).click(), sel); await p.waitForTimeout(150) };
/** Shows a view: its tab, or on a narrow page where the tab sits in the toolbar's More menu (#514), that menu's item. */
const view = (v: string) => async (p: Page) => { if (!await p.$('#tab-' + v)) { await press('#tab-more-btn')(p); await p.waitForSelector(`#tab-more [data-view=${v}]`) } await press(`#tab-${v}, #tab-more [data-view=${v}]`)(p) };
/** Opens an item's page (#754) by its code, at its own address. */
const itemPage = async (p: Page, code: string) => {
  await p.evaluate(c => { const r = [...document.querySelectorAll<HTMLElement>('#grid .lr[data-id]')].find(r => r.querySelector('.cd')?.textContent === c)!; location.hash = `#item/${localStorage.getItem('planner.last')}/${r.dataset.id}` }, code);
  await p.waitForSelector('#itemp #f-name'); await p.waitForTimeout(300);
};
const svgClick = (sel: string) => async (p: Page) => { await p.evaluate(s => document.querySelector(s)!.dispatchEvent(new MouseEvent('click', { bubbles: true })), sel); await p.waitForTimeout(150) };
/** A popover from the toolbar or app bar, opened by a click like the user's (it sits in view at both widths). */
const menu = (name: string, btn: string, pop: string): State => ({ name, run: async p => { await p.click(btn); await p.waitForSelector(pop); await p.waitForTimeout(150) } });
/** A View menu item, then the menu closed. */
function menu2(name: string, item: string): State { return { name, run: async p => { await p.click('#vw-btn'); await p.waitForSelector(item); await p.click(item); await p.waitForTimeout(100); if (await p.$('#vwl')) { await p.keyboard.press('Escape'); await p.waitForTimeout(150) } } } }
/** The editor drawer: Add > kind opens the new item's editor on both pages; then optional steps inside it. */
const add = (k: string) => async (p: Page) => { await press('#add-btn')(p); await press(`[data-add="${k}"]`)(p); await p.waitForSelector('#dr.open') };
const secs = async (p: Page) => { await p.evaluate(() => document.querySelectorAll<HTMLElement>('#dr details[data-sec] > summary').forEach(s => s.click())); await p.waitForTimeout(150) };
const linked = async (p: Page) => { await press('#f-pick')(p); await press('#pick [data-dep]')(p); await press('#pick [data-dep]:not(:checked):not([aria-checked=true])')(p) };
const ed = (name: string, ...steps: ((p: Page) => Promise<void>)[]): State => ({ name, run: async p => { for (const s of steps) await s(p); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(150) } });
const STATES: State[] = [
  { name: 'shell' },
  { name: 'rail', run: press('#rail-tg') },
  menu('menu-more', '#more-btn', '#more'), menu('menu-view', '#vw-btn', '#vwl'), menu('menu-add', '#add-btn', '#add'), menu('menu-filter', '#flt-btn', '#flt'),
  // View holds the options of the tab that shows (#1085), and on the Grid its Filter is in the toolbar. On a build from
  // before that, where View is off on a tab or the Grid's Filter is on its own line, the tab shows with no menu open.
  ...['grid', 'gantt', 'rel', 'board', 'backlog', 'story', 'metrics'].map((v): State => ({ name: 'menu-view-' + v, run: async p => { await view(v)(p); if (await p.$('#vw-btn:not([disabled])')) { await p.click('#vw-btn'); await p.waitForSelector('#vwl') } await p.waitForTimeout(150) } })),
  { name: 'menu-filter-grid', run: async p => { await view('grid')(p); if (await p.$('.tools #gvf-btn')) { await p.click('#gvf-btn'); await p.waitForSelector('#gvf') } await p.waitForTimeout(150) } },
  // The sidebar's own menus: under 900px the sidebar is a drawer, opened first.
  ...([['menu-export', '#export-btn', '#export'], ['menu-account', '#acct-btn', '#acct']] as const).map(([name, btn, pop]): State =>
    ({ name, run: async p => { if ((p.viewportSize()?.width || 0) < 900) await press('#rail-tg')(p); await p.click(btn); await p.waitForSelector(pop); await p.waitForTimeout(150) } })),
  settings('gen'), settings('map'), settings('plans'), settings('int'),
  // The map (#board). Selecting and focusing aren't saved; map-collapsed saves the collapse, so it runs last.
  // Ctrl+click opens the drawer on this build and the earlier ones alike (a plain click opens quick edit since decision 53).
  { name: 'map-sel', run: async p => { await p.evaluate(() => ([...document.querySelectorAll('#grid .b')].find(b => b.querySelector('.cd')?.textContent === '2.1.3') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))); await p.waitForTimeout(250) } },
  { name: 'quick-edit', run: async p => { await p.evaluate(() => ([...document.querySelectorAll('#grid .b')].find(b => b.querySelector('.cd')?.textContent === '2.1.3') as HTMLElement).click()); await p.waitForTimeout(250) } },
  { name: 'quick-edit-ms', run: async p => { await p.evaluate(() => document.querySelector<HTMLElement>('#grid .mk')!.click()); await p.waitForTimeout(250) } },
  { name: 'quick-edit-gantt', run: async p => { await view('gantt')(p); await p.evaluate(() => document.querySelector<HTMLElement>('#ganttv .tk[data-id]')!.click()); await p.waitForTimeout(250) } },
  { name: 'quick-edit-grid', run: async p => { await view('grid')(p); await p.evaluate(() => document.querySelector<HTMLElement>('#gridv tr.task .rn')!.click()); await p.waitForTimeout(250) } },
  ...['blocked', 'late', 'risk'].map(k => ({ name: 'map-focus-' + k, run: press(`#tal .chip.alert[data-focus="${k}"]`) })),
  // The rest of the problems sit in the summary's Details popover.
  ...['warn', 'bklink', 'ext'].map(k => ({ name: 'map-focus-' + k, run: async (p: Page) => { await p.click('#smd-btn'); await p.waitForSelector('#smd'); await press(`#smd .chip.alert[data-focus="${k}"]`)(p) } })),
  menu('summary-details', '#smd-btn', '#smd'), { name: 'save-popover', run: async p => { await press('#save')(p); await p.waitForSelector('#savep:not(:has(.savep-l:empty))'); await p.waitForTimeout(300) } },
  { name: 'map-zoom-50', run: async p => { for (let i = 0; i < 5; i++) await press('#zm-out')(p) } },
  { name: 'map-zoom-150', run: async p => { for (let i = 0; i < 3; i++) await press('#zm-in')(p) } },
  menu2('map-lines-off', '#lines'), menu2('map-tags', '#tags'),
  // #552: the Sprint filter on Sprints 9 and 10: ghosts of the linked work it hides and via lines through it (the map
  // as it is on a page without one).
  { name: 'map-sprints', run: async p => { await press('#flt-btn')(p); await p.waitForSelector('#flt'); for (const s of ['Sprint 9', 'Sprint 10']) await p.evaluate(x => document.querySelector<HTMLElement>(`#flt [data-fsp="${x}"]`)?.click(), s); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(150) } },
  { name: 'grid', run: view('grid') },
  { name: 'grid-edit', run: async p => { await view('grid')(p); await p.dblclick('#gridv tbody tr.task td[data-k=name]'); await p.waitForSelector('#gridv td.editing input'); await p.waitForTimeout(100) } },
  // #506: a task's step field, pinned, in its panel; and the Grid's Step column with two pinned steps marked.
  // #565: a worked-out cell's own box, a block of cells, the bar for several rows and a row being dragged
  { name: 'grid-source', run: async p => { await view('grid')(p); await p.locator('#gridv tbody tr.feat td[data-k=status]').first().dispatchEvent('dblclick'); await p.waitForSelector('.gsp'); await p.waitForTimeout(250) } },
  { name: 'grid-block', run: async p => { await view('grid')(p); await p.locator('#gridv tbody tr.task td[data-k=owner]').first().click(); for (const k of ['ArrowDown', 'ArrowDown', 'ArrowRight']) await p.keyboard.press('Shift+' + k); await p.waitForSelector('#gridv td.grng') } },
  { name: 'grid-bulk', run: async p => { await view('grid')(p); for (const i of [0, 2]) await p.locator('#gridv tbody tr.task td.rn').nth(i).click({ modifiers: ['Shift'] }); await p.waitForSelector('#bulk') } },
  { name: 'grid-row-drag', run: async p => { await view('grid')(p); const at = async (i: number) => (await p.locator('#gridv tbody tr.task td.rn').nth(i).boundingBox())!, a = await at(0), b = await at(2); await p.mouse.move(a.x + 10, a.y + 10); await p.mouse.down(); await p.mouse.move(a.x + 12, a.y + 30, { steps: 4 }); await p.mouse.move(b.x + 10, b.y + b.height - 4, { steps: 6 }); await p.waitForSelector('#gridv .rdl') } },
  { name: 'editor-step', run: async p => { await p.evaluate(() => { localStorage.setItem('planner.clickopens', 'panel'); ([...document.querySelectorAll('#grid .lr')].find(r => r.querySelector('.cd')?.textContent === '2.1.3') as HTMLElement).click() }); await p.waitForSelector('#f-step', { state: 'attached' }); await p.evaluate(() => { const d = document.querySelector<HTMLDetailsElement>('#dr details[data-sec=step]')!; d.open = true; d.dispatchEvent(new Event('toggle')) }); const f = p.locator('#f-step'); await f.fill(String(+(await f.inputValue()) + 2)); await f.press('Enter'); await p.waitForSelector('#dr [data-act=unpin]'); await p.evaluate(() => document.querySelector('#dr details[data-sec=step]')!.scrollIntoView({ block: 'center' })); await p.waitForTimeout(200) } },
  { name: 'grid-steps-pinned', run: async p => { await view('grid')(p); for (const i of [0, 2]) { const td = p.locator('#gridv tbody tr.task td[data-k=step]').nth(i), n = +(await td.innerText()); await td.dispatchEvent('dblclick'); const inp = p.locator('#gridv td.editing input'); await inp.fill(String(n + 2)); await inp.press('Enter'); await p.keyboard.press('Escape') } await p.waitForSelector('#gridv .gpin'); await p.waitForTimeout(200) } },
  { name: 'gantt', run: view('gantt') },
  // #564: the connection lines on the map's timeline, and on the Gantt with two features collapsed (their tasks' ends as labels).
  { name: 'map-timeline', run: async p => { await press('#grid .tlh [data-tl=toggle]')(p); await p.waitForSelector('#grid .tlb') } },
  { name: 'gantt-hidden-ends', run: async p => { await view('gantt')(p); for (const c of ['1.1', '2.2']) await p.evaluate(x => [...document.querySelectorAll('#ganttv .tll')].find(r => r.querySelector('.cd')?.textContent === x)!.querySelector<HTMLElement>('.car')!.click(), c); await p.waitForTimeout(150) } },
  // The task pickers (#564): a milestone's, and an external's with its Start and Finish.
  ...[['ms', 'M3'], ['ext', 'X3']].map(([k, c]) => ({ name: 'gantt-pick-' + k, run: async (p: Page) => { await view('gantt')(p); await p.evaluate(s => document.querySelector<HTMLElement>(`#ganttv .tmk[aria-label^="${s} "]`)!.click(), c!); await p.waitForTimeout(250) } })),
  { name: 'rel-list', run: view('rel') },
  // The Backlog (#742): the current sprint, the ones after it (one empty) and the Backlog section.
  { name: 'backlog', run: view('backlog') },
  // Its details panel beside the list (#743); at the phone width the drawer.
  { name: 'backlog-panel', run: async p => { await view('backlog')(p); await press('#bkv .bk-row .bk-name')(p); await p.waitForSelector('#dr.open') } },
  // An item's own page (#754), one kind each with its own sections.
  ...([['task', '1.3.2'], ['feat', '1.3'], ['ms', 'M3']] as const).map(([k, code]): State => ({ name: 'item-' + k, run: async p => { await itemPage(p, code) } })),
  // Its Dependency map section: the direct links, and the whole chain.
  ...(['near', 'whole'] as const).map((k): State => ({ name: 'item-map-' + k, run: async p => { await itemPage(p, '1.3.2'); await press(`[data-imap=${k}]`)(p); await p.evaluate(() => { document.querySelector('[data-isec=map]')!.scrollIntoView({ block: 'start' }); scrollBy(0, -120) }); await p.waitForTimeout(150) } })),
  { name: 'backlog-team', team: true, prep: teamPlan, run: async p => { await view('backlog')(p); await p.waitForSelector('.bk-now') } },
  // Quick filters on (#744): an owner's chip and Active work.
  { name: 'backlog-filtered', team: true, prep: teamPlan, run: async p => { await view('backlog')(p); await p.waitForSelector('.bk-now'); await press('.bk-qc[data-qf-own]')(p); await press('[data-qf=active]')(p); await p.waitForSelector('#qf-clear') } },
  // Sprints started and closed by hand (#745): the current one with Close sprint, past its end date, and closed.
  ...(['active', 'past', 'closed'] as const).map((k): State => ({ name: 'backlog-sprint-' + k, team: true, prep: byHand(k), run: async p => { await view('backlog')(p); await p.waitForSelector('.bk-sec'); await p.waitForTimeout(150) } })),
  // Managing sprints there (#746): Create sprint and the current sprint's menu. A page from before shows the Backlog.
  { name: 'backlog-sprint-new', team: true, prep: teamPlan, run: async p => { await view('backlog')(p); await p.waitForSelector('.bk-now'); if (await p.$('#bk-sp-new')) { await press('#bk-sp-new')(p); await p.waitForSelector('#sp-dlg') } } },
  { name: 'backlog-sprint-menu', team: true, prep: teamPlan, run: async p => { await view('backlog')(p); await p.waitForSelector('.bk-now'); const m = p.locator('.bk-sec:has(.bk-now) .bk-shr [aria-haspopup=menu]'); if (await m.count()) await m.click(); await p.waitForTimeout(200) } },
  { name: 'backlog-sprint-complete', team: true, prep: byHand('active'), run: async p => { await view('backlog')(p); await p.waitForSelector('.bk-now'); if (await p.$('[data-sprint-act=complete]')) { await press('[data-sprint-act=complete]')(p); await p.waitForSelector('#sprep-dlg') } } },
  // The Privileges section of a person's Edit dialog (#748).
  { name: 'person-privileges', team: true, prep: teamPlan, run: async p => { await openPeople(p); await p.click('#pt-people tr:has(.pt-role.member) .pt-mo'); await p.click('[data-pe=edit]'); await p.waitForSelector('#pt-edit'); await p.waitForTimeout(150) } },
  // The High-level roadmap (#397): the sample plan's chart, its zoom (days too, #554), an entry's editor (a symbol's
  // with its Look) and the Lanes dialog. Its entries are SVG, which has no click(), so they get a click event.
  ed('roadmap', view('roadmap'), async p => { await p.waitForSelector('#rm-in .rm-bar') }),
  ed('roadmap-quarters', view('roadmap'), press('#rm-zoom [data-rm-z=quarter]')),
  ed('roadmap-days', view('roadmap'), press('#rm-zoom [data-rm-z=day]')),
  ed('roadmap-entry', view('roadmap'), svgClick('#rm-in .rm-bar'), async p => { await p.waitForSelector('#rm-dlg') }),
  ed('roadmap-star', view('roadmap'), svgClick('#rm-in .rm-mk.k-dec'), async p => { await p.waitForSelector('#rm-dlg') }),
  ed('roadmap-symbol', view('roadmap'), svgClick('#rm-in .rm-mk.k-sym'), async p => { await p.waitForSelector('#rm-dlg') }),
  // A lane's menu, in a phone-width window as well (each state is shot at 1440 and 390 wide).
  ed('roadmap-lane-menu', view('roadmap'), async p => { await p.click('#rm-in [data-rm-lm]'); await p.waitForSelector('[role=menu]'); await p.waitForTimeout(150) }),
  ed('roadmap-lanes', view('roadmap'), press('#rm-lanes-btn'), async p => { await p.waitForSelector('#rm-lanes') }),
  // #571: Present (the sidebar and header gone, the caption on the sheet, the legend and key dates under the chart) and the tips.
  ed('roadmap-present', view('roadmap'), press('#rm-present'), async p => { await p.waitForSelector('#rm-exit') }),
  ed('roadmap-tips', view('roadmap'), press('#rm-tips-btn'), async p => { await p.waitForSelector('#rm-tips') }),
  { name: 'rel-page', run: async p => { await view('rel')(p); await p.click('#relv .rr'); await p.waitForSelector('#relv .relp'); await p.waitForTimeout(100) } },
  // Import, History, Save version, Quick find and the shortcuts panel.
  { name: 'import-empty', run: async p => { await press('#imp-file')(p); await p.waitForSelector('#impd #impf') } },
  { name: 'import-csv', run: async p => { await press('#imp-file')(p); await p.setInputFiles('#impf', { name: 'work.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) }); await p.waitForSelector('#impsum'); await p.waitForTimeout(150) } },
  { name: 'import-jira', run: async p => { await press('#imp-file')(p); await p.setInputFiles('#impf', join(ROOT, 'tests', 'jira-export.csv')); await p.waitForSelector('#impsum'); await p.waitForTimeout(150) } },
  { name: 'history', run: async p => { await press('#hist-btn')(p); await p.waitForSelector('#hpl .hc'); await p.waitForTimeout(150) } },
  { name: 'history-versions', run: async p => { await press('#hist-btn')(p); await press('#hp [data-ht=versions]')(p); await p.waitForSelector('#hpl .hv'); await p.waitForTimeout(150) } },
  { name: 'save-version', run: async p => { await press('#hist-btn')(p); await press('#ver-btn')(p); await p.waitForSelector('#vdl #vdn'); await p.waitForTimeout(150) } },
  { name: 'quick-find', run: async p => { await p.keyboard.press('Control+k'); await p.waitForSelector('#qf .qf-q'); await p.keyboard.type('log'); await p.waitForTimeout(200) } },
  { name: 'shortcuts', run: async p => { await p.keyboard.press('?'); await p.waitForSelector('#qf-keys'); await p.waitForTimeout(150) } },
  { name: 'settings-int-unlocked', run: async p => { await settings('int').run!(p); await p.click('[data-int="jira"] [data-ion]'); await p.waitForSelector('[data-int="jira"] [data-pane]'); await p.waitForTimeout(150) } },
  ...['task', 'feat', 'obj', 'ms', 'ext'].flatMap(k => [ed('ed-' + k, add(k)), ed(`ed-${k}-open`, add(k), secs)]),
  // #562: a started task's Dates box (Target and Actual, the offset chips, the summary), and a feature's worked-out Actual.
  ...([['ed-dates-task', '1.2.2'], ['ed-dates-feat', '1.2']] as const).map(([n, c]) => ed(n, view('grid'), async p => { await p.evaluate(c => { localStorage.setItem('planner.clickopens', 'panel'); ([...document.querySelectorAll('#gridv tbody tr')].find(r => r.querySelector('.gcd')?.textContent === c)!.querySelector('td.rn[data-open]') as HTMLElement).click() }, c); await p.waitForSelector('#dr.open') })),
  ed('ed-pick', add('task'), press('#f-pick')),
  ed('ed-links', add('task'), linked, press('#dr [data-lko]')),
  ed('ed-go', add('task'), linked, press('#dr .dep .dtop [data-go]')),
  ed('ed-go-open', add('task'), linked, press('#dr .dep:last-child .dtop [data-go]'), secs),
  ed('ed-task-rich', add('task'), press('#f-pick'), async p => { await p.fill('#f-q', 'Role mapping'); await press('#pick [data-dep]')(p) }, press('#dr .dep .dtop [data-go]'), secs),
  ed('ed-rel', add('rel')),
  ed('plan-settings', press('#more-btn'), press('[data-m="plan"]')),
  menu2('map-collapsed', '#col'),
  // The Grid's Name column dragged wider (#91).
  { name: 'grid-name-wide', run: async p => { await view('grid')(p); const b = (await p.$('#gridv th.nmc .gnw'))!.boundingBox(), r = (await b)!; await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.down(); await p.mouse.move(r.x + 160, r.y + r.height / 2, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(150) } },
  // Someone else saved the open plan (#56): showing the tab checks at once.
  { name: 'plan-updated', run: async p => { await p.evaluate(async () => {
    const id = localStorage.getItem('planner.last')!, u = '/api/plans/' + encodeURIComponent(id);
    const sv = await (await fetch(u)).json() as { rev: number; data: { items: { type: string; notes?: string }[] } };
    // Only notes change (unseen on the map), and differently each time: an unchanged save makes no new rev, so no update.
    sv.data.items.find(i => i.type === 'task')!.notes = 'Alex, rev ' + sv.rev;
    await fetch(u, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-User': 'Alex' }, body: JSON.stringify({ data: sv.data, base_rev: sv.rev }) });
    document.dispatchEvent(new Event('visibilitychange'));
  }); await p.waitForSelector('#toast'); await p.waitForTimeout(400) } },
  // Team states (--demo-users, signed in as Mo): the Calendar's tabs, and a Scrum poker round while voting and revealed.
  ...['team', 'week', 'month', 'year', 'timeoff', 'cap'].map((k): State => ({ name: 'cal-' + k, team: true, prep: k === 'timeoff' || k === 'cap' ? asPat : undefined, run: async p => { await p.waitForSelector('#cal-btn'); await press('#cal-btn')(p); await p.waitForSelector('#calendar'); await press('#cal-tab-' + k)(p); await p.waitForSelector('#cal-p-' + k); await p.waitForTimeout(300) } })),
  // Days off by month (#569): the months table in both units and both federal settings (fed on is the default).
  ...(['h', 'd'] as const).flatMap(u => [true, false].map((fed): State => ({ name: `cal-months-${u}${fed ? '-fed' : ''}`, team: true, prep: asPat, run: async p => {
    await p.waitForSelector('#cal-btn'); await press('#cal-btn')(p); await p.waitForSelector('#calendar'); await press('#cal-tab-timeoff')(p); await p.waitForSelector('#to-mo-table');
    if (u === 'd') await press('#to-mo-unit [data-unit="d"]')(p);
    if (!fed) await press('#to-mo-fed')(p);
    await p.evaluate(() => document.getElementById('to-months')!.scrollIntoView()); await p.waitForTimeout(300) } }))),
  { name: 'poker-voting', team: true, prep: poker(false), run: async p => { await p.waitForSelector('#pk-table .pk-seat.me'); await p.waitForTimeout(300) } },
  // The chat beside a round (#863), with a message from three people and a link.
  { name: 'poker-chat', team: true, prep: chatty(poker(false), c => 'poker:' + c.hash.split('=')[1]), run: openChat },
  // The same in a retro with hidden cards.
  { name: 'retro-chat', team: true, prep: chatty(async c => {
    const { id } = await api<{ id: string }>(c.url, 'retros', 'POST', { name: 'Sprint 13 retro' }, SAM);
    c.undo.push(async () => { await api(c.url, `retros/${id}/finish`, 'POST', {}, SAM); await api(c.url, 'retros/' + id, 'DELETE', {}, SAM) });
    for (const [col, text] of [['well', 'Fast reviews'], ['improve', 'Flaky tests']]) await api(c.url, `retros/${id}/cards`, 'POST', { col, text }, SAM);
    c.hash = '#retro=' + id;
  }, c => 'retro:' + c.hash.split('=')[1]), run: openChat },
  // Its emoji picker, a message with reactions, and one of only emoji.
  { name: 'poker-chat-emoji', team: true, prep: async c => {
    await poker(false)(c);
    const u = 'chat/poker:' + c.hash.split('=')[1], { messages: [m] } = await api<{ messages: { id: number }[] }>(c.url, u, 'POST', { text: 'The feed is loading again' }, PAT);
    for (const [who, emoji] of [[SAM, '🎉'], [MO, '🎉'], [PAT, '🎉'], [SAM, '❤️']] as const) await api(c.url, `${u}/${m!.id}/reactions`, 'POST', { emoji, on: true }, who);
    await api(c.url, u, 'POST', { text: '🎉👏' }, SAM);
  }, run: async p => { await openChat(p); await p.click('#chat-emoji-b'); await p.waitForSelector('#chat-emoji-q'); await p.waitForTimeout(300) } },
  { name: 'retro-lobby', team: true, prep: retros, run: async p => { await press('#rt-btn')(p); await p.waitForSelector('#rt-boards [data-join]'); await p.waitForTimeout(150) } },
  // Before #394 the lobby has no list view: the reference page shows its lobby as is.
  { name: 'retro-lobby-list', team: true, prep: retros, run: async p => { await press('#rt-btn')(p); await p.waitForSelector('#rt-boards [data-join]'); await p.evaluate(() => document.querySelector<HTMLElement>('[data-rtview="list"]')?.click()); await p.waitForTimeout(150) } },
  { name: 'poker-revealed', team: true, prep: poker(true), run: async p => { await p.waitForSelector('#pk-table .pk-seat.me'); await p.waitForTimeout(300) } },
  { name: 'standup', team: true, prep: standup, run: async p => { await press('#su-btn')(p); await p.waitForSelector('#su-entries [data-entry]'); await p.waitForTimeout(150) } },
  { name: 'ideas', team: true, prep: ideaList, run: async p => { await press('#id-btn')(p); await p.waitForSelector('#id-list [data-idea]'); await p.waitForTimeout(150) } },
  // Team membership (#489), as Pat (the team's PM): the team dialog's Members, Add people, and the People tab's bulk bar.
  { name: 'team-members', team: true, prep: asPat, run: async p => { await openTeam(p); await p.waitForTimeout(300) } },
  { name: 'team-add-people', team: true, prep: asPat, run: async p => { await openTeam(p); await press('#pt-add-people')(p); await p.waitForSelector('#pt-pick-list, #pt-pick-none'); await p.waitForTimeout(300) } },
  { name: 'people-bulk', team: true, prep: asPat, run: async p => {
    await openPeople(p); await p.waitForSelector('#pt-people tbody .pt-c-sel [role=checkbox]');
    await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('#pt-people tbody .pt-c-sel [role=checkbox]')].slice(0, 2).forEach(b => b.click()));
    await p.waitForSelector('#pt-bulk'); await p.waitForTimeout(300) } },
];
const CSV = 'Task name,Owner,Start,Finish,Predecessors,Status,Feature\nDesign,Ann,3/4/2027,3/14/2027,,Done,UI\nBuild,Bo,3/15/2027,4/30/2027,1,In progress,UI\nTest,Cy,5/3/2027,5/20/2027,2,,QA\n';
const THEMES = ['light', 'dark'] as const;
const SIZES = [[1440, 900], [390, 844]] as const;
// Pinned: the clock (so "As of", times and "ago" agree), the viewer's preferences and fonts (Chromium flags below).
const NOW = new Date('2026-12-03T15:00:00Z');
// Only the save time is hidden: it differs between the two pages' loads.
const MASK = '#save{visibility:hidden!important}';

/** Runs a state's cleanups, newest first. Each is tried; a failure is logged, and rethrown only when nothing failed before. */
async function undoAll(c: Ctx, failed: boolean) {
  let first: Error | null = null;
  for (const f of c.undo.reverse()) try { await f() } catch (e) { console.error('cleanup failed:', e); first ??= e instanceof Error ? e : new Error(String(e)) }
  if (first && !failed) throw first;
}

async function shoot(b: Browser, url: string, st: State, theme: string, [w, h]: readonly [number, number]) {
  const c: Ctx = { url, init: { 'planner.user': 'Visual Test', 'planner.namehint': '1', 'planner.theme': theme, ...(st.team ? { 'planner.demo': MO } : {}),
    // What's new's card is put off, for whoever the page is: only its own states show it.
    ...Object.fromEntries(Array.from({ length: 10 }, (_, id) => ['planner.newslater.' + id, NOW.toISOString().slice(0, 10)])) }, hash: '', undo: [] };
  let failed = true;
  try {
    if (st.team) await teamSample(url);
    await (st.prep ?? (st.team ? null : freshPlan))?.(c);
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: theme as 'light' | 'dark' });
    try {
      await ctx.addInitScript(([init, tok]) => { for (const [k, v] of Object.entries(init)) localStorage.setItem(k, v); if (tok) sessionStorage.setItem('planner.intadmin', tok) }, [c.init, st.name.endsWith('unlocked') ? o['admin-token'] : ''] as const);
      const p = await ctx.newPage(), errors: string[] = [];
      p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()) });
      p.on('pageerror', e => errors.push(String(e)));
      await p.clock.setFixedTime(NOW);
      await p.goto(url + c.hash);
      if (c.hash) await p.waitForSelector('#cal-btn'); else { await p.waitForSelector('#plans .rli.on[data-plan]', { state: 'attached' }); await p.waitForSelector('#grid .lr', { state: 'attached' }) }
      await p.addStyleTag({ content: MASK });
      await st.run?.(p);
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(200);
      const png = await p.screenshot({ animations: 'disabled' });
      failed = false;
      return { png, errors };
    } finally { await ctx.close() }
  } finally { await undoAll(c, failed) }
}

/** Pixel diff in a page canvas: no image libraries needed. Returns the share of pixels that differ and a diff image. */
async function diff(b: Browser, a: Buffer, c: Buffer) {
  const p = await b.newPage();
  const r = await p.evaluate(async ([x, y]) => {
    const load = (s: string) => { const { promise, resolve } = Promise.withResolvers<HTMLImageElement>(), i = new Image(); i.onload = () => resolve(i); i.src = 'data:image/png;base64,' + s; return promise };
    const [A, B] = await Promise.all([load(x!), load(y!)]), w = Math.max(A.width, B.width), h = Math.max(A.height, B.height);
    const px = (i: HTMLImageElement) => { const cv = new OffscreenCanvas(w, h), g = cv.getContext('2d')!; g.drawImage(i, 0, 0); return g.getImageData(0, 0, w, h).data };
    const da = px(A), db = px(B), cv = new OffscreenCanvas(w, h), g = cv.getContext('2d')!, out = g.createImageData(w, h);
    const dist = (p: Uint8ClampedArray, i: number, q: Uint8ClampedArray, j: number) => Math.max(Math.abs(p[i]! - q[j]!), Math.abs(p[i + 1]! - q[j + 1]!), Math.abs(p[i + 2]! - q[j + 2]!));
    // A pixel whose colour sits within one pixel of it in the other image, or that matches once both are averaged over 3×3
    // pixels, is a sub-pixel shift (Radix positions popovers on whole device pixels, the classic page on fractional ones):
    // drawn yellow, counted apart from real differences.
    const near = (p: Uint8ClampedArray, i: number, q: Uint8ClampedArray) => { const x = (i / 4) % w, y = Math.floor(i / 4 / w); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && dist(p, i, q, (Y * w + X) * 4) <= 24) return true } return false };
    // Text moved by a fraction of a pixel rasterizes differently; averaged over 3×3 pixels it's the same.
    const box = (p: Uint8ClampedArray, i: number, c: number) => { const x = (i / 4) % w, y = Math.floor(i / 4 / w); let t = 0, k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) { t += p[(Y * w + X) * 4 + c]!; k++ } } return t / k };
    const blurOk = (i: number) => [0, 1, 2].every(c => Math.abs(box(da, i, c) - box(db, i, c)) <= 24);
    let n = 0, aa = 0;
    for (let i = 0; i < da.length; i += 4) {
      const grey = (da[i]! + da[i + 1]! + da[i + 2]!) / 3;
      if (dist(da, i, db, i) <= 24) out.data.set([grey, grey, grey, 70], i);
      else if ((near(da, i, db) && near(db, i, da)) || blurOk(i)) { aa++; out.data.set([255, 200, 0, 255], i) }
      else { n++; out.data.set([255, 0, 0, 255], i) }
    }
    g.putImageData(out, 0, 0);
    const blob = await cv.convertToBlob({ type: 'image/png' }), bytes = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (const v of bytes) s += String.fromCharCode(v);
    return { share: n / (w * h), px: n, aa, png: btoa(s), size: [A.width, A.height, B.width, B.height] };
  }, [a.toString('base64'), c.toString('base64')]);
  await p.close();
  return { ...r, png: Buffer.from(r.png, 'base64') };
}

const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--font-render-hinting=none', '--disable-font-subpixel-positioning', '--disable-lcd-text', '--force-color-profile=srgb', '--hide-scrollbars'] });
mkdirSync(o.out, { recursive: true });
const only = o.only ? new Set(o.only.split(',')) : null, limit = +o.threshold / 100;
const rows: string[] = ['| State | Theme | Width | Diff pixels | Diff % | Sub-pixel shifts | Result | Console |', '|---|---|---|---|---|---|---|---|'];
let bad = 0;
try {
  for (const st of STATES) {
    if ((only && !only.has(st.name)) || (st.team && !o['old-team'])) continue;
    for (const theme of THEMES) for (const sz of SIZES) {
      const tag = `${st.name}-${theme}-${sz[0]}`;
      const old = await shoot(b, st.team ? o['old-team'] : o.old, st, theme, sz), neu = await shoot(b, st.team ? o['new-team'] : o.new, st, theme, sz);
      const d = await diff(b, old.png, neu.png), ok = d.share <= limit && d.size[0] === d.size[2] && d.size[1] === d.size[3];
      writeFileSync(join(o.out, tag + '-old.png'), old.png); writeFileSync(join(o.out, tag + '-new.png'), neu.png); writeFileSync(join(o.out, tag + '-diff.png'), d.png);
      if (!ok) bad++;
      const cons = neu.errors.length ? `${neu.errors.length} in new: ${neu.errors[0]!.slice(0, 80)}` : 'clean';
      rows.push(`| ${st.name} | ${theme} | ${sz[0]} | ${d.px} | ${(d.share * 100).toFixed(3)} | ${d.aa} | ${ok ? 'match' : 'DIFF'} | ${cons} |`);
      console.log(rows.at(-1));
    }
  }
} finally { await b.close() }
writeFileSync(join(o.out, 'summary.md'), `Visual check, ${o.old} vs ${o.new} (threshold ${o.threshold}% of pixels; sub-pixel shifts, yellow in the diff images, not counted; the save time masked)\n\n${rows.join('\n')}\n`);
console.log(`\n${bad ? bad + ' state(s) differ' : 'all states match'}; images and summary.md in ${o.out}`);
process.exit(bad ? 1 : 0);
