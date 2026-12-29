// How long the Grid, the Backlog and the Gantt take on big plans, in two versions of the app side by side (#1092):
//   bun run bench:lists [-- <old git ref>] [--new <git ref>] [--runs 5] [--items 200,1000] [--only grid,backlog]
// old: where this branch left origin/main unless given. new: the files as they are now unless given. A version from git is
// built in a folder of its own under web/node_modules/.cache/lists, kept for the next time. Both run at once and are timed in
// turn, so the machine's other work hits both alike. The numbers are the page's processor milliseconds. Needs headless
// Chromium, as shoot.ts does.
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type * as PW from 'playwright-core';
import type { Page } from 'playwright-core';
import { bigPlan } from '../ui/big-plan.mjs';

const ROOT = join(import.meta.dir, '..', '..'), CACHE = join(ROOT, 'web', 'node_modules', '.cache', 'lists');
const { chromium } = createRequire(join(ROOT, 'web', 'package.json'))('playwright-core') as typeof PW;
const { values: o, positionals } = parseArgs({ allowPositionals: true, options: {
  new: { type: 'string' }, runs: { type: 'string', default: '5' }, items: { type: 'string', default: '200,1000' }, only: { type: 'string', default: 'grid,backlog,gantt' },
} });
const JSON_H = { 'Content-Type': 'application/json' };

function run(cmd: string[], cwd: string) {
  const r = Bun.spawnSync(cmd, { cwd, stderr: 'pipe', env: { ...process.env, BUN_OFFLOAD: '0' } });
  if (!r.success) throw new Error(`${cmd.join(' ')}: ${r.stderr.toString() || r.stdout.toString()}`);
  return r.stdout.toString().trim();
}
function freePort() { const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() }), p = s.port!; void s.stop(true); return p }

/** A version from git in a folder of its own, with this checkout's packages when it has the same ones. */
function checkout(commit: string) {
  const dir = join(CACHE, commit), ready = join(dir, '.ready'), tar = dir + '.tar'; if (existsSync(ready)) return dir;
  mkdirSync(dir, { recursive: true });
  run(['git', 'archive', '-o', tar, commit], ROOT); run(['tar', 'xf', tar, '-C', dir], ROOT);
  const lock = (d: string) => readFileSync(join(d, 'web', 'bun.lock'), 'utf8'), mods = join(dir, 'web', 'node_modules');
  if (lock(dir) !== lock(ROOT)) run([process.execPath, 'install', '--frozen-lockfile'], join(dir, 'web'));
  else if (!existsSync(mods)) symlinkSync(join(ROOT, 'web', 'node_modules'), mods);
  writeFileSync(ready, ''); return dir;
}
/** Builds the page in dir and starts its server. */
async function serve(dir: string, name: string) {
  run([process.execPath, join(dir, 'web', 'scripts', 'build.ts')], dir);
  const url = `http://127.0.0.1:${freePort()}/`, data = join(CACHE, name + '-data'); mkdirSync(data, { recursive: true });
  const srv = Bun.spawn([process.execPath, 'run', 'server/main.ts', '--port', new URL(url).port, '--data', data], { cwd: dir, stdout: 'ignore', stderr: 'ignore', env: { ...process.env, PLANNER_QUIET: '1', BUN_OFFLOAD: '0' } });
  for (let i = 0; ; i++) {
    if (await fetch(url).then(r => r.ok, () => false)) return { url, stop: () => { srv.kill() } };
    if (i > 200 || srv.exitCode !== null) { srv.kill(); throw new Error(`the server for ${name} did not start`) }
    await Bun.sleep(100);
  }
}

/** What is timed in each view, after opening it twice: each step's name, how to get ready, what to do and how often. */
interface Step { name: string; ready?: (p: Page) => Promise<unknown>; act: (p: Page) => Promise<unknown>; times?: number }
const key = (k: string) => (p: Page) => p.keyboard.press(k);
const click = (p: Page, sel: string) => p.evaluate(s => { document.querySelector<HTMLElement>(s)!.click() }, sel);
const VIEWS: Record<string, { row: string; steps: Step[] }> = {
  grid: { row: '#gridv td[data-id]', steps: [
    { name: 'One arrow key', ready: p => p.locator('#gridv td[data-k=owner]').nth(3).click(), act: key('ArrowDown'), times: 20 },
    { name: 'One letter', act: key('a'), times: 10 },
    { name: 'Save a cell', act: key('Enter') },
  ] },
  backlog: { row: '#bkv .bk-row', steps: [
    { name: 'One arrow key', ready: p => p.locator('#bkv .bk-name').nth(2).focus(), act: key('ArrowDown'), times: 20 },
    { name: 'Move a task', act: key('Shift+ArrowUp') },
  ] },
  gantt: { row: '#ganttv .tll[data-id]', steps: [{ name: 'One Tab', ready: p => p.locator('#ganttv .tll').nth(3).focus(), act: key('Tab'), times: 10 }] },
};
const WHEEL: Step = { name: 'One turn of the wheel', ready: p => p.mouse.move(700, 500), act: async p => { await p.mouse.wheel(0, 400); await p.evaluate(() => new Promise(r => requestAnimationFrame(r))) }, times: 30 };

