// Visual check: screenshots the same scripted states from a reference page (--old, for example the last classic release
// or a previous build) and this one (--new), and writes a pixel diff per state, plus a summary table. Dev-only.
//   <reference server> --port 8730 --data <empty temp folder> &
//   bun run server/main.ts --port 8731 --data <another empty temp folder> &
//   cd web && bun run shoot [-- --old http://127.0.0.1:8730/ --new http://127.0.0.1:8731/ --only shell,settings-gen --admin-token <the servers'>]
// settings-int-unlocked needs both servers started with --integrations and one admin token (or PLANNER_INTEGRATIONS_ADMIN_TOKEN).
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
const { values: o } = parseArgs({ options: { old: { type: 'string', default: 'http://127.0.0.1:8730/' }, new: { type: 'string', default: 'http://127.0.0.1:8731/' }, out: { type: 'string', default: join(ROOT, 'web', '.shots') }, only: { type: 'string', default: '' }, threshold: { type: 'string', default: '0.1' }, 'admin-token': { type: 'string', default: process.env.PLANNER_INTEGRATIONS_ADMIN_TOKEN || '' } } });

/** A state: steps run on a page that has its plan open. Both pages share ids, so one script drives both. */
interface State { name: string; run?: (p: Page) => Promise<void> }
const settings = (k: string): State => ({ name: 'settings-' + k, run: async p => { await p.evaluate(s => { location.hash = '#settings/' + s }, k); await p.waitForSelector('#ap-' + k); if (k === 'int') await p.waitForSelector('#ap-intb .icard, #ap-intb .ilock'); await p.waitForTimeout(150) } });
const press = (sel: string) => async (p: Page) => { await p.evaluate(s => (document.querySelector(s) as HTMLElement).click(), sel); await p.waitForTimeout(150) };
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
  { name: 'menu-account', run: async p => { if ((p.viewportSize()?.width || 0) < 900) await press('#rail-tg')(p); await p.click('#acct-btn'); await p.waitForSelector('#acct'); await p.waitForTimeout(150) } },
  settings('gen'), settings('map'), settings('plans'), settings('int'),
  // The map (#board). Selecting and focusing aren't saved; map-collapsed saves the collapse, so it runs last.
  // Ctrl+click opens the drawer on this build and the earlier ones alike (a plain click opens quick edit since decision 53).
  { name: 'map-sel', run: async p => { await p.evaluate(() => ([...document.querySelectorAll('#grid .b')].find(b => b.querySelector('.cd')?.textContent === '2.1.3') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))); await p.waitForTimeout(250) } },
  { name: 'quick-edit', run: async p => { await p.evaluate(() => ([...document.querySelectorAll('#grid .b')].find(b => b.querySelector('.cd')?.textContent === '2.1.3') as HTMLElement).click()); await p.waitForTimeout(250) } },
  { name: 'quick-edit-ms', run: async p => { await p.evaluate(() => document.querySelector<HTMLElement>('#grid .mk')!.click()); await p.waitForTimeout(250) } },
  { name: 'quick-edit-gantt', run: async p => { await press('#tab-gantt')(p); await p.evaluate(() => document.querySelector<HTMLElement>('#ganttv .tk[data-id]')!.click()); await p.waitForTimeout(250) } },
  { name: 'quick-edit-grid', run: async p => { await press('#tab-grid')(p); await p.evaluate(() => document.querySelector<HTMLElement>('#gridv tr.task .rn')!.click()); await p.waitForTimeout(250) } },
  ...['blocked', 'late', 'risk'].map(k => ({ name: 'map-focus-' + k, run: press(`#tal .chip.alert[data-focus="${k}"]`) })),
  // The rest of the problems sit in the summary's Details popover.
  ...['warn', 'bklink', 'ext'].map(k => ({ name: 'map-focus-' + k, run: async (p: Page) => { await p.click('#smd-btn'); await p.waitForSelector('#smd'); await press(`#smd .chip.alert[data-focus="${k}"]`)(p) } })),
  menu('summary-details', '#smd-btn', '#smd'), { name: 'save-popover', run: async p => { await press('#save')(p); await p.waitForSelector('#savep:not(:has(.savep-l:empty))'); await p.waitForTimeout(300) } },
  { name: 'map-zoom-50', run: async p => { for (let i = 0; i < 5; i++) await press('#zm-out')(p) } },
  { name: 'map-zoom-150', run: async p => { for (let i = 0; i < 3; i++) await press('#zm-in')(p) } },
  menu2('map-lines-off', '#lines'), menu2('map-tags', '#tags'),
  { name: 'grid', run: press('#tab-grid') },
  { name: 'grid-edit', run: async p => { await press('#tab-grid')(p); await p.dblclick('#gridv tbody tr.task td[data-k=name]'); await p.waitForSelector('#gridv td.editing input'); await p.waitForTimeout(100) } },
  { name: 'gantt', run: press('#tab-gantt') },
  { name: 'rel-list', run: press('#tab-rel') },
  { name: 'rel-page', run: async p => { await press('#tab-rel')(p); await p.click('#relv .rr'); await p.waitForSelector('#relv .relp'); await p.waitForTimeout(100) } },
  // Import, History, Save version, Quick find and the shortcuts panel.
  { name: 'import-empty', run: async p => { await press('#imp-file')(p); await p.waitForSelector('#impd #impf') } },
  { name: 'import-csv', run: async p => { await press('#imp-file')(p); await p.setInputFiles('#impf', { name: 'work.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) }); await p.waitForSelector('#impsum'); await p.waitForTimeout(150) } },
  { name: 'import-jira', run: async p => { await press('#imp-file')(p); await p.setInputFiles('#impf', join(ROOT, 'tests', 'jira-export.csv')); await p.waitForSelector('#impsum'); await p.waitForTimeout(150) } },
  { name: 'history', run: async p => { await press('#hist-btn')(p); await p.waitForSelector('#hpl .hc'); await p.waitForTimeout(150) } },
  { name: 'history-versions', run: async p => { await press('#hist-btn')(p); await press('#hp [data-ht=versions]')(p); await p.waitForSelector('#hpl .hv'); await p.waitForTimeout(150) } },
  { name: 'save-version', run: async p => { await press('#hist-btn')(p); await press('#ver-btn')(p); await p.waitForSelector('#vdl #vdn'); await p.waitForTimeout(150) } },
  { name: 'quick-find', run: async p => { await p.keyboard.press('Control+k'); await p.waitForSelector('#qf-q'); await p.keyboard.type('log'); await p.waitForTimeout(200) } },
  { name: 'shortcuts', run: async p => { await p.keyboard.press('?'); await p.waitForSelector('#qf-keys'); await p.waitForTimeout(150) } },
  { name: 'settings-int-unlocked', run: async p => { await settings('int').run!(p); await p.click('[data-int="jira"] [data-ion]'); await p.waitForSelector('[data-int="jira"] [data-pane]'); await p.waitForTimeout(150) } },
  ...['task', 'feat', 'obj', 'ms', 'ext'].flatMap(k => [ed('ed-' + k, add(k)), ed(`ed-${k}-open`, add(k), secs)]),
  ed('ed-pick', add('task'), press('#f-pick')),
  ed('ed-links', add('task'), linked, press('#dr [data-lko]')),
  ed('ed-go', add('task'), linked, press('#dr .dep .dtop [data-go]')),
  ed('ed-go-open', add('task'), linked, press('#dr .dep:last-child .dtop [data-go]'), secs),
  ed('ed-task-rich', add('task'), press('#f-pick'), async p => { await p.fill('#f-q', 'Role mapping'); await press('#pick [data-dep]')(p) }, press('#dr .dep .dtop [data-go]'), secs),
  ed('ed-rel', add('rel')),
  ed('plan-settings', press('#more-btn'), press('[data-m="plan"]')),
  menu2('map-collapsed', '#col'),
  // The Grid's Name column dragged wider (#91).
  { name: 'grid-name-wide', run: async p => { await press('#tab-grid')(p); const b = (await p.$('#gridv th.nmc .gnw'))!.boundingBox(), r = (await b)!; await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.down(); await p.mouse.move(r.x + 160, r.y + r.height / 2, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(150) } },
  // Someone else saved the open plan (#56): showing the tab checks at once.
  { name: 'plan-updated', run: async p => { await p.evaluate(async () => {
    const id = localStorage.getItem('planner.last')!, u = '/api/plans/' + encodeURIComponent(id);
    const sv = await (await fetch(u)).json() as { rev: number; data: { items: { type: string; notes?: string }[] } };
    // Only notes change (unseen on the map), and differently each time: an unchanged save makes no new rev, so no update.
    sv.data.items.find(i => i.type === 'task')!.notes = 'Alex, rev ' + sv.rev;
    await fetch(u, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-User': 'Alex' }, body: JSON.stringify({ data: sv.data, base_rev: sv.rev }) });
    document.dispatchEvent(new Event('visibilitychange'));
  }); await p.waitForSelector('#toast:not([hidden])'); await p.waitForTimeout(400) } },
];
const CSV = 'Task name,Owner,Start,Finish,Predecessors,Status,Feature\nDesign,Ann,3/4/2027,3/14/2027,,Done,UI\nBuild,Bo,3/15/2027,4/30/2027,1,In progress,UI\nTest,Cy,5/3/2027,5/20/2027,2,,QA\n';
const THEMES = ['light', 'dark'] as const;
const SIZES = [[1440, 900], [390, 844]] as const;
// Pinned: the clock (so "As of", times and "ago" agree), the viewer's preferences and fonts (Chromium flags below).
const NOW = new Date('2026-12-03T15:00:00Z');
// Only the save time is hidden: it differs between the two pages' loads.
const MASK = '#save{visibility:hidden!important}';

async function shoot(b: Browser, url: string, st: State, theme: string, [w, h]: readonly [number, number]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: theme as 'light' | 'dark' });
  await ctx.addInitScript(([t, tok]) => { localStorage.setItem('planner.user', 'Visual Test'); localStorage.setItem('planner.namehint', '1'); localStorage.setItem('planner.theme', t!); if (tok) sessionStorage.setItem('planner.intadmin', tok) }, [theme, st.name.endsWith('unlocked') ? o['admin-token'] : '']);
  const p = await ctx.newPage(), errors: string[] = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()) });
  p.on('pageerror', e => errors.push(String(e)));
  await p.clock.setFixedTime(NOW);
  await p.goto(url);
  await p.waitForSelector('#plans .rli.on[data-plan]'); await p.waitForSelector('#tal .ptx');
  await p.addStyleTag({ content: MASK });
  await st.run?.(p);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(200);
  const png = await p.screenshot();
  await ctx.close();
  return { png, errors };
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
for (const st of STATES) {
  if (only && !only.has(st.name)) continue;
  for (const theme of THEMES) for (const sz of SIZES) {
    const tag = `${st.name}-${theme}-${sz[0]}`;
    const old = await shoot(b, o.old, st, theme, sz), neu = await shoot(b, o.new, st, theme, sz);
    const d = await diff(b, old.png, neu.png), ok = d.share <= limit && d.size[0] === d.size[2] && d.size[1] === d.size[3];
    writeFileSync(join(o.out, tag + '-old.png'), old.png); writeFileSync(join(o.out, tag + '-new.png'), neu.png); writeFileSync(join(o.out, tag + '-diff.png'), d.png);
    if (!ok) bad++;
    const cons = neu.errors.length ? `${neu.errors.length} in new: ${neu.errors[0]!.slice(0, 80)}` : 'clean';
    rows.push(`| ${st.name} | ${theme} | ${sz[0]} | ${d.px} | ${(d.share * 100).toFixed(3)} | ${d.aa} | ${ok ? 'match' : 'DIFF'} | ${cons} |`);
    console.log(rows.at(-1));
  }
}
await b.close();
writeFileSync(join(o.out, 'summary.md'), `Visual check, ${o.old} vs ${o.new} (threshold ${o.threshold}% of pixels; sub-pixel shifts, yellow in the diff images, not counted; the save time masked)\n\n${rows.join('\n')}\n`);
console.log(`\n${bad ? bad + ' state(s) differ' : 'all states match'}; images and summary.md in ${o.out}`);
process.exit(bad ? 1 : 0);
