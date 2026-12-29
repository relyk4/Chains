// UI smoke test of the team features behind a sign-in, in jsdom against a real server started with --demo-users, so
// the page acts as the sample people (DECISIONS 61). smoke.mjs covers the page without a sign-in. Two pages signed in
// as different people check that one's changes reach the other without a reload.
//   cd tests/ui && npm ci --ignore-scripts && node smoke-team.mjs
// Server: as smoke.mjs (bun run server/main.ts after building web/dist, or PLANNER_SERVER_CMD).
import {JSDOM} from 'jsdom';
import {boxTxt, dateTxt, startServer, fields, instrument, pageFetch, reloads, restore, settle, saved, stored, until} from './lib.mjs';

let server, origin;
const MO = 'mo@demo.example', PAT = 'pat@demo.example', SAM = 'sam@demo.example', NIA = 'new@demo.example';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let fails = 0;
const errors = [];
// Every address the pages asked for: with integrations off, none is under /api/integrations/jira (#255).
const asked = [];
// Stands in for the server on some addresses: a reply for the address asked, or undefined.
let fake = null;
const ok = (cond, msg) => {console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++};
// Another person's change reaches a page by its live poll (1 s, or 3 s for a list): run it rather than wait it out.
const live = (fn, label) => until(fn, label, undefined, 3000);
const api = async (who, method, p, body) => (await fetch(origin + 'api/' + p, {method, headers: {'Content-Type': 'application/json', 'X-Demo-User': who}, body: body && JSON.stringify(body)})).json();
/** An open question on page P that deletes or ends something (#979): it starts on Cancel, sends once however often it is
 *  pressed, and a refusal leaves it open with the reason. Leaves it open, ready to press again. */
async function asks(P, id, what, yes = id + '-ok') {
  const cancel = P.d.activeElement?.textContent === 'Cancel';
  let sent = 0, refuse; const reply = new Promise((_, no) => {refuse = () => no(new Error('no network'))}), was = fake;
  fake = (u, o) => (o?.method ?? 'GET') === 'GET' ? was?.(u, o) : (sent++, reply);
  P.$('#' + yes).click(); await new Promise(r => setImmediate(r)); P.$('#' + yes).click();
  refuse(); await settle(); fake = was;
  ok(cancel && sent === 1 && P.$('#' + yes) && P.$(`#${id}-err`)?.textContent.includes('Cannot reach the server'), `${what} asks first, starting on Cancel, sends once, and stays open with the reason when it fails (#979)`);
}
/** Picks plan `slow` in P's plan list and then `then`, whose items come first: slow's reply lands after them. */
async function pickTwice(P, who, id, slow, then) {
  const doc = JSON.stringify(await api(who, 'GET', 'plans/' + slow)); let free; const held = new Promise(r => {free = r});
  fake = (u, o) => (o?.method ?? 'GET') === 'GET' && String(u) === '/api/plans/' + slow ? held.then(() => new Response(doc, {status: 200})) : undefined;
  for (const v of [slow, then]) {const at = () => P.$$('.sel-m [role=option]').find(o => o.dataset.v === v); P.$(`#${id}-plan`).click(); await until(at, 'the plans'); at().click(); await until(() => !at(), 'the list closed')}
  await until(() => P.$(`#${id}-item`), 'the second plan\'s items'); free(); await settle(); fake = null;
}
/** The plan picked in P goes, by `lose`: nothing takes its place, its items or button `off` go with it, and the page says why. */
async function planGoes(P, id, lose, off, what) {
  await lose(); await P.refresh();
  const said = () => [...P.d.querySelectorAll('.ferr')].some(e => e.textContent.startsWith('That plan is no longer available'));
  await until(said, 'the picked plan to go').catch(() => {});
  ok(said() && (off ? !P.$('#' + id).textContent.trim() && P.$(off).disabled : !P.$('#' + id.replace(/-plan$/, '-item'))), `${what}: a picked plan that goes is never swapped for another, and the page says so (#1002)`);
}
const archive = (who, id) => api(who, 'PATCH', 'plans/' + id, {archived: true});
const cancel = async P => {P.$$('.dlg .btns .btn').findLast(b => b.textContent === 'Cancel').click(); await settle()};
/** Closing the question gave the focus to something, though what opened it went with the `what`. */
const kept = async (P, what) => {await settle(); ok(P.d.activeElement !== P.d.body, `${what} leaves the focus on the page, not nowhere (#992)`)};
/** Delete button `ask` reads what would go first: it stays on meanwhile, or closing the question couldn't give it the focus back, and a second click asks nothing more. */
async function asksOnce(P, ask, dlg, what) {
  const b = P.$(ask); let sent = 0; const was = fake; fake = (u, o) => {sent++; return was?.(u, o)};
  b.focus(); b.click(); await new Promise(r => setImmediate(r)); const on = !b.disabled; b.click(); const n = sent; fake = was;
  await until(() => P.$(dlg), 'the question'); await cancel(P);
  ok(on && n === 1 && P.d.activeElement === P.$(ask), `${what} stays on while it reads what goes, reads it once, and has the focus back after Cancel (#992)`);
}

/** A page signed in as `who` (the demo switcher's last choice in this browser). */
async function page(who, html, at = '') {
  let w, d, asksReload;
  const load = async (url, was) => {
  let loaded;
  const {virtualConsole, asked: asks} = reloads(); asksReload = asks;
  const dom = new JSDOM(html, {url, virtualConsole, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}};
    w.Element.prototype.scrollIntoView = () => {}; w.scrollTo = () => {}; w.scrollBy = () => {};
    w.Element.prototype.hasPointerCapture = () => false; w.Element.prototype.releasePointerCapture = () => {};
    w.PointerEvent = class extends w.MouseEvent {constructor(t, o = {}) {super(t, {buttons: t === 'pointermove' ? 1 : 0, ...o}); this.pointerType = o.pointerType ?? 'mouse'; this.pointerId = o.pointerId ?? 1}};
    // jsdom lays nothing out: the Team grid's day columns get boxes 30 px wide from x = 100, so a drag can find its day.
    const gbr = w.Element.prototype.getBoundingClientRect;
    w.Element.prototype.getBoundingClientRect = function () {
      // The Month view's day boxes: 7 a row, 30 px wide and 50 px high, from (100, 100).
      if (this.matches('#ooo-month .om-day[data-date]')) {
        const i = [...this.ownerDocument.querySelectorAll('#ooo-month .om-day')].indexOf(this), left = 100 + (i % 7) * 30, top = 100 + Math.floor(i / 7) * 50;
        return {left, right: left + 30, x: left, y: top, top, bottom: top + 50, width: 30, height: 50};
      }
      // The Week view's day columns: 30 px wide from x = 100, 960 px high (40 px an hour) from y = 0.
      if (this.matches('#ooo-week .wk-col[data-date]')) {
        const i = [...this.parentElement.querySelectorAll('.wk-col[data-date]')].indexOf(this), left = 100 + i * 30;
        return {left, right: left + 30, x: left, y: 0, top: 0, bottom: 960, width: 30, height: 960};
      }
      if (!this.matches('#ooo-grid thead th[data-date]')) return gbr.call(this);
      const i = [...this.parentElement.querySelectorAll('th[data-date]')].indexOf(this), left = 100 + i * 30;
      return {left, right: left + 30, x: left, y: 0, top: 0, bottom: 20, width: 30, height: 20};
    };
    // ...and the Week view's hour grid is those 960 px high, so the opening scroll lands on an hour.
    Object.defineProperty(w.HTMLElement.prototype, 'offsetHeight', {configurable: true, get() {return this.matches('#ooo-week .wk-grid') ? 960 : 0}});
    const send = pageFetch(origin);
    w.fetch = (u, o) => {const f = fake?.(u, o); if (f) return f; asked.push(String(u)); return send(u, o)};
    if (was) restore(w, was); else {w.localStorage.setItem('planner.demo', who); w.localStorage.setItem('planner.theme', 'light')}
    w.addEventListener('error', e => errors.push(e.message));
    w.onunhandledrejection = e => errors.push(String(e.reason && e.reason.stack || e.reason));
    const ce = w.console.error; w.console.error = (...a) => {errors.push(a.map(String).join(' ')); ce(...a)};
    instrument(w);
    loaded = new Promise(r => w.addEventListener('load', r));
  }});
  await loaded;
  w = dom.window; d = w.document;
  };
  await load(origin + at); await saved();
  const $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
  const ptr = (el, type, o = {}) => el.dispatchEvent(new w.PointerEvent(type, {bubbles: true, cancelable: true, button: 0, ...o}));
  const typeTo = (el, v) => fields(w).typeTo(el, v), commit = (el, v) => fields(w).commit(el, v), pick = (el, v) => fields(w).pick(el, v);
  // The page checks for others' changes on a timer and at once when it becomes visible again.
  const refresh = async () => {d.dispatchEvent(new w.Event('visibilitychange')); await settle()};
  const row = id => $(`#ooo-grid tr[data-person="${id}"]`);
  // A block by its note (#207: on its first whole-day piece), or the one starting on a day.
  const block = (id, text) => [...(row(id)?.querySelectorAll('.ooo-b') ?? [])].find(b => b.querySelector('.tt-l')?.textContent.replace(/^· /, '') === text);
  const blockOn = (id, day) => row(id)?.querySelector(`td[data-date="${day}"] .ooo-b`);
  // The Calendar's secondary actions sit in its More menu (#249): open it, then pick one by id.
  const more = async id => {$('#cal-more-btn').click(); await settle(); $('#' + id).click(); await settle()};
  const inMore = async id => {$('#cal-more-btn').click(); await settle(); const has = !!$('#' + id); $('#cal-more-btn').click(); await settle(); return has};
  // A reload: a fresh page at the same address with this browser's storage.
  const reload = async () => {const was = stored(w), url = w.location.href; w.close(); await load(url, was); await settle()};
  // The demo switcher sits in the account menu (#514): open it and pick the person; the page loads again as them (#679).
  const as = async id => {$('#acct-btn').click(); await settle(); await pick($('#demo-as'), id); await until(() => asksReload(), 'the page to load again'); await reload()};
  return {get w() {return w}, get d() {return d}, reload, asksReload: () => asksReload(), $, $$, ptr, typeTo, commit, pick, as, refresh, row, block, blockOn, more, inMore, close: () => w.close()};
}

try {
  server = await startServer('planner-ui-team-', ['--demo-users']); origin = server.origin;
  const html = await (await fetch(origin)).text();
  const ids = Object.fromEntries((await api(MO, 'GET', 'people')).map(p => [p.login, p.id]));
  const today = (await api(MO, 'GET', 'health')).today;
  // Sam's sample floating day (#149) is this year's unless the seed fell in last year.
  const samLeft = (await api(PAT, 'GET', 'ooo')).bank.people.find(p => p.person_id === ids[SAM]).left;
  const A = await page(MO, html);
  const {$, $$} = A;

  // Team pages have addresses (#649): one opens at its address, Back returns, and a reload stays on the page.
  {const T = await page(MO, html, '#team/poker'), cur = id => T.$(id)?.getAttribute('aria-current') === 'page'; await until(() => cur('#pk-btn'), 'Scrum poker at its address');
    ok(T.$('#poker') && T.w.location.hash === '#team/poker' && T.w.history.length === 1, 'a page loaded at Scrum poker\'s address shows Scrum poker');
    T.$('#rt-btn').click(); await settle();
    ok(cur('#rt-btn') && T.w.location.hash === '#team/retros' && T.w.history.length === 2, 'another Team page is another address and a step of Back');
    T.w.history.back(); await until(() => T.w.location.hash === '#team/poker', 'Scrum poker again'); await settle();
    ok(cur('#pk-btn') && !cur('#rt-btn'), 'Back returns to Scrum poker');
    T.w.history.forward(); await until(() => T.w.location.hash === '#team/retros', 'Retrospectives again'); await settle();
    await T.reload(); await until(() => cur('#rt-btn'), 'Retrospectives after a reload');
    ok(!cur('#pk-btn') && T.w.location.hash === '#team/retros', 'a reload on Retrospectives stays on Retrospectives');
    T.close()}
  // A form with something typed holds Back and Forward, and the history stays as it was (#1097).
  {const T = await page(MO, html, '#team/poker'), h = () => T.w.location.hash, to = (x, step) => {step(); return until(() => h() === x, x).then(settle)}; await until(() => T.$('#pk-new'), 'Scrum poker');
    T.$('#rt-btn').click(); await settle(); T.$('#su-btn').click(); await settle();
    const n = T.w.history.length, back = () => T.w.history.back(), fwd = () => T.w.history.forward(), held = async step => {
      T.w.document.querySelectorAll('.dlg-nudge span').forEach(e => e.dataset.old = ''); step(); await until(() => T.$('.dlg-nudge span:not([data-old])'), 'the nudge'); await until(() => h() === '#team/retros', 'the address again'); await settle()};
    await to('#team/retros', back); T.$('#rt-new').click(); await settle(); T.typeTo(T.$('#rt-name'), 'Ours'); await settle();
    await held(fwd); await held(back); await held(() => {back(); back()});
    ok(T.$('#rt-name')?.value === 'Ours' && /unsaved changes/.test(T.$('.dlg-nudge').textContent) && T.w.history.length === n, 'Forward and Back keep a new retro\'s typed name on screen, with no step added');
    T.typeTo(T.$('#rt-name'), ''); await settle();
    ok(T.$('#rt-name') && !T.$('.dlg-nudge').textContent, 'the hint goes once the name is as it was');
    await to('#team/poker', back);
    ok(!T.$('#rt-name') && T.$('#poker'), 'then Back closes the form and goes to the page before');
    await to('#team/retros', fwd); await to('#team/standup', fwd);
    ok(T.w.history.length === n, 'and the pages Forward leads to are still there');
    T.close()}

  // #836 and #770: behind a sign-in a person with no plans gets a starter plan, once, that only they (and admins) see;
  // after that the page makes none and says "You have no plans yet", with New plan and Import. The sample plan the
  // rest of this test uses is made on purpose, and the starter plans go, so every later check counts the plans it did.
  {const ADA = 'ada@demo.example', plans = who => api(who, 'GET', 'plans'), gone = async (who, id) => {await api(who, 'PATCH', 'plans/' + id, {archived: true}); await api(who, 'DELETE', 'plans/' + id)};
    const none = P => P.$('#np-empty h2')?.textContent === 'You have no plans yet' && !!P.$('#np-new') && !!P.$('#np-imp') && !P.$('#ttl') && !P.$('#tab-rel') && !P.$('#tab-decisions') && P.$('#export-btn')?.disabled && P.$('#plans .pe')?.textContent === 'No plans yet.';
    const [st] = await plans(MO);
    ok($('#ttl')?.value === 'Mo Member\'s starter plan' && $('#note p')?.textContent.startsWith('This is your starter plan') && st.access === 'restricted' && st.my_access === 'manage'
      && (await plans(PAT)).length === 0 && (await plans(ADA)).map(p => p.id).join() === st.id, 'on a new server the first person gets a starter plan of their own: nobody else has it in their list, an admin can open it (#836)');
    $('#app-set').click(); await settle(); $('#ap-sample').click(); await until(() => $('#ttl')?.value === 'Sample plan', 'the sample plan made in Settings'); await saved();
    await gone(MO, st.id); await A.refresh();
    const [sp] = await plans(MO);
    // #770's steps: every plan restricted, then Nia opens the app. Her first time, so she gets her own starter plan.
    await api(MO, 'PUT', `plans/${sp.id}/access`, {restricted: true, grants: []});
    const N0 = await page(NIA, html), [hers] = await plans(NIA);
    ok(N0.$('#ttl')?.value === 'Nia Newcomer\'s starter plan' && hers.access === 'restricted' && (await plans(MO)).map(p => p.id).join() === sp.id && (await plans(PAT)).length === 0,
      'Nia, who can see no plan, gets her own starter plan; it is in nobody else\'s list (#770)');
    // Once: with hers gone she has had it, so opening the app again makes nothing.
    N0.close(); await gone(NIA, hers.id);
    const N = await page(NIA, html);
    ok(none(N) && (await plans(NIA)).length === 0 && (await plans(ADA)).map(p => p.id).join() === sp.id, 'someone who has had their starter plan and has no plans gets the empty state; no plan is made for them');
    N.$('#rail-srch').click(); await until(() => N.$('#qf .qf-q'), 'Search with no plan'); await settle();
    ok(N.$('#qf-list [role=option]') && !N.$('#qf-list [data-g=pr]'), 'the sidebar\'s Search opens with no plan open too (#1090)');
    N.$('#qf .qf-q').dispatchEvent(new N.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    // Given a plan, it opens at the page's next check. Taken away again (her last), the page says why and makes none.
    const team = (await api(MO, 'GET', 'people')).find(p => p.id === ids[MO]).team_id, from = asked.length;
    await api(ADA, 'PATCH', `plans/${sp.id}`, {team});
    await api(MO, 'PUT', `plans/${sp.id}/access`, {restricted: true, grants: [{person: ids[NIA], level: 'edit'}]});
    await N.refresh(); await until(() => N.$(`#plans .rli.on[data-plan="${sp.id}"]`) && N.$('#ttl')?.value === 'Sample plan', 'the plan shared with Nia to open'); await saved();
    ok(!N.$('#noplans') && N.$('#tab-rel'), 'a plan shared with someone who had none opens by itself');
    // In a team's plan, on no team: the page knows she can't see that team's sprints and doesn't ask (#968).
    const askedFor = () => asked.slice(from).some(u => u.includes(`/api/sprints?team=${team}`)), setNia = b => api(ADA, 'PATCH', `people/${ids[NIA]}`, b);
    await settle();
    ok(!askedFor(), 'someone on no team has a team\'s plan open without the page asking for sprints it would be refused');
    await setNia({privs: [{team_id: team, priv: 'sprints'}]}); await N.refresh();
    ok(await until(askedFor, 'the team\'s sprints'), 'given that team\'s sprints to manage, she gets them');
    await setNia({privs: []}); await api(ADA, 'PATCH', `plans/${sp.id}`, {team: sp.team ?? null}); await N.refresh();
    await api(MO, 'PUT', `plans/${sp.id}/access`, {restricted: true, grants: []});
    await N.refresh(); await until(() => none(N), 'the page to leave Nia\'s last plan');
    ok(/^Sample plan was deleted, or you no longer have access to it/.test(N.$('#toast')?.textContent ?? '') && (await plans(ADA)).map(p => p.id).join() === sp.id, 'losing her last plan shows the empty state and says why; no Untitled plan is made');
    // New plan is the way out, and only then is something written.
    N.$('#np-new').click(); await until(() => N.$('#ttl')?.value === 'Untitled plan', 'Nia\'s new plan'); await saved();
    const mine = await plans(NIA);
    ok(mine.length === 1 && mine[0].updated_by === 'Nia Newcomer' && !N.$('#noplans'), 'New plan in the empty state makes her a plan and opens it');
    N.close();
    await api(NIA, 'PATCH', `plans/${mine[0].id}`, {archived: true}); await api(NIA, 'DELETE', `plans/${mine[0].id}`);
    await api(MO, 'PUT', `plans/${sp.id}/access`, {restricted: false})}

  // switching people and the People & teams page (#102)
  ok($('#me-n').textContent === 'Mo Member' && $('#demo-bar'), 'the page signs in as the person picked last, with the demo warning');
  ok($('.brand #inbox-btn'), 'signed in, the top of the sidebar has the inbox bell (#384, #488)');
  $('#inbox-btn').click(); await until(() => $('#inbox-none'), 'the empty inbox');
  ok($('#inbox-none h2')?.textContent === 'Nothing yet' && $('#inbox-watch')?.textContent === 'Watch this plan', 'an empty inbox says how to watch, with Watch this plan (#518)');
  $('#inbox-btn').click(); await settle();
  await A.as(SAM);
  ok($('#me-n').textContent === 'Sam Member', 'switching person in Signed in as changes who you are');
  await A.as(MO);
  // What the open plan follows in another plan is shown as each person may see it: its state and dates too (#831).
  {const back = $('#plans .rli.on[data-plan]').dataset.plan, it = o => ({parent: null, deps: [], ...o});
    const hush = await api(MO, 'POST', 'plans', {name: 'Hush', data: {title: 'Hush', items: [it({id: 'o1', type: 'obj', name: 'O'}), it({id: 'f1', type: 'feat', parent: 'o1', name: 'F'}), it({id: 't1', type: 'task', parent: 'f1', name: 'Theirs', status: 'done', due: '2031-01-15', doneOn: '2031-01-14'})]}});
    await api(MO, 'PUT', `plans/${hush.id}/access`, {restricted: true, grants: []});
    const fol = await api(MO, 'POST', 'plans', {name: 'Follower', data: {title: 'Follower', items: [it({id: 'x1', type: 'ext', name: 'Their work', status: 'pending', due: '2030-03-04', xref: {plan: hush.id, item: 't1'}}), it({id: 'x2', type: 'ext', name: 'Their next work', status: 'pending'}), it({id: 'm1', type: 'ms', name: 'Own work'})]}});
    await A.refresh(); $(`#plans [data-plan="${fol.id}"]`).click(); await until(() => $('#ttl')?.value === 'Follower', 'the plan that follows'); await saved();
    const says = () => $('#grid .xk[data-id=x1]')?.dataset.tip ?? '';
    const mo = says(); await A.as(SAM); await until(() => /Broken link/.test(says()), 'Sam\'s view of the followed item');
    const sam = says(), quiet = !/Updated with/.test($('#toast')?.textContent ?? '');
    await A.as(MO); await until(() => !/Broken link/.test(says()), 'Mo\'s view again');
    ok(/: Delivered/.test(mo) && !/Jan/.test(sam) && says() === mo && quiet, `switching person shows a followed item as that person sees it, date and state, and says nothing changed (${mo} | ${sam} | ${says()})`);
    // The plan picked first answers last: the items offered are still the second one's (#1002).
    $('#grid .xk[data-id=x2]').click(); await settle(); $('#qe-full').click(); await until(() => $('#f-xref-plan'), 'the plan to follow');
    {await pickTwice(A, MO, 'f-xref', hush.id, fol.id);
      $('#f-xref-item').click(); await settle(); const offered = $$('.sel-m [role=option]').map(o => o.textContent.replace(/^\S+ /, '')).filter(t => /work|Theirs/.test(t)).join();
      ok(offered === 'Own work', `a slow reply doesn't put the first plan's items under the second when following (#1002): ${offered}`); $('#f-xref-item').click(); await settle();
      await A.pick($('#f-xref-plan'), hush.id); await until(() => $('#f-xref-item'), 'its items'); await planGoes(A, 'f-xref-plan', () => archive(MO, hush.id), null, 'Following an item')}
    $(`#plans [data-plan="${back}"]`).click(); await until(() => $('#ttl')?.value === 'Sample plan', 'the sample plan again'); await saved();
    for (const x of [fol, hush]) {await api(MO, 'PATCH', 'plans/' + x.id, {archived: true}); await api(MO, 'DELETE', 'plans/' + x.id)}
    await A.refresh()}
  $('#app-set').click(); await settle();
  ok($('#ap-team') && !$('#pt-people') && $('#apd .setp-idx [data-api=people]'), 'People & teams is a row in Settings and the index, leading to its own page');
  ok(!$('#ap-audit'), 'the Audit log section is for admins only (#420)');
  await until(() => /people · \d+ teams?$/.test($('#ap-people').textContent), 'the People & teams row\'s summary');
  ok($('#ap-people').tagName === 'BUTTON' && /^Manage\d+ people · \d+ teams?$/.test($('#ap-people').textContent), 'the People & teams row is one button with a people and teams summary');
  $('#ap-people').click(); await settle();
  ok(A.w.location.hash === '#settings/people' && $('#aph').textContent === 'People & teams' && $('#ap-x').getAttribute('aria-label') === 'Back to Settings', 'People & teams opens on its own page, #settings/people');
  ok(/^You are a member in Data platform/.test($('#pt-you')?.textContent ?? '') && $$('#pt-people [data-person]').length === 5, 'People & teams lists everyone and says who you are');
  ok($$('[role=tablist] [role=tab]').map(b => b.textContent).join() === 'People,Teams' && $('#pt-tab-people').getAttribute('aria-selected') === 'true', 'People & teams has People and Teams tabs, and no Activity for a member');
  ok(!$('#pt-log') && !$('#pt-add-open'), 'a member sees no change log and no Add person');
  ok(!$('#pt-people [data-capchip]'), 'a member sees no one\'s capacity %');
  ok($(`#pt-people [data-person="${ids[MO]}"] .pt-mo`) && !$(`#pt-people [data-person="${ids[SAM]}"] .pt-mo`), 'a member has a ⋯ on their own row only');
  $(`#pt-people [data-person="${ids[MO]}"] .pt-mo`).click(); await settle();
  $(`#pt-pm-${ids[MO]} [data-pe=edit]`)?.click(); await settle();
  ok($(`#pt-edit input[aria-label="Display name for ${MO}"]`) && !$('#pt-edit [data-cap]') && !$('#pt-edit [aria-label^="Role for"]'), '⋯ > Edit opens a dialog with only the fields a member may change: their display name');
  [...$$('#pt-edit button')].find(b => b.textContent === 'Cancel').click(); await settle();
  ok(!$('#pt-edit'), 'Cancel closes the Edit dialog');
  // filters, grouping, search and paging (#212, #428)
  $('#pt-fb-team').click(); await settle();
  ok($('#pt-fo-team-none')?.textContent === 'No team1', 'the Team filter offers each team and No team, with its count');
  $('#pt-fo-team-none').click(); await settle();
  ok($$('#pt-people [data-person]').length === 1 && $(`#pt-people [data-person="${ids[NIA]}"]`) && $('#pt-fb-team').textContent === 'Team: No team', 'Team: No team lists the one person with no team');
  ok($('.pt-chips [data-clear=team]'), 'an active filter shows as a chip with its ×');
  $('.pt-chips [data-clear=team]').click(); await settle();
  ok($$('#pt-people [data-person]').length === 5 && !$('[data-clear]'), 'its × removes the filter: everyone is listed again');
  $('#pt-fb-role').click(); await settle(); $('#pt-fo-role-member').click(); await settle();
  ok($$('#pt-people [data-person]').length > 0 && $$('#pt-people .pt-role').every(c => c.textContent === 'Member'), 'the Role filter lists only members');
  $('.pt-chips [data-clear=role]').click(); await settle();
  await A.pick($('#pt-group'), 'role');
  {const hs = $$('#pt-people .pt-gh'); ok(hs.length >= 2 && hs.every(h => /^(Admin|PM|Member)\d+$/.test(h.textContent)) && $$('#pt-people [data-person]').length === 5, 'Group by Role puts a header with its count over each role')}
  await A.pick($('#pt-group'), 'none');
  A.typeTo($('#pt-q'), 'sam'); await settle();
  ok($$('#pt-people [data-person]').length === 1 && $(`#pt-people [data-person="${ids[SAM]}"]`) && !$('#pt-pager'), 'the search finds people by name, with no pages for a short list');
  $('#pt-tab-people').dispatchEvent(new A.w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true})); await settle();
  ok($('#pt-tab-teams').getAttribute('aria-selected') === 'true' && $('#pt-teams [data-team]') && !$('#pt-people') && !$('#pt-new-open'), 'ArrowRight moves to the Teams tab, a table of teams; a member can\'t add one');
  $('#pt-tab-teams').dispatchEvent(new A.w.KeyboardEvent('keydown', {key: 'Home', bubbles: true})); await settle();
  ok($('#pt-tab-people').getAttribute('aria-selected') === 'true' && A.w.document.activeElement === $('#pt-tab-people') && $('#pt-people'), 'Home goes back to the first tab (#999)');
  $('#ap-x').click(); await settle();
  ok(A.w.location.hash === '#settings' && $('#ap-gen') && !$('#pt-people'), 'Back on People & teams returns to the main Settings page');
  ok(A.w.document.activeElement === $('#ap-people'), 'Back from People & teams focuses the row that opened it');
  $('#ap-x').click(); await settle();

  // the Calendar button (#103), with the other team tools under the rail's Team heading (#514); the footer holds only you, What's new (#988) and Settings
  const teamIds = [...$('#rail-team .rail-grp').children].map(k => k.id), cal = $('#cal-btn');
  ok($('#pf-btn').compareDocumentPosition($('#rail-plans')) & 4 && !$('#rail-rel') && !$('#rail [data-rp]'), 'Portfolio is the first entry of the sidebar\'s list, above the plans, and the sidebar lists no releases (#1067)');
  ok(cal && teamIds.join() === 'cal-btn,pio-btn,pk-btn,rt-btn,su-btn,id-btn,db-btn' && [...$('.rail-ft').children].length === 3 && $('.rail-ft #acct-btn') && $('.rail-ft #news-btn') && $('.rail-ft #app-set'),
    'Team lists the Calendar, Objectives (#357), Scrum poker (#157), Retrospectives (#329), Standup (#386), Ideas (#390) and Dashboard (#410); the footer is you, What\'s new and Settings');
  $('#tab-decisions')?.click(); await settle();
  ok(!$('#tab-decisions') || $$('#rail .rli.on').length === 1, 'one sidebar row shows as the page at a time');
  // the Dashboard (#486): a widget added from the gallery joins the grid, kept for this person and team
  $('#db-btn').click(); await settle();
  await until(() => $('#db-add') && !$('#db-add').disabled, 'the dashboard loads');
  $('#db-add').click(); await settle();
  ok($$('#db-add-dlg .dw-kind').length === 4 && $$('#db-add-dlg .dw-ka').every(d => d.textContent.length > 0), 'Add widget opens a gallery of the four widget types, each described');
  $('#db-add-dlg [data-kind=velocity]').click(); await settle(); $('#db-pin').click(); await settle();
  {const ls = A.w.localStorage, k = [...Array(ls.length).keys()].map(i => ls.key(i)).find(x => x.startsWith(`planner.dashboard.${ids[MO]}.`));
    ok(!$('#db-add-dlg') && $('#db-pins .dw[data-kind=velocity] .drag-handle') && k && JSON.parse(ls.getItem(k)).widgets.some(w => w.kind === 'velocity'), 'the widget joins the grid with its grip, and the layout is kept for this person and team');
    // A change made just before a reload, so this browser's copy has it but the server never got it (#683): the page
    // that opens next shows it and sends it.
    await saved(); const copy = JSON.parse(ls.getItem(k)), team = k.split('.').pop();
    copy.widgets = copy.widgets.map(w => w.kind === 'velocity' ? {...w, tall: true} : w); copy.synced = false;
    const F = await page(MO, html); F.w.localStorage.setItem(k, JSON.stringify(copy));
    F.$('#db-btn').click(); await until(() => F.$('#db-pins .dw[data-kind=velocity]'), 'the dashboard on the next page'); await saved();
    const srv = await api(MO, 'GET', 'dashboard/layout?team=' + team);
    ok(F.$('#db-pins .dw[data-kind=velocity]').classList.contains('tall') && srv.widgets?.find(w => w.kind === 'velocity')?.tall === true && JSON.parse(F.w.localStorage.getItem(k)).synced === true, 'a layout change the server never got comes back after a reload, and is sent then');
    F.close();
    // The layout on the server can't be read (#936): nothing can be changed, so what the page shows instead (nothing, or
    // this browser's older copy) never replaces it; Try again brings it and the controls back.
    const old = JSON.stringify({widgets: [{id: 'old', kind: 'velocity', plan: null, w: 1, tall: false}], synced: true});
    for (const [had, what] of [[null, 'no copy'], [old, 'an older copy']]) {
      const G = await page(MO, html), f = G.w.fetch; let puts = 0; if (had) G.w.localStorage.setItem(k, had);
      G.w.fetch = (u, o) => {if (!String(u).startsWith('/api/dashboard/layout')) return f(u, o); if (o?.method === 'PUT') puts++; return Promise.reject(new Error('no network'))};
      G.$('#db-btn').click(); await until(() => G.$('#db-err'), 'the layout\'s failed load'); await settle();
      ok(G.$('#db-add').disabled && G.$('#db-more').disabled && !G.$('#dash .drag-handle') && !G.$('#dash .dw-more') && !!G.$('#db-pins') === !!had && /Cannot reach the server/.test(G.$('#db-err').textContent),
        `with the person's layout not loaded and ${what} here, the Dashboard says so and offers no change`);
      G.w.fetch = f; G.$('#db-retry').click(); await until(() => !G.$('#db-err') && !G.$('#db-add').disabled, 'Try again');
      ok(G.$('#db-pins .dw[data-kind=velocity]').classList.contains('tall') && G.$('#db-pins .drag-handle') && !puts && JSON.stringify((await api(MO, 'GET', 'dashboard/layout?team=' + team)).widgets) === JSON.stringify(srv.widgets),
        `Try again loads the person's own layout (${what}) and leaves the saved one as it was`);
      G.close()}}
  // Sam's sample Training starts today; on a weekend or holiday it has no working day today, so nobody is out.
  const workToday = new Date(today + 'T00:00:00Z').getUTCDay() % 6 !== 0 && !(await api(MO, 'GET', 'holidays?year=' + today.slice(0, 4))).holidays.some(h => h.date === today);
  const outN = workToday ? 1 : 0;
  const calName = cal.textContent.replace(/\s+/g, ' ').trim();
  ok(calName.startsWith(`Calendar, ${outN ? outN : 'no one'} out today`), 'its name says how many are out today: ' + calName);
  {const cw = cal.ownerDocument.defaultView; cw.dispatchEvent(new cw.KeyboardEvent('keydown', {key: 'Tab'}))} cal.focus(); await settle();
  ok($('.tip')?.textContent.startsWith(`${outN} out today`), `its tooltip says "${outN} out today"`);
  ok($('.tip #cal-tip-out')?.textContent.length > 0, "and lists who's out in the next two weeks: " + $('.tip #cal-tip-out')?.textContent);
  cal.blur(); cal.click(); await settle();
  ok($('#calendar') && !$('#views') && cal.getAttribute('aria-current') === 'page', 'Calendar replaces the plan in the main area');
  // the Team tab plans the current PI (#227): its sprints over the time-off grid, capacity per sprint, a flag, the tally
  const daysOffTxt = n => `${n} ${n === 1 ? 'day' : 'days'} off`;
  const piSprints = async () => { const l = await api(MO, 'GET', 'sprints'); return l.sprints.filter(s => s.pi_id === l.pis[0].id) };
  {const pis = (await api(MO, 'GET', 'pis')).pis, ss = await piSprints();
    await until(() => $('#plan-cap tr[data-cap]'), 'the PI plan');
    ok($('#cal-month').textContent === pis[0].name && $('#plan-zoom [data-zoom=pi]').getAttribute('aria-pressed') === 'true', 'the Team tab opens on the current PI: ' + $('#cal-month').textContent);
    ok($$('#ooo-grid thead th[data-sprint]').map(th => th.querySelector('.plan-bn').textContent).join() === ss.map(s => s.name).join(), 'its sprints are bands over the grid, in order');
    ok($$('#ooo-grid tbody tr[data-person]').length === 4 && !$('#ooo-grid thead th.wk[data-date]'), 'everyone\'s row is under them, weekends hidden');
    await A.more('plan-wk');
    ok($$('#ooo-grid thead th.wk[data-date]').length >= 2, 'Show weekends, in More, brings them back');
    await A.more('plan-wk');
    const tables = await Promise.all(ss.map(s => api(MO, 'GET', 'capacity?sprint=' + s.id))), mo = tables.map(t => t.rows.find(r => r.person_id === ids[MO]));
    const fi = mo.findIndex(r => r.flag === 'open'), cell = $(`#plan-cap tr[data-cap="${ids[MO]}"] td[data-flag=open] .plan-cb`);
    ok(fi >= 0 && cell?.getAttribute('aria-label') === `Mo Member, ${ss[fi].name}: planned ${mo[fi].planned_sp}, available ${mo[fi].available_sp}, ${mo[fi].planned_sp - mo[fi].available_sp} over, ${daysOffTxt(mo[fi].ooo_days)}`,
      'Mo\'s flagged sprint is an orange cell saying so: ' + cell?.getAttribute('aria-label'));
    ok(cell.querySelector('[data-n=planned]')?.textContent === String(mo[fi].planned_sp) && cell.querySelector('[data-n=available]')?.textContent === String(mo[fi].available_sp)
      && /Short/.test(cell.querySelector('.plan-fl')?.textContent) && !/→/.test($('#plan-cap').textContent), 'it shows Planned and Available in their own columns, with a Short flag and no arrows');
    ok(cell?.tagName === 'SPAN' && !$('#plan-cap button.plan-cb'), 'a member sees capacity read only');
    const sum = k => mo.reduce((n, r) => n + (r[k] ?? 0), 0), tot = k => tables.reduce((n, t) => n + t.totals[k], 0);
    const cols = el => ['planned', 'available', 'free'].map(k => el?.querySelector(`[data-n=${k}]`)?.textContent).join();
    const free = (p, a) => (a < p ? `${p - a} over` : `${a - p} free`);
    // Free counts the sprints that haven't ended (#589).
    const live = tables.map(t => !t.ended), sumL = k => mo.reduce((n, r, i) => n + (live[i] ? r[k] ?? 0 : 0), 0), totL = k => tables.reduce((n, t, i) => n + (live[i] ? t.totals[k] : 0), 0);
    ok(cols($(`#plan-cap tr[data-cap="${ids[MO]}"] .plan-tally`)) === [sum('planned_sp'), sum('available_sp'), free(sumL('planned_sp'), sumL('available_sp'))].join(), 'the PI tally totals Mo\'s sprints, as the Capacity tab counts them');
    ok(cols($('#plan-total')) === [tot('planned_sp'), tot('available_sp'), free(totL('planned_sp'), totL('available_sp'))].join() && $('#plan-planned').textContent === String(tot('planned_sp')), 'the team row and the summary total the PI');
    ok(!await A.inMore('plan-edit'), 'a member gets no Edit sprints');
    $('#plan-zoom [data-zoom=month]').click(); await settle()}
  ok($('#cal-tab-team').getAttribute('aria-selected') === 'true' && $('#cal-month').textContent === `${MONTHS[+today.slice(5, 7) - 1]} ${today.slice(0, 4)}`, 'Month zoom shows this month');
  ok($$('#ooo-grid tbody tr').map(r => r.querySelector('.ooo-nm').textContent).join() === 'Ada Admin,Mo Member (you),Pat Manager,Sam Member', 'one row per person in my team');
  // the Holiday bank (#208): my pips and what's left under my name, and from 1 November the reminder
  const flText = r => r.querySelector('.hb-n')?.textContent;
  ok(flText(A.row(ids[MO])) === '2 left' && A.row(ids[MO]).querySelectorAll('.hb-p.fed').length >= 10 && !flText(A.row(ids[SAM])), 'my row shows my Holiday bank: federal days booked and 2 left; a member sees no one else\'s: ' + flText(A.row(ids[MO])));
  ok(today.slice(5) >= '11-01' ? $('#fl-remind')?.textContent === '2 Holiday days left, use by Dec 31.' : !$('#fl-remind'),
    'from 1 November a reminder says how many are left to use by Dec 31: ' + $('#fl-remind')?.textContent);
  ok($$('#ooo-grid thead th.wk').length >= 8 && $('#ooo-grid thead th.tdy')?.dataset.date === today, 'weekends are shaded and today is marked');
  ok(A.block(ids[SAM], 'Training'), 'the sample OOO shows: Sam is out today');
  ok($$('#ooo-grid tr.can').map(r => +r.dataset.person).join() === String(ids[MO]), 'a member can change only their own row');
  for (let i = 0; i < 12 && !$('#cal-month').textContent.startsWith('December'); i++) {$('#cal-next').click(); await settle()}
  ok($$('#ooo-grid thead th.hol').some(th => /, Christmas Day$/.test(th.getAttribute('aria-label'))), 'holidays are marked: Christmas Day in December');
  $('#cal-today').click(); await settle();
  ok($('#cal-month').textContent.endsWith(today.slice(0, 4)) && $('#ooo-grid thead th.tdy'), 'Today goes back to this month');
  // Sam started on Mar 1 (#828): February's federal holiday is booked on the others' rows, not on his
  for (let i = 0; i < 12 && !$('#cal-month').textContent.startsWith('February'); i++) {$('#cal-prev').click(); await settle()}
  {const fedOn = who => A.row(ids[who]).querySelectorAll('td[data-fed]').length;
    ok(['ada@demo.example', MO, PAT].some(fedOn) && !fedOn(SAM), 'a federal holiday before someone\'s start date isn\'t booked on their row')
    // nor does the form say it is, when Sam's own time off covers it
    const fed = $('#ooo-grid thead th.hol').dataset.date, F = await page(SAM, html);
    F.$('#cal-btn').click(); await settle(); F.$('#plan-zoom [data-zoom=month]')?.click(); await settle();
    for (let i = 0; i < 12 && !F.$('#cal-month').textContent.startsWith('February'); i++) {F.$('#cal-prev').click(); await settle()}
    F.$('#ooo-add').click(); await settle(); F.commit(F.$('#ooo-start'), fed); await settle(); F.commit(F.$('#ooo-end'), new Date(Date.parse(fed) + 864e5).toISOString().slice(0, 10)); await settle();
    ok(/ · federal, before Sam Member's start date$/.test(F.$(`#ooo-daylist [data-day="${fed}"]`)?.textContent), 'the form says a federal holiday before the start date isn\'t booked: ' + F.$(`#ooo-daylist [data-day="${fed}"]`)?.textContent);
    F.close()}
  $('#cal-today').click(); await settle();
  // The month the time-off steps below use: a January or February, whose federal holiday is always the third Monday
  // (mon + 14), clear of the sample time off around today. Not one with a holiday on its first Monday or too short for
  // mon + 22, so the steps meet the same days whenever this runs (#864).
  const workMonth = (() => {for (let k = 1; ; k++) {
    const first = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 + k, 1)), y = first.getUTCFullYear(), m = first.getUTCMonth(), mon1 = 1 + (8 - first.getUTCDay()) % 7;
    if (m < 2 && first - Date.parse(today) >= 20 * 864e5 && mon1 + 22 <= new Date(Date.UTC(y, m + 1, 0)).getUTCDate() && (m === 1 || mon1 > 2)) return `${MONTHS[m]} ${y}`}})();
  const toMonth = async (P, name) => {for (let i = 0; i < 40 && P.$('#cal-month').textContent !== name; i++) {P.$('#cal-next').click(); await settle()}};
  await toMonth(A, workMonth);
  const days = $$('#ooo-grid thead th[data-date]').map(th => th.dataset.date);
  const mon = days.find(x => new Date(x + 'T00:00:00Z').getUTCDay() === 1 && x.slice(8) <= '07'), wed = days[days.indexOf(mon) + 2];

  // adding with the form
  $('#ooo-add').click(); await settle();
  ok($('#ooo-dlg') && $('#ooo-h').textContent === 'Add time off' && $('#ooo-add').textContent === 'Add time off' && !$('#ooo-who'), 'Add time off opens a form; a member adds only their own');
  // pop-ups opened from a dialog sit over it (#160): the date picker takes the dialog's layer, a picked day fills the
  // field and leaves the dialog open, and Esc closes the picker before the dialog
  const calBtn = () => $('#ooo-start').parentElement.querySelector('.datef-b[aria-label^="Choose date"]');
  const esc = P => (P.d.activeElement ?? P.d.body).dispatchEvent(new P.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
  calBtn().click(); await settle();
  const d15 = $$('.dcal td[data-date]').find(td => td.dataset.date.endsWith('-15'))?.dataset.date;
  ok($('.dcal')?.classList.contains('indlg') && !$('.menu:not(.indlg)'), 'the First day picker opens on the layer over the dialog');
  $(`.dcal td[data-date="${d15}"]`).click(); await settle();
  ok($('#ooo-start').value === boxTxt(d15) && !$('.dcal') && $('#ooo-dlg'), 'picking a day fills First day and keeps the dialog open');
  calBtn().click(); await settle(); esc(A); await settle();
  ok(!$('.dcal') && $('#ooo-dlg'), 'Esc closes the picker first, leaving the dialog open');
  esc(A); await settle();
  ok(!$('#ooo-dlg'), 'a second Esc closes the dialog');
  // a click on the backdrop (#211) closes a form nothing was changed in; a changed one stays, nudging Save and Cancel
  // (Radix acts on the click that follows the press.)
  const clickBackdrop = async () => {const ov = $('#ooo-dlg').parentElement; A.ptr(ov, 'pointerdown'); A.ptr(ov, 'click'); await settle()};
  $('#ooo-add').click(); await settle(); calBtn().click(); await settle(); await clickBackdrop();
  ok(!$('.dcal') && $('#ooo-dlg') && !$('#ooo-dlg.nudge'), 'a click on the backdrop with the date picker open closes only the picker');
  await clickBackdrop();
  ok(!$('#ooo-dlg'), 'a click on the backdrop closes an unchanged Add OOO');
  // a weekend only has no working day (#586): nothing to add, so Add is off
  $('#ooo-add').click(); await settle();
  A.commit($('#ooo-start'), '2026-06-13'); await settle(); A.commit($('#ooo-end'), '2026-06-14'); await settle();
  ok(/No working days/.test($('#ooo-uses').textContent) && $('#ooo-save').disabled, 'Add time off over a weekend only says it has no working days, and Add is off (#586)');
  A.commit($('#ooo-end'), '2026-06-15'); await settle();
  ok(!$('#ooo-save').disabled, 'with a working day in it, Add is on again');
  $('#ooo-cancel').click(); await settle();
  $('#ooo-add').click(); await settle();
  A.commit($('#ooo-start'), mon); await settle(); A.commit($('#ooo-end'), wed); A.typeTo($('#ooo-note'), 'Vacation'); await settle();
  // The browser's Back is held the same way (#649).
  {const h = A.w.location.hash; A.w.history.back(); await until(() => $('#ooo-dlg.nudge'), 'the nudge'); await settle();
    ok(A.w.location.hash === h && $('#ooo-note').value === 'Vacation' && /unsaved changes/.test($('.dlg-nudge').textContent), 'Back keeps a changed form open and says why, at its own address')}
  await clickBackdrop();
  ok($('#ooo-dlg.nudge') && $('.dlg-nudge')?.textContent === 'You have unsaved changes: Save or Cancel' && $('#ooo-note').value === 'Vacation', 'a click on the backdrop keeps a changed form open and says why');
  ok($('#ooo-uses').textContent === 'This uses 3 PTO days' && $$('#ooo-daylist li').length === 3 && $('#ooo-setall [data-type=pto][aria-pressed=true]'), 'the form lists each day, PTO by default, and counts them: ' + $('#ooo-uses').textContent);
  $('#ooo-save').click(); await settle();
  const vac = A.block(ids[MO], 'Vacation');
  ok(!$('#ooo-dlg') && vac && vac.style.getPropertyValue('--span') === '3' && vac.querySelector('.tt-seg.pto') && !vac.querySelector('.tt-tag') && vac.querySelector('.tt-l')?.textContent === 'Vacation', 'saving adds a PTO block over the days, untagged (#220)');

  // adding by dragging
  const fri = days[days.indexOf(mon) + 4], thu = days[days.indexOf(mon) + 3], cell = x => A.row(ids[MO]).querySelector(`td[data-date="${x}"]`);
  // React applies the drag's start in a microtask, as a browser's next pointer event would come after it.
  const xAt = day => ({clientX: 100 + days.indexOf(day) * 30 + 15, clientY: 30});
  A.ptr(cell(thu), 'pointerdown', xAt(thu)); await settle(); A.ptr(cell(fri), 'pointermove', xAt(fri)); await settle(); esc(A); await settle();
  A.ptr(cell(fri), 'pointerup', xAt(fri)); await settle();
  ok(!cell(fri).classList.contains('drag') && !$('#ooo-dlg'), 'Esc while marking days takes the marks away, and letting go opens nothing (#1023)');
  A.ptr(cell(thu), 'pointerdown', xAt(thu)); await settle(); A.ptr(cell(fri), 'pointermove', xAt(fri)); await settle();
  ok(cell(fri).classList.contains('drag') && cell(thu).classList.contains('drag'), 'dragging across my row marks the days');
  A.ptr(cell(fri), 'pointerup', xAt(fri)); await settle();
  ok($('#ooo-start')?.value === boxTxt(thu) && $('#ooo-end')?.value === boxTxt(fri), 'letting go opens the form with those days');
  A.typeTo($('#ooo-note'), 'Training'); $('#ooo-save').click(); await settle();
  ok(A.block(ids[MO], 'Training'), 'and saving adds them');

  // editing and deleting
  A.block(ids[MO], 'Training').click(); await settle();
  ok($('#ooo-h').textContent === 'Change Mo Member\'s time off' && $('#ooo-del'), 'a click on my block opens it to change or delete');
  A.typeTo($('#ooo-note'), 'Course'); $('#ooo-save').click(); await settle();
  ok(A.block(ids[MO], 'Course') && !A.block(ids[MO], 'Training'), 'changing the note saves');
  A.block(ids[MO], 'Course').click(); await settle(); A.commit($('#ooo-start'), '2026-06-13'); await settle(); A.commit($('#ooo-end'), '2026-06-14'); await settle();
  ok(/No working days/.test($('#ooo-uses').textContent) && $('#ooo-save').disabled && !$('#ooo-del').disabled, 'changing it to a weekend only can\'t be saved, only deleted (#840)');
  $('#ooo-del').click(); await settle();
  ok(!$('#ooo-dlg') && !A.block(ids[MO], 'Course'), 'Delete removes it');

  // moving and resizing a block by dragging it (#189)
  {const x = day => 100 + days.indexOf(day) * 30 + 15, at = k => days[days.indexOf(mon) + k];
    const mine = async () => (await api(MO, 'GET', `ooo?from=${days[0]}&to=${days.at(-1)}`)).ooo.find(o => o.note === 'Vacation');
    const drag = async (el, from, to, end = true) => {
      A.ptr(el, 'pointerdown', {clientX: x(from), clientY: 30}); await settle();
      A.ptr(el, 'pointermove', {clientX: x(from) + 2, clientY: 30}); A.ptr(el, 'pointermove', {clientX: x(to), clientY: 30}); await settle();
      if (end) {A.ptr(el, 'pointerup', {clientX: x(to), clientY: 30}); el.dispatchEvent(new A.w.MouseEvent('click', {bubbles: true, cancelable: true})); await settle()}
    };
    ok(!A.row(ids[PAT]).querySelector('.ooo-h') && A.block(ids[MO], 'Vacation').querySelectorAll('.ooo-h').length === 2, 'my blocks have a handle at each end; others\' have none');
    await drag(A.block(ids[MO], 'Vacation'), mon, at(2), false);
    ok($('#ooo-hint')?.textContent.endsWith('· 3 working days') && A.block(ids[MO], 'Vacation').closest('td').previousElementSibling?.dataset.date === at(1), 'while dragging, the block follows and a hint shows its days: ' + $('#ooo-hint')?.textContent);
    A.ptr(A.block(ids[MO], 'Vacation'), 'pointerup', {clientX: x(at(2))}); A.block(ids[MO], 'Vacation').click(); await settle();
    let v = await mine();
    ok(v.start === at(2) && v.end === at(4) && !$('#ooo-dlg') && /^Moved your time off to /.test($('#toast').textContent), 'letting go moves it two days, keeping its length, without opening the form');
    // Its last day is a Holiday and the middle one part-day OOO, so Undo has types to put back.
    await api(MO, 'PATCH', 'ooo/' + v.id, {rev: v.rev, days: [{day: at(2), type: 'pto'}, {day: at(3), type: 'ooo', from: '09:00', to: '10:00'}, {day: at(4), type: 'holiday'}]}); await A.refresh();
    await drag(A.block(ids[MO], 'Vacation').querySelector('.ooo-h.r'), at(4), at(3));
    v = await mine();
    ok(v.start === at(2) && v.end === at(3), 'dragging its right end shortens it by a day');
    $('#toast-act').click(); await settle();
    v = await mine();
    ok(v.end === at(4) && v.days.map(d => d.type).join() === 'pto,ooo,holiday' && v.days[1].from === '09:00', 'Undo in the toast puts the last day back with every day\'s type: ' + v.days.map(d => d.type).join());
    await api(MO, 'PATCH', 'ooo/' + v.id, {rev: v.rev, type: 'pto'}); await A.refresh(); v = await mine();
    const gap = await api(MO, 'POST', 'ooo', {start: at(7), end: at(7), note: 'Gap'}); await A.refresh();
    await drag(A.block(ids[MO], 'Vacation'), at(2), at(6), false);
    ok($('#ooo-hint.bad')?.textContent.startsWith('Overlaps') && A.block(ids[MO], 'Vacation').classList.contains('bad'), 'over another block of mine the hint turns red: ' + $('#ooo-hint')?.textContent);
    A.ptr(A.block(ids[MO], 'Vacation'), 'pointerup', {clientX: x(at(6))}); await settle();
    v = await mine();
    ok(v.start === at(2) && /stays where it was/.test($('#toast').textContent), 'and letting go there leaves it where it was');
    // Friday only, dragged to Saturday: no working day in it, so it's refused as the dialog refuses it (#881).
    await api(MO, 'PATCH', 'ooo/' + v.id, {rev: v.rev, start: at(4)}); await A.refresh();
    await drag(A.block(ids[MO], 'Vacation'), at(4), at(5));
    v = await mine();
    ok(v.start === at(4) && v.days.length === 1 && /^No working days: .* stays where it was/.test($('#toast').textContent) && !$('#toast-act'), 'dragging it onto a weekend only is refused, and it stays: ' + $('#toast').textContent);
    await api(MO, 'PATCH', 'ooo/' + v.id, {rev: v.rev, start: at(2)}); await A.refresh(); v = await mine();
    await drag(A.block(ids[MO], 'Vacation'), at(2), at(3), false);
    A.w.dispatchEvent(new A.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    ok(!$('#ooo-hint') && (await mine()).start === at(2), 'Esc cancels a drag');
    A.ptr(A.block(ids[MO], 'Vacation'), 'pointerup'); A.block(ids[MO], 'Vacation').click(); await settle();
    ok(!$('#ooo-dlg'), 'letting go after Esc doesn\'t open the block');
    await drag(A.block(ids[MO], 'Vacation'), at(2), at(3), false);
    A.w.dispatchEvent(new A.w.PointerEvent('pointercancel', {bubbles: true})); await settle();
    A.ptr(A.block(ids[MO], 'Vacation'), 'pointerup', {clientX: x(at(3))}); await settle();
    ok(!$('#ooo-hint') && (await mine()).start === at(2), 'a cancelled pointer cancels the drag, and a later release saves nothing');
    // Pat changes it while Mo is dragging, so Mo's page still has the old rev when Mo lets go.
    await drag(A.block(ids[MO], 'Vacation'), at(2), at(3), false);
    await api(PAT, 'PATCH', 'ooo/' + v.id, {end: at(5), rev: (await mine()).rev});
    A.ptr(A.block(ids[MO], 'Vacation'), 'pointerup', {clientX: x(at(3))}); await settle();
    v = await mine();
    ok(v.start === at(2) && v.end === at(5) && /changed this OOO just now/.test($('#toast').textContent) && !$('#toast-act'), 'a drag that hits someone else\'s change says so, offers no Undo, and keeps theirs');
    await api(MO, 'PATCH', 'ooo/' + v.id, {end: at(4), rev: v.rev}); await A.refresh();
    A.ptr(A.block(ids[MO], 'Vacation'), 'pointerdown', {clientX: x(at(2))}); A.ptr(A.block(ids[MO], 'Vacation'), 'pointerup', {clientX: x(at(2)) + 2}); A.block(ids[MO], 'Vacation').click(); await settle();
    ok($('#ooo-dlg'), 'a press without a drag still opens the form');
    $('#ooo-cancel').click(); await settle();
    await api(MO, 'DELETE', 'ooo/' + gap.id, {}); await A.refresh()}

  // the Month view (#191)
  {const at = k => days[days.indexOf(mon) + k], box = d => $(`#ooo-month .om-day[data-date="${d}"]`), bar = t => $$('#ooo-month [data-ooo]').find(b => `${b.querySelector('.om-nm')?.textContent} ${b.querySelector('.tt-l')?.textContent}` === t);
    const pt = d => {const i = $$('#ooo-month .om-day').indexOf(box(d)); return {clientX: 100 + (i % 7) * 30 + 15, clientY: 100 + Math.floor(i / 7) * 50 + 25}};
    $('#cal-tab-month').click(); await settle();
    ok($('#ooo-month') && !$('#ooo-grid') && bar('Mo · Vacation'), 'Month shows weeks with a bar for an existing entry');
    ok(A.w.localStorage.getItem('planner.oooview.' + ids[MO]) === 'month', 'the view is remembered for me');
    ok($('#ooo-month .om-week .om-day').dataset.date <= days[0] && new Date($('#ooo-month .om-day').dataset.date + 'T00:00:00Z').getUTCDay() === 0, 'weeks start on Sunday, from the week of the 1st');
    await api('ada@demo.example', 'PATCH', 'modules/calendar', {options: {week_monday: true}}); await A.refresh();
    await until(() => new Date($('#ooo-month .om-day').dataset.date + 'T00:00:00Z').getUTCDay() === 1, 'Monday-first weeks');
    ok($('#ooo-month .om-dows span').textContent === 'Mon', 'with the admin\'s week-start option, Month\'s weeks start on Monday (#530)');
    await api('ada@demo.example', 'PATCH', 'modules/calendar', {options: {week_monday: false}}); await A.refresh();
    await until(() => new Date($('#ooo-month .om-day').dataset.date + 'T00:00:00Z').getUTCDay() === 0, 'Sunday-first weeks again');
    A.ptr(box(at(11)), 'pointerdown', pt(at(11))); await settle(); A.ptr(box(at(12)), 'pointermove', pt(at(12))); await settle();
    ok(box(at(11)).classList.contains('drag') && box(at(12)).classList.contains('drag'), 'dragging across days marks them');
    A.ptr(box(at(12)), 'pointerup', pt(at(12))); await settle();
    ok($('#ooo-start')?.value === boxTxt(at(11)) && $('#ooo-end')?.value === boxTxt(at(12)), 'letting go opens Add with those days');
    A.typeTo($('#ooo-note'), 'Workshop'); $('#ooo-save').click(); await settle();
    ok(bar('Mo · Workshop'), 'and saving adds a bar');
    const ws = () => api(MO, 'GET', `ooo?from=${days[0]}&to=${days.at(-1)}`).then(r => r.ooo.find(o => o.note === 'Workshop'));
    const wb = bar('Mo · Workshop');
    A.ptr(wb, 'pointerdown', pt(at(11))); await settle(); A.ptr(wb, 'pointermove', {...pt(at(11)), clientX: pt(at(11)).clientX + 3}); A.ptr(wb, 'pointermove', pt(at(10))); await settle();
    ok(/ · \d+ working days?$/.test($('#ooo-hint')?.textContent), 'dragging a bar shows the hint: ' + $('#ooo-hint')?.textContent);
    A.ptr(wb, 'pointerup', pt(at(10))); await settle();
    let w = await ws();
    ok(w.start === at(10) && w.end === at(11), 'and letting go moves it a day, as in Team');
    A.ptr(bar('Mo · Workshop'), 'pointerdown', {clientX: 1, clientY: 1}); A.ptr(bar('Mo · Workshop'), 'pointerup'); bar('Mo · Workshop').click(); await settle();
    ok($('#ooo-h')?.textContent === 'Change Mo Member\'s time off', 'a click on a bar opens it');
    $('#ooo-cancel').click(); await settle();
    $(`#om-people [data-person="${ids[MO]}"]`).click(); await settle();
    ok(!$$('#ooo-month [data-ooo]').some(b => b.textContent.startsWith('Mo ·')) && $(`#om-people [data-person="${ids[MO]}"]`).getAttribute('aria-pressed') === 'false', 'hiding a person hides their bars');
    $(`#om-people [data-person="${ids[MO]}"]`).click(); await settle();
    ok(bar('Mo · Workshop'), 'and showing them brings them back');
    box(at(13)).dispatchEvent(new A.w.KeyboardEvent('keydown', {key: ' ', bubbles: true, cancelable: true})); await settle();
    ok($('#ooo-start')?.value === boxTxt(at(13)) && $('#ooo-end')?.value === boxTxt(at(13)), 'Space on a day box opens Add for that day');
    $('#ooo-cancel').click(); await settle();
    await api(MO, 'DELETE', 'ooo/' + w.id, {rev: w.rev});
    $('#cal-tab-team').click(); await settle();
    ok($('#ooo-grid'), 'Team is back')}

  // the Year view (#223): twelve small months tinted by who is out; a day lists them and opens Month there
  {const yr = today.slice(0, 4), mo = () => $$('#ooo-year .oy-d[data-out]').find(d => d.dataset.tip.includes('Mo Member'));
    const was = $('#cal-month').textContent;
    $('#cal-tab-year').click(); await settle(); $('#cal-today').click(); await settle();
    ok($$('#ooo-year .oy-m').length === 12 && $('#cal-month').textContent === yr && A.w.localStorage.getItem('planner.oooview.' + ids[MO]) === 'year', 'Year is a tab showing twelve months, remembered for me');
    ok($$('#ooo-year .oy-d').length === (+yr % 4 ? 365 : 366) && $(`#ooo-year .oy-d[data-date="${today}"]`).classList.contains('tdy'), 'every day of the year, today ringed');
    {const tab = $$('#ooo-year .oy-d').filter(d => d.tabIndex === 0), k = key => {A.w.document.activeElement.dispatchEvent(new A.w.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}))}, add = n => new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
      ok(tab.length === 1 && tab[0].dataset.date === today, 'only today is in the tab order');
      // Keys stop at the year's ends, so in its first days the walk goes forward.
      const at = add(today.slice(5) <= '01-08' ? 8 : -8);
      tab[0].focus(); for (const x of at > today ? ['ArrowDown', 'ArrowRight'] : ['ArrowUp', 'ArrowLeft']) {k(x); await settle()}
      ok(A.w.document.activeElement?.dataset.date === at && $$('#ooo-year .oy-d').filter(d => d.tabIndex === 0).length === 1, 'arrow keys move by week and day, and the tab stop follows');
      k('PageUp'); await settle();
      ok(A.w.document.activeElement?.dataset.date?.slice(5, 7) === String(Math.max(1, +at.slice(5, 7) - 1)).padStart(2, '0'), 'Page Up goes back a month');
      k('Home'); await settle();
      ok(A.w.document.activeElement?.dataset.date?.endsWith('-01'), 'Home goes to the 1st')}
    ok(!$('#tt-legend') && $$('#oy-key .oy-sw').length === 7, 'Year has its own key instead of the type legend');
    const d = mo();
    ok(d && /\bl[1-4]\b/.test(d.className), 'a day Mo is off is tinted and lists Mo');
    $(`#om-people [data-person="${ids[MO]}"]`).click(); await settle();
    ok(!mo(), 'hiding Mo in the people panel takes Mo out of the year');
    $(`#om-people [data-person="${ids[MO]}"]`).click(); await settle();
    $('#cal-next').click(); await settle();
    ok($('#cal-month').textContent === String(+yr + 1) && !$('#ooo-year .tdy'), 'Next goes to next year');
    $('#cal-today').click(); await settle();
    const day = mo().dataset.date; mo().click(); await settle();
    ok($('#cal-tab-month').getAttribute('aria-selected') === 'true' && A.w.document.activeElement?.dataset.date === day, 'clicking a day opens Month at that day');
    // back to the month the Week view's steps expect
    $('#cal-tab-team').click(); await settle(); $('#cal-today').click(); await settle();
    for (let i = 0; i < 24 && $('#cal-month').textContent !== was; i++) {$('#cal-next').click(); await settle()}}

  // the Week view (#209): a tab of its own, hours down the side; drag to add OOO, move it, and change its end
  {const col = d => $(`#ooo-week .wk-col[data-date="${d}"]`), y = h => h * 40, wed = days[days.indexOf(mon) + 16];
    const cx = () => 100 + $$('#ooo-week .wk-col').indexOf(col(wed)) * 30 + 15;
    const wptr = (type, o) => A.w.dispatchEvent(new A.w.PointerEvent(type, {bubbles: true, button: 0, ...o}));
    $('#cal-tab-week').click(); await settle();
    ok($('#cal-tab-week').getAttribute('aria-selected') === 'true' && $('#ooo-week') && !$('#ooo-grid') && A.w.localStorage.getItem('planner.oooview.' + ids[MO]) === 'week', 'Week is a tab, remembered for me');
    const shown = $$('#ooo-week .wk-col').map(c => c.dataset.date);
    // it opens on the hours picked (#224): 7 AM by default, and follows a new range, a new week and coming back
    const top = () => $('#ooo-week .wk-scroll').scrollTop;
    ok(top() === 7 * 40, 'the hour grid opens at 7 AM, not midnight: ' + top());
    await A.pick($('#wk-from'), '9'); await A.pick($('#wk-to'), '17');
    ok(top() === 9 * 40, 'picking 9 AM to 5 PM scrolls to 9 AM: ' + top());
    $('#ooo-week .wk-scroll').scrollTop = 0; $('#cal-next').click(); await settle();
    ok(top() === 9 * 40, 'a new week lands on the hours again: ' + top());
    $('#cal-prev').click(); await settle();
    $('#cal-tab-month').click(); await settle(); $('#cal-tab-week').click(); await settle();
    ok(top() === 9 * 40, 'and so does coming back to the tab, with the saved range: ' + top());
    await A.pick($('#wk-from'), '7'); await A.pick($('#wk-to'), '19');
    ok(shown.length === 7 && new Date(shown[0] + 'T00:00:00Z').getUTCDay() === 0, 'it shows seven days from Sunday: ' + $('#cal-month').textContent);
    $('#wk-mode [data-mode="5"]').click(); await settle();
    ok($$('#ooo-week .wk-col').length === 5 && new Date($('#ooo-week .wk-col').dataset.date + 'T00:00:00Z').getUTCDay() === 1, 'Work week shows Monday to Friday');
    $('#wk-mode [data-mode="7"]').click(); await settle();
    $('#cal-next').click(); await settle();
    ok($('#ooo-week .wk-col').dataset.date === new Date(Date.parse(shown[0]) + 7 * 864e5).toISOString().slice(0, 10), 'next goes a week on');
    $('#cal-prev').click(); await settle();
    for (let i = 0; i < 5 && !col(wed); i++) {$('#cal-next').click(); await settle()}
    A.ptr(col(wed), 'pointerdown', {clientX: cx(), clientY: y(10)}); await settle(); wptr('pointermove', {clientY: y(12)}); await settle();
    ok($('#ooo-week .wk-add')?.textContent.startsWith('10a–'), 'dragging in the hour grid marks the hours: ' + $('#ooo-week .wk-add')?.textContent);
    wptr('pointerup', {clientY: y(12)}); await settle();
    ok($('#ooo-start')?.value === boxTxt(wed) && $('#ooo-one [data-type=ooo][aria-pressed=true]'), 'letting go opens Add as OOO on that day');
    A.typeTo($('#ooo-note'), 'Standup'); $('#ooo-save').click(); await settle();
    const st = () => api(MO, 'GET', `ooo?from=${wed}&to=${wed}`).then(r => r.ooo.find(o => o.note === 'Standup'));
    let e = await st();
    ok(e?.days[0].from === '10:00' && e.days[0].to === '12:00', 'and saving keeps those hours');
    const blk = () => $(`#ooo-week .wk-b[data-ooo="${e.id}"]`);
    ok(blk()?.textContent.startsWith('Mo10a–12p') && $(`#wk-people [data-person="${ids[MO]}"] .om-pd`)?.textContent.includes('2h'), 'its block sits at its hours, and the people panel counts it: ' + blk()?.textContent);
    // Esc, and the system taking the pointer (#1023), leave the block and the form alone.
    for (const [how, stop] of [['Esc', () => esc(A)], ['a cancelled pointer', () => wptr('pointercancel', {})], ['a window that loses focus', () => A.w.dispatchEvent(new A.w.Event('blur'))]]) {
      A.ptr(blk(), 'pointerdown', {clientX: cx(), clientY: y(10)}); wptr('pointermove', {clientX: cx(), clientY: y(12)}); await settle();
      const lifted = blk().classList.contains('dragging'); stop(); await settle();
      const back = blk().textContent.startsWith('Mo10a–12p') && !blk().classList.contains('dragging');
      wptr('pointerup', {clientX: cx(), clientY: y(12)}); await settle();
      ok(lifted && back && (await st()).rev === e.rev, `${how} puts a dragged block back, and letting go saves nothing`);
      A.ptr(col(wed), 'pointerdown', {clientX: cx(), clientY: y(14)}); wptr('pointermove', {clientX: cx(), clientY: y(16)}); await settle();
      const marked = !!$('#ooo-week .wk-add'); stop(); wptr('pointerup', {clientX: cx(), clientY: y(16)}); await settle();
      ok(marked && !$('#ooo-week .wk-add') && !$('#ooo-dlg'), `and ${how} while marking hours opens no form`)}
    // So does leaving the view with the button still down: letting go on another one saves nothing.
    A.ptr(blk(), 'pointerdown', {clientX: cx(), clientY: y(10)}); wptr('pointermove', {clientX: cx(), clientY: y(12)}); await settle();
    $('#cal-tab-month').click(); await settle(); wptr('pointerup', {clientX: cx(), clientY: y(12)}); await settle(); const left = (await st()).rev === e.rev;
    $('#cal-tab-week').click(); await settle();
    ok(left && blk()?.textContent.startsWith('Mo10a–12p'), 'leaving the Week view while dragging a block saves nothing');
    // Three from the steps above are up, and the next would wait for a place.
    for (const x of $$('.toast-x')) x.click();
    A.ptr(blk(), 'pointerdown', {clientX: cx(), clientY: y(10)}); wptr('pointermove', {clientX: cx(), clientY: y(12)}); await settle();
    wptr('pointerup', {clientX: cx(), clientY: y(12)}); await settle();
    e = await st();
    ok(e.days[0].from === '12:00' && e.days[0].to === '14:00' && /^Moved your OOO to .*12:00/.test($('#toast').textContent), 'dragging a block moves it, in 15-minute steps: ' + $('#toast').textContent);
    A.ptr(blk().querySelector('.wk-edge'), 'pointerdown', {clientX: cx(), clientY: y(14)}); wptr('pointermove', {clientX: cx(), clientY: y(15.25)}); await settle();
    wptr('pointerup', {clientX: cx(), clientY: y(15.25)}); await settle();
    e = await st();
    ok(e.days[0].from === '12:00' && e.days[0].to === '15:15', 'and its bottom edge changes the end');
    await api(MO, 'DELETE', 'ooo/' + e.id, {rev: e.rev}); await A.refresh();
    // With Holiday hidden, resizing the OOO half of an OOO + Holiday entry keeps the Holiday day (the view's copy of
    // the entry lacks it).
    const thu = days[days.indexOf(wed) + 1];
    let mix = await api(MO, 'POST', 'ooo', {start: wed, end: thu, note: 'Mixed', days: [{day: wed, type: 'ooo', from: '10:00', to: '12:00'}, {day: thu, type: 'holiday'}]}); await A.refresh();
    for (const x of $$('.toast-x')) x.click();
    $('#wk-holiday').click(); await settle();
    A.ptr($(`#ooo-week .wk-b[data-ooo="${mix.id}"] .wk-edge`), 'pointerdown', {clientX: cx(), clientY: y(12)}); wptr('pointermove', {clientX: cx(), clientY: y(13)}); await settle();
    wptr('pointerup', {clientX: cx(), clientY: y(13)}); await settle();
    mix = (await api(MO, 'GET', `ooo?from=${wed}&to=${thu}`)).ooo.find(o => o.id === mix.id);
    ok(mix.days.map(d => `${d.type}${d.to ?? ''}`).join() === 'ooo13:00,holiday', 'a resize keeps the entry\'s days the view hides: ' + mix.days.map(d => d.type).join());
    $('#toast-act').click(); await settle();
    mix = (await api(MO, 'GET', `ooo?from=${wed}&to=${thu}`)).ooo.find(o => o.id === mix.id);
    ok(mix.days.map(d => `${d.type}${d.to ?? ''}`).join() === 'ooo12:00,holiday', 'and Undo puts back the whole entry');
    $('#wk-holiday').click(); await settle();
    await api(MO, 'DELETE', 'ooo/' + mix.id, {rev: mix.rev}); await A.refresh();
    $('#cal-tab-team').click(); await settle();
    ok($('#ooo-grid') && $('#ooo-grid thead .ooo-off')?.getAttribute('aria-label') === 'Days off this month', 'Team is back, with a days-off column')}

  // marking a Holiday day, a floating holiday (#149, #207), with the form and with a right-click
  const year = days[0].slice(0, 4), fday = days[days.indexOf(mon) + 9];
  $('#ooo-add').click(); await settle();
  A.commit($('#ooo-start'), fday); await settle(); A.commit($('#ooo-end'), fday); await settle();
  ok($('#ooo-one [data-type=pto][aria-pressed=true]') && !$('#ooo-daylist') && !$('#ooo-setall'), 'one day shows just its type, PTO to start with');
  $('#ooo-one [data-type=holiday]').click(); await settle();
  ok($('#ooo-bank')?.textContent === `Uses 1 of Mo's Holiday days: 2 left → 1 left in ${year}.`, 'choosing Holiday says what it does to the bank: ' + $('#ooo-bank')?.textContent);
  $('#ooo-save').click(); await settle();
  const fl = A.blockOn(ids[MO], fday);
  ok(fl?.querySelector('.tt-seg.holiday .tt-tag')?.textContent === 'HOL' && /1 Holiday/.test(fl.getAttribute('aria-label')), 'a Holiday day shows in its colour with a HOL tag and says so');
  ok(flText(A.row(ids[MO])) === '1 left' && A.row(ids[MO]).querySelectorAll('.hb-p.other').length === 1, 'and the bank goes down, a pink pip for it: ' + flText(A.row(ids[MO])));
  $('#ooo-add').click(); await settle();
  A.commit($('#ooo-start'), days[days.indexOf(mon) + 14]); await settle(); A.commit($('#ooo-end'), days[days.indexOf(mon) + 16]); await settle();
  $('#ooo-setall [data-type=holiday]').click(); await settle();
  // Tuesday and Wednesday: the Monday is a federal holiday.
  ok($$('#ooo-daylist li .ooo-type').length === 2 && $$('#ooo-daylist li [data-type=holiday][aria-pressed=true]').length === 2 && $('#ooo-bank.bad'), 'Set all makes every working day Holiday, and the form warns there aren\'t enough left');
  ok($('#ooo-save').disabled && $('#ooo-bank').textContent === `This needs 2 Holiday days but Mo has 1 left in ${year}. Pick PTO for the rest.` && !$('#ooo-err'), 'booking more than is left is off, with one message (#589): ' + $('#ooo-bank').textContent);
  $('#ooo-cancel').click(); await settle();
  const cm = el => el.dispatchEvent(new A.w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 40}));
  cm(fl); await settle();
  ok($('#cm [data-type=holiday] .cm-on') && $('#cm [data-type=pto]'), 'right-click on my block offers All PTO and All Holiday, Holiday ticked');
  $('#cm [data-type=pto]').click(); await settle();
  ok(A.blockOn(ids[MO], fday)?.querySelector('.tt-seg.pto') && flText(A.row(ids[MO])) === '2 left', 'All PTO in the menu turns it into PTO, giving the day back');
  cm(A.blockOn(ids[MO], fday)); await settle(); $('#cm [data-type=holiday]').click(); await settle();
  ok(A.blockOn(ids[MO], fday)?.querySelector('.tt-seg.holiday') && flText(A.row(ids[MO])) === '1 left', 'and All Holiday books it again');

  // a federal holiday on my row (#208): booked as Holiday, marked worked from its pop-up and taken back
  {const fc = () => A.row(ids[MO]).querySelector('td[data-fed]'), fd = fc()?.dataset.date;
    ok(fc()?.dataset.fed === 'booked' && fc().textContent === 'HOL' && fc().querySelector('button').getAttribute('aria-label').endsWith('Mo Member: booked as Holiday. Details'), 'a federal holiday shows on my row as booked Holiday');
    fc().querySelector('button').click(); await settle();
    ok($('.hb-pop')?.textContent.includes('Booked as Holiday automatically (federal). Uses 1 of Mo\'s ') && $('#hb-act')?.textContent === 'Worked this day', 'its pop-up says it uses a bank day and offers Worked this day');
    const offBefore = +A.row(ids[MO]).querySelector('td.ooo-off').dataset.off;
    $('#hb-act').click(); await settle();
    ok(+A.row(ids[MO]).querySelector('td.ooo-off').dataset.off === offBefore - 1, 'a worked federal day is one day off less this month');
    ok(fc()?.dataset.fed === 'worked' && fc().querySelector('.hb-c.worked') && !fc().classList.contains('hol') && flText(A.row(ids[MO])) === '2 left', 'Worked makes it a plain working day for me, back in my bank');
    $('#ooo-add').click(); await settle(); A.commit($('#ooo-start'), fd); await settle(); A.commit($('#ooo-end'), fd); await settle();
    ok($('#ooo-one'), 'a worked federal day can be booked like any working day'); $('#ooo-cancel').click(); await settle();
    fc().querySelector('button').click(); await settle();
    ok($('#hb-act')?.textContent === 'Took this day off after all', 'its pop-up offers to take it off after all'); $('#hb-act').click(); await settle();
    // Inside someone's time off the holiday keeps its chip, over their block (#589). The month's third Monday, and Pat,
    // who has no start date: a holiday before a person starts isn't theirs, and Sam starts in March.
    const at = k => days[days.indexOf(mon) + 14 + k], o = await api(PAT, 'POST', 'ooo', {start: at(-3), end: at(1), note: 'Long weekend'}); await A.refresh();
    const sc = A.row(ids[PAT]).querySelector(`td[data-date="${at(0)}"]`);
    ok(sc.dataset.fed === 'booked' && sc.querySelector('.hb-c')?.getAttribute('aria-label').endsWith('Pat Manager: booked as Holiday. Details') && A.block(ids[PAT], 'Long weekend'), 'a federal holiday inside time off still shows HOL and opens its details');
    {const S = await page(PAT, html); S.$('#cal-btn').click(); await settle(); S.$('#plan-zoom [data-zoom=month]').click(); await settle(); await toMonth(S, workMonth);
      S.row(ids[PAT]).querySelector(`td[data-date="${at(0)}"] .hb-c`).click(); await settle();
      ok(/^Pat has time off covering .+\. To mark it worked, change the time off first\.$/.test(S.$('#hb-why')?.textContent) && !S.$('#hb-act'), 'its pop-up says to change the time off first, and offers no Worked this day: ' + S.$('#hb-why')?.textContent);
      S.$$('.hb-pop button').find(x => x.textContent === 'Close').click(); await settle();
      // A refusal over it writes its days as the page does, and goes once the days change.
      S.$('#ooo-add').click(); await settle();
      S.commit(S.$('#ooo-start'), at(1)); await settle(); S.commit(S.$('#ooo-end'), at(2)); await settle(); S.$('#ooo-save').click(); await until(() => S.$('#ooo-err'), 'the overlap to be refused');
      ok(/^That overlaps time off already booked, [A-Z][a-z]{2} \d+ to [A-Z][a-z]{2} \d+, \d{4}$/.test(S.$('#ooo-err').textContent), 'an overlap names the days in words: ' + S.$('#ooo-err').textContent);
      S.commit(S.$('#ooo-end'), at(3)); await settle(); ok(!S.$('#ooo-err'), 'and changing the days takes the message away'); S.close()}
    await api(PAT, 'DELETE', 'ooo/' + o.id, {}); await A.refresh();
    ok(fc()?.dataset.fed === 'booked' && flText(A.row(ids[MO])) === '1 left', 'and that books it again');
    // Holiday banking off (#222): the pop-up says why and offers nothing; the server refuses too.
    await api('ada@demo.example', 'PUT', 'floating/banking', {mode: 'off'}); await A.refresh();
    fc().querySelector('button').click(); await settle();
    ok(!$('#hb-act') && $('#hb-why')?.textContent.startsWith("Federal holidays can't be banked here"), 'with banking off, the pop-up explains and has no Worked this day');
    // The server's refusal is pinned by tests/api/bank.test.ts.
    A.w.dispatchEvent(new A.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    await api('ada@demo.example', 'PUT', 'floating/banking', {mode: 'any'}); await A.refresh();
    // Half-day PTO (#202): hidden until an admin allows it; then a morning shows as a half block and counts half a day.
    {const hd = days[days.indexOf(mon) + 15], offOf = () => +A.row(ids[MO]).querySelector('td.ooo-off').dataset.off;
      $('#ooo-add').click(); await settle(); A.commit($('#ooo-start'), hd); await settle(); A.commit($('#ooo-end'), hd); await settle();
      ok($('#ooo-one') && !$('#ooo-one [data-half]'), 'with half days off, a PTO day has no Morning or Afternoon'); $('#ooo-cancel').click(); await settle();
      await api('ada@demo.example', 'PATCH', 'modules/calendar', {options: {half_day_pto: true}}); await A.refresh();
      const was = offOf();
      $('#ooo-add').click(); await settle(); A.commit($('#ooo-start'), hd); await settle(); A.commit($('#ooo-end'), hd); await settle();
      $('#ooo-one [data-half=am]').click(); await settle();
      ok(/ − 4 h → /.test($('#ooo-pto')?.textContent ?? ''), 'a morning uses 4 h of PTO: ' + $('#ooo-pto')?.textContent);
      $('#ooo-save').click(); await settle();
      ok(A.blockOn(ids[MO], hd)?.querySelector('.tt-seg.pto.half-am')?.textContent === 'AM' && offOf() === was + 0.5, 'it shows as a half block, AM, and counts half a day off');
      $('#cal-tab-year').click(); await settle();
      {const yd = $(`#ooo-year .oy-d[data-date="${hd}"]`);
        ok(yd?.dataset.tip.includes('Mo Member (half-day PTO)') && /\bl1\b/.test(yd.className) && $(`#om-people [data-person="${ids[MO]}"] .om-pd`).textContent.endsWith('.5d'), 'Year: the morning is half-day PTO, the lightest tint, and half a day in the year: ' + yd?.dataset.tip)}
      $('#cal-tab-team').click(); await settle();
      A.blockOn(ids[MO], hd).click(); await settle(); $('#ooo-del').click(); await settle();
      await api('ada@demo.example', 'PATCH', 'modules/calendar', {options: {half_day_pto: false}}); await A.refresh()}
    // An empty bank: the form says so before saving.
    await api(PAT, 'PUT', 'floating/people/' + ids[MO], {allowance: 0}); await A.refresh();
    $('#ooo-add').click(); await settle(); A.commit($('#ooo-start'), days[days.indexOf(mon) + 15]); await settle(); A.commit($('#ooo-end'), days[days.indexOf(mon) + 15]); await settle();
    $('#ooo-one [data-type=holiday]').click(); await settle();
    ok($('#ooo-bank.bad')?.textContent.startsWith(`Mo Member has no Holiday days left in ${year} (`), 'with the bank empty, choosing Holiday says so: ' + $('#ooo-bank')?.textContent);
    ok($('#ooo-save').disabled && $('#ooo-bank').textContent.endsWith('Pick PTO instead, or a PM can free one by marking a federal day as worked.'), 'and Add is off');
    $('#ooo-cancel').click(); await settle();
    await api(PAT, 'PUT', 'floating/people/' + ids[MO], {allowance: null}); await A.refresh()}

  // a type for each day (#207): PTO, part-day OOO with its times, and Holiday in one entry, across a weekend
  {const at = k => days[days.indexOf(mon) + k], [f, sa, su, m, t] = [18, 19, 20, 21, 22].map(at), li = x => $(`#ooo-daylist li[data-day="${x}"]`);
    $('#ooo-add').click(); await settle();
    A.commit($('#ooo-start'), f); await settle(); A.commit($('#ooo-end'), t); A.typeTo($('#ooo-note'), 'Family visit'); await settle();
    ok($$('#ooo-daylist li').length === 5 && [sa, su].every(x => li(x).classList.contains('wk') && li(x).textContent.endsWith('Weekend · not counted')) && !li(sa).querySelector('button'), 'every day is listed; weekends are greyed out and not counted');
    li(f).querySelector('[data-type=ooo]').click(); await settle();
    ok(li(f).querySelector('[data-t=from]')?.getAttribute('aria-label') === `${A.$('#ooo-daylist li .ooo-dl').textContent}, away from` && li(f).querySelector('.ooo-hrs').textContent === '2 h', 'choosing OOO shows labelled from and to times');
    await A.pick(li(f).querySelector('[data-t=to]'), '17:00'); await A.pick(li(f).querySelector('[data-t=from]'), '09:00');
    ok(li(f).querySelector('.ooo-full')?.textContent.startsWith('That\'s a full day; use PTO instead?'), 'an OOO over the whole working day suggests PTO');
    await A.pick(li(f).querySelector('[data-t=to]'), '08:00');
    ok(li(f).querySelector('.ooo-hrs').textContent === 'The end time must be after the start time.' && !/-/.test($('#ooo-uses').textContent) && $('#ooo-save').disabled, 'an end before the start says so once, with no negative total, and Add is off (#589)');
    await A.pick(li(f).querySelector('[data-t=from]'), '13:00'); await A.pick(li(f).querySelector('[data-t=to]'), '15:30');
    li(t).querySelector('[data-type=holiday]').click(); await settle();
    ok($$('#ooo-uses .tt-chip').map(c => c.textContent).join('|') === '1 PTO day|1 Holiday|2.5 h OOO' && !li(f).querySelector('.ooo-full'), 'the live total counts PTO days, Holiday days and OOO hours: ' + $('#ooo-uses').textContent);
    $('#ooo-save').click(); await settle();
    const mixed = A.block(ids[MO], 'Family visit'), segs = [...(mixed?.querySelectorAll('.tt-seg') ?? [])].map(x => x.dataset.type).join();
    ok(!$('#ooo-dlg') && mixed && segs === 'ooo,pto,holiday' && mixed.querySelector('.tt-seg.ooo .ico') && /OOO Fri .*, 1:00 PM to 3:30 PM/.test(mixed.getAttribute('aria-label')),
      'the entry shows OOO as a clock pill, then PTO and Holiday blocks, and names the times: ' + segs);
    ok(A.row(ids[MO]).querySelector(`td[data-date="${sa}"]`)?.classList.contains('wk'), 'the weekend inside it stays shaded');
    mixed.click(); await settle();
    ok(li(f)?.querySelector('[data-type=ooo][aria-pressed=true]') && li(f).querySelector('[data-t=to]').textContent === '3:30 PM' && li(t).querySelector('[data-type=holiday][aria-pressed=true]') && li(m).querySelector('[data-type=pto][aria-pressed=true]'),
      'changing it shows each day\'s saved type and times');
    $('#ooo-cancel').click(); await settle();
    ok($$('#tt-legend > span').map(x => x.textContent.split(' ')[0]).join() === 'PTO,Holiday,OOO,Federal,Federal,Holiday', 'the legend lists the three types, federal holidays booked and worked, and the bank');
    const e = (await api(MO, 'GET', `ooo?from=${f}&to=${t}`)).ooo.find(o => o.note === 'Family visit');
    await api(MO, 'DELETE', 'ooo/' + e.id, {rev: e.rev}); await A.refresh()}

  // a second person: the PM, live updates both ways (#135)
  const B = await page(PAT, html);
  {B.$('#app-set').click(); await settle();
    B.$('#ap-people').click(); await settle();
    ok(B.$(`#pt-people [data-person="${ids[SAM]}"] .pt-mo`) && !B.$(`#pt-people [data-person="${ids['ada@demo.example']}"] .pt-mo`), 'a PM edits their team\'s people but gets no edit button on the admin\'s row');
    B.$('#ap-x').click(); await settle()}
  B.$('#cal-btn').click(); await settle();
  // the PM edits planned SP in the plan, with the Capacity tab's checks, and Mo sees it without a reload (#227)
  {const s = (await piSprints())[0], was = (await api(PAT, 'GET', 'capacity?sprint=' + s.id)).rows.find(r => r.person_id === ids[SAM]).planned_sp;
    await until(() => B.$('#plan-cap button.plan-cb'), 'the PM\'s plan');
    const edit = async v => {
      B.$(`#plan-cap tr[data-cap="${ids[SAM]}"] button.plan-cb`).click(); await settle();
      const input = B.$('#plan-cap td.editing input');
      B.commit(input, v); await settle();
      input.dispatchEvent(new B.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await settle();
    };
    await edit('1.25');
    ok(/whole or half numbers/.test(B.$('#toast').textContent), 'a planned SP that isn\'t in halves is refused');
    // Too much, then Enter: said in words, and the cell stays open with what was typed (#589).
    B.$(`#plan-cap tr[data-cap="${ids[SAM]}"] button.plan-cb`).click(); await settle();
    {const input = B.$('#plan-cap td.editing input'); B.typeTo(input, '1000'); input.dispatchEvent(new B.w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle();
      ok(B.$('#toast').textContent === 'Story points are whole or half numbers from 0 to 999.' && B.$('#plan-cap td.editing input')?.value === '1000' && input.getAttribute('aria-invalid') === 'true', 'planned SP 1000 is refused in words and stays to be corrected: ' + B.$('#toast').textContent);
      input.dispatchEvent(new B.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await settle()}
    await edit('12.5');
    await until(async () => (await api(PAT, 'GET', 'capacity?sprint=' + s.id)).rows.find(r => r.person_id === ids[SAM]).planned_sp === 12.5, 'the new SP saved');
    await until(() => B.$(`#plan-cap tr[data-cap="${ids[SAM]}"] .plan-cb [data-n=planned]`)?.textContent === '12.5', 'the PM\'s cell');
    $('#plan-zoom [data-zoom=pi]').click(); await A.refresh();
    await until(() => $(`#plan-cap tr[data-cap="${ids[SAM]}"] .plan-cb [data-n=planned]`)?.textContent === '12.5', 'Mo\'s cell');
    ok(true, 'a planned SP edited in the plan reaches a teammate\'s plan without a reload');
    await edit(String(was)); $('#plan-zoom [data-zoom=month]').click(); await settle();
    await B.more('plan-edit');
    ok(B.$('#pi-dlg') && B.$('#pi-name').value === (await api(PAT, 'GET', 'pis')).pis[0].name, 'the PM\'s Edit sprints lists the PIs');
    // #588: a second PI can't take a name the team already uses, and taking a sprint from another PI is said first
    {const pis0 = (await api(PAT, 'GET', 'pis')).pis, p1 = pis0[0].name;
      await B.pick(B.$('#pi-pick'), 'new'); B.typeTo(B.$('#pi-name'), ' ' + p1.toLowerCase() + ' '); B.$('#pi-save').click(); await settle();
      ok(B.$('#pi-name').getAttribute('aria-invalid') === 'true' && B.$('#pi-name-err')?.textContent === `${p1.toLowerCase()} is already a PI's name. Give this one its own: plan items keep their PI by name.` && (await api(PAT, 'GET', 'pis')).pis.length === pis0.length,
        'a new PI named like one the team has is refused under its name, and none is added');
      B.typeTo(B.$('#pi-name'), 'PI X'); await settle();
      {const ov = B.$('#pi-dlg').parentElement; B.ptr(ov, 'pointerdown'); B.ptr(ov, 'click'); await settle()}
      ok(B.$('#pi-name')?.value === 'PI X' && /unsaved changes/.test(B.$('#pi-dlg .dlg-nudge').textContent), 'a click outside the PI form keeps what was typed and says there are unsaved changes (#992)');
      await B.pick(B.$('#pi-pick'), String(pis0[0].id)); await settle(); const asked = B.$('#pi-drop-dlg p')?.textContent;
      {const key = t => !B.d.activeElement.dispatchEvent(new B.w.KeyboardEvent(t, {key: 'Enter', bubbles: true, cancelable: true})), same = key('keypress'); key('keydown');
        ok(same && !key('keypress'), 'the Enter that picked the PI doesn\'t also press Cancel; the next one does (#1030)')}
      await cancel(B);
      ok(/^What you changed in the new PI isn't saved yet/.test(asked) && !B.$('#pi-drop-dlg') && B.$('#pi-name').value === 'PI X' && B.d.activeElement?.id === 'pi-pick', 'picking another PI asks before it drops what was typed, and Cancel keeps it, back on the list (#1030)');
      B.$('#pi-cap').click(); await settle(); const asksCap = !!B.$('#pi-drop-dlg'); if (asksCap) await cancel(B);
      ok(asksCap && B.$('#pi-name')?.value === 'PI X' && B.$('#cal-tab-team').getAttribute('aria-selected') === 'true', 'the Capacity tab link asks too, and Cancel stays (#1030)');
      await B.pick(B.$('#pi-pick'), String(pis0[0].id)); await settle(); B.$('#pi-drop-ok').click(); await settle();
      ok(B.$('#pi-name').value === p1 && !B.$('#pi-drop-dlg'), 'Drop changes shows the PI picked (#1030)');
      await B.pick(B.$('#pi-pick'), 'new'); B.typeTo(B.$('#pi-name'), 'PI X'); await settle();
      const theirs = B.$$('#pi-sprints [data-sprint]').find(r => r.parentElement.textContent.includes('in ' + p1));
      theirs.click(); await settle(); B.$('#pi-save').click(); await settle();
      ok(B.$('#pi-dlg') && B.$('#pi-move')?.textContent.includes(`in ${p1}, which keeps`) && B.$('#pi-save').textContent === 'Move and save' && (await api(PAT, 'GET', 'pis')).pis.length === pis0.length,
        'ticking a sprint another PI has asks first: Save says which PI it leaves and becomes Move and save')}
    // #580: Delete PI asks first, naming the objectives that go with it; Cancel keeps both. A PI with nothing in it goes at once.
    {const tmp = await api(PAT, 'POST', 'pis', {name: 'PI temp'}), bare = await api(PAT, 'POST', 'pis', {name: 'PI empty'});
      await api(PAT, 'POST', 'objectives', {pi_id: tmp.id, title: 'QA objective that must survive', planned_bv: 5});
      const has = async id => (await api(PAT, 'GET', 'pis')).pis.some(p => p.id === id);
      B.$('#pi-cancel').click(); await B.refresh(); await B.more('plan-edit');
      await B.pick(B.$('#pi-pick'), String(bare.id)); B.$('#pi-del').click(); await settle();
      ok(!B.$('#pi-del-dlg') && !(await has(bare.id)) && B.$('#pi-dlg'), 'Delete PI deletes a PI with no sprints, objectives or votes without a question');
      await B.pick(B.$('#pi-pick'), String(tmp.id)); B.$('#pi-del').click(); await settle();
      ok(B.$('#pi-del-h')?.textContent === 'Delete PI temp?' && B.$('#pi-del-dlg p').textContent === 'Its 1 objective is deleted with it. This can\'t be undone.' && await has(tmp.id),
        'Delete PI asks first, naming the objective that goes with it, and deletes nothing yet');
      [...B.$$('#pi-del-dlg button')].find(b => b.textContent === 'Cancel').click(); await settle();
      ok(!B.$('#pi-del-dlg') && B.$('#pi-name').value === 'PI temp' && await has(tmp.id) && (await api(PAT, 'GET', 'objectives?pi=' + tmp.id)).objectives.length === 1,
        'Cancel keeps the PI and its objective');
      await asksOnce(B, '#pi-del', '#pi-del-dlg', 'Delete PI');
      B.$('#pi-del').click(); await settle(); await asks(B, 'pi-del', 'Delete PI');
      await api(PAT, 'PATCH', 'pis/' + tmp.id, {ext_id: 'T-1'}); B.$('#pi-del-ok').click(); await settle();
      ok(await has(tmp.id) && !B.$('#pi-del-dlg') && /changed PI temp just now/.test(B.$('#toast')?.textContent ?? ''), 'a PI someone else just changed stays, and the page says so instead of "deleted" (#992)');
      B.$('#pi-del').click(); await settle(); B.$('#pi-del-ok').click(); await until(() => !B.$('#pi-del-dlg'), 'the PI deleted');
      ok(!(await has(tmp.id)) && (await api(PAT, 'GET', 'objectives?pi=' + tmp.id)).error === 'PI not found' && B.$('#pi-dlg') && B.$('#pi-name').value !== 'PI temp',
        'Delete PI in the question deletes it with its objective, then closes the question')}
    B.$('#pi-cancel').click(); await settle();
    // Objectives (#331, #357, #370): the Team tab shows a one-line summary that opens the Objectives page at that PI; the
    // PM adds one from its empty state and types its actual BV in the row; Mo opens the page from the sidebar, and Mo and
    // Pat vote; both pages show both votes live
    await until(() => B.$('#pio-go'), 'the objectives summary under the PI');
    ok(B.$('#pio-sum-t').textContent === 'No objectives for this PI yet' && !B.$('#pio-list'), 'the Team tab keeps a one-line summary, not the table');
    B.$('#pio-go').click(); await settle();
    await until(() => B.$('#pio-empty #pio-add'), 'the PM\'s empty objectives page');
    ok(B.$('#pio-btn')?.getAttribute('aria-current') === 'page' && !B.$('#ooo-grid'), 'Open objectives opens its own page, marked in the sidebar');
    B.$('#pio-add').focus(); B.$('#pio-add').click(); await settle();
    B.typeTo(B.$('#pio-title'), 'Ship search');
    // A planned BV out of 1–10 is refused under the field, never made 1 or 10 (#644).
    {const said = [];
      for (const v of ['99', '0', '11', '-1']) {B.commit(B.$('#pio-planned'), v); await settle(); B.$('#pio-save').click(); await settle(); said.push(B.$('#pio-dlg') && B.$('#pio-planned').value === v && B.$('#pio-planned').getAttribute('aria-invalid') === 'true' && B.$('#pio-planned-err')?.textContent)}
      ok(said.every(s => s === 'Planned business value is a whole number from 1 to 10.') && !(await api(PAT, 'GET', 'objectives?pi=' + (await api(PAT, 'GET', 'pis')).pis[0].id)).objectives.length,
        'Add objective refuses a planned BV of 99, 0, 11 and -1 with the message under the field, and saves nothing')}
    B.commit(B.$('#pio-planned'), '8'); await settle();
    B.$('#pio-kr-add').click(); await settle(); const kr = B.$$('#pio-krs [data-kr] input');
    // #643: a plan's features, milestones and externals can be linked, not only its tasks
    const lk = await api(PAT, 'POST', 'plans', {name: 'Links', data: {title: 'Links', items: [{id: 'o', type: 'obj', name: 'Goal'}, {id: 'f', type: 'feat', parent: 'o', name: 'Index'}, {id: 't', type: 'task', parent: 'f', name: 'Crawl'}, {id: 'm', type: 'ms', name: 'Beta'}, {id: 'x', type: 'ext', name: 'Vendor'}]}});
    const lk2 = await api(PAT, 'POST', 'plans', {name: 'More links', data: {title: 'More links', items: [{id: 'z', type: 'ms', name: 'Gamma'}]}}); await B.refresh();
    {await pickTwice(B, PAT, 'pio', lk.id, lk2.id);
      await B.pick(B.$('#pio-item'), 'f'); ok(!B.$$('#pio-items [data-item]').length, 'a slow reply doesn\'t put the first plan\'s items under the second in an objective (#1002)')}
    await planGoes(B, 'pio-plan', () => archive(PAT, lk2.id), null, 'Linking to an objective'); await api(PAT, 'DELETE', 'plans/' + lk2.id);
    await B.refresh(); await B.pick(B.$('#pio-plan'), lk.id); await until(() => B.$('#pio-item'), 'the plan\'s items');
    for (const v of ['f', 'm', 'x', 'o', 't']) await B.pick(B.$('#pio-item'), v);
    ok(B.$$('#pio-items [data-item]').map(x => x.dataset.item + ':' + x.querySelector('.lnk').textContent).join() === 'f:Index,m:Beta,x:Vendor,o:Goal,t:Crawl', 'an objective links a feature, a milestone, an external and an objective of a plan as well as a task');
    B.typeTo(kr[0], 'Queries served'); B.typeTo(kr[1], '25'); B.typeTo(kr[2], '100'); await settle();
    // Esc with something typed is refused with the nudge (#647).
    B.$('#pio-title').dispatchEvent(new B.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    ok(B.$('#pio-title')?.value === 'Ship search' && /unsaved changes/.test(B.$('#pio-dlg .dlg-nudge').textContent), 'Esc keeps an objective being typed and says there are unsaved changes');
    B.$('#pio-save').click();
    await until(() => B.$('#pio-list tr[data-obj]') && !B.$('#pio-dlg'), 'the new objective');
    await until(() => B.d.activeElement?.id === 'pio-add', 'focus back on Add objective (#648)');
    ok(B.$('#pio-list button.pio-kr')?.textContent === '1 key result · 25%' && B.$('#pio-list .pio-kr').dataset.tip === 'Queries served: 25 of 100 (25%)', 'a key result shows its progress under the objective (#407)');
    const piId = (await api(PAT, 'GET', 'pis')).pis[0].id, sec = await api(PAT, 'GET', 'objectives?pi=' + piId);
    ok(sec.objectives[0]?.title === 'Ship search' && sec.objectives[0].planned_bv === 8 && !sec.objectives[0].stretch && sec.objectives[0].items.map(i => i.type).join() === 'feat,ms,ext,obj,task', 'the PM adds a committed objective with its planned BV and its linked items');
    await api(PAT, 'PATCH', 'plans/' + lk.id, {archived: true}); await api(PAT, 'DELETE', 'plans/' + lk.id);
    ok(B.$('#pio-pi').textContent.includes((await api(PAT, 'GET', 'pis')).pis[0].name) && B.$('#pio-pred b').textContent === '–' && B.$('#pio-vote #pio-vinfo-btn'),
      'the page names its PI, shows predictability as a stat card, and the vote has its own card with an info button');
    const inl = B.$('#pio-list [data-group=committed] .pio-in'); inl.focus(); B.typeTo(inl, '6'); inl.blur();
    await until(async () => (await api(PAT, 'GET', 'objectives?pi=' + piId)).objectives[0].actual_bv === 6, 'the actual BV typed in the row');
    // The server has it before the page does: the row's status changes once the save's reply lands (#526).
    await until(() => B.$('#pio-list [data-state=part]'), 'the row\'s status after the save');
    ok(B.$('#pio-level') && B.$('#pio-list [data-state=part]'), 'the PM types the actual BV in the row, its status says partly met, and the PM can change the level');
    $('#pio-btn').click(); await settle();
    await until(() => $('#pio-list tr[data-obj]'), 'Mo\'s objectives');
    ok(!$('#pio-add') && $('#pio-list .pio-open').textContent === 'Ship search' && !$('#pio-team') && !$('#pio-level') && !$('#pio-list .pio-in'), 'Mo sees the objective at the current PI but can\'t add one, change the level or type a BV, and picks no team');
    ok($('#pio-who')?.textContent === 'Everyone on the team sees your vote with your name.', 'before anyone votes, the card says the vote is seen with your name (#816)');
    // Its chat (#863): a member who only reads the objectives still talks.
    $('#chat-btn').click(); await live(() => $('#chat-none'), 'the objectives\' chat');
    A.typeTo($('#chat-in'), 'Is search in?'); $('#chat-send').click(); await live(() => B.$('#chat-btn .cnt')?.textContent === '1', 'Mo\'s message counted on Pat\'s page');
    B.$('#chat-btn').click(); await live(() => B.$('[data-msg]'), 'the message on Pat\'s page'); B.$('[data-msg]').focus(); await settle();
    ok(B.$('[data-rmmsg]'), 'a team\'s objectives have a chat for the period, and the team\'s PM can delete anyone\'s message');
    B.$('#chat-btn').click(); $('#chat-btn').click(); await settle();
    $('#pio-fist [data-fist="4"]').click(); B.$('#pio-fist [data-fist="2"]').click();
    await live(() => $('#pio-avg').textContent === 'Average 3 · 2 votes' && B.$('#pio-avg').textContent === 'Average 3 · 2 votes', 'both votes in both pages');
    ok(true, 'two people vote and each page shows the average of both, live');
    ok(B.$('#pio-reason') && !$('#pio-reason'), 'a vote of 2 asks why; a 4 doesn\'t');
    // #645, #773: the vote isn't anonymous; the question says the team reads the answer with your name and vote, and it does.
    B.typeTo(B.$('#pio-reason'), 'Too much scope'); B.$('#pio-reason-ok').click();
    await until(() => /The team sees why, with your name and vote/.test(B.$('#toast')?.textContent ?? ''), 'the thanks for the reason');
    ok(B.$('#pio-why-who')?.textContent === 'Everyone on the team sees this with your name and your vote.' && B.$('#pio-reason').getAttribute('aria-describedby') === 'pio-why-who',
      'the low-vote question and its thanks say the team sees the answer with your name and vote');
    await live(() => /Pat Manager · 2\s*Too much scope/.test($('#pio-ballots')?.textContent ?? '') && /Mo Member · 4/.test($('#pio-ballots').textContent), 'who voted what in Mo\'s page');
    ok(true, 'a member sees each vote with its name, and the PM\'s reason for a 2');
    B.$('#pio-close').click();
    await live(() => !$('#pio-fist') && $('#pio-vstate').textContent === 'Closed', 'the vote closed in Mo\'s page');
    ok(true, 'the PM closes the vote and Mo can no longer vote');
    $('#cal-btn').click(); await settle(); B.$('#cal-btn').click(); await settle();
    $('#plan-zoom [data-zoom=pi]').click(); await settle();
    await until(() => $('#pio-sum-t')?.textContent === '1 objective · Predictability 75% · Confidence 3 from 2 votes', 'Mo\'s summary: ' + $('#pio-sum-t')?.textContent);
    ok(true, 'back on the Team tab, the summary counts the objectives and the votes');
    $('#plan-zoom [data-zoom=month]').click(); await settle();
    B.$('#plan-zoom [data-zoom=month]').click(); await settle()}
  await toMonth(B, workMonth);
  ok(B.block(ids[MO], 'Vacation') && B.$$('#ooo-grid tr.can').length === 4, 'the PM sees Mo\'s OOO and can change anyone\'s in the team');
  ok(B.$$('#ooo-grid .hb').length === 4 && B.blockOn(ids[MO], fday)?.querySelector('.tt-seg.holiday'), 'the PM sees everyone\'s Holiday bank, and Mo\'s Holiday day');
  ok(today.slice(5) >= '11-01' ? B.$('#fl-remind')?.textContent.endsWith(`Still to use: Ada Admin (2), Mo Member (2)${samLeft ? `, Sam Member (${samLeft})` : ''}.`) : !B.$('#fl-remind'),
    'from 1 November the PM sees who on the team still has days: ' + B.$('#fl-remind')?.textContent);
  B.$('#ooo-add').click(); await settle(); B.$('#ooo-who').click(); await settle();
  ok(B.$('.sel-m')?.classList.contains('indlg'), 'the Who list in Add time off opens over the dialog too');
  esc(B); await settle(); esc(B); await settle();
  B.block(ids[MO], 'Vacation').click(); await settle();
  B.typeTo(B.$('#ooo-note'), 'Out sick'); B.$('#ooo-save').click(); await settle();
  await A.refresh();
  ok(A.block(ids[MO], 'Out sick'), 'the PM\'s change shows on Mo\'s page without a reload');
  $('#ooo-add').click(); await settle();
  A.commit($('#ooo-start'), days[days.indexOf(mon) + 7]); await settle(); A.commit($('#ooo-end'), days[days.indexOf(mon) + 7]); A.typeTo($('#ooo-note'), 'Dentist'); $('#ooo-save').click(); await settle();
  await B.refresh();
  ok(B.block(ids[MO], 'Dentist'), 'Mo\'s new OOO shows on the PM\'s page without a reload');
  // #826: a Last day refused for coming before First day is read again once First day changes
  {$('#ooo-add').click(); await settle(); const d = i => days[days.indexOf(mon) + 7 + i], put = async (id, v) => {A.commit($(id), v); await settle()};
    await put('#ooo-start', d(4)); await put('#ooo-end', d(2)); const no = $('#ooo-end').getAttribute('aria-invalid') === 'true';
    await put('#ooo-start', d(3)); ok(no && $('#ooo-end').validationMessage.includes(boxTxt(d(3))), 'a refused Last day\'s message follows First day (#826)');
    await put('#ooo-start', d(1)); ok($('#ooo-end').getAttribute('aria-invalid') !== 'true' && $('#ooo-end').validity.valid && $('#ooo-end').value === boxTxt(d(2)), 'and it is taken once First day is before it (#826)');
    ok($('#ooo-dlg').textContent.includes('This uses 2 PTO days'), 'so the dialog counts both days (#826)'); [...$('#ooo-dlg').querySelectorAll('button')].find(b => b.textContent === 'Cancel').click(); await settle()}
  await api(PAT, 'PATCH', 'people/' + ids[MO], {name: 'Mo M'});
  await A.refresh();
  ok(A.row(ids[MO]).querySelector('.ooo-nm').textContent === 'Mo M (you)', 'a name the PM changed shows on Mo\'s calendar without a reload');

  // the Time off tab (#210): the PM sees the team's PTO hours and Holiday banks, a ledger, adjustments and settings
  {B.$('#cal-tab-timeoff').click(); await settle();
    const to = () => B.$$('#to-table tbody tr'), cellOf = (pid, i) => B.$(`#to-table tbody tr[data-person="${pid}"]`).children[i];
    ok(to().length === 4 && /^\d+ of 24 pay days so far/.test(B.$('#to-pays').textContent) && B.$('#to-table tfoot')?.textContent.startsWith('Team4'), 'Time off has a row per person and a team total: ' + B.$('#to-pays').textContent);
    ok([...B.$(`#to-table tbody tr[data-person="${ids[MO]}"]`).children].slice(1).map(c => c.dataset.l).join() === 'Start,Rate,Accrued,Taken,Balance,Booked,Dec 31,Paid out,Carries over,Hol. used,Hol. left', 'every figure carries its label, shown beside it on a phone (#265)');
    ok(B.$('#to-table td[data-l="Hol. left"]').getAttribute('aria-description') === 'Holidays left in the bank', 'a hint on a table cell is its description for a screen reader (#934)');
    ok(today.slice(5, 7) === '12' ? /^Year end in \d+ days?: /.test(B.$('#to-banner')?.textContent) : !B.$('#to-banner'), 'in December a banner says who will be paid out');
    B.$(`#to-table tr[data-person="${ids[MO]}"] .to-pick`).click(); await settle();
    ok(B.$('#to-ledger-h')?.textContent === `Mo M · PTO ${today.slice(0, 4)}` && B.$$(`#to-ledger [data-kind=${today.slice(5) < '01-15' ? 'to_accrue' : 'accrual'}]`).some(l => /pay days? × 6\.67 h/.test(l.textContent)), 'clicking a person shows their ledger');
    const bal = () => cellOf(ids[MO], 5).querySelector('.to-h').textContent;
    const was = +bal();
    B.$('#to-adjust').click(); await settle();
    B.typeTo(B.$('#to-hours'), '4'); await settle();
    {const ov = B.$('#to-dlg').parentElement; B.ptr(ov, 'pointerdown'); B.ptr(ov, 'click'); await settle()}
    ok(B.$('#to-dlg.nudge'), 'a changed adjustment stays open on a backdrop click');
    B.$('#to-save').click(); await settle();
    ok(B.$('#to-err')?.textContent === 'Say what the adjustment is for.', 'an adjustment needs a note');
    B.typeTo(B.$('#to-note'), 'payroll fix');
    // #826: Save doesn't use the date from before while the Day box holds text it refused; it puts focus there
    {const day0 = B.$('#to-day').value; B.commit(B.$('#to-day'), 'next tuesday'); await settle(); B.$('#to-note').focus(); B.$('#to-save').click(); await settle();
      ok(B.$('#to-dlg') && B.d.activeElement?.id === 'to-day' && B.$('#to-day').value === 'next tuesday' && !B.$('#to-ledger [data-kind=adjust]'), 'Save refuses while the Day box says "Not a date", and goes to that box (#826)');
      B.commit(B.$('#to-day'), day0); await settle()}
    B.$('#to-save').click(); await settle(); await settle();
    // January 1 is the starting balance's own day, which takes no adjustment.
    const jan1 = today.slice(5) === '01-01';
    if (jan1) {ok(/The balance is set outright that day/.test(B.$('#to-err')?.textContent) && +bal() === was, 'an adjustment on the starting balance\'s day is refused, with the reason'); B.$('#to-cancel').click(); await settle()}
    else ok(!B.$('#to-dlg') && Math.abs(+bal() - was - 4) < 0.11 && B.$('#to-ledger [data-kind=adjust]')?.textContent.includes('payroll fix'), 'saving adds it to the balance and the ledger: ' + bal());
    // Reconcile with Unanet (#758): the report's hours next to the balances, nothing changed until Apply
    await B.more('to-reconcile');
    {const want = (+bal() + 3).toFixed(1), [y, m, dd] = today.split('-').map(Number), f = B.$('#to-rec-file'), [first, ...rest] = (await api(PAT, 'GET', 'people')).find(p => p.id === ids[MO]).name.split(' ');
      const csv = `Date Range: 1/1/${y} - ${m}/${dd}/${y}\nPERSON,AVAILABLE\n"${rest.join(' ')}, ${first} (MMEMBER)",${want}0\n"Ghost, Gus (GG)",5.00`;
      Object.defineProperty(f, 'files', {configurable: true, value: [Object.assign(new B.w.File([csv], 'accrual.csv'), {text: async () => csv})]});
      f.dispatchEvent(new B.w.Event('change', {bubbles: true}));
      await until(() => B.$('#to-rec-table'), 'the reconcile preview');
      ok(B.$(`#to-rec-table tr[data-p="${ids[MO]}"]`)?.cells[1].textContent === want + '0' && B.$('#to-rec-skipped')?.textContent.includes('Ghost, Gus (GG) (5.00 h): No one on this team has that name')
        && B.$('#to-rec-missing')?.textContent.startsWith('Not in the report') && bal() !== want, 'Reconcile with Unanet previews the report against the balances, and names who it left alone');
      B.$('#to-rec-apply').click();
      await until(() => !B.$('#to-rec-dlg'), 'the reconcile dialog to close');
      await until(() => bal() === want, 'the balance from Unanet');
      ok(jan1 ? B.$('#to-ledger [data-kind=start]')?.textContent.includes(want) : B.$('#to-ledger [data-kind=set]')?.textContent.includes('From Unanet'), 'applying sets the balance, noted in the ledger as from Unanet');}
    await settle(); await settle();
    await B.more('to-settings');
    const rateIn = B.$(`#to-people tr[data-person="${ids[MO]}"] input[aria-label$="own rate, blank for the default"]`);
    // Refused partway: Save stays off until the list is read again, so a second press can't resend what was saved.
    {let free; const held = new Promise(r => {free = r}); fake = (u, o) => o?.method === 'PUT' && String(u).startsWith('/api/timeoff/people/') ? Promise.reject(new Error('no network'))
      : (o?.method ?? 'GET') === 'GET' && String(u).startsWith('/api/timeoff?') ? held.then(async () => new Response(JSON.stringify(await api(PAT, 'GET', String(u).slice(5))), {status: 200})) : undefined;
      B.typeTo(rateIn, '8'); B.$('#to-set-save').click(); await new Promise(r => setTimeout(r, 100)); const off = B.$('#to-set-save').disabled; fake = null; free(); await until(() => !B.$('#to-set-save').disabled, 'Save again');
      ok(off && B.$('#to-set-err')?.textContent.includes('Cannot reach the server'), 'refused PTO settings keep Save off until the list is back, then say why (#1022)')}
    B.typeTo(rateIn, '8'); B.$('#to-set-save').click(); await settle(); await settle();
    ok(!B.$('#to-set-dlg') && cellOf(ids[MO], 2).textContent === '6.67', 'a new rate applies from the next pay day, so today\'s rate stays');
    ok(B.d.activeElement?.id === 'cal-more-btn', 'closing PTO settings gives focus back to the More button: ' + B.d.activeElement?.id);
    await api(PAT, 'PUT', 'timeoff/people/' + ids[MO], {rate: null});
    // The year picked stays through the page's own reloads (a name change reloads people); last year isn't tracked.
    B.$('#to-prev').click(); await settle();
    await api(PAT, 'PATCH', 'people/' + ids[SAM], {name: 'Sam S'}); await B.refresh();
    ok(B.$('#to-year').textContent === String(+today.slice(0, 4) - 1) && B.$('#to-table tbody .to-nt')?.textContent.startsWith('Not tracked'), 'the year stays put when people reload, and a year before tracking says Not tracked');
    await api(PAT, 'PATCH', 'people/' + ids[SAM], {name: 'Sam Member'});
    B.$('#to-next').click(); await settle();
    // Days off by month (#567, #569): one unit at a time; cells split into PTO over Holiday as the federal check says;
    // the bottom row averages the team total per person
    {const tips = () => B.$$('#to-mo-table .to-mc').map(c => c.dataset.tip), yr = () => B.$('#to-mo-table tfoot .to-yr')?.textContent;
      const jan = () => B.$(`#to-mo-table tr[data-person="${ids[MO]}"] .to-mc[data-month="1"]`);
      ok(B.$$('#to-mo-table tbody tr').length === 4 && B.$$('#to-mo-table thead th').length === 15 && B.$('#to-mo-table tfoot .to-who')?.textContent === 'Average per personteam total ÷ 4 people · with federal holidays', 'Days off by month has a row per person, Jan to Dec and the year, and the average per person');
      ok(B.$(`#to-mo-table thead th.to-now`)?.textContent === ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+today.slice(5, 7) - 1], 'this month is tinted');
      ok(/^Mo M · January \d{4}$/m.test(jan()?.dataset.tip) && /^Federal holiday \(Jan [^)]+\) \d+ h$/m.test(jan()?.dataset.tip) && tips().some(t => /\nPTO, (taken|booked) \(/.test(t)), 'a cell lists its days by type and date: ' + jan()?.dataset.tip);
      ok(B.$(`#to-mo-table tr[data-person="${ids[MO]}"] .to-lbl`)?.textContent === 'PTO + Holiday:Federal:' && jan().querySelectorAll('.to-h').length === 2 && !B.$('#to-mo-table .to-bk') && !/booked/.test(B.$('#to-mo-table tbody').textContent), 'cells split into PTO over Holiday, labelled once per row, with no booked line');
      ok(/ · average per person: \([\d.]+ h PTO and Holiday \+ [\d.]+ h federal\) ÷ 4 people = \d+ h$/.test(B.$('#to-mo-table tfoot .to-yr')?.dataset.tip) && /^\d+ h$/.test(yr()), 'the average spells out its sum: ' + B.$('#to-mo-table tfoot .to-yr')?.dataset.tip);
      const was = yr(), h = parseFloat(was);
      B.$('#to-mo-fed').click(); await settle();
      ok(parseFloat(yr()) < h && /Federal holiday \(Jan [^)]+\) not counted/.test(jan()?.dataset.tip), `turning off federal holidays lowers the average: ${was} → ${yr()}`);
      ok(B.$$('#to-mo-table thead th').length === 14 && !B.$('#to-mo-table .to-lbl') && jan().querySelectorAll('.to-h').length === 1 && / [\d.]+ h PTO and Holiday ÷ 4 people = /.test(B.$('#to-mo-table tfoot .to-yr')?.dataset.tip), 'and leaves one PTO number per cell, with no label column');
      B.$('#to-mo-unit [data-unit="d"]').click(); await settle();
      ok(/^[\d.]+ d$/.test(yr()) && !B.$('#to-mo-table .to-d') && B.$$('#to-mo-table .to-h').every(s => s.classList.contains('to-zero') || / d$/.test(s.textContent)), 'Days shows days alone, no second unit: ' + yr());
      B.$('#to-mo-unit [data-unit="h"]').click(); await settle(); B.$('#to-mo-fed').click(); await settle();
      ok(yr() === was, 'and back');
      jan().click(); await settle();
      ok(B.$('#cal-tab-month')?.getAttribute('aria-selected') === 'true' && B.$('#cal-month')?.textContent.startsWith('January'), 'clicking a cell opens that month in the Month view');
      B.$('#cal-tab-timeoff').click(); await settle()}
    B.$('#cal-tab-team').click(); await settle()}
  // What a page loads for itself (#1041): a failure says why and offers another try, and a failed refresh keeps what was there.
  {const down = () => {fake = u => String(u).startsWith('/api/workload') ? Promise.reject(new Error('no network')) : undefined}, shows = () => !!B.$('#wl-err button') + ',' + !!B.$('#wl-note, #wl-none, #wl-noplans');
    down(); B.$('#cal-tab-work').click(); await until(() => B.$('#wl-err'), 'the failure'); const first = shows();
    fake = null; const again = B.$('#wl-err button'); again?.focus(); again?.click(); await Promise.resolve(); await Promise.resolve(); const held = again?.getAttribute('aria-disabled') === 'true' && B.d.activeElement === again;
    await until(() => !B.$('#wl-err') && shows() === 'false,true', 'the workload').catch(() => {}); await settle(); const at = B.d.activeElement;
    ok(held && /^H[1-3]$/.test(at?.tagName), `Try again keeps the focus while it waits, then its heading has it (#1041): ${held}, ${at?.tagName}`);
    down(); const o = await api(MO, 'POST', 'ooo', {start: days.at(-1), end: days.at(-1), note: 'Refresh'}); await B.refresh(); await until(() => B.$('#wl-err'), 'the failed refresh').catch(() => {});
    ok(first === 'true,false' && shows() === 'true,true', `the Workload tab offers Try again when it can't load, and a failed refresh leaves it on screen (#1041): ${first} then ${shows()}`);
    fake = null; await api(MO, 'DELETE', 'ooo/' + o.id); await B.refresh(); B.$('#cal-tab-team').click(); await settle()}
  // Time off and Capacity are the PM's and admins' (#429): a member gets four tabs; booking PTO shows the balance on that day
  {ok($$('.cal-tabs [role=tab]').map(t => t.textContent).join() === 'Team,Week,Month,Year,Workload' && B.$$('.cal-tabs [role=tab]').length === 7, 'a member gets every tab but Time off and Capacity; the PM all seven');
    $('#ooo-add').click(); await settle();
    const d = days[days.indexOf(mon) + 15]; A.commit($('#ooo-start'), d); await settle(); A.commit($('#ooo-end'), d); await settle(); await settle();
    ok(/^\S+ on \w+ \d+(, \d{4})?: [\d.]+ h − 8 h → -?[\d.]+ h \d+% left/.test($('#ooo-pto')?.textContent), 'booking PTO shows the projected balance on that day: ' + $('#ooo-pto')?.textContent);
    $('#ooo-cancel').click(); await settle()}
  B.close();

  // team-wide holidays (#104): on every row, named on hover; everyone reads the list, an admin changes it for everyone
  // From mid-December it is next year's: Sam's sample Training starts today for two days, and time off over Christmas can't be marked worked (#864).
  const decemberName = `December ${+today.slice(0, 4) + (today.slice(5) >= '12-15' ? 1 : 0)}`;
  const december = P => toMonth(P, decemberName);
  $('#cal-today').click(); await settle(); await december(A);
  const xmas = $$('#ooo-grid thead th.hol').find(th => /, Christmas Day$/.test(th.getAttribute('aria-label')))?.dataset.date;
  const xcells = $$(`#ooo-grid tbody td[data-date="${xmas}"]`);
  ok(xmas && xcells.length && xcells.every(td => td.classList.contains('hol') && td.dataset.tip === 'Christmas Day'), 'a holiday shows on every row, named on hover');
  // Month and Week say how many have a federal holiday as Holiday and who works it (#209).
  await api(SAM, 'POST', 'ooo/worked', {day: xmas});
  $('#cal-tab-month').click(); await settle();
  const xn = () => $(`#ooo-month .om-day[data-date="${xmas}"]`)?.querySelector('.om-hn')?.textContent + ' · ' + $(`#ooo-month .om-day[data-date="${xmas}"] .om-hc`)?.textContent, np = $$('#om-people li').length;
  ok(xn() === `Christmas Day · Holiday for ${np - 1} of ${np}` && $(`#ooo-month .om-day[data-date="${xmas}"] .om-wk`)?.textContent === 'Sam working', 'Month: Christmas is Holiday for all but Sam, who works it: ' + xn());
  $('#cal-tab-week').click(); await settle();
  for (let i = 0; i < 6 && !$(`#ooo-week [data-fed="${xmas}"]`); i++) {$('#cal-next').click(); await settle()}
  ok($(`#ooo-week [data-fed="${xmas}"] .wk-fedn`)?.textContent === `Christmas Day · Holiday for ${np - 1} of ${np}` && $(`#ooo-week [data-fed="${xmas}"] .wk-worked`)?.textContent === 'Sam working', 'Week: the same in the all-day row');
  await api(SAM, 'DELETE', 'ooo/worked', {day: xmas});
  $('#cal-tab-team').click(); await settle(); await december(A);
  await A.more('hol-btn');
  ok($('#hol-dlg') && $$('#hol-fed li').length >= 10 && !$('#hol-fed [role=switch]') && /Only an admin/.test($('#hol-dlg').textContent), 'a member sees the year\'s holidays but can\'t change them');
  ok(A.d.activeElement?.id === 'hol-close' && !$('.tip'), 'the Holidays dialog opens with focus on Close and no tooltip');
  {const ov = $('#hol-dlg').parentElement; A.ptr(ov, 'pointerdown', {pointerType: 'touch'}); A.ptr(ov, 'click', {pointerType: 'touch'}); await settle()}
  ok(!$('#hol-dlg'), 'a tap on the backdrop closes Holidays, which has nothing to lose');
  ok(A.d.activeElement?.id === 'cal-more-btn', 'closing Holidays gives focus back to the More button that opened it: ' + A.d.activeElement?.id);
  // Subscribe (#205): your own feed address, a new one revokes the old.
  await A.more('feed-btn'); await until(() => $('#feed-new'), 'the Subscribe dialog');
  ok($('#feed-dlg') && $('#feed-none') && $('#feed-new').textContent === 'Make my address', 'Subscribe starts with no feed address');
  $('#feed-new').click(); await until(() => $('#feed-url'), 'the feed address');
  const feedUrl = $('#feed-url').value, feedRes = await fetch(feedUrl);
  ok(/\/feed\/[\w-]{32}\.ics$/.test(feedUrl) && feedRes.status === 200 && (await feedRes.text()).startsWith('BEGIN:VCALENDAR'), 'Make my address gives a feed that loads without a sign-in: ' + feedUrl);
  // #1004: a copy the browser refuses says how to do it by hand, until one works; a new address isn't "Copied"
  {const copy = async () => {$('#feed-copy').click(); await settle(); return [$('#feed-copy').textContent, /^Copy didn't work here: select the address/.test($('#feed-dlg [role=alert]')?.textContent)].join()}, none = await copy();
    let got = ''; Object.defineProperty(A.w.navigator, 'clipboard', {configurable: true, value: {writeText: async t => {got = t}}}); const done = await copy(); delete A.w.navigator.clipboard;
    ok(none === 'Copy,true' && done === 'Copied,false' && got === feedUrl, `Copy puts the feed address on the clipboard, or says how to copy it by hand: ${none} then ${done}`)}
  $('#feed-new').click(); await until(() => $('#feed-url')?.value !== feedUrl, 'a new feed address');
  ok($('#feed-copy').textContent === 'Copy', 'a new address starts out not copied');
  // That the old address then 404s is pinned by tests/api/feed.test.ts.
  $('#feed-off').click(); await until(() => $('#feed-none'), 'the feed turned off');
  $('#feed-close').click(); await settle();
  ok(!$('#feed-dlg'), 'Close closes Subscribe');
  // Calendar sync (#358): without --integrations the dialog says why and offers nothing to fill in.
  await A.more('cs-btn'); await until(() => $('#cs-err'), 'the calendar sync dialog');
  ok(/Integrations are off/.test($('#cs-err').textContent) && !$('#cs-url'), 'Sync my calendar says integrations are off');
  $('#cs-close').click(); await settle();
  const C = await page('ada@demo.example', html);
  {C.$('#app-set').click(); await settle();
    C.$('#ap-people').click(); await settle();
    C.$(`#pt-people [data-person="${ids[SAM]}"] .pt-mo`).click(); await settle();
    C.$(`#pt-pm-${ids[SAM]} [data-pe=edit]`).click(); await settle();
    const pd = C.$('#pt-edit');
    ok(pd?.querySelector('[aria-label="Role for Sam Member"][role=combobox]') && pd.querySelector('[aria-label="Team for Sam Member"][role=combobox]') && pd.querySelector(`[data-cap="${ids[SAM]}"]`), 'an admin finds a person\'s role, team and capacity % in their Edit dialog');
    {const cap = () => C.$(`#pt-edit [data-cap="${ids[SAM]}"]`), c0 = (await api('ada@demo.example', 'GET', 'people')).find(p => p.id === ids[SAM]).capacity_pct;
      for (const v of ['0', '101']) {C.commit(cap(), v); await settle(); C.$('#pt-edit-save').click(); await settle()}
      ok(C.$('#pt-edit') && cap().value === '101' && cap().getAttribute('aria-invalid') === 'true' && C.$(`#pt-cap-${ids[SAM]}-err`)?.textContent === 'Capacity is a whole percent from 1 to 100.'
        && (await api('ada@demo.example', 'GET', 'people')).find(p => p.id === ids[SAM]).capacity_pct === c0 && c0 !== undefined, 'capacity % 0 and 101 are refused under the field, not made 1 or 100, and Save keeps the dialog open (#584)')}
    [...C.$$('#pt-edit button')].find(b => b.textContent === 'Cancel').click(); await settle();
    // #771: the only admin can't make themselves a Member; the refusal is said under Role and the dialog stays open.
    {const ADA = 'ada@demo.example', me = (await api(ADA, 'GET', 'people')).find(p => p.login === ADA), role = () => C.$('#pt-edit [aria-label="Role for Ada Admin"]');
      C.$(`#pt-people [data-person="${me.id}"] .pt-mo`).click(); await settle();
      C.$(`#pt-pm-${me.id} [data-pe=edit]`).click(); await settle();
      await C.pick(role(), 'member'); C.$('#pt-edit-save').click(); await until(() => C.$('#pt-role-err'), 'the refusal under Role');
      ok(C.$('#pt-edit') && role().getAttribute('aria-invalid') === 'true' && role().getAttribute('aria-describedby') === 'pt-role-err' && C.$$('#pt-edit .ferr').length === 1
        && C.$('#pt-role-err').textContent === 'This is the only admin who can sign in. Make another admin first: without one, nobody can manage people, modules or access'
        && (await api(ADA, 'GET', 'people')).find(p => p.id === me.id).role === 'admin', 'the only admin making themselves a Member is refused under Role, the dialog stays open and they stay an admin (#771)');
      await C.pick(role(), 'admin');
      ok(!C.$('#pt-role-err') && !role().getAttribute('aria-invalid'), 'picking a role again takes the refusal away');
      [...C.$$('#pt-edit button')].find(b => b.textContent === 'Cancel').click(); await settle()}
    C.$('#pt-tab-activity').click(); await settle();
    ok(C.$('#pt-recent') && C.$('#pt-listed #pt-inactive'), 'an admin\'s Activity tab holds Recent changes and Who is listed');
    {C.$('#pt-tab-people').click(); await settle(); fake = u => /^\/api\/(team\/history|people)\b/.test(String(u)) ? Promise.reject(new Error('no network')) : undefined;
      C.typeTo(C.$('#pt-q'), 'a'); await until(() => C.$('#pt-panel .err, .pt-panel .err'), 'the failed search').catch(() => {}); const kept = !!C.$('.pt-panel .err button') && !!C.$('#pt-people');
      C.$('#pt-tab-activity').click(); await until(() => C.$('#pt-recent .err'), 'the failed changes').catch(() => {}); const why = C.$('#pt-recent .err p')?.textContent; fake = null; C.$('#pt-recent .err button')?.click();
      ok(kept && /^Couldn't load recent changes: ./.test(why) && await until(() => C.$('#pt-log') && !C.$('#pt-recent .err'), 'the changes').then(() => true, () => false), `a search that fails keeps the people listed, and Recent changes offers Try again, which loads them (#1041): ${kept}, ${why}`)}
    C.$('#pt-tab-teams').click(); await settle();
    ok(C.$('#pt-new-open') && C.$$('#pt-teams [data-team] .pt-mo').length === C.$$('#pt-teams [data-team]').length, 'an admin can add a team and open every team');
    C.$('#pt-teams [data-team] .pt-mo').click(); await settle();
    ok(C.$('#pt-team-dlg [aria-label^="Team name,"]') && C.$('#pt-del-ask'), 'a team\'s dialog holds its rename and Delete team');
    // #581: Delete team… names what goes (sprints, PIs, objectives) and who is left with no team; Cancel keeps it all.
    {const ADA = 'ada@demo.example', t0 = (await api(ADA, 'GET', 'teams')).find(t => t.name === C.$('#pt-team-h').textContent), h = t0.holds;
      C.$('#pt-del-ask').click(); await until(() => C.$('#pt-del-dlg'), 'the Delete team question');
      const say = C.$('#pt-del-dlg p').textContent;
      ok(h.sprints > 0 && h.pis > 0 && C.$('#pt-del-h').textContent === `Delete ${t0.name}?` && say.startsWith(`Its ${h.sprints} sprints with their capacity and velocity history, ${h.pis} PI`)
        && say.includes(`Its ${t0.size} people`) && say.endsWith('left with no team. This can\'t be undone.'), 'Delete team… names the sprints, PIs and people it touches: ' + say);
      [...C.$$('#pt-del-dlg button')].find(b => b.textContent === 'Cancel').click(); await settle();
      ok(!C.$('#pt-del-dlg') && C.$('#pt-team-dlg') && (await api(ADA, 'GET', 'teams')).some(t => t.id === t0.id) && (await api(ADA, 'GET', 'sprints?team=' + t0.id)).sprints.length === h.sprints,
        'Cancel keeps the team and its sprints');
      const tmp = await api(ADA, 'POST', 'teams', {name: 'QA tmp'}), sp = await api(ADA, 'POST', 'sprints', {team_id: tmp.id, name: 'S1', start: '2031-03-03', end: '2031-03-14'});
      C.$('#pt-team-close').click(); await C.refresh();
      (await until(() => C.$(`#pt-teams [data-team="${tmp.id}"] .pt-mo`), 'the new team')).click(); await settle();
      C.$('#pt-del-ask').click(); await until(() => C.$('#pt-del-dlg'), 'the Delete team question');
      ok(C.$('#pt-del-dlg p').textContent === 'Its 1 sprint with its capacity and velocity history is deleted, along with any sprint cadence, retro templates and dashboard it has. Afterwards only admins can open its retrospectives and poker decks, nobody can open its health checks, and people see only their own standup notes. This can\'t be undone.',
        'a team with one sprint and nobody on it says just that');
      ok(C.d.activeElement?.textContent === 'Cancel', 'the question opens with Cancel focused, so Enter doesn\'t delete (#816)');
      await cancel(C); await asksOnce(C, '#pt-del-ask', '#pt-del-dlg', 'Delete team'); C.$('#pt-del-ask').click(); await settle();
      await asks(C, 'pt-del', 'Delete team');
      await api(ADA, 'PATCH', 'teams/' + tmp.id, {name: 'QA tmp 2'}); C.$('#pt-del-ok').click(); await settle();
      ok((await api(ADA, 'GET', 'teams')).some(t => t.id === tmp.id) && !C.$('#pt-del-dlg') && C.$('#pt-team-dlg') && /changed QA tmp just now/.test(C.$('#toast')?.textContent ?? ''), 'a team someone else just changed stays, and the page says so instead of "deleted" (#992)');
      C.$('#pt-del-ask').click(); await until(() => C.$('#pt-del-ok'), 'the question again'); C.$('#pt-del-ok').click(); await until(() => !C.$('#pt-team-dlg'), 'the team deleted');
      ok(C.$('#toast').textContent === 'Team "QA tmp 2" deleted.' && !C.$('#pt-del-dlg') && !(await api(ADA, 'GET', 'teams')).some(t => t.id === tmp.id) && (await api(ADA, 'GET', 'sprints/' + sp.id)).error === 'Sprint not found',
        'Delete team in the question deletes the team with its sprint, then both dialogs close');
      [...C.$$('#pt-teams [data-team]')].find(r => r.dataset.team === String(t0.id)).querySelector('.pt-mo').click(); await settle()}
    // #489: an admin takes Sam off the team from its Members, adds him back with Add people, then does both in bulk.
    const rm = () => C.$(`#pt-mem-list [data-rm="${ids[SAM]}"]`);
    await until(rm, 'the team\'s members');
    rm().click(); await until(() => !C.$(`#pt-mem-list [data-member="${ids[SAM]}"]`), 'Sam taken off the team');
    C.$('#pt-add-people').click(); await settle();
    C.typeTo(C.$('#pt-pick-q'), 'Sam'); await until(() => C.$(`#pt-pick-list [data-pick="${ids[SAM]}"] [role=checkbox]`), 'Sam in the picker');
    C.$(`#pt-pick-list [data-pick="${ids[SAM]}"] [role=checkbox]`).click(); await settle();
    const addLabel = C.$('#pt-pick-add').textContent;
    C.$('#pt-pick-add').click(); await until(() => !C.$('#pt-pick') && C.$(`#pt-mem-list [data-member="${ids[SAM]}"]`), 'Sam added back');
    ok(addLabel === 'Add 1 person', 'an admin removes a member from the team dialog and adds them back with Add people: ' + addLabel);
    C.$('#pt-team-close').click(); await settle();
    C.$('#pt-tab-people').click(); await until(() => C.$(`#pt-people [data-person="${ids[SAM]}"] .pt-c-sel [role=checkbox]`), 'the People tab\'s ticks');
    C.$(`#pt-people [data-person="${ids[SAM]}"] .pt-c-sel [role=checkbox]`).click(); await until(() => C.$('#pt-bulk-rm'), 'the bulk bar');
    // The list is read again after each change; the second is made before it has come, and is still this page's own.
    const f1 = C.w.fetch; let come; const held = new Promise(r => {come = r});
    C.w.fetch = async (u, o) => {const r = await f1(u, o); if (String(u).includes('api/people?')) await held; return r};
    C.$('#pt-bulk-rm').click(); (await until(() => C.$('#pt-bulk-go'), 'the bulk dialog')).click();
    await until(async () => (await api('ada@demo.example', 'GET', 'people')).find(p => p.id === ids[SAM]).team_id === null, 'Sam off his team in bulk');
    await until(() => !C.$('#pt-bulk'), 'the selection cleared');
    C.$(`#pt-people [data-person="${ids[SAM]}"] .pt-c-sel [role=checkbox]`).click(); await until(() => C.$('#pt-bulk-move'), 'the bulk bar');
    C.$('#pt-bulk-move').click(); (await until(() => C.$('#pt-bulk-go'), 'the bulk dialog')).click();
    await until(async () => (await api('ada@demo.example', 'GET', 'people')).find(p => p.id === ids[SAM]).team_id !== null, 'Sam moved back in bulk');
    come(); C.w.fetch = f1;
    ok(await until(() => !C.$('#pt-bulk'), 'the bulk bar to go'), 'an admin removes and moves people in bulk from the People tab');
    C.$('#ap-x').click(); await settle()}
  {// #489: Pat (the PM) takes Mo off the team, then adds him back; the picker offers only people with no team.
    const E = await page(PAT, html);
    E.$('#app-set').click(); await settle(); E.$('#ap-people').click(); await settle();
    E.$('#pt-tab-teams').click(); await settle();
    E.$('#pt-teams [data-team] .pt-mo').click(); await until(() => E.$(`#pt-mem-list [data-rm="${ids[MO]}"]`), 'Pat sees Mo in Members');
    ok(E.$(`#pt-mem-list [data-member="${ids[PAT]}"] [data-rm]`) && !E.$(`#pt-mem-list [data-member="${ids['ada@demo.example']}"] [data-rm]`), 'a PM gets Remove for their members, not for an admin');
    E.$(`#pt-mem-list [data-rm="${ids[MO]}"]`).click(); await until(() => !E.$(`#pt-mem-list [data-member="${ids[MO]}"]`), 'Mo taken off');
    E.$('#pt-add-people').click(); await until(() => E.$(`#pt-pick-list [data-pick="${ids[MO]}"] [role=checkbox]`), 'Mo in Pat\'s picker');
    const offered = E.$$('#pt-pick-list [data-pick]'), onTeam = offered.filter(li => li.querySelector('.pt-on')).length;
    E.$(`#pt-pick-list [data-pick="${ids[MO]}"] [role=checkbox]`).click(); await settle();
    E.$('#pt-pick-add').click(); await until(() => E.$(`#pt-mem-list [data-member="${ids[MO]}"]`), 'Mo added back');
    ok(offered.length >= 1 && onTeam === 0, 'a PM removes a member and adds them back, picking only from people with no team: ' + offered.length);
    E.$(`#pt-mem-list [data-rm="${ids[PAT]}"]`).click(); await settle();
    ok(/You'll lose PM access to Data platform/.test(E.$('.pt-ask')?.textContent ?? '') && E.$(`#pt-mem-list [data-member="${ids[PAT]}"]`), 'a PM taking themselves off asks first');
    E.close()}
  C.$('#cal-btn').click(); await settle(); C.$('#plan-zoom [data-zoom=month]').click(); await settle(); await december(C);
  await C.more('hol-btn');
  const sw = () => C.$(`#hol-fed li[data-date="${xmas}"] [role=switch]`);
  ok(sw()?.getAttribute('aria-checked') === 'true', 'an admin gets a switch per holiday');
  sw().click(); await settle();
  const extra = $$('#ooo-grid thead th[data-date]').find(th => !th.className && +th.dataset.date.slice(8) > 1)?.dataset.date;
  C.commit(C.$('#hol-date'), extra); C.typeTo(C.$('#hol-name'), 'Office closure'); await settle();
  {const ov = C.$('#hol-dlg').parentElement; C.ptr(ov, 'pointerdown'); C.ptr(ov, 'click'); await settle()}
  ok(C.$('#hol-dlg.nudge') && C.$('#hol-name').value === 'Office closure', 'a half-filled Add day off keeps Holidays open on a backdrop click');
  C.$('#hol-add-btn').click(); await settle();
  ok(sw().getAttribute('aria-checked') === 'false' && /Office closure/.test(C.$('#hol-add')?.textContent ?? ''), 'the admin turns Christmas off for the year and adds a day off');
  {const f0 = (await api(PAT, 'GET', 'ooo')).bank.default;
    for (const v of ['-1', '51']) {C.commit(C.$('#fl-default'), v); await settle()}
    ok(C.$('#fl-default').value === '51' && C.$('#fl-default').getAttribute('aria-invalid') === 'true' && C.$('#fl-default-err')?.textContent === 'Floating holidays are a whole number from 0 to 50.' && (await api(PAT, 'GET', 'ooo')).bank.default === f0,
      'floating holidays per year for everyone refuses -1 and 51 under the field, rather than saving 0 or 50 for the whole company (#584)');
    C.commit(C.$('#fl-default'), String(f0)); await settle()}
  await A.refresh();
  ok(!$(`#ooo-grid thead th[data-date="${xmas}"]`).classList.contains('hol') && $(`#ooo-grid thead th[data-date="${extra}"]`).getAttribute('aria-label').endsWith(', Office closure'), 'the changes show on a member\'s calendar without a reload');
  sw().click(); await settle(); await A.refresh();
  ok($(`#ooo-grid thead th[data-date="${xmas}"]`).classList.contains('hol'), 'turned back on, Christmas shows again');
  C.close();
  // an admin's team pick doesn't stay with the next person signed in
  await api('ada@demo.example', 'POST', 'teams', {name: 'Web'});
  // The month doesn't poll objectives every second, which would keep page() waiting.
  const calMonth = async () => {$('#cal-btn').click(); await settle(); $('#plan-zoom [data-zoom=month]').click(); await settle()};
  // #679: a layout changed just before switching person is saved as the one who changed it, not as the next
  {const team = (await api(MO, 'GET', 'me')).team.id, layout = who => api(who, 'GET', 'dashboard/layout?team=' + team).then(r => r.widgets), n = (await layout(MO)).length;
    $('#db-btn').click(); await until(() => $('#db-add') && !$('#db-add').disabled, 'the dashboard'); await saved();
    $('#db-add').click(); await settle(); $('#db-add-dlg [data-kind=progress]').click(); await settle();
    $('#acct-btn').click(); await settle(); $('#demo-as').click(); await settle();
    const sam = $$('.sel-m [role=option]').find(o => o.dataset.v === SAM); $('#db-pin').click(); sam.click();
    await until(() => A.asksReload(), 'the page to load again'); await A.reload();
    ok($('#me-n').textContent === 'Sam Member' && (await layout(MO)).length === n + 1 && await layout(SAM) === null, 'a dashboard change made just before switching person is saved as the one who made it; the next person\'s layout is untouched')}
  // While the plan can't be saved, switching person asks before its edits are lost; Cancel stays.
  {const X = await page(MO, html), t = X.$('#ttl').value; fake = (u, o) => o?.method === 'PUT' && /^\/api\/plans\/[^/]+$/.test(String(u)) ? Promise.resolve(new Response('{"error": "disk full"}', {status: 500})) : undefined;
    X.typeTo(X.$('#ttl'), 'Not saved yet'); X.$('#ttl').blur(); await settle();
    X.$('#acct-btn').click(); await settle(); await X.pick(X.$('#demo-as'), SAM); await until(() => X.$('#leave-dlg'), 'the question'); await settle();
    const asks = X.$('#leave-h').textContent === 'Switch person without saving?' && X.d.activeElement.textContent === 'Cancel' && !X.asksReload();
    X.d.activeElement.click(); await settle();
    ok(asks && !X.asksReload() && X.$('#ttl').value === 'Not saved yet' && X.w.localStorage.getItem('planner.demo') === MO, 'switching person while the plan can\'t be saved asks first, with Cancel focused, and Cancel stays');
    fake = null; X.typeTo(X.$('#ttl'), t); X.$('#ttl').blur(); await saved(); X.close()}
  await A.as('ada@demo.example');
  $('#db-btn').click(); await until(() => $('#db-team'), 'the dashboard as Ada');
  const web = String((await api('ada@demo.example', 'GET', 'teams')).find(t => t.name === 'Web').id);
  await A.pick($('#db-team'), web); await saved();
  await calMonth();
  await A.pick($('#cal-team'), String((await api('ada@demo.example', 'GET', 'teams')).find(t => t.name === 'Web').id));
  ok($$('#ooo-grid tbody tr').length === 0, 'an admin can look at another team\'s calendar');
  await A.as(MO); $('#db-btn').click(); await until(() => $('#db-pins'), 'the dashboard as Mo');
  ok(!$('#db-team') && $$('#db-pins .dw').length > 0, 'after switching person the dashboard is their own team\'s, not the one picked before (#679)');
  await calMonth();
  ok($$('#ooo-grid tbody tr').length === 4 && !/Couldn't load/.test($('#toast')?.textContent), 'switching person goes back to their own team');

  // sprints and capacity (#105): the PM adds a sprint, copies SP forward and sets it; members don't get the tab (#429)
  const D = await page(PAT, html);
  D.$('#cal-btn').click(); await settle(); D.$('#cal-tab-cap').click(); await settle();
  const capRow = (P, pid) => P.$(`#cap-table tr[data-person="${pid}"]`);
  ok(D.$('#cal-tab-cap').getAttribute('aria-selected') === 'true' && D.$$('#cap-table tbody tr').length === 4, 'the Capacity tab shows a row per person in the sprint');
  // The Jira sprint sync failing to load says so instead of leaving the line out (#290).
  {const json = (b, status) => Promise.resolve(new Response(JSON.stringify(b), {status, headers: {'Content-Type': 'application/json'}}));
    fake = u => String(u).endsWith('/api/integrations') ? json({enabled: true}, 200) : String(u).includes('/integrations/jira/sprints') ? json({error: 'Jira is down'}, 502) : undefined;
    await A.reload(); await calMonth();
    ok(/Couldn't load the Jira sprint sync: Jira is down/.test($('#toast').textContent), 'a Jira sprint sync that fails to load says why: ' + $('#toast').textContent);
    fake = null; await A.reload(); await calMonth()}
  ok([...D.$('#cap-table tbody tr').children].slice(1).map(c => c.dataset.l).join() === 'Planned SP,Available SP,Days off,Completed SP', 'each Capacity figure carries its label, shown beside it on a phone (#265)');
  {const o = (await api(MO, 'GET', 'ooo')).out_soon, li = D.$$('#who-out li').map(x => x.textContent);
    ok(D.$('#who-out') && li.length === o.people.reduce((k, p) => k + p.spans.length, 0) + o.holidays.length && (li.length || D.$('#who-out-none')?.textContent === "Everyone's in for the next two weeks."), "Capacity starts with who's out in the next two weeks: " + li.join(' | '));}
  ok(/^Sprint \d+ · .+ · \d+ working days?$/.test(D.$('#cap-ttl').textContent), 'the sprint shows its working days: ' + D.$('#cap-ttl').textContent);
  ok(!$('#cal-tab-cap') && !$('#cap-table'), 'a member has no Capacity tab');
  const moOoo = (await api(MO, 'GET', 'capacity?sprint=' + D.$('#cap-sprint').getAttribute('value'))).rows.find(r => r.person_id === ids[MO]).ooo_days;
  ok(moOoo > 0 && capRow(D, ids[MO]).querySelector('.cap-ooo').textContent === String(moOoo), 'Mo\'s OOO days next week show in this sprint: ' + moOoo);
  // OOO flags on capacity (#106): Mo's sample OOO next week is in this sprint, so the PM sees Mo flagged
  const cur = await api(PAT, 'GET', 'capacity?sprint=' + D.$('#cap-sprint').getAttribute('value'));
  const moAv = () => capRow(D, ids[MO]).querySelector('.cap-av').textContent;
  ok(capRow(D, ids[MO]).classList.contains('cap-open') && /^[\d.]+ available\d+ days? off/.test(moAv()) && capRow(D, ids[MO]).querySelector('input[data-k=planned_sp]').value === String(cur.rows.find(r => r.person_id === ids[MO]).planned_sp), 'the PM sees Mo flagged with available SP and days off: ' + moAv());
  ok(D.$('#cap-sum').textContent === `Planned ${cur.totals.planned_sp} SP · Available ${cur.totals.available_sp} SP · ${cur.totals.flagged} ${cur.totals.flagged === 1 ? 'person' : 'people'} flagged`, 'the sprint line totals planned, available and flagged: ' + D.$('#cap-sum').textContent);
  ok(D.$('#cal-flags') && !$('#cal-flags'), 'the PM\'s Calendar button has a badge; a member gets none');
  // the OOO tab's note: Mo adds a free working day in this sprint
  const spr = cur.sprint, busy = (await api(MO, 'GET', `ooo?from=${spr.start}&to=${spr.end}`)).ooo.filter(o => o.person_id === ids[MO]);
  const hols = new Set((await api(MO, 'GET', 'holidays?year=' + spr.start.slice(0, 4))).holidays.map(h => h.date));
  // A free working day in the next sprint, which earlier steps leave alone, so its capacity has room to move whatever
  // day of the week this runs.
  const later = (await api(MO, 'GET', 'sprints')).sprints.filter(x => x.start > today), lastEnd = later.at(-1)?.end ?? spr.end;
  const taken = (await api(MO, 'GET', `ooo?from=${today}&to=${lastEnd}`)).ooo.filter(o => o.person_id === ids[MO]);
  for (const y of new Set([today.slice(0, 4), lastEnd.slice(0, 4)])) for (const h of (await api(MO, 'GET', 'holidays?year=' + y)).holidays) hols.add(h.date);
  const free = [...Array(60).keys()].map(k => new Date(Date.parse(today + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10))
    .find(x => later.some(z => z.start <= x && z.end >= x) && new Date(x + 'T00:00:00Z').getUTCDay() % 6 && !hols.has(x) && !taken.some(o => o.start <= x && o.end >= x) && !busy.some(o => o.start <= x && o.end >= x));
  const inSpr = later.find(z => z.start <= free && z.end >= free);
  $('#cal-tab-team').click(); await settle();
  $('#ooo-add').click(); await settle(); A.commit($('#ooo-start'), free); await settle(); A.commit($('#ooo-end'), free); await settle(); $('#ooo-save').click(); await until(() => !$('#ooo-dlg') && $('#ooo-capnote'), 'the capacity note');
  const note = $('#ooo-capnote')?.textContent ?? '';
  ok(note.startsWith(`This reduces your ${inSpr.name} capacity from `) && note.endsWith(' SP.'), 'adding OOO in a planned sprint says what it does to capacity: ' + note);
  // Part-day OOO isn't a day off (#207): turning that day into OOO for an hour gives the SP back.
  {const [, from, to] = note.match(/from ([\d.]+) to ([\d.]+) SP/);
    $('#cal-today').click(); await settle(); if (!$(`#ooo-grid thead th[data-date="${free}"]`)) {$('#cal-next').click(); await settle()}
    A.blockOn(ids[MO], free).click(); await settle(); $('#ooo-one [data-type=ooo]').click(); await settle(); $('#ooo-save').click(); await saved();
    ok($('#ooo-capnote')?.textContent === `This raises your ${inSpr.name} capacity from ${to} to ${from} SP; planned follows: now ${from} SP.` && A.blockOn(ids[MO], free)?.querySelector('.tt-seg.ooo'), 'turning it into part-day OOO raises capacity back: ' + $('#ooo-capnote')?.textContent);
    A.blockOn(ids[MO], free).click(); await settle(); $('#ooo-one [data-type=pto]').click(); await settle(); $('#ooo-save').click(); await saved()}
  await D.refresh();
  // A flag's Accept, Edit and Keep anyway sit in the row's one Resolve menu.
  const resolve = async act => {capRow(D, ids[MO]).querySelector('[data-act=resolve]').click(); await settle(); D.$(`#cap-res-${ids[MO]} [data-act=${act}]`).click(); await settle()};
  ok(capRow(D, ids[MO]).querySelector('[data-act=resolve]')?.getAttribute('aria-label').startsWith('Resolve ') && !capRow(D, ids[MO]).querySelector('[data-act=keep]'), 'a flagged row has one Resolve button, its actions in a menu');
  ok(D.$$('#cap-table thead th').map(t => t.textContent).join() === 'Person,Planned SP,Available SP,Days off,Completed SP' && capRow(D, ids[MO]).querySelector('.cap-dash')?.textContent === '–' && !capRow(D, ids[MO]).querySelector('input[data-k=completed_sp]'), 'Available sits next to Planned, and a running sprint\'s completed SP is a dash until it is entered');
  await resolve('keep');
  ok(capRow(D, ids[MO]).classList.contains('cap-ack'), 'Keep anyway leaves the number and quiets the flag');
  await resolve('unkeep');
  const av = (await api(PAT, 'GET', 'capacity?sprint=' + spr.id)).rows.find(r => r.person_id === ids[MO]).available_sp;
  await resolve('accept');
  ok(!capRow(D, ids[MO]).dataset.flag && capRow(D, ids[MO]).querySelector('input[data-k=planned_sp]').value === String(av), 'Accept sets planned SP to the available number and clears the flag: ' + av);
  // velocity (#107): a chart of the last ended sprints with a table fallback, the average and the next sprint
  ok(D.$$('#vel-chart g[data-sprint]').length === 8 && D.$$('#vel-chart g[data-sprint] rect').length === 24, 'the velocity chart shows planned, available and completed SP for the last 8 sprints');
  const ended = (await api(MO, 'GET', 'sprints')).sprints.filter(s => s.end < today).slice(-3), avg = Math.round(ended.reduce((n, s) => n + s.totals.completed_sp, 0) / ended.length * 10) / 10;
  ok(D.$('#vel-avg').textContent.startsWith(`Average velocity: ${avg} SP a sprint over the last 3 sprints`) && /^Based on the last 3 sprints, the team completes about [\d.]+ SP\. Sprint 10, the next sprint, has [\d.]+ SP available after time off/.test(D.$('#vel-next').textContent), 'the average of the last 3 and a suggestion for the next sprint show: ' + D.$('#vel-next').textContent);
  {const c = D.$('#vel-chart-btn'), t = D.$('#vel-table-btn'); c.focus(); c.dispatchEvent(new D.w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true})); await settle();
    ok(D.w.document.activeElement === t && t.tabIndex === 0 && c.tabIndex === -1 && c.getAttribute('aria-pressed') === 'true', 'an arrow in a row of choices moves the focus and picks nothing (#999)')}
  D.$('#vel-table-btn').click(); await settle();
  ok(!D.$('#vel-chart') && D.$$('#vel-table tbody tr').length === 8 && D.$('#vel-table-btn').getAttribute('aria-pressed') === 'true', 'Table shows the same numbers as a table');
  ok(D.$$('#vel-table td').every(c => c.getAttribute('aria-description') === `${c.dataset.l} SP`), 'cells drawn later get theirs too (#934)');
  D.$('#vel-chart-btn').click(); await settle();
  ok(D.$$('#vel-people tbody tr').length === 4, 'the PM sees per-person velocity');
  {const send = D.w.fetch;
    D.w.fetch = async (u, o) => {const r = await send(u, o); if (!/^\/api\/sprints(\?|$)/.test(u)) return r; const d = await r.json();
      for (const s of d.sprints ?? []) Object.assign(s.totals, {planned_sp: 1, available_sp: 1, completed_sp: 1}); return Response.json(d)};
    await D.refresh(); await until(() => D.$('#vel-avg').textContent.startsWith('Average velocity: 1 SP'), 'sprints of 1 SP');
    ok(D.$$('#vel-chart text[text-anchor=end]').map(t => t.textContent).join() === '0,1', 'the velocity scale counts in whole SP, however few (#1014)');
    D.w.fetch = send; await D.refresh(); await settle()}
  // a sprint that ended without completed SP entered shows as not entered yet and stays out of the average
  const lastEnded = (await api(PAT, 'GET', 'sprints')).sprints.filter(s => s.end < today).at(-1);
  for (const r of (await api(PAT, 'GET', 'capacity?sprint=' + lastEnded.id)).rows) await api(PAT, 'PATCH', `capacity/${lastEnded.id}/${r.person_id}`, {completed_sp: null});
  await D.refresh();
  const prev3 = (await api(MO, 'GET', 'sprints')).sprints.filter(s => s.end < today && s.totals.completed_n > 0).slice(-3), avg2 = Math.round(prev3.reduce((n, s) => n + s.totals.completed_sp, 0) / 3 * 10) / 10;
  ok(D.$(`#vel-chart g[data-sprint="${lastEnded.name}"]`)?.dataset.entered === 'no' && D.$('#vel-avg').textContent.startsWith(`Average velocity: ${avg2} SP`), `an ended sprint without completed SP shows as not entered and is left out of the average (${avg2})`);
  D.$('#cap-prev').click(); await settle();
  D.commit(capRow(D, ids[SAM]).querySelector('input[data-k=completed_sp]'), '-2'); await settle();
  ok(capRow(D, ids[SAM]).querySelector('input[data-k=completed_sp]').getAttribute('aria-invalid') === 'true' && /whole or half numbers from 0 to 999/.test(D.$('#toast').textContent)
    && (await api(PAT, 'GET', 'capacity?sprint=' + D.$('#cap-sprint').getAttribute('value'))).rows.find(r => r.person_id === ids[SAM]).completed_sp !== 0, 'completed SP -2 is refused, not saved as 0 (#584)');
  D.commit(capRow(D, ids[SAM]).querySelector('input[data-k=completed_sp]'), '4.5'); await settle();
  const prevT = await api(PAT, 'GET', 'capacity?sprint=' + D.$('#cap-sprint').getAttribute('value'));
  ok(prevT.rows.find(r => r.person_id === ids[SAM]).completed_sp === 4.5 && D.$('#cap-done-total').textContent === String(prevT.totals.completed_sp), 'the PM enters completed SP and the team total follows: ' + prevT.totals.completed_sp);
  D.$('#cap-next').click(); await settle();
  const nSprints = (await api(PAT, 'GET', 'sprints')).sprints.length;
  D.$('#cap-add').click(); await settle();
  ok(D.$('#sp-dlg') && D.$('#sp-name').value === `Sprint ${nSprints + 1}` && /^\d+ working days/.test(D.$('#sp-days').textContent), 'Add sprint follows the last one and counts its working days');
  const last = (await api(PAT, 'GET', 'sprints')).sprints.at(-1);
  D.commit(D.$('#sp-start'), last.end); await settle(); D.$('#sp-save').click(); await settle();
  ok(/^That overlaps Sprint/.test(D.$('#sp-err')?.textContent ?? ''), 'an overlapping sprint is refused: ' + D.$('#sp-err')?.textContent);
  // #588: a name the team's sprints already have, and a sprint with no working day, are refused under the field
  {const sat = new Date(last.end + 'T00:00:00Z'); do sat.setUTCDate(sat.getUTCDate() + 1); while (sat.getUTCDay() !== 6);
    const iso = d => d.toISOString().slice(0, 10), sun = new Date(sat), n0 = (await api(PAT, 'GET', 'sprints')).sprints.length; sun.setUTCDate(sat.getUTCDate() + 1);
    D.commit(D.$('#sp-start'), iso(sat)); D.commit(D.$('#sp-end'), iso(sun)); D.typeTo(D.$('#sp-name'), last.name); await settle(); D.$('#sp-save').click(); await settle();
    ok(D.$('#sp-name').getAttribute('aria-invalid') === 'true' && D.$('#sp-name-err')?.textContent === `${last.name} is already a sprint's name. Give this one its own: tasks keep their sprint by name.`, 'a sprint named like another is refused under its name');
    D.typeTo(D.$('#sp-name'), 'Weekend sprint'); await settle(); D.$('#sp-save').click(); await settle();
    ok(/^0 working days/.test(D.$('#sp-days').textContent) && D.$('#sp-days-err')?.textContent === 'A sprint needs at least one working day; these dates have none.' && D.$('#sp-end').getAttribute('aria-invalid') === 'true'
      && (await api(PAT, 'GET', 'sprints')).sprints.length === n0, 'a sprint of a Saturday and Sunday, 0 working days, is refused and none is added')}
  D.$('#sp-cancel').click(); await settle();
  D.$('#cap-add').click(); await settle(); D.$('#sp-save').click(); await settle();
  ok(!D.$('#sp-dlg') && D.$('#cap-ttl').textContent.startsWith(`Sprint ${nSprints + 1} · `) && D.$$('#cap-table .cap-auto').length === 4 && D.$('#cap-table input[data-k=planned_sp]').value && !D.$('#cap-table [data-flag]'), 'saving adds the sprint, its planned SP filled in from working days as Auto, with no flags (#493)');
  const planned = P => P.$$('#cap-table input[data-k=planned_sp]').map(i => i.value).join(), auto0 = planned(D);
  D.$('#cap-copy').click(); await until(() => /^Nothing to copy: Sprint \d+ has no other/.test(D.$('#toast')?.textContent), 'the copy of a sprint with no SP set by hand');
  const setLast = async v => {const r = (await api(PAT, 'GET', 'capacity?sprint=' + last.id)).rows.find(x => x.person_id === ids[SAM]); await api(PAT, 'PATCH', `capacity/${last.id}/${ids[SAM]}`, {planned_sp: v, rev: r.rev})};
  await setLast(3.5); await D.refresh();
  D.$('#cap-copy').click(); await until(() => /^Copied /.test(D.$('#toast')?.textContent), 'the copy');
  ok(/^Copied Sprint \d+'s planned SP: \d (person|people) changed\./.test(D.$('#toast').textContent) && planned(D) !== auto0, 'Copy last sprint says what it changed (#589): ' + D.$('#toast').textContent);
  D.$('#toast-act').click(); await until(() => planned(D) === auto0 && D.$$('#cap-table .cap-auto').length === 4, 'Undo to put the numbers back');
  await setLast(null); await D.refresh();
  ok(planned(D) && !planned(D).split(',').includes(''), 'copy fills planned SP from the previous sprint: ' + planned(D));
  // Out of range is refused, never changed to fit (#584): -3 isn't pinned at 0, 1000 isn't cut to 999.
  {const lastSp = async () => (await api(PAT, 'GET', 'capacity?sprint=' + (await api(PAT, 'GET', 'sprints')).sprints.at(-1).id)).rows.find(r => r.person_id === ids[MO]).planned_sp;
    const p0 = await lastSp(), moIn = () => capRow(D, ids[MO]).querySelector('input[data-k=planned_sp]');
    for (const v of ['-3', '1000']) {
      D.commit(moIn(), v); await settle();
      ok(moIn().value === v && moIn().getAttribute('aria-invalid') === 'true' && D.$('#toast').textContent === 'Story points are whole or half numbers from 0 to 999.' && await lastSp() === p0,
        `planned SP ${v} is refused with the Team tab's message, the field marked and left as typed; ${p0} stays (#584)`);
    }}
  D.commit(capRow(D, ids[MO]).querySelector('input[data-k=planned_sp]'), '12.5'); await settle();
  const total = (await api(PAT, 'GET', 'capacity?sprint=' + (await api(PAT, 'GET', 'sprints')).sprints.at(-1).id)).totals.planned_sp;
  ok(capRow(D, ids[MO]).querySelector('input[data-k=planned_sp]').value === '12.5' && D.$('#cap-total').textContent === String(total), 'the PM sets planned SP in halves and the team total follows: ' + total);
  capRow(D, ids[MO]).querySelector('[data-act=auto]').click(); await settle();
  ok(capRow(D, ids[MO]).querySelector('.cap-auto') && capRow(D, ids[MO]).querySelector('input[data-k=planned_sp]').value !== '12.5', 'Reset to auto puts typed planned SP back to following the days');
  const samIn = capRow(D, ids[SAM]).querySelector('input[data-k=planned_sp]'), sam0 = Number(samIn.value || 0);
  samIn.focus(); for (let i = 0; i < 3; i++) samIn.dispatchEvent(new D.w.KeyboardEvent('keydown', {key: 'ArrowUp', bubbles: true}));
  await saved();
  const samSaved = (await api(PAT, 'GET', 'capacity?sprint=' + (await api(PAT, 'GET', 'sprints')).sprints.at(-1).id)).rows.find(r => r.person_id === ids[SAM]).planned_sp;
  ok(samSaved === sam0 + 1.5 && !/wasn't saved/.test(D.$('#toast')?.textContent ?? ''), `three ArrowUps in a row all save: ${sam0} → ${samSaved}`);
  // #582: Delete asks first, naming the planned SP someone typed (copied or typed; not Mo's, which follows the days); Cancel keeps it all.
  const lastRows = (await api(PAT, 'GET', 'capacity?sprint=' + (await api(PAT, 'GET', 'sprints')).sprints.at(-1).id)).rows, typedSp = lastRows.reduce((a, r) => a + (r.planned_auto ? 0 : r.planned_sp ?? 0), 0);
  // #814: the suggested SP beside them (Mo's) are named too, so the two add up to the Planned SP the page shows.
  const autoSp = lastRows.reduce((a, r) => a + (r.planned_auto ? r.planned_sp ?? 0 : 0), 0);
  await D.more('cap-edit'); D.$('#sp-del').click(); await until(() => D.$('#sp-del-dlg'), 'the Delete sprint question');
  ok(typedSp >= samSaved && autoSp > 0 && D.$('#sp-del-dlg p').textContent === `Its ${typedSp} planned SP are deleted with it. The other ${autoSp} planned SP, suggested from its working days, go with it. This can't be undone.` && (await api(PAT, 'GET', 'sprints')).sprints.length === nSprints + 1,
    'Delete sprint asks first, naming the planned SP typed for it: ' + D.$('#sp-del-dlg p').textContent);
  [...D.$$('#sp-del-dlg button')].find(b => b.textContent === 'Cancel').click(); await settle();
  ok(!D.$('#sp-del-dlg') && D.$('#sp-dlg') && (await api(PAT, 'GET', 'capacity?sprint=' + (await api(PAT, 'GET', 'sprints')).sprints.at(-1).id)).rows.find(r => r.person_id === ids[SAM]).planned_sp === samSaved,
    'Cancel keeps the sprint and its SP');
  await asksOnce(D, '#sp-del', '#sp-del-dlg', 'Delete sprint');
  D.$('#sp-del').click(); await until(() => D.$('#sp-del-dlg'), 'the question again'); await asks(D, 'sp-del', 'Delete sprint'); D.$('#sp-del-ok').click(); await until(() => !D.$('#sp-dlg'), 'the sprint deleted');
  ok(!D.$('#sp-del-dlg') && (await api(PAT, 'GET', 'sprints')).sprints.length === nSprints, 'the PM deletes the sprint from the question, which closes with the sprint dialog');
  // A sprint with nothing typed for it goes on one click.
  D.$('#cap-add').click(); await settle(); D.$('#sp-save').click(); await until(() => !D.$('#sp-dlg'), 'a new empty sprint');
  {const e = (await api(PAT, 'GET', 'sprints')).sprints.at(-1);
    await D.pick(D.$('#cap-sprint'), String(e.id)); await until(() => D.$('#cap-ttl')?.textContent.startsWith(e.name + ' · '), 'the empty sprint picked')}
  await D.more('cap-edit'); D.$('#sp-del').click(); await until(() => !D.$('#sp-dlg'), 'the empty sprint deleted');
  ok(!D.$('#sp-del-dlg') && (await api(PAT, 'GET', 'sprints')).sprints.length === nSprints, 'a sprint with no SP typed and no objectives is deleted without a question');
  // repeating sprints (#203): the cadence carries on from the last sprint and makes the next three
  await D.more('cap-repeat');
  ok(D.$('#cad-dlg') && D.$('#cad-pattern').value === 'Sprint {n}' && D.$('#cad-n').value === String(nSprints + 1) && /^Next: Sprint \d+ \(/.test(D.$('#cad-next').textContent), 'Repeat sprints follows the last sprint: ' + D.$('#cad-next').textContent);
  D.commit(D.$('#cad-n'), '-1'); await settle(); D.$('#cad-save').click(); await settle();
  ok(D.$('#cad-dlg') && D.$('#cad-n').value === '-1' && D.$('#cad-n').getAttribute('aria-invalid') === 'true' && D.$('#cad-n-err')?.textContent === 'The first number is a whole number from 0 to 99999.',
    'Repeat sprints refuses a first number of -1 under the field and doesn\'t save, rather than making it 0 (#584)');
  D.commit(D.$('#cad-n'), '1'); await settle(); D.$('#cad-save').click(); await settle();
  ok(D.$('#cad-dlg') && /^Sprint 1, Sprint 2, .* already a sprint's name: start the numbers after them\.$/.test(D.$('#cad-n-err')?.textContent ?? ''), 'Repeat sprints numbered from 1 again is refused: those names are taken (#588): ' + D.$('#cad-n-err')?.textContent);
  D.commit(D.$('#cad-n'), String(nSprints + 1)); await settle();
  D.$('#cad-save').click(); await settle();
  const rep = await api(PAT, 'GET', 'sprints');
  ok(D.d.activeElement?.id === 'cal-more-btn', 'closing Cadence gives focus back to the More button: ' + D.d.activeElement?.id);
  ok(!asked.some(u => u.includes('/integrations/jira/')), 'with integrations off, the Capacity tab never asks for the Jira sprint sync');
  ok(!D.$('#cad-dlg') && rep.sprints.filter(s => s.repeats).map(s => s.name).join() === [1, 2, 3].map(k => `Sprint ${nSprints + k}`).join() && D.$('#cap-cadence'), 'saving a cadence makes the next three sprints, said under the toolbar');
  await api(PAT, 'DELETE', 'sprints/cadence', {rev: rep.cadence.rev});
  for (const s of rep.sprints.filter(x => x.repeats)) await api(PAT, 'DELETE', 'sprints/' + s.id, {});
  // suggested planned SP (#204): Suggest shows a Use button per changed plan with how it was worked out; Dismiss changes nothing
  const plans0 = planned(D);
  D.$('#cap-suggest').click(); await settle();
  const use = D.$('#cap-table [data-act=use]');
  ok(D.$('#cap-sug') && (!use || /^Use [\d.]+ SP for .+: \d+ days? × [\d.]+ × [\d.]+ SP\/day ≈ [\d.]+$/.test(use.getAttribute('aria-label'))), 'Suggest explains each suggestion: ' + use?.getAttribute('aria-label'));
  D.$('#cap-sug-x').click(); await settle();
  ok(!D.$('#cap-sug') && planned(D) === plans0, 'dismissing the suggestions leaves the plan as it was');
  D.$('#cap-suggest').click(); await settle(); D.$('#cap-sug-all').click(); await settle();
  D.$('#cap-suggest').click(); await settle();
  ok(!D.$('#cap-table [data-act=use]') && D.$('#cap-sug-all').disabled, 'Accept all puts every suggestion in the plan');
  D.$('#cap-sug-x').click(); await settle();
  // who counts toward capacity (#556): the PM switches Mo off on his row's ⋯; the total drops, his row stays, marked
  {const sid = D.$('#cap-sprint').getAttribute('value'), t0 = await api(PAT, 'GET', 'capacity?sprint=' + sid), mo0 = t0.rows.find(r => r.person_id === ids[MO]);
    const toggle = async () => {capRow(D, ids[MO]).querySelector('button.cap-mo').click(); await settle(); D.$(`#cap-cc-${ids[MO]}`).click(); await saved()};
    await toggle(); await until(() => capRow(D, ids[MO])?.dataset.counted === 'no', 'Mo not counted');
    ok(D.$('#cap-total').textContent === String(t0.totals.planned_sp - mo0.planned_sp) && capRow(D, ids[MO]).querySelector('input[data-k=planned_sp]').value === String(mo0.planned_sp)
      && capRow(D, ids[MO]).querySelector('.cap-ncc')?.textContent === 'Not counted' && D.$('#cap-sum').textContent.endsWith(' · 1 not counted'),
    'switching Mo off drops the team total while his row stays, marked Not counted: ' + D.$('#cap-total').textContent + ' | ' + D.$('#cap-sum').textContent);
    await toggle(); await until(() => !capRow(D, ids[MO])?.dataset.counted, 'Mo counted again');
    ok(D.$('#cap-total').textContent === String(t0.totals.planned_sp), 'switching him back on restores the total')}
  // #814: Delete also asks for the sample's Sprint 10: nobody typed its SP, but it is the last sprint of a PI and tasks of
  // the open plan are planned into it. The two sprints after it have fixed dates, so the calendar never decides whether
  // one has started: 2031's, in no PI with nothing in it, goes on one click; 2020's asks.
  {const day = dateTxt;
    const l0 = await api(PAT, 'GET', 'sprints'), s10 = l0.sprints.find(s => s.name === 'Sprint 10'), pi0 = l0.pis.find(p => p.id === s10.pi_id), prev = l0.sprints.find(s => s.id === pi0.sprint_ids.at(-2));
    const planId = D.w.localStorage.getItem('planner.last'), plan = async () => { const p = await api(PAT, 'GET', 'plans/' + planId); return {title: p.data.title, rev: p.rev, in10: p.data.items.filter(i => i.type === 'task' && i.sprint === 'Sprint 10').length} };
    const p0 = await plan(), t10 = await api(PAT, 'GET', 'capacity?sprint=' + s10.id), has = async id => (await api(PAT, 'GET', 'sprints')).sprints.some(s => s.id === id);
    const open = async s => { await D.refresh(); await D.pick(D.$('#cap-sprint'), String(s.id)); await until(() => D.$('#cap-ttl')?.textContent.startsWith(s.name + ' · '), s.name + ' picked'); await D.more('cap-edit'); D.$('#sp-del').click() };
    await open(s10); await until(() => D.$('#sp-del-dlg'), 'the question for Sprint 10');
    const say = `Its ${t10.totals.planned_sp} planned SP, suggested from its working days, go with it. It leaves ${pi0.name}, which then ends ${day(prev.end)} instead of ${day(s10.end)}. `
      + `${p0.in10} tasks in ${p0.title} are planned into it; they keep the sprint's name. This can't be undone.`;
    ok(t10.rows.every(r => r.planned_auto) && t10.totals.planned_sp > 0 && pi0.sprint_ids.at(-1) === s10.id && p0.in10 > 1 && D.$('#sp-del-dlg p').textContent === say && await has(s10.id),
      'Delete asks for a sprint with only suggested SP that is in a PI with plan tasks in it, and deletes nothing yet: ' + D.$('#sp-del-dlg p').textContent);
    [...D.$$('#sp-del-dlg button')].find(b => b.textContent === 'Cancel').click(); await settle();
    {const l = await api(PAT, 'GET', 'sprints'), pi = l.pis.find(p => p.id === pi0.id), p = await plan();
      ok(!D.$('#sp-del-dlg') && D.$('#sp-dlg') && l.sprints.find(s => s.id === s10.id)?.pi_id === pi0.id && pi.start === pi0.start && pi.end === pi0.end && p.rev === p0.rev && p.in10 === p0.in10,
        'Cancel keeps the sprint, its PI\'s dates and the plan as they were')}
    D.$('#sp-del').click(); await until(() => D.$('#sp-del-dlg'), 'the question again'); D.$('#sp-del-ok').click(); await until(() => !D.$('#sp-dlg'), 'Sprint 10 deleted');
    {const pi = (await api(PAT, 'GET', 'pis')).pis.find(p => p.id === pi0.id), p = await plan();
      ok(!D.$('#sp-del-dlg') && !(await has(s10.id)) && pi.end === prev.end && p.rev === p0.rev && p.in10 === p0.in10, 'Delete sprint in the question removes it; its PI now ends with the sprint before, and the plan\'s tasks keep its name');
      // Sprint 10 back in its PI, for the steps after this one.
      const back = await api(PAT, 'POST', 'sprints', {team_id: s10.team_id, name: s10.name, start: s10.start, end: s10.end});
      await api(PAT, 'PATCH', 'pis/' + pi.id, {sprint_ids: [...pi.sprint_ids, back.id], rev: pi.rev})}
    const far = await api(PAT, 'POST', 'sprints', {team_id: s10.team_id, name: 'Added by mistake', start: '2031-06-02', end: '2031-06-13'});
    await open(far); await until(() => !D.$('#sp-dlg'), 'the 2031 sprint deleted');
    ok(!D.$('#sp-del-dlg') && !(await has(far.id)), 'a sprint just added, in no PI, not started and with nothing in it, is still deleted on one click');
    const old = await api(PAT, 'POST', 'sprints', {team_id: s10.team_id, name: 'Long over', start: '2020-03-02', end: '2020-03-13'});
    await open(old); await until(() => D.$('#sp-del-dlg'), 'the question for the 2020 sprint');
    ok(/This can't be undone\.$/.test(D.$('#sp-del-dlg p').textContent) && await has(old.id), 'a sprint that has started asks, even in no PI and with nothing typed: ' + D.$('#sp-del-dlg p').textContent);
    [...D.$$('#sp-del-dlg button')].find(b => b.textContent === 'Cancel').click(); await settle(); D.$('#sp-cancel').click(); await settle();
    await api(PAT, 'DELETE', 'sprints/' + old.id, {});
    // #849: once the open plan belongs to another team (Web), this team's Capacity counts none of its tasks: no burndown
    // or sprint report under the running sprint, and Delete's question for Sprint 10 names no tasks. Back as it was, they return.
    const ADA = 'ada@demo.example', web = (await api(ADA, 'GET', 'teams')).find(t => t.name === 'Web').id, team0 = (await api(PAT, 'GET', 'plans/' + planId)).team ?? null;
    const l1 = await api(PAT, 'GET', 'sprints'), cur = l1.sprints.find(s => s.start <= today && today <= s.end), pickCur = async () => { await D.pick(D.$('#cap-sprint'), String(cur.id)); await until(() => D.$('#cap-ttl')?.textContent.startsWith(cur.name + ' · '), 'the running sprint') };
    await pickCur(); await until(() => D.$('#burn-h') && D.$('#sprep-h'), 'the running sprint\'s burndown and report');
    await api(ADA, 'PATCH', 'plans/' + planId, {team: web}); await D.refresh(); await live(() => D.$('#cap-other-plan'), 'the note about another team\'s plan');
    ok(team0 !== web && !D.$('#burn-h') && !D.$('#sprep-h') && !D.$('#sprep-complete') && D.$('#cap-other-plan').textContent.startsWith('The open plan belongs to another team') && D.$('#vel-avg'),
      'with another team\'s plan open, Capacity shows no burndown, sprint report or Complete sprint for it, and says why: ' + D.$('#cap-other-plan').textContent);
    await open(l1.sprints.find(s => s.name === 'Sprint 10')); await until(() => D.$('#sp-del-dlg'), 'the question with another team\'s plan open');
    ok(D.$('#sp-del-dlg p').textContent.includes(' It leaves ') && !/ tasks? in /.test(D.$('#sp-del-dlg p').textContent), 'and Delete\'s question counts none of that plan\'s tasks: ' + D.$('#sp-del-dlg p').textContent);
    [...D.$$('#sp-del-dlg button')].find(b => b.textContent === 'Cancel').click(); await settle(); D.$('#sp-cancel').click(); await settle();
    await api(ADA, 'PATCH', 'plans/' + planId, {team: team0}); await D.refresh(); await live(() => !D.$('#cap-other-plan'), 'the plan back in its team');
    await pickCur(); await until(() => D.$('#burn-h') && D.$('#sprep-h'), 'the burndown and report back');
    ok(true, 'back in its own team (or none), the plan\'s burndown and sprint report show again')}
  D.close();
  $('#cal-tab-team').click(); await settle();

  // export and restore (#136): an admin's backup holds the team data, and restoring it matches what is here
  const backup = await api('ada@demo.example', 'GET', 'export');
  ok(backup.team_data?.sprints.length >= 10 && backup.team_data.people.length === 5 && !('team_data' in await api(MO, 'GET', 'export')), 'an admin\'s backup holds people, teams and calendar data; a member\'s is plans only');
  const E = await page('ada@demo.example', html);
  E.$('#imp-file').click(); await settle();
  E.$('#impx').value = JSON.stringify(backup); E.$('#impparse').click(); await settle();
  ok(E.$('#impbk-team')?.getAttribute('aria-checked') === 'true' && !E.$('#impgo').disabled, 'the backup lists its team data, ticked (#651)');
  E.$('#impgo').click(); await saved();
  ok(/^Restored 0 of \d+ plans? from the backup\. \d+ plans? left out, as you chose\. Team data: Nothing new\.$/.test(E.$('#toast').textContent), 'restoring it on the same server matches instead of duplicating: ' + E.$('#toast').textContent);
  E.close();

  // modules (#181): Mo sees the Calendar switch read only; Ada turns the Calendar off, so Mo's button goes and his open
  // Calendar leaves for the plan; turning it on again brings back his OOO
  const openMods = async P => {P.$('#app-set').click(); await settle()};
  const blocks = $$('#ooo-grid .ooo-b').length;
  await openMods(A);
  ok($('#ap-mod #ap-h-mod').textContent === 'Modules' && $('[data-mod=calendar] [data-mon]').disabled && $('[data-mod=calendar] [data-mopt=owner_out]')?.disabled && $('[data-macc=poker]')?.disabled, 'Settings has Modules, read only for a member');
  $('#ap-x').click(); await settle();
  const F = await page('ada@demo.example', html);
  await openMods(F);
  ok(F.$('[data-mod=calendar] [data-mopt=owner_out]')?.getAttribute('aria-checked') === 'true' && !F.$('[data-mopt=owner_out]').disabled, 'an admin can switch the Calendar\'s "Flag tasks whose owner is out", on by default');
  F.$('[data-mod=calendar] [data-mon]').click(); await settle();
  ok(F.$('[data-mod=calendar] [data-mon]').getAttribute('aria-checked') === 'false' && !F.$('#cal-btn'), 'an admin turns the Calendar off in Settings');
  ok(!F.$('[data-mod=calendar] [data-mopt]'), 'turning the Calendar off hides its settings (#250)');
  await A.refresh();
  ok(!$('#cal-btn') && !$('#calendar') && $('#views'), 'Mo\'s Calendar button goes and his open Calendar leaves for the plan');
  F.$('[data-mod=calendar] [data-mon]').click(); await settle();
  ok(F.$$('[data-mod=calendar] [data-mopt]').length === 3, 'turning it on again shows its settings again');
  // #1066: the plan's own pages are tabs; one whose module is off has no tab, and nothing points at it
  $('#tab-decisions').click(); await settle();
  {const open = !!$('#decs'); F.$('[data-mod=decisions] [data-mon]').click(); await settle(); await A.refresh();
    for (const key of 'gd') A.d.body.dispatchEvent(new A.w.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
    await settle();
    ok(open && !$('#tab-decisions') && !$('#decs') && $('#tab-raid') && $$('[role=tab][id^=tab-][aria-selected=true]').length === 1, 'with the Decision log off its tab goes, Mo\'s open log leaves for the plan, and G then D goes nowhere');
    F.$('[data-mod=decisions] [data-mon]').click(); await settle(); await A.refresh();
    ok($('#tab-decisions') && !$('#decs'), 'on again, its tab is back')}
  // who can use each module (#429): an admin picks among the levels the server enforces; members lose a PMs-only module
  ok(F.$('[data-macc=objectives]')?.textContent === 'Members view only' && !F.$('[data-macc=calendar]') && F.$('[data-macc-hint=calendar]'), 'Modules shows who can use each module, the Calendar\'s fixed');
  ok($('#pk-btn'), 'Mo has Scrum poker while everyone may use it');
  await F.pick(F.$('[data-macc=poker]'), 'pm');
  ok(F.$('[data-macc=poker]').textContent === 'PMs and admins only' && F.$('#pk-btn'), 'an admin makes Scrum poker PMs and admins only, and keeps it');
  await A.refresh();
  ok(!$('#pk-btn'), 'Mo\'s Scrum poker button goes when it is PMs and admins only');
  await F.pick(F.$('[data-macc=poker]'), 'all');
  F.close();
  await A.refresh();
  $('#cal-btn').click(); await settle();
  ok(blocks > 0 && $$('#ooo-grid .ooo-b').length === blocks, 'turning it on again brings back Mo\'s Calendar with his OOO');

  // access tokens (#710): Settings shows them only while the module is on; the secret shows once; an admin sees and
  // revokes everyone's after a confirm; a member keeps only their own
  {const T = await page('ada@demo.example', html);
    await openMods(T);
    ok(!T.$('#ap-tok'), 'Settings has no Access tokens while the module is off');
    T.$('[data-mod=tokens] [data-mon]').click(); await settle();
    await api(MO, 'POST', 'tokens', {name: 'Mo script', expires: null});
    await until(() => T.$('#tok-none'), 'Ada\'s empty token list');
    T.$('#tok-new').click(); await settle();
    ok(T.$('#tok-can').textContent.includes('everything you can do in Relyk Chains as an admin') && T.$('#tok-day').value, 'a new token says what it can do and starts with an expiry day');
    {const day = T.$('#tok-day').value; T.commit(T.$('#tok-day'), 'junk'); await settle(); T.typeTo(T.$('#tok-form [name=name]'), 'x'); await settle();
      ok(T.$('#tok-form .ferr')?.textContent.includes('date'), 'a refused expiry day keeps its message while the name is typed (#826)'); T.commit(T.$('#tok-day'), day); await settle()}
    T.$('#tok-exp [data-exp=never]').click(); await settle();
    T.typeTo(T.$('#tok-dlg input[name=name]'), 'Claude'); T.$('#tok-make').click(); await settle();
    await until(() => T.$('#tok-secret'), 'the new secret');
    ok(/^rct_[\w-]{32}$/.test(T.$('#tok-secret').value) && T.$('#tok-once') && T.$('#tok-mcp').value.endsWith('/ext/mcp') && T.$('#tok-base').value.endsWith('/ext/api/'), 'the secret shows once, with the addresses for an AI app and for scripts');
    T.$('#tok-done').click(); await settle();
    ok(!T.$('#tok-secret') && T.$('#tok-mine [data-tok]')?.textContent.includes('Never'), 'closed, the secret is gone and the token is listed, never expiring');
    const M = await page(MO, html);
    M.$('#app-set').click(); await settle();
    await until(() => M.$('#tok-mine'), 'Mo\'s tokens');
    ok(M.$$('#tok-mine [data-tok]').length === 1 && !M.$('#tok-all'), 'a member sees only their own tokens');
    await until(() => T.$$('#tok-all [data-tok]').length === 2, 'everyone\'s tokens');
    const mo = T.$$('#tok-all [data-tok]').find(r => r.textContent.includes('Mo script'));
    mo.querySelector('[data-tok-revoke]').click(); await settle();
    ok(T.$('#tok-rev-dlg')?.textContent.includes('programs using this token stop working') && T.$$('#tok-all [data-tok]').length === 2, 'revoking asks first');
    await cancel(T);
    // The list without it comes in after the question has given the focus back to its row.
    {const b = mo.querySelector('[data-tok-revoke]'); b.focus(); b.click(); await until(() => T.$('#tok-rev-yes'), 'the question again'); await asks(T, 'tok-rev', 'Revoke', 'tok-rev-yes');
      let free; const held = new Promise(r => {free = r});
      fake = (u, o) => (o?.method ?? 'GET') === 'GET' && /\/api\/tokens/.test(String(u)) ? held.then(async () => new Response(JSON.stringify(await api('ada@demo.example', 'GET', String(u).slice(5))), {status: 200})) : undefined;
      T.$('#tok-rev-yes').click(); await until(() => !T.$('#tok-rev-dlg') && T.d.activeElement === b, 'the focus back on Revoke'); free(); await settle(); fake = null}
    await until(() => T.$$('#tok-all [data-tok]').length === 1, 'the revoked token to go'); await kept(T, 'Revoking a token');
    ok(!T.$('#tok-rev-dlg'), 'an admin revokes someone else\'s token');
    await T.pick(T.$('[data-macc=tokens]'), 'pm');
    await M.refresh();
    ok(!M.$('#ap-tok'), 'a member loses Access tokens when it is kept to PMs and admins');
    await T.pick(T.$('[data-macc=tokens]'), 'all');
    T.$('[data-mod=tokens] [data-mon]').click(); await settle();
    ok(!T.$('#ap-tok'), 'turning the module off hides Access tokens');
    M.close(); T.close()}

  // owner out (#200): Mo's PTO week flags his task (its owner is his sign-in id; he was renamed Mo M above) on the map, the grid and the Gantt; the filter and the plan's switch
  {const n = Date.parse(today + 'T00:00:00Z') / 864e5 + 200, m = n - (new Date(n * 864e5).getUTCDay() + 6) % 7, iso = k => new Date(k * 864e5).toISOString().slice(0, 10);
    await api(MO, 'POST', 'ooo', {start: iso(m), end: iso(m + 4), note: 'Away'});
    const T = (id, name, owner) => ({id, type: 'task', parent: 'f', name, owner, startBy: iso(m - 3), due: iso(m + 1)});
    const pl = await api(MO, 'POST', 'plans', {name: 'Owner out', data: {title: 'Owner out', items: [{id: 'o', type: 'obj', name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat'}, T('t1', 'Mine', MO), T('t2', 'Sams', 'Sam Member')]}});
    const G = await page(MO, html);
    G.$(`#plans [data-plan="${pl.id}"]`).click(); await settle();
    await until(() => G.$('.lr [data-oo]'), 'the owner-out flag');
    ok(G.$$('.lr [data-oo]').length === 1 && G.$('.lr[data-id=t1] [data-oo]')?.textContent === 'Owner out' && G.$('.b[data-id=t1]').dataset.tip.includes('Owner out: Mo M is out '), 'the map flags the task whose owner is out, with when in the tip');
    G.$('[data-view=grid]').click(); await settle();
    ok(G.$$('#gridv [data-oo]').length === 1, 'the grid flags it');
    G.$('#gvf-btn').click(); await settle();
    ok(G.$('#gvf [data-fs=owner]')?.closest('.fo').textContent === 'Owner out1', 'and its Filter says how many tasks Owner out covers, as the toolbar\'s does (#997)');
    G.$('#gvf-btn').click(); await settle();
    G.$('.tabs [data-view=gantt]').click(); await settle();
    ok(G.$$('#ganttv [data-oo]').length === 1, 'the Gantt flags it');
    G.$('[data-view=map]').click(); await settle();
    G.$('#flt-btn').click(); await settle();
    G.$('#flt [data-fs=owner]').click(); await settle();
    ok(!G.$('.lr[data-id=t2]:not(.dim)') && G.$('.lr[data-id=t1]:not(.dim)'), 'the filter\'s Owner out leaves only that task');
    G.$('#flt [data-fs=owner]').click(); await settle();
    G.$('#flt [data-fw=mine]').click(); await settle();
    ok(!G.$('.lr[data-id=t2]:not(.dim)') && G.$('.lr[data-id=t1]:not(.dim)') && G.$('#fltsum').textContent.includes('\'s work'), 'My work leaves the signed-in person\'s task: ' + G.$('#fltsum').textContent);
    G.$('#flt [data-fw=mine]').click(); await settle();
    ok(G.$('#flt [data-ft]') && !G.$('#flt-mine'), 'signed in, the filter lists teams and My work needs no pick');
    G.d.dispatchEvent(new G.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await settle();
    G.$('#more-btn').click(); await settle(); G.$('#more [data-m=plan]').click(); await settle();
    G.$('#c-oo').click(); await saved();
    ok(!G.$('.lr [data-oo]') && (await api(MO, 'GET', 'plans/' + pl.id)).data.ownerOut === false, 'Plan settings turns it off for the plan');
    G.close()}

  // Sprints started and closed by hand (#745): the PM switches the team on the Calendar, closes the current sprint and
  // starts the next from the Backlog, and a member gets the state without the buttons.
  {const team = (await api(PAT, 'GET', 'people')).find(p => p.login === PAT).team_id, list = async () => (await api(PAT, 'GET', 'sprints')).sprints;
    const was = await list(), cur = was.find(s => s.state === 'active'), next = was[was.indexOf(cur) + 1];
    const pl = await api(PAT, 'POST', 'plans', {name: 'By hand', data: {title: 'By hand', items: [{id: 'o', type: 'obj', name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat'}, {id: 't1', type: 'task', parent: 'f', name: 'Left over', sprint: cur.name}]}});
    await api(PAT, 'PATCH', 'plans/' + pl.id, {team});
    const G = await page(PAT, html), head = n => G.$(`.bk-sec[data-sprint="${n}"]`);
    const backlog = async g => {g.$(`#plans [data-plan="${pl.id}"]`).click(); await settle(); await until(() => g.$('[data-view=backlog]') && g.$('#ttl')?.value === 'By hand', 'the plan'); g.$('[data-view=backlog]').click(); await settle(); await until(() => g.$('.bk-now'), 'its current sprint')};
    await backlog(G);
    ok(!G.$('[data-sprint-act=start],[data-sprint-act=close]') && !G.$('[data-sprint-state]'), 'by dates, the Backlog has no Start or Close');
    const inS = async () => (await api(PAT, 'GET', 'plans/' + pl.id)).data.items.filter(i => i.type === 'task').map(i => i.sprint ?? '').join();
    // Complete sprint (#747), by dates: only the task moves.
    head(cur.name).querySelector('[data-sprint-act=complete]').click(); await until(() => G.$('#sprep-dlg'), 'Complete sprint');
    ok(G.$('#sprep-dlg-sum').textContent === '0 tasks done · 1 not done' && G.$('[data-left=t1]') && G.$('#sprep-to').textContent.includes(next.name), 'it sums the sprint up and offers the next one');
    G.$('#sprep-go').click(); await until(() => !G.$('#sprep-dlg'), 'it done'); await saved();
    ok(await inS() === next.name && (await list()).find(s => s.id === cur.id).state === 'active', 'by dates, completing it only moves the task');
    G.$('#undo').click(); await saved(); ok(await inS() === cur.name, 'Undo puts it back');
    G.$('#cal-btn').click(); await until(() => G.$('#cal-tab-cap'), 'the Calendar'); G.$('#cal-tab-cap').click(); await until(() => G.$('#cal-more-btn'), 'its menu');
    G.$('#cal-more-btn').click(); await settle();
    ok(G.$('#cap-by-dates').getAttribute('aria-checked') === 'true', 'the Calendar says the team goes by dates');
    G.$('#cap-by-hand').click(); await until(() => G.$('.cal-bar [data-sprint-act=close], #calendar [data-sprint-act=close]'), 'Close sprint beside the picker');
    await backlog(G);
    ok(head(next.name).querySelector('[data-sprint-act=start]').disabled && !head(cur.name).querySelector('[data-sprint-act=start]'), 'the next sprint can\'t start while one is active');
    // Closing it by hand from its menu asks first.
    head(cur.name).querySelector('.bk-shr .pt-mo, .bk-shr [aria-haspopup=menu]').click(); await settle(); G.$('[role=menu] [data-sprint-act=close]').click(); await settle();
    await asks(G, 'spc', 'Close sprint', 'spc-go'); await cancel(G);
    // Complete sprint (#747), by hand: the sprint closes too, and Undo brings back the task, not the sprint.
    head(cur.name).querySelector('[data-sprint-act=complete]').click(); await until(() => G.$('#sprep-go'), 'Complete sprint');
    const real = G.w.fetch; G.w.fetch = (u, o) => String(u).endsWith('/close') ? Promise.resolve(new Response('{"error":"Not now"}', {status: 500})) : real(u, o);
    G.$('#sprep-go').click(); await until(() => G.$('#sprep-err'), 'the refused close'); G.w.fetch = real;
    ok(G.$('.bk-row[data-id=t1]').closest('.bk-sec').dataset.sprint === cur.name, 'a close that fails leaves the task where it was');
    await api('ada@demo.example', 'PATCH', 'sprints/' + cur.id, {label: 'Seen'}); G.$('#sprep-go').click(); await until(() => G.$('#sprep-err')?.textContent.startsWith('Someone changed'), 'the refusal');
    ok(await inS() === cur.name && (await list()).find(s => s.id === cur.id).state === 'active', 'a change someone else got in first stops it, with the dialog still open');
    await settle();
    // The sprint picked is renamed just before: the task goes to it by its new name.
    await api('ada@demo.example', 'PATCH', 'sprints/' + next.id, {name: 'Renamed next'});
    G.$('#sprep-go').click(); await until(() => !G.$('#sprep-dlg') && !head(cur.name), 'the closed sprint off the list'); await saved();
    const said = G.$('#toast').textContent;
    ok(await inS() === 'Renamed next' && said.includes('moved to Renamed next'), 'the task goes to the picked sprint under the name it has now');
    ok(await inS() === 'Renamed next' && (await list()).find(s => s.id === cur.id).state === 'closed', 'completing it closes it and moves the task on');
    ok(said.includes('Start Renamed next') && !head('Renamed next').querySelector('[data-sprint-act=start]').disabled, 'and the next sprint can be started');
    G.$('#undo').click(); await saved(); await until(() => head(cur.name)?.querySelector('[data-sprint-state=closed]'), 'the Closed chip');
    ok(await inS() === cur.name, 'Undo puts the task back');
    ok(!head(cur.name).querySelector('.bk-now') && (await list()).find(s => s.id === cur.id).state === 'closed', 'the sprint stays closed for the team');
    await api('ada@demo.example', 'PATCH', 'sprints/' + next.id, {name: next.name}); await G.refresh(); await until(() => head(next.name), 'its name back');
    head(next.name).querySelector('[data-sprint-act=start]').click(); await until(() => G.$('#sps-go'), 'the start dialog');
    await api('ada@demo.example', 'PATCH', 'sprints/' + next.id, {label: 'Seen'}); G.typeTo(G.$('#sps-goal'), 'Typed goal'); await settle();
    G.$('#sps-go').click(); await until(() => G.$('#sps-err'), 'the refusal');
    ok(G.$('#sps-goal').value === 'Typed goal' && (await list()).find(s => s.id === next.id).state === 'planned', 'a refused start keeps what was typed');
    G.$('#sps-go').click(); await until(() => head(next.name)?.querySelector('.bk-now'), 'the next sprint is current');
    G.$('[data-view=board]').click(); await settle();
    ok(G.$('#kn-sprint').textContent.includes(next.name), 'and the Board opens on it');
    const M = await page(MO, html); await backlog(M);
    ok(M.$(`.bk-sec[data-sprint="${cur.name}"] [data-sprint-state=closed]`) && !M.$('[data-sprint-act]'), 'a member sees the state but no Start or Close');
    // As it was, for the checks below.
    const id = s => `sprints/${s.id}`;
    await api(PAT, 'POST', id(next) + '/close', {}); await api(PAT, 'PATCH', id(next), {start: next.start, end: next.end});
    await api(PAT, 'POST', id(cur) + '/reopen', {}); await api(PAT, 'PUT', 'sprints/mode', {by_hand: false});
    for (const s of [cur, next]) await api(PAT, 'PATCH', 'sprints/' + s.id, {label: s.label, goal: s.goal});
    ok((await list()).map(s => [s.name, s.start, s.end, s.state].join()).join() === was.map(s => [s.name, s.start, s.end, s.state].join()).join(), 'reopened and by dates again, the sprints are as they were');
    await api(PAT, 'PATCH', 'plans/' + pl.id, {archived: true}); await api(PAT, 'DELETE', 'plans/' + pl.id);
    G.w.close?.(); M.w.close?.()}
  // Sprints managed from the Backlog (#746): create, put a task in, rename, delete. The Calendar's own sprints throughout.
  {const team = (await api(PAT, 'GET', 'people')).find(p => p.login === PAT).team_id, list = async () => (await api(PAT, 'GET', 'sprints')).sprints, n0 = (await list()).length;
    const pl = await api(PAT, 'POST', 'plans', {name: 'Manage sprints', data: {title: 'Manage sprints', items: [{id: 'o', type: 'obj', name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat'}, {id: 't1', type: 'task', parent: 'f', name: 'Planned work'}]}});
    const back = async (g, id) => {g.$(`#plans [data-plan="${id}"]`).click(); await settle(); await until(() => g.$('#ttl')?.value === 'Manage sprints', 'the plan'); g.$('[data-view=backlog]').click(); await settle(); await until(() => g.$('.bk-row[data-id=t1]'), 'its Backlog')};
    const G = await page(PAT, html), sec = () => G.$('.bk-row[data-id=t1]').closest('.bk-sec').dataset.sprint;
    await back(G, pl.id);
    await until(() => G.$('#bk-sp-new')?.disabled, 'Create sprint with no team'); ok(true, 'with no team on the plan, Create sprint is off');
    await api(PAT, 'PATCH', 'plans/' + pl.id, {team}); await G.refresh(); await until(() => G.$('#bk-sp-new') && !G.$('#bk-sp-new').disabled, 'Create sprint with a team');
    const last = (await list()).at(-1);
    G.$('#bk-sp-new').click(); await until(() => G.$('#sp-dlg'), 'the dialog');
    const name = G.$('#sp-name').value; ok(name === last.name.replace(/\d+$/, d => +d + 1), 'Create sprint suggests the next name: ' + name);
    G.$('#sp-save').click(); await until(() => !G.$('#sp-dlg') && G.$(`.bk-sec[data-sprint="${name}"]`), 'its section');
    const made = (await list()).at(-1); ok((await list()).length === n0 + 1 && made.name === name && made.start > last.end, 'the new sprint is on the Calendar and a section at once');
    G.$('.bk-row[data-id=t1] .bk-mv').click(); await settle(); G.$(`#bk-mv-t1 [data-mv-to="${name}"]`).click(); await saved();
    // This browser's own filter names the sprint; it follows the rename.
    G.$('#flt-btn').click(); await settle(); G.$(`#flt [data-fsp="${name}"]`).click(); await settle(); G.$('#flt-btn').click(); await settle();
    const act = async a => {G.$(`.bk-sec[data-sprint="${sec()}"] .bk-shr .pt-mo, .bk-sec[data-sprint="${sec()}"] .bk-shr [aria-haspopup=menu]`).click(); await settle(); G.$(`[data-sprint-act=${a}]`).click(); await settle()};
    await act('edit'); await until(() => G.$('#sp-dlg'), 'Edit sprint');
    G.typeTo(G.$('#sp-name'), last.name); await settle(); G.$('#sp-save').click(); await settle();
    ok(G.$('#sp-name').getAttribute('aria-invalid') === 'true', 'a name another sprint has is refused');
    G.typeTo(G.$('#sp-name'), 'Hardening'); await settle(); G.$('#sp-save').click(); await until(() => !G.$('#sp-dlg'), 'the rename saved');
    await G.refresh(); await until(() => sec() === 'Hardening', 'the task under the new name');
    ok(!G.$(`.bk-sec[data-sprint="${name}"]`) && (await api(PAT, 'GET', 'plans/' + pl.id)).data.items.find(i => i.id === 't1').sprint === 'Hardening', 'renaming it keeps the task in it, here and on the server');
    ok(JSON.parse(G.w.localStorage.getItem('planner.flt.' + pl.id)).sprints.join() === 'Hardening', 'this browser\'s Sprint filter follows the rename');
    const G2 = await page(PAT, html); await back(G2, pl.id);
    G.w.close?.();
    const act2 = async a => {G2.$('.bk-sec[data-sprint="Hardening"] .bk-shr [aria-haspopup=menu]').click(); await settle(); G2.$(`[data-sprint-act=${a}]`).click(); await settle()};
    await act2('delete'); await until(() => G2.$('#sp-del-dlg'), 'the question');
    ok(G2.$('#sp-del-dlg p').textContent.startsWith('1 task in Manage sprints goes back to the backlog.'), 'Delete sprint says how many tasks go back: ' + G2.$('#sp-del-dlg p').textContent);
    G2.$('#sp-del-ok').click(); await until(() => !G2.$('#sp-del-dlg') && !G2.$('.bk-sec[data-sprint="Hardening"]'), 'the sprint gone'); await saved();
    ok(G2.$('.bk-row[data-id=t1]').closest('.bk-sec').dataset.sprint === '' && (await list()).length === n0 && !(await api(PAT, 'GET', 'plans/' + pl.id)).data.items.find(i => i.id === 't1').sprint, 'deleting it puts the task back in the Backlog');
    const M = await page(MO, html); await back(M, pl.id); await until(() => M.$('.bk-now'), 'the sprints');
    M.$('.bk-now').closest('.bk-sec').querySelector('.bk-shr [aria-haspopup=menu]').click(); await settle();
    ok(!M.$('#bk-sp-new') && !M.$('[data-sprint-act=edit]') && !M.$('[data-sprint-act=delete]'), 'a member has no Create, Edit or Delete sprint');
    await api(PAT, 'PATCH', 'plans/' + pl.id, {archived: true}); await api(PAT, 'DELETE', 'plans/' + pl.id);
    G2.w.close?.(); M.w.close?.()}
  // Manage sprints (#748): Pat lets Mo manage the team's sprints from Members; Mo then makes one on the Backlog. Sam can't.
  {const ps = await api(PAT, 'GET', 'people'), {id: mo, team_id: team} = ps.find(p => p.login === MO), list = async () => (await api(PAT, 'GET', 'sprints')).sprints, n0 = (await list()).length, now = (await list()).find(s => s.state === 'active');
    const pl = await api(PAT, 'POST', 'plans', {name: 'Let Mo', data: {title: 'Let Mo', items: [{id: 'o', type: 'obj', name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat'}, {id: 't1', type: 'task', parent: 'f', name: 'Work', sprint: now.name}]}});
    await api(PAT, 'PATCH', 'plans/' + pl.id, {team});
    const back = async g => {g.$(`#plans [data-plan="${pl.id}"]`).click(); await settle(); await until(() => g.$('#ttl')?.value === 'Let Mo', 'the plan'); g.$('[data-view=backlog]').click(); await settle(); await until(() => g.$('.bk-now'), 'its sprints')};
    const E = await page(PAT, html);
    const menu = async () => {E.$(`#pt-mem-list [data-member="${mo}"] [aria-haspopup=menu]`).click(); await settle(); E.$('#pt-mm-sp-' + mo).click()};
    E.$('#app-set').click(); await settle(); E.$('#ap-people').click(); await settle(); E.$('#pt-tab-teams').click(); await settle();
    E.$('#pt-teams [data-team] .pt-mo').click(); await until(() => E.$(`#pt-mem-list [data-member="${mo}"] [aria-haspopup=menu]`), 'Mo in Members');
    await menu(); await until(() => E.$(`#pt-mem-list [data-priv="${mo}"]`), 'the Sprints chip'); ok(true, 'Pat lets Mo manage sprints from Members');
    const M = await page(MO, html); await back(M);
    M.$('#bk-sp-new').click(); await until(() => M.$('#sp-dlg'), 'Create sprint'); const name = M.$('#sp-name').value;
    M.$('#sp-save').click(); await until(() => !M.$('#sp-dlg') && M.$(`.bk-sec[data-sprint="${name}"]`), 'its section');
    ok((await list()).length === n0 + 1, 'Mo creates a sprint on the Backlog: ' + name);
    // Mo edits the plan but doesn't manage it: with the sprint field locked, Complete sprint moves nothing, so it closes nothing.
    await api(PAT, 'PUT', 'sprints/mode', {by_hand: true}); await M.refresh(); await until(() => M.$(`.bk-sec[data-sprint="${now.name}"] [data-sprint-act=complete]`), 'Complete sprint');
    await api(PAT, 'PUT', `plans/${pl.id}/access`, {restricted: true, grants: [{person: mo, level: 'edit'}, {person: ps.find(p => p.login === SAM).id, level: 'view'}]});
    await api(PAT, 'PUT', `plans/${pl.id}/locks`, {locks: ['sprint']});
    M.$(`.bk-sec[data-sprint="${now.name}"] [data-sprint-act=complete]`).click(); await until(() => M.$('#sprep-go'), 'its dialog'); M.$('#sprep-go').click(); await until(() => M.$('#sprep-err'), 'the refusal');
    ok(/^PI and sprint are locked on this plan/.test(M.$('#sprep-err').textContent) && (await list()).find(s => s.id === now.id).state === 'active' && !/ closed\./.test(M.$('#toast')?.textContent ?? ''), 'a locked sprint field stops Complete sprint before the sprint closes: ' + M.$('#sprep-err').textContent);
    M.$('#sprep-cancel').click(); await settle();
    await api(PAT, 'PUT', `plans/${pl.id}/locks`, {locks: []}); await api(PAT, 'PUT', 'sprints/mode', {by_hand: false}); await M.refresh();
    M.$('#cal-btn').click(); await until(() => M.$('#cal-tab-cap'), 'the Calendar'); M.$('#cal-tab-cap').click(); await until(() => M.$('#cap-add') && M.$('#cap-ro'), 'the Capacity tab');
    ok(!M.$('[data-m=planned_sp], .cap-t input') && M.$('#cap-ro').textContent.startsWith('You can manage this team\'s sprints.'), 'and on Capacity adds sprints but changes no story points');
    const Z = await page(SAM, html); await back(Z);
    ok(!Z.$('#bk-sp-new') && !Z.$('#bk-sp-new2'), 'Sam, without it, has no Create sprint');
    await menu(); await until(() => !E.$(`#pt-mem-list [data-priv="${mo}"]`), 'the chip gone');
    const s = (await list()).at(-1); await api(MO, 'DELETE', 'sprints/' + s.id); ok((await list()).length === n0 + 1, 'unticked, Mo is refused at once');
    await api(PAT, 'DELETE', 'sprints/' + s.id); await api(PAT, 'PATCH', 'plans/' + pl.id, {archived: true}); await api(PAT, 'DELETE', 'plans/' + pl.id);
    E.w.close?.(); M.w.close?.(); Z.w.close?.()}
  // PI and sprint (#336): in a team's plan, Sprint is a list of the team's Calendar sprints, and a pick saves.
  {const team = (await api(MO, 'GET', 'people')).find(p => p.login === MO).team_id, names = (await api(MO, 'GET', 'sprints?team=' + team)).sprints.map(s => s.name);
    const pl = await api(MO, 'POST', 'plans', {name: 'Sprint plan', data: {title: 'Sprint plan', items: [{id: 'o', type: 'obj', name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat'}, {id: 't1', type: 'task', parent: 'f', name: 'Pick a sprint'}]}});
    // Only the team's PM (or an admin) puts a plan in a team.
    const put = await api(PAT, 'PATCH', 'plans/' + pl.id, {team}), got = (await api(MO, 'GET', 'plans/' + pl.id)).team;
    ok(got === team, `the PM puts the plan in the team: ${got} ${JSON.stringify(put)}`);
    await api(SAM, 'POST', `plans/${pl.id}/items/t1/comments`, {body: 'Blocked by [[item:f]]'});
    const G = await page(MO, html);
    G.$(`#plans [data-plan="${pl.id}"]`).click(); await settle();
    await until(() => G.$('.lr[data-id=t1]'), 'the plan\'s task row');
    G.$('.lr[data-id=t1]').click(); await settle(); G.$('#qe-full').click(); await settle();
    await until(() => G.$('#f-sprint'), 'the editor\'s Sprint field');
    // Comments (#376): the thread shows Sam's comment with its link as a chip, and the section and Grid count it.
    await until(() => G.$('[data-icm=t1] [data-comment]'), 'the item\'s comment thread');
    ok(G.$('[data-icm=t1] .icm-a').textContent === 'Sam Member' && G.$('[data-icm=t1] .lt-chip')?.dataset.link === 'f' && G.$('[data-sec=comments] .cnt')?.textContent === '11 comment' && !G.$('[data-icm=t1] [data-editcomment]'), 'an item\'s comments show who wrote them, # links as chips and a count; someone else\'s can\'t be edited');
    // @ offers people by name; the one picked is marked in the comment, and a name that reached nobody is said (#693).
    const box = G.$('#icm-add-t1'); box.focus(); G.typeTo(box, '@sam'); box.setSelectionRange(4, 4);
    box.dispatchEvent(new G.w.Event('select', {bubbles: true}));
    await until(() => G.$('.lt-pop [role=option]'), 'the people @ offers');
    ok(G.$$('.lt-pop [role=option]').map(o => o.textContent).join() === 'Sam Member', 'typing @ in a comment offers people by name');
    G.typeTo(box, '@Sam Member and @Zed'); box.closest('form').querySelector('button[type=submit]').click();
    await until(() => G.$('[data-icm=t1] .lt-who'), 'the comment with its mention');
    ok(G.$('[data-icm=t1] .lt-who').textContent === '@Sam Member' && G.$('#toast')?.textContent.includes('@Zed reached nobody'), 'a comment marks who it mentions, and the page says which @name reached nobody');
    await until(() => G.$('#f-sprint').tagName === 'BUTTON', 'the Sprint picker');
    G.$('#f-sprint').click(); await settle();
    const opts = G.$$('.sel-m [role=option]').map(o => o.dataset.v);
    G.d.activeElement.dispatchEvent(new G.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    ok(names.length > 1 && opts.join() === ['', ...names].join(), 'a team plan\'s Sprint field lists the team\'s Calendar sprints in order, after None');
    await G.pick(G.$('#f-sprint'), names[1]); await saved();
    ok((await api(MO, 'GET', 'plans/' + pl.id)).data.items.find(i => i.id === 't1').sprint === names[1], 'picking a sprint saves its name on the task');
    // The Filter's Sprint part (#552): the team's sprints in date order, then No sprint; the quick picks use the Calendar.
    {const sp = (await api(MO, 'GET', 'sprints?team=' + team)).sprints, d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const i = names.indexOf(sp.find(s => s.start <= day && day <= s.end)?.name), picked = () => JSON.parse(G.w.localStorage.getItem('planner.flt.' + pl.id) || '{}').sprints?.join();
      G.$('#flt-btn').click(); await settle();
      ok(G.$$('#flt [data-fsp]').map(e => e.dataset.fsp).join() === [...names, ''].join(), 'the Filter lists the team\'s Calendar sprints in date order, then No sprint');
      ok(i >= 0 && G.$('#flt [data-fsq=now]'), 'a sprint runs today, so the Sprint quick picks show');
      G.$('#flt [data-fsq=now]').click(); await settle();
      ok(picked() === names[i], 'Current sprint picks the sprint running today');
      G.$('#flt [data-fsq=next]').click(); await settle();
      ok(picked() === names.slice(i, i + 2).join(), 'Current + next adds the one after it');
      G.$('#flt [data-fsq=clear]').click(); await settle();
      ok(picked() === undefined && G.$('#fltsum').hidden, 'Clear picks none again');
      // The Backlog (#742): the row's Sprint field and its Move menu change the task's sprint; a done task stays in the
      // current sprint, struck through, and asks before it leaves.
      const sec = () => G.$('#bkv .bk-row[data-id=t1]')?.closest('.bk-sec').dataset.sprint, stored = async () => (await api(MO, 'GET', 'plans/' + pl.id)).data.items.find(x => x.id === 't1').sprint;
      const spr = async v => {G.$('[data-bk-sprint=t1]').click(); await settle(); G.$(`#bk-sp-t1 [data-sp="${v}"]`).click(); await settle()};
      G.$('[data-view=backlog]').click(); await settle();
      await spr(names[i]);
      ok(sec() === names[i] && G.$(`.bk-sec[data-sprint="${names[i]}"] .bk-now`), 'the Backlog row\'s Sprint field moves it into the current sprint');
      await saved(); ok(await stored() === names[i], 'and the task\'s sprint is saved');
      G.$('[data-view=grid]').click(); await settle();
      G.$('#undo').click(); await settle(); G.$('[data-view=backlog]').click(); await settle();
      ok(sec() !== names[i], 'one Undo takes the move back');
      G.$('.bk-row[data-id=t1] .bk-mv').click(); await settle(); G.$(`#bk-mv-t1 [data-mv-to="${names[i]}"]`).click(); await settle();
      ok(sec() === names[i], 'the row\'s Move menu moves it too');
      G.$('.bk-row[data-id=t1] .bk-stb').click(); await settle(); G.$('#bk-st-t1 [data-st=done]').click(); await settle();
      ok(G.$('.bk-row[data-id=t1].done') && sec() === names[i], 'done, it stays in the current sprint, struck through');
      G.$('.bk-row[data-id=t1] .bk-name').click(); await settle(); G.$('.bk-dock [data-act=assign-me]').click(); await settle();
      ok(G.$('.bk-dock #f-owner').value && !G.$('[data-act=assign-me]') && G.$('.bk-row[data-id=t1] .bk-own-n').textContent === G.$('#f-owner').value, 'Assign to me in the panel makes the task mine (#743)');
      // #995: the owner box offers people as you type, marks none until an arrow key does, and still takes any text.
      {const o = () => G.$('.bk-dock #f-owner'), k = key => {o().dispatchEvent(new G.w.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true})); return settle()}, rows = () => [...G.d.querySelectorAll('.sug-m [role=option]')], mine = o().value;
        o().focus(); G.typeTo(o(), mine.slice(0, 2).toLowerCase()); await settle();
        const offered = rows().map(r => r.textContent), none = !o().hasAttribute('aria-activedescendant'); await k('Enter');
        ok(offered.some(t => t.startsWith(mine)) && none && !rows().length && o().value === mine.slice(0, 2).toLowerCase(), `the owner box offers people, and Enter keeps the text as typed (${offered})`);
        G.typeTo(o(), mine.slice(0, -1)); await settle(); await k('ArrowDown'); const at = G.d.getElementById(o().getAttribute('aria-activedescendant')); await k('Enter');
        ok(at?.textContent.startsWith(mine) && at.getAttribute('aria-selected') === 'true' && o().value === mine && G.d.activeElement === o() && !rows().length, `an arrow key and Enter take the person, and focus stays in the box (${at?.textContent}, ${at?.getAttribute('aria-selected')}, ${o().value}, ${rows().length})`);
        // Keys the list has no use for reach the page: Esc closes the panel, Ctrl+K opens search. With the list open, Esc closes that first.
        await k('ArrowDown'); const listed = rows().length; await k('Escape'); const kept = !rows().length && !!o();
        o().dispatchEvent(new G.w.KeyboardEvent('keydown', {key: 'k', ctrlKey: true, bubbles: true, cancelable: true})); await settle(); const find = !!G.$('#qf'); G.$('#qf .qf-q')?.dispatchEvent(new G.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
        o().focus(); await k('Escape'); const shut = !o();
        ok(listed > 1 && kept && find && shut, `from the owner box, Esc closes the list and then the panel, and Ctrl+K opens search (${listed}, ${kept}, ${find}, ${shut})`);
        G.$('.bk-row[data-id=t1] .bk-name').click(); await settle()}
      G.$('.bk-dock [data-act=close]').click(); await settle();
      // Quick filters (#744): a person's chip narrows the rows and the counts, not the sprint's points or its warning.
      G.$('.bk-row[data-id=t1] .bk-pts').click(); await settle(); G.commit(G.$('#bk-pt-t1 input'), '900'); await settle();
      const cap = () => {const e = G.$(`.bk-sec[data-sprint="${names[i]}"] .bk-cap`); return e.dataset.cap + e.textContent}, c0 = cap(), cnt = () => G.$(`.bk-sec[data-sprint="${names[i]}"] .bk-cnt`).textContent;
      ok(c0.startsWith('over900 of '), 'a sprint over its capacity says so');
      G.$('[data-qf-own=""]').click(); await settle();
      ok(!sec() && cnt() === '0 of 1 task' && cap() === c0 && G.$('#flt-btn .count, #flt-btn .cnt')?.textContent === '1', 'Unassigned hides the owned task; the header still reads the whole sprint, over capacity');
      ok(/^No tasks match the filter\. Drag/.test(G.$(`.bk-sec[data-sprint="${names[i]}"] .bk-empty`).textContent) && G.$(`.bk-sec[data-sprint="${names[i]}"] .bk-sum`).textContent === '0 of 1 task · 0 of 900 SP shown', 'an emptied section says why, and how much is shown');
      G.$(`[data-qf-own="${G.$$('[data-qf-own]').map(e => e.dataset.qfOwn).find(o => o)}"]`).click(); await settle();
      ok(sec() === names[i], 'a second person adds theirs');
      G.$('[data-qf=active]').click(); await settle(); ok(!sec(), 'Active work hides the done task');
      G.$('#qf-clear').click(); await settle(); ok(sec() === names[i] && !G.$('#qf-clear') && cnt() === '1 task', 'Clear filters shows everything again');
      await spr(''); ok(G.$('#bk-done-dlg') && sec() === names[i], 'moving a done task out asks first');
      G.$('#bk-done-go').click(); await settle(); ok(!sec(), 'out of the current sprint a done task isn\'t listed')}
    G.close()}

  // Scrum poker (#157): Mo starts a session and adds plan tasks; Nia (on no team) joins from the list; Mo's vote shows
  // to Nia as voted, not its value; the reveal shows both; saving writes Story points to the plan task
  {const pl = await api(MO, 'POST', 'plans', {name: 'Poker plan', data: {title: 'Poker plan', items: [{id: 'o', type: 'obj', name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat'},
      {id: 't1', type: 'task', parent: 'f', name: 'Connector', key: 'UDM-1077'}, {id: 't2', type: 'task', parent: 'f', name: 'Validation', notes: 'Check **nightly** extracts\n- one per source\nAfter [[item:t1]]'}]}});
    const P = await page(MO, html), Q = await page(NIA, html), S = await page(SAM, html);
    S.w.location.hash = '#settings'; await settle();
    ok(P.$('#cal-btn').compareDocumentPosition(P.$('#pk-btn')) & P.w.Node.DOCUMENT_POSITION_FOLLOWING, 'the Scrum poker button sits under the Calendar\'s');
    P.$('#pk-btn').click(); await settle();
    P.$('#pk-new').click(); await settle();
    ok(P.$('#pk-none') && P.$('#pk-start #pk-name')?.placeholder.startsWith('Estimating, '), 'it lists no sessions yet; Start session opens a dialog that needs no name (one is made up)');
    P.typeTo(P.$('#pk-name'), 'Sprint 15 refinement'); P.$('#pk-go').click(); await live(() => P.$('#pk-ttl') && !P.$('#pk-start'), 'the new session');
    ok(P.$('#pk-add-empty') && P.$('#pk-quick'), 'an empty session offers Add stories and Just vote');
    P.$('#pk-add-empty').click(); await settle();
    await P.pick(P.$('#pk-plan'), pl.id); await live(() => P.$('#pk-tasks'), 'the plan\'s tasks');
    P.typeTo(P.$('#pk-filter'), 'conn'); await settle();
    ok(P.$('#pk-count').textContent === '0 selected, 1 shown', 'the filter box narrows the tasks, with a count');
    P.typeTo(P.$('#pk-filter'), ''); await settle(); P.$('#pk-all').click(); await settle();
    ok(P.$('#pk-count').textContent === '2 selected, 2 shown' && P.$('#pk-add-ok').textContent === 'Add 2 stories', 'Select all picks every shown task, and the button says how many');
    P.$('#pk-add-ok').click(); await live(() => P.$$('#pk-list .pk-story').length === 2, 'the two stories');
    ok(P.$('#toast').textContent === '2 stories added.', 'adding says how many went in');
    ok(P.$('#pk-title').textContent === 'Connector' && P.$('#pk-cur .pk-meta').textContent.startsWith('UDM-1077 · Task 1.1.1 in Poker plan · Feature Feat'), 'tasks added from a plan show their key, number, plan and feature');
    ok(P.$('#pk-stbar')?.textContent === 'Story 1 of 2 · Connector' && P.$('#pk-stbar').getAttribute('aria-expanded') === 'false', 'the story list folds to one row for a phone, naming the story being estimated');
    ok(P.$('#pk-far')?.textContent === '0 of 2 done · 2 left' && P.$$('#pk-list .pk-pts').map(x => x.textContent).join() === '…,Next' && P.$('#pk-list .pk-pts.next').closest('li').querySelector('.pk-pick span').textContent === 'Validation',
      'the story list says how many are left and marks the story that comes next (#804)');
    await Q.refresh();
    Q.$('#pk-btn').click(); await settle();
    ok(Q.$('#pk-live')?.textContent === '1 live' && Q.$('[data-join]'), 'someone on no team sees "1 live" and the session with Join');
    Q.$('[data-join]').click(); await live(() => Q.$('#pk-table') && Q.$$('.pk-seat').length === 2, 'Nia at the table');
    // #795: the deck first, then the people as a list. Mo votes the higher card, so the reveal has to reorder the rows.
    ok(Q.$('#pk-deck').compareDocumentPosition(Q.$('#pk-table')) & 4 && Q.$$('#pk-table tbody tr.pk-seat').length === 2 && Q.$('#pk-table thead').textContent === 'NameStory points', 'the deck comes first, then the people as a list: one row a person, under Name and Story points');
    P.$('[data-card="8"]').click(); await settle();
    const moSeat = () => Q.$$('.pk-seat').find(x => !x.classList.contains('me'));
    await live(() => moSeat()?.querySelector('.pk-say').textContent === 'Voted', 'Mo voted, on Nia\'s page');
    const sid = Q.w.location.hash.slice(7), seen = await api(NIA, 'GET', 'poker/' + sid);
    ok(moSeat().querySelector('.pk-face').textContent === '' && seen.people.find(x => !x.me).card === undefined, 'Nia sees that Mo voted, but not his card, in the page or the API');
    Q.$('[data-card="5"]').click(); await settle();
    const rows = () => P.$$('#pk-table .pk-seat').map(x => x.dataset.seat), moName = P.$('.pk-seat.me').dataset.seat;
    await live(() => P.$('#pk-status')?.textContent === '2 of 2 voted', 'both votes on Mo\'s page');
    ok(rows()[0] === moName && P.$('.pk-ppl #pk-reveal'), 'while voting the rows keep the order people joined in, and Reveal cards sits on top of the list');
    // #781: Mo started the session, so only Mo (or an admin) reveals; Nia sees who will.
    ok(!Q.$('#pk-reveal') && Q.$('#pk-who-reveals')?.textContent === `${moSeat().dataset.seat} reveals the cards` && P.$('#pk-reveal'), 'only the person who started the session gets Reveal cards; the others see who reveals');
    // #837: the round lists poker's own keys, and only those; R is there only for someone who may reveal.
    ok(P.$$('#pk-keys dd').map(x => x.textContent).join('|') === 'Vote the card at that place in the deck|Not sure|Count down 3, 2, 1, then the cards turn over|Reveal the votes|Save the estimate, after the reveal|Vote again' && P.$('#pk-keys kbd'),
      'the round shows a legend of poker\'s keyboard shortcuts (#837)');
    ok(Q.$$('#pk-keys dd').length === 5 && !Q.$$('#pk-keys dd').some(x => x.textContent === 'Reveal the votes'), 'someone who can\'t reveal isn\'t shown the R key');
    Q.d.body.dispatchEvent(new Q.w.KeyboardEvent('keydown', {key: 'r', bubbles: true, cancelable: true})); await settle();
    ok(!Q.$('#pk-stats') && !P.$('#pk-stats'), 'R reveals nothing for someone not in charge');
    // #819: everyone has 3 · 2 · 1 and a new session shows no clock. Nia, who can't reveal by hand, starts the count:
    // it is drawn large on her page, and three seconds on the cards turn over for everyone.
    ok(Q.$('#pk-count') && P.$('#pk-count') && !P.$('#pk-elapsed') && !Q.$('#pk-elapsed'), 'everyone has 3 · 2 · 1 on the round\'s bar, and a new session shows no clock (#819)');
    Q.$('#pk-count').click(); await live(() => Q.$('#pk-count-big'), 'the countdown on Nia\'s page');
    ok(/^[123]$/.test(Q.$('#pk-count-big b').textContent) && Q.$('#pk-count').disabled && !Q.$('#pk-stats'), 'someone not in charge starts the countdown: a large 3, 2, 1 with the cards still down (#819)');
    await live(() => P.$('#pk-stats'), 'the reveal on Mo\'s page');
    ok(P.$$('.pk-face.up').map(x => x.textContent).sort().join() === '5,8' && P.$('[data-final="8"][aria-pressed=true]'), 'the reveal shows both cards, and the tie picks the higher card');
    ok(P.$$('.pk-face.up').map(x => x.textContent).join() === '5,8' && rows()[1] === moName && P.$('.pk-ppl #pk-revote'), 'after the reveal the rows go by card, lowest first, and Vote again sits on top of the list (#795)');
    ok(P.$('#pk-stats .pk-tile2 b')?.textContent === 'No clear pick' && !P.$('#pk-stats .pk-cb.top'), 'one vote each: Most picked says there is no clear pick, and no bar stands out');
    ok(P.$$('#pk-stats .pk-tile2').length === 2 && !/Average|Median/.test(P.$('#pk-stats').textContent), 'the results show most picked and the spread, no average or median (#787)');
    P.$('#pk-save').click(); await live(async () => (await api(MO, 'GET', 'plans/' + pl.id)).data.items.find(i => i.id === 't1').sp === 8, 'Story points on the task');
    const ch = (await api(MO, 'GET', `plans/${pl.id}/changes`))[0];
    ok(ch.field === 'Story points' && ch.user.endsWith(' via Scrum poker'), 'saving writes 8 SP to the plan task, in History under the saver and the session');
    await live(() => P.$('#pk-title')?.textContent === 'Validation', 'the next story');
    ok(P.$('#pk-far').textContent === '1 of 2 done · 1 left' && !P.$('#pk-list .pk-pts.next'), 'saving moves to the story that was marked Next, one fewer is left, and with nothing after it no story is marked (#804)');
    S.w.location.hash = '#poker=' + sid; await live(() => S.$('#pk-table') && S.$$('.pk-seat.me').length === 1, 'Sam at the table');
    // #809: the story shows its task's Notes formatted, and Task details opens the task's panel beside the round. On
    // Sam's page, which is closed soon after, so Mo's keeps no plan open for the rest of the session.
    ok(S.$('#pk-desc strong')?.textContent === 'nightly' && S.$('#pk-desc li')?.textContent === 'one per source' && S.$('#pk-desc').textContent.includes('After UDM-1077 Connector'),
      'a story from a plan shows its task\'s Notes formatted, with a link to another item as that item\'s key and name (#809)');
    S.$('#pk-task').click(); await live(() => S.$('#dr.open #f-name')?.value === 'Validation', 'the task\'s panel');
    ok(S.$('#pk-table') && S.w.location.hash === '#poker=' + sid && S.$('#pk-task').getAttribute('aria-expanded') === 'true', 'Task details opens the task\'s side panel on the poker page, and the session stays up (#809)');
    S.$('#pk-task').click(); await settle();
    ok(!S.$('#dr.open') && S.$('#pk-table') && S.$('#pk-task').getAttribute('aria-expanded') === 'false', 'Task details again closes the panel');
    ok(!S.$('#ap-gen'), 'an invite link followed in a page already open, from Settings, joins the session (#266)');
    { const s2 = (await api(PAT, 'POST', 'poker', {name: 'Other room'})).id;
      S.w.location.hash = '#poker=' + s2; await live(() => S.w.location.hash === '#poker=' + s2 && S.$('#pk-table') && S.$$('.pk-seat.me').length === 1, 'Sam in the other room');
      await live(async () => (await api(MO, 'GET', 'poker/' + sid)).people.length === 2, 'Sam gone from the first room');
      ok(!(await api(MO, 'GET', 'poker/' + sid)).people.some(x => x.name === 'Sam Member'), 'pasting another session\'s invite leaves the current session before joining it (#266)');
      await api(SAM, 'POST', `poker/${s2}/leave`, {}); await api(PAT, 'POST', `poker/${s2}/end`, {}); await settle(); S.close() }
    // Poker keys (#261): a number votes the card at that place in the deck, ? the not sure card, never from a field.
    // The need-a-break card and its C key are gone (#822).
    const press = (X, key, el) => (el ?? X.d.body).dispatchEvent(new X.w.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
    press(P, '8'); await live(() => P.$('[data-card="13"][aria-pressed=true]'), '13, the eighth number card, by its key');
    ok(!P.$('[data-card="coffee"]') && P.$$('#pk-deck .pk-card').at(-1).dataset.card === '?' && !/break|coffee/i.test(P.$('#poker').textContent), 'the deck ends with the not sure card: there is no need-a-break card, and nothing on the page names one (#822)');
    press(P, 'c'); await settle();
    ok(P.$('[data-card="13"][aria-pressed=true]'), 'C votes nothing now');
    press(P, '?'); await live(() => P.$('[data-card="?"][aria-pressed=true]'), 'the not sure card by ?');
    P.$('#pk-session').click(); await settle(); P.$('#pk-m-type').click(); await live(() => P.$('#pk-title-in'), 'Type a story');
    press(P, '8', P.$('#pk-title-in')); press(P, 't', P.$('#pk-title-in')); await settle();
    ok(P.$('[data-card="?"][aria-pressed=true]') && !P.$('#pk-count-big'), 'number keys vote by the card\'s place in the deck, ? picks not sure, and typing in a field votes nothing and starts no countdown');
    P.$$('#pk-add-dlg button').find(b => b.textContent === 'Cancel').click(); await settle();
    // Chat in the meeting (#863): Mo writes, Nia's closed Chat button counts it, she opens it and answers; keys typed there never reach the round.
    {const msgs = X => X.$$('#chat-log .chat-t').map(x => x.textContent);
      ok(P.$('#chat-btn') && !P.$('#chat'), 'a poker session has a Chat button, closed at first');
      P.$('#chat-btn').click(); await live(() => P.$('#chat-none'), 'the empty chat');
      ok(P.$('#chat-none').textContent === 'No messages yet. Say hello.' && P.$('#chat-send').disabled, 'an empty chat says hello');
      P.typeTo(P.$('#chat-in'), 'Is this one a 5?'); press(P, '5', P.$('#chat-in')); press(P, 't', P.$('#chat-in')); await settle();
      ok(P.$('[data-card="?"][aria-pressed=true]') && !P.$('#pk-count-big'), 'typing 5 in the chat picks no card, and T starts no countdown');
      press(P, 'Enter', P.$('#chat-in')); await live(() => msgs(P)[0] === 'Is this one a 5?' && P.$('#chat-in').value === '', 'Mo\'s message, sent by Enter');
      ok(P.$('.chat-by b').textContent.endsWith(' (you)'), 'your own messages are marked (you)');
      await live(() => Q.$('#chat-btn .cnt')?.textContent === '1', 'the unread count');
      ok(Q.$('#chat-btn').getAttribute('aria-label') === 'Chat, 1 unread' && !Q.$('#chat'), 'the closed Chat button counts the message she hasn\'t read');
      Q.$('#chat-btn').click(); await live(() => msgs(Q).length === 1, 'the message on Nia\'s page');
      ok(!Q.$('#chat-btn .cnt') && !Q.$('.chat-by b').textContent.includes('(you)'), 'opening the chat shows it and clears the count');
      Q.typeTo(Q.$('#chat-in'), 'See https://example.com/a_(b).\n<b>Yes</b>'); Q.$('#chat-send').click(); await live(() => msgs(P).length === 2, 'Nia\'s answer on Mo\'s page');
      ok(msgs(P)[1] === 'See https://example.com/a_(b).\n<b>Yes</b>' && P.$('.chat-t a').getAttribute('href') === 'https://example.com/a_(b)' && !P.$('.chat-t b'), 'an address is a link, and markup stays text');
      // Emoji: the picker by keyboard, :name, and a reaction added and taken back.
      Q.typeTo(Q.$('#chat-in'), 'Nice '); Q.$('#chat-emoji-b').click(); await live(() => Q.$('#chat-emoji-q'), 'the emoji picker');
      ok(Q.d.activeElement === Q.$('#chat-emoji-q') && Q.$$('#chat-emoji .emo-h').map(x => x.textContent).join() === 'Smileys,People,Animals,Food,Activities,Travel,Objects,Symbols' && Q.$$('#chat-emoji [data-emoji]').every(b => b.getAttribute('aria-label')), 'the picker opens on its search, over eight groups of emoji with a name each');
      const eq = () => Q.$('#chat-emoji-q'), here = () => Q.d.getElementById(eq().getAttribute('aria-activedescendant'))?.dataset.emoji;
      press(Q, 'ArrowDown', eq()); await settle(); press(Q, 'ArrowRight', eq()); await settle();
      ok(here() === '🙃' && Q.$('[data-emoji="🙃"]').getAttribute('aria-selected') === 'true', 'the arrows move over the emoji');
      Q.typeTo(eq(), 'party po'); await settle(); press(Q, '5', eq()); press(Q, 'Enter', eq()); await settle();
      ok(Q.$('#chat-in').value === 'Nice 🎉' && Q.$('#chat-emoji'), 'Enter puts the emoji in the box and leaves the picker open');
      press(Q, 'Escape', eq()); await live(() => !Q.$('#chat-emoji') && Q.d.activeElement === Q.$('#chat-in'), 'Escape back to the box');
      ok(Q.$('[data-card="?"]').getAttribute('aria-pressed') !== 'true' && !Q.$('.pk-card[aria-pressed=true]'), 'a digit typed in the search picks no card');
      const box = Q.$('#chat-in'); Q.typeTo(box, 'ok :thu'); box.setSelectionRange(7, 7); box.dispatchEvent(new Q.w.Event('select', {bubbles: true})); await settle();
      ok(Q.$('#chat-sug [aria-selected=true]')?.textContent === '👍thumbs up', ':thu offers thumbs up first');
      press(Q, 'Enter', box); await settle();
      ok(box.value === 'ok 👍 ' && !Q.$('#chat-sug'), 'Enter takes it, and nothing is sent');
      Q.$('[data-msg]').focus(); await live(() => Q.$('[data-react="👍"]'), 'the quick reactions');
      Q.$('[data-react="👍"]').click(); await live(() => P.$('[data-reaction="👍"]')?.getAttribute('aria-label') === 'thumbs up, 1 person', 'the reaction on Mo\'s page');
      P.$('[data-reaction="👍"]').click(); await live(() => Q.$('[data-reaction="👍"]')?.getAttribute('aria-label') === 'thumbs up, 2 people, including you', 'both reactions on Nia\'s page');
      Q.$('[data-reaction="👍"]').click(); await live(() => P.$('[data-reaction="👍"]')?.getAttribute('aria-label') === 'thumbs up, 1 person, including you', 'Nia\'s taken back');
      ok(P.$('[data-reaction="👍"]').getAttribute('aria-pressed') === 'true' && Q.$('[data-reaction="👍"]').getAttribute('aria-pressed') === 'false', 'a reaction is added and taken back with a press');
      Q.$('[data-msg]').focus(); await settle();
      ok(!Q.$('[data-rmmsg]'), 'someone not in charge has no delete on another\'s message');
      P.$$('[data-msg]')[1].focus(); await settle(); P.$('[data-rmmsg]').click(); await live(() => msgs(Q)[1] === 'Message deleted', 'the delete on Nia\'s page');
      ok(msgs(P)[1] === 'Message deleted', 'who started the session deletes anyone\'s message, and its place stays');
      Q.$('#chat [aria-label="Close the chat"]').click(); await settle();
      ok(!Q.$('#chat'), 'the panel closes to its button');
      P.$('#pk-task').click(); await live(() => P.$('#dr.open'), 'the task\'s panel');
      ok(!P.$('#chat'), 'opening the task\'s panel closes the chat (#809)');
      P.$('#chat-btn').click(); await live(() => P.$('#chat'), 'the chat again');
      ok(!P.$('#dr.open'), 'and opening the chat closes the task\'s panel');
      P.$('#chat-btn').click(); await settle()}
    press(P, '8'); await live(() => P.$('[data-card="13"][aria-pressed=true]'), '13 again');
    // Session options (#157 follow-up): a 30-second timer counts down on Nia's page too; auto-point saves a unanimous
    // reveal to the task with Undo
    P.$('#pk-opts').click(); await live(() => P.$('#pk-opts-pop'), 'the options popover');
    P.$('[data-autopoint=same]').click(); await live(() => P.$('[data-autopoint=same][aria-pressed=true]'), 'auto-point on');
    P.$('#pk-clock').click(); await live(() => Q.$('#pk-elapsed') && P.$('#pk-elapsed'), 'the clock on both pages');
    ok(/^\d+:\d\d elapsed$/.test(Q.$('#pk-elapsed').textContent), 'Show how long the round has run puts the clock on everyone\'s bar (#819)');
    await P.pick(P.$('#pk-timer-sel'), '30'); await live(() => P.$('#pk-opts-timer')?.textContent === '30 s', 'the timer on the options button');
    await live(() => /^0:[23]\d$/.test(Q.$('#pk-timer')?.textContent ?? ''), 'the countdown on Nia\'s page');
    ok(true, 'anyone can set a vote timer, and everyone sees it count down');
    ok(Q.$('#pk-who-reveals')?.textContent === `${moSeat().dataset.seat} or the timer reveals the cards`, 'with a timer on, the others see that it reveals too');
    // #843: T starts the countdown, for Nia too, with most of the 30-second timer still to run.
    Q.$('[data-card="13"]').click(); await settle(); Q.d.body.dispatchEvent(new Q.w.KeyboardEvent('keydown', {key: 't', bubbles: true, cancelable: true}));
    await live(() => Q.$('#pk-count-big') || Q.$('#pk-saved'), 'the countdown by T');
    ok(Q.$('#pk-count-big') && Q.$('#pk-count').getAttribute('aria-keyshortcuts') === 'T', 'T starts the 3, 2, 1 countdown for someone not in charge (#843)');
    // Nia's page sees it too, so her next vote isn't on the round before.
    await live(() => P.$('#pk-saved')?.textContent.includes('Saved 13 SP') && Q.$('#pk-saved'), 'Saved 13 SP on Mo\'s and Nia\'s pages');
    const t2 = async () => (await api(MO, 'GET', 'plans/' + pl.id)).data.items.find(i => i.id === 't2').sp;
    ok(await t2() === 13 && P.$('#pk-undo'), 'a unanimous reveal saves 13 SP to the task by itself, with Undo');
    P.$('#pk-undo').click(); await live(async () => await t2() === undefined && P.$('#pk-save'), 'the points taken back');
    ok(P.$('[data-final="13"][aria-pressed=true]'), 'Undo takes the points off the task and leaves the pick to the room');
    press(P, 'v'); await live(() => P.$('#pk-deck') && !P.$('#pk-save') && Q.$('#pk-deck'), 'the round again, by V');
    // Nobody voted: nothing is picked, and Enter writes nothing to the task (#647).
    press(P, 'r'); await live(() => P.$('#pk-save'), 'the reveal with no votes'); press(P, 'Enter'); await settle();
    ok(P.$('#pk-save').disabled && !P.$('[data-final][aria-pressed=true]') && await t2() === undefined, 'a reveal with no votes picks no estimate, and Enter saves none');
    press(P, 'v'); await live(() => P.$('#pk-deck') && !P.$('#pk-save') && Q.$('#pk-deck'), 'the round once more');
    press(P, '8'); Q.$('[data-card="13"]').click(); await live(() => P.$('#pk-status')?.textContent === '2 of 2 voted', 'both voted again');
    press(P, 'r'); await live(() => P.$('#pk-saved'), 'the reveal by R');
    P.$('#pk-undo').click(); await live(async () => await t2() === undefined && P.$('#pk-save'), 'the points taken back again');
    press(P, 'Enter'); await live(async () => await t2() === 13, 'Enter saving 13 SP');
    ok(true, 'V votes again, R reveals, and Enter saves the final estimate');
    // #646: a story with a typed description asks before it goes (Cancel keeps it); one with only a title goes at once.
    {await api(MO, 'POST', `poker/${sid}/stories`, {stories: [{title: 'Typed one', desc: 'Written out in the session'}, {title: 'Bare one', desc: ''}]});
      const story = t => P.$$('#pk-list .pk-story').find(li => li.querySelector('.pk-pick span')?.textContent === t);
      const titles = async () => (await api(MO, 'GET', 'poker/' + sid)).stories.map(x => x.title);
      await live(() => story('Typed one') && story('Bare one'), 'the typed stories');
      story('Bare one').querySelector('[aria-label="Remove Bare one"]').click(); await live(() => !story('Bare one'), 'Bare one removed');
      ok(!P.$('#pk-rm-dlg') && !(await titles()).includes('Bare one'), 'a story with only a title is removed on one click');
      story('Typed one').querySelector('[aria-label="Remove Typed one"]').click(); await settle();
      ok(P.$('#pk-rm-h')?.textContent === 'Remove Typed one?' && P.$('#pk-rm-dlg p').textContent === 'Its description was typed in this session and goes with it. This can\'t be undone.' && (await titles()).includes('Typed one'),
        'a story with a typed description asks first and stays until answered');
      P.$$('#pk-rm-dlg button').find(b => b.textContent === 'Cancel').click(); await settle();
      ok(!P.$('#pk-rm-dlg') && story('Typed one') && (await titles()).includes('Typed one'), 'Cancel keeps the story');
      P.$('#pk-session').click(); await settle(); P.$('#pk-m-select').click(); await settle();
      story('Typed one').querySelector('[data-sel]').click(); await settle(); P.$('#pk-sel-rm').click(); await settle();
      ok(P.$('#pk-rm-dlg') && (await titles()).includes('Typed one'), 'Select stories to remove asks too when one has a typed description');
      P.$('#pk-rm-ok').click(); await live(() => !story('Typed one') && !P.$('#pk-rm-dlg') && !P.$('#pk-picking'), 'Typed one removed');
      ok(!(await titles()).includes('Typed one'), 'Remove in the question removes it, closes the question and ends selecting'); await kept(P, 'Removing a story')}
    // #646: a team deck asks before it's deleted; Cancel keeps it.
    {P.$('#pk-opts').click(); await live(() => P.$('#pk-decks-open'), 'the options popover'); P.$('#pk-decks-open').click(); await settle();
      P.$('#pk-deck-new').click(); await settle(); P.typeTo(P.$('#pk-deck-name'), 'QA deck'); P.typeTo(P.$('#pk-deck-vals'), '1, 2, 3'); P.$('#pk-deck-save').click();
      const deck = await until(async () => (await api(MO, 'GET', 'poker/decks')).decks.find(d => d.name === 'QA deck'), 'the new deck');
      const has = async () => (await api(MO, 'GET', 'poker/decks')).decks.some(d => d.id === deck.id);
      await live(() => P.$(`[data-deckdel="${deck.id}"]`), 'the deck in Team decks');
      P.$(`[data-deckdel="${deck.id}"]`).click(); await settle();
      ok(P.$('#pk-deck-del-h')?.textContent === 'Delete QA deck?' && P.$('#pk-deck-del-dlg p').textContent.startsWith('Its cards (1, 2, 3') && await has(), 'deleting a team deck asks first, naming its cards');
      P.$$('#pk-deck-del-dlg button').find(b => b.textContent === 'Cancel').click(); await settle();
      ok(!P.$('#pk-deck-del-dlg') && P.$(`[data-deckdel="${deck.id}"]`) && await has(), 'Cancel keeps the deck');
      P.$(`[data-deckdel="${deck.id}"]`).click(); await settle(); await asks(P, 'pk-deck-del', 'Delete deck'); P.$('#pk-deck-del-ok').click();
      await live(() => !P.$('#pk-deck-del-dlg') && !P.$(`[data-deckdel="${deck.id}"]`), 'the deck deleted');
      ok(!(await has()) && P.$('#pk-decks-h'), 'Delete deck in the question deletes it and leaves Team decks open');
      P.$$('.dlg button').find(b => b.textContent === 'Close').click(); await settle()}
    P.$('#pk-session').click(); await settle(); P.$('#pk-end').click(); await settle(); await asks(P, 'pk-end', 'End session'); P.$('#pk-end-ok').click();
    await live(() => !Q.$('#pk-table') && Q.$('#pk-new'), 'the session closing for Nia'); await kept(P, 'Ending a session');
    const after = await api(MO, 'GET', 'poker');
    ok(after.live === 0 && after.archived[0]?.name === 'Sprint 15 refinement', 'End session closes it for everyone and archives it');
    await live(() => Q.$(`[data-archived="${sid}"]`), 'the archive on Nia\'s page');
    Q.$(`[data-archived="${sid}"]`).click(); await live(() => Q.$('#pk-av'), 'the archived session');
    ok(Q.$$('#pk-av .pk-pts.ok').map(x => x.textContent).join() === '8,13', 'an archived session opens read-only with its final estimates');
    P.close(); Q.close()}

  // #671: a page opened on an invite link that isn't yours still says why once your plan is up behind it
  {const N = await page(NIA, html, '#retro=not-hers');
    ok(/^You can't open that retro/.test(N.$('#toast')?.textContent ?? '') && N.$('#ttl')?.value, 'an invite link that doesn\'t open says why, and your plan opening doesn\'t take the message away'); N.close()}

  // Retrospectives (#329): Mo starts a board for his team, Sam (on it too) joins from the list; Sam's card is hidden from Mo until Mo reveals;
  // Mo turns Sam's action into a task on a plan, Undo takes it back out; a finished board is read-only
  {const pl = await api(MO, 'POST', 'plans', {name: 'Retro plan', data: {title: 'Retro plan', items: [{id: 'o', type: 'obj', name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat'}]}});
    const P = await page(MO, html), Q = await page(SAM, html), N = await page(NIA, html);
    ok(P.$('#pk-btn').compareDocumentPosition(P.$('#rt-btn')) & P.w.Node.DOCUMENT_POSITION_FOLLOWING, 'the Retrospectives button sits under Scrum poker\'s');
    P.$('#rt-btn').click(); await settle();
    ok(P.$('#rt-none') && P.$('#rt-new'), 'Retrospectives lists no open retros yet');
    P.$('#rt-new').click(); await settle();
    // #671: the start dialog says who the invite link works for
    ok(P.$('#rt-team-hint')?.textContent === 'Its invite link works only for Data platform and admins. To invite someone else, pick Anyone signed in.', 'Start a retro says a team\'s retro is for the team and admins');
    P.typeTo(P.$('#rt-start #rt-name'), 'Sprint 15 retro');
    P.$('#rt-go').click(); await live(() => P.$('#rt-ttl')?.textContent === 'Sprint 15 retro', 'the new board');
    ok(P.$$('.rt-col').length === 3 && P.$$('.rt-col .pk-h').map(x => x.textContent).join() === 'Went well,To improve,Actions' && P.$$('.rt-col .cnt [aria-hidden]').map(x => x.textContent).join() === '0,0,0', 'a board has Went well, To improve and Actions');
    // #671: the invite link says why it doesn't open for someone on no team
    {N.w.location.hash = P.w.location.hash;
      await until(() => /^You can't open that retro: it's for a team you're not on, or it was deleted\. Ask its facilitator/.test(N.$('#toast')?.textContent ?? ''), 'Nia told why');
      ok(!N.$('#rt-ttl') && P.w.location.hash.startsWith('#retro='), 'a team retro\'s invite link tells someone outside the team it isn\'t theirs to open, and whom to ask'); await settle(); N.close()}
    await Q.refresh();
    Q.$('#rt-btn').click(); await live(() => Q.$('#rt-boards [data-join]'), 'the board in Sam\'s list');
    {const w = Q.$('#rt-boards .rt-sec .rt-w'); // #394: the board is a widget in Sam's team's section, the first one
      ok(w?.querySelector('.rt-wn').textContent === 'Sprint 15 retro' && w.querySelectorAll('.rt-pvb').length === 3 && w.querySelector('.rt-here')?.textContent === '1 here' && w.querySelector('[data-clone]') && Q.$('#rt-boards .rt-sec #rt-new'), 'the lobby shows the board as a widget in your team\'s section, with its column preview, who\'s here, Share and Clone');
      w.querySelector('[data-join]').click()}
    await live(() => Q.$('#rt-ttl'), 'Sam on the board');
    await live(() => P.$('#rt-here')?.getAttribute('aria-label') === 'Live, 2 here', 'Sam here, on Mo\'s page');
    Q.typeTo(Q.$('[data-add="actions"]'), 'Write a runbook');
    {const f = Q.$('[data-col="actions"] .rt-add'); f.requestSubmit(); f.requestSubmit()}
    await live(() => Q.$$('[data-col="actions"] .rt-card').length === 1 && !Q.$('[data-add="actions"]').value, 'Sam\'s card');
    await settle(); await settle();
    ok(Q.$$('[data-col="actions"] .rt-card').length === 1, 'pressing Enter twice in the card field posts the card once');
    await live(() => P.$$('[data-col="actions"] .rt-card.hid').length === 1, 'Sam\'s card on Mo\'s page');
    ok(P.$('[data-col="actions"] .rt-card').textContent.startsWith('Hidden until the reveal') && !P.$('[data-col="actions"]').textContent.includes('runbook'), 'someone else\'s card shows up within a second or two, hidden until the reveal');
    // #679: switching person drops the last one's board: Sam's hidden words aren't Mo's to see
    await Q.as(MO); await live(() => Q.$('[data-col="actions"] .rt-card'), 'the board as Mo');
    ok(Q.$('[data-col="actions"] .rt-card.hid') && !Q.$('#retro').textContent.includes('runbook'), 'after switching person on a retro, the last person\'s hidden card is hidden');
    await Q.as(SAM); await live(() => Q.$('[data-col="actions"] .rt-card:not(.hid)'), 'the board as Sam again');
    // Chat in the retro (#863): the panel says it isn't hidden as the cards are.
    P.$('#chat-btn').click(); await live(() => P.$('#chat-none'), 'the retro\'s chat');
    ok(P.$('#chat-note')?.textContent === 'Chat shows your name.', 'while cards are hidden the chat says it shows your name');
    P.typeTo(P.$('#chat-in'), 'Two more minutes'); P.$('#chat-send').click(); await live(() => Q.$('#chat-btn .cnt')?.textContent === '1', 'the unread count on Sam\'s page');
    ok(P.$('#chat-log .chat-t').textContent === 'Two more minutes', 'a retro has its own chat');
    P.$('#rt-reveal').click();
    await live(() => Q.$('[data-col="actions"] .rt-card') && !Q.$('#rt-reveal') && P.$('[data-col="actions"] .rt-ct')?.textContent === 'Write a runbook', 'the reveal');
    ok(!P.$('#chat-note'), 'after the reveal the note goes');
    ok(!Q.$('#rt-reveal'), 'the facilitator reveals the cards; only the facilitator has Reveal');
    const cid = P.$('[data-col="actions"] .rt-card').dataset.card;
    Q.$(`[data-dot="${cid}"]`).click(); await live(() => Q.$(`[data-dot="${cid}"]`)?.getAttribute('aria-pressed') === 'true', 'Sam\'s dot');
    Q.$(`[data-down="${cid}"]`).click(); await live(() => Q.$(`[data-down="${cid}"]`)?.getAttribute('aria-pressed') === 'true', 'Sam\'s hole');
    ok(Q.$(`[data-down="${cid}"] .rt-hole`) && !Q.$('.rt-card [data-undot], .rt-card [data-undown]'), 'a hole is a ring, and a card has no take-back button');
    Q.$('#rt-more').click(); await settle(); Q.$('#rt-clear').click(); await settle();
    // Enter held from the menu: a browser clicks what has the focus at each repeat no handler refused.
    {const press = repeat => Q.d.activeElement.dispatchEvent(new Q.w.KeyboardEvent('keydown', {key: 'Enter', repeat, bubbles: true, cancelable: true}));
      const opened = press(true), fresh = press(false); await cancel(Q); const closed = press(true);
      ok(!opened && fresh && !closed, 'Enter still held presses nothing as a question opens or closes; a new press does (#992)');
      Q.d.activeElement.dispatchEvent(new Q.w.KeyboardEvent('keydown', {key: 'Shift', bubbles: true}))}
    Q.$('#rt-more').click(); await settle(); Q.$('#rt-clear').click(); await settle(); await asks(Q, 'rt-clr', 'Clear my votes'); Q.$('#rt-clr-ok').click();
    await live(() => Q.$(`[data-dot="${cid}"]`)?.getAttribute('aria-pressed') === 'false' && Q.$(`[data-down="${cid}"]`)?.getAttribute('aria-pressed') === 'false' && !Q.$('#rt-clr-ok'), 'Sam\'s votes cleared and the question closed');
    await settle(); // the question gives the focus back a moment after it goes, which would close the card's menu
    ok(Q.$('#rt-dots').getAttribute('aria-label') === '5 dots left of 5, 3 holes left of 3', 'Clear my votes, from the Retro menu, gives back your dots and holes');
    // #684: the writer rewords a card, the menu groups without a drag, and a used-up allowance says so instead of failing.
    await until(() => Q.$(`[data-dot="${cid}"]`) && !P.$('.rt-card [data-editcard]'), 'the card');
    Q.$(`[data-card="${cid}"] .rt-cmb`).click(); await until(() => Q.$(`[data-editcard="${cid}"]`), 'the card\'s menu'); Q.$(`[data-editcard="${cid}"]`).click(); await until(() => Q.d.activeElement === Q.$(`[data-words="${cid}"]`), 'the words field, with the focus');
    Q.typeTo(Q.$(`[data-words="${cid}"]`), 'Write the runbook');
    // Mo moves the card meanwhile: the words typed stay.
    {const col = c => api(MO, 'PATCH', `retros/${P.w.location.hash.split('=')[1]}/cards/${cid}`, {col: c}), at = () => Q.$(`[data-card="${cid}"]`)?.closest('.rt-col').dataset.col;
      await col('improve'); await live(() => at() === 'improve', 'the card moved');
      ok(Q.$(`[data-words="${cid}"]`)?.value === 'Write the runbook', 'a card moved by someone else keeps the words its writer is typing');
      await col('actions'); await live(() => at() === 'actions', 'the card moved back')}
    Q.$('.rt-words').requestSubmit();
    ok(await live(() => P.$(`[data-card="${cid}"] .rt-ct`)?.textContent === 'Write the runbook', 'the new words on Mo\'s page') && await live(() => !Q.$('.rt-words') && Q.d.activeElement?.matches(`[data-card="${cid}"] .rt-cmb`), 'the focus back on the card\'s menu'), 'a card\'s writer changes its words in place');
    for (let i = 5; i > 0; i--) {await live(() => Q.$('#rt-dots').getAttribute('aria-label').startsWith(`${i} dot`), 'a dot used'); Q.$(`[data-dot="${cid}"]`).click()}
    await live(() => Q.$(`[data-dot="${cid}"]`)?.getAttribute('aria-disabled') === 'true', 'no dots left');
    Q.$(`[data-dot="${cid}"]`).click(); await settle();
    ok(/^No dots left\. Clear my votes/.test(Q.$('#toast').textContent), 'with no dots left the button is off and says how to get them back');
    Q.$('#rt-more').click(); await settle(); Q.$('#rt-clear').click(); await settle(); Q.$('#rt-clr-ok').click();
    await live(() => Q.$(`[data-dot="${cid}"]`)?.getAttribute('aria-pressed') === 'false' && !Q.$('#rt-clr-ok'), 'the dots back'); await settle();
    Q.$(`[data-comments="${cid}"]`).click(); await settle();
    Q.typeTo(Q.$(`[data-comment-add="${cid}"]`), 'Who owns it?'); Q.$(`[data-thread="${cid}"] .rt-add button`).click();
    await live(() => P.$(`[data-comments="${cid}"]`)?.textContent === '1', 'Sam\'s comment counted on Mo\'s page');
    P.$(`[data-comments="${cid}"]`).click(); await settle();
    ok(P.$(`[data-thread="${cid}"] .rt-cma`)?.textContent.startsWith('Sam') && P.$(`[data-thread="${cid}"] [data-rmcomment]`), 'a comment arrives live with its author, and the facilitator can delete it');
    // #670: any card dragged onto a column moves there, not only the board's first; a grouped one leaves its group.
    {const card = t => P.$$('.rt-card').find(c => c.querySelector('.rt-ct').textContent === t), at = t => card(t)?.closest('.rt-col').dataset.col, grouped = t => !!card(t)?.closest('.rt-group');
      const fire = (el, type) => {const e = new P.w.Event(type, {bubbles: true, cancelable: true}); e.dataTransfer = {}; el.dispatchEvent(e)};
      const drag = (t, to) => {const el = card(t); fire(el, 'dragstart'); fire(to, 'dragover'); fire(to, 'drop'); fire(el, 'dragend')};
      for (const t of ['Second', 'Third']) {P.typeTo(P.$('[data-add="well"]'), t); P.$('[data-col="well"] .rt-add').requestSubmit(); await live(() => card(t) && !P.$('[data-add="well"]').value, t)}
      drag('Second', P.$('[data-col="improve"]')); await until(() => at('Second') === 'improve', 'Second moved');
      drag('Third', card('Second')); await until(() => grouped('Third') && at('Third') === 'improve', 'Third grouped');
      drag('Third', P.$('[data-col="improve"]')); await until(() => card('Third') && !grouped('Third'), 'Third out of the group');
      ok(at('Second') === 'improve' && at('Third') === 'improve', 'a card that isn\'t the board\'s first moves to the column it is dropped on, and a grouped one dropped on its column leaves the group')}
    P.$(`[data-card="${cid}"] .rt-cmb`).click(); await settle();
    const seen = await api(PAT, 'POST', 'plans', {name: 'Only to view', data: {title: 'Only to view', items: []}});
    await api(PAT, 'PUT', `plans/${seen.id}/access`, {restricted: true, grants: [{person: ids[MO], level: 'view'}]}); await P.refresh();
    P.$(`[data-mktask="${cid}"]`).click(); await settle(); P.$('#rt-tk-plan').click(); await settle();
    {const to = P.$$('.sel-m [role=option]').map(o => o.dataset.v); ok((await api(MO, 'GET', 'plans')).some(p => p.id === seen.id && p.my_access === 'view') && to.includes(pl.id) && !to.includes(seen.id), 'a retro task offers only plans you can change (#1002)')}
    P.$('#rt-tk-plan').click(); await settle();
    {const may = level => api(PAT, 'PUT', `plans/${seen.id}/access`, {restricted: true, grants: [{person: ids[MO], level}]});
      await may('edit'); await P.refresh(); await P.pick(P.$('#rt-tk-plan'), seen.id); await planGoes(P, 'rt-tk-plan', () => may('view'), '#rt-tk-ok', 'Making a retro task')}
    await archive(PAT, seen.id); await api(PAT, 'DELETE', 'plans/' + seen.id);
    await P.pick(P.$('#rt-tk-plan'), pl.id); await live(() => P.$('#rt-tk-feat') && !P.$('#rt-tk-feat').disabled, 'the plan\'s features');
    P.$('#rt-tk-ok').click(); await live(() => P.$(`[data-card="${cid}"] .rt-task`), 'the task chip');
    const items = async () => (await api(MO, 'GET', 'plans/' + pl.id)).data.items.filter(i => i.type === 'task');
    const made = await items();
    ok(made.length === 1 && made[0].name === 'Write the runbook' && made[0].parent === 'f' && P.$(`[data-card="${cid}"] .rt-task`).textContent === 'Task in Retro plan · Not started', 'an action becomes a task under the picked feature of the picked plan');
    P.$('#toast-act').click(); await live(async () => (await items()).length === 0 && !P.$(`[data-card="${cid}"] .rt-task`), 'Undo taking the task back out');
    ok(true, 'Undo takes the new task back out of the plan');
    P.$('[data-colmenu=improve]').click(); await settle(); P.$('[data-rmcol=improve]').click(); await settle(); await asks(P, 'rt-rmcol', 'Remove column');
    P.$('#rt-rmcol-ok').click(); await until(() => !P.$('[data-col=improve]') && !P.$('#rt-rmcol-ok'), 'the column gone'); await kept(P, 'Removing a column');
    // The facilitator moves a column by its grip with the keys (#1027); Sam, who isn't, has none
    {const {w} = P, cols = X => X.$$('.rt-col[data-col]').map(c => c.dataset.col).join(), grip = () => P.$('.rt-col[data-col=well] .drag-handle'), was = cols(P);
      const key = async code => {w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true})); await settle()};
      grip().focus(); await key('Space'); await key('ArrowRight'); const said = P.$$('.vh[aria-live=assertive]').map(e => e.textContent).join(''); await key('Escape');
      ok(said === `Went well moved to position 2 of ${was.split(',').length}.` && cols(P) === was, 'a retro column carried by the keyboard says where it is, and Esc puts it back: ' + said);
      grip().focus(); await key('Space'); await key('ArrowRight'); await key('Space');
      const now = was.split(','); now.splice(0, 2, now[1], now[0]);
      ok(cols(P) === now.join() && await until(() => cols(Q) === now.join(), 'the move on Sam\'s page') && w.document.activeElement === grip(), 'Space drops it there, for everyone, and the focus stays on its grip');
      ok(!Q.$('.rt-ch .drag-handle'), 'someone who isn\'t the facilitator has no grip')}
    {const at = 'retros/' + (await api(MO, 'GET', 'retros')).boards[0].id; await api(MO, 'POST', at + '/columns', {name: 'Spare'}); const col = await until(() => P.$$('.rt-col').find(c => c.querySelector('h3')?.textContent === 'Spare')?.dataset.col, 'the empty column');
      P.$(`[data-colmenu="${col}"]`).click(); await settle(); P.$(`[data-rmcol="${col}"]`).click(); await until(() => !P.$(`[data-col="${col}"]`), 'the empty column gone'); await kept(P, 'Removing an empty column')} // #1030
    P.$('#rt-more').click(); await settle(); P.$('#rt-finish').click(); await settle(); await asks(P, 'rt-end', 'Finish retro'); P.$('#rt-end-ok').click();
    await live(() => P.$('#rt-done') && !P.$('.rt-add'), 'the finished board'); await settle();
    ok(!P.$('.rt-add') && !Q.$('#rt-reveal'), 'a finished board is read-only');
    P.$('#rt-more').click(); await settle(); P.$('#rt-delete').click(); await settle(); await asks(P, 'rt-del', 'Delete retro, on its board'); await cancel(P);
    // A custom template is deleted from the Start a retro dialog (#487).
    {const r = await api(MO, 'POST', 'retros', {name: 'Template source'}); await api(MO, 'POST', `retros/${r.id}/template`, {name: 'Ours'}); await settle();
      P.$('#rt-more').click(); await settle(); P.$('#rt-leave').click(); await until(() => P.$('#rt-new'), 'the retro lobby'); P.$('#rt-new').click(); await settle();
      const o = await until(async () => (await api(MO, 'GET', 'retros/templates')).templates.find(x => x.name === 'Ours'), 'the saved template');
      await P.pick(P.$('#rt-tpl'), o.id); P.$('#rt-tpl-del').click();
      ok(await until(() => P.$('#rt-start') && !P.$('#rt-tpl-del') && P.$('#rt-tpl').textContent.startsWith('Went well'), 'the template gone'), 'Delete the template, in the Start a retro dialog, removes it and falls back to the default');
      P.d.activeElement.dispatchEvent(new P.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle()}
    // The finished board is deleted from the lobby.
    {const rid = (await api(MO, 'GET', 'retros')).finished[0].id;
      P.$(`[data-wmore="${rid}"]`).click(); await settle(); P.$(`[data-wdelete="${rid}"]`).click(); await settle(); await asks(P, 'rt-ldel', 'Delete retro, in the lobby');
      P.$('#rt-ldel-ok').click(); ok(await until(() => !P.$('#rt-ldel-ok') && !P.$(`[data-board="${rid}"]`), 'the board gone'), 'and pressed again it deletes the board'); await kept(P, 'Deleting a retro')}
    // Standup (#386): Mo checks in from the sidebar; Sam, on the same team, sees it.
    P.$('#su-btn').click(); await until(() => P.$('#su-mine'), 'the Standup page');
    P.typeTo(P.$('#su-t'), 'Ship it'); P.$('#su-save').click(); Q.$('#su-btn').click();
    ok(await until(() => Q.$('#su-entries [data-entry]')?.textContent.includes('Ship it'), 'Mo\'s check-in on Sam\'s Standup'), 'a check-in shows on the team\'s Standup page');
    P.$('#su-more').click(); await settle(); P.$('#su-del').click(); await settle(); await asks(P, 'su-del', 'Delete check-in'); await cancel(P);
    // #679: another person on the same page gets their own check-in form, not the last one's words
    await P.as(SAM); P.$('#su-btn').click(); await until(() => P.$('#su-mine') && P.$('#su-entries'), 'Standup as Sam');
    ok(P.$('#su-t').value === '' && P.$('#su-save').textContent === 'Check in', 'after switching person, the check-in form is empty for someone who hasn\'t checked in');
    await P.as(MO); P.$('#su-btn').click(); await until(() => P.$('#su-mine') && P.$('#su-t').value === 'Ship it', 'Standup as Mo again');
    // Its chat (#863): the panel Mo left open in the retro opens here too, on the standup's own room; another day has none.
    await live(() => P.$('#chat-none') && Q.$('#chat-btn'), 'the standup\'s chat');
    P.typeTo(P.$('#chat-in'), 'Starting in five'); P.$('#chat-send').click(); await live(() => Q.$('#chat-btn .cnt')?.textContent === '1', 'the unread count on Sam\'s Standup');
    ok(P.$$('#chat-log .chat-t').length === 1, 'the day\'s standup has a chat of its own, open where the panel was left open');
    P.$('#su-prev').click(); await until(() => P.$('#su-today'), 'the day before'); await settle();
    ok(!P.$('#chat-btn') && !P.$('#chat'), 'a day that is over has no chat');
    // #684: a day too far back is read only, without a Delete the server would refuse. The page is told today is nine days on.
    {const f = P.w.fetch; P.w.fetch = async (u, o) => {
      const r = await f(u, o); if (!/^\/api\/standups(\?|$)/.test(String(u)) || !r.ok) return r;
      const j = await r.json(), t = new Date(j.day + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 9);
      return new Response(JSON.stringify({...j, today: t.toISOString().slice(0, 10)}), {status: r.status, headers: r.headers})};
      P.$('#su-today').click(); await until(() => P.$('#su-old') && P.$('#su-entries')?.textContent.includes('Ship it'), 'Mo\'s check-in as an old day');
      ok(!P.$('#su-save') && !P.$('#su-more'), 'your check-in of a day too far back to change offers neither Save nor Delete');
      P.w.fetch = f}
    Q.close(); // on the chat it asks every second, and a page only opens once the others are quiet
    // #672: on a team there's one standup to open, so no picker; an admin picks any team or No team; a failed load says so and leaves the placeholder.
    {const second = await api('ada@demo.example', 'POST', 'teams', {name: 'Second'});
      const A2 = await page('ada@demo.example', html), G = await page(PAT, html);
      for (const X of [A2, G]) {X.$('#su-btn').click(); await until(() => X.$('#su-mine'), 'the Standup page')}
      ok([P, G].every(X => !X.$('#su-team') && X.$('#su-team-name')?.textContent === 'Data platform') && A2.$('#su-team'), 'a member and a PM see their team\'s name and aren\'t offered No team; an admin has the Team picker');
      await A2.pick(A2.$('#su-team'), 'none'); await until(() => A2.$('#su-none'), 'No team\'s day');
      ok(A2.$('#su-team').value === 'none' && !A2.$('#su-err'), 'an admin opens No team');
      const f = G.w.fetch; G.w.fetch = (u, o) => String(u).startsWith('/api/standups') ? Promise.reject(new Error('no network')) : f(u, o);
      G.$('#su-prev').click(); await until(() => G.$('#su-err'), 'the failed load');
      ok(G.$('#su-err').textContent.startsWith('Couldn\'t load the standup') && !G.$('#standup [role=status]'), 'a standup that can\'t load says so instead of loading for ever');
      G.w.fetch = f; G.$('#su-retry').click(); ok(await until(() => !G.$('#su-err') && G.$('#su-mine'), 'the day after Try again'), 'Try again loads it');
      // #684: Undo of a team's default, clicked once another team is shown, leaves that team's dashboard up.
      A2.$('#db-btn').click(); await until(() => A2.$('#db-team') && A2.$('#db-more') && !A2.$('#db-more').disabled, 'the admin\'s dashboard');
      A2.$('#db-more').click(); await until(() => A2.$('#db-share'), 'the options'); A2.$('#db-share').click(); await until(() => /team's default is now/.test(A2.$('#toast')?.textContent ?? ''), 'the default shared');
      const undo = A2.$('#toast-act'); await A2.pick(A2.$('#db-team'), String(second.id)); await until(() => A2.$('#db-none'), 'the second team\'s dashboard');
      undo.click(); await until(() => /back as it was/.test(A2.$('#toast')?.textContent ?? ''), 'the default undone'); await settle();
      ok(A2.$('#db-none') && !A2.$('#dash [aria-busy]'), 'Undo of one team\'s default leaves the other team\'s dashboard, now on screen, as it is');
      A2.close(); G.close()}
    P.close()}

  // A team page loads and keeps up however it is reached: its address, Back or Forward; once left it asks no more.
  {await api('ada@demo.example', 'PATCH', 'modules/health', {on: true});
    const LIVE = [['ideas', '/api/ideas?'], ['standup', '/api/standups?'], ['health', '/api/pulse?'], ['poker', '/api/poker'], ['retros', '/api/retros']], POLLED = 4000;
    const T = await page(MO, html, '#portfolio'); let from = 0;
    const got = path => asked.slice(from).filter(u => u.includes(path)).length, mark = () => {from = asked.length}, loaded = (path, n, how) => until(() => got(path) >= n, how, undefined, POLLED);
    for (const [name, path] of LIVE) {
      mark(); T.w.location.hash = '#team/' + name; await loaded(path, 2, `${name} by its address`); await settle();
      T.w.history.back(); await until(() => T.$('#pf'), 'Portfolio'); await settle(); mark();
      for (let i = 0; i < 3; i++) T.w.document.dispatchEvent(new T.w.Event('visibilitychange'));
      if (path.endsWith('?')) ok(!got(path), `${name}, once left, asks for nothing`);
      mark(); T.w.history.forward(); await loaded(path, 2, `${name} by Forward`); ok(true, `${name} loads and keeps up when reached by its address and by Forward`);
      mark(); await T.reload(); await loaded(path, 2, `${name} after a reload`); ok(!T.$('main .skel'), `and after a reload`);
      T.w.location.hash = '#portfolio'; await until(() => T.$('#pf'), 'Portfolio'); await settle();
    }
    T.close()}
  // Ideas and Health check (#487): their forms open in a dialog that closes once the idea or round is in
  {await api('ada@demo.example', 'PATCH', 'modules/health', {on: true});
    const P = await page(MO, html);
    P.$('#id-btn').click(); await settle(); P.$('#id-new-btn').click(); await settle();
    P.typeTo(P.$('#id-new #id-title'), 'Dark mode for reports');
    P.ptr(P.$('.ov'), 'pointerdown'); P.$('.ov').click(); await settle();
    ok(P.$('#id-new #id-title')?.value === 'Dark mode for reports' && /unsaved changes/.test(P.$('#id-new .dlg-nudge')?.textContent ?? ''), 'a click outside the idea form keeps what was typed and says there are unsaved changes (#979)');
    if (!P.$('#id-new')) {P.$('#id-new-btn').click(); await settle(); P.typeTo(P.$('#id-new #id-title'), 'Dark mode for reports')}
    P.$('#id-add').click();
    ok(await until(() => !P.$('#id-new') && P.$('#id-list')?.textContent.includes('Dark mode for reports'), 'the new idea'), 'New idea opens a dialog; Add idea closes it and lists the idea');
    // Score (#673): the dialog shows the score before saving and refuses what can't be a factor, beside the field
    {const idea = async () => (await api(MO, 'GET', 'ideas')).ideas.find(i => i.title === 'Dark mode for reports'), id = (await idea()).id, fac = k => P.$(`#id-sc [data-factor=${k}]`);
      P.$(`[data-score-edit="${id}"]`).click(); await settle();
      for (const [k, v] of [['reach', '200'], ['impact', '2'], ['confidence', '80'], ['effort', '4']]) P.commit(fac(k), v);
      await settle();
      ok(P.$('#id-sc-val').textContent.endsWith('Score: 80.'), 'the Score dialog shows the score these factors give before saving');
      const said = [];
      for (const [k, v] of [['effort', '-3'], ['effort', 'abc'], ['confidence', '250']]) {
        P.commit(fac(k), v); await settle(); P.$('#id-sc-ok').click(); await settle();
        said.push(P.$('#id-sc') && fac(k).value === v && fac(k).getAttribute('aria-invalid') === 'true' && P.$(`#id-sc-${k}-err`)?.textContent);
        P.commit(fac(k), k === 'effort' ? '4' : '80'); await settle();
      }
      ok(said.join('|') === 'Effort must be above 0.|Effort must be above 0.|Confidence is a percent from 0 to 100.' && !(await idea()).score,
        'Effort -3 and abc and Confidence 250 are refused beside the field and nothing is saved: ' + said.join('|'));
      P.$('#id-sc-ok').click();
      ok(await until(async () => (await idea()).score?.value === 80 && !P.$('#id-sc'), 'the saved score'), 'fixed, Save saves the score shown')}
    // The board by keyboard (#972): each arrow goes to a column, never a place in one, and focus stays on the idea's grip.
    {const {w} = P, E = w.Element.prototype, box0 = E.getBoundingClientRect, grip = () => P.$('#id-board .drag-handle'), col = () => grip().closest('.id-col').dataset.col;
      P.$('#id-view [data-v=board]').click(); await settle();
      E.getBoundingClientRect = function () {const x = P.$$('#id-board .id-col').indexOf(this); return x < 0 ? box0.call(this) : new w.DOMRect(x * 100, 0, 100, 100)};
      const key = async code => {w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true})); await settle()};
      const said = () => P.$$('.vh[aria-live=assertive]').map(e => e.textContent).join('');
      grip().focus(); await key('Space'); await key('ArrowDown'); const down = said(); await key('ArrowRight');
      ok(down === '' && said() === 'Dark mode for reports moved to Now.', 'on the ideas board the arrows go from column to column and say which, with no places within one');
      await key('Space');
      ok(await until(async () => (await api(MO, 'GET', 'ideas')).ideas.find(i => i.title === 'Dark mode for reports').horizon === 'now' && P.$('#id-board .id-col[data-col=now] .drag-handle'), 'the idea in Now') && await until(() => col() === 'now' && w.document.activeElement === grip(), 'focus on its grip'), 'after the drop, focus is on the idea\'s grip in its new column');
      E.getBoundingClientRect = box0; P.$('#id-view [data-v=list]').click(); await settle()}
    {const id = (await api(MO, 'GET', 'ideas')).ideas.find(i => i.title === 'Dark mode for reports').id;
      P.$(`[data-more="${id}"]`).click(); await settle(); P.$(`[data-del="${id}"]`).click(); await settle(); await asks(P, 'id-del', 'Delete idea'); await cancel(P);
      const tmp = await api(MO, 'POST', 'ideas', {title: 'Short-lived'}); await live(() => P.$(`[data-more="${tmp.id}"]`), 'the new idea');
      {const x = await api(MO, 'POST', 'plans', {name: 'Gone soon', data: {title: 'Gone soon', items: [{id: 'o', type: 'obj', name: 'Goal'}, {id: 'f', type: 'feat', parent: 'o', name: 'Index'}]}}); await P.refresh();
        P.$(`[data-promote="${tmp.id}"]`).click(); await settle(); await P.pick(P.$('#id-pr-plan'), x.id); await until(() => !P.$('#id-pr-ok').disabled, 'its features');
        await planGoes(P, 'id-pr-plan', () => archive(MO, x.id), '#id-pr-ok', 'Promoting an idea'); await cancel(P); await api(MO, 'DELETE', 'plans/' + x.id)}
      P.$(`[data-more="${tmp.id}"]`).click(); await settle(); P.$(`[data-del="${tmp.id}"]`).click(); await settle(); P.$('#id-del-ok').click(); await until(() => !P.$(`[data-more="${tmp.id}"]`) && !P.$('#id-del-dlg'), 'the idea deleted'); await kept(P, 'Deleting an idea')}
    P.$('#hc-btn').click(); await until(() => P.$('#hc-new'), 'the Health check page');
    // #682: the page says what others see and that an admin's backup holds each person's answers; it no longer says anonymous.
    {const hero = P.$('#hc-hero-h').parentElement.querySelector('p').textContent;
      ok(!/anonymous/i.test(hero) && hero.endsWith('An admin\'s backup of the team data does hold each person\'s answers.'), 'the Health check says an admin\'s backup holds each person\'s answers')}
    P.$('#hc-new').click(); await settle(); P.$('#hc-go').click();
    ok(await until(() => !P.$('#hc-start') && P.$('#hc-open'), 'the open round'), 'Start round opens a dialog; starting closes it and shows the open round');
    ok(P.$('#hc-who')?.textContent.endsWith('an admin\'s backup holds your answer with your name.'), 'where you answer, it says an admin\'s backup holds your answer with your name');
    {await api(MO, 'PUT', `pulse/${(await api(MO, 'GET', 'pulse')).open.id}/answer`, {scores: (await api(MO, 'GET', 'pulse')).open.questions.map(() => 3)});
      // (by_name is who started the round, Mo here; no answer comes with a name.)
      const seen = [await api(PAT, 'GET', 'pulse'), await api(SAM, 'GET', 'pulse')];
      ok(seen.every(r => r.open.mine === null && !JSON.stringify(r).includes(MO) && !('person' in r.open)) && !(await api(PAT, 'GET', 'export')).team_data,
        'the PM and a teammate receive no one\'s answer or sign-in, and only an admin\'s backup holds them')}
    // #679: the form follows your answer: one sent elsewhere shows up, and another person never gets the last one's
    {const form = () => P.$$('#hc-open .hc-q').map(q => q.querySelector('[data-score][aria-pressed=true]')?.dataset.score ?? '').join('');
      ok(await live(() => form() === '33333', 'Mo\'s answer on the page'), 'an answer sent from another tab shows in the form');
      await P.as(SAM); P.$('#hc-btn').click(); await until(() => P.$('#hc-open'), 'the round as Sam');
      ok(form() === '' && P.$('#hc-send').textContent === 'Send answer' && P.$('#hc-send').disabled, 'after switching person, the form is empty for someone who hasn\'t answered');
      P.$('#hc-open [data-score="5"]').click(); await settle();
      await P.as(MO); P.$('#hc-btn').click(); await until(() => P.$('#hc-open'), 'the round as Mo');
      ok(form() === '33333', 'switching back shows your own answer, not what the other person had picked')}
    // #680: Close round asks first, saying how many of the team answered and that under 3 no averages show; a closed
    // round says why it has none, and reopens from the trend's table (Mo started it); the PM deletes a closed round.
    {const l = await api(MO, 'GET', 'pulse'), rid = l.open.id, scores = l.open.questions.map(() => 4);
      await api(MO, 'PUT', `pulse/${rid}/answer`, {scores}); await api(SAM, 'PUT', `pulse/${rid}/answer`, {scores});
      await live(() => P.$('#hc-count')?.textContent === `2 of ${l.team_size} answered`, 'the count of two');
      ok(l.team_size === 4, 'the open round counts answers out of the team: ' + P.$('#hc-count').textContent);
      P.$('#hc-close').click(); await settle();
      ok(P.$('#hc-close-h')?.textContent === `Close ${l.open.name}?` && P.$('#hc-close-dlg p').textContent.startsWith('2 of 4 answered. Averages show only once at least 3 people answered, so this round will show none.')
        && (await api(MO, 'GET', 'pulse')).open?.id === rid, 'Close round asks first, saying 2 of 4 answered is too few for averages');
      P.$$('#hc-close-dlg button').find(b => b.textContent === 'Cancel').click(); await settle();
      ok(!P.$('#hc-close-dlg') && P.$('#hc-open') && (await api(MO, 'GET', 'pulse')).open?.id === rid, 'Cancel leaves the round open');
      P.$('#hc-close').click(); await settle(); P.$('#hc-close-ok').click(); await until(() => !P.$('#hc-close-dlg') && !P.$('#hc-open') && P.$('#hc-few'), 'the round closed');
      ok(P.$('#hc-few').textContent === 'A round answered by fewer than 3 people shows no averages: with so few, they would give people\'s scores away.' && !(await api(MO, 'GET', 'pulse')).open,
        'a round closed with 2 answers says why the trend has no averages for it');
      P.$('[data-hc-as=table]').click(); await settle();
      ok(P.$(`#hc-table tr[data-round="${rid}"] td[data-l=Answers]`)?.textContent === '2, too few for averages', 'the table says the answers were too few');
      P.$(`#hc-table tr[data-round="${rid}"] [aria-label^="Actions for"]`).click(); await settle();
      ok(P.$(`[data-reopen="${rid}"]`) && !P.$(`[data-delround="${rid}"]`), 'who started a round may reopen it, and only a manager may delete it');
      // #815: the ⋯ sits at the round's name, in the pinned Round column, not in a last column past every question;
      // it opens Reopen for who started the round, Reopen and Delete for the PM, and isn't there for another member.
      ok(P.$(`#hc-table tr[data-round="${rid}"] th.cap-who [aria-label="Actions for ${l.open.name}"]`) && !P.$('#hc-table td [aria-label^="Actions for"]') && P.$$('#hc-table thead th').length === 2 + l.open.questions.length
        && P.$(`[data-reopen="${rid}"]`).textContent === 'Reopen round', 'a closed round\'s ⋯ is beside its name in the pinned Round column, and the table has no Actions column to scroll to');
      {const S = await page(SAM, html), W = await page(PAT, html);
        for (const X of [S, W]) { X.$('#hc-btn').click(); await until(() => X.$('#hc-new'), 'the Health check'); X.$('[data-hc-as=table]').click(); await settle() }
        W.$(`#hc-table tr[data-round="${rid}"] th.cap-who [aria-label^="Actions for"]`).click(); await settle();
        ok(S.$(`#hc-table tr[data-round="${rid}"] th.cap-who`) && !S.$('#hc-table [aria-label^="Actions for"]') && W.$(`[data-reopen="${rid}"]`)?.textContent === 'Reopen round' && W.$(`[data-delround="${rid}"]`)?.textContent === 'Delete round…',
          'from there the PM gets Reopen round and Delete round…, and a member who didn\'t start the round gets no ⋯');
        S.close(); W.close()}
      P.$(`[data-reopen="${rid}"]`).click(); await until(() => P.$('#hc-open'), 'the round open again');
      ok((await api(MO, 'GET', 'pulse')).open?.answers === 2, 'Reopen round opens it again with its answers');
      await api(MO, 'POST', `pulse/${rid}/close`, {});
      const W = await page(PAT, html);
      W.$('#hc-btn').click(); await until(() => W.$('#hc-new'), 'Pat\'s Health check');
      // #681: a question already on the list is refused under its field
      {const had = (await api(PAT, 'GET', 'pulse')).questions, last = () => W.$(`#hc-qs-dlg [data-q="${had.length}"]`);
        W.$('#hc-qs').click(); await settle(); W.$('#hc-add-q').click(); await settle(); W.typeTo(last(), had[0].toUpperCase()); W.$('#hc-qs-ok').click(); await settle();
        ok(last()?.getAttribute('aria-invalid') === 'true' && W.$('#hc-q-err').textContent === 'That question is already on the list.' && (await api(PAT, 'GET', 'pulse')).questions.length === had.length, 'the Questions editor refuses the same question twice');
        W.$$('#hc-qs-dlg button').find(b => b.textContent === 'Cancel').click(); await settle()}
      W.$('[data-hc-as=table]').click(); await settle();
      W.$(`#hc-table tr[data-round="${rid}"] [aria-label^="Actions for"]`).click(); await settle(); W.$(`[data-delround="${rid}"]`).click(); await settle();
      ok(W.$('#hc-del-h')?.textContent === `Delete ${l.open.name}?` && W.$('#hc-del-dlg p').textContent === 'Its answers go with it, and it leaves the trend. This can\'t be undone.', 'the PM deletes a closed round after a question');
      W.$$('#hc-del-dlg button').find(b => b.textContent === 'Cancel').click(); await settle();
      ok((await api(PAT, 'GET', 'pulse')).rounds.some(r => r.id === rid), 'Cancel keeps the closed round');
      W.$(`#hc-table tr[data-round="${rid}"] [aria-label^="Actions for"]`).click(); await settle(); W.$(`[data-delround="${rid}"]`).click(); await settle(); W.$('#hc-del-ok').click();
      await until(() => !W.$('#hc-del-dlg') && !W.$(`#hc-table tr[data-round="${rid}"]`), 'the round deleted');
      ok(!(await api(PAT, 'GET', 'pulse')).rounds.some(r => r.id === rid), 'Delete round removes it from the trend'); await kept(W, 'Deleting a round');
      W.close()}
    // #985: moved to another team, or off yours, its list goes. And a blocker isn't raised into a plan whose unsaved
    // edits here turn out to conflict with a save made since.
    {const R = await page(SAM, html), pl = await api(MO, 'POST', 'plans', {name: 'Clash', data: {title: 'Clash', items: [{id: 'o1', type: 'obj', name: 'Goal'}]}}), day = (await api(SAM, 'GET', 'standups')).day;
      const join = team_id => api('ada@demo.example', 'PATCH', `people/${ids[SAM]}`, {team_id}), team = (await api(SAM, 'GET', 'me')).team.id;
      await api(SAM, 'PUT', 'standups/' + day, {today: 'Test', blockers: [{text: 'Waiting on access'}]});
      await R.refresh(); await until(() => R.$(`#plans [data-plan="${pl.id}"]`), 'the plan in the list'); R.$(`#plans [data-plan="${pl.id}"]`).click(); await until(() => R.$('#ttl')?.value === 'Clash', 'the plan'); await saved();
      const send = R.w.fetch; R.w.fetch = (u, o) => o?.method === 'PUT' ? Promise.reject(new Error('no network')) : send(u, o);
      R.typeTo(R.$('#ttl'), 'Mine'); R.$('#ttl').blur(); await settle(); await api(MO, 'PUT', 'plans/' + pl.id, {base_rev: pl.rev, data: {...pl.data, title: 'Theirs'}});
      R.$('#su-btn').click(); await until(() => R.$('[data-blocker-more]'), 'Sam\'s blocker'); R.$('[data-blocker-more]').click(); await settle(); R.$('[data-raise]').click(); await settle();
      {const x = await api(MO, 'POST', 'plans', {name: 'Gone soon', data: {title: 'Gone soon', items: []}}); await R.refresh(); await R.pick(R.$('#su-raise-plan'), x.id);
        await planGoes(R, 'su-raise-plan', () => api(MO, 'PUT', `plans/${x.id}/access`, {restricted: true, grants: []}), '#su-raise-ok', 'Raising a blocker'); await archive(MO, x.id); await api(MO, 'DELETE', 'plans/' + x.id)}
      await R.pick(R.$('#su-raise-plan'), pl.id); R.w.fetch = send; R.$('#su-raise-ok').click(); await until(() => R.$('#cf-load'), 'the conflict'); await until(() => !R.$('#su-raise-ok')?.disabled, 'the answer');
      ok(R.$('#toast')?.textContent.startsWith('That plan has a save conflict here') && !(await api(MO, 'GET', 'plans/' + pl.id)).data.raid?.length, 'a blocker waits for the save conflict to be settled, rather than changing the saved plan under it (#985)');
      R.$('#cf-load').click(); await until(() => !R.$('#cfd'), 'the conflict settled'); await settle();
      // A new role on the same team leaves what is being typed or picked alone; a save says so before the list is back.
      const be = role => api('ada@demo.example', 'PATCH', `people/${ids[SAM]}`, {role}), held = [], hold = re => {R.w.fetch = (u, o) => (o?.method ?? 'GET') === 'GET' && re.test(String(u)) ? new Promise(r => held.push(() => r(send(u, o)))) : send(u, o)};
      const free = async () => {R.w.fetch = send; for (const f of held.splice(0)) f(); await settle()}, typed = () => R.$('#su-t')?.value, picked = () => R.$('#hc-open [data-score="4"]')?.getAttribute('aria-pressed');
      await api(SAM, 'DELETE', 'standups/' + day); const longName = 'Mood after ' + 'the long week and '.repeat(5) + '9'; await api(MO, 'POST', 'pulse', {name: longName, team_id: team});
      R.$('#su-btn').click(); await until(() => R.$('#su-save')?.textContent === 'Check in', 'an empty check-in'); R.typeTo(R.$('#su-t'), 'Half a thought');
      await be('pm'); await R.refresh(); await until(() => R.$('#su-team-hist') && !R.$('#standup [role=status]'), 'the day'); await settle();
      ok(typed() === 'Half a thought', 'made a PM while typing a check-in, you keep the words (#985)');
      await join(null); await R.refresh(); await until(() => R.$('#su-team-name')?.textContent === 'No team' && R.$('#su-t'), 'No team\'s day');
      ok(typed() === 'Half a thought' && !R.$('#su-entries [data-entry]') && /^Your team or role changed/.test(R.$('#toast')?.textContent), 'taken off the team, its check-ins go and the page says why, but not what you were typing (#985)');
      await join(team); await R.refresh(); await until(() => R.$('#su-team-name')?.textContent === 'Data platform' && R.$('#su-save'), 'the team\'s day');
      hold(/^\/api\/standups/); R.$('#su-save').click();
      ok(await until(() => R.$('#toast')?.textContent === 'Check-in saved.' && !R.$('#su-save').disabled, 'the save').then(() => typed() === 'Half a thought', () => false), 'a saved check-in says so while the list is still loading (#985)');
      await free(); await until(() => R.$('#su-save')?.textContent === 'Save', 'the saved check-in'); ok(typed() === 'Half a thought', 'and shows as saved once it is in');
      R.$('#hc-btn').click(); await until(() => R.$('#hc-open [data-score="4"]'), 'the round'); R.$('#hc-open [data-score="4"]').click(); await settle();
      await be('member'); await R.refresh(); await settle();
      ok(picked() === 'true', 'and picked scores stay through a new role (#985)');
      // A reply that was on its way when the team changed is for the old team: dropped.
      const late = async (btn, re, gone) => {await join(team); await R.refresh(); R.$(btn).click(); await settle(); hold(re); await R.refresh(); await until(() => held.length, 'a request on its way');
        const old = held.splice(0); R.w.fetch = send; await join(null); await R.refresh(); await until(() => R.$('.rail') && gone(), 'the old list gone'); for (const f of old) f(); await settle(); await settle(); return gone()};
      ok(await late('#id-btn', /^\/api\/ideas/, () => R.$('#ideas') && !R.$('#ideas').textContent.includes('Dark mode for reports')) && await late('#hc-btn', /^\/api\/pulse/, () => !!R.$('#hc-noteam') && !R.$('#hc-open')),
        'a late reply for the old team is dropped, on Ideas and Health check (#985)');
      await join(team); await R.refresh(); {const r = (await api(MO, 'GET', 'pulse')).open; await api(MO, 'POST', `pulse/${r.id}/close`, {});
        await live(() => R.$('#hc-chart'), 'the trend'); ok(R.$$('#hc-chart text').some(t => t.dataset.tip === longName && t.textContent.includes('…')), 'a round\'s name cut to fit under its bar is whole in its tooltip (#1014)'); await api(PAT, 'DELETE', 'pulse/' + r.id)}
      R.$('#id-btn').click(); await until(() => R.$('#id-list')?.textContent.includes('Dark mode for reports'), 'the team\'s idea');
      await join(null); await R.refresh();
      ok(await live(() => R.$('#ideas') && !R.$('#id-list')?.textContent.includes('Dark mode for reports'), 'the old team\'s idea to go').then(() => true, () => false), 'taken off a team, its ideas leave the page (#985)');
      await join(team); await R.refresh(); R.$('#hc-btn').click(); await until(() => R.$('#hc-new'), 'the Health check'); await join(null); await R.refresh();
      ok(await until(() => R.$('#hc-noteam'), 'no health check').then(() => true, () => false), 'and so does its health check (#985)');
      await join(team); await api(SAM, 'DELETE', 'standups/' + day); await api(MO, 'PATCH', 'plans/' + pl.id, {archived: true}); await api(MO, 'DELETE', 'plans/' + pl.id); R.close()}
    // #936: a team page that can't load says so and offers Try again, instead of its loading placeholder for good
    {const X = await page(PAT, html), pages = [['hc', '#health'], ['id', '#ideas'], ['pk', '#poker'], ['rt', '#retro'], ['pio', '#pio'], ['db', '#dash']], bad = [];
      fake = u => /^\/api\/(pulse|ideas|poker|retros|objectives|dashboard)(\?|$)/.test(String(u)) ? Promise.reject(new Error('no network')) : undefined;
      await X.reload(); // the lists loaded for the sidebar's badges go
      for (const [k, main] of pages) {X.$(`#${k}-btn`).click(); await until(() => X.$(`#${k}-err`), 'the failed load of ' + main); if (!/^Couldn't load .+: ./.test(X.$(`#${k}-err p`).textContent) || X.$(main + ' .skel')) bad.push(k)}
      fake = null;
      for (const [k, main] of pages) {X.$(`#${k}-btn`).click(); await settle(); X.$(`#${k}-retry`)?.click(); await until(() => X.$(main) && !X.$(`#${k}-err`) && !X.$(main + ' .skel'), main + ' after Try again')}
      ok(!bad.length, 'Health check, Ideas, Scrum poker, Retrospectives, Objectives and the Dashboard say when they can\'t load, and Try again loads them: ' + bad.join()); X.close()}
    await api('ada@demo.example', 'PATCH', 'modules/health', {on: false}); P.close()}

  // #631: on a plan you can only view, nothing offers a change the server would refuse
  {const items = [{id: 'o1', type: 'obj', name: 'Goal'}, {id: 'f1', type: 'feat', parent: 'o1', name: 'Work'}, {id: 't1', type: 'task', parent: 'f1', name: 'Build', startBy: '2027-03-01', due: '2027-03-05'}, {id: 't2', type: 'task', parent: 'f1', name: 'Ship', startBy: '2027-03-08', due: '2027-03-09', deps: [{id: 't1'}]}, {id: 'm1', type: 'ms', name: 'Beta', due: '2027-03-09'}];
    const pl = await api(MO, 'POST', 'plans', {name: 'Look only', data: {title: 'Look only', items}}), at = 'plans/' + pl.id;
    for (const note of ['One', 'Two']) await api(MO, 'POST', at + '/versions', {note, base_rev: (await api(MO, 'GET', at)).rev});
    await api(MO, 'PUT', at + '/access', {restricted: true, grants: [{person: ids[SAM], level: 'view'}]});
    const V = await page(SAM, html), say = () => V.$('#toast')?.textContent ?? '', key = (el, k, o = {}) => el.dispatchEvent(new V.w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...o}));
    V.$(`#plans [data-plan="${pl.id}"]`).click(); await until(() => V.$('#ro-badge') && V.$('#grid .lr[data-id="f1"]'), 'the viewer\'s map');
    ok(!V.$('#grid .lra') && !V.$('#grid .grip') && V.$('#views[data-ro] #grid .b[data-id="t1"]') && !/Drag to/.test(V.$('#grid .mk').dataset.tip), 'a viewer\'s map has no add buttons, no reorder grips and nothing that says to drag it');
    {const l = V.$('#grid .lnh'); ok(l && V.w.getComputedStyle(l).display !== 'none' && /^1\.1\.1 → 1\.1\.2: Finish to start/.test(l.textContent) && !/nudge/.test(l.textContent), 'a dependency line tells a viewer what it connects, and doesn\'t say to drag it: ' + l?.textContent)}
    V.$('#srch-box').click(); await until(() => V.$('#qf .qf-q'), 'Search');
    const find = async q => {V.typeTo(V.$('#qf .qf-q'), q); await settle(); return V.$('#qf-list').textContent}, acts = await find('> go to grid') + await find('> new');
    ok(/Go to Grid/.test(acts) && !/New task|New decision|New risk/.test(acts), 'Search offers a viewer no New commands');
    await find('look only'); ok(/, View only|Open now, View only/.test(V.$('#qf-list [data-g=pl] [role=option]')?.getAttribute('aria-label')), 'a plan you can only view is found by name, and marked (#1090)');
    key(V.$('#qf .qf-q'), 'Escape'); await settle();
    V.$('[data-view=grid]').click(); await until(() => V.$('#gridv td[data-k=name]'), 'the viewer\'s Grid');
    ok(!V.$('#gridv [data-add]') && !V.$('#gridv [data-gadd]') && /Beta/.test(V.$('#gridv').textContent), 'a viewer\'s Grid has no Add rows or links');
    V.$('#gridv [data-open="t1"]').dispatchEvent(new V.w.MouseEvent('click', {bubbles: true, cancelable: true, ctrlKey: true})); await until(() => V.$('#f-name'), 'the item\'s editor');
    key(V.d.body, 'Delete'); await settle();
    ok(!V.$('#del-dlg') && /^You can only view this plan/.test(say()), 'Delete tells a viewer they can only view the plan, without asking to confirm first');
    // #627: a viewer may watch and comment; every field of the item stays off
    V.$('[data-sec=comments]').open = true; await until(() => V.$('#watch-item') && V.$('[data-comment-add="t1"]'), 'the comments section');
    V.$('#watch-item').click(); V.typeTo(V.$('[data-comment-add="t1"]'), 'Looks right to me'); await settle(); V.$('.icm-add [data-act=comment]').click();
    await until(() => V.$('[data-icm=t1] [data-comment]') && V.$('#watch-item').getAttribute('aria-pressed') === 'true', 'the comment and the watch');
    const th = (await api(MO, 'GET', at + '/items/t1/comments')).comments;
    ok(!V.$('#watch-item').matches(':disabled') && !V.$('[data-comment-add="t1"]').matches(':disabled') && th.length === 1 && th[0].by_name === 'Sam Member' && ['#f-name', '#f-status', '#f-notes', '.acts [data-act=up]'].every(s => V.$('#dr ' + s).matches(':disabled')), 'a viewer watches an item and comments on it, with every field still read-only');
    V.$('[data-view=board]').click(); await until(() => V.$('#kanv [data-colm]'), 'the viewer\'s Board'); const col = V.$('#kanv [data-colm]').dataset.colm;
    V.$('#kanv [data-colm]').click(); await settle(); V.$(`#kn-cm-${col} [data-act=settings]`).click(); await until(() => V.$('#kn-dlg'), 'Column settings');
    ok(!V.$('#kn-dlg-save') && ['#kn-dlg-name', '#kn-dlg-cat', '#kn-dlg-wip', '.sw2'].every(s => V.$('#kn-dlg ' + s).matches(':disabled')), 'a viewer reads Column settings: every field is off and there is no Save');
    key(V.$('#kn-dlg'), 'Escape'); await settle();
    V.$('#hist-btn').click(); await until(() => V.$('#hp [data-ht="versions"]'), 'History'); V.$('#hp [data-ht="versions"]').click(); await until(() => V.$('#hp [data-cmp]'), 'the versions');
    ok(!V.$('#ver-btn') && !V.$('#hp [data-restore]') && V.$('#hp [data-vdl]'), 'History offers a viewer Download and Compare, not Save version or Restore');
    V.close();
    // the same Grid link for an editor when the plan's structure is locked: the lock's message, not "Added"
    await api(MO, 'PUT', at + '/access', {restricted: true, grants: [{person: ids[SAM], level: 'edit'}]}); await api(MO, 'PUT', at + '/locks', {locks: ['structure']});
    const E = await page(SAM, html);
    E.$(`#plans [data-plan="${pl.id}"]`).click(); await until(() => E.$('#grid .lr[data-id="f1"]'), 'the plan'); E.$('[data-view=grid]').click(); await until(() => E.$('#gridv [data-gadd="ms"]'), 'the Add milestone link');
    E.$('#gridv [data-gadd="ms"]').click(); await settle();
    ok(!/^Added/.test(E.$('#toast')?.textContent ?? '') && / locked on this plan/.test(E.$('#toast')?.textContent ?? ''), 'an Add the Structure lock refuses says the lock, not that the item was added: ' + E.$('#toast')?.textContent);
    E.close()}

  // per-plan access (#375): a viewer gets the plan read-only; someone not granted it doesn't see it
  {const pl = await api(MO, 'POST', 'plans', {name: 'Locked plan'});
    await api(MO, 'PUT', `plans/${pl.id}/access`, {restricted: true, grants: [{person: ids[SAM], level: 'view'}]});
    const V = await page(SAM, html), N = await page(NIA, html);
    V.$(`#plans [data-plan="${pl.id}"]`).click(); await until(() => V.$('#ro-badge'), 'the View only badge');
    ok(V.$('#ro-badge') && !V.$('#add-btn') && !V.$('#undo') && V.$('#ttl').readOnly, 'a viewer sees View only, with no Add or Undo and a read-only plan name');
    {const r = V.$('#grid .lr[data-id]'); r.focus(); r.dispatchEvent(new V.w.KeyboardEvent('keydown', {key: 'Delete', bubbles: true, cancelable: true})); await settle();
      ok(!V.$('#del-h') && /only view this plan/.test(V.$('#toast').textContent), 'Delete on a row tells a viewer they can only view, without asking first (#610)')}
    // The Backlog's panel (#743) shows a viewer the task, with nothing to press that would do nothing.
    V.$('[data-view=backlog]').click(); await settle(); V.$('#bkv .bk-name').click(); await settle();
    ok(V.$('.bk-dock #f-name') && V.$('.bk-dock #f-name').matches(':disabled') && !V.$('[data-act=assign-me]') && !V.$('#bkv .drag-handle'), 'a viewer reads a task in the Backlog\'s panel, its fields off');
    // The item's page (#754): the same, and its links still open.
    V.$('#ed-page').click(); await settle();
    ok(V.$('#itp-h').textContent && !V.$('#itemp #f-name') && ['#f-status', '#f-notes', '#f-owner', '#f-pick'].every(s => !V.$(s) || V.$(s).matches(':disabled')) && !V.$('#itp-more-btn') && !V.$('#itp-assign') && V.$('#itp-activity') && !V.$('#itp-activity').matches(':disabled'), 'a viewer reads the item\'s page with nothing to edit; its sections still open and close');
    {const b = V.$('#itp-b-map .b'); b.dispatchEvent(new V.w.MouseEvent('pointerover', {bubbles: true})); await settle();
      ok(!V.$('#itp-b-map .lkh') && !V.$('#itp-b-map .board.move'), 'and no handles to draw links on its map')}
    V.$('#itp-panel').click(); await settle();
    V.$('.bk-dock [data-act=close]').click(); await settle();
    ok(!N.$(`#plans [data-plan="${pl.id}"]`), 'a restricted plan is left out of the sidebar of someone not granted it');
    // #692: taken off the list, the viewer's page leaves the plan at its next check and says why
    await api(MO, 'PUT', `plans/${pl.id}/access`, {restricted: true, grants: []});
    const lost = () => /^Locked plan was deleted, or you no longer have access to it/.test(V.$('#toast')?.textContent ?? '');
    await V.refresh(); await until(lost, 'the page to leave a plan it lost access to');
    ok(lost() && !V.$(`#plans [data-plan="${pl.id}"]`) && !V.$('#ro-badge') && V.$('#plans .rli:is(.on,.cur)'), 'losing access to the open plan leaves it for another and says why');
    V.close(); N.close()}

  // field locks (#626): a refused change goes back on screen, and the next edit to a field that isn't locked saves
  {const items = [{id: 'o1', type: 'obj', name: 'Goal'}, {id: 'f1', type: 'feat', parent: 'o1', name: 'Work'}, {id: 't1', type: 'task', parent: 'f1', name: 'Build', owner: 'Jo'}, {id: 't2', type: 'task', parent: 'f1', name: 'Guide', owner: 'Jo'}];
    const pl = await api(MO, 'POST', 'plans', {name: 'Owner locked', data: {title: 'Owner locked', items}});
    await api(MO, 'PUT', `plans/${pl.id}/access`, {restricted: true, grants: [{person: ids[SAM], level: 'edit'}]});
    await api(MO, 'PUT', `plans/${pl.id}/locks`, {locks: ['owner']});
    const E = await page(SAM, html), cell = (c, k) => E.$$(`#gridv td[data-k=${k}]`).find(t => t.parentNode.querySelector('.gcd')?.textContent === c);
    const typeIn = async (td, v) => {td.dispatchEvent(new E.w.MouseEvent('dblclick', {bubbles: true})); await settle(); const inp = td.querySelector('input'); Object.getOwnPropertyDescriptor(E.w.HTMLInputElement.prototype, 'value').set.call(inp, v); inp.dispatchEvent(new E.w.Event('input', {bubbles: true})); await settle(); inp.dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await settle()};
    E.$(`#plans [data-plan="${pl.id}"]`).click(); await settle(); E.$('[data-view=grid]').click(); await until(() => cell('1.1.1', 'owner'), 'the Grid');
    await typeIn(cell('1.1.1', 'owner'), 'Zed');
    ok(/Owner is locked on this plan/.test(E.$('#toast').textContent) && cell('1.1.1', 'owner').textContent === 'Jo', 'a change a lock refuses is said and put back on screen');
    await typeIn(cell('1.1.2', 'name'), 'Guide v2'); await saved();
    const P = (await api(MO, 'GET', 'plans/' + pl.id)).data, it = id => P.items.find(i => i.id === id);
    ok(cell('1.1.2', 'name').textContent.includes('Guide v2') && it('t2').name === 'Guide v2' && it('t1').owner === 'Jo', 'the next edit, to a field that isn\'t locked, shows and saves');
    E.close()}

  // #689: the Grid's Owner cell offers the people, and a person's name typed there makes the task theirs, as the item editor does
  {const items = [{id: 'o1', type: 'obj', name: 'Goal'}, {id: 'f1', type: 'feat', parent: 'o1', name: 'Work'}, {id: 't1', type: 'task', parent: 'f1', name: 'Build', owner: 'Jo'}, {id: 't2', type: 'task', parent: 'f1', name: 'Guide', owner: 'Jo'}];
    const pl = await api(MO, 'POST', 'plans', {name: 'Grid owners', data: {title: 'Grid owners', items}});
    const E = await page(MO, html), cell = (c, k) => E.$$(`#gridv td[data-k=${k}]`).find(t => t.parentNode.querySelector('.gcd')?.textContent === c);
    const typeIn = async (td, v) => {td.dispatchEvent(new E.w.MouseEvent('dblclick', {bubbles: true})); await settle(); const inp = td.querySelector('input'); Object.getOwnPropertyDescriptor(E.w.HTMLInputElement.prototype, 'value').set.call(inp, v); inp.dispatchEvent(new E.w.Event('input', {bubbles: true})); await settle(); inp.dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await settle()};
    E.$(`#plans [data-plan="${pl.id}"]`).click(); await settle(); E.$('[data-view=grid]').click(); await until(() => cell('1.1.1', 'owner'), 'the Grid');
    cell('1.1.1', 'owner').dispatchEvent(new E.w.MouseEvent('dblclick', {bubbles: true})); await settle();
    {const inp = cell('1.1.1', 'owner').querySelector('input'); inp?.click(); await settle();
      ok([...E.d.querySelectorAll('.sug-m [role=option]')].some(o => o.textContent.startsWith('Sam Member')), 'the Grid\'s Owner cell offers the people to pick from');
      inp?.dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await settle()}
    await typeIn(cell('1.1.1', 'owner'), 'Sam Member'); await typeIn(cell('1.1.2', 'owner'), 'Zed'); await saved();
    const P = (await api(MO, 'GET', 'plans/' + pl.id)).data, it = id => P.items.find(i => i.id === id);
    ok(it('t1').owner === 'Sam Member' && it('t1').ownerId === ids[SAM] && it('t2').owner === 'Zed' && it('t2').ownerId === undefined, 'a person\'s name typed in the Grid links the task to them; other text stays text: ' + JSON.stringify([it('t1').ownerId, it('t2').ownerId]));
    ok((await api(SAM, 'GET', 'inbox')).entries.some(e => e.kind === 'assign' && e.plan.id === pl.id && e.items.some(i => i.id === 't1')), 'the person typed in the Grid\'s Owner cell gets the assignment in their Inbox');
    // #825: the selection bar's Owner box does the same, for a task that was another person's too
    for (const c of ['1.1.1', '1.1.2']) cell(c, 'owner').parentNode.querySelector('td.rn').dispatchEvent(new E.w.MouseEvent('click', {bubbles: true, cancelable: true, shiftKey: true}));
    await settle(); E.$('#bulk-ow-btn').click(); await settle();
    E.$('#bulk-ow-in').focus(); E.$('#bulk-ow-in').click(); await settle();
    const offers = [...E.d.querySelectorAll('.sug-m [role=option]')].some(o => o.textContent.startsWith('Pat Manager'));
    E.typeTo(E.$('#bulk-ow-in'), 'Pat Manager'); await settle(); E.$('#bulk-ow-go').click(); await saved();
    const P2 = (await api(MO, 'GET', 'plans/' + pl.id)).data.items.filter(i => i.type === 'task');
    ok(offers && P2.length === 2 && P2.every(i => i.owner === 'Pat Manager' && i.ownerId === ids[PAT]), 'the selection bar\'s Owner box offers the people and links every selected task to the one typed (#825): ' + JSON.stringify(P2.map(i => i.ownerId)));
    E.close()}

  // #848: a sprint the team's Calendar doesn't have (deleted there) is marked in the Backlog and the Board's Sprint picker
  {const team = (await api(MO, 'GET', 'people')).find(p => p.id === ids[MO]).team_id, real = (await api(MO, 'GET', 'sprints')).sprints.at(-1).name;
    const items = [{id: 'o1', type: 'obj', name: 'Goal'}, {id: 'f1', type: 'feat', parent: 'o1', name: 'Work'}, {id: 't1', type: 'task', parent: 'f1', name: 'Build', sprint: 'Gone 7'}, {id: 't2', type: 'task', parent: 'f1', name: 'Guide', sprint: real}];
    const pl = await api(MO, 'POST', 'plans', {name: 'Sprint marks', data: {title: 'Sprint marks', items}});
    await api(PAT, 'PATCH', 'plans/' + pl.id, {team});
    const E = await page(MO, html), sec = s => E.$$('#bkv .bk-sec').find(x => x.dataset.sprint === s)?.querySelector('.bk-st')?.textContent;
    E.$(`#plans [data-plan="${pl.id}"]`).click(); await settle(); E.$('[data-view=backlog]').click(); await until(() => sec('Gone 7'), 'the Backlog'); await settle();
    ok(sec('Gone 7') === 'Gone 7 (not on the Calendar)' && !/not on the Calendar/.test(sec(real)), 'the Backlog marks a sprint the Calendar no longer has, and only that one (#848): ' + sec(real));
    E.$('[data-view=board]').click(); await settle(); E.$('#kn-sprint').click(); await settle();
    const opt = v => [...E.d.querySelectorAll('.sel-m [role=option]')].find(o => o.dataset.v === v)?.textContent;
    ok(opt('Gone 7') === 'Gone 7 (not on the Calendar)' && opt(real) && !/not on the Calendar/.test(opt(real)), 'so does the Board\'s Sprint picker');
    E.close()}

  // field locks (#629): a Board move or Gantt drag a lock refuses says the lock's message, never that it moved
  {const items = [{id: 'o1', type: 'obj', name: 'Goal'}, {id: 'f1', type: 'feat', parent: 'o1', name: 'Work'}, {id: 't1', type: 'task', parent: 'f1', name: 'Wire validation', startBy: '2027-03-01', due: '2027-03-05', custom: {n1: 5}}, {id: 'f2', type: 'feat', parent: 'o1', name: 'Later'}];
    const pl = await api(MO, 'POST', 'plans', {name: 'Status locked', data: {title: 'Status locked', items, fields: [{id: 'n1', name: 'Reach', type: 'number'}], score: {model: 'custom', w: {n1: 2}}}});
    await api(MO, 'PUT', `plans/${pl.id}/access`, {restricted: true, grants: [{person: ids[SAM], level: 'edit'}]});
    await api(MO, 'PUT', `plans/${pl.id}/locks`, {locks: ['status', 'dates', 'structure']});
    const E = await page(SAM, html), card = () => E.$('#kanv .kn-card[data-id="t1"]'), say = () => E.$('#toast')?.textContent ?? '';
    E.$(`#plans [data-plan="${pl.id}"]`).click(); await settle(); E.$('[data-view=board]').click(); await until(card, 'the Board');
    // Shift+Right takes the same placeCard() as a drop on another column
    const col = card().dataset.col; card().focus(); card().dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true})); await settle();
    ok(/^Status is locked on this plan/.test(say()) && !/moved to/.test(say()) && card()?.dataset.col === col, 'a Board move the Status lock refuses says the lock, not that the card moved: ' + say());
    E.$('[data-view=gantt]').click(); const bar = () => E.$('#ganttv .tk[data-tdrag="t1"]'); await until(bar, 'the Gantt bar');
    E.ptr(bar(), 'pointerdown', {clientX: 300, clientY: 5}); E.ptr(E.w, 'pointermove', {clientX: 400, clientY: 5}); await settle(); E.ptr(E.w, 'pointerup', {clientX: 400, clientY: 5}); await settle();
    const P = (await api(MO, 'GET', 'plans/' + pl.id)).data.items.find(i => i.id === 't1');
    ok(/^Planned dates are locked on this plan/.test(say()) && !/target start/.test(say()) && P.startBy === '2027-03-01' && P.due === '2027-03-05', 'a Gantt drag the Planned dates lock refuses says the lock, not the new dates: ' + say());
    // #565: so does moving a feature's tasks from its Step in the Grid
    const cell = (c, k) => E.$$(`#gridv td[data-k=${k}]`).find(t => t.parentNode.querySelector('.gcd')?.textContent === c), open = async (c, k) => {cell(c, k).dispatchEvent(new E.w.MouseEvent('dblclick', {bubbles: true})); await settle()};
    E.$('[data-view=grid]').click(); await until(() => cell('1.1', 'step'), 'the Grid'); await open('1.1', 'step'); E.$('#gsp [data-shift="1"]').click(); await settle();
    ok(/^Planned dates are locked on this plan/.test(say()), 'moving a feature\'s Step the Planned dates lock refuses says the lock: ' + say()); E.d.activeElement.dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    const s0 = cell('1.1.1', 'score').textContent; await open('1.1.1', 'score'); E.commit(E.$('#gsp [data-src=n1]'), 'abc'); await settle();
    ok(s0 === '10' && say() === 'Reach takes a number.' && cell('1.1.1', 'score').textContent === s0, 'a Score input that isn\'t a number says so: ' + say() + ' ' + s0); E.d.activeElement.dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    cell('1.1.1', 'name').click(); await settle(); E.$('#gridv .gt').dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true})); await settle();
    ok(/locked on this plan/.test(say()) && !/^Moved/.test(say()) && cell('1.1.1', 'name').textContent.includes('Wire validation'), 'Alt+Down past a feature\'s end, refused by a lock, says the lock, not that it moved: ' + say());
    cell('1.1.1', 'due').click(); await settle(); {const e = new E.w.Event('paste', {bubbles: true, cancelable: true}); e.clipboardData = {getData: () => '2027-04-01'}; E.$('#gridv .gt').dispatchEvent(e); await settle()}
    ok(/^Planned dates are locked on this plan/.test(say()) && cell('1.1.1', 'due').textContent.startsWith('Mar 5'), 'a paste the lock refuses says the lock, not that it pasted: ' + say());
    E.close()}

  // field locks (#829): one ticked while an editor has the plan open is picked up by the page's next check; a change made
  // before that is put back when its save is refused, and what else was changed saves
  {const items = [{id: 'o1', type: 'obj', name: 'Goal'}, {id: 'f1', type: 'feat', parent: 'o1', name: 'Work'}, {id: 't1', type: 'task', parent: 'f1', name: 'Build', owner: 'Jo'}, {id: 't2', type: 'task', parent: 'f1', name: 'Guide', owner: 'Jo'}];
    const pl = await api(MO, 'POST', 'plans', {name: 'Locked later', data: {title: 'Locked later', items}}), lock = l => api(MO, 'PUT', `plans/${pl.id}/locks`, {locks: l});
    await api(MO, 'PUT', `plans/${pl.id}/access`, {restricted: true, grants: [{person: ids[SAM], level: 'edit'}]});
    const E = await page(SAM, html), say = () => E.$('#toast')?.textContent ?? '', cell = (c, k) => E.$$(`#gridv td[data-k=${k}]`).find(t => t.parentNode.querySelector('.gcd')?.textContent === c);
    const typeIn = async (td, v) => {td.dispatchEvent(new E.w.MouseEvent('dblclick', {bubbles: true})); await settle(); const inp = td.querySelector('input'); E.typeTo(inp, v); await settle(); inp.dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await settle()};
    const stored = async id => (await api(MO, 'GET', 'plans/' + pl.id)).data.items.find(i => i.id === id);
    E.$(`#plans [data-plan="${pl.id}"]`).click(); await settle(); E.$('[data-view=grid]').click(); await until(() => cell('1.1.1', 'owner'), 'the Grid'); await saved();
    await lock(['owner']);
    await typeIn(cell('1.1.2', 'name'), 'Guide v2'); await typeIn(cell('1.1.1', 'owner'), 'Zed');
    await until(() => /^Owner is locked on this plan.*put back/.test(say()), 'the refused change to be put back'); await saved();
    ok(cell('1.1.1', 'owner').textContent === 'Jo' && (await stored('t1')).owner === 'Jo' && (await stored('t2')).name === 'Guide v2' && !/Not saved/.test(E.$('#save')?.textContent ?? ''), 'a save refused for a lock just ticked puts that change back and saves the others');
    // Leaving for another plan right after: the edit kept saves first, and the message shows over the plan opened.
    await lock([]); await E.refresh(); await lock(['owner']);
    await typeIn(cell('1.1.2', 'name'), 'Guide v3'); await typeIn(cell('1.1.1', 'owner'), 'Zed');
    E.$$('#plans [data-plan]').find(b => b.dataset.plan !== pl.id).click(); await until(() => /^Locked later: /.test(say()), 'the message over the other plan');
    ok(/^Locked later: Owner is locked on this plan.*that change was put back\.$/.test(say()) && (await stored('t2')).name === 'Guide v3' && (await stored('t1')).owner === 'Jo', 'switching plans right after keeps what the lock allows, and says what went back: ' + say());
    // A manager's save and a lock together: one conflict dialog, and Keep mine saves the rest over theirs at once.
    E.$(`#plans [data-plan="${pl.id}"]`).click(); await settle(); E.$('[data-view=grid]').click(); await until(() => cell('1.1.1', 'owner'), 'the Grid again');
    await lock([]); await E.refresh(); await lock(['owner']);
    {const cur = await api(MO, 'GET', 'plans/' + pl.id); await api(MO, 'PUT', 'plans/' + pl.id, {base_rev: cur.rev, data: {...cur.data, items: cur.data.items.map(i => i.id === 'f1' ? {...i, notes: 'Theirs'} : i.id === 't2' ? {...i, owner: 'Al'} : i)}})}
    await typeIn(cell('1.1.2', 'name'), 'Guide v4'); await typeIn(cell('1.1.1', 'owner'), 'Zed');
    await until(() => E.$('#cf-keep'), 'the conflict dialog'); E.$('#cf-keep').click();
    await until(async () => (await stored('t2')).name === 'Guide v4', 'Keep mine to save'); await saved();
    ok(!E.$('#cfd') && (await stored('t1')).owner === 'Jo' && (await stored('t2')).owner === 'Al' && cell('1.1.1', 'owner').textContent === 'Jo' && cell('1.1.2', 'owner').textContent === 'Al',
      'a lock and a conflict together ask once; the locked field someone else changed too is theirs, and the rest is mine');
    // Duplicate right after: its own message, and what went back.
    await lock([]); await E.refresh(); await lock(['owner']); await typeIn(cell('1.1.2', 'name'), 'Guide v5'); await typeIn(cell('1.1.1', 'owner'), 'Zed');
    E.$('#more-btn').click(); await settle(); E.$('#more [data-m=dup]').click(); await until(() => /^Copied\./.test(say()), 'the copy'); await saved();
    ok(/^Copied\..*Locked later: Owner is locked.*put back\.$/.test(say()) && (await stored('t2')).name === 'Guide v5', 'Duplicate right after says both: ' + say());
    E.$(`#plans [data-plan="${pl.id}"]`).click(); await settle();
    await lock(['owner', 'status']); await E.refresh();
    E.$('[data-view=board]').click(); const card = () => E.$('#kanv .kn-card[data-id="t1"]'); await until(card, 'the Board'); const col = card().dataset.col;
    card().focus(); card().dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true})); await settle();
    ok(/^Status is locked on this plan/.test(say()) && !/put back|moved to/.test(say()) && card().dataset.col === col, 'a lock ticked while the plan is open is known after the next check, and the move is refused: ' + say());
    // A drag that a lock refuses says why, not that it was done.
    await lock(['links', 'dates']); await E.refresh(); E.$('[data-view=map]').click(); await settle();
    {const at = (t, type, x, y) => t.dispatchEvent(new E.w.PointerEvent(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y})), bar = i => E.$(`#grid .b[data-id="${i}"]`);
      const drag = async (el, x, y, x1, y1) => {at(el, 'pointerdown', x, y); at(E.w, 'pointermove', x + 9, y); await settle(); at(E.w, 'pointermove', x1, y1); await settle(); at(E.w, 'pointerup', x1, y1); await settle()};
      await drag(bar('t1'), 0, 0, 2000, 0);
      ok(/^Planned dates is locked|^Planned dates are locked/.test(say()) && !(await stored('t1')).earliest, 'dragging a bar with Planned dates locked says so: ' + say());
      const a = bar('t1'), z = bar('t2'), px = (e, k) => parseFloat(e.style[k]); at(a, 'pointerover', 0, 0); await settle();
      await drag(E.$('#grid .lkh[data-side=F]'), px(a, 'left') + px(a, 'width'), px(a, 'top') + 14, px(z, 'left') + 4, px(z, 'top') + 14);
      ok(/^Dependencies (is|are) locked/.test(say()) && !(await stored('t2')).deps?.length, 'and drawing a link with Dependencies locked does: ' + say())}
    E.close()}

  // #961: Keep mine on a plan that can't be saved to any more says so and lets go of it, so another plan opens.
  {const E = await page(SAM, html), say = () => E.$('#toast')?.textContent ?? '', open = () => E.$('#plans .rli.on[data-plan]')?.dataset.plan;
    const stuck = async (what, by, end, why) => {
      const pl = await api(MO, 'POST', 'plans', {name: what, data: {title: what, items: [{id: 'o1', type: 'obj', name: 'Goal'}]}}), at = 'plans/' + pl.id;
      await api(MO, 'PUT', at + '/access', {restricted: true, grants: [{person: ids[SAM], level: 'edit'}]});
      await E.refresh(); await until(() => E.$(`#plans [data-plan="${pl.id}"]`), 'the plan in the list'); E.$(`#plans [data-plan="${pl.id}"]`).click(); await until(() => open() === pl.id, 'the plan'); await saved();
      const p = await api(MO, 'GET', at); await api(by, 'PUT', at, {base_rev: p.rev, data: {...p.data, items: p.data.items.map(i => ({...i, name: 'Theirs'}))}});
      E.$('[data-view=grid]').click(); await until(() => E.$('#gridv td[data-k=name]'), 'the Grid'); const td = E.$('#gridv td[data-k=name]'); td.dispatchEvent(new E.w.MouseEvent('dblclick', {bubbles: true})); await settle();
      const inp = td.querySelector('input'); E.typeTo(inp, 'Mine'); await settle(); inp.dispatchEvent(new E.w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
      await until(() => E.$('#cf-keep'), 'the conflict dialog'); await end(at);
      E.$('#cf-keep').click(); await until(() => !E.$('#cfd') && why.test(say()), 'the dialog to close and say why: ' + what); await settle();
      const other = E.$$('#plans [data-plan]').find(b => b.dataset.plan !== pl.id).dataset.plan;
      E.$(`#plans [data-plan="${other}"]`).click(); await until(() => open() === other, 'the other plan'); await settle();
      ok(!E.$('#cfd') && E.$('#ttl').value !== what, `Keep mine on a plan that is ${what} by then says why, and another plan opens after it`)};
    // Not heard of yet, and the other copy is their own: keeping that one as a version is what finds the plan gone.
    await stuck('deleted', SAM, async at => {await api(MO, 'PATCH', at, {archived: true}); await api(MO, 'DELETE', at)}, /^This plan was deleted, or you no longer have access/);
    await stuck('taken away', MO, async at => {await api(MO, 'PUT', at + '/access', {restricted: true, grants: []}); await E.refresh()}, /^This plan was deleted, or you no longer have access/);
    await stuck('view only', MO, async at => {await api(MO, 'PUT', at + '/access', {restricted: true, grants: [{person: ids[SAM], level: 'view'}]}); await E.refresh()}, /^This plan is now view only for you/);
    E.close()}

  // picking a plan switches back
  $('#plans [data-plan]').click(); await settle();
  ok(!$('#calendar') && $('#views') && !$('#cal-btn').hasAttribute('aria-current'), 'picking a plan in the sidebar switches back to it');

  // A module that is off is asked for nothing, on coming back to the tab (#959).
  {const mods = ['poker', 'retros', 'standup', 'health', 'ideas', 'objectives', 'calendar'], was = (await api('ada@demo.example', 'GET', 'me')).modules.filter(m => mods.includes(m.id) && m.on).map(m => m.id);
    for (const m of was) await api('ada@demo.example', 'PATCH', 'modules/' + m, {on: false});
    const P = await page(SAM, html), real = P.w.fetch, seen = [];
    P.w.fetch = (u, o) => {seen.push(new URL(String(u), origin).pathname); return real(u, o)};
    await P.refresh(); await until(() => seen.includes('/api/plans'), 'the plans asked for'); await settle(); await settle(); P.w.fetch = real;
    const off = seen.filter(u => /^\/api\/(poker|retros|standups|pulse|ideas|objectives|sprints|capacity|velocity|ooo|chat)\b/.test(u));
    ok(was.length >= 5 && !off.length, `with ${was.length} modules off, coming back to the tab asks for none of them` + (off.length ? ': ' + off.join(', ') : ''));
    P.close(); for (const m of was) await api('ada@demo.example', 'PATCH', 'modules/' + m, {on: true})}

  ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  A.close();
} catch (e) {
  console.log('FAIL crashed: ' + (e.stack || e)); fails++;
} finally {
  server?.stop();
}
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
