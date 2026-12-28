// Shared by the smokes (smoke.mjs, smoke-more.mjs, smoke-team.mjs): the server they run against, field helpers, and waits on a condition,
// never a fixed time (#159); the page's short timeouts are fast-forwarded rather than waited out (#351).
import {spawn, spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import net from 'node:net';
import {createRequire} from 'node:module';
import {VirtualConsole} from 'jsdom';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const freePort = () => new Promise(r => {const s = net.createServer().listen(0, () => {const p = s.address().port; s.close(() => r(p))})});
// As tests/api/helpers.ts: a quoted part may hold spaces.
const shellSplit = s => [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3]);

/** Starts the server from source (after building web/dist) or PLANNER_SERVER_CMD, on a throwaway data folder. The free
 *  port is released before the server binds it, so another process can take it first: the server then exits with
 *  EADDRINUSE and we try a new port. Its own "running at …:<port>" line (printed even with PLANNER_QUIET) says it's ours. Returns
 *  {origin, data, stop}: data is the throwaway data folder. */
export async function startServer(prefix, args = []) {
  // Memory-backed when there is one: SQLite commits fsync, and a slow disk makes every save slow.
  const data = mkdtempSync(join(existsSync('/dev/shm') ? '/dev/shm' : tmpdir(), prefix));
  const bun = process.env.BUN || 'bun', env = {...process.env, PLANNER_QUIET: '1', BUN_OFFLOAD: '0'};
  let cmd = shellSplit(process.env.PLANNER_SERVER_CMD || '');
  if (!cmd.length) {
    // run.mjs builds once for both smokes, so their builds don't race on web/dist.
    if (!process.env.SMOKE_BUILT && spawnSync(bun, [join(ROOT, 'web', 'scripts', 'build.ts')], {env, stdio: 'inherit'}).status !== 0) throw new Error('web build failed');
    cmd = [bun, 'run', join(ROOT, 'server', 'main.ts')];
  } else if (cmd[0].includes('/')) cmd[0] = resolve(cmd[0]);
  const drop = () => rmSync(data, {recursive: true, force: true});
  for (let attempt = 0; ; attempt++) {
    const port = await freePort();
    const srv = spawn(cmd[0], [...cmd.slice(1), '--port', String(port), '--data', data, ...args], {cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe']});
    let out = '', err = '', exited = false;
    // Read both pipes for the server's whole life so they never fill.
    srv.stdout.on('data', d => {out += d});
    srv.stderr.on('data', d => {err += d});
    srv.on('exit', () => {exited = true});
    const want = new RegExp(`running at http://\\S+:${port}\\b`);
    let up;
    try {up = await until(() => want.test(out) ? 'up' : exited && 'exited', 'the server to start', 20000)}
    catch (e) {srv.kill(); drop(); throw new Error(`${e.message}\n${err}`)}
    if (up === 'up') {out = ''; return {origin: `http://127.0.0.1:${port}/`, data, stop: () => {srv.kill(); drop()}}}
    // Let stderr finish arriving after the exit.
    await new Promise(r => srv.stderr.readableEnded ? r() : srv.stderr.once('end', r));
    if (attempt < 4 && err.includes('EADDRINUSE')) continue;
    drop();
    throw new Error('the server did not start: ' + err);
  }
}

/** A page's fetch, sent by Node to the server at base. Node's fetch refuses an AbortSignal made in the jsdom window
 *  (Node 26: "Expected signal to be an instance of AbortSignal"), so the page's signal is passed on as Node's own (#576). */
export const pageFetch = base => (u, o) => {
  const s = o?.signal;
  if (!s) return fetch(new URL(u, base), o);
  const ac = new AbortController();
  if (s.aborted) ac.abort(s.reason);
  else s.addEventListener('abort', () => ac.abort(s.reason), {once: true});
  return fetch(new URL(u, base), {...o, signal: ac.signal});
};

/** jsdom can't reload a page. For JSDOM's virtualConsole: asked() says whether the page tried to, other errors are logged. */
export function reloads() {
  let hit = false;
  const virtualConsole = new VirtualConsole().sendTo(console, {omitJSDOMErrors: true});
  virtualConsole.on('jsdomError', e => {if (e.type === 'not implemented' && e.message.includes('navigation')) hit = true; else console.error(e.stack, e.detail)});
  return {virtualConsole, asked: () => hit};
}
/** What window w's browser has stored, to put in the page that loads after it. */
export const stored = w => {const all = s => Object.fromEntries(Object.keys(s).map(k => [k, s.getItem(k)])); return {local: all(w.localStorage), session: all(w.sessionStorage)}};
export const restore = (w, s) => {for (const [k, v] of Object.entries(s.local)) w.localStorage.setItem(k, v); for (const [k, v] of Object.entries(s.session)) w.sessionStorage.setItem(k, v)};
/** A date as a date box shows it: always with its year (decision 267); '' for none. */
export const boxTxt = d => d && new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
/** A YYYY-MM-DD day as the page writes it (#611): its year only when it isn't the current one. */
export const dateTxt = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC', ...(+d.slice(0, 4) === new Date().getFullYear() ? {} : {year: 'numeric'})});

/** Field helpers for window w. React tracks field values, so a value goes through the prototype's setter, then the
 *  event the page listens for. A Select (ui/fields.tsx) is driven as a person would: its button, then the option. */
export function fields(w) {
  const d = w.document;
  const setVal = (el, v) => Object.getOwnPropertyDescriptor((el.tagName === 'SELECT' ? w.HTMLSelectElement : el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement : w.HTMLInputElement).prototype, 'value').set.call(el, v);
  const typeTo = (el, v) => {el.focus(); setVal(el, v); el.dispatchEvent(new w.Event('input', {bubbles: true}))};
  const commit = (el, v) => {el.focus(); setVal(el, v); el.dispatchEvent(new w.Event('change', {bubbles: true}))};
  const pick = async (el, v) => {
    el.click(); await settle();
    const o = [...d.querySelectorAll('.sel-m [role=option]')].find(o => o.dataset.v === v);
    if (o) o.click(); else d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
    await settle();
  };
  return {setVal, typeTo, commit, pick};
}

// Waits:
//
// instrument(w), called in JSDOM's beforeParse, counts the page's pending work: fetches until their body is read,
// timeouts of up to 8 s, and animation frames. Longer timeouts are the 10 s polls; nothing waits on them, since a
// check never needs the poll. settle() returns once nothing is pending
// on any open page and the DOM has stopped changing for a few turns of the event loop. It leaves out the 900 ms
// autosave debounce, so checks of the page don't each wait out a save; saved() waits for it and the save request too.
//
// Tracked timeouts are fast-forwarded, never waited out in real time (#351): once no page has a request or frame
// pending and the DOM has stopped changing, the timeout due soonest runs at once, then the wait goes on. settle() and
// until() by default only fast-forward timeouts shorter than the autosave's, so they never start a save; saved() runs
// that too, and an until() given a longer upTo runs a toast's or a live poll's timeout rather than waiting it out.
// A check that something has not happened yet (a tooltip's delay) looks before it waits. Each page's performance.now()
// and Date.now() move on by the time skipped. Requests always finish before short timeouts run, so a race between a
// timeout and a reply is never exercised here.
// The limit is generous: on a starved CPU (load far above the core count) one request or render can take over 10 s,
// while a page that never settles still fails, just later.

const TRACKED_MS = 8000, SAVE_MS = 1000, AUTOSAVE_MS = 900, TIMEOUT = 60000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const turn = () => new Promise(r => setImmediate(r));
const live = new Set();

// jsdom's selector engine, nwsapi, keeps 1000 compiled selectors. getComputedStyle, which the page's menus and popovers
// call often, matches all of app.css's 2000-odd selectors, so the cache never hit and each call compiled them all
// again: most of a smoke's time. Each page's engines get caches without a limit.
const {implForWrapper} = createRequire(createRequire(import.meta.url).resolve('jsdom'))('./jsdom/living/generated/utils.js');
const hooked = new WeakSet();
const unbounded = api => {
  for (const k of ['matchLambdas', 'selectLambdas', 'matchResolvers', 'selectResolvers']) {
    const m = new Map();
    hooked.add(api[k]);
    Object.assign(api[k], {get: x => m.get(x), has: x => m.has(x), set: (x, v) => (m.set(x, v), v), clear: () => m.clear(), size: () => m.size});
  }
  return api;
};

export function instrument(w) {
  const doc = implForWrapper(w.document);
  for (const k of ['_nwsapi', '_nwsapiDontThrow']) {
    let api;
    Object.defineProperty(doc, k, {configurable: true, get: () => api, set: v => {api = unbounded(v)}});
  }
  // A jsdom upgrade that renames these would quietly make the smokes slow again; the first query says so instead.
  w.document.querySelector = function (...a) {
    delete this.querySelector;
    const r = this.querySelector(...a);
    if (!hooked.has(doc._nwsapi?.selectResolvers)) throw new Error('tests/ui/lib.mjs: jsdom no longer keeps its selector engine in document._nwsapi; update unbounded() for this jsdom');
    return r;
  };
  // getComputedStyle, which Floating UI and Radix call for layout jsdom doesn't have, matches every rule in app.css
  // after each DOM change, and nwsapi answers a :has() by walking the whole document: over half a smoke's CPU. Those
  // rules only adjust spacing and layout no check reads, so the page's copy of app.css drops them.
  w.addEventListener('load', () => {
    const prune = list => {for (let i = list.cssRules.length - 1; i >= 0; i--) {const r = list.cssRules[i]; if (r.cssRules) prune(r); else if (r.selectorText?.includes(':has(')) list.deleteRule(i)}};
    for (const s of w.document.styleSheets) prune(s);
    doc._styleCache = null;
  });
  // The page's clock: real time plus what fast-forwarding skipped, so its own time checks (a tooltip's skip window, the
  // G-then-key window, poll intervals) see the time a real wait would have taken.
  const pn = w.performance.now.bind(w.performance), dn = w.Date.now;
  w.performance.now = () => pn() + busy.skip;
  w.Date.now = () => Math.floor(dn() + busy.skip);
  const busy = w.__busy = {skip: 0, fetch: 0, timers: new Map(), raf: new Set(), muts: 0};
  live.add(w); const close = w.close; w.close = () => {live.delete(w); close.call(w)};
  // A reply that lands after its page closed goes nowhere, as in a browser: its poller would crash on the missing document.
  const open = p => new Promise((yes, no) => {p.then(r => live.has(w) && yes(r), e => live.has(w) && no(e))});
  const read = r => {for (const m of ['json', 'text', 'arrayBuffer', 'blob']) {const f = r[m].bind(r); r[m] = () => {busy.fetch++; return open(f().finally(() => busy.fetch--))}} return r};
  const f = w.fetch;
  w.fetch = (...a) => {busy.fetch++; return open(f(...a).then(read).finally(() => busy.fetch--))};
  const st = w.setTimeout, ct = w.clearTimeout;
  w.setTimeout = (fn, ms = 0, ...a) => {
    if (typeof fn !== 'function' || +ms > TRACKED_MS) return st.call(w, fn, ms, ...a);
    const run = () => {busy.timers.delete(id); fn(...a)};
    const id = st.call(w, run, ms);
    busy.timers.set(id, {ms: +ms || 0, due: w.performance.now() + (+ms || 0), run}); return id;
  };
  w.clearTimeout = id => {busy.timers.delete(id); ct.call(w, id)};
  // Runs a tracked timeout now; an error in it reaches the page's error listeners, as it would from the real timer.
  busy.fire = id => {
    const t = busy.timers.get(id); ct.call(w, id);
    busy.skip += Math.max(0, t.due - w.performance.now());
    try {t.run()} catch (e) {w.dispatchEvent(new w.ErrorEvent('error', {message: e?.message ?? String(e), error: e}))}
  };
  const ra = w.requestAnimationFrame, ca = w.cancelAnimationFrame;
  if (ra) {
    w.requestAnimationFrame = fn => {const id = ra.call(w, t => {busy.raf.delete(id); fn(t)}); busy.raf.add(id); return id};
    w.cancelAnimationFrame = id => {busy.raf.delete(id); ca.call(w, id)};
  }
  w.addEventListener('DOMContentLoaded', () => new w.MutationObserver(l => {busy.muts += l.length}).observe(w.document, {subtree: true, childList: true, attributes: true, characterData: true}));
}

const pages = () => [...live].map(w => w.__busy);
const muts = () => pages().reduce((n, b) => n + b.muts, 0);
const active = () => pages().some(b => b.fetch || b.raf.size);
const pending = (b, upTo) => {
  const t = [...b.timers.values()].filter(t => t.ms <= upTo).map(t => t.ms);
  return [b.fetch && `${b.fetch} request(s)`, t.length && `timeouts of ${t.join(', ')} ms`, b.raf.size && `${b.raf.size} animation frame(s)`].filter(Boolean).join(', ');
};

/** Runs the tracked timeout of up to upTo ms due soonest on any page; false if there is none. */
function fastForward(upTo) {
  let best;
  for (const w of live) {
    const b = w.__busy, now = w.performance.now();
    for (const [id, t] of b.timers) if (t.ms <= upTo && (!best || t.due - now < best.left)) best = {b, id, left: t.due - now};
  }
  if (!best) return false;
  best.b.fire(best.id); return true;
}

/** One step of a wait. Requests and frames run in real time, so it sleeps a little rather than spin; otherwise a turn
 *  of the event loop, and once the DOM has held still for one, the soonest timeout. True when nothing is pending. */
let lastMuts = -1;
async function step(upTo) {
  if (active()) {await sleep(2); lastMuts = -1; return false}
  await turn(); await sleep(0);
  const m = muts(), still = m === lastMuts; lastMuts = m;
  if (active() || !still) return false;
  return !fastForward(upTo);
}

/** Reports, once each, the ids two elements on a page share: a label, aria-controls or a click may then mean the wrong one.
 *  Every wait ends with it, so it sees whatever the smokes open. It goes to console.error, which each smoke fails on. */
function sameIds() {
  for (const w of live) {
    const b = w.__busy; if (b.seen === b.muts || !w.document?.body) continue;
    b.seen = b.muts;
    const by = new Map();
    for (const e of w.document.querySelectorAll('[id]')) {
      const was = by.get(e.id); if (!was) {by.set(e.id, e); continue}
      if ((b.twice ??= new Set()).has(e.id)) continue;
      const say = x => `${x.tagName.toLowerCase()}${x.className && typeof x.className === 'string' ? '.' + x.className.trim().split(/\s+/).join('.') : ''} in ${x.parentElement?.closest('[id]')?.id ?? 'the page'}`;
      b.twice.add(e.id); w.console.error(`two elements have the id ${e.id}: ${say(was)}; ${say(e)}`);
    }
  }
}

async function quiet(label, upTo, timeout) {
  const t0 = Date.now(), busy = () => pages().map(b => pending(b, upTo)).filter(Boolean).join('; ');
  lastMuts = -1;
  for (let n = 0; n < 3;) {
    n = await step(upTo) ? n + 1 : 0;
    if (Date.now() - t0 > timeout) throw new Error(`waited ${timeout} ms for ${label}; still pending: ${busy() || 'DOM changes'}`);
  }
  sameIds();
}

/** Resolves once no open page has pending requests, short timeouts or frames, and their DOM is still for three turns. */
export const settle = (label = 'the page to settle', timeout = TIMEOUT) => quiet(label, AUTOSAVE_MS - 1, timeout);
/** As settle, and the autosave has also run and reached the server. */
export const saved = (label = 'the autosave', timeout = TIMEOUT) => quiet(label, SAVE_MS, timeout);

/** Resolves with fn()'s value once it is truthy, fast-forwarding timeouts as settle() does, or those up to upTo ms;
 *  fails naming what it waited for. */
export async function until(fn, label, timeout = TIMEOUT, upTo = AUTOSAVE_MS - 1) {
  const t0 = Date.now();
  lastMuts = -1;
  for (;;) {
    const v = await fn(); if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`waited ${timeout} ms for ${label}`);
    if (await step(upTo)) await sleep(5);
  }
}
