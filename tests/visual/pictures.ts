// Takes What's new's pictures (#989) into web/pictures: <name>-<light|dark>.webp, and <name>-<theme>-play.webp for one that
// moves. Run it when a place they show has changed:
//   cd web && bun run pictures [-- --only grid-paste,item-page]
// It starts its own server on an empty temp folder with the sample people, and a small made-up plan: nothing real is in a
// picture. The chat has emoji in it, so the machine needs a colour emoji font (Noto Color Emoji). A moving one is a WebP that plays once (decision 280): a step at a time, a picture of each, and only the part that
// changed kept, so it is as sharp and as fast on a slow computer. Needs headless Chromium, as shoot.ts does.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type * as PW from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { ENTRIES } from '../../web/src/model/news';
import { animated, type Frame } from './webp';

const ROOT = join(import.meta.dir, '..', '..'), OUT = join(ROOT, 'web', 'pictures');
const { chromium } = createRequire(join(ROOT, 'web', 'package.json'))('playwright-core') as typeof PW;
const { values: o } = parseArgs({ options: { only: { type: 'string', default: '' }, out: { type: 'string', default: OUT } } });
/** A picture's size in dots: sharp on any screen at the 480 by 300 it is shown at. */
const DOTS = [960, 600] as const, PAT = 'pat@demo.example', PORT = freePort(), URL0 = `http://127.0.0.1:${PORT}/`;
function freePort() { const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() }), p = s.port!; void s.stop(true); return p }

async function api<T>(path: string, method = 'GET', body?: unknown, who = PAT): Promise<T> {
  const r = await fetch(URL0 + 'api/' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-User': who }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return await r.json() as T;
}

// ------------------------------------------------------------------ the plan in the pictures
const day = (n: number) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7 + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };
const task = (id: string, name: string, parent: string, start: number, due: number, more: object = {}) => ({ id, type: 'task', name, parent, status: 'todo', startBy: day(start), due: day(due), ...more });
/** What each item waits on. */
const WAITS: Record<string, string[]> = { build: ['design'], card: ['build', 'pay'], mail: ['build'], phone: ['card', 'mail'], first: ['phone', 'help'] };
/** The sample people under everyday names; the server's say what each may do. */
const NAMES: Record<string, string> = { 'ada@demo.example': 'Nora Lind', [PAT]: 'Elena Ruiz', 'mo@demo.example': 'Tom Baker', 'sam@demo.example': 'Priya Shah', 'new@demo.example': 'Ben Okafor' };
/** bare: only its objective, features and tasks. wide: how wide a step is, for names shown whole; 0 leaves it to the app. */
const plan = (bare = false, wide = 0) => ({
  title: 'Booking app', subtitle: '', order: ['app', 'pay', 'call'],
  items: [
    { id: 'app', type: 'obj', name: 'Launch the booking app', parent: '' },
    { id: 'book', type: 'feat', name: 'Booking', parent: 'app', rel: 'r1' },
    task('design', 'Design the pages', 'book', -7, -2, { status: 'done', owner: 'Nora Lind', sp: 3 }),
    task('build', 'Build the pages', 'book', 0, 4, { status: 'doing', owner: 'Tom Baker', sp: 5, sprint: 'Sprint 9', notes: 'Pick a day, then a time.\nWorks on a phone first.' }),
    task('card', 'Take payments', 'book', 7, 10, { sp: 5 }),
    task('mail', 'Send receipts', 'book', 7, 9, { sp: 2 }),
    task('phone', 'Test on phones', 'book', 14, 16, { sp: 3 }),
    { id: 'go', type: 'feat', name: 'Launch', parent: 'app' },
    task('help', 'Write the help', 'go', 9, 15, { sp: 2 }),
    task('first', 'Invite first users', 'go', 18, 23, { sp: 1 }),
    { id: 'call', type: 'ms', name: 'Launch day', due: day(25) },
    { id: 'pay', type: 'ext', name: 'Payment contract', due: day(4), status: 'pending' },
  ].filter(x => !bare || x.type !== 'ms' && x.type !== 'ext').map(x => ({ ...x, deps: (WAITS[x.id] ?? []).filter(id => !bare || id !== 'pay').map(id => ({ id, type: 'FS', lag: 0, st: 'auto', note: '' })) })),
  stepW: wide ? Object.fromEntries([1, 2, 3, 4, 5].map(n => [n, wide])) : {},
  releases: bare ? [] : [{ id: 'r1', name: 'First release', target: '', status: 'planned', notes: '', due: day(25) }],
  decisions: [['Take payments by card only', 5, ['card']], ['Launch in one city first', 2, ['call']], ['Send receipts by email', 0, ['mail']]].map(([title, ago, items], i) => ({ id: 'd' + i, title, date: day(-Number(ago)), by: 'Nora Lind', decision: `${String(title)}.`, why: 'Ready for launch day.', options: '', status: 'decided', items })),
  gridViews: [{ id: 'pics', name: 'Planning', cols: [{ k: 'name', w: 210 }, { k: 'owner', w: 120 }, { k: 'due', w: 105 }], sort: [], filt: { type: ['task'] }, group: 'none' }],
});

