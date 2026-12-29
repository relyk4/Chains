// The page smoke.mjs and smoke-more.mjs drive: a server with integrations on and the page loaded in jsdom, signed in
// as no one. The two files run at once, each against its own server and data folder, so neither waits on the other.
import {JSDOM} from 'jsdom';
import {startServer, fields, instrument, pageFetch, saved, settle} from './lib.mjs';

// A file of checks run by itself or that ran none would pass and prove nothing.
if (process.argv[1] === import.meta.filename) {console.log('smoke-page.mjs has no checks of its own: run smoke.mjs, smoke-more.mjs, smoke-item.mjs or smoke-news.mjs'); process.exit(1)}

let fails = 0, ran = 0;
export const ok = (cond, msg) => {ran++; console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++};

/** Starts a server, loads the page on it (Dark theme, "Smoke test" as the name, items opening the full panel) and runs
 *  checks(page); then reports, stops the server and exits non-zero on any failure.
 *  A new server opens the starter plan (#836), where it opened the full sample plan before. The checks were written on
 *  the sample, so the first page makes it on purpose (Settings > Plans and storage), every starter plan is archived and
 *  deleted, and the checks run on a second page that opens with the sample as the server's only plan, as a first load
 *  gave them before. first(page), if given, runs on that first page, on the starter plan.
 *  who: signed in as this sample person instead (--demo-users). */
export async function smoke(checks, first, who) {
  let server;
  try {
    server = await startServer('planner-ui-', ['--integrations', '--integrations-admin-token', 'smoke-admin-token', ...who ? ['--demo-users'] : []]);
    const origin = server.origin, base = origin;
    const html = await (await fetch(base)).text();
    const errors = [];
    const api = async (p, o) => (await fetch(origin + 'api/' + p, {...o, headers: {...o?.headers, ...who && {'X-Demo-User': who}}})).json();
    const one = await open(base, html, errors, who), w1 = one.w;
    await first?.({origin, base, html, errors, api, ...one});
    for (const id of ['#app-set', '#ap-sample']) {w1.document.querySelector(id).click(); await settle()}
    await saved(); w1.close();
    for (const p of (await api('plans')).filter(p => p.name !== 'Sample plan')) {
      const send = (method, body) => api('plans/' + p.id, {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      await send('PATCH', {archived: true}); await send('DELETE', {});
    }
    if ((await api('plans')).length !== 1 || (await api('plans?archived=1')).length) throw new Error('the sample plan is not the server\'s only plan');
    const before = ran; await checks({origin, base, html, errors, api, ...await open(base, html, errors, who)});
    ok(ran > before, 'the file has checks and ran them');
    ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) {
    console.log('FAIL crashed: ' + (e.stack || e)); fails++;
  } finally {
    server?.stop();
  }
  report();
}
/** Says how the checks went, and ends with an error if any failed. */
export function report() {
  console.log(fails ? `\n${fails} failed` : '\nall passed');
  process.exit(fails ? 1 : 0);
}

/** One page on the server, loaded and saved, with the helpers the checks drive it by. prep(w): changes the window before the page runs. */
export async function open(base, html, errors, who, prep) {
  let loaded;
  const dom = new JSDOM(html, {url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}};
    w.Element.prototype.scrollIntoView = function () {w.revealed.push(this)};
    w.revealed = []; w.scrolls = [];
    w.Element.prototype.hasPointerCapture = () => false; w.Element.prototype.releasePointerCapture = () => {};
    // Radix Select reads pointerType from its pointer events; jsdom has no PointerEvent. A move sent here is of a press under way.
    w.PointerEvent = class extends w.MouseEvent {constructor(t, o = {}) {super(t, {buttons: t === 'pointermove' ? 1 : 0, ...o}); this.pointerType = o.pointerType ?? 'mouse'; this.pointerId = o.pointerId ?? 1}};
    w.scrollTo = (x, y) => w.scrolls.push([x, y]); w.scrollBy = () => {};
    // Import reads a text file's bytes and decodes them itself (#656); jsdom has neither Blob.arrayBuffer nor TextDecoder.
    // Node's TextDecoder reads Windows-1252 and UTF-16 as browsers do (checked against Chromium and WebKit).
    w.TextDecoder = TextDecoder;
    w.Blob.prototype.arrayBuffer ??= function () {return new Promise((res, rej) => {const fr = new w.FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsArrayBuffer(this)})};
    w.fetch = pageFetch(base);
    w.localStorage.setItem('planner.user', 'Smoke test');
    if (who) w.localStorage.setItem('planner.demo', who);
    w.sessionStorage.setItem('planner.intadmin', 'smoke-admin-token');
    w.localStorage.setItem('planner.theme', 'dark');
    // A click opens quick edit by default; the older checks expect the drawer, so they run with Settings > Map > Clicking an item opens
    // set to Side panel. The quick edit checks switch it back.
    w.localStorage.setItem('planner.clickopens', 'panel');
    w.addEventListener('error', e => errors.push(e.message));
    w.onunhandledrejection = e => errors.push(String(e.reason && e.reason.stack || e.reason));
    const ce = w.console.error; w.console.error = (...a) => {errors.push(a.map(String).join(' ')); ce(...a)};
    // The minute tick (Live sync) is captured so a check can run it without waiting a minute.
    const si = w.setInterval; w.ticks = []; w.setInterval = (f, ms, ...a) => {if (ms === 60000) w.ticks.push(f); return si.call(w, f, ms, ...a)};
    // Every browser the app runs in has it; jsdom doesn't.
    w.structuredClone = v => w.JSON.parse(JSON.stringify(v));
    prep?.(w);
    instrument(w);
    loaded = new Promise(r => w.addEventListener('load', r));
  }});
  const w = dom.window, d = w.document, $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
  const fire = (el, type, x = 5, y = 5) => el.dispatchEvent(new (w.PointerEvent || w.MouseEvent)(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, isPrimary: true}));
  const pclick = (el, x = 5, y = 5) => {fire(el, 'pointerdown', x, y); fire(el, 'pointerup', x, y); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: x, clientY: y}))};
  const key = k => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
  // Page keys go to the document, as a key pressed with nothing focused does; the second argument sends one from a field.
  const press = (k, el = d, o = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...o}));
  const isOpen = () => $('#dr').classList.contains('open');
  // A Select's value attribute holds the choice. Checkboxes are buttons with aria-checked.
  const opts = () => $$('.sel-m [role=option]').map(o => o.dataset.v);
  const isOn = el => el.getAttribute('aria-checked') === 'true';
  await loaded; await saved();
  return {dom, w, d, $, $$, fire, pclick, key, press, isOpen, opts, isOn, ...fields(w)};
}
