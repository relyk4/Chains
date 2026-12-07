// Shared by smoke.mjs and smoke-team.mjs: the server they run against, field helpers, and waits on a condition,
// never a fixed time (#159).
import {spawn, spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import net from 'node:net';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const freePort = () => new Promise(r => {const s = net.createServer().listen(0, () => {const p = s.address().port; s.close(() => r(p))})});
// As tests/api/helpers.ts: a quoted part may hold spaces.
const shellSplit = s => [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3]);

/** Starts the server from source (after building web/dist) or PLANNER_SERVER_CMD, on a throwaway data folder. The free
 *  port is released before the server binds it, so another process can take it first: the server then exits with
 *  EADDRINUSE and we try a new port. Its own "running at …:<port>" line (printed even with PLANNER_QUIET) says it's ours. */
export async function startServer(prefix, args = []) {
  // Memory-backed when there is one: SQLite commits fsync, and a slow disk makes every save slow.
  const data = mkdtempSync(join(existsSync('/dev/shm') ? '/dev/shm' : tmpdir(), prefix));
  const bun = process.env.BUN || 'bun', env = {...process.env, PLANNER_QUIET: '1', BUN_OFFLOAD: '0'};
  let cmd = shellSplit(process.env.PLANNER_SERVER_CMD || '');
  if (!cmd.length) {
    if (spawnSync(bun, [join(ROOT, 'web', 'scripts', 'build.ts')], {env, stdio: 'inherit'}).status !== 0) throw new Error('web build failed');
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
    if (up === 'up') {out = ''; return {origin: `http://127.0.0.1:${port}/`, stop: () => {srv.kill(); drop()}}}
    // Let stderr finish arriving after the exit.
    await new Promise(r => srv.stderr.readableEnded ? r() : srv.stderr.once('end', r));
    if (attempt < 4 && err.includes('EADDRINUSE')) continue;
    drop();
    throw new Error('the server did not start: ' + err);
  }
}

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
// timeouts of up to a second, and animation frames. Longer timeouts are the 10 s polls, toasts and the 3.5 s "click
// again" arming; nothing waits on them, since a check never needs the poll. settle() returns once nothing is pending
// on any open page and the DOM has stopped changing for a few turns of the event loop. It leaves out the 900 ms
// autosave debounce, so checks of the page don't each wait out a save; saved() waits for it and the save request too.
// The limit is generous: on a starved CPU (load far above the core count) one request or render can take over 10 s,
// while a page that never settles still fails, just later.

const TRACKED_MS = 1000, AUTOSAVE_MS = 900, TIMEOUT = 60000;
const turn = () => new Promise(r => setImmediate(r));
const live = new Set();

export function instrument(w) {
  const busy = w.__busy = {fetch: 0, timers: new Map(), raf: new Set(), muts: 0};
  live.add(w); const close = w.close; w.close = () => {live.delete(w); close.call(w)};
  const read = r => {for (const m of ['json', 'text', 'arrayBuffer', 'blob']) {const f = r[m].bind(r); r[m] = () => {busy.fetch++; return f().finally(() => busy.fetch--)}} return r};
  const f = w.fetch;
  w.fetch = (...a) => {busy.fetch++; return f(...a).then(read).finally(() => busy.fetch--)};
  const st = w.setTimeout, ct = w.clearTimeout;
  w.setTimeout = (fn, ms = 0, ...a) => {
    if (typeof fn !== 'function' || +ms > TRACKED_MS) return st.call(w, fn, ms, ...a);
    const id = st.call(w, (...x) => {busy.timers.delete(id); fn(...x)}, ms, ...a);
    busy.timers.set(id, +ms || 0); return id;
  };
  w.clearTimeout = id => {busy.timers.delete(id); ct.call(w, id)};
  const ra = w.requestAnimationFrame, ca = w.cancelAnimationFrame;
  if (ra) {
    w.requestAnimationFrame = fn => {const id = ra.call(w, t => {busy.raf.delete(id); fn(t)}); busy.raf.add(id); return id};
    w.cancelAnimationFrame = id => {busy.raf.delete(id); ca.call(w, id)};
  }
  w.addEventListener('DOMContentLoaded', () => new w.MutationObserver(l => {busy.muts += l.length}).observe(w.document, {subtree: true, childList: true, attributes: true, characterData: true}));
}

const pending = (b, upTo) => {
  const t = [...b.timers.values()].filter(ms => ms <= upTo);
  return [b.fetch && `${b.fetch} request(s)`, t.length && `timeouts of ${t.join(', ')} ms`, b.raf.size && `${b.raf.size} animation frame(s)`].filter(Boolean).join(', ');
};

async function quiet(label, upTo, timeout) {
  const t0 = Date.now(), all = () => [...live].map(w => w.__busy), muts = () => all().reduce((n, b) => n + b.muts, 0), busy = () => all().map(b => pending(b, upTo)).filter(Boolean).join('; ');
  for (let n = 0, m = -1; n < 3;) {
    await turn(); await new Promise(r => setTimeout(r, 0));
    n = !busy() && muts() === m ? n + 1 : 0; m = muts();
    if (Date.now() - t0 > timeout) throw new Error(`waited ${timeout} ms for ${label}; still pending: ${busy() || 'DOM changes'}`);
  }
}

/** Resolves once no open page has pending requests, short timeouts or frames, and their DOM is still for three turns. */
export const settle = (label = 'the page to settle', timeout = TIMEOUT) => quiet(label, AUTOSAVE_MS - 1, timeout);
/** As settle, and the autosave has also run and reached the server. */
export const saved = (label = 'the autosave', timeout = TIMEOUT) => quiet(label, TRACKED_MS, timeout);

/** Resolves with fn()'s value once it is truthy; fails naming what it waited for. */
export async function until(fn, label, timeout = TIMEOUT) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn(); if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`waited ${timeout} ms for ${label}`);
    await new Promise(r => setTimeout(r, 5));
  }
}