// ------------------------------------------------------------------ taking one
/** What a scene works with. at: the picture's left and top on the page; w: how much of the page's width it shows. */
class Shot {
  at = { x: 0, y: 0 }; still = -1; frames: { png: Buffer; ms: number }[] = []; private mouse = { x: 0, y: 0 };
  constructor(readonly p: Page, readonly w: number) {}
  get h() { return this.w * DOTS[1] / DOTS[0] }
  /** Points the picture at an element: its left top corner, less dx and dy. */
  async aim(sel: string, dx = 12, dy = 12) {
    const b = await this.box(sel), v = this.p.viewportSize()!;
    this.at = { x: Math.round(Math.max(0, Math.min(v.width - this.w, b.x - dx))), y: Math.round(Math.max(0, Math.min(v.height - this.h, b.y - dy))) };
  }
  async box(sel: string) { const b = await this.p.locator(sel).first().boundingBox(); if (!b) throw new Error(`nothing to show at ${sel}`); return b }
  async mid(sel: string) { const b = await this.box(sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
  async keep(ms: number) { await this.p.waitForTimeout(60); this.frames.push({ png: await this.p.screenshot({ clip: { ...this.at, width: this.w, height: this.h } }), ms }) }
  /** The picture just kept is the one shown before Play. */
  hold() { this.still = this.frames.length - 1 }
  /** Moves the pointer there in n pictures, slower at both ends. */
  async glide(to: { x: number; y: number }, n = 10) {
    const a = this.mouse;
    for (let i = 1; i <= n; i++) { const t = i / n, e = t * t * (3 - 2 * t); await this.p.mouse.move(a.x + (to.x - a.x) * e, a.y + (to.y - a.y) * e); await this.keep(50) }
    this.mouse = to;
  }
  async start(x: number, y: number) { this.mouse = { x: this.at.x + x, y: this.at.y + y }; await this.p.mouse.move(this.mouse.x, this.mouse.y); await this.p.evaluate(() => document.documentElement.classList.add('pic-on')); await this.keep(700) }
  /** Says which keys are pressed, in the picture's corner. */
  async keys(label: string, press: string) {
    await this.p.evaluate(([t, x, y]) => { const e = document.querySelector<HTMLElement>('#pic-k')!; e.textContent = t!; e.style.cssText = `left:${x}px;top:${y}px;display:block` }, [label, this.at.x + 16, this.at.y + this.h - 48] as const);
    await this.keep(500); await this.p.keyboard.press(press); await this.p.waitForTimeout(150); await this.keep(900);
    await this.p.evaluate(() => { document.querySelector<HTMLElement>('#pic-k')!.style.display = 'none' });
  }
}
const cell = (id: string, k: string) => `#gridv td[data-id="${id}"][data-k="${k}"]`;
const size = async (p: Page, width: number, height: number) => { await p.setViewportSize({ width, height }); await p.waitForTimeout(500) };
/** Opens a view, then makes the window that size: on a narrow one the views' tabs fold into a menu. */
const tab = async (p: Page, v: string, w = 1200, h = 760) => { await p.click('#tab-' + v); await size(p, w, h) };
/** Opens the High-level roadmap, a tab that sits in the row's More menu while the row is too narrow, and builds it from the plan. */
const roadmap = async (p: Page) => {
  if (!await p.$('#tab-roadmap')) await p.click('#tab-more-btn');
  await p.click('#tab-roadmap, #tab-more [data-view=roadmap]'); await p.click('#rm-build-btn'); await p.locator('[data-rm-build]').first().click();
};

/** A picture shows the thing being done, from whole rows to whole rows, with no word cut at its top or left. w: how much
 * of the page's width it shows (its height follows). bare, wide: see plan(). */
interface Scene { w: number; bare?: boolean; wide?: number; run(s: Shot): Promise<void> }
/** Each picture by its name in model/news.ts. A scene that moves keeps its own pictures. */
const SCENES: Record<string, Scene> = {
  map: { w: 740, bare: true, wide: 240, async run(s) { await tab(s.p, 'map', 1440, 900); const c = await s.box('#grid .corner'); s.at = { x: Math.round(c.x + c.width), y: Math.round(c.y) } } },
  'gantt-links': { w: 1042, async run(s) {
    await tab(s.p, 'gantt', 1290, 900); const bar = '.tk[data-id="phone"]', to = '.tmk[data-id="call"]';
    await s.aim('.tlc', 0, 0); await s.start(880, 540);
    await s.glide(await s.mid(bar), 8); await s.glide(await s.mid(bar + ' .tlgrip'), 4); await s.keep(300); await s.p.mouse.down();
    await s.glide(await s.mid(to), 14); await s.keep(500); s.hold(); await s.p.mouse.up(); await s.p.waitForTimeout(300); await s.keep(400);
    await s.glide({ x: s.at.x + 880, y: s.at.y + 560 }, 6); await s.keep(1200);
  } },
  'grid-paste': { w: 682, async run(s) {
    await tab(s.p, 'grid', 930); await s.aim('#gridv', 0, 0); await s.start(330, 340);
    const click = async () => { await s.p.mouse.down(); await s.p.mouse.up() };
    await s.glide(await s.mid(cell('build', 'owner')), 8); await click(); await s.keep(500);
    await s.keys('Ctrl + C', 'Control+c');
    await s.glide(await s.mid(cell('card', 'owner')), 6); await click(); await s.keep(200);
    await s.p.keyboard.down('Shift'); await s.glide(await s.mid(cell('phone', 'owner')), 6); await click(); await s.p.keyboard.up('Shift'); await s.keep(400);
    await s.keys('Ctrl + V', 'Control+v'); s.hold(); await s.keep(1200);
  } },
  'item-page': { w: 812, async run(s) { await item(s) } },
  'item-map': { w: 766, bare: true, wide: 230, async run(s) { await item(s); await size(s.p, 1500, 900); await s.p.locator('#itp-b-map .board').evaluate(e => e.scrollIntoView({ block: 'center' })); await s.p.waitForTimeout(300); await s.aim('[data-isec=map]', 3, 8) } },
  'backlog-sprints': { w: 682, async run(s) {
    await tab(s.p, 'backlog', 930, 900); await s.aim('.bk-sec', 0, 52); await s.start(560, 390);
    const row = await s.mid('.bk-col >> text=Build the pages');
    await s.glide({ x: (await s.box('.bk-sec')).x + 13, y: row.y }, 8); await s.keep(300); await s.p.mouse.down();
    await s.glide(await s.mid('.bk-col >> text=Nothing planned yet'), 14); await s.keep(500); s.hold(); await s.p.mouse.up(); await s.p.waitForTimeout(500); await s.keep(1200);
  } },
  'meeting-chat': { w: 600, async run(s) { await s.p.click('#su-btn'); await s.p.click('#chat-btn'); await size(s.p, 600, 375); await s.p.locator('#chat-btn[aria-expanded=false]').click({ timeout: 2000 }).catch(() => {}); await s.p.waitForTimeout(500) } },
  'search-actions': { w: 672, async run(s) {
    await size(s.p, 1600, 700); await s.p.keyboard.press('Control+k'); await s.p.keyboard.type('take pay', { delay: 30 }); await s.p.waitForTimeout(500);
    await s.p.keyboard.press('Control+k'); await s.p.waitForTimeout(400); await s.aim('#qf', 16, 0);
    // Nothing behind it but its shade: half words at the edges say nothing.
    await s.p.addStyleTag({ content: '#root{visibility:hidden}' });
  } },
  'sidebar-search': { w: 920, async run(s) {
    await size(s.p, 920, 575); await s.p.addStyleTag({ content: '.tip{display:none!important}' }); await s.p.hover('#rail-srch');
    // The sidebar names the demo's sign-in, not the person as renamed.
    await s.p.evaluate(who => { document.documentElement.classList.add('pic-on'); document.querySelector('#me-n')!.textContent = who; document.querySelector('#avi')!.textContent = who.replace(/[^A-Z]/g, '') }, NAMES[PAT]!); await s.p.waitForTimeout(400);
  } },
  'plan-tabs': { w: 740, async run(s) { await tab(s.p, 'grid', 988, 760); await s.p.click('#tab-more-btn'); await s.p.waitForTimeout(400); await s.aim('.tabw', 14, 8) } },
  'page-links': { w: 740, async run(s) {
    await s.p.evaluate(() => { location.hash = location.hash.replace(/[^/]*$/, 'decisions') }); await size(s.p, 988, 700);
    await s.aim('.tabw', 14, 68);
    // The browser's own bar, which a picture of the page doesn't have.
    await s.p.evaluate(([x, y, w]) => { const e = document.querySelector<HTMLElement>('#pic-b')!; e.querySelector('span')!.textContent = 'chains.example/' + location.hash; e.style.cssText = `left:${x}px;top:${y}px;width:${w}px;display:flex` }, [s.at.x, s.at.y, s.w] as const);
  } },
  'dark-mode': { w: 740, async run(s) { await s.p.emulateMedia({ colorScheme: 'dark' }); await tab(s.p, 'backlog', 988, 760); await s.aim('.tabw', 14, 8) } },
  'undo-stays': { w: 860, async run(s) {
    await roadmap(s.p);
    await size(s.p, 860, 537); await s.p.waitForTimeout(4500); await s.p.evaluate(() => document.documentElement.classList.add('pic-msg'));
    for (const what of ['Launch day', 'Payment contract']) { await s.p.locator(`[data-rm][role=button][aria-label*="${what}"]`).focus(); await s.p.keyboard.press('Delete'); await s.p.waitForTimeout(400) }
    s.at = { x: 0, y: 0 };
  } },
  'roadmap-export': { w: 852, async run(s) {
    await roadmap(s.p);
    await size(s.p, 1100, 760); await s.p.click('#rm-exp-btn'); await s.p.waitForTimeout(300); await s.aim('#rm .pph');
  } },
};
async function item(s: Shot) {
  await s.p.evaluate(() => { location.hash = `#item/${localStorage.getItem('planner.last')}/card` }); await s.p.waitForSelector('#itp-h');
  await size(s.p, 1060, 760); await s.aim('#itp-h', 14, 146);
}

// ------------------------------------------------------------------ writing them
declare global { interface Window { /** The picture before, in the page that encodes them. */ prev?: ImageData } }
/** Pictures into WebP, in a blank page: lossless or lossy, whichever is smaller. Every one but the first keeps only the
 * rectangle that changed; one where nothing did adds its time to the one before. */
async function encode(blank: Page, frames: Shot['frames']): Promise<Frame[]> {
  await blank.evaluate(() => { window.prev = undefined });
  const out: Frame[] = [];
  for (const f of frames) {
    const r = await blank.evaluate(async b64 => {
      const w = window, img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0);
      const now = g.getImageData(0, 0, c.width, c.height), a = new Uint32Array(now.data.buffer), was = w.prev && new Uint32Array(w.prev.data.buffer);
      let x0 = 0, y0 = 0, x1 = c.width, y1 = c.height;
      if (was) {
        x0 = c.width; y0 = c.height; x1 = 0; y1 = 0;
        for (let i = 0; i < a.length; i++) if (a[i] !== was[i]) { const x = i % c.width, y = (i - x) / c.width; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1) }
        if (x1 <= x0) return null;
        x0 -= x0 % 2; y0 -= y0 % 2;
      }
      w.prev = now;
      const part = new OffscreenCanvas(x1 - x0, y1 - y0); part.getContext('2d')!.drawImage(c, -x0, -y0);
      const all = await Promise.all([1, .82].map(quality => part.convertToBlob({ type: 'image/webp', quality }))), best = all.sort((m, n) => m.size - n.size)[0]!;
      let bin = ''; for (const n of new Uint8Array(await best.arrayBuffer())) bin += String.fromCharCode(n);
      return { b64: btoa(bin), x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }, f.png.toString('base64'));
    if (r) out.push({ webp: Buffer.from(r.b64, 'base64'), x: r.x, y: r.y, w: r.w, h: r.h, ms: f.ms }); else out.at(-1)!.ms += f.ms;
  }
  return out;
}

const data = mkdtempSync(join(tmpdir(), 'chains-pictures-'));
const server = Bun.spawn(['bun', 'run', 'server/main.ts', '--port', String(PORT), '--data', data, '--demo-users'], { cwd: ROOT, stdout: 'pipe', stderr: 'inherit' });
let b: Browser | undefined;
/** Its own word that it runs: an answer on the port could come from another server, whose people this would rename. */
async function started() {
  const out = server.stdout.getReader();
  for (let said = ''; !said.includes('running at');) { const { done, value } = await out.read(); if (done) throw new Error('the server for the pictures did not start'); said += Buffer.from(value).toString() }
  out.releaseLock();
}
try {
  await started();
  b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  const teams = await api<{ id: number }[]>('teams'), team = teams[0]!.id;
  for (const x of await api<{ id: number; login: string; rev: number }[]>('people')) if (NAMES[x.login]) await api('people/' + x.id, 'PATCH', { name: NAMES[x.login], rev: x.rev }, 'ada@demo.example');
  const room = 'chat/standup:' + team, ADA = 'ada@demo.example', MO = 'mo@demo.example', SAM = 'sam@demo.example';
  for (const [who, text, ...likes] of [[ADA, 'The payment contract is signed 🎉', ['🎉', PAT, MO, SAM], ['👍', PAT]], [MO, 'Then I can start on payments today', ['👍', ADA, PAT]], [SAM, 'I can test it on my phone on Thursday 📱', ['❤️', MO]]] as [string, string, ...string[][]][]) {
    const id = (await api<{ messages: { id: number }[] }>(room, 'POST', { text }, who)).messages.at(-1)!.id;
    for (const [emoji, ...by] of likes) for (const x of by) await api(`${room}/${id}/reactions`, 'POST', { emoji, on: true }, x);
  }
  const want = o.only ? o.only.split(',') : [...new Set(ENTRIES.flatMap(e => e.pictures.map(p => p.name)))];
  const moves = new Map(ENTRIES.flatMap(e => e.pictures.map(p => [p.name, p.moves ?? 0] as const)));
  mkdirSync(o.out, { recursive: true });
  const blank = await b.newPage();
  for (const name of want) for (const theme of ['light', 'dark'] as const) {
    const scene = SCENES[name]; if (!scene) throw new Error(`no scene called ${name}`);
    const { id } = await api<{ id: string }>('plans', 'POST', { name: 'Booking app', data: plan(scene.bare, scene.wide) });
    await api('plans/' + id, 'PATCH', { team });
    const ctx = await b.newContext({ viewport: { width: 2000, height: 900 }, deviceScaleFactor: DOTS[0] / scene.w, reducedMotion: 'reduce', colorScheme: theme });
    await ctx.addInitScript(([who, plan, today]) => {
      localStorage.setItem('planner.demo', who); localStorage.setItem('planner.last', plan);
      for (let p = 0; p < 10; p++) { const k = p ? p + '.' : ''; localStorage.setItem(`planner.gview.${k}${plan}`, 'pics'); localStorage.setItem(`planner.last.${p}`, plan); localStorage.setItem(`planner.newslater.${p}`, today) }
      document.addEventListener('DOMContentLoaded', () => {
        const css = document.createElement('style');
        // A headless page draws no pointer: this one follows the mouse. The keys said to be pressed stand in the corner.
        css.textContent = `#pic-c,#pic-k,#pic-b{position:fixed;z-index:2147483647;pointer-events:none;display:none}html.pic-on #pic-c{display:block}
          #pic-b{height:52px;box-sizing:border-box;align-items:center;gap:14px;padding:0 16px;background:var(--raised);border-bottom:1px solid var(--line);color:var(--ink);font:18px var(--font)}
          #pic-b b{font-weight:400}#pic-b span{flex:1;padding:7px 14px;border-radius:99px;background:var(--wash);font-size:14px;white-space:nowrap;overflow:hidden}
          #pic-k{padding:6px 12px;border-radius:8px;background:#1c2024;color:#fff;font:500 14px var(--font);box-shadow:0 2px 8px #0006}.toasts:not(.pic-msg .toasts),#demo-bar{display:none!important}`;
        document.head.append(css);
        const c = document.createElement('div'), k = document.createElement('div'); c.id = 'pic-c'; k.id = 'pic-k';
        c.innerHTML = '<svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2v18l5-4.5 3.2 7.5 3.6-1.6-3.2-7.2H18z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        const b = document.createElement('div'); b.id = 'pic-b'; b.innerHTML = '<b>←</b><b>→</b><span></span><b>☆</b>';
        document.body.append(c, k, b);
        document.addEventListener('pointermove', e => { c.style.left = e.clientX - 2 + 'px'; c.style.top = e.clientY - 2 + 'px' }, true);
      });
    }, [PAT, id, day((new Date().getDay() + 6) % 7)] as const);
    const p = await ctx.newPage(), s = new Shot(p, scene.w);
    await p.goto(URL0); await p.waitForSelector('#tal .ptx'); await p.waitForTimeout(500);
    await scene.run(s).catch(async (e: unknown) => { await p.screenshot({ path: join(o.out, `failed-${name}.png`) }); throw e });
    const move = s.frames.length > 0;
    if (move !== !!moves.get(name)) throw new Error(`${name} ${move ? 'moves' : 'is still'}, and model/news.ts says otherwise`);
    if (!move) { await s.keep(0); s.hold() }
    // A clip opens on its still, so pressing Play doesn't jump, and rests on what came of it.
    const face = s.frames[s.still]!, still = await encode(blank, [face]), file = join(o.out, `${name}-${theme}`);
    writeFileSync(file + '.webp', still[0]!.webp);
    let said = `${name}-${theme}: ${Math.round(still[0]!.webp.length / 1024)} KB`;
    if (move) { const f = await encode(blank, [{ ...face, ms: 500 }, ...s.frames]), clip = animated(...DOTS, f); writeFileSync(file + '-play.webp', clip); said += `, moving ${Math.round(clip.length / 1024)} KB, ${f.length} pictures, ${(f.reduce((n, x) => n + x.ms, 0) / 1000).toFixed(1)} s` }
    console.log(said);
    await ctx.close();
    // Out of the sidebar of the next one.
    await api('plans/' + id, 'PATCH', { archived: true });
  }
} finally { await b?.close(); server.kill(); await server.exited; rmSync(data, { recursive: true, force: true }) }
