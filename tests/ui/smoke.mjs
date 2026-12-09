// UI smoke test for the page (the React app in web/), run in jsdom against a real server with a throwaway data folder.
//   cd tests/ui && npm ci --ignore-scripts && node smoke.mjs
// It starts the server from source (bun run server/main.ts, after building web/dist; needs bun on PATH, or BUN=/path/to/bun),
// or PLANNER_SERVER_CMD, for example a built binary: PLANNER_SERVER_CMD=../../dist/relyk-chains-linux-x64 node smoke.mjs
//
// How checks reach the page, because of React and Radix:
// - Menus, popovers and dialogs are mounted only while open, so "closed" reads `!$('#more')`.
// - There are no page globals: checks read the page through the DOM and the server's API.
// - Radix moves focus between menu items in a timeout, so each key sent to a menu is followed by settle() (lib.mjs).
// - React tracks input values: a check sets a controlled field through HTMLInputElement's value setter (setv).
// - Esc, L and T go to the document (press), as a key pressed with nothing focused does.
// - The minute tick is captured from setInterval before the page loads (w.ticks).
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT, startServer, fields, instrument, settle, saved, until} from './lib.mjs';

let fails = 0, errors = [], server;
const ok = (cond, msg) => {console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++};
try {
  server = await startServer('planner-ui-', ['--integrations', '--integrations-admin-token', 'smoke-admin-token']);
  const origin = server.origin, base = origin;
  const html = await (await fetch(base)).text();
  let loaded;
  const dom = new JSDOM(html, {url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}};
    w.Element.prototype.scrollIntoView = function () {w.revealed.push(this)};
    w.revealed = []; w.scrolls = [];
    w.Element.prototype.hasPointerCapture = () => false; w.Element.prototype.releasePointerCapture = () => {};
    // Radix Select reads pointerType from its pointer events; jsdom has no PointerEvent.
    w.PointerEvent = class extends w.MouseEvent {constructor(t, o = {}) {super(t, o); this.pointerType = o.pointerType ?? 'mouse'; this.pointerId = o.pointerId ?? 1}};
    w.scrollTo = (x, y) => w.scrolls.push([x, y]); w.scrollBy = () => {};
    w.fetch = (u, o) => fetch(new URL(u, base), o);
    w.localStorage.setItem('planner.user', 'Smoke test');
    w.sessionStorage.setItem('planner.intadmin', 'smoke-admin-token');
    w.localStorage.setItem('planner.theme', 'dark');
    // A click opens quick edit by default; the older checks expect the drawer, so they run with Settings > Map > Clicking an item opens
    // set to Full panel. The quick edit checks switch it back.
    w.localStorage.setItem('planner.clickopens', 'panel');
    w.addEventListener('error', e => errors.push(e.message));
    w.onunhandledrejection = e => errors.push(String(e.reason && e.reason.stack || e.reason));
    const ce = w.console.error; w.console.error = (...a) => {errors.push(a.map(String).join(' ')); ce(...a)};
    // The minute tick (Live sync) is captured so a check can run it without waiting a minute.
    const si = w.setInterval; w.ticks = []; w.setInterval = (f, ms, ...a) => {if (ms === 60000) w.ticks.push(f); return si.call(w, f, ms, ...a)};
    instrument(w);
    loaded = new Promise(r => w.addEventListener('load', r));
  }});
  const w = dom.window, d = w.document, $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
  const fire = (el, type, x = 5, y = 5) => el.dispatchEvent(new (w.PointerEvent || w.MouseEvent)(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, isPrimary: true}));
  const pclick = (el, x = 5, y = 5) => {fire(el, 'pointerdown', x, y); fire(el, 'pointerup', x, y); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: x, clientY: y}))};
  const key = k => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
  const api = async (p, o) => (await fetch(origin + 'api/' + p, o)).json();
  // Page keys go to the document, as a key pressed with nothing focused does; the second argument sends one from a field.
  const press = (k, el = d, o = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...o}));
  const planSet = async () => {$('#more-btn').click(); await settle(); $('#more [data-m=plan]').click(); await settle()};
  const isOpen = () => $('#dr').classList.contains('open');
  const {setVal, typeTo, commit, pick} = fields(w);
  // A Select's value attribute holds the choice. Checkboxes are buttons with aria-checked.
  const opts = () => $$('.sel-m [role=option]').map(o => o.dataset.v);
  const isOn = el => el.getAttribute('aria-checked') === 'true';
  await loaded; await saved();
  ok($('#conn') === null && $('#acct-btn'), 'the account menu is closed at start');
  {const hb = $('#hist-btn'); key('Tab'); hb.focus(); await settle();
    ok($('.tip')?.textContent.startsWith('Change log and saved versions') && hb.getAttribute('aria-label') === 'History' && !hb.hasAttribute('title'), 'focusing a toolbar button shows its tooltip; its name stays its aria-label');
    hb.blur(); await settle(); ok(!$('.tip'), 'the tooltip goes when focus leaves');
    ok(!$$('[title]').length, 'no element uses the browser\'s title tooltip');
    const bar = $('#grid .b'); bar.dispatchEvent(new w.PointerEvent('pointerover', {bubbles: true, pointerType: 'mouse'}));
    ok(!$('.tip'), 'a map bar\'s tooltip waits a moment');
    await until(() => $('.tip'), 'the map bar\'s tooltip'); ok($('.tip')?.textContent.startsWith(bar.getAttribute('data-tip')) && bar.getAttribute('aria-label') === bar.getAttribute('data-tip'), 'hovering a map bar shows its hint, the same text as its accessible name');
    press('Escape'); await settle(); ok(!$('.tip'), 'Esc hides it');
    const lra = $('#grid .lra'); key('Tab'); lra.focus(); await settle();
    ok($('.tip')?.textContent.startsWith(lra.getAttribute('aria-label')), 'keyboard focus on a row\'s + shows its hint at once'); lra.blur(); await settle()}
  // No globals: the bundle is one closure. Element ids are on window by spec; anything else is a leak.
  {const own = new Set([...Object.getOwnPropertyNames(new JSDOM('', {runScripts: 'dangerously', pretendToBeVisual: true}).window), 'ResizeObserver', 'PointerEvent', 'fetch', 'revealed', 'scrolls', 'ticks', '__busy']);
    const got = Object.getOwnPropertyNames(w).filter(k => !own.has(k) && !d.getElementById(k) && !k.startsWith('__REACT'));
    ok(!got.length, 'the page adds no globals' + (got.length ? ': ' + got.join(' ') : ''))}
  ok($$('#plans [data-plan]').length === 1 && $('#ttl').value === 'Sample plan', 'an empty server gets the sample plan, which opens');
  ok(/^6 of 22 done · \d+%$/.test($('#tal .ptx').textContent) && $$('#tal .pbs').length >= 4 && $$('#tal .pbs').every(b => /^[1-9]\d* /.test(b.getAttribute('aria-label'))), 'the summary shows task progress and a bar split by status, labelled with counts');
  ok(!$('#note').hidden, 'the sample note shows on the sample plan');

  // More holds only this plan; app-scoped actions sit in Settings > Plans (decision 36)
  $('#more-btn').click(); await settle();
  ok($('#more') && !$('#more [data-m=sample]') && !$('#more [data-m=backup]') && $$('#more [role=menuitem]').map(b => b.dataset.m).join() === 'plan,dup,json,csv,jira,png,pngl,pdf,arch', 'More holds only this plan: settings, duplicate, downloads, map export, archive');
  key('Escape'); await settle();
  ok(!$('#more') && d.activeElement === $('#more-btn'), 'Esc closes More and returns focus to its button');
  $('#app-set').click(); await settle();
  ok($('#apd #ap-sample') && $('#apd #ap-backup') && w.location.hash === '#settings', 'Settings is a page at #settings, with New sample plan and the backup');
  $('#ap-sample').click(); await saved();
  ok(!$('#apd') && $$('#plans [data-plan]').length === 2 && $('#plans .rli.on .rln').textContent === 'Sample plan', 'New sample plan closes Settings and opens a second sample');
  {const sid = $('#plans .rli.on').closest('[data-plan]').dataset.plan;
    $('[data-view=grid]').click(); await saved(); $('[data-view=map]').click(); await saved();
    ok(sid && (await api('plans/' + sid)).rev === 1, 'switching views on a new sample plan saves no new version (#300)');}

  // plan summary (#47): a chip only for each non-zero problem; a click presses it and its bar part, again clears
  {const pressed = () => $$('#tal [aria-pressed=true]').map(b => b.className).sort().join(), chip = k => $(`#tal .chip.alert[data-focus=${k}]`);
    ok(chip('blocked') && chip('late') && $$('#tal .chip.alert b').every(b => +b.textContent > 0) && !$('#tal .aok'), 'only problems with a count show as chips');
    chip('blocked').click(); await settle();
    ok(pressed() === 'chip alert a-red,pbs blocked', 'clicking a chip presses the chip and its bar part');
    chip('blocked').click(); await settle();
    ok(pressed() === '', 'clicking it again clears the highlight');
    ok($$('#tal .chip.alert').every(b => ['blocked', 'late', 'risk'].includes(b.dataset.focus)), 'the line shows at most blocked, late and at risk');
    $('#smd-btn').click(); await settle();
    ok($('#smd .chip.alert[data-focus=warn]') && $('#smd .chip.alert[data-focus=bklink]') && /held up/.test($('#smd [data-focus=blocked]').textContent) && /milestones/.test($('#smd').textContent), 'Details lists every problem at full count, and milestones and externals');
    $('#smd [data-focus=warn]').click(); await settle();
    ok($('#smd [data-focus=warn]').getAttribute('aria-pressed') === 'true', 'a problem in Details highlights like a chip');
    $('#smd [data-focus=warn]').click(); key('Escape'); await settle();
    ok(!$('#smd'), 'Esc closes Details');
    // A plan whose only blocked item is an external still flags the work held up behind it (no blocked task of its own).
    {const id0 = w.localStorage.getItem('planner.last'), src = (await api('plans/' + id0)).data, h = {'Content-Type': 'application/json', 'X-User': 'Visual'};
      src.items.forEach(i => { if (i.type === 'task' && i.status === 'blocked') i.status = 'doing'; if (i.type === 'task') { i.blocker = ''; (i.deps || []).forEach(l => { l.st = 'auto' }) } });
      const np = await (await fetch(origin + 'api/plans', {method: 'POST', headers: h, body: JSON.stringify({name: 'Held up only'})})).json();
      const cur = await api('plans/' + np.id);
      await fetch(origin + 'api/plans/' + np.id, {method: 'PUT', headers: h, body: JSON.stringify({data: {...src, title: 'Held up only'}, base_rev: cur.rev})});
      d.dispatchEvent(new w.Event('visibilitychange')); await settle();
      $(`#plans [data-plan="${np.id}"]`).click(); await settle();
      const b = $('#tal .chip.alert[data-focus=blocked]');
      ok(b && /^0 blocked · \d+ held up$/.test(b.textContent) && !$('#tal .aok'), 'with no blocked task but work held up by a blocked external, the blocked chip still shows what is held up');
      $(`#plans [data-plan="${id0}"]`).click(); await settle();
      await fetch(origin + 'api/plans/' + np.id, {method: 'PATCH', headers: h, body: JSON.stringify({archived: true})});
      await fetch(origin + 'api/plans/' + np.id, {method: 'DELETE', headers: h}); d.dispatchEvent(new w.Event('visibilitychange')); await settle();
      ok(!$(`#plans [data-plan="${np.id}"]`), 'the test plan is gone again')}
    ok($('#save [role=status]') && $('#save').tabIndex === 0 && /^Saved \w+ \d+ /.test($('#save').getAttribute('aria-label')) && $('#save').nextElementSibling === $('#hist-btn'), 'the save state is a focusable dot with a live status, left of History, its date and time in its label');
    $('#save').click(); await until(() => $('#savep') && !/Loading/.test($('#savep').textContent), 'the save popover to load');
    ok($('#savep') && $('#savep').getAttribute('role') === 'dialog' && $('#savep').getAttribute('aria-label') && /Last change/.test($('#savep').textContent) && !/Loading/.test($('#savep').textContent) && $('#savep [data-act=open-hist]'), 'clicking the dot shows when it was saved and the last change');
    $('#savep [data-act=open-hist]').click(); await settle();
    ok($('#hp').classList.contains('open') && !$('#savep'), 'and opens History, closing the popover');
    $('#hp [data-hp=close]').click(); await settle();
    ok(/^As of \w+ \d+$/.test($('#asof-btn').textContent), 'the app bar shows the status date');
    $('#asof-btn').click(); await settle();
    ok(isOpen() && $('#c-asof') && $('#dr .panel-hd h2').textContent === 'Plan settings', 'As of in the header opens the status date in Plan settings');
    $('#dr [data-act=close]').click(); await settle()}

  // status filter
  $('#flt-btn').click(); await settle();
  ok($('#flt'), 'filter menu opens');
  ok($('#flt [data-fs=waiting]').closest('label').textContent.startsWith('To do, waiting on a link'), 'waiting tasks are labelled "To do, waiting on a link" in the filter');
  $('#flt [data-fs=done]').click(); await settle();
  ok(!$('#fltsum').hidden && /^Showing 16 of 22 tasks/.test($('#fltsum').textContent) && $('#flt-btn .cnt')?.textContent === '1' && $('#flt-btn').getAttribute('aria-pressed') === 'true', 'unticking Done filters, says how many show and marks the button');
  ok(w.localStorage.getItem('planner.flt.' + w.localStorage.getItem('planner.last')) === '{"hide":["done"],"compact":true}', 'the filter is remembered per plan in this browser');
  $('#fltsum [data-fp=all]').click(); await settle();
  ok($('#fltsum').hidden && $('#flt-btn').textContent.trim() === 'Filter', 'Clear shows every task again');
  {const own = $('#flt [data-fo]').dataset.fo;
    $(`#flt [data-fo="${own}"]`).click(); await settle();
    ok(!$('#fltsum').hidden && $('#fltsum').textContent.includes(`owned by ${own}`) && $('#flt-btn .cnt')?.textContent === '1', 'ticking an owner filters to their tasks and says so');
    $(`#flt [data-fo="${own}"]`).click(); await settle();
    ok(!$('#flt [data-ft]') && $('#flt-mine'), 'without a sign-in there is no team filter and My work asks whose work');
    await pick($('#flt-mine'), own);
    ok($('#fltsum').textContent.includes(`${own}'s work`) && JSON.parse(w.localStorage.getItem('planner.flt.' + w.localStorage.getItem('planner.last'))).mine === own, 'My work shows the picked owner\'s work and is remembered');
    $('#fltsum [data-fp=all]').click(); await settle();
    ok($('#fltsum').hidden, 'Clear turns My work off too')}
  pclick($('#tal')); await settle();
  ok(!$('#flt'), 'a click outside closes the filter');

  // ---------------------------------------------------------------- the map (smoke.mjs 57-175, 191-440)
  // Adapted: Esc, L and T belong to the keyboard surface, so a selection is cleared by clicking the bar again and lines and
  // tags are switched from the View menu; checks of the editor's contents are left to the editor's port.
  const mplan = () => api('plans/' + encodeURIComponent(w.localStorage.getItem('planner.last'))), bars = $$('#grid .b').length, PE = w.PointerEvent || w.MouseEvent;
  const at = (el, type, x, y, o = {}) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, isPrimary: true, ...o}));
  const barOf = c => $$('#grid .b').find(b => b.querySelector('.cd').textContent === c);
  const viewItem = async id => {$('#vw-btn').click(); await settle(); $('#vwl ' + id).click(); await settle()};
  ok(bars > 10, `map shows task bars (${bars})`);
  ok($$('#grid path.e').length > 10, 'map draws dependency links');
  ok($$('#grid .ch').length >= 5, 'map shows step columns');
  {const end = t => $$('#grid path.e').find(p => p.querySelector('title')?.textContent.startsWith(t + ':')).getAttribute('d').match(/-?[\d.]+/g).map(Number).slice(-2);
    const mid = c => parseFloat(barOf(c).style.top) + parseFloat(barOf(c).style.height) / 2;
    const m = end('M1 → 1.1.2'), k = end('1.1.1 → 1.1.2');
    ok(m[0] === k[0] && m[0] === parseFloat(barOf('1.1.2').style.left) && k[1] - m[1] >= 9 && m[1] < mid('1.1.2'), 'two lines into the start of 1.1.2 end an arrowhead apart, the one from higher up on top');
    ok(end('1.1.1 → 1.3.1')[1] === mid('1.3.1'), 'a lone line into a bar edge still ends at its middle');
    const xs = $$('#grid path.e').filter(p => / → M2:/.test(p.querySelector('title')?.textContent)).map(p => p.getAttribute('d').match(/-?[\d.]+/g).map(Number).at(-2)).sort((a, b) => a - b);
    ok(xs.length > 1 && Math.min(...xs.slice(1).map((x, i) => Math.abs(x - xs[i]))) >= 9, 'lines into one milestone end an arrowhead apart')}
  {$('#grid .sp.obj span').click(); await settle();
    ok($('#grid .sp.obj').textContent === '1 of 3 features done' && isOpen() && $('#f-name').value === 'Stand up data ingest' && $('#grid .sp.obj.on'), 'objective bracket shows its features-done count and clicking it opens the objective');
    $('#dr [data-act=close]').click(); await settle()}
  {$('#flt-btn').click(); await settle();
    ok($$('#grid .b.waiting').length > 0 && $$('#grid .b.waiting').every(b => b.getAttribute('aria-label').includes(': To do, waiting on a link')), 'waiting tasks are labelled "To do, waiting on a link" on the map');
    const doneBars = $$('#grid .b.done').length; $('#flt [data-fs=done]').click(); await settle();
    ok($$('#grid .b').length === bars - doneBars && $$('#grid .b.done').length === 0, 'unticking Done hides done tasks on the map');
    $('#fltsum [data-fp=all]').click(); await settle();
    ok($$('#grid .b').length === bars, 'Clear shows every task again');
    $('#tal').click(); await settle()}
  {const chip = k => $(`#tal .chip.alert[data-focus=${k}]`);
    chip('blocked').click(); await settle();
    ok($$('#grid .b.dim').length > 0 && $$('#grid .b:not(.dim)').length > 0, 'clicking a summary chip highlights its tasks on the map');
    chip('blocked').click(); await settle();
    ok(!$('#grid .b.dim'), 'clicking it again clears the highlight')}

  // the editor: a bar opens it; its left edge resizes it (#50): drag, keys, double-click reset; a press there isn't a click outside
  barOf('2.1.1').click(); await settle();
  ok(isOpen(), 'clicking a bar opens the editor');
  {const edge = $('#dr + .drh'), drw = () => d.documentElement.style.getPropertyValue('--drw'), saved = () => w.localStorage.getItem('planner.drw');
    at(edge, 'pointerdown', 580, 5); at(edge, 'pointermove', 480, 5); await settle(); at(w, 'pointerup', 480, 5); await settle();
    at(edge, 'pointerdown', 480, 5); at(edge, 'pointerup', 480, 5); edge.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: 480, clientY: 5})); await settle();
    ok(drw() === '540px' && saved() === '540' && edge.getAttribute('aria-valuenow') === '540' && isOpen(), 'dragging the editor edge widens it, remembers the width and keeps the editor open');
    edge.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true})); await settle();
    const k = saved();
    at(edge, 'pointerdown', 580, 5); at(edge, 'pointermove', 0, 5); await settle(); at(w, 'pointerup', 0, 5); await settle();
    ok(k === '530' && saved() === String(Math.floor(w.innerWidth * .7)), 'Right arrow narrows it, and dragging stops at 70% of the window');
    for (let i = 0; i < 2; i++) {at(edge, 'pointerdown', 0, 5); at(w, 'pointerup', 0, 5)} await settle();
    ok(drw() === '' && !saved() && edge.getAttribute('aria-valuenow') === '440', 'double-clicking the edge resets the default width')}
  $('#dr [data-act=close]').click(); await settle();

  // link tags off by default (#66): a selected item's chain and the line under the pointer still show theirs
  const tags = () => $$('#grid .tp.lk'), tagsOn = () => w.localStorage.getItem('planner.tags') === '1';
  {const over = el => el.dispatchEvent(new PE('pointerover', {bubbles: true})), h = $('#grid .lnh');
    ok(!tags().length, 'a fresh browser opens the map with link tags off');
    over(h); const t = $('#grid .tp.lk.tgh');
    ok(tags().length === 1 && t?.dataset.li === h.dataset.li, 'with tags off, pointing at a line shows its tag');
    over(t); ok($('#grid .tp.lk.tgh') === t, 'the tag stays while the pointer moves onto it');
    over($('#grid .b')); ok(!tags().length, 'and goes when the pointer leaves the line')}
  {const ttl = $('#ttl'); ttl.focus(); press('t', ttl); await settle(); ok(!tagsOn() && !tags().length, 'T does nothing while typing in a field'); ttl.blur()}
  {const lk = t => $$('#grid path.e').find(p => p.querySelector('title')?.textContent.startsWith(t));
    barOf('2.1.3').click(); await settle();
    const pos = ts => ts.map(t => `${t.dataset.li}@${t.style.left},${t.style.top}`).join(), c0 = pos(tags());
    ok(c0 && tags().every(t => $(`#grid path.e[data-li="${t.dataset.li}"]`).classList.contains('cl')), 'with tags off, selecting a task shows tags on its chain\'s links only');
    press('t'); await settle();
    ok(tagsOn() && pos($$('#grid .tp.lk:not(.hid)')) === c0, 'T turns link tags on and remembers it; the chain\'s tags stay where they were');
    ok($$('#grid path.e.hid').length > 0 && $$('#grid path.e.hid.cl').length === 0 && $$('#grid .lk.hid').length > 0, 'selecting a task hides links off its chain, with their tags');
    ok(lk('2.1.1 → 2.1.3').classList.contains('cl1') && lk('3.2.2 → M6').classList.contains('cl') && !lk('3.2.2 → M6').classList.contains('cl1'), 'its direct links are boldest; a link five steps down its chain is bold');
    ok(lk('1.1.2 → 1.1.3').classList.contains('hid') && lk('3.1.3 → 3.2.2').classList.contains('hid') && $('#grid svg.edges').lastElementChild.classList.contains('cl1'), 'links next to the chain but not on it are hidden; direct links draw on top');
    ok($$('#grid .lr .chip.dir.fup').length > 0 && $$('#grid .lr .chip.dir.fdn').length > 0 && $('#grid').classList.contains('sfo'), 'chain rows are marked upstream or downstream');
    press('Escape'); await settle();
    ok(!$('#grid .hid, #grid .cl, #grid .chip.dir') && !$('#grid').classList.contains('sfo') && !isOpen(), 'Esc brings the full map back')}
  {const shown = () => new Set($$('#grid .labels [data-id]').map(e => e.dataset.id)), n0 = tags().length, l0 = $$('#grid path.e').length;
    ok(n0 > 0, 'with tags on, the whole map shows link tags');
    await viewItem('#col');
    const s = shown();
    ok(tags().length > 0 && tags().length < n0 && tags().every(t => s.has(t.dataset.from) && s.has(t.dataset.lk)), 'collapsed features keep only the tags of links whose ends are both on screen');
    ok($$('#grid path.e').length > 0 && $$('#grid path.e').length === tags().length && $$('#grid .lr.feat .lhc').length > 0, 'collapsed features draw only lines whose ends are both on screen and count the rest on their rows');
    await viewItem('#exp');
    ok(tags().length === n0 && $$('#grid path.e').length === l0 && !$('#grid .lhc'), 'expanding brings every line and tag back');
    await viewItem('#tags');
    ok(!tagsOn() && !tags().length && w.localStorage.getItem('planner.tags') === '', 'the Link tags button turns them off again and remembers that')}
  // collapsing hides the lines into the collapsed row and counts them there (#240); a selected item's chain still draws to it
  {const rows = () => $$('#grid .labels > .lr'), row = c => rows().find(r => r.querySelector('.cd')?.textContent === c), n0 = $$('#grid path.e').length;
    const in1 = c => c.startsWith('1.'), ends = p => p.querySelector('title').textContent.split(':')[0].split(' → '), into1 = () => $$('#grid path.e').filter(p => ends(p).some(in1));
    const x = into1().map(ends).find(e => !e.every(in1) && barOf(e.find(c => !in1(c)))), out = x?.find(c => !in1(c));
    row('1').querySelector('[data-tog]').click(); await settle();
    const h = row('1').querySelector('.lhc');
    ok(x && !into1().length && $$('#grid path.e').length < n0, 'collapsing an objective hides every line with an end inside it');
    ok(h && +h.textContent > 0 && h.dataset.tip.startsWith(`${h.textContent} dependency links hidden while collapsed: `) && h.dataset.tip.includes(out), 'the collapsed row shows how many links it hides and names their other ends');
    barOf(out).click(); await settle();
    ok(into1().length > 0 && into1().every(p => p.classList.contains('cl')), 'selecting a task draws its chain\'s lines into the collapsed row');
    press('Escape'); await settle();
    ok(!into1().length, 'clearing the selection hides them again');
    row('1').querySelector('.lhc').click(); await settle();
    ok(!row('1').querySelector('.lhc') && row('1.1') && $$('#grid path.e').length === n0, 'clicking the count expands the row and brings every line back')}
  {const es = () => $$('#grid path.e'), n0 = es().length, g0 = $$('#grid line.g').length, linesOn = () => w.localStorage.getItem('planner.lines') !== '0';
    const vwState = async id => {$('#vw-btn').click(); await settle(); const b = $('#vwl ' + id), r = [b.getAttribute('aria-checked'), b.getAttribute('aria-disabled')]; press('Escape'); await settle(); return r};
    ok(n0 > 0 && linesOn() && !w.localStorage.getItem('planner.lines'), 'a fresh browser opens the map with dependency lines on');
    press('l'); await settle();
    ok(!es().length && !$('#grid .tp.lk') && !$('#grid .lnh') && w.localStorage.getItem('planner.lines') === '0', 'L hides every dependency line, tag and nudge band, and remembers it');
    ok($$('#grid line.g').length === g0 && g0 > 0 && $$('#grid .rgl').length > 0, 'milestone, external and release gate lines stay');
    ok((await vwState('#tags')).join() === 'false,true', 'Link tags is disabled while lines are off');
    press('t'); await settle(); ok(!tagsOn() && !w.localStorage.getItem('planner.tags'), 'so T does nothing');
    barOf('2.1.3').click(); await settle();
    ok(es().length > 0 && es().length < n0 && es().every(p => p.classList.contains('cl')) && !$('#grid path.e.hid'), 'selecting a task draws only its chain\'s lines');
    press('Escape'); await settle();
    ok(!es().length, 'clearing the selection hides them again');
    $('#grid .rmk.planned').click(); await settle();
    ok(es().length > 0 && !$('#grid path.e.hid'), 'selecting a release draws the lines between the work it needs');
    press('Escape'); await settle();
    $('[data-view=grid]').click(); await settle(); press('l'); await settle();
    ok(!linesOn() && (await vwState('#lines'))[1] === 'true', 'L does nothing outside the map');
    $('[data-view=map]').click(); await settle();
    {const ttl = $('#ttl'); ttl.focus(); press('l', ttl); await settle(); ok(!linesOn(), 'or while typing in a field'); ttl.blur()}
    press('L'); await settle();
    ok(es().length === n0 && linesOn() && (await vwState('#tags'))[1] !== 'true' && w.localStorage.getItem('planner.lines') === '1', 'L again brings every line back')}
  {const h0 = parseFloat($('#grid .b').style.height);
    $('#zm-in').click(); await settle();
    ok(parseFloat($('#grid .b').style.height) > h0 && $('#grid').style.getPropertyValue('--z') === '1.1', 'zoom in redraws the map larger');
    $('#zm-0').click(); await settle();
    ok(parseFloat($('#grid .b').style.height) === h0, 'reset zoom draws it at 100% again')}

  // sizes: the Work breakdown column, steps (#53), the timeline
  {const edge = () => $('#grid .corner .lbw'), lw = () => parseFloat($('#grid .corner').style.width);
    const w0 = lw(), dragTo = async x => {at(edge(), 'pointerdown', w0, 5); at(edge(), 'pointermove', x, 5); await settle(); at(w, 'pointerup', x, 5); await settle()};
    const dblPress = async () => {for (let i = 0; i < 2; i++) {at(edge(), 'pointerdown', 0, 5); at(w, 'pointerup', 0, 5)} await settle()};
    await dragTo(w0 + 100);
    ok(lw() === w0 + 100 && $('#grid .labels').style.width === (w0 + 100) + 'px' && w.localStorage.getItem('planner.lbw') === String(w0 + 100), 'dragging the Work breakdown edge widens the column and remembers it');
    edge().focus(); edge().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true})); await settle();
    ok(lw() === w0 + 90 && d.activeElement === edge(), 'Left arrow on the focused edge narrows the column and keeps focus');
    await dblPress();
    ok(lw() === w0 && !w.localStorage.getItem('planner.lbw'), 'double-clicking the edge resets the default width');
    await dragTo(0);
    ok(lw() === 120 && $('#grid').classList.contains('lbn'), 'the column stops at 120px and hides owners and release pills when narrow');
    await dblPress()}
  {const sh = (x, s) => ({shiftKey: !!s}), edge = i => $$('#grid .stw')[i], ws = () => $$('#grid .ch').map(c => parseFloat(c.style.width));
    const dragEdge = async (i, dx, s) => {at(edge(i), 'pointerdown', 500, 5, sh(0, s)); at(edge(i), 'pointermove', 500 + dx, 5, sh(0, s)); await settle(); at(w, 'pointerup', 500 + dx, 5, sh(0, s)); await settle()};
    const dbl = async (i, s) => {for (let k = 0; k < 2; k++) {at(edge(i), 'pointerdown', 0, 5, sh(0, s)); at(w, 'pointerup', 0, 5, sh(0, s))} await settle()};
    const c0 = ws()[0], n = ws().length, box = b => [parseFloat(b.style.left), parseFloat(b.style.width)], b0 = $$('#grid .b').map(b => [b.dataset.id, ...box(b)]);
    await dragEdge(1, 60);
    ok(ws()[1] === c0 + 60 && ws().every((x, i) => i === 1 || x === c0) && $$('#grid .chart .colln').length === n + 1 && parseFloat($$('#grid .chart .colln')[2].style.left) === 2 * c0 + 60, 'dragging one step edge widens only that step, and the column lines follow');
    ok(b0.some(([, l]) => l > 2 * c0) && b0.every(([id, l, bw]) => {const [l2, w2] = box($(`#grid .b[data-id="${id}"]`)), c = Math.floor(l / c0); return c < 1 ? l2 === l && w2 === bw : c === 1 ? l2 === l && w2 === bw + 60 : l2 === l + 60 && w2 === bw}), 'its bars stretch with it and later steps\' bars shift over');
    ok(!$('#grid .ghost') && !$('#grid').classList.contains('dragging') && !w.localStorage.getItem('planner.stepw') && edge(1).getAttribute('aria-valuenow') === String(c0 + 60), 'the press starts no other drag, and the width is not a browser preference');
    $('#undo').click(); await settle();
    ok(ws()[1] === c0, 'one undo puts the step back');
    await dragEdge(1, 60);
    await saved(); const sw = (await mplan()).data.stepW;
    ok(sw && sw['2'] === c0 + 60 && Object.keys(sw).length === 1, 'the step\'s width is saved with the plan, by step number');
    {const id = w.localStorage.getItem('planner.last'); $$('#plans [data-plan]').find(p => p.dataset.plan !== id).click(); await settle();
      $(`#plans [data-plan="${id}"]`).click(); await settle();
      ok(ws()[1] === c0 + 60 && ws()[0] === c0, 'it comes back after switching plans and back')}
    await dragEdge(0, 20, true);
    ok(ws()[0] === c0 + 20 && ws()[1] === c0 + 60 && ws()[2] === c0 + 20 && w.localStorage.getItem('planner.stepw') === String(c0 + 20), 'Shift+drag resizes every step without its own width and remembers it in this browser');
    edge(2).focus(); edge(2).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true})); await settle();
    ok(ws()[2] === c0 + 10 && ws()[3] === c0 + 20 && d.activeElement === edge(2) && edge(2).getAttribute('aria-valuenow') === String(c0 + 10), 'Left arrow on a focused step edge narrows just that step and keeps focus');
    await dbl(2);
    ok(ws()[2] === c0 + 20 && ws()[1] === c0 + 60, 'double-clicking a step edge resets that step to the default width');
    await dbl(0, true);
    ok(ws()[0] === c0 && ws()[1] === c0 + 60 && !w.localStorage.getItem('planner.stepw'), 'Shift+double-click resets the default width');
    await dragEdge(3, -1000); await dragEdge(4, 2000);
    ok(ws()[3] === 60 && ws()[4] === c0 + 2000, 'a step stops at 60px and has no maximum');
    await planSet();
    ok($('#dr').textContent.includes('3 steps have their own width'), 'Plan settings counts the steps with their own width');
    $('#dr [data-act=st-reset]').click(); await settle();
    ok(ws().every(x => x === c0) && $('#dr [data-act=st-reset]').disabled, 'Plan settings > Reset step widths puts every step back to the default');
    $('#dr [data-act=close]').click(); await settle()}
  {const y = (el, type, yy) => at(el, type, 300, yy);
    ok([...$('#grid .hdr').children].map(c => c.className).join() === 'hst,tl,hrl', 'the map header shows the step row, then the timeline, then the Releases row');
    $('#grid [data-tl=toggle]').click(); await settle();
    const edge = () => $('#grid .tlrz'), tb = () => $('#grid .tl .tlb'), h0 = +edge().getAttribute('aria-valuenow'), m0 = tb().style.maxHeight;
    ok(edge().getAttribute('role') === 'separator' && edge().getAttribute('aria-orientation') === 'horizontal' && m0 && !tb().style.height, 'the open timeline has a resize edge and its automatic height');
    y(edge(), 'pointerdown', 400); y(edge(), 'pointermove', 340); await settle(); y(w, 'pointerup', 340); await settle();
    ok(tb().style.height === (h0 - 60) + 'px' && w.localStorage.getItem('planner.tlh') === String(h0 - 60) && !$('#grid .ghost') && !$('#board').classList.contains('panning'), 'dragging the timeline edge up makes it shorter, remembers the height and starts no other drag');
    edge().focus(); edge().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true})); await settle();
    ok(tb().style.height === (h0 - 50) + 'px' && d.activeElement === edge(), 'Down arrow on the focused edge makes the timeline taller and keeps focus');
    for (let i = 0; i < 2; i++) {y(edge(), 'pointerdown', 0); y(w, 'pointerup', 0)} await settle();
    ok(tb().style.maxHeight === m0 && !tb().style.height && !w.localStorage.getItem('planner.tlh'), 'double-clicking the timeline edge resets the automatic height');
    $('#grid [data-tl=toggle]').click(); await settle()}
  {w.localStorage.setItem('planner.lbw', '400'); $('#app-set').click(); await settle();
    $('#ap-lay').click(); await settle();
    $('#ap-x').click(); await until(() => $('#grid .corner'), 'the plan to show again'); const lw = parseFloat($('#grid .corner').style.width);
    ok(!w.localStorage.getItem('planner.lbw') && $('#zm-0').textContent === '100%' && lw !== 400, 'Settings > Reset sizes and zoom resets the live sizes too')}

  // draw links: drag from an edge handle onto another item; the two edges give the type
  {const edgeAt = (b, side) => [parseFloat(b.style.left) + (side === 'S' ? 4 : parseFloat(b.style.width) - 4), parseFloat(b.style.top) + parseFloat(b.style.height) / 2];
    const startLink = (from, side) => {at(barOf(from), 'pointerover', 0, 0); const h = $(`#grid .lkh[data-side=${side}]`); at(h, 'pointerdown', parseFloat(h.style.left), parseFloat(h.style.top)); return h};
    const drawLink = (from, fs, to, ts) => {const h = startLink(from, fs), [x, y] = edgeAt(barOf(to), ts); at(h, 'pointermove', x, y); const lab = $('#grid .lkt')?.textContent || ''; at(h, 'pointerup', x, y); return lab};
    const deps = async id => (await saved(), (await mplan()).data.items.find(i => i.id === id).deps);
    at(barOf('2.1.1'), 'pointerover', 0, 0);
    ok($$('#grid .lkh').length === 2, 'hovering a bar shows a link handle on each edge');
    const pred = barOf('2.1.1').dataset.id, succ = barOf('3.1.1').dataset.id;
    for (const [fs, ts] of [['F', 'S'], ['S', 'S'], ['F', 'F'], ['S', 'F']]) {
      const lab = drawLink('2.1.1', fs, '3.1.1', ts); await settle();
      ok(lab.startsWith(fs + ts) && (await deps(succ)).some(l => l.id === pred && l.type === fs + ts) && $('#grid .b.on')?.dataset.id === succ && $('#lt-' + pred)?.value === fs + ts, `dragging ${fs === 'S' ? 'start' : 'end'} to ${ts === 'S' ? 'start' : 'end'} draws a ${fs + ts} link and opens it in the editor`);
      $('#undo').click(); await settle();
      ok(!(await deps(succ)).some(l => l.id === pred), `undo removes the drawn ${fs + ts} link`);
    }
    $('#dr [data-act=close]').click(); await settle();
    // The toast renders after the drop (React), so it's read after a pause.
    {const lab = drawLink('1.1.2', 'F', '1.1.1', 'S'); await settle(); ok(lab === 'Would make a loop' && $('#toast').textContent.includes('loop') && !isOpen(), 'a link that would loop is refused')}
    ok(drawLink('1.1.1', 'F', '1.1.2', 'S') === 'Already linked' && !isOpen(), 'a duplicate link is refused');
    {const h = startLink('2.1.1', 'F'), [x, y] = edgeAt(barOf('3.1.1'), 'S'); at(h, 'pointermove', x, y);
      d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); at(h, 'pointerup', x, y); await settle();
      ok(!$('#grid .lkd') && !$('#grid .b.on') && !isOpen(), 'Esc cancels drawing a link')}
    {const b = barOf('2.1.4'), l0 = b.style.left, x = parseFloat(b.style.left) + parseFloat(b.style.width) / 2, y = parseFloat(b.style.top) + 5, cw = parseFloat($('#grid .ch').style.width);
      at(b, 'pointerdown', x, y); at(b, 'pointermove', x + cw, y); at(b, 'pointerup', x + cw, y); await settle();
      ok(barOf('2.1.4').style.left !== l0 && $('#toast').textContent.includes('pinned to step'), 'dragging the middle of a bar still moves it');
      $('#undo').click(); await settle()}}

  // sideways scrolling (#51), pan, Space-pan, wheel. jsdom has no layout, so the map is made wider than its box.
  const sx = () => -parseFloat($('#grid').style.transform.replace('translateX(', '')) || 0;
  ok(['#board', '#gridv', '#ganttv'].every(s => {const c = w.getComputedStyle($(s)); return !/auto|scroll|hidden/.test(c.overflow + c.overflowY)}), 'map, grid and Gantt have no vertical scroll box of their own');
  // A drag's end redraws #grid as a new element (React remounts it), so the width is faked for any #grid.
  const ow = Object.getOwnPropertyDescriptor(w.HTMLElement.prototype, 'offsetWidth');
  Object.defineProperty(w.HTMLElement.prototype, 'offsetWidth', {configurable: true, get() {return this.id === 'grid' ? 3000 : ow.get.call(this)}});
  {const bd = $('#board'), bg = () => $('#grid .rbg'), bar = $('#board .hsb');
    $('#grid .b').click(); await settle(); w.scrolls.length = 0;
    bar.scrollLeft = 100; bar.dispatchEvent(new w.Event('scroll'));
    ok(!bar.hidden && sx() === 100 && ['.labels', '.corner'].every(s => $('#grid ' + s).style.transform === 'translateX(100px)'), 'the scrollbar under a wide map slides it sideways, with the Work breakdown column pinned');
    at(bg(), 'pointerdown', 300, 200); at(bg(), 'pointermove', 260, 170); at(bd, 'pointerup', 260, 170); bg().click(); await settle();
    ok(sx() === 140 && bar.scrollLeft === 140 && w.scrolls.at(-1)?.[1] === 30 && $('#grid .b.on') && isOpen(), 'dragging empty map space pans the map sideways and the page up and down, and does not close the editor');
    at(bg(), 'pointerdown', 300, 200); at(bg(), 'pointerup', 300, 200); bg().click(); await settle();
    ok(sx() === 140 && !$('#grid .b.on') && !isOpen(), 'a click on empty map space without dragging still closes the editor');
    const b = barOf('2.1.4'), l0 = b.style.left;
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {code: 'Space', key: ' ', bubbles: true}));
    at(b, 'pointerdown', 300, 200); at(b, 'pointermove', 200, 200); at(bd, 'pointerup', 200, 200); await settle();
    d.body.dispatchEvent(new w.KeyboardEvent('keyup', {code: 'Space', key: ' ', bubbles: true}));
    ok(sx() === 240 && barOf('2.1.4').style.left === l0 && !$('#grid .ghost'), 'holding Space and dragging a bar pans instead of moving it');
    const wheel = o => {const e = new w.WheelEvent('wheel', {bubbles: true, cancelable: true, ...o}); bg().dispatchEvent(e); return e};
    ok(wheel({deltaX: 60}).defaultPrevented && sx() === 300, 'a sideways trackpad swipe slides the map, not the page');
    ok(wheel({deltaY: 50, shiftKey: true}).defaultPrevented && sx() === 350, 'Shift+wheel slides the map sideways');
    ok(!wheel({deltaY: 50}).defaultPrevented && sx() === 350, 'a plain wheel is left to scroll the page');
    wheel({deltaX: 60, ctrlKey: true}); await settle();
    ok(sx() === 350, 'Ctrl+wheel zooms and does not slide the map');
    $('#grid .b').click(); await settle(); const sx0 = sx(); $('#grid .b').click(); await settle();
    ok(sx0 === 350 && sx() === 350, 'redrawing the map keeps its sideways place');
    await viewItem('#tags');
    w.revealed.length = 0; const tg = $$('#grid .tp.lk').find(t => $(`#grid .b[data-id="${t.dataset.lk}"]`)), tid = tg.dataset.lk; tg.click(); await settle();
    ok(w.revealed.some(e => e.matches(`#grid .b[data-id="${tid}"]`)), 'a link tag scrolls the page to the bar it points at');
    $(`#grid .b[data-id="${tid}"]`).click(); await settle(); await viewItem('#tags');}
  // nudge lines (#36): drag a piece of a line across; it stops at its limits, is saved, and double-click or Reset line positions put it back
  {const pathOf = t => $$('#grid path.e').find(p => p.querySelector('title')?.textContent.startsWith(t + ':'));
    const lblOf = h => $(`#grid path.e[data-li="${h.dataset.li}"] title`).textContent.split(':')[0];
    const hitOf = (t, k) => $(`#grid .lnh[data-li="${pathOf(t).dataset.li}"][data-k=${k}]`), num = (t, k, a) => +hitOf(t, k).getAttribute(a);
    const toTask = h => {const t = lblOf(h).split(' → ')[1]; return $(`#grid path.e[data-li="${h.dataset.li}"]`).classList.contains('FS') && barOf(t) ? t : null};
    const click = el => el.dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
    const drag = (el, dx, dy) => {at(el, 'pointerdown', 100, 100); at(el, 'pointermove', 100 + dx, 100 + dy); at(el, 'pointerup', 100 + dx, 100 + dy); click(el)};
    const dbl = el => {for (let i = 0; i < 2; i++) {at(el, 'pointerdown', 100, 100); at(el, 'pointerup', 100, 100); click(el)}};
    const sl = sx(); w.scrolls.length = 0;
    const hx = $$('#grid .lnhs .lnh[data-k=x]').find(toTask), L = lblOf(hx), T = toTask(hx), d0 = pathOf(L).getAttribute('d'), x0 = num(L, 'x', 'x1');
    drag(hx, -8, 0); await settle();
    const x1 = num(L, 'x', 'x1'), d1 = pathOf(L).getAttribute('d');
    ok(x1 < x0 && d1 !== d0 && sl > 0 && sx() === sl && !w.scrolls.length && !$('#grid .b.on') && !$('#grid .ghost'), 'dragging a line\'s channel moves it left, without panning, moving a bar or selecting');
    drag(hitOf(L, 'x'), 400, 0); await settle();
    ok(num(L, 'x', 'x1') <= parseFloat(barOf(T).style.left) - 9, 'a channel stops before the bar it enters');
    $('#undo').click(); await settle();
    ok(num(L, 'x', 'x1') === x1 && pathOf(L).getAttribute('d') === d1, 'one undo reverts one drag');
    const b = barOf(T), top = parseFloat(b.style.top), hgt = parseFloat(b.style.height);
    drag(hitOf(L, 'e'), 0, 100); await settle();
    ok(num(L, 'e', 'y1') > top + hgt / 2 && num(L, 'e', 'y1') < top + hgt, 'the end of a line moves down but stays on its bar');
    const d2 = pathOf(L).getAttribute('d'); await saved();
    const nz = (await mplan()).data.items.flatMap(i => i.deps).filter(l => l.nudge);
    ok(nz.length === 1 && nz[0].nudge.x < 0 && nz[0].nudge.e > 0 && $('#save').textContent.startsWith('Saved'), 'the nudges are saved with the plan when the drag ends');
    {const id = w.localStorage.getItem('planner.last'); $$('#plans [data-plan]').find(p => p.dataset.plan !== id).click(); await settle();
      $(`#plans [data-plan="${id}"]`).click(); await settle();
      ok(pathOf(L)?.getAttribute('d') === d2, 'nudged lines come back where they were after switching plans and back')}
    dbl(hitOf(L, 'x')); await settle();
    ok(num(L, 'x', 'x1') === x0 && pathOf(L).getAttribute('d') !== d0 && pathOf(L).getAttribute('d') !== d2, 'double-clicking a moved piece puts only that piece back');
    click(barOf(T)); await settle();
    ok($$('#grid .lnh').length > 0 && $$('#grid .lnh').every(h => !$(`#grid path.e[data-li="${h.dataset.li}"]`).classList.contains('hid')), 'with an item selected, only lines on its chain can be grabbed');
    ok($('#dr [data-unnudge]')?.parentNode.textContent.startsWith('Line moved by hand'), 'the link in the editor says its line was moved by hand');
    $('#dr [data-unnudge]').click(); await settle();
    ok(pathOf(L).getAttribute('d') === d0 && !$('#dr [data-unnudge]'), 'Reset in the editor puts the line back on automatic routing');
    $('#dr [data-act=close]').click(); await settle();
    drag(hitOf(L, 'x'), -8, 0); await settle();
    await viewItem('#unnudge');
    ok(pathOf(L).getAttribute('d') === d0 && $('#toast').textContent.includes('automatic routing'), 'View > Reset line positions puts every line back');
    $('#undo').click(); await settle();
    ok(pathOf(L).getAttribute('d') !== d0, 'undo brings the reset lines back');
    await viewItem('#unnudge')}
  Object.defineProperty(w.HTMLElement.prototype, 'offsetWidth', ow);
  // reorder rows: drag a Work breakdown row up or down (no layout in jsdom: row i spans y = i*42 to (i+1)*42)
  {const rows = () => $$('#grid .labels > .lr'), row = c => rows().find(r => r.querySelector('.cd')?.textContent === c), yOf = c => rows().indexOf(row(c)) * 42;
    const name = c => row(c).querySelector('.nm').textContent, n1 = name('1.1.1'), n2 = name('1.1.2'), sel = () => $('#grid .lr.on');
    const dragRow = (c, y, esc) => {const r = row(c); at(r, 'pointerdown', 20, yOf(c) + 21); at(r, 'pointermove', 20, y); const hint = $('#grid .rdl')?.textContent || '';
      if (esc) d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); at(r.isConnected ? r : row(c), 'pointerup', 20, y); row(c).click(); return hint};
    let hint = dragRow('1.1.1', yOf('1.1.2') + 40); await settle();
    ok(hint === 'Move to after 1.1.2' && name('1.1.1') === n2 && name('1.1.2') === n1 && !$('#grid .rdl') && !sel(), 'dragging a task row below the next one swaps their outline numbers without selecting it');
    $('#undo').click(); await settle();
    ok(name('1.1.1') === n1 && name('1.1.2') === n2, 'one undo puts the dragged row back');
    hint = dragRow('1.1.1', yOf('1.2.1') + 40); await settle();
    ok(hint === 'Move to after 1.2.1' && name('1.2.2') === n1 && name('1.1.1') === n2, 'a task row dropped among another feature\'s tasks moves into that feature');
    $('#undo').click(); await settle();
    hint = dragRow('1.1.1', yOf('1') + 10); await settle();
    ok(hint.startsWith("Can't drop here") && name('1.1.1') === n1, 'a task row dropped at objective level is refused');
    hint = dragRow('1.1.1', yOf('1.1.2') + 40, true); await settle();
    ok(name('1.1.1') === n1 && !$('#grid .rdl') && !sel(), 'Esc cancels a row drag');
    row('1.1.2').click(); await settle(); $('#dr [data-act=up]').click(); await settle();
    ok(isOpen() && name('1.1.1') === n2, 'a plain click on a row opens the editor, and Move up still works');
    $('#undo').click(); $('#dr [data-act=close]').click(); await settle()}
  // drag a task bar up or down on the map (#48): row i's middle is y = i*42 + 21
  {const rows = () => $$('#grid .labels > .lr'), row = c => rows().find(r => r.querySelector('.cd')?.textContent === c);
    const name = c => row(c).querySelector('.nm').textContent, n1 = name('1.1.1'), n2 = name('1.1.2'), id = barOf('1.1.1').dataset.id;
    const bar = () => $(`#grid .b[data-id="${id}"]`), left0 = bar().style.left, cw = parseFloat($('#grid .ch').style.width), lines = () => $$('#grid .rdl:not([hidden])');
    const dragEl = (el, dx, dy, cancel) => {const x = parseFloat(el.style.left) + 6, y = parseFloat(el.style.top) + 5; at(el, 'pointerdown', x, y); at(el, 'pointermove', x + dx, y + dy);
      const r = {hint: $('#grid .labels .rdl:not([hidden])')?.textContent || '', step: $('#grid .ghost')?.textContent || '', lines: lines().length};
      if (cancel) d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); at(w, 'pointerup', x + dx, y + dy); return r};
    let r = dragEl(bar(), 0, 52); await settle();
    ok(r.hint === 'Move to after 1.1.2' && r.lines === 2 && name('1.1.2') === n1 && name('1.1.1') === n2 && bar().querySelector('.cd').textContent === '1.1.2' && bar().style.left === left0 && !$('#grid .rdl') && !$('#grid .b.on'), 'dragging a task bar down past the next task swaps their outline numbers and keeps its step');
    $('#undo').click(); await settle();
    ok(name('1.1.1') === n1 && bar().querySelector('.cd').textContent === '1.1.1', 'one undo puts it back');
    r = dragEl(bar(), cw, 18); await settle();
    ok(r.step.startsWith('Move to step') && !r.lines && name('1.1.1') === n1 && bar().style.left !== left0, 'a mostly sideways drag moves only the step');
    $('#undo').click(); await settle();
    r = dragEl(bar(), cw, 52); await settle();
    ok(/^Move to step \d+ · after 1\.1\.2$/.test(r.hint) && name('1.1.2') === n1 && bar().style.left !== left0, 'a diagonal drag changes both step and row, and the hint says both');
    $('#undo').click(); await settle();
    ok(name('1.1.1') === n1 && bar().style.left === left0, 'one undo restores both');
    r = dragEl(bar(), cw, -(rows().indexOf(row('1.1.1')) - rows().indexOf(row('1'))) * 42); await settle();
    ok(/^Move to step \d+ · Can't drop here\. Tasks go inside a feature/.test(r.hint) && r.lines === 1 && name('1.1.1') === n1 && bar().style.left !== left0, 'a row spot that is not allowed is refused (no drop line across the chart), without losing the step change');
    $('#undo').click(); await settle();
    r = dragEl(bar(), cw, 52, true); await settle();
    ok(name('1.1.1') === n1 && bar().style.left === left0 && !$('#grid .ghost') && !$('#grid .rdl') && !$('#grid .b.on'), 'Esc cancels the whole drag');
    const mk = c => $(`#grid .mk[data-id="${row(c).dataset.id}"]`), m1 = name('M1'), m2 = name('M2');
    r = dragEl(mk('M1'), 0, (rows().indexOf(row('M2')) - rows().indexOf(row('M1'))) * 42 + 10); await settle();
    ok(r.hint === 'Between M2 and M3' && name('M1') === m2 && name('M2') === m1, 'a milestone drags up or down among its siblings');
    $('#undo').click(); await settle()}
  // milestones and externals on any row (#175): by row drag, marker drag and the editor's Show under and Position
  {const rows = () => $$('#grid .labels > .lr'), row = c => rows().find(r => r.querySelector('.cd')?.textContent === c), yOf = c => rows().indexOf(row(c)) * 42;
    const near = c => {const l = rows().map(r => r.querySelector('.cd')?.textContent), i = l.indexOf(c); return l.slice(i - 1, i + 2).join(' ')};
    const dragRow = (c, y) => {const r = row(c); at(r, 'pointerdown', 20, yOf(c) + 21); at(r, 'pointermove', 20, y); const hint = $('#grid .rdl')?.textContent || ''; at(r, 'pointerup', 20, y); row(c).click(); return hint};
    const id = row('M3').dataset.id, mk = () => $(`#grid .mk[data-id="${id}"]`), left0 = mk().style.left, t0 = $('#tal').textContent;
    let hint = dragRow('M3', yOf('1.2.3') + 4); await settle();
    ok(hint === 'Between 1.2.2 and 1.2.3' && near('M3') === '1.2.2 M3 1.2.3' && row('M3').style.paddingLeft === row('1.2.1').style.paddingLeft && !isOpen(), 'dragging a milestone row between two tasks places it there, indented like a task');
    ok(row('M3').dataset.id === id && mk().style.left === left0 && $('#tal').textContent === t0, 'it keeps its code, its gate and the tallies');
    $('#undo').click(); await settle();
    ok(near('M3') === 'M2 M3 M4', 'one undo puts it back in its section');
    hint = dragRow('M3', yOf('1.2.3') + 4); await settle(); await saved();
    {const it = (await mplan()).data.items.find(i => i.id === id), pid = w.localStorage.getItem('planner.last');
      ok(it.parent === row('1.2').dataset.id && it.after === row('1.2.2').dataset.id, 'the place is saved as the row it follows');
      $$('#plans [data-plan]').find(p => p.dataset.plan !== pid).click(); await settle(); $(`#plans [data-plan="${pid}"]`).click(); await settle();
      ok(near('M3') === '1.2.2 M3 1.2.3', 'and it is still there after reopening the plan')}
    {const el = mk(), x = parseFloat(el.style.left) + 6, y = parseFloat(el.style.top) + 5, dy = (rows().indexOf(row('1.2.2')) - rows().indexOf(row('M3'))) * 42 - 10;
      at(el, 'pointerdown', x, y); at(el, 'pointermove', x, y + dy); hint = $('#grid .labels .rdl:not([hidden])')?.textContent || ''; at(w, 'pointerup', x, y + dy); await settle();
      ok(hint === 'Between 1.2.1 and 1.2.2' && near('M3') === '1.2.1 M3 1.2.2' && mk().style.left === left0, 'dragging its marker up moves it to the row under the pointer and keeps its gate')}
    row('M3').click(); await settle();
    await pick($('#f-pos'), '0');
    ok(near('M3') === '1.2 M3 1.2.1', 'Position in the editor moves it to the top of the feature');
    await pick($('#f-parent'), 'root'); await pick($('#f-pos'), '1');
    ok(near('M3') === '1.3.4 M3 2' && row('M3').style.paddingLeft === row('1').style.paddingLeft, 'Show under: Between objectives, then Position, puts it after objective 1 at the top level');
    row('1').querySelector('[data-tog]').click(); await settle();
    ok(near('M3') === '1 M3 2', 'collapsing the objective above leaves it showing');
    row('1').querySelector('[data-tog]').click(); await settle();
    await pick($('#f-parent'), '');
    ok(near('M3') === 'M2 M3 M4' && mk().style.left === left0, 'back in its section, it keeps its code and gate');
    $('#dr [data-act=close]').click(); await settle()}
  {const pe = $('#dr + .drh'), drw = () => d.documentElement.style.getPropertyValue('--drw'), saved = () => w.localStorage.getItem('planner.drw');
    pe.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true})); await settle();
    ok(drw() === '450px' && saved() === '450' && pe.getAttribute('aria-valuenow') === '450', 'Left arrow on the editor edge widens it and remembers the width');
    for (let i = 0; i < 2; i++) {at(pe, 'pointerdown', 0, 5); at(w, 'pointerup', 0, 5)} await settle();
    ok(drw() === '' && !saved() && pe.getAttribute('aria-valuenow') === '440', 'double-clicking the edge resets the default width')}

  // toolbar: tabs, zoom, full screen, what hides where
  $('#zm-in').click(); await settle();
  ok($('#zm-0').textContent === '110%' && w.localStorage.getItem('planner.mapzoom') === '1.1', 'zoom in shows the level and remembers it');
  $('#zm-0').click(); await settle();
  ok($('#zm-0').textContent === '100%', 'reset zoom returns to 100%');
  {const tb = [...$('.toolbar').children].map(e => e.id), at = id => tb.indexOf(id);
    ok(at('flt-btn') < at('vw-btn') && at('vw-btn') < at('add-btn') && at('add-btn') < at('undo'), 'the toolbar groups what you see (Filter, View) before what you change (Add, Undo)');
    $('.tabs [data-view=gantt]').click(); await settle();
    ok($('.zm>.seg').hidden && !$('#lgd-btn').hidden && !$('#ganttv').hidden && $('#board').hidden && $('#tab-gantt').getAttribute('aria-selected') === 'true' && $('#tab-gantt').tabIndex === 0 && $('#tab-map').tabIndex === -1, 'Gantt shows its panel; map zoom hides off the map; the legend stays');
    $('#tab-gantt').focus(); key('ArrowRight'); await settle();
    ok(!$('#relv').hidden && d.activeElement === $('#tab-rel'), 'arrow keys move along the view tabs and show the view');
    ok($('#flt-btn').hidden && $('#vw-btn').hidden && $('#flt-sep').hidden && $('#rows-sw').hidden, 'Filter, View and Rows are hidden on Releases, where they do not apply');
    $('.tabs [data-view=map]').click(); await settle();
    ok(!$('.zm>.seg').hidden && !$('#flt-btn').hidden && !$('#vw-btn').hidden && !$('#rows-sw').hidden, 'and come back on the map')}
  $('#fs-btn').click(); await settle();
  ok($('#app').classList.contains('fullmap') && $('#fs-btn').getAttribute('aria-pressed') === 'true', 'Full screen hides the sidebar and header');
  $('#fs-btn').click(); await settle();
  ok(!$('#app').classList.contains('fullmap'), 'and the button brings them back');
  $('#lgd-btn').click(); await settle();
  ok($('#lgd') && $('#lgd').dataset.view === 'map' && $('#lgd-on').textContent === 'Dependency map' && $$('#lgd section').length > 5, 'Legend opens for the map view');
  $('#lgd-x').click(); await settle();
  ok(!$('#lgd'), 'and closes from its button');
  // legend: opens from the toolbar (also in full screen), trims to the view, closes with Esc or a click outside
  {const shown = s => {let e = $(s); if (!e) return false; for (; e; e = e.parentElement) if (w.getComputedStyle(e).display === 'none') return false; return true};
    $('#fs-btn').click(); await settle(); $('#lgd-btn').click(); await settle();
    ok($('#lgd') && $('#lgd-btn').getAttribute('aria-expanded') === 'true' && shown('#lgd .b.blocked') && shown('#lgd .tp.SF'), 'Legend opens from the toolbar in full screen with map bars and link types');
    press('Escape', d.activeElement || d); await settle();
    ok(!$('#lgd') && $('#app').classList.contains('fullmap'), 'Esc closes the legend first, then full screen');
    press('Escape'); await settle();
    ok(!$('#app').classList.contains('fullmap'), 'Esc leaves full screen');
    $('[data-view=gantt]').click(); await settle(); $('#lgd-btn').click();
    // Radix starts listening for outside presses in a setTimeout(0) from the effect that also focuses the popover. Under
    // load that effect can run after a fixed sleep, so the press below went unheard; wait for the focus, then one task.
    await until(() => d.activeElement === $('#lgd'), 'focus on the legend');
    await settle();
    ok(shown('#lgd .tk.blk') && !shown('#lgd .tp.SF') && !shown('#lgd .b.blocked'), 'Legend in Gantt shows Gantt bars, not map links or bars');
    pclick($('#tal')); await settle();
    ok(!$('#lgd'), 'a click outside closes the legend')}
  {const k = $('#ganttv .tk[data-id]'), id = k.dataset.id; k.focus(); k.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle();
    ok(k.tabIndex === 0 && isOpen() && $('#dr .panel-hd h2').textContent.length && $$('#ganttv .tsum[tabindex="0"], #ganttv .tmk[tabindex="0"]').length > 1, `Enter on a focused Gantt bar opens it (${id})`);
    $('#dr [data-act=close]').click(); await settle()}
  // the Gantt's own collapse (#244): apart from the map's, not saved in the plan
  {const mrow = c => $$('#grid .labels > .lr').find(r => r.querySelector('.cd')?.textContent === c), grow = c => $$('#ganttv .tll').find(r => r.querySelector('.cd')?.textContent === c);
    const gcar = c => grow(c)?.querySelector('[data-gtog]'), has = c => !!grow(c);
    $('[data-view=map]').click(); await settle();
    mrow('1').querySelector('[data-tog]').click(); await settle();
    $('[data-view=gantt]').click(); await settle();
    ok(has('1.2') && gcar('1').getAttribute('aria-expanded') === 'true', 'objective 1 collapsed on the map still shows its rows on the Gantt');
    ok(gcar('1.2').getAttribute('aria-label').startsWith('Collapse 1.2 ') && gcar('1.2').tagName === 'BUTTON', 'Gantt row arrows are buttons named for their row');
    const n0 = $$('#ganttv .tll').length; gcar('1.2').click(); await settle();
    ok(!has('1.2.1') && $$('#ganttv .tll').length < n0 && gcar('1.2').getAttribute('aria-expanded') === 'false' && $('#ganttv .tsum[data-id="' + grow('1.2').dataset.id + '"]'), 'collapsing 1.2 on the Gantt hides its tasks and keeps its summary bar');
    ok(JSON.parse(w.localStorage.getItem('planner.gcol.' + w.localStorage.getItem('planner.last')) || '[]').includes(grow('1.2').dataset.id), 'and is remembered in this browser');
    const ms = $('#ganttv .tlsec [data-gtog="__ms"]'), mk0 = $$('#ganttv .tmk').length; ms.click(); await settle();
    ok($('#ganttv .tlsec [data-gtog="__ms"]').getAttribute('aria-expanded') === 'false' && $$('#ganttv .tmk').length === mk0, 'a collapsed Milestones section keeps its markers on its row');
    await viewItem('#exp');
    ok(has('1.2.1') && !$$('#ganttv [data-gtog][aria-expanded=false]').length, 'Expand all on the Gantt expands the Gantt');
    gcar('1').click(); await settle(); await viewItem('#col');
    ok(has('1.2') && !has('1.2.1') && gcar('1').getAttribute('aria-expanded') === 'true', 'Collapse features on the Gantt also expands objectives collapsed there');
    gcar('1').click(); await settle();
    grow('1').click(); await settle(); $('#add-btn').click(); await settle(); $('#add [data-add=task]').click(); await settle(); await saved();
    {const p1 = (await api('plans/' + $('#plans .rli.on').dataset.plan)).data, o1 = p1.items.find(i => i.id === grow('1').dataset.id);
      ok(o1.collapsed && !p1.msCollapsed, 'adding a task on the Gantt leaves the map\'s collapsed objective alone')}
    press('Escape'); await settle(); $('#undo').click(); await settle(); await saved();
    await viewItem('#exp');
    gcar('1.2').click(); await settle();
    $('[data-view=map]').click(); await settle();
    ok(!mrow('1.2') && mrow('1').querySelector('[data-tog]').getAttribute('aria-expanded') === 'false', 'the map keeps its own collapse');
    mrow('1').querySelector('[data-tog]').click(); await settle();
    ok(mrow('1.2') && mrow('1.2').querySelector('[data-tog]').getAttribute('aria-expanded') === 'true', 'and 1.2 collapsed on the Gantt is still expanded on the map');
    $('[data-view=gantt]').click(); await settle(); await viewItem('#col');
    const shut = () => $$('#ganttv [data-gtog][aria-expanded=false]').length, s0 = shut();
    $$('[data-rp]').find(b => b.dataset.rp).dispatchEvent(new w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 40})); await settle();
    $('#cm [data-cm=r-edit]').click(); await settle();
    ok(s0 > 0 && shut() < s0 && $('#ganttv').hidden === false, 'highlighting a release on the Gantt opens the Gantt rows holding its tasks');
    await viewItem('#exp')}
  $('[data-view=map]').click(); await settle();
  // milestones and externals: pin to a later gate, reset to auto, undo
  {const x2 = () => $$('#grid .xk').find(e => e.getAttribute('aria-label').startsWith('X2')), bar221 = () => barOf('2.2.1').style.left, left0 = bar221();
    x2().click(); await settle();
    $('#dr [data-act=mvr]').click(); await settle();
    ok(x2().getAttribute('aria-label').includes('pinned to the gate after step 1') && $('#dr [data-act=unpin]') && bar221() !== left0, 'Later gate pins an external item and pushes what waits on it');
    $('#dr [data-act=unpin]').click(); await settle();
    ok(!x2().getAttribute('aria-label').includes('pinned') && !$('#dr [data-act=unpin]') && bar221() === left0, 'Reset to auto clears the pin');
    $('#undo').click(); await settle();
    ok(x2().getAttribute('aria-label').includes('pinned'), 'undo restores the pin');
    $('#undo').click(); await settle();
    $('#dr [data-act=close]').click(); await settle()}

  // View menu: toggles are per-browser preferences
  $('#vw-btn').click(); await settle();
  ok($('#lines').getAttribute('aria-checked') === 'true' && $('#tags').getAttribute('aria-checked') === 'false' && $('#crit').getAttribute('aria-checked') === 'false', 'View shows lines on, tags and critical path off');
  $('#tags').click(); await settle();
  ok(!$('#vwl') && w.localStorage.getItem('planner.tags') === '1', 'Link tags turns on, is remembered, and closes the menu');
  $('#vw-btn').click(); await settle(); $('#lines').click(); await settle(); $('#vw-btn').click(); await settle();
  ok($('#tags').getAttribute('aria-disabled') === 'true' && w.localStorage.getItem('planner.lines') === '0', 'with Dependency lines off, Link tags waits for them');
  $('#lines').click(); await settle(); $('#vw-btn').click(); await settle(); $('#tags').click(); await settle();

  // Rows switch (#73): per viewer and per plan
  $('#rows-sw [data-rows=prio]').click(); await settle();
  ok($('#rows-sw [data-rows=prio]').getAttribute('aria-pressed') === 'true' && w.localStorage.getItem('planner.rows.' + w.localStorage.getItem('planner.last')) === 'prio', 'Rows: Priority is pressed and remembered for this plan');
  $('#vw-btn').click(); await settle();
  ok($('#exp').getAttribute('aria-disabled') === 'true' && $('#col').getAttribute('aria-disabled') === 'true', 'Priority rows have no objectives or features to expand or collapse');
  key('Escape'); await settle(); $('#rows-sw [data-rows=tree]').click(); await settle();

  // Add menu, keyboard first
  $('#add-btn').focus(); key('ArrowDown'); await settle();
  ok($('#add') && d.activeElement === $('#add [data-add=obj]'), 'ArrowDown opens the Add menu on its first item');
  // Radix moves focus in a timeout after each key, so the keys are spaced out (smoke.mjs sends them back to back).
  const keys = async (...ks) => {for (const k of ks) {key(k); await settle()}};
  await keys('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown');
  ok(d.activeElement === $('#add [data-add=ext]'), 'arrow keys move through the Add menu');
  await keys('Home', 'ArrowUp');
  ok(d.activeElement === $('#add [data-add=rel]'), 'arrow keys wrap around');
  key('Escape'); await settle();
  ok(!$('#add') && d.activeElement === $('#add-btn'), 'Esc closes the Add menu and returns focus');
  $('#add-btn').click(); await settle();
  ok(/^In 3\.2 Accreditation package$/.test($('#add [data-add=task] .msub').textContent) && /^In 3 Operational readiness$/.test($('#add [data-add=feat] .msub').textContent), 'Add > Feature and Task say where they will go');
  const id = w.localStorage.getItem('planner.last'), plan = () => api('plans/' + encodeURIComponent(id));
  const n0 = (await plan()).data.items.length;
  $('#add [data-add=obj]').click(); await saved();
  ok(!$('#add') && (await plan()).data.items.length === n0 + 1 && !$('#undo').disabled && isOpen() && d.activeElement === $('#f-name'), 'Add > Objective adds one and opens its editor, autosaves and can be undone');
  $('#undo').click(); await saved();
  ok((await plan()).data.items.length === n0, 'Undo takes it out again and saves');
  $('#add-btn').click(); await settle(); $('#add [data-add=rel]').click(); await settle();
  ok(!$('#relv').hidden && $('#relv .relp h2')?.textContent === 'R4' && $('#rail-rel-n').textContent === '4' && $('#rail-rel-l .rli.on .rln').textContent === 'R4', 'Add > Release opens the new release page, shown in the sidebar');
  $('#undo').click(); await settle();
  ok($('#relv .relp') === null && $$('#relv .rr').length === 3 && $('#rail-rel-n').textContent === '3' && $('#rail-rel-l .rli.on').dataset.rp === '', 'undoing it returns to the release list');
  $('#relv .rr').click(); await settle();
  ok($('#relv .relp h2')?.textContent === 'R0 Foundations' && $$('#relv .relp-t tbody tr').length > 0, 'clicking a release opens its page with its tasks');
  $$('#rail-rel-l [data-rp]')[2].click(); await settle();
  ok($('#relv .relp h2')?.textContent === 'R1 Ingest MVP' && $('#rail-rel-l .on')?.dataset.rp === $$('#rail-rel-l [data-rp]')[2].dataset.rp && !$('#relv').hidden, 'a release in the sidebar opens its page');
  $('#relv [data-act=rel-map]').click(); await settle();
  ok(!$('#board').hidden && $('#tab-map').getAttribute('aria-selected') === 'true' && isOpen() && $('#f-rdue'), 'Show on map focuses the release on the map');
  $('#dr [data-act=close]').click(); await settle();
  $('#relv [data-act=rel-back]')?.click();
  $('[data-view=rel]').click(); await settle();
  ok($('#flt-btn').hidden && $('#vw-btn').hidden && $('#flt-sep').hidden, 'Filter and View are hidden on Releases, where they do not apply');
  $('[data-view=map]').click(); await settle();
  ok(!$('#flt-btn').hidden && !$('#vw-btn').hidden, 'and come back on the map');

  // "+" on objective and feature rows; Add > Task and Feature go under the selection
  {const lc = r => r.querySelector('.cd').textContent, feat = $$('#grid .lr.feat')[1], fc = lc(feat), bars0 = $$('#grid .b').length;
    const plus = feat.querySelector('.lra');
    ok(plus && plus.getAttribute('aria-label') === `Add task to ${fc} ${feat.querySelector('.nm').textContent}` && !$('#grid .lr.task .lra'), 'feature rows have a labelled "+", task rows do not');
    // Adding focuses the name in a frame plus a timeout, after the map re-renders; a busy machine overruns a fixed sleep.
    plus.click(); await until(() => d.activeElement === $('#f-name'), 'focus on the new item\'s name');
    const rows = $$('#grid .lr'), nr = $('#grid .lr.on'), next = rows[rows.indexOf(nr) + 1];
    ok($$('#grid .b').length === bars0 + 1 && nr?.classList.contains('task') && lc(nr).startsWith(fc + '.') && !(next?.classList.contains('task') && lc(next).startsWith(fc + '.')) && d.activeElement === $('#f-name') && $('#f-name').value === 'New task', '"+" on a feature adds a task at its end and opens it with the name focused');
    $('#undo').click(); await settle();
    ok($$('#grid .b').length === bars0 && !$('#grid .lr.on') && !isOpen(), 'one undo removes the new task');
    const feats0 = $$('#grid .lr.feat').length;
    $('#grid .lr.obj .lra').click(); await settle();
    ok($$('#grid .lr.feat').length === feats0 + 1 && $('#grid .lr.feat.on') && $('#f-name').value === 'New feature', '"+" on an objective adds a feature');
    $('#undo').click(); await settle();
    $$('#grid .b').find(b => lc(b) === '2.2.1').click(); await settle();
    $('#add-btn').click(); await settle();
    ok($('#add [data-add=task] .msub').textContent.startsWith('In 2.2 ') && $('#add [data-add=feat] .msub').textContent.startsWith('In 2 '), 'Add > Task and Feature name where they will go, under the selection');
    $('#add [data-add=task]').click(); await settle();
    ok(lc($('#grid .lr.on')).startsWith('2.2.') && $('#f-parent').textContent.startsWith('2.2 '), 'Add > Task adds to the selected task\'s feature');
    $('#undo').click(); await settle();
    $('#flt-btn').click(); await settle(); $('#flt [data-fs=ready]').click(); await settle(); pclick($('#tal')); await settle();
    $('#grid .lr.feat .lra').click(); await settle();
    ok($('#grid .lr.task.on') && $('#toast') && $('#toast').textContent.includes('filter'), 'a task the filter would hide still shows, with a note');
    $('#undo').click(); await settle(); $('#fltsum [data-fp=all]').click(); await settle()}

  // milestones and externals shown under an objective or feature
  {const codes = sel => $$(sel).map(r => r.querySelector('.cd, .gcd')?.textContent), at = (l, c) => l.indexOf(c);
    const row = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c), tallies = () => $('#tal').textContent;
    let m = codes('#grid .lr');
    ok(at(m, 'X5') > at(m, '1.2.3') && at(m, 'X5') < at(m, '1.3') && row('X5').style.paddingLeft === row('1.2.1').style.paddingLeft, 'the sample shows X5 under feature 1.2, indented like a task');
    const t0 = tallies(), left0 = barOf('2.2.1').style.left, n0 = $$('#grid path.e').length;
    row('X2').click(); await settle();
    await pick($('#f-parent'), row('2.2').dataset.id);
    m = codes('#grid .lr');
    ok(at(m, 'X2') > at(m, '2.2.3') && at(m, 'X2') < at(m, '3') && row('X2').style.paddingLeft === row('2.2.1').style.paddingLeft, 'Show under moves an external to the end of a feature');
    ok(tallies() === t0 && barOf('2.2.1').style.left === left0 && $$('#grid path.e').length === n0, 'placement leaves steps, tallies and links unchanged');
    $('[data-view=grid]').click(); await settle();
    m = codes('#gridv tbody tr');
    ok(at(m, 'X2') > at(m, '2.2.3') && at(m, 'X2') < at(m, '3'), 'the grid shows it under the same feature');
    $('[data-view=gantt]').click(); await settle();
    m = codes('#ganttv .tll');
    ok(at(m, 'X2') > at(m, '2.2.3') && at(m, 'X2') < at(m, '3.1'), 'the Gantt shows it under the same feature');
    $('[data-view=map]').click(); await settle();
    row('2.2').querySelector('[data-tog]').click(); await settle();
    {const ri = $$('#grid .labels > .lr').indexOf(row('2.2')), rh = parseFloat(row('2.2').style.height);
      ok(!row('X2') && $$('#grid .xk').some(e => e.getAttribute('aria-label').startsWith('X2') && Math.abs(parseFloat(e.style.top) - (ri * rh + rh / 2 - 7)) < 1), 'collapsing the feature puts its marker on the feature row')}
    $('#undo').click(); await settle();
    m = codes('#grid .lr');
    ok(at(m, 'X2') < at(m, '1'), 'undo puts it back in the top section in one step');
    $('#dr [data-act=close]').click(); await settle();
    row('2.2').querySelector('[data-tog]').click(); await settle();
    row('1.2').click(); await settle();
    {const db = $('#dr [data-act=del]'); db.click(); await settle(); $('#dr [data-act=del]').click(); await settle()}
    m = codes('#grid .lr');
    const sc = () => $$('#grid .lr.feat .nm').some(n => n.textContent === 'Source connectors');
    ok(!sc() && at(m, 'X5') > -1 && at(m, 'X5') < at(m, '1') && $('#toast').textContent.includes('X5'), 'deleting a feature moves its external back to the top section');
    $('#undo').click(); await settle();
    m = codes('#grid .lr');
    ok(sc() && at(m, 'X5') > at(m, '1.2.3') && at(m, 'X5') < at(m, '1.3'), 'undo restores the feature with X5 under it')}

  // a pointer click outside the editor closes it, and the click still does its own job
  {const pclick2 = (el, x = 5, y = 5, x2 = x) => {fire(el, 'pointerdown', x, y); fire(el, 'pointerup', x2, y); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: x2, clientY: y}))};
    const rows = () => $$('#grid .labels .lr').length;
    await viewItem('#col'); const r0 = rows();
    $$('#grid .lr.feat')[0].click(); await settle();
    $('#vw-btn').click(); await settle(); pclick2($('#vwl #exp')); await settle();
    ok(!isOpen() && rows() > r0, 'clicking Expand all with the editor open closes it and expands the features');
    pclick2(barOf('2.1.1')); await settle(); pclick2(barOf('2.1.3')); await settle();
    ok(isOpen() && $('#dr .panel-hd h2').textContent.endsWith(' 2.1.3'), 'clicking another item switches the editor to it');
    pclick2(barOf('2.1.3')); await settle();
    ok(!isOpen(), 'clicking the open item again closes it');
    pclick2(barOf('2.1.3')); await settle();
    press('k', d, {ctrlKey: true}); await settle(); pclick2($('#qf')); await settle();
    ok(isOpen() && $('#qf'), 'a click in a dialog on top leaves the editor open');
    press('Escape', $('#qf-q')); await settle();
    const n = $('#f-notes'), n0 = n.value; typeTo(n, 'Typed before clicking away');
    pclick2($('#rail .brand')); await settle();
    ok(!isOpen() && !$('#dr').contains(d.activeElement), 'clicking the sidebar closes the editor (from a map item)');
    pclick2(barOf('2.1.3')); await settle();
    ok($('#f-notes').value === 'Typed before clicking away', 'notes typed before clicking away are saved');
    $('#undo').click(); await settle();
    ok($('#f-notes').value === n0, 'undo restores the notes');
    {const f = $('#f-notes'); typeTo(f, 'Notes mid-sentence'); f.setSelectionRange(6, 6); await saved();
      ok($('#f-notes') === f && f.value === 'Notes mid-sentence' && d.activeElement === f && f.selectionStart === 6 && $('#save').textContent.startsWith('Saved'), 'typing the notes survives the render after its autosave, with focus and caret');
      f.blur(); $('#undo').click(); await settle()}
    pclick2($('[data-view=grid]')); await settle();
    ok(!isOpen() && !$('#gridv').hidden, 'clicking a view tab closes the editor and switches the view');
    pclick2($('[data-view=map]')); await settle()}

  // quick edit: a click opens a popover with the main fields; Cmd/Ctrl+click, Shift+Enter or its panel button the drawer
  {const pc = (el, o = {}) => {fire(el, 'pointerdown'); fire(el, 'pointerup'); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: 5, clientY: 5, ...o}))};
    const qe = () => $('#qe'), rowOf = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c), id = barOf('2.1.3').dataset.id;
    w.localStorage.setItem('planner.clickopens', 'quick');
    pc(barOf('2.1.3')); await settle();
    ok(qe() && !isOpen() && $('#qe-h').textContent === 'Task 2.1.3' && d.activeElement === $('#q-name') && $('#grid .b.on')?.dataset.id === id, 'clicking a task bar opens quick edit on it, Name focused, with its chain still highlighted');
    ok(['q-name', 'q-status', 'q-owner', 'q-startBy', 'q-due', 'q-rel'].every(i => $('#qe #' + i)), 'quick edit holds name, status, owner, start by, due and release');
    const n0 = $('#q-name').value; typeTo($('#q-name'), 'Quick renamed'); await settle();
    ok(rowOf('2.1.3').querySelector('.nm').textContent === 'Quick renamed', 'typing a name in quick edit updates the map');
    await pick($('#q-status'), 'blocked'); await settle();
    ok($('#q-status').value === 'blocked' && barOf('2.1.3').classList.contains('blocked'), 'changing the status in quick edit updates the bar');
    $('#undo').click(); await settle(); $('#undo').click(); await settle();
    ok(rowOf('2.1.3').querySelector('.nm').textContent === n0 && !barOf('2.1.3').classList.contains('blocked') && qe(), 'undo takes back each quick edit change in one step, leaving quick edit open');
    $('#qe-min').click(); await settle();
    ok(qe() && !$('#qe #q-name') && $('#qe-min').getAttribute('aria-expanded') === 'false' && $('#grid .b.on')?.dataset.id === id && $$('#grid path.e.cl').length > 0, 'collapsing quick edit leaves its header, with the item and its chain still highlighted');
    $('#qe-min').click(); await settle();
    ok($('#qe #q-name') && $('#qe-min').getAttribute('aria-expanded') === 'true', 'expanding quick edit brings its fields back');
    // The autosave after the two Undos re-renders the map; let it land before reading focus.
    await saved(); press('Escape', $('#q-name')); await settle();
    ok(!qe() && !$('#grid .b.on') && d.activeElement === rowOf('2.1.3'), 'Esc closes quick edit and focus goes back to the item');
    pc(barOf('2.1.3')); await settle(); pc(barOf('2.1.3')); await settle();
    ok(!qe() && !isOpen(), 'clicking the open item again closes quick edit');
    pc(barOf('2.1.3')); await settle(); pc($('#tal')); await settle();
    ok(!qe() && !isOpen(), 'a click outside closes quick edit');
    pc(barOf('2.1.3')); await settle(); $('#qe-min').click(); await settle(); pc($('#tal')); await settle(); pc(barOf('2.1.3')); await settle();
    ok(qe() && $('#qe #q-name'), 'quick edit closed while collapsed opens expanded next time');
    pc($('#tal')); await settle();
    pc(barOf('2.1.3')); await settle(); $('#qe-full').click(); await settle();
    ok(!qe() && isOpen() && $('#f-name').value === n0 && d.activeElement === $('#f-name'), 'Open in panel swaps quick edit for the drawer on the same item');
    $('#dr [data-act=close]').click(); await settle(); $('#hist-btn').click(); await settle(); pc(barOf('2.1.3')); await settle();
    ok(qe() && $('#hist-btn').getAttribute('aria-pressed') === 'true', 'quick edit leaves History open');
    $('#qe-full').click(); await settle();
    ok(isOpen() && $('#hist-btn').getAttribute('aria-pressed') === 'false', 'moving it to the drawer closes History');
    $('#dr [data-act=close]').click(); await settle();
    pc(barOf('2.1.3'), {ctrlKey: true}); await settle();
    ok(!qe() && isOpen() && $('#f-name').value === n0, 'Ctrl+click opens the drawer directly');
    pc(barOf('2.1.3')); await settle();
    ok(!isOpen() && !qe(), 'a click on the item open in the drawer closes it');
    pc(barOf('2.1.3')); await settle(); pc(barOf('2.1.3'), {metaKey: true}); await settle();
    ok(!qe() && isOpen(), 'Cmd+click on the item in quick edit moves it to the drawer');
    $('#dr [data-act=close]').click(); await settle();
    pc($$('#grid .lr.feat')[0]); await settle();
    ok(!qe() && isOpen(), 'features still open in the drawer');
    $('#dr [data-act=close]').click(); await settle();
    const r = rowOf('2.1.3'); r.focus(); press('Enter', r); await settle();
    ok(qe() && d.activeElement === $('#q-name'), 'Enter on a focused map row opens quick edit');
    press('Escape', $('#q-name')); await settle(); r.focus(); press('Enter', r, {shiftKey: true}); await settle();
    ok(!qe() && isOpen() && d.activeElement === $('#f-name'), 'Shift+Enter on a focused map row opens the drawer');
    $('#dr [data-act=close]').click(); await settle();
    const ms = $$('#grid .mk')[0]; pc(ms); await settle();
    ok(qe() && $('#qe-h').textContent.startsWith('Milestone ') && $('#qe #q-due') && !$('#qe #q-rel'), 'a milestone opens quick edit with its own fields');
    press('Escape', $('#q-name')); await settle();
    $('[data-view=grid]').click(); await settle();
    const gn = $$('#gridv tr.task .rn')[0]; pc(gn); await settle();
    ok(qe() && !isOpen() && $('#qe-h').textContent.startsWith('Task '), 'clicking a task\'s row number in the Grid opens quick edit');
    press('Escape', $('#q-name')); await settle();
    $('[data-view=gantt]').click(); await settle();
    const k = $('#ganttv .tk[data-id]'); pc(k); await settle();
    ok(qe() && !isOpen(), 'clicking a Gantt bar opens quick edit');
    // Focus goes back to the row from the popover's close-autofocus, a timer after it unmounts; under load that can
    // land after a fixed sleep, so wait for it.
    press('Escape', $('#q-name'));
    for (let i = 0; i < 100 && !(!qe() && d.activeElement === $(`#ganttv .tll[data-id="${k.dataset.id}"]`)); i++) await settle();
    ok(!qe() && d.activeElement === $(`#ganttv .tll[data-id="${k.dataset.id}"]`), 'Esc in the Gantt returns focus to its row');
    $('[data-view=map]').click(); await settle();
    $('#app-set').click(); await settle();
    ok($('#ap-click [data-click=quick]').getAttribute('aria-pressed') === 'true', 'Settings > Map shows Clicking an item opens: Quick edit');
    $('#ap-click [data-click=panel]').click(); await settle();
    ok(w.localStorage.getItem('planner.clickopens') === 'panel' && $('#ap-click [data-click=panel]').getAttribute('aria-pressed') === 'true', 'Clicking an item opens: Full panel is kept in this browser');
    $('#ap-x').click(); await settle();
    pc(barOf('2.1.3')); await settle();
    ok(!qe() && isOpen(), 'with Full panel, a click opens the drawer');
    $('#dr [data-act=close]').click(); await settle()}

  // multi-select: Shift+click picks items for the bulk bar; each bulk action is one Undo step; Esc clears
  {const sc = (el, o = {}) => {fire(el, 'pointerdown'); fire(el, 'pointerup'); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: 5, clientY: 5, shiftKey: true, ...o}))};
    const pdata = async () => {await saved(); return (await api('plans/' + $('#plans .rli.on').dataset.plan)).data};
    const cnt = () => $('#bulk .bulk-n')?.textContent, ids = ['2.1.1', '2.1.2', '2.1.3'].map(c => barOf(c).dataset.id);
    const byId = (P, id) => P.items.find(i => i.id === id), undo = async () => {$('#undo').click(); await settle()};
    for (const c of ['2.1.1', '2.1.2', '2.1.3']) {sc(barOf(c)); await settle()}
    ok(cnt() === '3 selected' && $$('#grid .b.msel').length === 3 && $$('#grid .lr.msel').length === 3 && !isOpen() && !$('#qe'), 'Shift+click on three bars picks them: the bulk bar says 3 selected and they are marked');
    sc(barOf('2.1.2')); await settle();
    ok(cnt() === '2 selected' && !barOf('2.1.2').classList.contains('msel'), 'Shift+click on a picked bar takes it out');
    sc(barOf('2.1.2')); await settle();
    const blk0 = ['2.1.1', '2.1.2', '2.1.3'].map(c => barOf(c).classList.contains('blocked')).join();
    $('#bulk-st-btn').click(); await settle(); $('#bulk-st [data-st=blocked]').click(); await settle();
    ok(['2.1.1', '2.1.2', '2.1.3'].every(c => barOf(c).classList.contains('blocked')), 'Status > Blocked sets all three');
    await undo();
    ok(['2.1.1', '2.1.2', '2.1.3'].map(c => barOf(c).classList.contains('blocked')).join() === blk0 && cnt() === '3 selected', 'one Undo takes the bulk status back on all three, keeping the selection');
    const P0 = await pdata();
    $('#bulk-ow-btn').click(); await settle(); typeTo($('#bulk-ow-in'), 'Bulk owner'); $('#bulk-ow-go').click(); await settle();
    $('#bulk-rel-btn').click(); await settle(); $('#bulk-rel [data-rel="-"]').click(); await settle();
    $('#bulk-dt-btn').click(); await settle(); typeTo($('#bulk-dt-in'), '7'); $('#bulk-dt-late').click(); await settle();
    let P = await pdata();
    const shifted = ids.every(id => {const a = byId(P0, id), b = byId(P, id); return ['startBy', 'due'].every(f => !a[f] ? !b[f] : (Date.parse(b[f]) - Date.parse(a[f])) / 864e5 === 7)});
    ok(ids.every(id => byId(P, id).owner === 'Bulk owner' && byId(P, id).rel === '-') && shifted, 'Owner, Release > No release and Dates > Later by 7 days apply to every picked item');
    await undo(); await undo(); await undo(); P = await pdata();
    ok(ids.every(id => JSON.stringify(byId(P, id)) === JSON.stringify(byId(P0, id))), 'three Undos take back the three bulk actions');
    const links = Q => Q.items.reduce((n, i) => n + i.deps.length, 0);
    // picked order: 2.1.1, 2.1.3, then 2.1.2 (taken out and picked again)
    const ord = [ids[0], ids[2], ids[1]]; $('#bulk-chain').click(); await settle(); const say = $('#toast')?.textContent || ''; P = await pdata();
    ok(/^\d+ links? added/.test(say) && ord.slice(1).every((id, i) => byId(P, id).deps.some(l => l.id === ord[i]) || say.includes('loop')), 'Link in order makes each picked item wait on the one picked before it (' + say + ')');
    await undo(); P = await pdata();
    ok(links(P) === links(P0), 'one Undo takes back every link it added');
    const n0 = P.items.length; $('#bulk-del').click(); await settle();
    ok($('#bulk-del').textContent === 'Delete 3?' && $$('#grid .b').some(b => b.dataset.id === ids[0]), 'Delete asks for a second click first');
    $('#bulk-del').click(); await settle(); P = await pdata();
    ok(P.items.length === n0 - 3 && !$('#bulk'), 'the second click deletes all three and clears the selection');
    await undo(); P = await pdata();
    ok(P.items.length === n0, 'one Undo brings all three back');
    {press('Escape'); await settle();
      const T = P.items.filter(i => i.type === 'task' && $(`#grid .b[data-id="${i.id}"]`)), X = T.find(i => i.deps.some(l => T.some(t => t.id === l.id))), Y = X.deps.find(l => T.some(t => t.id === l.id)).id;
      const Z = T.find(i => i.id !== X.id && i.id !== Y && !i.deps.length && !T.some(t => t.deps.some(l => l.id === i.id))).id, bb = id => $(`#grid .b[data-id="${id}"]`);
      for (const id of [X.id, Z, Y]) {sc(bb(id)); await settle()}
      $('#bulk-chain').click(); await settle(); const say = $('#toast')?.textContent || ''; const Q = await pdata();
      ok(byId(Q, Z).deps.some(l => l.id === X.id) && !byId(Q, Y).deps.some(l => l.id === Z) && say.includes('loop'), 'Link in order skips a link that would close a loop through one it just added (' + say + ')');
      await undo(); press('Escape'); await settle()}
    sc(barOf('2.1.1')); await settle(); press('Escape'); await settle();
    ok(!$('#bulk') && !$$('#grid .msel').length, 'Esc clears the selection');
    press('a', d, {ctrlKey: true}); await settle();
    const pick = $$('#grid .labels .lr').filter(r => /\b(task|ms|ext)\b/.test(r.className)).length;
    ok(cnt() === `${pick} selected`, `Ctrl+A on the map picks every task, milestone and external shown (${pick})`);
    pclick(barOf('2.1.1')); await settle();
    ok(!$('#bulk') && isOpen(), 'a plain click opens the item and clears the selection');
    $('#dr [data-act=close]').click(); await settle();
    {const f = $('#q-name') || $('#ttl'); f.focus(); press('a', f, {ctrlKey: true}); await settle();
      ok(!$('#bulk'), 'Ctrl+A in a text field selects its text, not items'); f.blur()}
    $('[data-view=grid]').click(); await settle();
    const rn = $$('#gridv tr.task .rn'); sc(rn[0]); await settle(); sc(rn[3]); await settle();
    const all = $$('#gridv [data-open]'), a = all.indexOf(rn[0]), z = all.indexOf(rn[3]), want = all.slice(a, z + 1).filter(r => /\b(task|ms|ext)\b/.test(r.parentNode.className)).length;
    ok(cnt() === `${want} selected` && $$('#gridv tr.msel').length === want, `Shift+click on two Grid row numbers picks the range between (${want})`);
    press('Escape'); await settle();
    $('[data-view=gantt]').click(); await settle();
    const tk = $$('#ganttv .tk[data-id]'); sc(tk[0]); await settle(); sc(tk[1]); await settle();
    ok(cnt() === '2 selected' && $$('#ganttv .tk.msel').length === 2 && $$('#ganttv .tll.msel').length === 2, 'Shift+click picks Gantt bars too');
    press('Escape'); await settle();
    $('[data-view=map]').click(); await settle()}

  // context menus: right-click (or the ContextMenu key, Shift+F10, a long press) opens the target's own actions
  {const cm = (el, x = 40, y = 40) => {const e = new w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y}); el.dispatchEvent(e); return e};
    const hd = () => $('#cm .cm-hd')?.textContent, pick = async s => {$(s).click(); await settle()}, sub = async k => {$(`#cm [data-sub=${k}]`).click(); await settle()};
    const pdata = async () => {await saved(); return (await api('plans/' + $('#plans .rli.on').dataset.plan)).data};
    const rowOf = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c);
    w.localStorage.setItem('planner.clickopens', 'quick');
    let e = cm(barOf('2.1.3')); await settle();
    ok(e.defaultPrevented && $('#cm') && hd() === 'Task 2.1.3' && ['quick', 'panel', 'dep', 'after', 'del'].every(k => $(`#cm [data-cm=${k}],#cm [data-sub=${k}]`)) && $('#cm [data-sub=status]') && $('#cm [data-sub=rel]'), 'right-click on a task bar opens its menu: quick edit, panel, status, add dependency, add after, release, delete');
    await pick('#cm [data-cm=quick]'); await settle();
    ok(!$('#cm') && $('#qe') && $('#qe-h').textContent === 'Task 2.1.3', 'Quick edit in the menu opens quick edit');
    press('Escape', $('#q-name')); await settle();
    const blk0 = barOf('2.1.3').classList.contains('blocked');
    cm(barOf('2.1.3')); await settle(); await sub('status'); await pick('#cm-status [data-st=blocked]');
    ok(barOf('2.1.3').classList.contains('blocked'), 'Status > Blocked in the menu sets it');
    $('#undo').click(); await settle();
    ok(barOf('2.1.3').classList.contains('blocked') === blk0, 'and one Undo takes it back');
    cm(barOf('2.1.3')); await settle(); await pick('#cm [data-cm=panel]'); await settle();
    ok(isOpen() && $('#dr .panel-hd h2').textContent.endsWith(' 2.1.3'), 'Open in panel opens the drawer');
    $('#dr [data-act=close]').click(); await settle();
    let P0 = await pdata();
    cm(barOf('2.1.3')); await settle(); await pick('#cm [data-cm=after]'); await settle();
    let P = await pdata(), at = P.items.findIndex(i => i.id === barOf('2.1.3').dataset.id);
    ok(P.items.length === P0.items.length + 1 && P.items[at + 1].name === 'New task' && P.items[at + 1].parent === P.items[at].parent && isOpen() && $('#f-name').value === 'New task', 'Add a task after it puts a new task right after it, opened in the drawer');
    $('#dr [data-act=close]').click(); $('#undo').click(); await settle();
    cm(barOf('2.1.3')); await settle(); await sub('del');
    ok($('#cm-del [data-cm=del-yes]').textContent === 'Delete 2.1.3', 'Delete asks in a submenu first');
    const gone = barOf('2.1.3').dataset.id; await pick('#cm-del [data-cm=del-yes]');
    ok(!$(`#grid [data-id="${gone}"]`), 'and deletes from there');
    ok(d.activeElement?.matches('#grid .lr[data-id]') && d.activeElement.dataset.id !== gone, 'focus moves to the next row, not the page');
    {const tk = $('#grid a[href]'); if (tk) {const e2 = cm(tk); await settle(); ok(!e2.defaultPrevented && !$('#cm'), 'right-click on a ticket link keeps the browser menu')}}
    $('#undo').click(); await settle();
    ok(barOf('2.1.3'), 'Undo brings it back');
    // Add › Above or Below on a row (#219)
    {const codes = () => $$('#grid .labels>.lr').map(r => r.querySelector('.cd')?.textContent);
      P0 = await pdata();
      cm(rowOf('1.2.2')); await settle(); await sub('ins'); await pick('#cm-ins [data-ins=below]');
      ok(/^Below 1\.2\.2 /.test($('#cm-ins .cm-hd').textContent) && $$('#cm-ins [data-add]').length === 5, 'Add › on a row offers Above or Below and five kinds (' + $('#cm-ins .cm-hd').textContent + ')');
      await pick('#cm-ins [data-add=ms]');
      P = await pdata(); const nm = P.items.find(i => !P0.items.some(j => j.id === i.id)), cs = codes();
      ok(nm?.type === 'ms' && !nm.deps.length && rowOf(cs[cs.indexOf('1.2.2') + 1])?.dataset.id === nm.id, 'Add › Below › Milestone on 1.2.2 puts a milestone with no links right under it');
      ok($('#qe') && d.activeElement === $('#q-name'), 'and opens it in quick edit, ready to name');
      press('Escape', $('#q-name')); await settle(); $('#undo').click(); await settle();
      P = await pdata(); ok(P.items.length === P0.items.length && !$(`#grid [data-id="${nm?.id}"]`), 'one Undo removes it');
      const f12 = rowOf('1.2').dataset.id;
      cm(rowOf('1.2')); await settle(); await sub('ins'); await pick('#cm-ins [data-ins=above]');
      ok($('#cm-ins [data-add=task]').getAttribute('aria-disabled') === 'true' && /Use Below/.test($('#cm-ins [data-add=task]').textContent), 'Task above a feature row is greyed out with the reason');
      await pick('#cm-ins [data-add=feat]');
      ok(rowOf('1.3')?.dataset.id === f12 && /New feature/.test(rowOf('1.2').textContent) && isOpen() && d.activeElement === $('#f-name'), 'Add › Above › Feature on 1.2 puts a new feature before it, open in the panel');
      $('#dr [data-act=close]').click(); $('#undo').click(); await settle();
      ok(rowOf('1.2').dataset.id === f12, 'and Undo takes it away')}
    e = cm($('#ttl')); await settle();
    ok(!e.defaultPrevented && !$('#cm'), 'right-click in a text field keeps the browser menu');
    for (const c of ['2.1.1', '2.1.2']) {barOf(c).dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, shiftKey: true})); await settle()}
    cm(barOf('2.1.2')); await settle();
    ok(hd() === '2 selected' && $('#cm [data-cm=chain]') && $('#cm [data-cm=owner]'), 'right-click on a picked item opens the bulk actions');
    await pick('#cm [data-cm=clear]');
    ok(!$('#bulk'), 'Clear selection in the menu clears it');
    const lh = $('#grid .lnh'); cm(lh); await settle();
    ok(/→/.test(hd()) && $('#cm [data-sub=type]') && $('#cm [data-cm=lag]') && $('#cm [data-cm=unlink]'), 'right-click on a dependency line offers link type, lag and delete (' + hd() + ')');
    P0 = await pdata(); const links = Q => Q.items.reduce((n, i) => n + i.deps.length, 0);
    await pick('#cm [data-cm=unlink]'); P = await pdata();
    ok(links(P) === links(P0) - 1, 'Delete link removes that link');
    $('#undo').click(); await settle();
    cm($('#grid .ch[data-step="2"]')); await settle();
    ok(hd() === 'Step 2' && $('#cm [data-cm=st-reset]') && $('#cm [data-cm=st-all]'), 'right-click on a step header offers its width actions');
    press('Escape', $('#cm')); await settle();
    cm($('#grid .chart'), 600, 600); await settle();
    ok($('#cm [data-sub=add]') && $('#cm [data-cm=zin]') && !hd(), 'right-click on empty map space offers Add and zoom');
    await pick('#cm [data-cm=zin]');
    ok($('#zm-0').textContent === '110%', 'Zoom in from the menu zooms the map');
    $('#zm-0').click(); await settle();
    const o = $$('#grid .lr.obj')[0]; cm(o); await settle();
    ok($('#cm [data-cm=add]').textContent === 'Add a feature' && $('#cm [data-cm=fold]') && !$('#cm [data-cm=quick]'), 'an objective row offers Add a feature and Collapse');
    press('Escape', $('#cm')); await settle();
    cm($('#plans [data-plan]')); await settle();
    ok(['p-open', 'p-rename', 'p-dup', 'p-json', 'p-arch'].every(k => $(`#cm [data-cm=${k}]`)), 'right-click on a plan in the sidebar offers open, rename, duplicate, export and archive');
    await pick('#cm [data-cm=p-rename]'); await settle();
    ok(d.activeElement === $('#ttl'), 'Rename puts the cursor in the plan name');
    $('#ttl').blur();
    cm($$('[data-rp]').find(b => b.dataset.rp)); await settle();
    ok(['r-page', 'r-edit', 'r-map'].every(k => $(`#cm [data-cm=${k}]`)) && $('#cm [data-sub=del]'), 'right-click on a release offers its page, edit and delete');
    await pick('#cm [data-cm=r-page]');
    ok(!$('#relv').hidden && $('#relv .relp'), 'Open release page shows the release page');
    $('[data-view=map]').click(); await settle();
    const r = rowOf('2.1.3'); r.focus(); press('F10', r, {shiftKey: true}); await settle();
    ok(hd() === 'Task 2.1.3', 'Shift+F10 on a focused row opens its menu');
    press('Escape', d.activeElement); await settle();
    ok(!$('#cm') && d.activeElement === r, 'Esc closes it and focus goes back to the row');
    press('ContextMenu', r); await settle();
    ok(hd() === 'Task 2.1.3', 'the ContextMenu key opens it too');
    press('Escape', d.activeElement); await settle();
    {const t = barOf('2.1.1'); const pd = new PE('pointerdown', {bubbles: true, cancelable: true, clientX: 50, clientY: 50, isPrimary: true}); if (pd.pointerType !== 'touch') Object.defineProperty(pd, 'pointerType', {value: 'touch'});
      t.dispatchEvent(pd); await settle();
      ok(hd() === 'Task 2.1.1', 'a long press on touch opens the menu');
      t.dispatchEvent(new PE('pointerup', {bubbles: true})); t.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true})); await settle();
      ok(hd() === 'Task 2.1.1' && !$('#qe'), 'lifting the finger after the long press keeps the menu and opens nothing');
      press('Escape', d.activeElement); await settle()}
    $('[data-view=gantt]').click(); await settle();
    cm($('#ganttv .tk[data-id]')); await settle();
    ok(/^Task /.test(hd()), 'right-click on a Gantt bar opens its menu');
    press('Escape', d.activeElement); await settle();
    $('[data-view=grid]').click(); await settle();
    cm($$('#gridv tr.task td[data-k=owner]')[0]); await settle();
    ok(/^Task /.test(hd()), 'right-click on a Grid row opens its menu');
    press('Escape', d.activeElement); await settle();
    $('[data-view=map]').click(); await settle();
    w.localStorage.setItem('planner.clickopens', 'panel')}

  // undo
  {const name0 = $('#grid .lr.task .nm').textContent;
    $('#grid .lr.task').click(); await settle();
    const f = $('#f-name'); typeTo(f, 'Renamed by smoke test'); f.dispatchEvent(new w.Event('change', {bubbles: true})); await settle();
    $('#dr [data-act=close]').click(); await settle();
    ok($('#grid .lr.task .nm').textContent === 'Renamed by smoke test', 'editing a name updates the map');
    $('#undo').click(); await settle();
    ok($('#grid .lr.task .nm').textContent === name0, 'undo restores it')}

  // A download confirms itself (csvText's formula guard is pinned by web/test/export.test.ts)
  {const co = w.URL.createObjectURL, click = w.HTMLAnchorElement.prototype.click;
    const grab = async m => {let blob; w.URL.createObjectURL = b => {blob = b; return 'blob:smoke'}; $('#more-btn').click(); await settle(); $(`#more [data-m=${m}]`).click(); await settle();
      const text = await new Promise(r => {const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(blob)}); return text.split(/\r?\n/).flatMap(l => l.split(','))};
    w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () {};
    await grab('csv');
    w.URL.createObjectURL = co; w.HTMLAnchorElement.prototype.click = click;
    ok(/Downloaded relyk-chains-/.test($('#toast')?.textContent ?? '') && $('#toast').textContent.length < 60, 'a download confirms itself with a short toast naming the file');
    // Map export (#334). jsdom has no layout or canvas, so the map gets a size and the canvas a stand-in; this checks
    // the map becomes an SVG <foreignObject> image holding its rows and the PNG blob is saved. Real drawing is checked in Chromium.
    {const g = $('#grid'), I = w.Image, gc = w.HTMLCanvasElement.prototype.getContext, tb = w.HTMLCanvasElement.prototype.toBlob, got = {};
      Object.defineProperty(g, 'offsetWidth', {configurable: true, value: 1200}); Object.defineProperty(g, 'offsetHeight', {configurable: true, value: 800});
      w.Image = class {set src(s) {got.src = s; setTimeout(() => this.onload())}};
      w.HTMLCanvasElement.prototype.getContext = function () {return {scale() {}, drawImage() {}}};
      w.HTMLCanvasElement.prototype.toBlob = function (cb, type) {got.size = [this.width, this.height]; cb(new w.Blob(['png'], {type}))};
      w.URL.createObjectURL = b => {got.blob = b; return 'blob:smoke'}; w.HTMLAnchorElement.prototype.click = function () {got.name = this.download};
      $('#more-btn').click(); await settle(); $('#more [data-m=pngl]').click(); await until(() => got.name, 'the map PNG download');
      w.Image = I; w.HTMLCanvasElement.prototype.getContext = gc; w.HTMLCanvasElement.prototype.toBlob = tb; w.URL.createObjectURL = co; w.HTMLAnchorElement.prototype.click = click;
      delete g.offsetWidth; delete g.offsetHeight;
      const svg = decodeURIComponent(got.src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
      ok(got.blob?.type === 'image/png' && /^relyk-chains-.+-map\.png$/.test(got.name) && got.size.join() === '2400,1600', 'Export map > Image saves the whole map as a PNG at 2× (' + got.name + ')');
      ok(svg.includes('<foreignObject') && svg.includes('class="lr task') && /<symbol[^>]*id="i-/.test(svg), 'the map image is its rows, styles and icons in an SVG foreignObject')}
    $('#vw-btn').click(); await settle();
    ok(['exp', 'col', 'unnudge', 'vw-find'].every(id => $(`#vwl #${id} svg`)), 'every action in the View menu has an icon'); $('#vw-btn').click(); await settle();
    $('#add-btn').click(); await settle();
    ok(['obj', 'feat', 'task', 'ms', 'ext', 'rel'].every(k => $(`#add [data-add=${k}] :is(svg, .cm-mk)`)), 'the Add menu marks each kind'); $('#add-btn').click(); await settle();
  }

  // grid and gantt (smoke.mjs 433-442, 458-464, 628-631)
  $('[data-view=grid]').click(); await settle();
  ok($$('#gridv tbody tr').length > 20, 'grid view renders rows');
  {const n = $$('#gridv thead th').length, short = $$('#gridv tbody tr').filter(r => [...r.cells].length < n - 2 || [...r.cells].reduce((s, c) => s + c.colSpan, 0) !== n);
    ok(!short.length && $('#gridv tr.addr') && $('#gridv tr.lane'), 'every Grid row, add and lane rows too, has a cell per column so the column lines run through it');}
  {const tab = (o = {}) => {const e = new w.KeyboardEvent('keydown', {key: 'Tab', bubbles: true, cancelable: true, ...o}); $('#gridv').dispatchEvent(e); return e.defaultPrevented};
    $$('#gridv td[data-k]').at(-1).click(); await settle(); const outEnd = !tab(); await settle(); const backEnd = tab({shiftKey: true}); await settle();
    $$('#gridv td[data-k]')[0].click(); await settle(); const outStart = !tab({shiftKey: true}); await settle(); const on = tab(); await settle();
    ok(outEnd && backEnd && outStart && on, 'Tab past the last grid cell, or Shift+Tab before the first, leaves the Grid; inside it moves between cells');
    $('#gridv').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await settle()}
  // Dragging from a Grid cell (#192) holds the plus cursor at document level until release or cancel
  {const at = (el, type) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, isPrimary: true}));
    const has = () => d.documentElement.classList.contains('gtdrag'), ro = $('#gridv td.ro[data-k]');
    at($('#gridv td.ed[data-k]'), 'pointerdown'); const on = has(); at(w, 'pointerup'); const offUp = !has();
    at(ro, 'pointerdown'); const onRo = has(); at(w, 'pointercancel');
    ok(on && offUp && onRo && !has(), 'a press on a Grid cell puts the drag cursor class on the document, and release or cancel removes it')}
  // Grid Name column width (#91): drag the header's right edge, arrow keys, double-click to reset; a press there
  // selects no cell and doesn't close the editor
  {const at = (el, type, x) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 5, isPrimary: true}));
    const edge = () => $('#gridv th.nmc .gnw'), gw = () => parseFloat($('#gridv').style.getPropertyValue('--gnw')), saved = () => w.localStorage.getItem('planner.gnw');
    const dragTo = async x => {at(edge(), 'pointerdown', 320); at(edge(), 'pointermove', x); await settle(); at(w, 'pointerup', x); at(edge(), 'click', x); await settle()};
    const dblPress = async () => {for (let i = 0; i < 2; i++) {at(edge(), 'pointerdown', 0); at(w, 'pointerup', 0); at(edge(), 'click', 0)} await settle()};
    ok(gw() === 320 && edge().getAttribute('role') === 'separator' && edge().getAttribute('aria-label') === 'Name column width', 'the Grid Name column is 320px with a labelled resize edge');
    $('#gridv td.rn[data-open]').click(); await settle();
    await dragTo(420);
    ok(gw() === 420 && saved() === '420' && edge().getAttribute('aria-valuenow') === '420' && !$('#gridv td.gsel, #gridv td.editing') && isOpen(), 'dragging the Name edge widens the column and remembers it, without selecting a cell or closing the editor');
    edge().focus(); edge().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true})); await settle();
    ok(gw() === 410 && d.activeElement === edge() && !$('#gridv td.gsel'), 'Left arrow on the focused edge narrows it and keeps focus');
    $('#gridv [data-sort=prio]').click(); await settle();
    ok(gw() === 410 && edge().getAttribute('aria-valuenow') === '410', 'the width survives a re-render');
    $('#gridv [data-sort=prio]').click(); await settle(); $('#gridv [data-sort=prio]').click(); await settle();
    await dragTo(0);
    ok(gw() === 160 && saved() === '160', 'the Name column stops at 160px');
    await dblPress();
    ok(gw() === 320 && !saved() && isOpen(), 'double-clicking the edge resets it to 320px and keeps the editor open');
    $('#dr [data-act=close]').click(); await settle()}
  // A column drag released off the headers gets no click; the next sort click must still sort.
  {const th = $('#gridv th[data-col=prio]'); d.elementFromPoint = () => d.body;
    fire(th, 'pointerdown', 100, 5); fire(th, 'pointermove', 140, 5); fire(th, 'pointerup', 140, 5); await settle(); delete d.elementFromPoint;
    pclick($('#gridv [data-sort=due]')); await settle();
    ok($('#gridv th[data-col=due]').getAttribute('aria-sort') === 'ascending', 'a sort click after a column drag that dropped nowhere still sorts');
    $('#gridv [data-sort=due]').click(); await settle(); $('#gridv [data-sort=due]').click(); await settle()}
  {const cell = (c, k) => $$(`#gridv td[data-k=${k}]`).find(t => t.parentNode.querySelector('.gcd')?.textContent === c);
    const typeIn = async (td, v) => {td.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle(); const inp = td.querySelector('input'); Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(inp, v); inp.dispatchEvent(new w.Event('input', {bubbles: true})); await settle(); inp.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await settle()};
    ok(cell('1.1.3', 'deps').textContent === '1.1.2 FF', 'grid dependencies show the ID and link type');
    await typeIn(cell('1.1.2', 'key'), 'UDM-1031');
    ok(cell('1.1.2', 'key').textContent === 'UDM-1031' && $('#gridv td.gsel')?.dataset.k === 'key' && $('#gridv td.gsel') === cell('1.1.3', 'key'), 'a ticket key typed in the grid saves, and Enter moves down a row');
    await typeIn(cell('1.1.3', 'deps'), 'udm-1031 ss');
    ok(cell('1.1.3', 'deps').textContent === '1.1.2 SS', 'typing a key and link type in the grid links to it');
    await typeIn(cell('1.1.3', 'sprint'), ' Sprint 9 '); await saved();
    ok(cell('1.1.3', 'sprint').textContent === 'Sprint 9' && (await mplan()).data.items.some(i => i.sprint === 'Sprint 9'), 'a sprint typed in the Grid saves on the task, trimmed (#336)');
    {const g = $('#gridv'), lastK = $$('#gridv th[data-col]').at(-1).dataset.col, key = k => g.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
      for (let i = 0; i < 40 && $('#gridv td.gsel')?.dataset.k !== lastK; i++) {key('ArrowRight'); await settle()}
      const td = $('#gridv td.gsel'); td.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      const inp = td.querySelector('input') ?? $('.gnote textarea'), P = inp?.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement : w.HTMLInputElement;
      if (inp) {Object.getOwnPropertyDescriptor(P.prototype, 'value').set.call(inp, 'Reached #344'); inp.dispatchEvent(new w.Event('input', {bubbles: true})); inp.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Tab', bubbles: true, cancelable: true})); await settle()}
      ok(td.dataset.k === lastK && td.textContent.includes('Reached #344'), `the Grid's last column (${lastK}) is reached with the keyboard and edited`);
      $('#undo').click(); await settle()}
    const nm = cell('1.1.3', 'name'); nm.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
    const inp = nm.querySelector('input'); Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(inp, 'Changed'); inp.dispatchEvent(new w.Event('input', {bubbles: true})); await settle();
    inp.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await settle();
    ok(!cell('1.1.3', 'name').textContent.includes('Changed') && !$('#gridv td.editing'), 'Esc leaves a cell editor without saving');
    {const st = cell('1.1.3', 'status'); st.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      ok(st.querySelector('.sel') && opts().join() === 'todo,doing,done,blocked', 'a Grid status cell opens its list of statuses at once');
      $$('.sel-m [role=option]').find(o => o.dataset.v === 'blocked').click(); await settle();
      ok(cell('1.1.3', 'status').textContent.includes('Blocked') && !$('#gridv td.editing') && !$('.sel-m') && d.activeElement?.closest('#gridv'), 'clicking a status in the list saves it, closes the cell editor and keeps focus in the Grid');
      const s2 = cell('1.1.3', 'status'); s2.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      key('ArrowUp'); await settle(); key('Enter'); await settle();
      ok(!$('.sel-m') && cell('1.1.3', 'status').textContent.includes('Done') && $('#gridv td.gsel')?.dataset.k === 'status' && $('#gridv td.gsel') !== cell('1.1.3', 'status'), 'Enter in a Grid status list picks and moves down a row');
      cell('1.1.3', 'status').dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      key('Tab'); await settle();
      ok(!$('.sel-m') && !$('#gridv td.editing') && $('#gridv td.gsel')?.dataset.k !== 'status' && d.activeElement?.closest('#gridv'), 'Tab in a Grid status list moves to the next cell');
      const dd = cell('1.1.3', 'due'); dd.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      const di = dd.querySelector('input'); setVal(di, '12/5/26'); di.dispatchEvent(new w.Event('input', {bubbles: true})); di.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle();
      ok(cell('1.1.3', 'due').textContent === 'Dec 5' && !$('#gridv td.editing'), 'a Grid date cell takes 12/5/26 on Enter');
      cell('1.1.3', 'due').dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      const d2 = cell('1.1.3', 'due').querySelector('input'); setVal(d2, '2026-02-30'); d2.dispatchEvent(new w.Event('input', {bubbles: true})); d2.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle();
      ok(cell('1.1.3', 'due').textContent === 'Dec 5', 'a Grid date cell refuses a day that does not exist')}
    for (let i = 0; i < 5; i++) $('#undo').click(); await settle();
    ok(cell('1.1.2', 'key') && cell('1.1.3', 'deps').textContent === '1.1.2 FF', 'undo takes the grid edits back one at a time')}
  {const cell = (c, k) => $$(`#gridv td[data-k=${k}]`).find(t => t.parentNode.querySelector('.gcd')?.textContent === c);
    const nt = () => cell('1.1.3', 'notes'), ta = () => d.querySelector('.gnote textarea'), kd = (k, o = {}) => ta().dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...o}));
    const put = v => {Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value').set.call(ta(), v); ta().dispatchEvent(new w.Event('input', {bubbles: true}))};
    const three = 'First line\nsecond line\nthird line';
    nt().dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
    ok(ta() && d.activeElement === ta(), 'editing a Grid note opens a focused text area');
    put(three); const ev = new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}); ta().dispatchEvent(ev); await settle();
    ok(ta() && !ev.defaultPrevented, 'Enter in the notes box adds a line instead of saving');
    kd('Enter', {ctrlKey: true}); await settle();
    ok(!ta() && nt().dataset.tip === three && nt().querySelector('.gnm')?.textContent === '+2 lines' && nt().textContent.startsWith('First line'), 'Ctrl+Enter saves a three-line note with its line breaks; the cell shows the first line, then a "+2 lines" marker and the full note as its hint');
    nt().dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
    ok(ta().value === three, 'the notes box shows the whole note');
    put(three.replace('second', 'other')); kd('Escape'); await settle();
    ok(!ta() && nt().dataset.tip === three, 'Esc leaves the notes box without saving');
    nt().dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle(); put(three.replace('second', '2nd')); kd('Tab'); await settle();
    ok(nt().dataset.tip === three.replace('second', '2nd'), 'Tab saves an edited note and keeps every line break');
    $('#undo').click(); await settle();
    ok(nt().dataset.tip === three, 'Undo takes a Grid note edit back in one step');
    $('#gridv [data-gwrap]').click(); await settle();
    ok($('#gridv .gt.gwrap') && nt().textContent === three && !nt().dataset.tip && w.localStorage.getItem('planner.gnotes') === '1', 'Wrap in the Notes header shows full notes and is remembered in the browser');
    $('#gridv [data-gwrap]').click(); await settle();
    ok(!$('#gridv .gt.gwrap') && w.localStorage.getItem('planner.gnotes') === '0', 'Wrap again goes back to first lines')}
  {const codes = sel => $$(sel).map(r => r.querySelector('.cd, .gcd')?.textContent);
    const g = codes('#gridv tbody tr');
    ok(g.indexOf('X5') > g.indexOf('1.2.3') && g.indexOf('X5') < g.indexOf('1.3'), 'the grid shows an external under its feature');
    $('#gridv [data-tog]:not(.nmc)').click(); await settle();
    ok($$('#gridv tbody tr').length < g.length, 'a caret collapses an objective in the grid');
    $('#gridv [data-tog]:not(.nmc)').click(); await settle();
    $('#gridv td.rn[data-open]').click(); await settle();
    ok(!$('#gridv').hidden, 'a row number opens the row (the grid stays)');
    $('[data-view=gantt]').click(); await settle();
    ok($('#ganttv').innerHTML.length > 1000 && $$('#ganttv .tll').length > 20 && $('#ganttv .tk[data-tdrag]') && $('#ganttv .tsum') && $('#ganttv .tmk'), 'gantt view renders rows, bars, summaries and markers');
    const t = codes('#ganttv .tll');
    ok(t.indexOf('X5') > t.indexOf('1.2.3') && t.indexOf('X5') < t.indexOf('1.3'), 'the Gantt shows it under the same feature');
    $('#ganttv [data-tl=z-months]').click(); await settle();
    ok($('#ganttv [data-tl=z-months]').getAttribute('aria-pressed') === 'true' && $$('#ganttv .tlu.up').length > 0, 'the Gantt timescale switches to months');
    $('#ganttv [data-tl=z-weeks]').click(); await settle()}
  $('[data-view=map]').click(); await settle();

  // Grid views (#187): hide Notes and sort by Due, save it as my view, reload, share it, filter and group, back to Default
  {$('[data-view=grid]').click(); await settle();
    const heads = () => $$('#gridv thead th').map(th => th.dataset.col || (th.classList.contains('nmc') ? 'name' : '')).filter(Boolean).join();
    const h0 = heads(), pid = w.localStorage.getItem('planner.last'), btn = () => $('#gv-btn').textContent;
    ok(btn().includes('Default') && !btn().includes('edited') && h0.startsWith('name,') && h0.includes('notes') && !$('#gvchips') && $('#gridv tr.addr'), 'the Grid opens on the Default view: every column and the breakdown');
    $('#gvf-btn').click(); await settle(); $('#gvf [data-fs=done]').click(); await settle();
    ok($('#flt-btn').hidden && !$('#gvf [data-gvf^="status:"]') && $('#gvf-btn .cnt')?.textContent === '1' && !$$('#gridv td[data-k=status]').some(t => t.textContent.includes('Done')), 'on the Grid there is one Filter: in Default its one Status list is the status filter, and unticking Done hides done tasks');
    $('#gvf [data-fs=done]').click(); await settle(); $('#gvf-btn').click(); await settle();
    $('[data-view=map]').click(); await settle(); const mapFlt = !$('#flt-btn').hidden; $('[data-view=grid]').click(); await settle();
    ok(mapFlt, 'the toolbar Filter is back on the map');
    $('#gvc-btn').click(); await settle(); $('#gvc [data-gvc=notes]').click(); await settle();
    ok(!heads().includes('notes') && btn().includes('Default · edited') && !$('#gv-save') && $('#gv-saveas') && $('#gv-discard'), 'unticking Notes hides the column and marks Default edited; Default can\'t be saved over, only saved as a new view');
    $('#gvc-btn').click(); await settle();
    $('#gridv [data-sort=due]').click(); await settle();
    const dues = () => $$('#gridv td[data-k=due] [data-tip]').map(s => s.dataset.tip);
    ok($('#gridv th[data-col=due]').getAttribute('aria-sort') === 'ascending' && !$('#gridv tr.addr') && dues().length > 2 && dues().every((x, i, a) => !i || a[i - 1] <= x), 'clicking the Due header sorts every row by due date as one flat list');
    $('#gv-saveas').click(); await settle(); typeTo($('#gv-name'), 'Due soon'); $('#gv-ok').click(); await settle();
    const mine = JSON.parse(w.localStorage.getItem('planner.gviews.' + pid) || '[]'), vid = mine[0]?.id;
    ok(btn().includes('Due soon') && !btn().includes('edited') && mine.length === 1 && mine[0].name === 'Due soon' && w.localStorage.getItem('planner.gview.' + pid) === vid && !(await saved(), (await api('plans/' + pid)).data.gridViews), 'Save as new keeps it in my views in this browser, opens it and leaves the plan alone');
    // A reload: a fresh page on this browser's storage reopens the view.
    {let ld3; const keep = Object.fromEntries(['planner.user', 'planner.last', 'planner.gviews.' + pid, 'planner.gview.' + pid].map(k => [k, w.localStorage.getItem(k)]));
      const dom3 = new JSDOM(html, {url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w3) {
        w3.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}}; w3.Element.prototype.scrollIntoView = () => {}; w3.scrollTo = () => {};
        w3.fetch = (u, o) => fetch(new URL(u, base), o); for (const [k, v] of Object.entries(keep)) w3.localStorage.setItem(k, v); instrument(w3); ld3 = new Promise(r => w3.addEventListener('load', r))}});
      const w3 = dom3.window, $3 = s => w3.document.querySelector(s); await ld3; await until(() => $3('[data-view=grid]'), 'the second page');
      $3('[data-view=grid]').click(); await settle();
      ok($3('#gv-btn')?.textContent.includes('Due soon') && !$3('#gridv th[data-col=notes]') && $3('#gridv th[data-col=due]')?.getAttribute('aria-sort') === 'ascending', 'after a reload the Grid reopens the last view used, without Notes and sorted by Due');
      w3.close()}
    $('#gv-btn').click(); await settle(); $('#gv-share').click(); await settle(); await saved();
    {const P = (await api('plans/' + pid)).data, g = P.gridViews?.[0];
      ok(g?.id === vid && g.name === 'Due soon' && !g.cols.some(c => c.k === 'notes') && g.sort[0]?.k === 'due' && !JSON.parse(w.localStorage.getItem('planner.gviews.' + pid)).length, 'Share with the plan moves the view into the plan JSON')}
    $('#gvf-btn').click(); await settle(); typeTo($('#gvf-text'), 'zz-no-such-item'); await settle(); $('#gvf-btn').click(); await settle();
    ok($('#gvchips [data-gvchip=text]') && !$('#gridv td[data-k=name]') && btn().includes('Due soon · edited'), 'a text filter shows as a chip and hides every row that doesn\'t match');
    $('#gvchips [data-gvchip=text]').click(); await settle();
    ok(!$('#gvchips') && $$('#gridv td[data-k=name]').length > 5 && !btn().includes('edited'), 'removing the chip shows the rows again');
    $('#gvg-btn').click(); await settle(); $('#gvg-owner').click(); await settle();
    const gh = $$('#gridv tr.gh'), n1 = $$('#gridv td[data-k=name]').length;
    ok(gh.length > 1 && gh[0].querySelector('.ghn').textContent !== '', 'Group by Owner puts a heading with a count over each owner\'s rows');
    gh[0].querySelector('[data-gh]').click(); await settle();
    ok($$('#gridv td[data-k=name]').length < n1 && $('#gridv tr.gh [data-gh]').getAttribute('aria-expanded') === 'false', 'a group heading collapses its rows');
    $('#gvg-btn').click(); await settle(); $('#gvg-sprint').click(); await settle();
    {const hs = $$('#gridv tr.gh').map(h => h.textContent);
      ok(hs.length > 1 && /^Sprint \d/.test(hs[0]) && hs[hs.length - 1].includes('No sprint'), 'Group by Sprint heads each sprint, then the rows with none (#336): ' + hs.join(' | '))}
    $('#gv-discard').click(); await settle();
    // Save, rename, make private, save as shared and delete a shared view, each landing where it should.
    {const plan = async () => (await saved(), (await api('plans/' + pid)).data.gridViews), mineLS = () => JSON.parse(w.localStorage.getItem('planner.gviews.' + pid) || '[]');
      $('#gvc-btn').click(); await settle(); $('#gvc [data-gvc=notes]').click(); await settle(); $('#gvc-btn').click(); await settle();
      $('#gv-save').click(); await settle();
      ok(!btn().includes('edited') && (await plan())?.[0]?.cols.some(c => c.k === 'notes'), 'Save writes the change into the shared view in the plan');
      $('#gv-btn').click(); await settle(); $('#gv-ren').click(); await settle(); typeTo($('#gv-name'), 'Due later'); $('#gv-ok').click(); await settle();
      ok(btn().includes('Due later') && (await plan())?.[0]?.name === 'Due later', 'Rename renames the shared view in the plan');
      $('#gv-btn').click(); await settle(); $('#gv-share').click(); await settle();
      ok(btn().includes('Due later') && !(await plan()) && mineLS()[0]?.id === vid, 'Make private moves the view out of the plan into my views, keeping its id');
      $('#gv-btn').click(); await settle(); $('#gv-new').click(); await settle(); typeTo($('#gv-name'), 'Team view'); $('#gv-shared').click(); await settle(); $('#gv-ok').click(); await settle();
      ok(btn().includes('Team view') && (await plan())?.[0]?.name === 'Team view' && mineLS().length === 1, 'Save as new, shared, puts it in the plan and not in my views');
      $('#gv-btn').click(); await settle(); $('#gv-del').click(); await settle();
      ok(btn().includes('Default') && !(await plan()) && mineLS().length === 1, 'deleting a shared view takes it out of the plan and opens Default');
      $('#gv-btn').click(); await settle(); $('#gv-' + vid).click(); await settle(); $('#gv-btn').click(); await settle(); $('#gv-del').click(); await settle();
      ok(!mineLS().length, 'deleting a private view takes it out of my views')}
    $('#gv-btn').click(); await settle(); $('#gv-default').click(); await settle();
    ok(heads() === h0 && btn().includes('Default') && $('#gridv tr.addr') && !$('#gridv th[aria-sort]') && $('#flt-btn').hidden && $('#gvf-btn') && !btn().includes('edited'), 'switching to Default brings back every column and the breakdown');
    {const g0 = w.localStorage.getItem('planner.gnotes'); $('#gridv [data-gwrap]').click(); await settle();
      ok(!btn().includes('edited') && w.localStorage.getItem('planner.gnotes') !== g0 && !$('#gvg-wrap'), 'in Default the Notes header\'s Wrap is the one wrap control, kept per browser');
      $('#gridv [data-gwrap]').click(); await settle()}
    $('#gv-btn').click(); await settle(); $('#gv-dup').click(); await settle();
    $('#gv-btn').click(); await settle(); $('#gv-del').click(); await settle();
    const gone = btn().includes('Default') && !JSON.parse(w.localStorage.getItem('planner.gviews.' + pid)).length;
    $('#toast-act').click(); await settle();
    ok(gone && btn().includes('Default copy') && JSON.parse(w.localStorage.getItem('planner.gviews.' + pid)).length === 1, 'deleting a private view can be undone from the toast');
    $('#gv-btn').click(); await settle(); $('#gv-del').click(); await settle(); $('#gv-btn').click(); await settle(); $('#gv-default').click(); await settle();
    $('[data-view=map]').click(); await settle()}

  // Custom fields (#360): one added from the Grid's Columns menu is saved in the plan and becomes a column; Undo takes it out
  {$('[data-view=grid]').click(); await settle();
    $('#gvc-btn').click(); await settle(); $('#gvc-fields').click(); await settle();
    $('#cf-add').click(); await settle(); typeTo($('#cf-dlg [data-cfn]'), 'Acceptance criteria'); $('#cf-save').click(); await settle();
    const pid = w.localStorage.getItem('planner.last'), fs = (await saved(), (await api('plans/' + pid)).data.fields);
    ok(!$('#cf-dlg') && fs?.[0]?.name === 'Acceptance criteria' && $('#gridv th[data-col^="cf:"]')?.textContent.includes('Acceptance criteria'), 'adding a custom field saves it in the plan and shows it as a Grid column');
    $('#undo').click(); await settle();
    ok(!$('#gridv th[data-col^="cf:"]'), 'Undo takes the new field out again');
    $('[data-view=map]').click(); await settle()}

  // Item IDs: ticket keys in place of outline numbers for features and tasks
  {const bar = c => barOf(c), row = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c);
    row('1.1.2').click(); await settle();
    typeTo($('#f-key'), 'UDM-1031'); await settle();
    $('#dr [data-act=close]').click(); await settle();
    await planSet();
    ok(isOpen() && $('#c-ids'), 'Settings opens the plan settings');
    await pick($('#c-ids'), 'key');
    ok(bar('UDM-1031') && !bar('1.1.2') && !row('UDM-1031').querySelector('.ky') && row('1') && row('M1'), 'Ticket keys shows a task\'s key in place of its outline number; objectives and milestones keep theirs');
    $('#dr [data-act=close]').click(); $('[data-view=grid]').click(); await settle();
    const td = () => $$('#gridv td[data-k=deps]').find(t => t.parentNode.querySelector('.gcd')?.textContent === '1.1.3');
    ok(td().textContent === 'UDM-1031 FF', 'grid dependencies show the key');
    td().dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
    {const inp = td().querySelector('input'); setVal(inp, 'udm-1031 ss'); inp.dispatchEvent(new w.Event('input', {bubbles: true})); inp.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await settle()}
    ok(td().textContent === 'UDM-1031 SS', 'typing a key and link type in the grid links to it (with ticket keys as IDs)');
    $('[data-view=map]').click(); await settle(); await planSet();
    await pick($('#c-ids'), 'outline');
    ok(bar('1.1.2') && row('1.1.2').querySelector('.ky')?.textContent === 'UDM-1031', 'Outline numbers brings the numbers back');
    $('#dr [data-act=close]').click(); for (let i = 0; i < 4; i++) $('#undo').click(); await settle()}

  // Ticket link address: keys become links that open in a new tab; clearing it makes them plain text again
  {const row = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c), ky = () => row('1.1.2').querySelector('.ky');
    const tkt = () => $$('#gridv td[data-k=key]').find(t => t.parentNode.querySelector('.gcd')?.textContent === '1.1.2');
    const setAddr = async v => {await planSet(); commit($('#c-tku'), v); await settle(); $('#dr [data-act=close]').click(); await settle()};
    const noNav = e => {if (e.target.closest?.('a[href]')) e.preventDefault()}; w.addEventListener('click', noNav, true);
    row('1.1.2').click(); await settle();
    typeTo($('#f-key'), 'UDM-1031'); await settle();
    ok(ky()?.tagName === 'SPAN' && !$('#f-tkl a') && $('#f-tkl [data-cal]'), 'with no ticket link address a key stays plain text');
    $('#dr [data-act=close]').click(); await settle();
    await setAddr('https://jira.example/browse/');
    ok(ky()?.tagName === 'A' && ky().href === 'https://jira.example/browse/UDM-1031' && ky().target === '_blank', 'setting the address makes the key a link on the map that opens in a new tab');
    ky().click(); await settle();
    ok(!isOpen(), 'clicking a ticket link on the map does not open the editor');
    $('[data-view=grid]').click(); await settle();
    ok(tkt().querySelector('a')?.href === 'https://jira.example/browse/UDM-1031' && $$('#gridv td[data-k=key] a').some(a => a.href === 'https://jira.example/browse/PLAT-412'), 'grid Ticket column links keys, external references included');
    $('[data-view=map]').click(); await settle();
    row('1.1.2').click(); await settle();
    ok($('#f-tkl a')?.href === 'https://jira.example/browse/UDM-1031', 'the editor links the key');
    typeTo($('#f-url'), 'https://other.example/t/1'); await settle();
    ok($('#f-tkl a')?.href === 'https://other.example/t/1' && ky().href === 'https://other.example/t/1', 'a link override replaces the address for that item');
    typeTo($('#f-url'), 'javascript:alert(1)'); await settle();
    ok(!$('#f-tkl a') && $('#f-tkl').textContent.includes('Only http') && ky().href === 'https://jira.example/browse/UDM-1031', 'a non-http override is refused and the address is used');
    $('#dr [data-act=close]').click(); await settle();
    await setAddr('ftp://jira.example/');
    ok(ky()?.tagName === 'SPAN', 'a non-http address makes no links');
    await setAddr('');
    ok(ky()?.tagName === 'SPAN' && !$('#grid .lr a'), 'clearing the address turns keys back into plain text');
    w.removeEventListener('click', noNav, true); for (let i = 0; i < 5; i++) $('#undo').click(); await settle()}

  // Task box width and label (#53): fixed-width bars sit at the start of their step and keep their width when it widens;
  // the lines spread into the free room after them and can be nudged across it; bars can show just the ticket key
  {const bar = c => $$('#grid .b').find(b => b.getAttribute('aria-label').startsWith(c + ' ')), box = b => [parseFloat(b.style.left), parseFloat(b.style.width)];
    const ws = () => $$('#grid .ch').map(c => parseFloat(c.style.width)), c0 = ws()[0];
    const setPlan = async (sel, v) => {if (!$(sel)) await planSet(); if ($(sel).classList.contains('sel')) await pick($(sel), v); else commit($(sel), v); await settle()};
    await setPlan('#c-tw', 'fixed');
    ok($('#c-twpx')?.value === '140' && $$('#grid .b').every(b => box(b)[1] === 140), 'Task box width: Fixed makes every task bar 140px wide');
    await setPlan('#c-twpx', '100');
    ok($$('#grid .b').every(b => box(b)[1] === 100 && (box(b)[0] - 14) % c0 === 0), 'a fixed width can be changed, and each bar sits at the start of its step');
    $('#dr [data-act=close]').click(); await settle();
    const pathOf = t => $$('#grid path.e').find(p => p.querySelector('title')?.textContent.startsWith(t + ':'));
    const hx = t => $(`#grid .lnh[data-li="${pathOf(t).dataset.li}"][data-k=x]`), xOf = t => +hx(t).getAttribute('x1');
    const [l1] = box(bar('1.1.1')), [l2] = box(bar('1.1.2')), ci = Math.round((l2 - 14) / c0), gate = () => box(bar('1.1.2'))[0] - 14;
    ok(ci > 0 && l2 > l1 && xOf('1.1.1 → 1.1.2') > gate() - 14, '1.1.1 → 1.1.2 turns in the gap before 1.1.2\'s step');
    {const e = $$('#grid .stw')[ci - 1]; at(e, 'pointerdown', 500, 5); at(e, 'pointermove', 800, 5); await settle(); at(w, 'pointerup', 800, 5); await settle()}
    ok(ws()[ci - 1] === c0 + 300 && $$('#grid .b').every(b => box(b)[1] === 100) && box(bar('1.1.1'))[0] === l1, 'widening a step leaves fixed bars their width and place');
    const free = $$('#grid .lnhs .lnh[data-k=x]').map(h => +h.getAttribute('x1')).filter(x => x > l1 + 100 && x < gate() - 14);
    ok(free.length > 0, `automatic routing uses the free room after the bars, not only the gap at the step border (${free.length} lines)`);
    const L = '1.1.1 → 1.1.2', x0 = xOf(L), h = hx(L);
    at(h, 'pointerdown', 100, 100); at(h, 'pointermove', -300, 100); at(h, 'pointerup', -300, 100); h.dispatchEvent(new w.MouseEvent('click', {bubbles: true})); await settle();
    ok(xOf(L) < x0 - 150 && xOf(L) < gate() - 40 && xOf(L) >= l1 + 100 + 9, 'a line can be nudged into the free room, stopping just after the bar it leaves');
    const row = $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === '1.1.2'), nm = row.querySelector('.nm').textContent;
    row.click(); await settle();
    typeTo($('#f-key'), 'UDM-1031'); await settle();
    $('#dr [data-act=close]').click(); await settle();
    await setPlan('#c-tl', 'key'); $('#dr [data-act=close]').click(); await settle();
    ok(bar('1.1.2')?.textContent === 'UDM-1031' && bar('1.1.2').getAttribute('aria-label').includes(nm) && bar('1.1.1').textContent === '1.1.1', 'Task box shows: Ticket key only shows the key, or the ID when a task has none; the name stays in the tooltip');
    for (let i = 0; i < 6; i++) $('#undo').click(); await settle();
    ok(box(bar('1.1.2'))[1] === c0 - 28 && bar('1.1.2').textContent === '1.1.2' + nm && ws().every(x => x === c0), 'undo brings back bars that fill their step and show ID and name')}

  // releases on the map (#45): a triangle per release with tasks in the pinned header, none in the step headers
  $('[data-view=rel]').click(); await settle();
  ok(!$('#relv').hidden && $$('#relv .rr').length === 3, 'Releases tab lists the releases');
  // the Board (#374): a column per status; Shift+Right moves the focused card, one Undo puts it back
  $('[data-view=board]').click(); await settle();
  {const card = () => $$('#kanv .kn-card').find(c => c.querySelector('.kn-key').textContent === '1.2.2');
    ok(!$('#kanv').hidden && $$('#kanv .kn-ch').length === 4 && card()?.dataset.col === 'doing', 'the Board shows a column per status, each task in its own');
    card().focus(); card().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true})); await settle();
    ok(card().closest('.kn-cell').dataset.col === 'blocked', 'Shift+Right moves a card to the next column, changing its status');
    $('#undo').click(); await settle();
    ok(card().closest('.kn-cell').dataset.col === 'doing', 'one undo puts the card back')}
  // the Backlog (#377): the ranked list; Shift+Down on the top task moves it one place down the ranking
  $('[data-view=backlog]').click(); await settle();
  {const top = () => $('#bkv .bk-row .bk-name'), was = top().closest('.bk-row').dataset.id;
    top().focus(); top().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true})); await settle();
    ok($$('#bkv .bk-sec').length >= 1 && $$('#bkv .bk-row')[1]?.dataset.id === was, 'the Backlog lists the tasks ranked; Shift+Down moves one down')}
  // the Story map (#406): features across, releases down; Shift+Down moves a card to the next release, one Undo puts it back
  $('[data-view=story]').click(); await settle();
  {const c = $('#smv .sm-card'), id = c.dataset.id, rel = () => $(`#smv .sm-card[data-id="${id}"]`).closest('.sm-cell').dataset.rel, was = rel();
    c.focus(); c.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true})); await settle();
    ok(rel() !== was, 'the Story map moves a card to the next release with Shift+Down');
    $('#undo').click(); await settle()}
  $('[data-view=map]').click(); await settle();
  ok($$('#grid .hdr .rmk').length === 3 && $$('#grid .chart .rgl').length === 3 && $('#grid .rlh .ow')?.textContent === '1 of 3 released' && !$$('#grid .ch').some(c => c.textContent.includes('R0 Foundations')), 'the map header shows a triangle per release, each with its line down the map, and no release text in the step headers');
  $('#grid .rmk.planned').click(); await settle();
  // a selected release (#70): its unfinished work and everything still open that it waits on stay lit, its done tasks quieter
  {const bar = c => $$('#grid .b').find(b => b.getAttribute('aria-label').startsWith(c + ' ')), row = c => $$('#grid .lr[data-id]').find(r => r.querySelector('.cd')?.textContent === c), lit = $$('#grid .b:not(.dim)');
    ok(isOpen() && $('#f-name').value === 'R2 Query API' && $('#grid .rmk.on') && $('#grid .rgl.on') && lit.length > 0 && lit.every(b => b.getAttribute('aria-label').includes(', R2 Query API') || b.classList.contains('rpre')) && $$('#grid .b.dim').length > 0 && $('#grid').classList.contains('sfo'), 'clicking a release triangle opens it, keeps its work and what it waits on lit and greys out the rest');
    ok(!bar('1.2.2').classList.contains('dim') && bar('1.2.2').classList.contains('rpre') && row('1.2.2').querySelector('.chip.dir.rpre') && !$$('#grid .mk').find(m => m.getAttribute('aria-label').startsWith('M4 ')).classList.contains('dim') && row('M4').querySelector('.chip.dir.rpre'), 'outside work and milestones the release waits on stay lit and are marked Needed');
    ok(bar('2.1.1').classList.contains('rdn') && !bar('2.1.1').classList.contains('dim') && !bar('2.1.2').classList.contains('rdn') && bar('1.1.1').classList.contains('dim'), 'done tasks in the release show quieter, unrelated ones greyed out');
    ok($$('#grid .e.hid').length > 0 && $$('#grid .e:not(.hid)').length > 0 && !$('#grid .e.dim'), 'only links between highlighted items show');
    ok($$('#grid .rmn').find(s => s.textContent.includes('R2 Query API')).textContent.includes('· 8 left') && /8 tasks left in the release · 6 prerequisites outside it · 2 milestones not reached · 4 external items not delivered/.test($('#dr .info').textContent), 'the release label and editor say what is left (' + $('#dr .info').textContent + ')');
    $('#rl-up').click(); await settle();
    ok($('#rl-up').getAttribute('aria-expanded') === 'true' && $$('#dr .ilist')[0].querySelectorAll('.irow').length === 6 && $$('#dr .ilist')[0].textContent.includes('1.2.2'), 'a part of what is left lists its items');
    const n0 = $$('#grid .lr[data-id]').length;
    $('#f-rhide').click(); await settle();
    ok(isOn($('#f-rhide')) && $$('#grid .lr[data-id]').length < n0 && !row('1.1.1') && row('1.2.2') && row('2.1.1') && !$('#grid .b.dim'), 'Hide the rest leaves only the rows with the release\'s work and what it waits on');
    $('#dr [data-act=close]').click(); await settle();
    ok($$('#grid .lr[data-id]').length === n0 && !$('#grid .b.dim') && !$('#grid .b.rpre'), 'closing the release brings every row back');
    $('#grid .rmk.planned').click(); await settle();
    ok(!isOn($('#f-rhide')) && $$('#grid .lr[data-id]').length === n0, 'Hide the rest is off again when the release is reselected')}
  $('#dr [data-act=close]').click(); await settle();
  $('#grid .rlh').click(); await settle();
  ok($$('#grid .rmk').length === 3 && !$('#grid .rml') && $('#grid .rlh').getAttribute('aria-expanded') === 'false', 'the Releases row collapses to its triangles');
  $('#grid .rlh').click(); await settle();
  ok($$('#grid .rml').length > 0, 'and expands again');
  {const r0 = () => $('#grid .rmk.released'), x0 = parseFloat(r0().style.left);
    r0().click(); await settle();
    $('#dr [data-act=rg-r]').click(); await settle();
    ok(parseFloat(r0().style.left) > x0 && $('#dr [data-act=rg-x]') && $('#dr').textContent.includes('Pinned to the gate after step 3'), 'Later gate pins a release triangle one gate on');
    $('#dr [data-act=rg-x]').click(); await settle();
    ok(parseFloat(r0().style.left) === x0 && !$('#dr [data-act=rg-x]'), 'Reset to auto puts it back where its last task lands');
    $('#dr [data-act=close]').click(); await settle()}

  // plan title and the plan list
  // React tracks input values, so a test sets one through the prototype's setter for React to see the change.
  const setv = (el, v) => {Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new w.Event('input', {bubbles: true}))};
  {const t = $('#ttl'); t.focus(); setv(t, 'Renamed sample'); await saved();
    ok((await plan()).data.title === 'Renamed sample' && $('#plans .rli.on .rln').textContent === 'Renamed sample' && $('#save').textContent.startsWith('Saved'), 'typing the plan name saves it and renames it in the list');
    $('#undo').click(); await saved();
    ok((await plan()).data.title === 'Sample plan', 'one Undo takes back the whole visit to the field')}
  {const q = $('#plan-q');
    setv(q, 'zzz'); await settle();
    ok($('#plans .pe')?.textContent === 'No plans match.', 'plan search says when nothing matches');
    setv(q, ''); await settle();
    ok($$('#plans [data-plan]').length === 2, 'clearing it lists every plan')}
  ok($('#plans .rli.on[data-plan] .pdot + .rln') && $('#rail-rel-l .rli[data-rp=""] .rln').textContent === 'All releases' && $$('#rail-rel-l .rli .rail-rel-d + .rln + .rlt').length === $$('#rail-rel-l .rli').length - 1, 'plans and releases in the sidebar share one row anatomy: dot, name, trailing note');
  $('#more-btn').click(); await settle(); $('#more [data-m=dup]').click(); await saved();
  ok($$('#plans [data-plan]').length === 3 && /^Copy of /.test($('#plans .rli.on .rln').textContent) && /Copied/.test($('#toast').textContent), 'More > Duplicate plan opens the copy');
  $('#more-btn').click(); await settle(); $('#more [data-m=arch]').click(); await saved();
  ok($$('#plans [data-plan]').length === 2 && /archived/.test($('#toast').textContent), 'More > Archive plan takes it off the list');
  $('#show-arch').click(); await settle();
  ok($('#plans-h').textContent === 'Archived plans' && $$('#plans [data-unarch]').length === 1 && $('#show-arch').getAttribute('aria-pressed') === 'true', 'the archive button lists archived plans with Restore');
  $('#plans [data-unarch]').click(); await settle();
  ok(!$('#plans [data-unarch]') && /restored/.test($('#toast').textContent), 'Restore puts it back');
  $('#show-arch').click(); await settle();
  ok($$('#plans [data-plan]').length === 3, 'and Back to plans lists it again');
  $(`#plans [data-plan="${id}"]`).click(); await settle();
  ok($('#plans .rli.on').dataset.plan === id && w.localStorage.getItem('planner.last') === id, 'clicking a plan opens it and remembers it');

  // a save that conflicts with another writer opens the conflict dialog once, holds autosave, and Keep mine saves
  // The page is hidden meanwhile, so the check for other people's saves (#56) can't load theirs before the edit.
  const vis = st => {Object.defineProperty(d, 'visibilityState', {value: st, configurable: true}); d.dispatchEvent(new w.Event('visibilitychange'))};
  {const url = origin + 'api/plans/' + encodeURIComponent(id);
    vis('hidden');
    await saved(); const sv = await (await fetch(url)).json();
    await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({data: {...sv.data, title: sv.data.title + ' (theirs)'}, base_rev: sv.rev})});
    let puts = 0; const f0 = w.fetch; w.fetch = (u, o) => {if (o && o.method === 'PUT' && String(u).includes('api/plans/')) puts++; return f0(u, o)};
    const t = $('#ttl'); t.focus(); setv(t, 'Conflict edit'); await saved();
    ok($('#cfd') && puts === 1 && /saved this plan/.test($('#cft').textContent), `a save over someone else's change opens the conflict dialog (${puts} PUT)`);
    $('#undo').click(); await saved();
    ok(puts === 1 && $('#cfd'), `autosave holds while the conflict dialog is open (${puts} PUT)`);
    $('#cf-keep').click(); await settle();
    const after = await (await fetch(url)).json();
    ok(!$('#cfd') && puts === 2 && after.rev === sv.rev + 2, `Keep mine saves over it and closes the dialog (${puts} PUT, rev ${sv.rev}→${after.rev})`);
    w.fetch = f0; vis('visible'); await settle()}

  // Someone else's save shows on the open plan without a reload (#56): the editor stays open on the same item, undo
  // can't take their change back, and a field with focus waits until it is left. Showing the tab runs the check at once
  // (there is no Store.poll global to call).
  {const url = origin + 'api/plans/' + encodeURIComponent(id), check = async () => {vis('hidden'); vis('visible'); await settle()};
    const theirs = async f => {const sv = await (await fetch(url)).json(); f(sv.data.items.filter(i => i.type === 'task'));
      const r = await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({data: sv.data, base_rev: sv.rev})}); return (await r.json()).rev};
    const nameOf = id => $(`#grid .lr[data-id="${id}"] .nm`)?.textContent;
    let puts = 0; const f0 = w.fetch; w.fetch = (u, o) => {if (o && o.method === 'PUT') puts++; return f0(u, o)};
    $('#grid .lr.task').click(); await settle(); const tid = $('#grid .lr.task').dataset.id, other = $$('#grid .lr.task')[1].dataset.id;
    typeTo($('#f-name'), 'Mine first'); $('#f-name').dispatchEvent(new w.Event('change', {bubbles: true}));
    $('#f-name').blur(); await saved(); puts = 0;
    const rev = await theirs(ts => {ts.find(t => t.id === tid).name = 'Named by Alex'; ts.find(t => t.id === other).name = 'Also Alex'});
    await check();
    ok((await api('plans/' + encodeURIComponent(id))).rev === rev && $('#grid .lr.on')?.dataset.id === tid && isOpen() && $('#f-name').value === 'Named by Alex' && nameOf(other) === 'Also Alex', 'another person\'s save loads into the open plan, keeping the open editor');
    ok($('#toast').textContent.startsWith('Updated with Alex\'s changes') && $('#save').getAttribute('aria-label').includes('by Alex') && $('#undo').disabled, 'a note says whose changes loaded, and Undo can\'t revert them');
    $('#f-name').focus(); await theirs(ts => {ts.find(t => t.id === tid).name = 'Alex again'}); await check();
    ok($('#f-name').value === 'Named by Alex' && nameOf(tid) === 'Named by Alex', 'a newer version waits while a plan field has focus');
    $('#f-name').blur(); await settle();
    ok($('#f-name').value === 'Alex again' && puts === 0, `it loads once the field is left, with nothing saved back (${puts} PUT)`);
    vis('hidden'); await theirs(ts => {ts.find(t => t.id === tid).name = 'While hidden'});
    vis('visible'); await settle();
    ok(nameOf(tid) === 'While hidden', 'coming back to the tab checks right away');
    const np = await (await fetch(origin + 'api/plans', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({name: 'Alex plan'})})).json();
    await check(); const listed = () => $$('#plans [data-plan]').map(r => r.dataset.plan);
    ok(listed().includes(np.id), 'a plan someone else creates appears in the sidebar');
    await fetch(origin + 'api/plans/' + np.id, {method: 'PATCH', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({archived: true})});
    await check();
    ok(!listed().includes(np.id) && puts === 0, 'and leaves it when they archive it');
    await fetch(origin + 'api/plans/' + np.id, {method: 'DELETE', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}});
    $('#dr [data-act=close]').click(); await settle(); w.fetch = f0;
    // A failed check other than the server being unreachable says so, once (#290).
    const say = /Couldn't check for other people's changes: list broke/;
    w.fetch = (u, o) => /api\/plans(\?|$)/.test(String(u)) && !(o && o.method && o.method !== 'GET') ? Promise.resolve(new Response(JSON.stringify({error: 'list broke'}), {status: 500, headers: {'Content-Type': 'application/json'}})) : f0(u, o);
    await check();
    ok(say.test($('#toast').textContent) && !$('#toast').hidden, 'a check for others\' changes that fails says why');
    await until(() => $('#toast').hidden, 'the toast to hide', 10000); await check();
    ok($('#toast').hidden, 'and says it only once');
    w.fetch = f0}

  // Account menu: name and theme are per browser, outside the plan
  const thm = () => [d.documentElement.dataset.theme || 'system', $('#acct [aria-pressed=true]')?.dataset.thm, w.localStorage.getItem('planner.theme')].join();
  ok(d.documentElement.dataset.theme === 'dark', 'saved Dark theme is applied on load');
  ok($('#avi').textContent === 'ST' && !$('#acct-btn').classList.contains('nudge'), 'the account button shows the name\'s initials');
  $('#acct-btn').click(); await settle();
  ok($('#acct') && thm() === 'dark,dark,dark' && $('#me').value === 'Smoke test' && $('#conn').textContent.includes('local server'), 'the account menu holds the name, the connection and shows Dark as pressed');
  $('#acct [data-thm=light]').click(); await settle();
  ok(thm() === 'light,light,light', 'Light overrides and is remembered');
  $('#acct [data-thm=system]').click(); await settle();
  ok(thm() === 'system,system,system' && !d.documentElement.hasAttribute('data-theme'), 'System hands control back to the OS setting');
  pclick($('#tal')); await settle();
  ok(!$('#acct'), 'a click outside the account menu closes it');
  ok($('.rail-ft #acct-btn') && $('.rail-ft #app-set') && !$('.appbar #acct-btn') && !$('#set-btn'), 'the account button and Settings sit in the rail footer, not the app bar');
  ok($('#me-n').textContent === 'Smoke test', 'the rail footer shows your name');
  $('#acct-btn').click(); await settle();
  $('#acct-set').click(); await settle();
  ok(!$('#acct') && $('#apd') && $('#ap-me').value === 'Smoke test' && $('#ap-conn').textContent.includes('local server'), 'All settings opens app Settings with your name and the connection');
  {const t0 = isOn($('#ap-tags')); $('#ap-tags').click(); await settle();
    $('#ap-x').click(); await until(() => $('#vw-btn'), 'the plan to show again'); $('#vw-btn').click(); await settle();
    ok(w.localStorage.getItem('planner.tags') === (t0 ? '' : '1') && $('#tags').getAttribute('aria-checked') === String(!t0), 'Settings > Show link tags is the same preference as View > Link tags');
    key('Escape'); await settle(); $('#app-set').click(); await settle(); $('#ap-tags').click(); await settle()}
  {const pn = k => $('#ap-' + k), secs = () => $$('#apd section[data-apsec]').map(s => s.dataset.apsec).join();
    ok(secs() === 'gen,map,plans,int' && $$('#apd .apsec-sc').map(e => e.textContent).join() === 'This browser,This browser,This server,This server' && $$('#apd .setp-idx [data-api]').map(b => b.dataset.api).join() === 'gen,map,plans,int', 'Settings is one column of sections, each saying whose settings they are');
    ok(!pn('people') && !pn('mod') && !$('#no-team') && !$('#plans-mine') && !$('#c-team'), 'without a sign-in there is no Modules or People & teams section, team note or plan team');
    ok(!$('#cal-btn') && !$('#calendar'), 'without a sign-in there is no Calendar button or Calendar');
    ok(pn('map').contains($('#ap-tags')) && pn('map').contains($('#ap-lay')) && pn('plans').contains($('#ap-backup')) && pn('plans').contains($('#ap-sample')), 'Map holds link tags and Reset sizes; Plans and storage holds backup and the sample plan');
    {const b = pn('map').querySelector('[aria-label="About sizes and zoom"]'), h = () => d.getElementById(b.getAttribute('aria-controls'));
      ok(!h() && b.getAttribute('aria-expanded') === 'false', 'longer help sits behind an info button, out of the layout');
      b.click(); await settle();
      ok(h()?.classList.contains('infop') && /map zoom back to their defaults/.test(h().textContent) && b.getAttribute('aria-expanded') === 'true', 'the info button opens its help in a popover');
      b.click(); await settle(); ok(!h(), 'a second click closes it')}
    ok($('#app-set').getAttribute('aria-current') === 'page' && !$('#plans .rli.on'), 'the sidebar\'s gear marks Settings as the page shown');
    w.history.back(); await until(() => !$('#apd'), 'Back to leave Settings');
    ok(!$('#apd') && $('#views') && w.location.hash === '', 'Back leaves Settings for the plan');
    w.location.hash = '#settings/plans'; await until(() => $('#apd'), 'a #settings/plans link to open Settings');
    ok(d.activeElement === $('#ap-h-plans'), 'a link to #settings/plans opens Settings at that section');
    $('#ap-plan').click(); await until(() => !$('#apd') && isOpen(), 'General > Plan settings > Open to show Plan settings');
    ok($('#dr #c-ids') && w.location.hash === '', 'Plan settings > Open leaves Settings for Plan settings in the side panel');
    $('#dr [data-act=close]').click(); await settle(); $('#app-set').click(); await settle()}
  {const f = $('#ap-me');
    setv(f, 'Smoke tester'); await settle();
    ok($('#me-n').textContent === 'Smoke tester' && $('#avi').textContent === 'ST', 'typing your name in Settings updates the account button');
    f.dispatchEvent(new w.Event('change', {bubbles: true})); await settle();
    ok(w.localStorage.getItem('planner.user') === 'Smoke tester' && /Name saved/.test($('#toast').textContent), 'committing it saves it in this browser');
    setv(f, 'Smoke test'); f.dispatchEvent(new w.Event('change', {bubbles: true})); await settle()}
  $('#apd [data-thm=dark]').click(); await settle();
  ok(d.documentElement.dataset.theme === 'dark' && w.localStorage.getItem('planner.theme') === 'dark', 'the theme in Settings sets the same preference');
  key('Escape'); await settle(); $('#acct-btn').click(); await settle();
  ok($('#acct [data-thm=dark]').getAttribute('aria-pressed') === 'true', 'the theme in Settings and the account menu stay in step');
  pclick($('#tal')); await settle(); $('#app-set').click(); await settle();
  $('#apd [data-thm=system]').click(); key('Escape'); await settle();
  ok(!$('#apd') && !$('#dr').classList.contains('open'), 'Esc leaves the Settings page and opens no side panel');
  ok(d.activeElement === $('#app-set'), 'leaving Settings hands focus back to the sidebar\'s Settings button');
  $('#acct-btn').click(); await settle(); pclick($('#grid .b')); await settle();
  ok(!$('#acct') && isOpen(), 'opening an item closes the account menu');
  $('#dr [data-act=close]').click(); await settle();

  // Integrations: Settings > Integrations has a module card per tracker
  {$('#app-set').click(); await settle();
    const card = () => $('#ap-intb [data-int=jira]'), chip = () => card().querySelector('.chip').textContent, pane = k => card().querySelector(`[data-pane=${k}]`);
    const submit = async v => {$('#ap-adm').value = v; $('#ap-admf').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true})); await settle()};
    const flip = async on => {const s = card().querySelector('[data-ion]'); s.click(); if (isOn(s) !== on) s.click(); await settle()};
    ok(/Unlocked/.test($('#ap-intb .ilock').textContent) && $('#ap-lock'), 'Settings > Integrations says it is unlocked and offers Lock');
    $('#ap-lock').click(); await settle();
    ok($('#ap-adm') && /Locked/.test($('#ap-intb .ilock').textContent) && /start command or environment/.test($('#ap-intb .ilock').textContent) && card().querySelector('[data-ion]').disabled, 'Lock shows the locked state, why the token exists, and disables the switches');
    await submit('Smoke-admin-token');
    ok($('#ap-adm') && /isn't this server's admin token/.test($('#ap-admmsg').textContent) && /--integrations-admin-token/.test($('#ap-admmsg').textContent), 'a wrong token (here only its case) says so and where the real one is set');
    await submit('smoke-admin-token');
    ok($('#ap-lock') && !$('#ap-adm'), 'the right token unlocks');
    ok(card() && chip() === 'Off' && !card().querySelector('[data-ik]') && card().querySelector('[data-ion][role=switch]'), 'an off Jira card is only its head and switch');
    {const cal = () => $('#ap-intb [data-int=calendar]'), s = () => cal().querySelector('[data-ion]');
      ok(cal().classList.contains('off') && !$('#cal-hosts') && s(), 'the Calendar sync card is folded to its head and switch while off');
      s().click(); await settle();
      ok($('#cal-hosts') && isOn(s()) && /Fill in the settings/.test(cal().textContent), 'its switch opens the settings until Save turns it on')}
    await flip(true);
    ok(card().querySelector('[data-idep]') && /Fill in the settings below, then Save/.test(card().textContent) && chip() === 'Not saved yet', 'switching a never set up Jira on opens its settings to fill in and says it is not saved yet');
    // Not carried from smoke.mjs as written: it set Sync.intOn from outside; a Jira card switched on and never saved is the same state.
    $('#ap-x').click(); await settle(); if ($('#apd')) {$('#ap-x').click(); await settle()}
    $('#app-set').click(); await settle();
    ok(chip() === 'Off' && !card().querySelector('[data-ik]'), 'closing Settings forgets a card switched on but never saved');
    await flip(true);
    ok(!pane('cloud').hidden && pane('server').hidden && pane('cloud').querySelector('[data-ik=email]') && !pane('cloud').querySelector('[data-ik=insecure]') && card().querySelector('[data-ik=token]').type === 'password', 'the Cloud tab shows site URL, email and a masked API token, no certificate options');
    card().querySelector('[data-idep=server]').click(); await settle();
    ok(pane('cloud').hidden && !pane('server').hidden && pane('server').querySelector('[data-ik=ca_file]') && !pane('server').querySelector('[data-ik=email]'), 'the Data Center/Server tab swaps in base URL, access token and certificate options');
    ok(!isOn(card().querySelector('[data-ik=can_write]')) && card().querySelector('[data-ik=can_create]').disabled, 'Jira starts read only');
    pane('server').querySelector('[data-ik=base_url]').value = 'https://127.0.0.1:9'; pane('server').querySelector('[data-ik=token]').value = 'tok-123';
    card().querySelector('[data-ia=save]').click();
    await until(() => chip() === 'Read only' && /token is saved/.test(card().textContent), 'the card to say Read only and that the token is saved');
    ok(chip() === 'Read only' && /token is saved/.test(card().textContent) && pane('server').querySelector('[data-ik=token]').value === '' && !d.body.innerHTML.includes('tok-123'), 'saving turns Jira on, read only; the token is kept on the server and never shown again');
    await flip(false);
    ok(chip() === 'Off' && !card().querySelector('[data-ik]'), 'switching Jira off hides its settings');
    await flip(true);
    ok(chip() === 'Read only' && !pane('server').hidden && pane('server').querySelector('[data-ik=base_url]').value === 'https://127.0.0.1:9' && /token is saved/.test(card().textContent), 'switching it back on shows the saved settings again');
    {const f = card().querySelector('[data-ik=allow]'); f.value = 'TYPED'; f.dispatchEvent(new w.Event('input', {bubbles: true}))}
    {const cw = card().querySelector('[data-ik=can_write]'); cw.click(); await settle();
      ok(!card().querySelector('[data-ik=can_create]').disabled, 'allowing writing enables creating issues');
      card().querySelector('[data-ik=can_create]').click(); cw.click(); await settle();
      ok(card().querySelector('[data-ik=can_create]').disabled && !isOn(card().querySelector('[data-ik=can_create]')), 'turning writing off also turns creating off')}
    {const gh = () => $('#ap-intb [data-int=github]'), gp = k => gh().querySelector(`[data-pane=${k}]`), gl = $('#ap-intb [data-int=gitlab]');
      ok(gh() && gl && !gh().querySelector('[data-ik]') && !gl.querySelector('[data-ik]'), 'GitHub and GitLab get their own cards, folded while off');
      const s = gh().querySelector('[data-ion]'); s.focus(); s.click(); await settle();
      ok(!gp('cloud').hidden && gp('cloud').querySelector('input[readonly]').value === 'https://api.github.com' && !gp('cloud').querySelector('[data-ik=base_url]') && !gp('cloud').querySelector('[data-ik=email]') && gp('cloud').querySelector('[data-ik=token]'), 'GitHub.com shows its fixed API address read only, and a token');
      ok(card().querySelector('[data-ik=allow]').value === 'TYPED', 'switching GitHub on redraws only its card: Jira keeps what was typed');
      w.location.hash = '#settings/gen'; await settle(); w.location.hash = '#settings/int'; await settle();
      ok(card().querySelector('[data-ik=allow]').value === 'TYPED' && card().hasAttribute('data-dirty'), 'moving between sections keeps what was typed in a card and its unsaved mark');
      gh().querySelector('[data-idep=server]').click(); await settle();
      ok(gp('cloud').hidden && gp('server').querySelector('[data-ik=base_url]').placeholder === 'https://github.example.mil/api/v3' && gp('server').querySelector('[data-ik=ca_file]') && [...gh().querySelectorAll('[data-idep]')].map(b => b.textContent).join('|') === 'GitHub.com|Enterprise Server', 'the Enterprise Server tab swaps in its own address and the certificate options');
      gh().querySelector('[data-ion]').click(); await settle();
      ok(!gh().querySelector('[data-ik]'), 'switching GitHub off folds it again')}
    $('#ap-x').click(); await settle();
    ok($('#apd') && /Not saved/.test(card().textContent) && d.activeElement === card().querySelector('[data-ia=save]'), 'Back with unsaved card edits keeps Settings open, says so and moves to Save');
    $('#ap-x').click(); await settle();
    ok(!$('#apd'), 'Back again leaves Settings and drops the edits');
    $('#app-set').click(); await settle();
    ok(card().querySelector('[data-ik=allow]').value === '' && !card().hasAttribute('data-dirty'), 'opening Settings again starts from the server\'s values');
    {const f = card().querySelector('[data-ik=allow]'); f.value = 'AGAIN'; f.dispatchEvent(new w.Event('input', {bubbles: true})); await settle()}
    $('#plans [data-plan]').click(); await settle();
    ok($('#apd') && /Not saved/.test(card().textContent) && w.location.hash === '#settings', 'picking a plan in the sidebar with unsaved card edits holds Settings too');
    w.history.back(); await until(() => !$('#apd'), 'Back to leave Settings after the hold');
    ok(!$('#apd') && $('#views'), 'the browser\'s Back after the hold leaves and drops the edits');
    $('#app-set').click(); await settle();
    $('#ap-x').click(); await settle()}
  // Plan settings > Live sync links a plan (smoke.mjs 960-968)
  {await planSet(); await settle();
    $('#c-sync').click(); await settle(); ok(opts().includes('jira'), 'Plan settings > Live sync offers Jira once it is on'); key('Escape'); await settle();
    await pick($('#c-sync'), 'jira'); await settle();
    ok($('#c-scope') && $('#dr [data-sa=push]').disabled && /Read only/.test($('#dr').textContent) && /No projects are allowed/.test($('#dr').textContent), 'linking the plan asks which issues; Send changes stays off while Jira is read only, and it says nothing syncs until an admin allows projects');
    {const f = $('#c-scope'); typeTo(f, 'PROJ-TYP'); f.setSelectionRange(3, 3);
      for (const t of w.ticks) t(); await settle();
      ok($('#c-scope').value === 'PROJ-TYP' && d.activeElement === $('#c-scope') && $('#c-scope').selectionStart === 3, 'Plan settings keeps typing, focus and caret across the minute tick');
      typeTo($('#c-scope'), ''); $('#c-scope').blur()}
    await pick($('#c-sync'), ''); await settle();
    $('#dr [data-act=close]').click(); await settle()}

  // Editor drawer and Plan settings (smoke.mjs 130-150, 651-700, 761-800). Items open through Add and the editor's own
  // item links, not map bars, until the map is ported.
  {const open = () => $('#dr').classList.contains('open'), h2 = () => $('#dr .panel-hd h2')?.textContent || '';
    const setta = (el, v) => {Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new w.Event('input', {bubbles: true}))};
    const change = (el, v) => {if (v !== undefined) {const P = el.tagName === 'SELECT' ? w.HTMLSelectElement : w.HTMLInputElement; Object.getOwnPropertyDescriptor(P.prototype, 'value').set.call(el, v)} el.dispatchEvent(new w.Event('change', {bubbles: true}))};
    const addTask = async () => {$('#add-btn').click(); await settle(); $('#add [data-add=task]').click(); await settle()};
    $('#more-btn').click(); await settle(); $('#more [data-m=plan]').click(); await settle();
    ok(open() && h2() === 'Plan settings' && $('#dr .dsay.scope') && d.activeElement === $('#c-ids'), 'More > Plan settings opens the plan-scoped panel, which says it is for everyone, on Item IDs');
    change($('#c-asof'), '2026-11-20'); await settle();
    ok($('#asof-btn').textContent.endsWith('(fixed)') && $('#dr [data-act=asof-today]'), 'setting the status date shows it in the app bar and offers Use today');
    $('#dr [data-act=asof-today]').click(); await settle();
    ok(!$('#asof-btn').textContent.includes('(fixed)') && $('#c-asof').value === '' && d.activeElement === $('#c-asof') && /blank, so it uses today/.test($('#dr').textContent), 'Use today instead clears it and keeps focus on the field');
    {const f = $('#c-tku'); f.focus(); change(f, 'javascript:alert(1)'); await settle();
      ok(f.getAttribute('aria-invalid') === 'true' && $('#dr .ferr')?.textContent.startsWith('Only http'), 'a ticket link address that is not http(s) is marked and explained');
      change(f, ''); f.blur(); await settle()}
    await pick($('#c-tw'), 'fixed');
    ok($('#c-twpx')?.value === '140' && /140px wide/.test($('#dr').textContent), 'a fixed task width shows its pixel field');
    change($('#c-twpx'), '9999'); await settle();
    ok($('#c-twpx').value === '400', 'the task width is kept within its limits');
    await pick($('#c-tw'), 'fill');
    ok($('#dr h3:last-of-type')?.textContent === 'Live sync' || $$('#dr h3').some(h => h.textContent === 'Live sync'), 'Plan settings has its Live sync section');
    $('#dr [data-act=close]').focus(); $('#dr [data-act=close]').click(); await settle();
    ok(!open() && d.activeElement === $('#more-btn'), 'closing Plan settings returns focus to More');

    await addTask();
    ok(open() && /^Task /.test(h2()) && d.activeElement === $('#f-name') && $('#f-name').selectionEnd === $('#f-name').value.length, 'Add > Task opens the new task with its name selected');
    {const mo = () => $('#ed-more');
      ok(mo() && !mo().open && mo().contains($('#f-url')), 'rarely used editor fields sit in a closed More options');
      mo().open = true; mo().dispatchEvent(new w.Event('toggle')); await settle();
      ok(w.localStorage.getItem('planner.edmore') === '1', 'More options stays open for this viewer');
      mo().open = false; mo().dispatchEvent(new w.Event('toggle')); await settle()}
    {const sec = k => $(`#dr details[data-sec=${k}]`);
      ok($('#f-name') && $('#f-status') && $('#f-owner') && $('#f-due') && !$('#f-name').closest('details') && !$('#f-status').closest('details') && !$('#f-due').closest('details'), 'a task\'s name, status, owner and dates sit above its sections');
      ok(sec('det') && !sec('det').open && sec('det').contains($('#f-key')) && sec('det').contains($('#f-prio')) && sec('step').contains($('#dr [data-act=mvr]')) && sec('notes').contains($('#f-notes')), 'ticket key, priority, step buttons and notes sit in collapsed sections');
      // Dates in the page's current month, so the calendar shows today beside them whatever day the test runs.
      {const due = () => $('#f-due'), cal = () => due().parentElement.querySelector('[aria-label^="Choose date"]');
        const p2 = n => String(n).padStart(2, '0');
        const now = new w.Date(), y = now.getFullYear(), m = now.getMonth() + 1, ym = `${y}-${p2(m)}`;
        // The day after the 28th, then the same day a month on (kept inside a shorter month).
        const d1 = new w.Date(y, m - 1, 29), nx = new w.Date(d1.getFullYear(), d1.getMonth() + 1, 1), last = new w.Date(nx.getFullYear(), nx.getMonth() + 1, 0).getDate();
        const want = `${nx.getFullYear()}-${p2(nx.getMonth() + 1)}-${p2(Math.min(d1.getDate(), last))}`;
        typeTo(due(), `${m}/24/${y}`); await settle(); commit(due(), due().value); await settle();
        ok(due().value === ym + '-24', `a date typed as ${m}/24/${y} is taken and shown as ${ym}-24`);
        commit(due(), 'next tuesday-ish'); await settle();
        ok(due().value === ym + '-24', 'a typed text that is not a date goes back to the last date');
        commit(due(), `${y}-02-31`); await settle(); commit(due(), `${y}-13-45`); await settle();
        ok(due().value === ym + '-24', 'a day that does not exist (Feb 31, month 13) is refused, not rolled over');
        commit(due(), 'jan 1'); await settle();
        ok(due().value === (m === 1 && now.getDate() === 1 ? `${y}-01-01` : `${y + 1}-01-01`), 'a date typed without a year is the next time that day comes');
        commit(due(), `${m}/24/${y}`); await settle();
        cal().click(); await until(() => d.activeElement?.closest?.('.dcal'), 'focus in the date calendar');
        ok($('.dcal [role=grid]') && $('.dcal td[aria-selected=true]')?.dataset.date === ym + '-24' && d.activeElement === $(`.dcal td[data-date="${ym}-24"]`) && $('.dcal td.tdy')?.getAttribute('aria-current') === 'date'
          && $$('.dcal th').map(t => t.textContent).join() === 'Mo,Tu,We,Th,Fr,Sa,Su', 'the calendar opens on the date, focused, weeks starting Monday, today marked');
        $(`.dcal td[data-date="${ym}-28"]`).click(); await until(() => !$('.dcal') && d.activeElement === due(), 'the calendar to close with focus on the date field');
        ok(due().value === ym + '-28' && !$('.dcal') && d.activeElement === due(), 'clicking a day picks it, closes the calendar and returns to the field');
        cal().click(); await until(() => d.activeElement?.closest?.('.dcal'), 'focus in the date calendar'); key('ArrowRight'); await settle(); key('PageDown'); await settle(); key('Enter'); await until(() => !$('.dcal'), 'the calendar to close');
        ok(due().value === want, 'arrow keys and PageDown move through the calendar and Enter picks');
        due().parentElement.querySelector('[aria-label="Clear date"]').click(); await settle();
        ok(due().value === '' && !due().parentElement.querySelector('[aria-label="Clear date"]'), 'the clear button empties the date')}
      sec('det').open = true; sec('det').dispatchEvent(new w.Event('toggle')); $('#dr [data-act=close]').click(); await settle();
      await addTask();
      ok(sec('det').open && JSON.parse(w.localStorage.getItem('planner.edsec')).det === true, 'an editor section stays open for this viewer');
      sec('det').open = false; sec('det').dispatchEvent(new w.Event('toggle')); await settle()}
    ok(!$('#f-q') && $('#dr [data-act=pick]').getAttribute('aria-expanded') === 'false', 'the link search stays closed behind Add link');
    $('#dr [data-act=pick]').click(); await settle();
    ok(d.activeElement === $('#f-q') && $('#pick [data-dep]') && $('#dr [data-act=pick]').getAttribute('aria-expanded') === 'true', 'Add link opens the search and focuses it');
    setv($('#f-q'), 'Role mapping'); await settle();
    ok($$('#pick [data-dep]').length === 1 && $('#pick .nm').textContent === 'Role mapping with security office', 'typing in the link search filters it');
    $('#pick [data-dep]').click(); await settle();
    const lid = $('#pick [data-dep]').dataset.dep;
    ok($(`#dep-${lid}`) && isOn($('#pick [data-dep]')) && /Depends on 1/.test($('#dr h3').textContent), 'ticking an item adds it as a link');
    // typing survives a re-render from another edit (and the autosave landing), with focus and caret
    {const f = $('#f-name'); f.focus(); setv(f, 'Half-typed nam'); f.setSelectionRange(4, 4);
      setv($('#f-q'), ''); await settle(); f.focus(); f.setSelectionRange(4, 4); $$('#pick [data-dep]').find(c => !isOn(c) && !c.disabled).click(); await saved();
      ok($('#f-name') === f && f.value === 'Half-typed nam' && d.activeElement === f && f.selectionStart === 4 && $('#save').textContent.startsWith('Saved'), 'typing the name survives a re-render from another edit and the autosave, with focus and caret');
      const s = $('#f-status'); s.focus(); await pick(s, 'doing');
      ok(d.activeElement === s && /In progress/.test($('#dr .info').textContent), 'changing the status re-renders the editor and focus stays on the status select')}
    $('#dr [data-act=pick]').click(); await settle();
    ok(d.activeElement === $('#f-pick') && !$('#f-q'), 'Close link search returns focus to its button');
    {const t = $(`#dlo-${lid}`), body = () => $('#dlk-' + lid);
      ok(body().hidden && t.getAttribute('aria-expanded') === 'false', 'a link is one compact row until edited');
      t.click(); await settle();
      ok(!body().hidden && body().querySelector('[data-lf=type]') && $('#dlo-' + lid).getAttribute('aria-expanded') === 'true' && d.activeElement === $('#dlo-' + lid), 'Edit opens a link\'s type, lag, status and note and keeps focus');
      await pick($('#lt-' + lid), 'SS');
      ok($(`#dep-${lid} .tp`).textContent === 'SS' && $(`#dep-${lid}`).classList.contains('SS'), 'changing a link\'s type updates its row');
      {const lg = $('#lg-' + lid); lg.focus(); change(lg, '12'); await settle();
        ok($(`#dep-${lid} .tp`).textContent === 'SS+9', 'lag commits on change, clamped to 9');
        const lb = lg.closest('.numf'); ok(lb.querySelector('.numf-b:not(.dn)').disabled, 'at its maximum the lag\'s + button is off');
        lb.querySelector('.numf-b.dn').click(); await settle();
        ok($(`#dep-${lid} .tp`).textContent === 'SS+8' && $('#lg-' + lid).value === '8', 'the lag\'s − button steps it down');
        $('#lg-' + lid).focus(); key('ArrowUp'); await settle();
        ok($(`#dep-${lid} .tp`).textContent === 'SS+9', 'ArrowUp in the lag field steps it up');
        const li = $('#lg-' + lid); ok(li.getAttribute('role') === 'spinbutton' && li.getAttribute('aria-valuenow') === '9' && li.closest('label').querySelector('input,button') === li, 'the lag is a named spinbutton, the first control in its label');
        commit(li, 'abc'); li.blur(); await settle();
        ok($('#lg-' + lid).value === ($(`#dep-${lid} .tp`).textContent.match(/[+-]\d+$/)?.[0].replace('+', '') ?? '0'), 'a refused number shows the stored one again once the field is left')}
      await pick($('#ls-' + lid), 'blocked');
      ok($(`#dep-${lid}`).classList.contains('bk') && $(`#dep-${lid} .dst`).textContent === 'Blocked', 'a link marked blocked shows it')}
    {const n = $('#f-notes'), pclick2 = (el, x = 5, y = 5, x2 = x) => {fire(el, 'pointerdown', x, y); fire(el, 'pointerup', x2, y); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: x2, clientY: y}))};
      pclick2($('#dr .info')); pclick2($('#tal'), 5, 5, 60); $('#tal').click(); await settle();
      ok(open(), 'clicks inside the editor, a press that moved and keyboard clicks leave it open');
      n.focus(); setta(n, 'Typed before clicking away');
      pclick2($('#rail .brand')); await settle();
      ok(!open() && !$('#dr').contains(d.activeElement), 'clicking the sidebar closes the editor');
      $('#undo').click(); await settle();
      ok(!open(), 'undo after closing leaves it closed')}
    // a chip opens the item it names
    await addTask(); $('#dr [data-act=pick]').click(); await settle(); setv($('#f-q'), 'Enforce row-level'); await settle(); $('#pick [data-dep]').click(); await settle();
    $('#dr .dep [data-go]').click(); await settle();
    ok(h2() === 'Task 2.2.2' && $('#f-name').value === 'Enforce row-level access' && /Held up by:/.test($('#dr .info').textContent), 'an item link opens that item, with what holds it up');
    {const t = $$('#dr .dep [data-go]').find(b => b.textContent.startsWith('2.2.1')); t.click(); await settle()}
    ok(h2() === 'Task 2.2.1' && /Blocked: Waiting on the approved role list/.test($('#dr .info').textContent), 'a blocked task says why');
    // Move up and down, then Delete with its confirm click
    {const up = $('#dr [data-act=up]'); up.click(); await settle();
      ok(h2() === 'Task 2.2.1', 'Move up at the top of its feature does nothing');
      $('#dr [data-act=down]').click(); await settle();
      ok(h2() === 'Task 2.2.2' && $('#f-name').value === 'Role mapping with security office', 'Move down swaps it with the next task');
      $('#dr [data-act=up]').click(); await settle();
      const del = $('#dr [data-act=del]'); del.click(); await settle();
      ok(open() && del.textContent === 'Click again to delete', 'Delete asks for a second click');
      del.click(); await settle();
      await saved();
      ok(!open() && !(await plan()).data.items.some(i => i.name === 'Role mapping with security office'), 'the second click deletes it and closes the editor');
      $('#undo').click(); await settle()}
    // a release's editor
    $('#add-btn').click(); await settle(); $('#add [data-add=rel]').click(); await settle();
    ok(open() && h2() === 'Release' && d.activeElement === $('#f-name') && /No tasks yet/.test($('#dr .info').textContent), 'Add > Release opens its editor with the name ready to type');
    setv($('#f-name'), 'R9 Smoke'); await settle();
    ok($('#rail-rel-l .rli.on .rln').textContent === 'R9 Smoke', 'typing the release name renames it in the sidebar');
    {const b = $('#dr [data-act=del-rel]'); b.click(); await settle(); ok(b.textContent.startsWith('Click again'), 'Delete release asks for a second click'); b.click(); await settle();
      ok(!open() && $('#rail-rel-n').textContent === '3', 'the second click deletes the release')}
    $('[data-view=map]').click(); await settle()}
  // History, Save version, Quick find, the shortcuts panel and Import (smoke.mjs 790-821, 852-857, 862-917)
  {    $('#hist-btn').click(); await settle();
    ok($('#hp #ver-btn') && $('#hist-btn').getAttribute('aria-pressed') === 'true', 'History opens with Save version at its top');
    ok($('#hp.open #hpl .hc') && /Smoke test/.test($('#hpl').textContent), 'the change log lists who changed what');
    $('#ver-btn').click(); await settle();
    ok($('#vdl') && d.activeElement === $('#vdn'), 'Save version opens its dialog with the name field focused');
    {const f0 = w.fetch; w.fetch = (u, o) => o && o.method === 'POST' && String(u).endsWith('/versions') ? Promise.resolve(new Response(JSON.stringify({error: 'disk full'}), {status: 500, headers: {'Content-Type': 'application/json'}})) : f0(u, o);
      setv($('#vdn'), 'Smoke baseline'); $('#vd-save').click(); await saved(); w.fetch = f0;
      ok($('#vdl') && $('#vdn').value === 'Smoke baseline', 'a failed Save version keeps its dialog open with the name typed')}
    $('#vd-save').click(); await saved();
    ok(!$('#vdl') && $('#hp [data-ht=versions]').getAttribute('aria-pressed') === 'true' && $('#hpl .hv b')?.textContent === 'Smoke baseline' && /Current/.test($('#hpl .hv').textContent), 'the named version is saved and shows first in Versions');
    $('#hp [data-hp=close]').click(); await settle();
    ok(!$('#hp').classList.contains('open') && !$('#hp .panel-hd') && d.activeElement === $('#hist-btn'), 'closing History empties it and puts focus back on its button');
    $('#hist-btn').click(); await settle(); key('Escape'); await settle();
    ok(!$('#hp').classList.contains('open'), 'Esc closes History');
    // Baseline compare (#335): a milestone added after "Smoke baseline", then Compare on that version.
    $('[data-view=grid]').click(); await settle(); $('[data-gadd=ms]').click(); await settle(); key('Escape'); await settle(); await saved();
    $('#hist-btn').click(); await settle(); $('#hp [data-ht=versions]').click(); await until(() => $$('#hpl [data-cmp]').length, 'a Compare button');
    $$('#hpl [data-cmp]')[0].click(); await until(() => $('#cmpbar'), 'the comparison bar');
    ok(/0 moved later, 0 earlier, 1 added, 0 removed/.test($('#cmpbar').textContent) && /Smoke baseline/.test($('#cmpbar').textContent), 'Compare in Versions shows what changed since that version in a bar');
    ok($('#gridv th.gchg') && $$('#gridv td[data-k=chg] .chip').some(c => c.textContent === 'New'), 'the Grid gets a Change column marking the new milestone');
    $('[data-view=gantt]').click(); await settle();
    ok($('#ganttv .tlp') && $$('#ganttv .tbase').length === 0, 'the Gantt draws no baseline bars when no dates changed');
    $('[data-view=map]').click(); await settle();
    ok($$('#grid .cmpb.new').length === 1, 'the map marks the new milestone New');
    $('#cmp-off').click(); await settle();
    ok(!$('#cmpbar') && !$('#grid .cmpb') && $('#hpl [data-cmp]')?.getAttribute('aria-pressed') === 'false', 'Stop comparing turns it off everywhere');
    $('#hp [data-hp=close]').click(); await settle(); $('#undo').click(); await settle(); await saved()}

  {const key = (k, o = {}, t = d.activeElement || d.body) => t.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...o}));
    const S = (await api('plans/' + $('#plans .rli.on').dataset.plan)).data, ts = S.items.filter(i => i.type === 'task'), name = ts[ts.length - 1].name;
    const back = $('#hist-btn'); back.focus();
    key('k', {ctrlKey: true}); await settle();
    const dlg = () => $('#qf'), q = $('#qf-q');
    ok(dlg() && dlg().getAttribute('role') === 'dialog' && dlg().getAttribute('aria-modal') === 'true' && d.activeElement === q, 'Ctrl+K opens the Quick find dialog with the search box focused');
    setv(q, name); await settle();
    const opts = $$('#qf-list [role=option]');
    ok(opts.length >= 1 && opts[0].querySelector('.qf-nm').textContent === name && opts[0].querySelector('mark') && q.getAttribute('aria-activedescendant') === opts[0].id, `typing a task name filters to it (${opts.length} match)`);
    key('Enter', {}, q); await settle();
    ok(!dlg() && isOpen() && $('#f-name')?.value === name, 'Enter opens the match in the editor');
    $('#dr [data-act=close]').click(); await settle();
    back.focus(); key('/'); await settle();
    ok(dlg(), '/ also opens Quick find');
    key('Escape'); await settle();
    ok(!dlg() && d.activeElement === back, 'Esc closes Quick find and puts focus back');
    key('?', {shiftKey: true}); await settle();
    const ks = () => $('#qf-keys');
    ok(ks() && /Quick find/.test(ks().textContent) && /Undo/.test(ks().textContent), '? opens the Keyboard shortcuts panel');
    key('Escape'); await settle();
    ok(!ks(), 'Esc closes the shortcuts panel');
    // #256: G sequences, the command palette, and nothing firing while typing in a field
    const tab = v => $('#tab-' + v).getAttribute('aria-selected') === 'true';
    back.focus(); key('?', {shiftKey: true}); await settle();
    ok(['General', 'Go to', 'Items', 'Map', 'Grid', 'Calendar', 'Poker'].every(g => $$('#qf-keys .qf-kh').some(h => h.textContent === g)), 'the shortcuts sheet lists its groups, Poker included');
    ok($$('#qf-keys dt').some(t => t.textContent === 'Page Down / Page Up'), 'the shortcuts sheet names Page Down / Page Up');
    const kt = [...$$('#qf-keys dt'), $('#srch-box')].map(t => t.textContent).join('|');
    ok($$('#qf-keys dt').some(t => t.textContent === 'Ctrl + K') && $('#srch-box kbd').textContent === 'Ctrl+K' && !/⌘|Cmd|Ctrl\//.test(kt), 'off a Mac, shortcut labels say Ctrl, never Ctrl/⌘ or Cmd');
    key('Escape'); await settle();
    back.focus(); key('g'); key('g'); await settle();
    ok(tab('grid'), 'G then G goes to the Grid');
    $('#ttl').focus(); key('g'); key('m'); key('?', {shiftKey: true}); await settle();
    ok(tab('grid') && !ks(), 'keys typed in a field do nothing');
    back.focus(); key('k', {ctrlKey: true}); await settle();
    setv($('#qf-q'), 'go to dependency map'); await settle();
    ok(dlg() && $('#qf-list [role=option] .qf-nm')?.textContent === 'Go to Dependency map' && $('#qf-list [role=option] kbd')?.textContent === 'G M', 'Ctrl+K opens the palette, which finds actions by name with their keys');
    key('Enter', {}, $('#qf-q')); await settle();
    ok(!dlg() && tab('map'), 'Enter on an action runs it');
    // #242: the visible search box, notes, filters, plans and Find on map
    $('#srch-box').click(); await settle();
    ok(dlg() && d.activeElement === $('#qf-q') && $('#qf-g-rc, #qf-g-cmd'), 'the app bar\'s search box opens search, with recent picks or actions while it is empty');
    const noted = S.items.find(i => i.type === 'task' && /\w{6,}/.test(i.notes || '')), nw = noted && (noted.notes.match(/\w{6,}/g) || []).find(x => !noted.name.toLowerCase().includes(x.toLowerCase()));
    if (nw) {setv($('#qf-q'), nw); await settle();
      ok($$('#qf-list [role=option] .qf-sn mark').some(m => m.textContent.toLowerCase() === nw.toLowerCase()), 'a word only in an item\'s notes finds it, with a notes snippet')}
    setv($('#qf-q'), 'type:task'); await settle();
    const nt = +($('#qf-g-tp')?.textContent.split('· ')[1]);
    ok($('.qf-chip.on')?.textContent === 'type:task' && nt > 8 && $$('[aria-labelledby=qf-g-tp] .qf-ic .dot').length === 8 && $('[aria-labelledby=qf-g-tp] .qf-more'), `type:task shows as a chip and finds the plan's ${nt} tasks, 8 at a time with Show all`);
    setv($('#qf-q'), 'owner:'); await settle();
    ok($('#qf-g-sg') && $$('#qf-list [role=option]').some(o => /^owner:/.test(o.textContent)), 'typing owner: suggests owners');
    setv($('#qf-q'), 'zq '.repeat(11)); await settle();
    ok(/at most 200 characters and 10 words/.test($('[aria-labelledby=qf-g-op]')?.textContent || ''), 'a search past 10 words says so instead of asking the server');
    setv($('#qf-q'), $('#ttl').value); await until(() => $('#qf-g-pl'), 'the Plans group');
    ok(/Plans · \d/.test($('#qf-g-pl').textContent), 'search finds plans by name, from the server');
    setv($('#qf-q'), 'type:task'); await settle();
    // #275: the Gantt's own collapsed rows open for the current match when it shows, and as ‹ › step
    const gtogs = () => $$('#ganttv .tll [data-gtog]:not([data-gtog^="__"])'), hitAt = () => $('#hitbar').previousElementSibling.textContent.match(/\[data-id="([\w-]+)"\]\{outline:var\(--hit-ring-at\)/)[1];
    key('Escape', {}, $('#qf-q')); await settle(); $('[data-view=gantt]').click(); await settle();
    for (const b of gtogs().filter(b => b.getAttribute('aria-expanded') === 'true' && b.closest('.tll.obj'))) b.click();
    await settle(); $('[data-view=map]').click(); await settle();
    $('#srch-box').click(); await settle(); setv($('#qf-q'), 'type:task'); await settle();
    key('Enter', {ctrlKey: true}, $('#qf-q')); await settle();
    $('[data-view=gantt]').click(); await settle();
    ok($(`#ganttv .tll[data-id="${hitAt()}"]`) && gtogs().some(b => b.getAttribute('aria-expanded') === 'false'), 'switching to the Gantt opens the collapsed row holding the current match, and only that');
    $('#hit-prev').click(); await settle();
    {const id = w.localStorage.getItem('planner.last'), P = (await api('plans/' + id)).data.items, gcol = JSON.parse(w.localStorage.getItem('planner.gcol.' + id) || '[]');
      const up = []; for (let x = P.find(i => i.id === hitAt()); x?.parent; x = P.find(i => i.id === x.parent)) up.push(x.parent);
      ok(up.length && !up.some(a => gcol.includes(a)), '‹ on the Gantt opens the rows holding the match it lands on')}
    for (let b; (b = gtogs().find(b => b.getAttribute('aria-expanded') === 'false'));) {b.click(); await settle()}
    $('[data-view=map]').click(); await settle();
    $('#srch-box').click(); await settle(); setv($('#qf-q'), 'type:task'); await settle();
    key('Enter', {ctrlKey: true}, $('#qf-q')); await settle();
    ok(!dlg() && $('#hitbar')?.textContent.startsWith(`1 of ${nt}`), 'Ctrl+Enter shows every match on the map with "1 of N"');
    ok($('#hitbar').previousElementSibling.textContent.includes('opacity:var(--hit-o,var(--hit-dim))') && ![...d.styleSheets].some(s => [...s.cssRules].some(r => r.cssText.includes('#hitbar'))), 'the bar brings its own fading rule, not a body:has(#hitbar) one that restyles the map on every change to <body> (#325)');
    $('#hit-next').click(); await settle();
    ok($('#hitbar').textContent.startsWith(`2 of ${nt}`), '› steps to the next match');
    // ‹ › skip matches the view can't draw: done tasks with the Filter hiding them
    $('#flt-btn').click(); await settle(); $('#flt [data-fs=done]').click(); await settle(); key('Escape'); await settle();
    {const off = +($('#hit-n .hitbar-off')?.textContent.match(/(\d+) not on the map/)?.[1] || 0), seen = new Set();
      for (let i = 0; i < nt; i++) {$('#hit-next').click(); await settle(); if ($(`#grid .b[data-id="${hitAt()}"]`)) seen.add(hitAt())}
      ok(off > 0 && seen.size === nt - off, `with done tasks filtered out, the bar counts ${off} matches not on the map and › steps through only the ${nt - off} it draws`)}
    $('#flt-btn').click(); await settle(); $('#flt [data-fs=done]').click(); await settle(); key('Escape'); await settle();
    back.focus(); key('Escape'); await settle();
    ok(!$('#hitbar'), 'Esc clears the matches');
    const rows = $$('#grid .lr').length; back.focus(); key('g'); key('n'); await settle();
    ok($$('#grid .lr').length === rows && tab('map'), 'a G followed by a letter that goes nowhere does nothing')}

  {const pl = {title: 'Priority smoke', itemIds: 'key', items: [{id: 'o', type: 'obj', parent: null, name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat', color: '#2f6fdb'},
      {id: 'a', type: 'task', parent: 'f', name: 'Task 1', key: 'UDM-101'}, {id: 'b', type: 'task', parent: 'f', name: 'Task 2', key: 'UDM-102', deps: [{id: 'a'}]}, {id: 'c', type: 'task', parent: 'f', name: 'Task 3', key: 'UDM-103', deps: [{id: 'a'}]}]};
    $('#imp-file').click(); await settle(); $('#impx').value = JSON.stringify(pl); $('#impparse').click(); await saved();
    ok(!$('#impd') && $('#ttl').value === 'Priority smoke', 'a plan file pasted into Import opens as a new plan');
    const more = $('#imp-file'); more.focus(); more.click(); await settle();
    ok($('#impd') && d.activeElement === $('#impf'), 'a dialog takes focus when it opens');
    d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    ok(!$('#impd') && d.activeElement === more, 'Esc closes the dialog and focus goes back to its opener');
    // Priority rows on the map (#73): task 1 blocks tasks 2 and 3; ranked 1, 3, 2 the rows follow the ranks, the steps and links stay
    const rowIds = () => $$('#grid .labels .lr').map(e => e.dataset.id || e.classList[1]).join(), left = id => $(`#grid .b[data-id="${id}"]`).style.left;
    const links = () => $$('#grid path.e title').map(t => t.textContent.split(':')[0]).sort().join();
    const vwDis = async id => {$('#vw-btn').click(); await settle(); const r = $('#vwl ' + id).getAttribute('aria-disabled') === 'true'; press('Escape'); await settle(); return r};
    const breakdown = rowIds(), links0 = links(), lefts0 = ['a', 'b', 'c'].map(left).join();
    ok(!$('#rows-sw').hidden && $('#rows-sw [data-rows=tree]').getAttribute('aria-pressed') === 'true', 'the Rows switch shows on the map, on Breakdown');
    $('#rows-sw [data-rows=prio]').click(); await settle();
    ok(rowIds() === 'nph,a,b,c' && await vwDis('#exp') && await vwDis('#col'), 'Priority rows: no objective or feature rows, every task under Not prioritized in outline order; Expand all and Collapse features are off');
    const rank = async (id, v) => {$(`#grid .lr[data-id="${id}"]`).click(); await settle(); commit($('#f-prio'), v); await settle()};
    await rank('a', '1'); await rank('c', '2'); await rank('b', '3');
    ok(rowIds() === 'a,c,b,nph' && $$('#grid .labels .prk').map(e => e.textContent).join() === '1 ·,2 ·,3 ·' && $('#grid .lr[data-id=c] .fpl b')?.textContent === '1.1' && $('#grid .lr[data-id=c] .fpl span')?.textContent === 'Feat', 'ranked 1, 3, 2 the rows run 1, 3, 2 with their rank and feature pill');
    ok(left('b') === left('c') && left('a') !== left('b') && ['a', 'b', 'c'].map(left).join() === lefts0 && links() === links0 && /UDM-101 → UDM-102/.test(links()) && /UDM-101 → UDM-103/.test(links()), 'tasks 2 and 3 still share a step and both links are drawn as before');
    $('#grid .lr[data-id=c]').click(); await settle(); if (!isOpen()) {$('#grid .lr[data-id=c]').click(); await settle()} $('#dr [data-act=down]').click(); await settle();
    ok(rowIds() === 'a,b,c,nph', 'Move down steps a task down the priority order');
    $('#undo').click(); await settle();
    ok(rowIds() === 'a,c,b,nph', 'one Undo puts it back');
    $('#dr [data-act=close]').click(); await settle();
    $('.tabs [data-view=grid]').click(); await settle();
    const gp = () => $$('#gridv td[data-k=prio]').map(td => td.textContent).join();
    ok(gp() === ',,1,3,2', 'the Grid has a Priority column');
    $('#gridv [data-sort=prio]').click(); await settle();
    ok(gp() === '1,2,3' && $$('#gridv td[data-k=name]').map(td => td.dataset.id).join() === 'a,c,b', 'clicking its header sorts the Grid by priority');
    $('#gridv [data-sort=prio]').click(); await settle(); $('#gridv [data-sort=prio]').click(); await settle();
    $('.tabs [data-view=map]').click(); await settle();
    ok(rowIds() === 'a,c,b,nph', 'the map keeps Priority rows after switching views');
    $('#rows-sw [data-rows=tree]').click(); await settle();
    {$('#grid .lr[data-id=f]').click(); await settle(); if (!isOpen()) {$('#grid .lr[data-id=f]').click(); await settle()}
      ok($('#f-colbtn').getAttribute('aria-label') === 'Color: #0588f0', 'a feature\'s colour button shows its colour, an earlier palette\'s shown as today\'s');
      $('#f-colbtn').click(); await settle();
      ok($$('#f-colors [data-col]').length === 11 && $('#f-colors [data-col="#0588f0"]').getAttribute('aria-pressed') === 'true', 'the colour popover lists the palette and No color, the current one pressed');
      $('#f-colors [data-col="#3e9b4f"]').click(); await settle();
      ok(!$('#f-colors') && $('#f-colbtn').getAttribute('aria-label') === 'Color: #3e9b4f', 'clicking a swatch sets the colour and closes the popover');
      $('#f-colbtn').click(); await settle(); typeTo($('#f-color'), '#12345'); await settle();
      ok($('#f-colbtn').getAttribute('aria-label') === 'Color: #3e9b4f', 'a half-typed hex colour is not taken');
      typeTo($('#f-color'), '#AB34CD'); await settle();
      ok($('#f-colbtn').getAttribute('aria-label') === 'Color: #ab34cd', 'a full hex colour typed in the popover is taken');
      press('Escape', $('#f-color')); await settle(); $('#dr [data-act=close]').click(); await settle()}
    ok(rowIds() === breakdown && !await vwDis('#exp') && Object.keys(w.localStorage).some(k => k.startsWith('planner.rows.') && w.localStorage.getItem(k) === 'tree'), 'back on Breakdown the rows are as before, and the choice is remembered for this plan')}

  // keyboard paths: view tabs move with arrow keys; the editor gives focus back to where it was
  {const tab = v => $(`.tabs [data-view=${v}]`), k = (kk, el) => el.dispatchEvent(new w.KeyboardEvent('keydown', {key: kk, bubbles: true, cancelable: true}));
    tab('map').click(); await settle(); tab('map').focus(); k('ArrowRight', tab('map')); await settle();
    ok(d.activeElement === tab('grid') && tab('grid').getAttribute('aria-selected') === 'true' && !$('#gridv').hidden && tab('grid').tabIndex === 0 && tab('map').tabIndex === -1, 'ArrowRight on the Map tab moves focus to Grid and shows it');
    k('Home', tab('grid')); await settle();
    ok(d.activeElement === tab('map') && !$('#board').hidden, 'Home goes back to the first tab');
    const row = $('#grid .lr.task[data-id]'), id = row.dataset.id; row.focus(); k('Enter', row); await settle();
    ok(d.activeElement === $('#f-name'), 'Enter on a row opens it with focus in the editor');
    k('Escape', $('#f-name')); await settle();
    ok(!isOpen() && d.activeElement?.dataset.id === id, 'closing the editor puts focus back on its row')}

  // the app is named Relyk Chains (#63): title, sidebar and download names
  ok(d.title === 'Relyk Chains' && $('.brand h1').textContent === 'Relyk Chains', 'tab title and sidebar heading say Relyk Chains');
  {const got = [], click = w.HTMLAnchorElement.prototype.click, co = w.URL.createObjectURL;
    w.URL.createObjectURL = () => 'blob:smoke'; w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = function () {if (this.download) got.push(this.download); else click.call(this)};
    $('#app-set').click(); await settle();
    $('#ap-backup').click(); await settle(); $('#ap-x').click(); await settle();
    for (const m of ['json', 'csv']) {$('#more-btn').click(); await settle(); $(`#more [data-m=${m}]`).click(); await settle()}
    w.HTMLAnchorElement.prototype.click = click; w.URL.createObjectURL = co;
    ok(/^relyk-chains-backup-\d{4}-\d\d-\d\d\.json$/.test(got.find(n => n.includes('backup'))) && got.filter(n => /^relyk-chains-.+\.(json|csv)$/.test(n)).length === 3, 'backup and plan downloads are named relyk-chains-… (' + got.join(', ') + ')')}

  // Downloads through More, read back from the Blob they make.
  const grab = async name => {const got = [], co = w.URL.createObjectURL, click = w.HTMLAnchorElement.prototype.click;
    w.URL.createObjectURL = b => {got.push(b); return 'blob:smoke'}; w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () {got.name = this.download};
    $('#more-btn').click(); await settle(); $(`[data-m=${name}]`).click(); await settle();
    w.URL.createObjectURL = co; w.HTMLAnchorElement.prototype.click = click;
    const text = await new Promise(r => {const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(got[0])});
    return {text, name: got.name}};
  const src = readFileSync(join(ROOT, 'web', 'test', 'classic', 'import.js'), 'utf8'), parseCSV = new Function(src.slice(src.indexOf('function parseCSV'), src.indexOf('const colIdx')) + 'return parseCSV')();
  {const live = async () => (await api('plans')).length, n0 = await live(), all = await (await fetch(origin + 'api/export')).text();
    $('#imp-file').click(); await settle(); const imp = $('#impf');
    Object.defineProperty(imp, 'files', {configurable: true, value: [Object.assign(new w.File([all], 'planner-backup-2026-01-01.json'), {text: async () => all})]});
    imp.dispatchEvent(new w.Event('change', {bubbles: true})); await saved();
    const k = JSON.parse(all).plans.length; ok(k > 0 && await live() === n0 + k && !$('#impd'), `an old planner-backup-….json still imports (${k} plans restored)`)}

  // Jira: a Jira CSV export maps to the plan, the Jira download parses back, and importing it into the same plan adds nothing
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli.on').dataset.plan)).data}, jtxt = readFileSync(join(ROOT, 'tests', 'jira-export.csv'), 'utf8');
    const drop = async (txt, name) => {$('#imp-file').click(); await settle(); const imp = $('#impf'); Object.defineProperty(imp, 'files', {configurable: true, value: [Object.assign(new w.File([txt], name), {text: async () => txt})]}); imp.dispatchEvent(new w.Event('change', {bubbles: true})); await settle()};
    const toCur = () => pick($('#im-dest'), 'cur');
    await drop(jtxt, 'jira-export.csv');
    ok(/Jira export/.test($('#impmap').textContent) && $('#im-blocks').value !== '-1' && $('#im-cat').value !== '-1' && $('#im-parent').value !== '-1', 'a Jira CSV is recognised and its Parent, Blocks and Status Category columns are mapped');
    ok(/2 objectives, 3 features, 5 tasks, 3 links and 2 releases/.test($('#impsum').textContent), 'the import summary counts what it found: ' + $('#impsum').textContent);
    const nt = $('#impnote').textContent;
    ok(/1 sub-task became a task/.test(nt) && /1 dependency entry names no item/.test(nt) && /1 issue with more than one Fix Version/.test(nt) && /Priority, Original estimate, Outward issue link \(Relates\)/.test(nt), 'it says what was skipped and why: ' + nt);
    $('#impgo').click(); await saved();
    // How Jira columns map to items, links and releases is pinned against the classic import by web/test/import.test.ts.
    const p = await plan();
    const jd = await grab('jira'), rows = parseCSV(jd.text), h = rows[0], col = n => h.indexOf(n), row = s => rows.find(r => r[col('Summary')] === s), iid = s => row(s)[col('Issue Id')];
    const blk = s => row(s).filter((v, i) => v && h[i] === 'Outward issue link (Blocks)').sort().join();
    ok(rows.length === 11 && row('Profile page')[col('Parent')] === iid('Account portal') && row('Account portal')[col('Issue Type')] === 'Epic' && row('Customer self-service')[col('Issue Type')] === 'Initiative' && blk('Login page') === [iid('Profile page'), iid('Invoice list')].sort().join() && row('Login page')[col('Assignee')] === 'Priya Shah' && row('Login page')[col('Due date')] === '2027-01-15' && row('Login page')[col('Fix Version/s')] === 'R1' && row('Invoice list')[col('Status')] === 'Blocked', 'the Jira download parses back: Issue Id/Parent hierarchy, Blocks links, assignee, due date, Fix Version');
    ok(jd.name === 'relyk-chains-jira-export-jira.csv', 'More > Download for Jira (CSV) saves ' + jd.name);
    await drop(jd.text, 'jira-again.csv'); await toCur();
    ok($('#impsum').textContent === 'Nothing new to add. 10 already in this plan will be updated.', 'importing the Jira download into the same plan matches every item: ' + $('#impsum').textContent);
    $('#impgo').click(); await saved();
    const p2 = await plan();
    ok(JSON.stringify(p2.items) === JSON.stringify(p.items) && p2.releases.length === 2, 'and changes nothing');
    $('#app-set').click(); await settle(); $('#ap-sample').click(); await saved();
    const sp = await plan(), sd = await grab('jira'), srows = parseCSV(sd.text), sh = srows[0], lab = srows.filter(r => r.some((v, i) => sh[i] === 'Labels' && v === 'relyk-milestone')).length;
    ok(lab === sp.items.filter(i => i.type === 'ms').length && srows.some(r => /-- Relyk Chains --\n[^]*\(SS/.test(r[sh.indexOf('Description')])), 'milestones go out labelled and SS links as description text');
    await drop(sd.text, 'sample-jira.csv'); await toCur();
    ok($('#impsum').textContent === `Nothing new to add. ${sp.items.length} already in this plan will be updated.`, 'the sample plan round-trips through the Jira download without duplicates: ' + $('#impsum').textContent);
    $('#impclose').click(); await settle();
    ok(!$('#impd'), 'Cancel closes Import')}

  // Import into this plan (#239): a tasks-only file goes in the feature selected in the plan, or one picked, with no
  // objective or feature made up; a row's Goes under can be changed; one Undo takes the import back
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli.on').dataset.plan)).data};
    const p0 = await plan(), fid = n => p0.items.find(i => i.name === n).id, groups = p => p.items.filter(i => i.type === 'obj' || i.type === 'feat').length;
    $(`#grid .labels [data-id="${fid('Source connectors')}"]`).click(); await settle();
    $('#imp-file').click(); await settle(); $('#impx').value = 'Summary,Status\nPoller,To Do\nRetry,Done\n'; $('#impparse').click(); await settle();
    ok($('#im-featname') && !$('#im-feat'), 'into a new plan, tasks with no feature go in a new feature named in the dialog');
    await pick($('#im-dest'), 'cur');
    ok($('#im-feat')?.value === 'f:' + fid('Source connectors') && !$('#im-featname') && !$('#im-obj') && !$('#im-objname'), 'into this plan they go in the feature selected in the plan, and no objective is asked for');
    ok($('#impsum').textContent === 'Will add 2 tasks to 1.2 Source connectors. No objectives or features created.', 'the summary says where they go: ' + $('#impsum').textContent);
    const under = () => $('#imprev [aria-label="Retry goes under"]');
    await pick(under(), 'f:' + fid('Query service'));
    ok(/^Will add 2 tasks\. No objectives or features created\.$/.test($('#impsum').textContent) && under().textContent === '2.1 Query service', 'a row can go under another feature: ' + $('#impsum').textContent);
    $('#impgo').click(); await saved();
    const p = await plan(), by = n => p.items.find(i => i.name === n);
    ok(by('Poller').parent === fid('Source connectors') && by('Retry').parent === fid('Query service') && groups(p) === groups(p0), 'the tasks land in the features picked; no objective or feature is made');
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'z', ctrlKey: true, bubbles: true, cancelable: true}));
    ok((await plan()).items.length === p0.items.length, 'one Undo takes the import back')}

  // A feature name on two of the plan's features (#239): its rows ask for a pick and stay unticked until one is made
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli.on').dataset.plan)).data};
    const paste = async t => {$('#imp-file').click(); await settle(); $('#impx').value = t; $('#impparse').click(); await settle()};
    await paste('Summary,Issue key,Issue Type,Objective\nTwin,T-1,Epic,A\nTwin,T-2,Epic,B\n'); $('#impgo').click(); await saved();
    const p = await plan(), t2 = p.items.find(i => i.key === 'T-2').id;
    await paste('Summary,Feature\nLoose,Twin\n'); await pick($('#im-dest'), 'cur');
    const box = () => $('#imprev tr[data-imk="r0"] [role=checkbox]'), under = () => $('#imprev [aria-label="Loose goes under"]');
    ok(box().disabled && box().getAttribute('aria-checked') === 'false' && under().textContent === 'Pick a feature' && $('#impgo').disabled, 'a row under a name two features share asks for a pick and stays unticked');
    await pick(under(), 'f:' + t2);
    ok(box().getAttribute('aria-checked') === 'true' && !$('#impgo').disabled && /^Will add 1 task to 2\.1 Twin\./.test($('#impsum').textContent), 'picking a feature ticks it: ' + $('#impsum').textContent);
    $('#impgo').click(); await saved();
    const q = await plan(); ok(q.items.find(i => i.name === 'Loose').parent === t2 && q.items.length === p.items.length + 1, 'and it goes there, with nothing else made')}

  // Import's preview (#186): tick the rows to import; a group ticks what's under it; Only new into this plan updates nothing
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli.on').dataset.plan)).data};
    const csv = n => `Summary,Issue key,Issue Type,Parent,Status,Inward issue link (Blocks)\nAlpha,S-1,Epic,,To Do,\n${n},S-2,Story,S-1,To Do,\nA two,S-3,Story,S-1,Done,S-2\nBeta,S-4,Epic,,To Do,\nB one,S-5,Story,S-4,To Do,\n`;
    const paste = async t => {$('#imp-file').click(); await settle(); $('#impx').value = t; $('#impparse').click(); await settle()};
    const box = s => $(`#imprev button[aria-label^="Import ${s}"]`), on = s => box(s).getAttribute('aria-checked');
    await paste(csv('A one'));
    ok($$('#imprev tbody tr[data-imk]').length === 6 && /5 of 5 rows selected/.test($('#imcount').textContent) && [...$('#imprev tbody').querySelectorAll('tr[data-imk]')].every(r => r.querySelector('[role=checkbox]').getAttribute('aria-checked') === 'true'), 'the preview lists every row as the item it makes, all ticked');
    box('S-2').click(); await settle();
    ok(/Depends on S-2 \(not selected\)/.test($('#imprev .imw').textContent), 'a ticked row waiting on an unticked one is flagged');
    $('#imprev .imw button').click(); await settle();
    ok(on('S-2') === 'true' && !$('#imprev .imw'), 'Also select it ticks that row again');
    box('S-3').click(); box('S-4').click(); await settle();
    ok(on('S-4') === 'false' && on('S-5') === 'false' && on('S-1') === 'mixed', 'unticking a feature unticks its tasks; a partly ticked feature shows a dash');
    ok(/^Will import 1 objective, 1 feature, 1 task, 0 links .* 3 rows not selected; 1 link to or from them will be skipped\.$/.test($('#impsum').textContent), 'the summary follows the ticks: ' + $('#impsum').textContent);
    $('#impgo').click(); await saved();
    const p = await plan();
    ok(p.items.filter(i => i.key).map(i => i.key).sort().join() === 'S-1,S-2' && p.items.length === 3, 'only the ticked rows (and the objective above them) are imported');
    await paste(csv('A one renamed')); await pick($('#im-dest'), 'cur');
    const res = s => box(s).closest('tr').lastElementChild.textContent;
    ok(res('S-1') === 'No change' && /^Updates /.test(res('S-2')) && res('S-3') === 'New', 'into this plan each row says New, Updates or No change');
    $('#imnew').click(); await settle();
    ok(!box('S-2') && on('S-3') === 'true' && on('S-1') === 'mixed' && /^Will add 1 feature and 2 tasks\. 2 rows not selected/.test($('#impsum').textContent), 'Only new unticks and hides the rows already in the plan: ' + $('#impsum').textContent);
    $('#impgo').click(); await saved();
    const p2 = await plan(), by = k => p2.items.find(i => i.key === k);
    ok(by('S-2').name === 'A one' && by('S-3').parent === by('S-1').id && by('S-5') && p2.items.length === 6, 'importing only the new rows updates nothing and puts them under the features already there')}

  // Undo and the L key reach the page when no field has focus
  {const before = $('#ttl').value; const t = $('#ttl'); t.focus(); setv(t, before + ' x'); t.blur(); await settle();
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'z', ctrlKey: true, bubbles: true, cancelable: true})); await settle();
    ok($('#ttl').value === before, 'Ctrl+Z outside a field undoes the last change');
    const lines = () => w.localStorage.getItem('planner.lines'), l0 = lines();
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'l', bubbles: true, cancelable: true})); await settle();
    ok(lines() !== l0, 'L toggles dependency lines');
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'l', bubbles: true, cancelable: true})); await settle()}

  // Decision log (#330): add a decision, edit and link it, Undo, find it by a word in its reason, and see it in the item's editor
  {ok($('#dec-btn'), 'without a sign-in the Decision log is in the sidebar');
    $('#dec-btn').click(); await settle();
    const n0 = (await mplan()).data.decisions?.length ?? 0;
    ok($('#decs') && (n0 ? $('#dec-q') : $('#dec-empty #dec-add1')), 'the Decision log opens in the main area: its list, or a centered empty state with New decision');
    $('#dec-add').click(); await settle();
    typeTo($('#dec-title'), 'Use the vendor feed'); typeTo($('#dec-why'), 'Cheaper than a bespoke extract'); d.activeElement.blur(); await settle();
    $('#dec-st [data-st=decided]').click(); await settle();
    $('#dec-link').click(); await settle(); $('#dec-links button[data-dlink]').click(); await settle(); await saved();
    const dec = (await mplan()).data.decisions?.[0];
    ok(dec?.title === 'Use the vendor feed' && dec.why === 'Cheaper than a bespoke extract' && dec.status === 'decided' && dec.items.length === 1 && $$('#dec-ul .log-row').length === n0 + 1, 'New decision adds one; its title, reason, status and linked item save with the plan');
    d.activeElement.blur(); press('z', d.body, {ctrlKey: true}); await settle();
    ok(!$('#dec-links .irow') && $('#dec-title').value === 'Use the vendor feed', 'Undo takes back the link and keeps the decision');
    $('#dec-links button[data-dlink]').click(); await settle(); await saved();
    typeTo($('#dec-q'), 'zz-nothing'); await settle();
    ok($('#dec-none')?.textContent === 'No decisions match.', 'the list search says when nothing matches');
    typeTo($('#dec-q'), ''); await settle();
    $('#dec-fs [data-st=superseded]').click(); await settle();
    ok(!$(`#dec-ul [data-dec="${dec.id}"]`) && $('#dec-fs [data-st=superseded]').getAttribute('aria-pressed') === 'true', 'the list\'s status choices filter it');
    $('#dec-fs [data-st=all]').click(); await settle();
    $('#dec-back').click(); await settle();
    ok($('#dec-nosel #dec-nosel-add') && $(`#dec-ul [data-dec="${dec.id}"]`), 'with nothing picked the panel is a centered page with New decision');
    $(`#dec-ul [data-dec="${dec.id}"]`).click(); await settle();
    d.activeElement.blur(); press('k', d, {ctrlKey: true}); await settle(); setv($('#qf-q'), 'bespoke'); await settle();
    const hit = $$('#qf-list [role=option]').find(o => o.getAttribute('aria-label').startsWith('Decision') && o.textContent.includes('Use the vendor feed'));
    ok(hit, 'Quick find finds the decision by a word in its reason');
    hit.click(); await settle();
    ok(!$('#qf') && $('#decs') && $('#dec-title')?.value === 'Use the vendor feed', 'picking the hit opens the decision in the log');
    const decId = (await mplan()).data.decisions[0].id;
    $('#dec-arch').click(); await settle(); await saved();
    ok((await mplan()).data.decisions[0].archived === true && !$(`#dec-ul [data-dec="${decId}"]`) && $('#dec-arch-on') && $('#dec-pane.arch'), 'Archive keeps the decision open but drops it from the list until Show archived');
    $('#dec-arch').click(); await settle();
    $('#dec-del').click(); await settle(); $('#dec-del').click(); await settle(); await saved();
    ok(!(await mplan()).data.decisions?.some(x => x.id === decId) && $('#toast-act'), 'Delete asks for a second click, then offers Undo');
    $('#toast-act').click(); await settle(); await saved();
    ok((await mplan()).data.decisions?.[0]?.id === decId && $('#dec-title')?.value === 'Use the vendor feed', 'Undo puts the decision back where it was');
    $('#dec-links [data-go]').click(); await settle();
    ok(!$('#decs') && $('#f-decs [data-dec-open]')?.textContent === 'Use the vendor feed', 'a linked item opens in the plan, and its editor lists the decision');
    $('#dr [data-act=close]').click(); await settle()}

  // Risks & issues (#328): add an entry, link it, make it overdue, see the flag on the map and in the item's editor, filter, Quick find, Undo
  {ok($('#raid-btn'), 'without a sign-in Risks & issues is in the sidebar');
    $('#raid-btn').click(); await settle();
    ok($('#raids') && $('#raid-empty #raid-add1') && !$('#raid-filt'), 'the Risks & issues log opens in the main area, empty: a centered New risk or issue');
    $('#raid-add1').click(); await settle();
    ok($('#raid-filt') && $('#raid-pane'), 'New risk or issue opens the form beside the list and its filters');
    typeTo($('#raid-title'), 'Vendor feed slips'); typeTo($('#raid-notes'), 'The zebrafeed contract is unsigned'); d.activeElement.blur(); await settle();
    commit($('#raid-due'), '2020-01-02'); await settle();
    $('#raid-link').click(); await settle(); $('#raid-links button[data-dlink]').click(); await settle(); await saved();
    const r = (await mplan()).data.raid?.[0];
    ok(r?.title === 'Vendor feed slips' && r.type === 'risk' && r.status === 'open' && r.due === '2020-01-02' && r.items.length === 1 && $$('#raid-ul .log-row').length >= 1, 'New entry adds an open risk; its title, notes, due date and link save with the plan');
    ok($('#raid-ul .log-row.on .chip.late.bad') && $('#raid-ul .log-row.on .chip.raid-ty[data-tone=risk]'), 'an open entry past its due date shows as overdue in the list, with its type chip');
    $('#raid-st [data-st=closed]').click(); await settle();
    ok(!$('#raid-ul .log-row.on') && $('#raid-none')?.textContent === 'No entries match these filters.', 'the Open filter hides a closed entry');
    press('z', d.body, {ctrlKey: true}); await settle(); await saved();
    ok((await mplan()).data.raid?.[0]?.status === 'open' && $('#raid-ul .log-row.on'), 'Undo reopens it');
    d.activeElement?.blur?.(); press('k', d, {ctrlKey: true}); await settle(); setv($('#qf-q'), 'zebrafeed'); await settle();
    const hit = $$('#qf-list [role=option]').find(o => o.getAttribute('aria-label').startsWith('RAID entry') && o.textContent.includes('Vendor feed slips'));
    ok(hit, 'Quick find finds the entry by a word in its notes');
    hit.click(); await settle();
    ok(!$('#qf') && $('#raids') && $('#raid-title')?.value === 'Vendor feed slips', 'picking the hit opens the entry in the log');
    // Links in text (#353): # opens the picker, Enter inserts the second hit, which joins Linked items and shows as a chip.
    {const t = $('#raid-notes'); typeTo(t, t.value + ' #'); await settle();
      const opts = $$('#raid-notes-lt [role=option]');
      ok(opts.length > 1 && t.getAttribute('aria-expanded') === 'true' && t.getAttribute('aria-activedescendant') === 'raid-notes-lt-0', 'typing # in the notes opens the link picker');
      press('ArrowDown', t); await settle(); press('Enter', t); await settle(); t.blur(); await settle(); await saved();
      const x = (await mplan()).data.raid?.[0], to = opts[1].dataset.lto;
      ok(x.notes.endsWith(`[[item:${to}]] `) && x.items.length === 2 && x.items[1] === to && $(`[data-ltview=raid-notes] .lt-chip[data-link="${to}"]`),
        'Enter inserts the link, adds the item to Linked items and shows it as a chip')}
    const linked = r.items[0];
    $('#raid-links [data-go]').click(); await settle();
    ok(!$('#raids') && $(`[data-id="${linked}"] [data-raid=late]`), 'a linked item opens in the plan with a red RAID flag');
    ok($('#f-raid [data-raid-open]')?.textContent === 'Risk: Vendor feed slips', 'the item editor lists the entry');
    $('#dr [data-act=close]').click(); await settle()}

  // Status report (#332): save one with a summary and RAG, change the plan, and the saved one still reads as it was sent
  {ok($('#rpt-btn'), 'without a sign-in the Status report is in the sidebar');
    $('#rpt-btn').click(); await until(() => $('#rpt-doc #rpt-prog'), 'the report');
    ok($('#rpt') && $('#rpt-progress') && $('#rpt-ms') && $('#rpt-ext') && $('#rpt-raid')?.textContent.includes('Vendor feed slips') && $('#rpt-dec'), 'the report opens with progress, milestones, externals, and RAID and decisions while those modules are on');
    typeTo($('#rpt-sum'), 'Steady week.'); $('#rpt-rag [data-rag=amber]').click(); await settle();
    $('#rpt-save').click(); await until(() => $('#rpt-saved-by'), 'the saved report');
    const sent = $('#rpt-doc').textContent;
    ok($$('#rpt-ul [data-rpt]').length === 1 && $('#rpt-summary')?.textContent === 'Steady week.' && $('#rpt-doc .rag.amber') && !$('#rpt-sum'), 'Save report lists it and opens it read-only with its summary and RAG');
    $('#raid-btn').click(); await settle(); if (!$('#raid-title')) {$('#raid-ul .log-row').click(); await settle()}
    typeTo($('#raid-title'), 'Vendor feed renamed'); d.activeElement.blur(); await settle(); await saved();
    $('#rpt-btn').click(); await until(() => $('#rpt-doc #rpt-prog'), 'the new report');
    ok($('#rpt-raid')?.textContent.includes('Vendor feed renamed'), 'a new report follows the plan');
    $('#rpt-ul [data-rpt]').click(); await until(() => $('#rpt-saved-by'), 'the saved report again');
    ok($('#rpt-doc').textContent === sent && sent.includes('Vendor feed slips'), 'the saved report is unchanged after the plan changes');
    $('#rpt-arch').click(); await until(() => $('#rpt-arch-t'), 'the archived toggle');
    ok(!$('#rpt-ul') && $('#rpt-saved-by').textContent.includes('Archived'), 'Archive moves the report out of the current list (#356)');
    $('#rpt-del').click(); await settle(); $('#rpt-del').click(); await until(() => $('#rpt-save'), 'the new report after Delete');
    ok(!$('#rpt-arch-t') && !$('[data-rpt]'), 'Delete, clicked twice, removes the report');
    $(`[data-plan="${w.localStorage.getItem('planner.last')}"]`).click(); await settle();
    ok(!$('#rpt') && $('#views'), 'picking the plan in the sidebar leaves the report')}

  // Portfolio (#379): the open plan's rows on the shared timeline; a row opens its item in the plan
  {$('#pf-btn').click(); await until(() => $('#pf-chart [data-pf-row] .pf-open'), 'the portfolio');
    ok($$('#pf-chart .pf-k-obj').length > 0 && $('#pf-chart .pf-k-rel'), 'the Portfolio shows objectives and releases');
    $('#pf-chart .pf-k-feat .pf-open').click(); await settle();
    ok(!$('#pf') && $('#views'), 'a Portfolio row opens its item in the plan')}

  ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  // Behind a sign-in proxy (--trust-user-header) the server's name replaces the typed one, read only. The page reads
  // the server's health once, at load (no Store.db.init global), so a second page loads with health saying so.
  {let ld2; const dom2 = new JSDOM(html, {url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w2) {
      w2.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}}; w2.Element.prototype.scrollIntoView = () => {}; w2.scrollTo = () => {};
      w2.fetch = (u, o) => String(u).endsWith('api/health') ? Promise.resolve(new Response(JSON.stringify({ok: true, version: 'x', signin: true, user: 'Alex Kim', sign_out: '/oauth2/sign_out'}), {status: 200})) : fetch(new URL(u, base), o);
      w2.localStorage.setItem('planner.user', 'Smoke test'); instrument(w2); ld2 = new Promise(r => w2.addEventListener('load', r))}});
    const w2 = dom2.window, $2 = s => w2.document.querySelector(s); await ld2; await saved();
    $2('#acct-btn').click(); await settle();
    $2('#me').focus(); $2('#me').dispatchEvent(new w2.Event('change', {bubbles: true}));
    ok($2('#me').readOnly && $2('#me').value === 'Alex Kim' && $2('#me-n').textContent === 'Alex Kim' && $2('#avi').textContent === 'AK' && $2('#acct-btn').getAttribute('aria-label').startsWith('Signed in as Alex Kim') && $2('#me-h').textContent.includes('sign-in') && w2.localStorage.getItem('planner.user') === 'Smoke test', 'signed in through a proxy, Your name shows the sign-in name read only and leaves the typed one alone');
    ok($2('#acct-out')?.getAttribute('href') === '/oauth2/sign_out' && $2('#acct-out').textContent === 'Sign out', 'with --sign-out-url the account menu has Sign out, going to the proxy');
    w2.close();
    $('#acct-btn').click(); await settle();
    ok(!$('#me').readOnly && $('#me').value === 'Smoke test' && !$('#me-h').textContent.includes('sign-in') && !$('#acct-out'), 'without a sign-in proxy Your name is typed as before');
    pclick($('#tal')); await settle()}
} catch (e) {
  console.log('FAIL crashed: ' + (e.stack || e)); fails++;
} finally {
  server?.stop();
}
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
