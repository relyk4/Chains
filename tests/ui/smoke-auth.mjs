// UI smoke test of built-in sign-in (#395), in jsdom against a real server started with --local-accounts: first-run
// setup with the code the server saved in its data folder, then the sign-in form and its wrong-password message.
// jsdom keeps no cookies for the Node fetch the page uses here, and can't reload, so what a form did is read from the
// server's own answers.
//   cd tests/ui && npm ci --ignore-scripts && node smoke-auth.mjs
import {JSDOM} from 'jsdom';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {startServer, fields, instrument, settle, until} from './lib.mjs';

let server, origin, fails = 0;
const errors = [];
const ok = (cond, msg) => {console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++};
const post = (p, body) => fetch(origin + 'api/' + p, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

async function page(html) {
  let loaded;
  const dom = new JSDOM(html, {url: origin, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}};
    w.Element.prototype.scrollIntoView = () => {};
    w.fetch = (u, o) => fetch(new URL(u, origin), o);
    w.addEventListener('error', e => errors.push(e.message));
    w.onunhandledrejection = e => errors.push(String(e.reason && e.reason.stack || e.reason));
    const ce = w.console.error; w.console.error = (...a) => {errors.push(a.map(String).join(' ')); ce(...a)};
    instrument(w);
    loaded = new Promise(r => w.addEventListener('load', r));
  }});
  await loaded; await until(() => dom.window.document.querySelector('#auth'), 'the sign-in page');
  const w = dom.window, d = w.document;
  return {w, d, $: s => d.querySelector(s), ...fields(w), close: () => w.close()};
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
  ok(cells.length === 8, 'the setup code has 8 cells');
  // A wrong code first: the field says so.
  cells.forEach((c, i) => A.typeTo(c, 'ZZZZZZZZ'[i])); await settle();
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
  ok(B.d.activeElement === B.$('#au-signin [name=login]'), 'the sign-in name has focus');
  B.typeTo(B.$('#au-signin [name=login]'), 'ada');
  B.typeTo(B.$('#au-signin [name=password]'), 'wrong password');
  B.$('#au-go').click();
  await until(() => B.$('#au-signin .au-err'), 'the wrong-password message');
  ok(B.$('#au-signin .au-err').textContent === 'Wrong sign-in name or password', 'a wrong password is refused with the server\'s words');
  B.$('#au-signin .pwf-t').click(); await settle();
  ok(B.$('#au-signin [name=password]').type === 'text', 'the eye shows the password typed');
  B.close();
  ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) {
  fails++; console.log('FAIL ' + (e.stack || e));
} finally {
  server?.stop();
}
process.exit(fails ? 1 : 0);