/** One run of a view: the page's processor time for each step, in ms. */
async function time(b: PW.Browser, url: string, view: string, items: number) {
  const v = VIEWS[view]!, got: Record<string, number> = {}, name = `Bench ${items}`;
  const { id } = await (await fetch(url + 'api/plans', { method: 'POST', headers: JSON_H, body: JSON.stringify({ name, data: { ...bigPlan(items), title: name } }) })).json() as { id: string };
  const ctx = await b.newContext({ viewport: { width: 1750, height: 900 } }); ctx.setDefaultTimeout(60000);
  try {
    const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p); await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
    const spent = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration')!.value * 1000;
    const step = async ({ name, ready, act, times = 1 }: Step) => {
      await ready?.(p); const t = await spent(); for (let i = 0; i < times; i++) await act(p);
      await p.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(r)))); got[name] = (await spent() - t) / times;
    };
    const open = async (p: Page) => { await click(p, '#tab-' + view); await p.waitForSelector(v.row) };
    await p.addInitScript(id => { localStorage.setItem('planner.last', id) }, id);
    await p.goto(url); await p.waitForFunction(n => document.querySelector<HTMLInputElement>('#ttl')?.value === n, name); await p.waitForTimeout(800);
    await step({ name: 'Open', act: open }); await click(p, '#tab-rel'); await p.waitForTimeout(500);
    await step({ name: 'Open again', act: open }); await p.waitForTimeout(300);
    got['Page elements'] = await p.evaluate(() => document.querySelectorAll('*').length);
    for (const s of [...v.steps, WHEEL]) await step(s);
  } finally {
    await ctx.close(); const at = url + 'api/plans/' + id;
    await fetch(at, { method: 'PATCH', headers: JSON_H, body: '{"archived":true}' }); await fetch(at, { method: 'DELETE', headers: JSON_H, body: '{}' });
  }
  return got;
}
const num = (n: number) => n < 20 ? n.toFixed(1) : Math.round(n).toLocaleString('en-US');
const mid = (l: number[]) => { const s = [...l].sort((a, b) => a - b), a = s[0]!, z = s.at(-1)!; return num(s[s.length >> 1]!) + (a === z ? '' : ` (${num(a)}–${num(z)})`) };

const servers: { url: string; stop: () => void }[] = [], old = positionals[0] ?? run(['git', 'merge-base', 'HEAD', 'origin/main'], ROOT);
let browser: PW.Browser | undefined;
try {
  const commit = (ref: string) => run(['git', 'rev-parse', '--short', ref + '^{commit}'], ROOT), names = [commit(old), o.new ? commit(o.new) : 'this checkout'];
  const sizes = o.items.split(',').map(Number), runs = +o.runs, views = o.only.split(',');
  for (const v of views) if (!VIEWS[v]) throw new Error(`--only takes ${Object.keys(VIEWS).join(', ')}, not ${v}`);
  servers.push(await serve(checkout(names[0]!), 'old')); servers.push(await serve(o.new ? checkout(names[1]!) : ROOT, 'new'));
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
  for (const view of views) {
    const got = sizes.map(() => servers.map((): Record<string, number[]> => ({}))), lost: string[] = [];
    for (let r = 0; r < runs; r++) for (const [i, n] of sizes.entries()) for (const [k, s] of servers.entries()) {
      console.error(`${view}: run ${r + 1} of ${runs}, ${n} items, ${names[k]}`);
      try { for (const [what, ms] of Object.entries(await time(browser, s.url, view, n))) (got[i]![k]![what] ??= []).push(ms) }
      catch (e) { lost.push(`${n} items, ${names[k]}, run ${r + 1}: ${String(e).split('\n')[0]}`) }
    }
    const steps = Object.keys(got.flat().find(g => g.Open) ?? {}), cell = (l?: number[]) => l ? mid(l) : '–';
    console.log(`\n### ${view[0]!.toUpperCase()}${view.slice(1)}: ${names.join(' → ')}, processor ms, middle of ${runs} (lowest–highest)\n`);
    console.log(`| | ${sizes.map(n => names.map(x => `${n} items, ${x}`).join(' | ')).join(' | ')} |\n|---|${'---|'.repeat(sizes.length * 2)}`);
    for (const s of steps) console.log(`| ${s} | ${got.map(g => g.map(x => cell(x[s])).join(' | ')).join(' | ')} |`);
    for (const l of lost) console.log(`\nNot counted: ${l}`);
  }
} finally {
  await browser?.close(); for (const s of servers) s.stop();
}
