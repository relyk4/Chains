// UI smoke test of built-in sign-in (#395), in jsdom against a real server started with --local-accounts: first-run
// setup with the code the server saved in its data folder, then the sign-in form and its wrong-password message.
// Then one browser used by two people in turn (#679).
// jsdom keeps no cookies for the Node fetch the page uses here, and can't reload, so what a form did is read from the
// server's own answers, the session cookie is sent by hand, and a reload is a new page with the last one's storage.
//   cd tests/ui && npm ci --ignore-scripts && node smoke-auth.mjs
import {JSDOM} from 'jsdom';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {startServer, fields, instrument, pageFetch, reloads, restore, saved, settle, stored, until} from './lib.mjs';

let server, origin, fails = 0;
const errors = [];
const ok = (cond, msg) => {console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++};
const post = (p, body) => fetch(origin + 'api/' + p, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

// The browser's session cookie, which all its tabs share.
let cookie = '';
async function page(html, was, ready = '#auth') {
  let loaded;
  const {virtualConsole, asked} = reloads();
  const dom = new JSDOM(html, {url: origin, virtualConsole, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}};
    w.Element.prototype.scrollIntoView = () => {};
    const send = pageFetch(origin); w.fetch = (u, o) => send(u, cookie ? {...o, headers: {...o.headers, Cookie: cookie}} : o);
    if (was) restore(w, was);
    w.addEventListener('error', e => errors.push(e.message));
    w.onunhandledrejection = e => errors.push(String(e.reason && e.reason.stack || e.reason));
    const ce = w.console.error; w.console.error = (...a) => {errors.push(a.map(String).join(' ')); ce(...a)};
    instrument(w);
    loaded = new Promise(r => w.addEventListener('load', r));
  }});
  await loaded; await until(() => dom.window.document.querySelector(ready), 'the page to show ' + ready);
  const w = dom.window, d = w.document;
  return {w, d, $: s => d.querySelector(s), ...fields(w), reloads: asked, close: () => w.close()};
}

