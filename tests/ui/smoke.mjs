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
import {boxTxt, dateTxt, settle, saved, until} from './lib.mjs';
import {ok, smoke} from './smoke-page.mjs';

await smoke(async ({origin, base, html, w, d, $, $$, fire, pclick, key, api, press, isOpen, opts, isOn, setVal, typeTo, commit, pick}) => {
  const planSet = async () => {$('#more-btn').click(); await settle(); $('#more [data-m=plan]').click(); await settle()};
  ok($('#conn') === null && $('#acct-btn'), 'the account menu is closed at start');
  {const hb = $('#hist-btn'); key('Tab'); hb.focus(); await settle();
    ok($('.tip')?.textContent.startsWith('Change log and saved versions') && hb.getAttribute('aria-label') === 'History' && !hb.hasAttribute('title'), 'focusing a toolbar button shows its tooltip; its name stays its aria-label');
    hb.blur(); await settle(); ok(!$('.tip'), 'the tooltip goes when focus leaves');
    ok(!$$('[title]').length, 'no element uses the browser\'s title tooltip');
    ok($('#undo').getAttribute('aria-description') === '(Ctrl+Z)' && !$('#grid .b[data-tip]').hasAttribute('aria-description'), 'a hint is a control\'s description, less what its name says already (#934)');
    const bar = $('#grid .b'); bar.dispatchEvent(new w.PointerEvent('pointerover', {bubbles: true, pointerType: 'mouse'}));
    ok(!$('.tip'), 'a map bar\'s tooltip waits a moment');
    await until(() => $('.tip'), 'the map bar\'s tooltip'); ok($('.tip')?.textContent.startsWith(bar.getAttribute('data-tip')) && bar.getAttribute('aria-label') === bar.getAttribute('data-tip'), 'hovering a map bar shows its hint, the same text as its accessible name');
    press('Escape'); await settle(); ok(!$('.tip'), 'Esc hides it');
    const lra = $('#grid .lra'); key('Tab'); lra.focus(); await settle();
    ok($('.tip')?.textContent.startsWith(lra.getAttribute('aria-label')), 'keyboard focus on a row\'s + shows its hint at once'); lra.blur(); await settle()}
  // No globals: the bundle is one closure. Element ids are on window by spec; anything else is a leak.
  {const own = new Set([...Object.getOwnPropertyNames(new JSDOM('', {runScripts: 'dangerously', pretendToBeVisual: true}).window), 'ResizeObserver', 'PointerEvent', 'TextDecoder', 'fetch', 'structuredClone', 'revealed', 'scrolls', 'ticks', '__busy']);
    const got = Object.getOwnPropertyNames(w).filter(k => !own.has(k) && !d.getElementById(k) && !k.startsWith('__REACT'));
    ok(!got.length, 'the page adds no globals' + (got.length ? ': ' + got.join(' ') : ''))}
  ok($$('#plans [data-plan]').length === 1 && $('#ttl').value === 'Sample plan', 'the sample plan, the server\'s only plan, opens');
  ok(/^6 of 22 done · \d+%$/.test($('#tal .ptx').textContent) && $$('#tal .pbs').length >= 4 && $$('#tal .pbs').every(b => /^[1-9]\d* /.test(b.getAttribute('aria-label'))), 'the summary shows task progress and a bar split by status, labelled with counts');
  ok(!$('#note').hidden, 'the sample note shows on the sample plan');
  // No sign-in, so no team features: coming back to the tab asks for the plans and for nothing of a team's.
  {const real = w.fetch, asked = [];
    w.fetch = (u, o) => {asked.push(new URL(String(u), base).pathname.replace(/^.*\/api\//, '')); return real(u, o)};
    d.dispatchEvent(new w.Event('visibilitychange')); await until(() => asked.includes('plans'), 'the plans asked for'); await settle(); await settle(); w.fetch = real;
    const other = asked.filter(p => !/^plans(\/|$)/.test(p) || /\/comments$/.test(p));
    ok(!other.length, 'without a sign-in, coming back to the tab asks for no team data' + (other.length ? ': ' + other.join(', ') : ''))}

  // More holds only this plan's actions; its downloads are in the sidebar's Export (#1073, decision 291), and app-scoped actions sit in Settings > Plans (decision 36)
  $('#more-btn').click(); await settle();
  ok($('#more') && !$('#more [data-m=sample]') && !$('#more [data-m=backup]') && $$('#more [role=menuitem]').map(b => b.dataset.m).join() === 'plan,dup,scn,arch', 'More holds only this plan\'s actions: settings, duplicate, scenarios, archive');
  key('Escape'); await settle();
  ok(!$('#more') && d.activeElement === $('#more-btn'), 'Esc closes More and returns focus to its button');
  ok(d.title === $('#ttl').value + ' · Relyk Chains', 'the browser tab names the plan: ' + d.title);
  $('#app-set').click(); await settle();
  ok(d.title === 'Settings · Relyk Chains', 'and Settings');
  ok($('#apd #ap-sample') && $('#apd #ap-backup') && w.location.hash === '#settings', 'Settings is a page at #settings, with New sample plan and the backup');
  $('#ap-sample').click(); await saved();
  ok(!$('#apd') && $$('#plans [data-plan]').length === 2 && $('#plans .rli.on .rln').textContent === 'Sample plan 2', 'New sample plan closes Settings and opens a second sample, numbered');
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
    key('Escape'); await settle();
    ok(!$('#smd') && $('#lit[data-focus=warn][aria-pressed=true]') && /link conflict/.test($('#lit').textContent), 'with Details shut the line still shows what is highlighted (#642)');
    key('Escape'); await settle();
    ok(!$('#lit') && pressed() === '', 'and Esc clears it');
    $('[data-view=grid]').click(); await settle(); chip('late').click(); await settle();
    ok($('[data-view=map]').getAttribute('aria-selected') === 'true' && chip('late').getAttribute('aria-pressed') === 'true', 'a chip clicked on the Grid goes to the map and highlights there');
    chip('late').click(); await settle();
    ok(!$('#smd'), 'Esc closes Details');
    // #595: blocked, milestones and externals read the same in the summary, the map's section rows, the Board and the
    // Status report.
    {const blocked = chip('blocked').querySelector('b').textContent;
      $('#smd-btn').click(); await settle();
      const det = $('#smd').textContent, [, mr, mn] = /(\d+) of (\d+) milestones/.exec(det), [, xd, xn] = /(\d+) of (\d+) external items delivered/.exec(det);
      key('Escape'); await settle();
      const msRow = $('#grid .lr.msh .ow')?.textContent, xRow = $('#grid .lr.exth .ow')?.textContent;
      $('[data-view=board]').click(); await settle(); const col = String($$('.kn-card[data-col=blocked]').length);
      $('[data-view=map]').click(); await settle();
      $('#tab-report').click(); await until(() => $('#rpt-doc #rpt-prog'), 'the report'); const rpt = $('#rpt-prog').textContent;
      ok(blocked === '1' && col === blocked && rpt.includes(`, ${blocked} blocked,`), `blocked: the summary (${blocked}), the Board's column (${col}) and the Status report agree`);
      ok(mn === '6' && msRow === `${mr} of ${mn} reached` && rpt.includes(`${mr} of ${mn} milestones reached`), `milestones: the summary, the map's row (${msRow}) and the report count all ${mn}`);
      ok(xn === '5' && xRow === `${xd} of ${xn} delivered` && rpt.includes(`${xd} of ${xn} external`), `externals: the summary, the map's row (${xRow}) and the report count all ${xn}`);
      $(`[data-plan="${w.localStorage.getItem('planner.last')}"]`).click(); await settle()}
    // #591: the Grid's Flags > Late lists the items the summary counts late, not those only held up by overdue work.
    {const late = chip('late').querySelector('b').textContent;
      $('[data-view=grid]').click(); await settle(); $('#gvf-btn').click(); await settle(); $('[data-gvf="flags:late"]').click(); await settle();
      const rows = $$('#gridv tbody tr').filter(r => /\b(task|ms|ext)\b/.test(r.className)).length;
      $('#gvf-clear').click(); key('Escape'); await settle(); $('[data-view=map]').click(); await settle();
      ok(String(rows) === late, `Flags > Late in the Grid lists as many items as the summary counts late: ${rows} and ${late}`)}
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
    ok($('#save [role=status]') && $('#save').tabIndex === 0 && /^Saved \w+ \d+, /.test($('#save').getAttribute('aria-label')) && $('#save').nextElementSibling === $('#hist-btn'), 'the save state is a focusable dot with a live status, left of History, its date and time in its label');
    $('#save').click(); await until(() => $('#savep') && !/Loading/.test($('#savep').textContent), 'the save popover to load');
    ok($('#savep') && $('#savep').getAttribute('role') === 'dialog' && $('#savep').getAttribute('aria-label') && /Last change/.test($('#savep').textContent) && !/Loading/.test($('#savep').textContent) && $('#savep [data-act=open-hist]'), 'clicking the dot shows when it was saved and the last change');
    $('#savep [data-act=open-hist]').click(); await settle();
    ok($('#hp').classList.contains('open') && !$('#savep'), 'and opens History, closing the popover');
    $('#hp [data-hp=close]').click(); await settle();
    ok(/^As of \w+ \d+$/.test($('#asof-btn').textContent), 'the app bar shows the status date');
    $('#asof-btn').click(); await settle();
    ok(isOpen() && $('#c-asof') && $('#dr .panel-hd h2').textContent === 'Plan settings' && $('#dr').getAttribute('aria-label') === 'Plan settings', 'As of in the header opens the status date in Plan settings, and the panel is named so (#674)');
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
    const oid = $('#grid .sp.obj.on').dataset.id; key('Escape'); await settle();
    const shut = !isOpen() && !!$('#grid .sp.obj.on') && !!d.activeElement?.matches(`#grid .lr[data-id="${oid}"]`);
    key('Escape'); await settle();
    ok(shut && !$('#grid .sp.obj.on') && !isOpen(), 'Esc closes the editor, keeping the item selected with focus on its row; a second Esc clears the selection')}
  {$('#flt-btn').click(); await settle();
    ok($$('#grid .b.waiting').length > 0 && $$('#grid .b.waiting').every(b => b.getAttribute('aria-label').includes(': To do, waiting on a link')), 'waiting tasks are labelled "To do, waiting on a link" on the map');
    const doneBars = $$('#grid .b.done').length; $('#flt [data-fs=done]').click(); await settle();
    ok($$('#grid .b').length === bars - doneBars && $$('#grid .b.done').length === 0, 'unticking Done hides done tasks on the map');
    $('#fltsum [data-fp=all]').click(); await settle();
    ok($$('#grid .b').length === bars, 'Clear shows every task again');
    $('#tal').click(); await settle()}
  // the Sprint filter (#552): two sprints' tasks, ghosts of linked work it hides, via lines through it, then cleared
  {const items = (await mplan()).data.items.filter(i => i.type === 'task'), inSp = items.filter(i => ['Sprint 9', 'Sprint 10'].includes(i.sprint)).length;
    const ghost = (t, of) => $$('#grid [data-ghost]').find(g => g.textContent === t && g.getAttribute('aria-label').includes(of)), cnt = () => $$('#grid [data-ghost]').length + $$('#grid .vtg').length;
    pclick($('#tal')); await settle(); $('#flt-btn').click(); await settle();
    const sps = $$('#flt [data-fsp]').map(e => e.dataset.fsp);
    ok(sps.includes('Sprint 9') && sps.includes('Sprint 10') && sps.at(-1) === '' && $('#flt [data-fsp=""]').closest('label').textContent === `No sprint${items.filter(i => !i.sprint).length}`, 'the filter lists the plan\'s sprints, then No sprint, each with its task count');
    $('#flt [data-fsp="Sprint 9"]').click(); await settle(); $('#flt [data-fsp="Sprint 10"]').click(); await settle();
    ok($('#fltsum').textContent.startsWith(`Showing ${inSp} of 22 tasks: in Sprint 9, Sprint 10`) && $('#flt-btn .cnt')?.textContent === '1' && $$('#grid .b').length === inSp, 'picking two sprints shows only their tasks and counts as one filter');
    ok(JSON.parse(w.localStorage.getItem('planner.flt.' + w.localStorage.getItem('planner.last'))).sprints.join() === 'Sprint 9,Sprint 10', 'the sprints picked are remembered with the filter');
    pclick($('#tal')); await settle();
    const g = ghost('1.2.3 · no sprint', 'It waits on 1.2.2 ');
    ok(g && /^1\.2\.3 .+: no sprint, hidden by the filter\. It waits on 1\.2\.2 /.test(g.getAttribute('aria-label')), 'a link to a task the filter hides ends in a ghost naming it and its sprint');
    ok($$('#grid .vtg').some(t => /^2\.1\.3 → M\d+ through work the filter hides: 2\.1\.4 /.test(t.getAttribute('aria-label'))) && $$('#grid path.e.via').length === $$('#grid .vtg').length, 'shown items linked through hidden tasks get a via line, its tag listing what is between');
    g.click(); await settle();
    ok(barOf('1.2.3') && $('#grid .b.on') === barOf('1.2.3'), 'clicking a ghost opens its task, which shows while open');
    key('Escape'); await settle(); key('Escape'); await settle();
    ok(!barOf('1.2.3') && ghost('1.2.3 · no sprint', 'It waits on 1.2.2 '), 'closed again, it is a ghost again');
    $('#flt-btn').click(); await settle(); $('#flt [data-fsq=clear]').click(); await settle();
    ok($$('#grid .b').length === bars && !cnt() && $('#fltsum').hidden, 'Clear in the Sprint section shows every task again, with no ghosts or via lines');
    $('#flt [data-fsp=""]').click(); await settle();
    ok($$('#grid .b').length === items.filter(i => !i.sprint).length && $('#fltsum').textContent.includes('in no sprint'), 'No sprint shows the tasks without one');
    $('#fltsum [data-fp=all]').click(); await settle(); $('#tal').click(); await settle();
    ok($$('#grid .b').length === bars && !cnt(), 'Clear restores the map')}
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
    press('Escape'); await settle(); press('Escape'); await settle();
    ok(!$('#grid .hid, #grid .cl, #grid .chip.dir') && !$('#grid').classList.contains('sfo') && !isOpen(), 'Esc closes the editor, and a second Esc brings the full map back')}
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
    ok(h && +h.textContent > 0 && h.dataset.tip.startsWith(`${h.textContent} links hidden while collapsed: `) && h.dataset.tip.includes(out), 'the collapsed row shows how many links it hides and names their other ends');
    barOf(out).click(); await settle();
    ok(into1().length > 0 && into1().every(p => p.classList.contains('cl')), 'selecting a task draws its chain\'s lines into the collapsed row');
    press('Escape'); await settle(); press('Escape'); await settle();
    ok(!into1().length, 'clearing the selection (Esc twice) hides them again');
    row('1').querySelector('.lhc').click(); await settle();
    ok(!row('1').querySelector('.lhc') && row('1.1') && $$('#grid path.e').length === n0, 'clicking the count expands the row and brings every line back')}
  {const es = () => $$('#grid path.e'), n0 = es().length, g0 = $$('#grid line.g').length, linesOn = () => w.localStorage.getItem('planner.lines') !== '0';
    const vwState = async id => {$('#vw-btn').click(); await settle(); const b = $('#vwl ' + id), r = [b.getAttribute('aria-checked'), b.getAttribute('aria-disabled')]; press('Escape'); await settle(); return r};
    ok(n0 > 0 && linesOn() && !w.localStorage.getItem('planner.lines'), 'a fresh browser opens the map with dependency lines on');
    // Focus is on the row Esc left it on, where L would link that row (below).
    d.activeElement.blur(); press('l'); await settle();
    ok(!es().length && !$('#grid .tp.lk') && !$('#grid .lnh') && w.localStorage.getItem('planner.lines') === '0', 'L hides every dependency line, tag and nudge band, and remembers it');
    ok($$('#grid line.g').length === g0 && g0 > 0 && $$('#grid .rgl').length > 0, 'milestone, external and release gate lines stay');
    ok((await vwState('#tags')).join() === 'false,true', 'Link tags is disabled while lines are off');
    press('t'); await settle(); ok(!tagsOn() && !w.localStorage.getItem('planner.tags'), 'so T does nothing');
    barOf('2.1.3').click(); await settle();
    ok(es().length > 0 && es().length < n0 && es().every(p => p.classList.contains('cl')) && !$('#grid path.e.hid'), 'selecting a task draws only its chain\'s lines');
    press('Escape'); await settle(); press('Escape'); await settle();
    ok(!es().length, 'clearing the selection (Esc twice) hides them again');
    $('#grid .rmk.planned').click(); await settle();
    ok(es().length > 0 && !$('#grid path.e.hid'), 'selecting a release draws the lines between the work it needs');
    press('Escape'); await settle();
    $('[data-view=grid]').click(); await settle(); press('l'); await settle();
    ok(!linesOn() && (await vwState('#lines'))[1] === 'true', 'L does nothing outside the map');
    $('[data-view=map]').click(); await settle();
    {const ttl = $('#ttl'); ttl.focus(); press('l', ttl); await settle(); ok(!linesOn(), 'or while typing in a field'); ttl.blur()}
    press('L'); await settle();
    ok(es().length === n0 && linesOn() && (await vwState('#tags'))[1] !== 'true' && w.localStorage.getItem('planner.lines') === '1', 'L again brings every line back');
    const r = $$('#grid .lr').find(x => x.querySelector('.cd')?.textContent === '2.1.3'); r.focus(); press('l', r); await until(() => $('#dr.open #f-pick')?.getAttribute('aria-expanded') === 'true', 'L on a focused row to open its dependency picker (#610)');
    ok(linesOn() && $('#f-name').value === r.querySelector('.nm').textContent, 'L on a focused row, with nothing selected, adds a dependency to it and leaves the lines alone (#610)');
    $('#dr [data-act=close]').click(); await settle(); press('Escape'); await settle(); d.activeElement.blur()}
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
    $('#dr [data-act=rules]').click(); await settle();
    $('#rules-dlg [data-act=rule-add]').click(); await settle();
    ok($$('#rules-dlg [data-rule] [data-rk]').length === 2 && $('#dr #rules-sum')?.textContent.includes('then remove the label review'), 'Plan settings > Add rules… opens the rules dialog; Add a rule adds a When/Then row, shown as a sentence in the panel (#414, #487)');
    $('#rules-dlg').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'z', ctrlKey: true, bubbles: true, cancelable: true})); await settle();
    ok(!$('#rules-dlg [data-rule]') && $('#rules-dlg'), 'Ctrl+Z in the rules dialog, which saves as you go, undoes the new rule and leaves the dialog open (#487)');
    $('#rules-dlg [data-act=rules-done]').click(); await settle();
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
    // Another finger down and up again (#1029) leaves the drag to the first; the window losing focus calls it off.
    {const fin = (el, type, x, y, id) => {const e = new PE(type, {bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0}); Object.defineProperty(e, 'pointerId', {value: id}); el.dispatchEvent(e)};
      const x = parseFloat(bar().style.left) + 6, y = parseFloat(bar().style.top) + 5, el = bar();
      fin(el, 'pointerdown', x, y, 7); fin(w, 'pointermove', x + cw, y, 7); fin(d.body, 'pointerdown', 0, 0, 8); fin(w, 'pointermove', 0, 0, 8); fin(w, 'pointerup', 0, 0, 8);
      const on = !!$('#grid .ghost'); w.dispatchEvent(new w.Event('blur')); fin(w, 'pointerup', x + cw, y, 7); await settle();
      ok(on && !$('#grid .ghost') && bar().style.left === left0, 'a second finger lifted doesn\'t drop what the first is dragging, and a window that loses focus puts it back')}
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
  {const tb = [...$('.tools').children].map(e => e.id), at = id => tb.indexOf(id);
    ok(at('flt-btn') < at('vw-btn') && at('vw-btn') < at('add-btn') && at('add-btn') < at('undo'), 'the toolbar groups what you see (Filter, View) before what you change (Add, Undo), with Legend and Full screen last');
    ok(at('undo') === tb.length - 3, 'Undo keeps its place from the right end on every view (#514)');
    {const c = w.getComputedStyle($('[role=tablist][aria-label=View]').parentElement);
      ok(!/auto|scroll|hidden/.test(c.overflow + c.overflowX), 'the tab row is not a scroll box, so nothing can slide its first tab out of sight (#572)')}
    $('.tabs [data-view=gantt]').click(); await settle();
    ok($('#zm-grp').hidden && !$('#lgd-btn').hidden && !$('#ganttv').hidden && $('#board').hidden && $('#tab-gantt').getAttribute('aria-selected') === 'true' && $('#tab-gantt').tabIndex === 0 && $('#tab-map').tabIndex === -1, 'Gantt shows its panel; map zoom hides off the map; the legend stays');
    $('#tab-gantt').focus(); key('ArrowRight'); await settle();
    ok(!$('#relv').hidden && d.activeElement === $('#tab-rel'), 'arrow keys move along the view tabs and show the view');
    ok($('#flt-btn').disabled && !$('#flt-btn').hidden && !$('#vw-btn').disabled && $('#rows-sw').hidden, 'Filter stays in place but is off on Releases, where there is nothing to filter; View is on for every tab (#1085); Rows is the map\'s');
    $('.tabs [data-view=map]').click(); await settle();
    ok(!$('#zm-grp').hidden && !$('#flt-btn').disabled && !$('#vw-btn').disabled && !$('#rows-sw').hidden, 'and come back on the map')}
  $('#fs-btn').click(); await settle();
  ok($('#app').classList.contains('fullmap') && $('#fs-btn').getAttribute('aria-pressed') === 'true', 'Full screen hides the sidebar and header');
  $('#fs-btn').click(); await settle();
  ok(!$('#app').classList.contains('fullmap'), 'and the button brings them back');
  $('#fs-btn').click(); await settle(); $('#app-set').click(); await settle();
  ok($('#apd') && !$('#app').classList.contains('fullmap'), 'going to Settings ends full screen, so its title and Back show (#687)');
  $('#ap-x').click(); await until(() => $('#fs-btn'), 'the plan to show again');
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
  // milestone and external lines (#564), drawn with nothing selected and before the bars, so those cover them
  {const row = c => $$('#ganttv .tll').find(r => r.querySelector('.cd')?.textContent === c).dataset.id, line = (m, t) => $(`#ganttv .tlln[data-m="${row(m)}"][data-task="${row(t)}"]`);
    ok(line('M2', '1.1.1') && line('M2', '1.1.3') && line('X3', '1.3.2')?.classList.contains('late') && !line('X1', '1.2.2').classList.contains('late'), 'the Gantt draws each milestone\'s and external\'s lines, a conflict in the late colour');
    ok($$('#ganttv .tllh').some(l => l.dataset.tip.startsWith('Conflict: 1.3.2 is planned to start ')) && $('#ganttv .tlls').compareDocumentPosition($('#ganttv .tk')) & 4, 'a line\'s tooltip says why it conflicts, and bars are drawn over the lines');
    // Clicking a marker picks its tasks: each tick or switch is the real link, one Undo step, its line drawn at once.
    const mark = c => $(`#ganttv .tmk[data-id="${row(c)}"][data-tdrag]`), box = c => $(`#tlpk [data-ptask="${row(c)}"]`), undo = async () => {$('#undo').click(); await settle()};
    const deps = async c => (await saved(), (await api('plans/' + w.localStorage.getItem('planner.last'))).data.items.find(i => i.id === row(c)).deps);
    mark('M3').click(); await until(() => $('#tlpk'), 'the milestone\'s picker');
    ok($('#tlpk h2').textContent === 'Achieved when these tasks are done' && $('#tlpk-n').textContent === '0 of 1 done' && box('1.3.3').getAttribute('aria-checked') === 'true' && !line('M3', '1.2.2'), 'clicking a milestone on the Gantt lists the plan\'s tasks, the ones it requires ticked');
    box('1.2.2').click(); await settle();
    ok(line('M3', '1.2.2') && $('#tlpk-n').textContent === '0 of 2 done' && (await deps('M3')).some(l => l.id === row('1.2.2') && l.type === 'FS'), 'ticking a task adds the link and draws its line');
    await undo();
    ok(!line('M3', '1.2.2') && box('1.2.2').getAttribute('aria-checked') === 'false', 'one Undo takes it back');
    $('#tlpk-x').click(); await settle(); mark('X3').click(); await until(() => $('#tlpk h2')?.textContent.startsWith('Tasks held up'), 'the external\'s picker');
    const bar = $(`#ganttv .tk[data-id="${row('1.3.2')}"]`), end = () => +line('X3', '1.3.2').getAttribute('d').split('H').at(-1), left = Math.round(parseFloat(bar.style.left)), right = Math.round(parseFloat(bar.style.left) + parseFloat(bar.style.width)), was = end();
    box('1.3.2').closest('.tlpk-r').querySelector('[data-pend=FF]').click(); await settle();
    ok(was === left && end() === right && (await deps('1.3.2')).find(l => l.id === row('X3')).type === 'FF', 'switching an external\'s task to Finish moves its line to the bar\'s end and changes the link');
    await undo();
    ok(end() === left && (await deps('1.3.2')).find(l => l.id === row('X3')).type === 'FS', 'and Undo puts both back');
    $('#tlpk-x').click(); await settle();
    ok(!$('#tlpk'), 'the picker closes');
    // A bar with only actual dates connects by dragging, both ways. jsdom lays nothing out, so its box is stubbed.
    const tll = $$('#ganttv .tll').find(r => r.dataset.id === row('1.2.2')), shut = async () => {$('#dr [data-act=close]').click(); await settle()};
    tll.click(); await settle();
    for (const f of ['due', 'startBy']) {$('#f-' + f).closest('.datef').querySelector('[aria-label="Clear date"]').click(); await settle()}
    await shut();
    const only = () => $(`#ganttv .tko[data-id="${row('1.2.2')}"]`), over = el => {d.elementFromPoint = () => el}, grip = el => el.querySelector('.tlgrip');
    ok(only() && parseFloat(only().style.left) > 0 && parseFloat(only().style.width) >= 4 && only().querySelector('.sg').style.left === '0px' && grip(only()), 'a task with only actual dates has a bar of its real place and length, with a handle');
    const types = async () => (await deps('1.2.2')).filter(l => l.id === row('X3')).map(l => l.type).join();
    for (const [x, type] of [[120, 'FS'], [180, 'FF']]) {
      const el = only(); el.getBoundingClientRect = () => ({left: 100, right: 200, x: 100, y: 0, top: 0, bottom: 18, width: 100, height: 18}); over(el);
      fire(grip(mark('X3')), 'pointerdown', 10, 10); fire(w, 'pointermove', x, 9); fire(w, 'pointerup', x, 9); await settle();
      ok(await types() === type, `an external dropped on its ${type === 'FS' ? 'start' : 'end'} half adds a ${type} link`)}
    over(mark('M3')); fire(grip(only()), 'pointerdown', 10, 10); fire(w, 'pointermove', 60, 60); fire(w, 'pointerup', 60, 60); await settle();
    ok(line('M3', '1.2.2') && (await deps('M3')).some(l => l.id === row('1.2.2')), 'and its own handle, dropped on a milestone, adds that link');
    // Esc ends a drag with the button still down: the click its release sends opens nothing; the next click does.
    for (const [what, from] of [['connecting', () => grip(only())], ['date', () => $(`#ganttv .tk[data-id="${row('1.3.2')}"]`)]]) {
      const was = JSON.stringify(await deps('M4')), bar2 = from().closest('[data-id]'); over(mark('X3'));
      fire(from(), 'pointerdown', 10, 10); fire(w, 'pointermove', 90, 10); press('Escape', d.body); await settle();
      fire(bar2, 'pointerup', 90, 10); bar2.click(); await settle();
      ok(!isOpen() && JSON.stringify(await deps('M4')) === was && !$('.tldrag, .tdrag'), `Esc cancels a ${what} drag, and letting go over its bar opens nothing`);
      pclick(bar2); await settle(); ok(isOpen(), 'the next click opens it'); await shut()}
    delete d.elementFromPoint; for (let i = 0; i < 5; i++) await undo();
    ok(!only() && !line('M3', '1.2.2') && await types() === '', 'Undo takes the drags and the cleared dates back')}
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
    // A release is picked from the Releases tab now that the sidebar lists none (#1067); it stays picked on the Gantt.
    $('[data-view=rel]').click(); await settle();
    $('#relv .rr[data-rel]').dispatchEvent(new w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 40})); await settle();
    $('#cm [data-cm=r-edit]').click(); await settle();
    $('[data-view=gantt]').click(); await settle();
    ok(s0 > 0 && shut() < s0 && $('#ganttv').hidden === false, 'highlighting a release on the Gantt opens the Gantt rows holding its tasks');
    await viewItem('#exp')}
  $('[data-view=map]').click(); await settle();
  // milestones and externals: pin to a later gate, reset to auto, undo
  ok($('#grid .lr[data-id]').getAttribute('aria-roledescription') === 'item row' && $('#row-hint')?.textContent === 'Press Enter to open' && $$('#grid .b').every(b => b.getAttribute('role') === 'img'), 'map rows say they open with Enter, and bars are labelled images');
  {const x2 = () => $$('#grid .xk').find(e => e.getAttribute('aria-label').startsWith('X2')), bar221 = () => barOf('2.2.1').style.left, left0 = bar221();
    x2().click(); await settle();
    commit($('#f-step'), '1'); await settle();
    ok(x2().getAttribute('aria-label').includes('pinned to the gate after step 1') && $('#dr [data-act=unpin]') && $('#f-stepst').textContent.startsWith('Pinned') && bar221() !== left0, 'a gate typed in the step field pins an external item and pushes what waits on it');
    $('#dr [data-act=unpin]').click(); await settle();
    ok(!x2().getAttribute('aria-label').includes('pinned') && !$('#dr [data-act=unpin]') && bar221() === left0, 'Reset to auto clears the pin');
    $('#undo').click(); await settle();
    ok(x2().getAttribute('aria-label').includes('pinned'), 'undo restores the pin');
    $('#undo').click(); await settle();
    $('#dr [data-act=close]').click(); await settle()}
  // A task's step typed in the popup (#506): one edit, one Undo
  {barOf('2.2.1').click(); await settle(); const f = () => $('#f-step'), s0 = +f().value;
    commit(f(), String(s0 + 3)); await settle();
    ok(f().value === String(s0 + 3) && $('#f-stepst').textContent.startsWith('Pinned') && $('#dr [data-act=unpin]'), 'a step typed in the popup moves the task there and pins it');
    $('#undo').click(); await settle();
    ok(f().value === String(s0) && $('#f-stepst').textContent === `Auto (step ${s0})`, 'one Undo puts it back');
    $('#dr [data-act=close]').click(); await settle()}
  // After every commit the step box shows the task's real step, even while it keeps focus (#596)
  {barOf('1.2.2').click(); await settle(); const f = () => $('#f-step'), s0 = f().value;
    commit(f(), '7'); await settle();
    ok(f().value === '7' && $('#f-stepst').textContent.startsWith('Pinned') && !$('#f-steph').textContent.includes('allow'), 'a pinned task says so once, beside the step box');
    commit(f(), ''); await settle();
    ok(f().value === '7', 'emptying the step box of a task pinned at 7 shows 7 again');
    $('#dr [data-act=unpin]').click(); await settle(); f().focus();
    commit(f(), '0'); await settle();
    ok(s0 === '3' && f().value === '3' && $('#f-stepst').textContent === 'Auto (step 3)', 'a step 0 typed for a task at step 3 shows 3 again');
    $('#undo').click(); await settle(); $('#undo').click(); await settle();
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
  $('#add-btn').click(); await settle(); $('#add [data-add=rel]').click(); await saved();
  ok(!$('#board').hidden && $('#relv').hidden && isOpen() && $('#f-name').value === 'R3' && (await plan()).data.releases.length === 4, 'the map\'s Add > Release keeps the map in view and opens the new R3, the number after R2 (#615)');
  $('#undo').click(); await settle();
  $('[data-view=rel]').click(); await settle();
  $('#add-btn').click(); await settle(); $('#add [data-add=rel]').click(); await saved();
  ok(!$('#relv').hidden && $('#relv .relp h2')?.textContent === 'R3' && (await plan()).data.releases.length === 4 && $('#tab-rel').getAttribute('aria-selected') === 'true', 'Add > Release on Releases opens the new release page');
  $('#undo').click(); await settle();
  ok($('#relv .relp') === null && $$('#relv .rr').length === 3, 'undoing it returns to the release list');
  ok($$('[aria-current=page]').length === 1 && $('#plans .rli.on[data-plan]') && !$('#rail-rel') && !$('#rail [data-rp]') && !/Releases/.test($('#rail').textContent), 'on Releases the open plan is the sidebar\'s one page, and the sidebar lists no releases (#1067)');
  ok($('#pf-btn').compareDocumentPosition($('#rail-plans')) & 4 && $('#rail-srch').compareDocumentPosition($('#pf-btn')) & 4 && !$('#rail-team'), 'under Search, Portfolio is the first entry of the sidebar\'s list, above the plans, without a sign-in too (#1067)');
  {const r0 = $('#relv .rr'), cells = [...r0.children];
    ok($('#relv .rl-hd')?.children.length === cells.length && r0.querySelector('.rn-t .chip.st.released.ok') && cells.filter(c => c.classList.contains('num')).length === 5, 'the release list has a header over its columns, the status chip inline with the name on the done tone and five number columns');}
  $('#relv .rr').click(); await settle();
  ok($('#relv .relp h2')?.textContent === 'R0 Foundations' && $$('#relv .relp-t tbody tr').length > 0, 'clicking a release opens its page with its tasks');
  $('#relv [data-act=rel-back]').click(); await settle(); $$('#relv .rr')[1].click(); await settle();
  ok($('#relv .relp h2')?.textContent === 'R1 Ingest MVP' && !$('#relv').hidden, 'from one release\'s page, back to the list and another row opens that release\'s page (#1067)');
  $('#relv [data-act=rel-map]').click(); await settle();
  ok(!$('#board').hidden && $('#tab-map').getAttribute('aria-selected') === 'true' && isOpen() && $('#f-rdue'), 'Show on map focuses the release on the map');
  $('#dr [data-act=close]').click(); await settle();
  $('#relv [data-act=rel-back]')?.click();
  $('[data-view=rel]').click(); await settle();
  ok($('#flt-btn').disabled && !$('#vw-btn').disabled, 'Filter is off on Releases, where there is nothing to filter; View stays on');
  $('[data-view=map]').click(); await settle();
  ok(!$('#flt-btn').disabled && !$('#vw-btn').disabled, 'and Filter comes back on the map');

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
    press('Escape', $('#qf .qf-q')); await settle();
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
    // The Dates box (#562): a task's four dates in one box, each actual date's offset from its target as a chip
    {const f = k => $('#dr #f-' + k), chip = k => $(`#dr .chip[data-off=${k}]`)?.textContent || '', id = barOf('2.1.3').dataset.id;
      ok(['startBy', 'due', 'startedOn', 'doneOn'].every(k => f(k)?.closest('.dts')) && $('#dr .dts [for=f-startedOn]').textContent === 'Actual start'
        && $('#dr details[data-sec=step] .edl').textContent === 'Step' && !$('#dr details[data-sec=step] [data-f=startedOn]'), 'a task\'s four dates sit in one Dates box, labelled in full; the side box holds only the step');
      // Actual dates are in the past and follow the status (#612): In progress takes an actual start, Done an actual end.
      commit(f('startBy'), '2026-03-02'); await settle(); commit(f('due'), '2026-03-13'); await settle(); await pick($('#f-status'), 'doing'); commit(f('startedOn'), '2026-03-04'); await settle();
      ok(chip('start') === '+2 days' && $('#dr .chip.late[data-off=start]') && !chip('end') && $('#dr .dsay').textContent.includes('Started 2 days late.'), 'an actual start after the target start shows +2 days in the late colour, and the summary says so');
      commit(f('doneOn'), '2026-03-12'); await settle();
      ok(f('doneOn').getAttribute('aria-invalid') === 'true' && $('#f-doneOn-err')?.textContent === 'Only a done task has an actual end: set its status to Done first.', 'an actual end on a task that is not done is refused, saying to set the status (#612)');
      await pick($('#f-status'), 'done'); commit(f('doneOn'), '2026-03-12'); await settle();
      ok(chip('end') === '1 day early' && $('#dr .chip.ok[data-off=end]'), 'an actual end before the target end shows 1 day early in the done colour');
      commit(f('due'), '2026-03-01'); await settle();
      ok(f('due').getAttribute('aria-invalid') === 'true' && $('#f-due-err')?.textContent === 'Target end can\'t be before target start.', 'a target end before the target start is refused under the field, as on features (#612)');
      commit(f('due'), '2026-03-13'); await settle();
      await saved(); const t = (await api('plans/' + w.localStorage.getItem('planner.last'))).data.items.find(i => i.id === id);
      ok(t.startBy === '2026-03-02' && t.due === '2026-03-13' && t.startedOn === '2026-03-04' && t.doneOn === '2026-03-12', 'the four dates save in the task\'s startBy, due, startedOn and doneOn');
      pclick2($('[data-view=gantt]')); await until(() => $(`#ganttv .tk[data-id="${id}"]`), 'the task\'s Gantt bar');
      ok($(`#ganttv .tk[data-id="${id}"]`).dataset.tip.includes(`Target: Mar 2 → ${dateTxt('2026-03-13')} · Actual: ${dateTxt('2026-03-04')} (+2 days) → ${dateTxt('2026-03-12')} (1 day early)`), 'the Gantt tooltip names the Target and Actual dates with their offsets');
      pclick2($('[data-view=map]')); await settle(); pclick2(barOf('2.1.3')); await settle();
      for (let i = 0; i < 6; i++) {$('#undo').click(); await settle()}
      ok(f('startBy').value !== boxTxt('2026-03-02') && !f('doneOn').value, 'one Undo per date and status edit puts them back')}
    pclick2($('[data-view=grid]')); await settle();
    ok(!isOpen() && !$('#gridv').hidden, 'clicking a view tab closes the editor and switches the view');
    pclick2($('[data-view=map]')); await settle()}

  // quick edit: a click opens a popover with the main fields; Cmd/Ctrl+click, Shift+Enter or its panel button the drawer
  {const pc = (el, o = {}) => {fire(el, 'pointerdown'); fire(el, 'pointerup'); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: 5, clientY: 5, ...o}))};
    const qe = () => $('#qe'), rowOf = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c), id = barOf('2.1.3').dataset.id;
    w.localStorage.setItem('planner.clickopens', 'quick');
    pc(barOf('2.1.3')); await settle();
    ok(qe() && !isOpen() && $('#qe-h').textContent === 'Task 2.1.3' && d.activeElement === $('#q-name') && $('#grid .b.on')?.dataset.id === id, 'clicking a task bar opens quick edit on it, Name focused, with its chain still highlighted');
    ok(['q-name', 'q-status', 'q-owner', 'q-startBy', 'q-due', 'q-startedOn', 'q-doneOn', 'q-rel'].every(i => $('#qe #' + i)), 'quick edit holds name, status, owner, the target and actual dates and release');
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
    ok(!qe() && !isOpen() && $('#grid .b.on')?.dataset.id === id && d.activeElement === rowOf('2.1.3'), 'Esc closes quick edit, keeps the item selected and puts focus back on it (#610)');
    {const r = rowOf('2.1.1'); r.focus(); press('Delete', r); await settle();
      ok($('#del-h')?.textContent === 'Delete 2.1.1?', 'Delete on a focused row asks about that row, not the one left selected (#610)');
      $('#del-no').click(); await settle(); rowOf('2.1.3').focus()}
    press('Escape', rowOf('2.1.3')); await settle();
    ok(!$('#grid .b.on') && d.activeElement === rowOf('2.1.3'), 'a second Esc clears the selection');
    press('ArrowUp', rowOf('2.1.3')); await settle();
    ok(!isOpen() && d.activeElement === rowOf('2.1.2') && $('#grid .b.on')?.dataset.id === rowOf('2.1.2').dataset.id, 'an arrow on a focused row moves from that row with nothing selected, and the panel stays shut (#687)');
    press('Escape', rowOf('2.1.2')); await settle(); press('Escape', rowOf('2.1.2')); await settle();
    pc(barOf('2.1.3')); await settle(); pc(barOf('2.1.3')); await settle();
    ok(!qe() && !isOpen(), 'clicking the open item again closes quick edit');
    pc(barOf('2.1.3')); await settle(); pc($('#tal')); await settle();
    ok(!qe() && !isOpen(), 'a click outside closes quick edit');
    pc(barOf('2.1.3')); await settle(); $('#qe-min').click(); await settle(); pc($('#tal')); await settle(); pc(barOf('2.1.3')); await settle();
    ok(qe() && $('#qe #q-name'), 'quick edit closed while collapsed opens expanded next time');
    pc($('#tal')); await settle();
    pc(barOf('2.1.3')); await settle(); $('#qe-full').click(); await settle();
    ok(!qe() && isOpen() && $('#f-name').value === n0 && d.activeElement === $('#f-name'), 'Open in side panel swaps quick edit for the drawer on the same item');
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
    ok(w.localStorage.getItem('planner.clickopens') === 'panel' && $('#ap-click [data-click=panel]').getAttribute('aria-pressed') === 'true', 'Clicking an item opens: Side panel is kept in this browser');
    $('#ap-x').click(); await settle();
    pc(barOf('2.1.3')); await settle();
    ok(!qe() && isOpen(), 'with Side panel, a click opens the drawer');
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
    $('#bulk-ow-btn').click(); await settle(); ok(d.activeElement === $('#bulk-ow-in'), 'the bulk bar\'s Owner opens with the focus in its field'); typeTo($('#bulk-ow-in'), 'Bulk owner'); $('#bulk-ow-go').click(); await settle();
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
    ok(isOpen() && $('#dr .panel-hd h2').textContent.endsWith(' 2.1.3'), 'Open in side panel opens the drawer');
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
    cm($('#grid [data-rmk]')); await settle();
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
      press('Escape', d.activeElement); await settle();
      // A finger that has begun to drag by then (#1046) goes on: the menu would take the drag away
      const pd2 = new PE('pointerdown', {bubbles: true, cancelable: true, clientX: 50, clientY: 50, isPrimary: true}); if (pd2.pointerType !== 'touch') Object.defineProperty(pd2, 'pointerType', {value: 'touch'});
      barOf('2.1.1').dispatchEvent(pd2); barOf('2.1.1').dispatchEvent(new PE('pointermove', {bubbles: true, clientX: 57, clientY: 50})); await settle();
      ok(!hd() && $('#grid .ghost'), 'a finger that drags a little and rests keeps dragging, with no menu');
      press('Escape', d.body); await settle(); w.dispatchEvent(new PE('pointerup', {bubbles: true})); await settle();
      ok(!$('#grid .ghost') && !$('#qe'), 'and Esc puts that back')}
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
    const grab = async m => {let blob; w.URL.createObjectURL = b => {blob = b; return 'blob:smoke'}; $('#export-btn').click(); await settle(); $(`#export [data-m=${m}]`).click(); await settle();
      const text = await new Promise(r => {const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(blob)}); return text.split(/\r?\n/).flatMap(l => l.split(','))};
    // #1073: the open plan's downloads are in the sidebar's Export, beside Import, and no longer in ⋯ More
    {const tog = async (b, fn) => {$(b).click(); await settle(); const r = fn(); $(b).click(); await settle(); return r}, has = (m, ks) => ks.every(k => $(`${m} [data-m=${k}]`)), none = (m, ks) => ks.every(k => !$(`${m} [data-m=${k}]`));
      ok($('#imp-file').nextElementSibling === $('#export-btn') && !$('#export-btn').disabled && await tog('#export-btn', () => $('#export-of')?.textContent === $('#ttl').value && has('#export', ['json', 'csv', 'jira', 'png', 'pngl', 'pdf'])),
        'Export sits beside Import, names the open plan and lists its three files and, on the map, the map as a picture');
      ok(await tog('#more-btn', () => none('#more', ['json', 'csv', 'jira', 'png', 'pngl', 'pdf']) && has('#more', ['plan', 'dup', 'arch'])), '⋯ More keeps the plan\'s actions and has no downloads left');
      $('[data-view=grid]').click(); await settle();
      ok(await tog('#export-btn', () => has('#export', ['json', 'csv', 'jira']) && none('#export', ['png', 'pngl', 'pdf'])), 'off the Dependency map, Export offers the files and not the map\'s picture');
      $('[data-view=map]').click(); await settle()}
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
      $('#export-btn').click(); await settle(); $('#export [data-m=pngl]').click(); await until(() => got.name, 'the map PNG download');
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
}, async ({$, $$, api}) => {
  // #836: a new server opens the starter plan, a small plan whose tasks are lessons, where it opened the sample before.
  const [p] = await api('plans'), row = name => $$('#grid .lr[data-id]').find(r => r.textContent.includes(name));
  ok($$('#plans [data-plan]').length === 1 && $('#ttl').value === 'Starter plan' && p.name === 'Starter plan' && /^1 of 8 done · \d+%$/.test($('#tal .ptx').textContent) && /^1 late/.test($('#tal .chip.alert[data-focus=late]')?.textContent ?? '')
    && !$('#note').hidden && $('#note p').textContent.startsWith('This is your starter plan: each task is a short lesson.'), 'an empty server opens the starter plan: eight lessons, one done and one late, and a note that says where they are (#836)');
  row('Mark me done').click(); await settle();
  ok($('#dr').classList.contains('open') && $('#dr [data-sec=notes]').open && $('#f-notes').value.startsWith('Click me and set Status to Done.'), 'a lesson\'s how-to is in its Notes, which the starter plan shows open');
  $('#app-set').click(); await settle(); $('#ap-starter').click(); await until(() => $$('#plans [data-plan]').length === 2, 'a second starter plan'); await saved();
  ok($('#ttl').value === 'Starter plan 2' && (await api('plans')).length === 2, 'Settings > Plans and storage > New starter plan makes another');
});