try {
  server = await startServer('planner-ui-auth-', ['--local-accounts']); origin = server.origin;
  const html = await (await fetch(origin)).text();
  const codeFile = join(server.data, 'setup-code.txt');
  ok(existsSync(codeFile), 'the server saves the setup code in its data folder');
  const code = readFileSync(codeFile, 'utf8').trim().replace('-', '');

  // First run: the setup form, not the app.
  const A = await page(html);
  ok(A.$('#au-setup') && !A.$('#app'), 'with no account yet, the setup form stands in for the app');
  ok(A.$('.auth-brand h1')?.textContent === 'Relyk Chains', 'it names the product');
  const cells = [...A.d.querySelectorAll('.otp input:not([type=hidden])')];
  ok(cells.length === 8 && A.d.activeElement === cells[0], 'the setup code has 8 cells, the first focused');
  // Everything empty: the code is marked with the other fields, in plain sentences (#693).
  A.$('#au-go').click(); await settle();
  ok([...A.d.querySelectorAll('#au-setup .ferr')].map(e => e.textContent).join('|') === 'Enter the setup code|Enter your name|Enter a username|Enter a password|Type the password again', 'an empty setup form says what each field needs: ' + [...A.d.querySelectorAll('#au-setup .ferr')].map(e => e.textContent).join('|'));
  // A wrong code first: the field says so.
  cells.forEach((c, i) => A.typeTo(c, 'ZZZZZZZZ'[i])); await settle();
  // Backspace empties the box it is pressed in and stays; the arrows move between boxes (#693).
  const press = async (key) => {A.d.activeElement.dispatchEvent(new A.w.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true})); await settle()};
  const filled = () => cells.map(c => c.value || '_').join('');
  cells[3].focus(); await press('Backspace');
  ok(filled() === 'ZZZZZZZ_' && A.d.activeElement === cells[3], 'Backspace in a setup code box stays in the box: ' + filled());
  await press('Backspace');
  ok(filled() === 'ZZZZZZZ_' && A.d.activeElement === cells[2], 'a second one moves back and deletes nothing: ' + filled());
  cells[3].focus(); await press('Backspace');
  await press('q');
  ok(filled() === 'ZZZQZZZ_' && A.d.activeElement === cells[4], 'and the next character goes in there: ' + filled());
  // Typed with no pause: the box has moved on before the next key (it went missing).
  cells[3].focus(); await press('Backspace'); void press('w');
  ok(filled() === 'ZZZWZZZ_' && A.d.activeElement === cells[4], 'and the box after it takes the next key at once: ' + filled()); await settle();
  await press('ArrowLeft');
  ok(A.d.activeElement === cells[3], 'the left arrow moves a box back');
  A.typeTo(cells[7], 'Z'); await settle();
  A.typeTo(A.$('#au-setup [name=name]'), 'Ada Admin');
  A.typeTo(A.$('#au-setup [name=login]'), 'ada');
  A.typeTo(A.$('#au-setup [name=password]'), 'correct horse');
  A.typeTo(A.$('#au-setup [name=confirm]'), 'correct horse');
  A.$('#au-go').click();
  await until(() => A.$('#au-setup .ferr')?.textContent.includes('Wrong setup code'), 'the wrong code message');
  ok(true, 'a wrong setup code is named on its field');
  cells.forEach((c, i) => A.typeTo(c, code[i])); await settle();
  A.$('#au-go').click();
  await until(() => !existsSync(codeFile), 'setup to finish');
  ok(!existsSync(codeFile), 'setup with the right code makes the first admin and retires the code');
  ok((await post('auth/login', {login: 'ada', password: 'correct horse'})).status === 200, 'the new admin signs in with the password chosen');
  A.close();

  // Signed out: the sign-in form, and a wrong password says so on the form.
  const B = await page(html);
  ok(B.$('#au-signin') && !B.$('#au-setup'), 'after setup, the sign-in form shows');
  ok(B.d.activeElement === B.$('#au-signin [name=login]'), 'the username has focus');
  B.typeTo(B.$('#au-signin [name=login]'), 'ada');
  B.typeTo(B.$('#au-signin [name=password]'), 'wrong password');
  B.$('#au-go').click();
  await until(() => B.$('#au-signin .au-err'), 'the wrong-password message');
  ok(B.$('#au-signin .au-err').textContent === 'Wrong username or password', 'a wrong password is refused with the server\'s words');
  B.$('#au-signin .pwf-t').click(); await settle();
  ok(B.$('#au-signin [name=password]').type === 'text', 'the eye shows the password typed');
  B.close();

  // #679: Mo and Sam share a browser, signing in one after the other. A tab left open as one never works for the other.
  const cookieOf = r => (r.headers.get('set-cookie') ?? '').split(';')[0];
  const as = async (c, method, p, body) => (await fetch(origin + 'api/' + p, {method, headers: {'Content-Type': 'application/json', Cookie: c}, body: body && JSON.stringify(body)})).json();
  const ada = cookieOf(await post('auth/login', {login: 'ada', password: 'correct horse'}));
  const person = async (login, name) => {
    await as(ada, 'POST', 'people', {login, name, password: 'temporary1'});
    const c = cookieOf(await post('auth/login', {login, password: 'temporary1'}));
    const r = await fetch(origin + 'api/auth/password', {method: 'POST', headers: {'Content-Type': 'application/json', Cookie: c}, body: JSON.stringify({current: 'temporary1', password: login + ' own password'})});
    return cookieOf(r) || c;
  };
  const mo = await person('mo', 'Mo Member'), sam = await person('sam', 'Sam Member');
  const plan = await as(ada, 'POST', 'plans', {name: 'Shared plan', data: {title: 'Shared plan', items: []}}), other = await as(ada, 'POST', 'plans', {name: 'Acquire Foo Corp', data: {title: 'Acquire Foo Corp', items: []}});
  cookie = mo;
  const M = await page(html, {local: {'planner.recent': JSON.stringify({picks: [{kind: 'plan', id: 'x', name: 'Old secret', sub: ''}], qs: []}), 'planner.last': plan.id,
    [`planner.gviews.${plan.id}`]: JSON.stringify([{id: 'v1', name: 'Mo private view', cols: [{k: 'name'}], sort: [], filt: {}}]), [`planner.gview.${plan.id}`]: 'v1', [`planner.qf.${other.id}`]: JSON.stringify([{id: 'q1', name: 'Mo filter', q: 'is:blocked'}])}, session: {['planner.rptdraft.' + plan.id]: '{"summary":"Old draft"}'}}, '#ttl');
  await saved();
  M.$('#tab-report').click(); await until(() => M.$('#rpt-sum'), 'the report draft');
  ok(M.$('#rpt-sum').value === '' && !JSON.stringify(stored(M.w)).includes('Old '), 'a report draft and recent picks stored before without a person are deleted, and shown to no one');
  M.typeTo(M.$('#rpt-sum'), 'Mo draft: Sam is behind'); await settle();
  // Private Grid views and saved filters from before go to the first person who signs in: Mo.
  const views = async P => {P.$('[data-view=grid]').click(); await until(() => P.$('#gv-btn'), 'the Grid'); return P.$('#gv-btn').textContent};
  const find = async (P, q) => {P.d.dispatchEvent(new P.w.KeyboardEvent('keydown', {key: 'k', ctrlKey: true, bubbles: true, cancelable: true})); await until(() => P.$('#qf .qf-q'), 'Quick find'); if (q) P.typeTo(P.$('#qf .qf-q'), q); await settle()};
  M.$(`#plans .rli[data-plan="${plan.id}"]`).click(); await until(() => M.$('#ttl')?.value === 'Shared plan', 'the plan');
  const mos = await views(M);
  await find(M, 'Acquire');
  [...M.d.querySelectorAll('#qf-list [role=option]')].find(o => o.textContent.includes('Acquire Foo Corp')).click();
  await until(() => M.$(`#plans .rli.on[data-plan="${other.id}"]`), 'the plan picked'); M.$(`#plans .rli[data-plan="${other.id}"]`).click();
  await until(() => M.$('#ttl')?.value === 'Acquire Foo Corp', 'the plan\'s own view'); await saved();
  const before = await as(ada, 'GET', 'plans/' + other.id);
  M.typeTo(M.$('#ttl'), 'Mo was here'); M.$('#ttl').blur(); await settle();
  // Sam signs in from another tab before Mo's edit is saved.
  cookie = sam; await until(() => M.reloads(), 'Mo\'s tab to load again', undefined, 1000);
  const after = await as(ada, 'GET', 'plans/' + other.id);
  ok(after.rev === before.rev && after.updated_by === before.updated_by && !JSON.stringify(after).includes('Mo was here'), 'a plan edit still unsaved when someone else signs in is not saved under their name');
  const was = stored(M.w); M.close();
  const S = await page(html, was, '#ttl'); await settle();
  ok(S.$('#me-n').textContent === 'Sam Member' && S.$('#ttl').value === 'Acquire Foo Corp' && S.$('#toast')?.textContent.startsWith('The person signed in here before you had plan changes that weren\'t saved.'), 'the page loads again as the new person and says the last one\'s unsaved changes were dropped');
  S.$(`#plans .rli[data-plan="${plan.id}"]`).click(); await until(() => S.$('#ttl').value === 'Shared plan', 'the plan Mo wrote a draft for');
  {const sams = await views(S), keys = Object.keys(was.local).filter(k => /^planner\.(gviews?|qf)\./.test(k));
    ok(mos.includes('Mo private view') && !sams.includes('Mo private view') && keys.length >= 3 && keys.every(k => /^planner\.(gviews?|qf)\.\d+\.\w+$/.test(k)) && keys.some(k => was.local[k].includes('Mo filter')),
      `private Grid views and saved filters from before go to the first person who signs in, on every plan, and to no one after (${mos} | ${sams})`)}
  S.$('#tab-report').click(); await until(() => S.$('#rpt-sum'), 'the report draft as Sam');
  ok(S.$('#rpt-sum').value === '', 'the last person\'s report draft isn\'t in the next one\'s form');
  await find(S);
  ok(!S.$('#qf-list [data-g=rc]')?.textContent.includes('Acquire') && !S.$('#qf-list [data-g=rq]') && Object.keys(was.local).some(k => k.startsWith('planner.recents.') && was.local[k].includes('Acquire')), 'nor are their recent picks and searches in Quick find');
  // Only looking: a tab shown again after someone else signed in loads again too, before anything is pressed.
  cookie = mo; S.d.dispatchEvent(new S.w.Event('visibilitychange'));
  await until(() => S.reloads(), 'Sam\'s tab to load again');
  const back = stored(S.w); S.close();
  const M2 = await page(html, back, '#ttl'); await settle();
  M2.$('#tab-report').click(); await until(() => M2.$('#rpt-sum'), 'the report draft as Mo again');
  ok(M2.$('#rpt-sum').value === 'Mo draft: Sam is behind', 'a tab shown again loads as whoever is signed in now, and Mo\'s own draft is still there for Mo');
  // The save fails as Mo signs out: the page asks first, and nothing is said about someone else.
  M2.$(`#plans .rli[data-plan="${plan.id}"]`).click(); await until(() => M2.$('#ttl'), 'the plan'); await saved();
  {const send = M2.w.fetch, asked = []; M2.w.fetch = (u, o) => {asked.push(String(u)); return o?.method === 'PUT' && /^\/api\/plans\/[^/]+$/.test(String(u)) ? Promise.resolve(new Response('{"error": "disk full"}', {status: 500})) : send(u, o)};
    const out = async () => {if (!M2.$('#acct-out')) {M2.$('#acct-btn').click(); await settle()} M2.$('#acct-out').click(); await until(() => M2.$('#leave-dlg'), 'the question'); await settle()}, left = () => asked.some(u => u.includes('auth/logout'));
    M2.typeTo(M2.$('#ttl'), 'Not saved yet'); M2.$('#ttl').blur(); await settle(); await out();
    const no = M2.d.activeElement;
    ok(M2.$('#leave-h').textContent === 'Sign out without saving?' && M2.$('#leave-p').textContent.includes('“Not saved yet”') && no.textContent === 'Cancel' && !left(), 'signing out while the plan can\'t be saved asks first, with Cancel focused');
    no.click(); await settle();
    ok(!M2.$('#leave-dlg') && !left() && !M2.reloads() && M2.$('#ttl').value === 'Not saved yet', 'Cancel stays signed in and keeps the edits');
    await out(); M2.$('#leave-yes').click(); await until(() => M2.reloads(), 'the page to load again');
    const kept = stored(M2.w); M2.close();
    ok(left() && !('planner.dropped' in kept.session), 'Sign out leaves without them');
    cookie = cookieOf(await post('auth/login', {login: 'mo', password: 'mo own password'}));
    const M3 = await page(html, kept, '#ttl'); await settle();
    ok(M3.$('#ttl').value === 'Shared plan' && !/signed in here/.test(M3.$('#toast')?.textContent ?? ''), 'signing in again says nothing of someone else signing in'); M3.close()}
  ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) {
  fails++; console.log('FAIL ' + (e.stack || e));
} finally {
  server?.stop();
}
process.exit(fails ? 1 : 0);
