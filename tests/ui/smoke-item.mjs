// An item's own page (#754), run at once with the other smokes (header in smoke.mjs): the three ways in, its address,
// editing on it, the ways back, and what an address that names nothing says.
import {JSDOM} from 'jsdom';
import {instrument, pageFetch, settle, saved, until} from './lib.mjs';
import {ok, smoke} from './smoke-page.mjs';

await smoke(async ({base, html, w, d, $, $$, fire, pclick, press, isOpen, typeTo, pick, api}) => {
  const id = w.localStorage.getItem('planner.last'), plan = () => api('plans/' + id);
  const rowOf = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c), barOf = c => $$('#grid .b').find(b => b.querySelector('.cd').textContent === c);
  const leave = async sel => {$(sel).click(); await until(() => !$('#itemp'), 'the page to give way'); await settle()};
  const go = async h => {w.location.hash = h; await settle()};
  const it = barOf('1.3.2').dataset.id, addr = `#item/${id}/${it}`;

  // Every page has an address (#649): the address follows the page, each page seen is a step of Back, and a page
  // loaded at an address (a reload, a bookmark, a pasted link) shows that page.
  {const at = t => `#plan/${id}/${t}`, n0 = w.history.length, rel = (await plan()).data.releases[0], rid = rel.id;
    const pageAt = async hash => {let ld; const dom = new JSDOM(html, {url: base + hash, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w2) {
        w2.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}}; w2.Element.prototype.scrollIntoView = () => {}; w2.scrollTo = () => {}; w2.structuredClone = v => w2.JSON.parse(JSON.stringify(v));
        w2.fetch = pageFetch(base); w2.localStorage.setItem('planner.user', 'Smoke test'); w2.localStorage.setItem('planner.last', id); instrument(w2); ld = new Promise(r => w2.addEventListener('load', r))}});
      await ld; await saved(); return {w: dom.window, $: s => dom.window.document.querySelector(s)}};
    ok(w.location.hash === at('map') && n0 === 1, 'the plan opens at its own address, on the tab showing, with no step added to Back');
    $('#tab-grid').click(); await settle(); $('#tab-rel').click(); await settle();
    ok(w.location.hash === at('releases') && w.history.length === n0 + 2, 'each tab opened has an address and is a step of Back');
    $(`#relv [data-rel="${rid}"]`).click(); await settle();
    ok(w.location.hash === at('releases/' + rid) && $('#relv .relp h2'), 'an open release is in the address');
    w.history.back(); await until(() => w.location.hash === at('releases'), 'the list of releases'); await settle();
    ok(!$('#relv .relp') && $(`#relv [data-rel="${rid}"]`), 'Back from a release is the list of releases');
    w.history.back(); await until(() => w.location.hash === at('grid'), 'the Grid'); await settle();
    ok($('#tab-grid').getAttribute('aria-selected') === 'true' && !$('#gridv').closest('[hidden]'), 'and Back again is the Grid: Back stays in the app');
    w.history.forward(); await until(() => w.location.hash === at('releases'), 'Forward'); await settle();
    ok($('#tab-rel').getAttribute('aria-selected') === 'true', 'Forward goes on to Releases again');
    await go(at('risks')); await until(() => $('#raids'), 'Risks & issues');
    ok($('#tab-raid').getAttribute('aria-selected') === 'true', 'an address typed or pasted into the open page shows its page');
    $('#pf-btn').click(); await settle(); $('#app-set').click(); await until(() => w.location.hash === '#settings', 'Settings'); await settle();
    w.history.back(); await until(() => w.location.hash === '#portfolio', 'Portfolio again'); await settle();
    ok($('#pf') && $('#pf-btn').getAttribute('aria-current') === 'page', 'Portfolio has an address, and Back from Settings returns to it');
    const P = await pageAt(at('releases/' + rid));
    ok(P.$('#relv .relp h2')?.textContent === rel.name && P.$('#tab-rel').getAttribute('aria-selected') === 'true' && P.w.location.hash === at('releases/' + rid) && P.w.history.length === 1, 'a page loaded at a release\'s address (a reload, a bookmark) shows that release');
    P.w.close();
    const Q = await pageAt('#plan/nothere/grid');
    ok(Q.$('#ttl').value === 'Sample plan' && /^You can't open the plan that address points to/.test(Q.$('#toast')?.textContent) && Q.w.location.hash.startsWith(at('')), 'an address of a plan that is gone says so and shows the plan last open, at its address');
    Q.w.close();
    const T = await pageAt('#team/calendar');
    ok(!T.$('#calendar') && /^That address is for a page that isn't here/.test(T.$('#toast')?.textContent) && T.w.location.hash.startsWith(at('')), 'without a sign-in a Team page\'s address says the page isn\'t here and shows the plan');
    T.w.close();
    const V = await pageAt('#poker=nothere');
    ok(/^That address is for a page that isn't here/.test(V.$('#toast')?.textContent) && V.w.location.hash.startsWith(at('')), 'without a sign-in a poker invite says the same, and the address is tidied');
    V.w.close();

    // The address asked for again (Enter in the address bar) changes nothing, and the next move is in the address at once.
    // A browser then says popstate and no hashchange; sent here so that no time passes before the move.
    await go('#news'); w.dispatchEvent(new w.PopStateEvent('popstate', {state: w.history.state})); $('#pf-btn').click(); await Promise.resolve();
    ok(w.location.hash === '#portfolio', 'a page opened just after its address was asked for again has its own address');

    // Back while a value is typed, with Quick find open, and while a plan loads.
    await go(at('grid')); await go(at('map')); pclick(barOf('1.3.2')); await settle();
    // A browser fires change as a field someone typed in loses focus; jsdom doesn't.
    const est0 = (await plan()).data.items.find(x => x.id === it).est;
    $('#f-est').addEventListener('blur', e => e.target.dispatchEvent(new w.Event('change', {bubbles: true})), {once: true});
    typeTo($('#f-est'), '41'); w.history.back(); await until(() => w.location.hash === at('grid'), 'the Grid'); await saved();
    ok(est0 !== 41 && (await plan()).data.items.find(x => x.id === it).est === 41, 'Back saves the value still being typed, as a click elsewhere does');
    await go(at('map')); press('k', d, {ctrlKey: true}); await settle();
    const found = !!$('#qf'); w.history.back(); await until(() => w.location.hash === at('grid'), 'the Grid'); await settle();
    ok(found && !$('#qf'), 'Back closes Quick find');
    const two = await api('plans', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: 'Second', data: {title: 'Second', items: []}})}), at2 = `#plan/${two.id}/grid`;
    await go(at('releases')); await go(at2); await until(() => $('#ttl')?.value === 'Second', 'the second plan'); await go('#news');
    // Held until let go of, as a slow server would.
    const real = w.fetch; let let1, asked = false;
    const hold = pid => {const held = new Promise(r => {let1 = r}); asked = false; w.fetch = async (u, o) => {if (String(u).endsWith('/api/plans/' + pid) && !o?.body) {asked = true; await held} return real(u, o)}};
    hold(id); w.history.go(-2); await until(() => asked, 'the first plan asked for'); w.history.forward(); await until(() => w.location.hash === at2, 'Forward'); await settle();
    let1(); await settle(); await settle();
    ok($('#ttl').value === 'Second' && w.location.hash === at2, 'Back, then Forward while its plan loads, stays where Forward went');
    hold(id); w.history.back(); await until(() => asked, 'the first plan asked for'); $('#pf-btn').click(); await settle();
    let1(); await settle(); await settle();
    ok($('#pf') && w.location.hash === '#portfolio', 'a page picked while a plan loads stays');
    w.fetch = real; w.history.back(); await until(() => $('#ttl')?.value === 'Sample plan', 'the first plan'); await settle();
    ok(w.location.hash === at('releases'), 'and Back from it opens the plan of the entry before');

    // What someone else deletes while it is open leaves no step to go back to.
    await go(at('releases/' + rid)); await saved();
    const now = await plan(), n1 = w.history.length, put = data => api('plans/' + id, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: 'Sample plan', data, user: 'Someone', base_rev: now.rev})});
    const res = await put({...now.data, releases: now.data.releases.filter(r => r.id !== rid)});
    d.dispatchEvent(new w.Event('visibilitychange')); await until(() => w.location.hash === at('releases'), 'the release to go'); await settle();
    ok(w.history.length === n1, 'a release someone else deletes while it is open gives its entry to the list, adding no step');
    now.rev = res.rev; await put(now.data); d.dispatchEvent(new w.Event('visibilitychange')); await until(() => $(`#relv [data-rel="${rid}"]`), 'the release again');
    for (const [method, body] of [['PATCH', {archived: true}], ['DELETE', {}]]) await api('plans/' + two.id, {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

    $('[data-plan]').click(); await until(() => $('#views'), 'the plan'); await settle(); $('#tab-map').click(); await settle();
    ok(w.location.hash === at('map'), 'the plan picked in the sidebar is at its address again')}

  // From the panel, and back with it open.
  const on = c => rowOf(c).classList.contains('on');
  pclick(barOf('1.3.2')); await settle();
  $('#ed-page').focus(); $('#ed-page').click(); await settle();
  ok($('#itemp') && !$('#views') && !isOpen() && w.location.hash === addr, 'the panel\'s Open as page opens the item over the main area, at its own address');
  ok(d.activeElement.id === 'itp-h' && $('#itp-h').tagName === 'H2' && $('#f-name').value === 'Wire validation into pipeline' && $('.itp-crumb [aria-current=page]').textContent === '1.3.2', 'focus goes to its heading, which is the item\'s name');
  ok($$('#itemp .itp-cols h3').length > 8 && $$('[data-iside]').map(e => e.dataset.iside).join() === 'people,dates,planning', 'its sections and the right column\'s cards are headings under it');
  w.history.back(); await until(() => $('#views'), 'the map back'); await settle();
  ok(isOpen() && on('1.3.2') && d.activeElement.id === 'ed-page', 'Back returns to the map with the item selected, its panel open and focus on the button that opened the page');

  // Editing in place is the panel's own editing.
  $('#ed-page').click(); await settle();
  typeTo($('#f-name'), 'Wire checks in'); $('#f-name').blur(); await settle();
  await pick($('#f-status'), 'doing'); await saved();
  ok($('#itp-st').textContent.includes('In progress'), 'a status picked under Details shows on the button at the top');
  $('#itp-st').click(); await settle(); $('#itp-st-todo').click(); await saved();
  ok((await plan()).data.items.find(x => x.id === it).status === 'todo', 'and one picked there is saved');
  typeTo($('#f-notes'), 'See the runbook'); await saved();
  $('#itp-check').click(); await settle();
  ok($('#itp-check').getAttribute('aria-expanded') === 'false' && $('#itp-b-check').hidden && w.localStorage.getItem('planner.itemsec') === '["check"]', 'a section closed is remembered per viewer');
  $('#itp-check').click(); await settle();
  await leave('#itp-onmap');
  ok(barOf('1.3.2').textContent.includes('Wire checks in') && isOpen() && $('#f-notes').value === 'See the runbook', 'Show on map selects it there, with the name and description typed on the page');

  // Another item from a linked one, then back past both.
  $('#dr [data-act=close]').click(); await settle();
  rowOf('1.3.2').dispatchEvent(new w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: 9, clientY: 9})); await settle();
  $('#cm [data-cm=page]').click(); await settle();
  const up = $$('#itp-b-links .dep a.lnk')[0], upId = up.dataset.go;
  ok(w.location.hash === addr && up.getAttribute('href') === `#item/${id}/${upId}`, 'the right-click menu\'s Open page opens it, and each linked item is a link to its own page');
  await go(up.getAttribute('href'));
  ok(w.location.hash.endsWith(upId) && $('.itp-crumb b').textContent !== '1.3.2', 'a linked item opens as a page');
  w.history.back(); await until(() => w.location.hash === addr, 'the first page again'); await settle();
  ok($('#f-name').value === 'Wire checks in', 'Back from it is the item before');
  await go(`#item/${id}/${upId}`);
  await leave('#itp-panel');
  ok(w.location.hash === `#plan/${id}/map` && isOpen() && on(up.textContent.split(' ')[0]), 'Open in side panel leaves both pages for the map, with the panel open on the item');
  $('#dr [data-act=close]').click(); await settle();

  // Each kind has a page, with the sections that apply to it.
  const secs = () => $$('[data-isec]').map(s => s.dataset.isec).join();
  const items = (await plan()).data.items, first = t => items.find(x => x.type === t).id, seen = {};
  for (const t of ['obj', 'feat', 'ms', 'ext']) {await go(`#item/${id}/${first(t)}`); seen[t] = secs()}
  ok(seen.obj === 'details,notes,check,map,features,files,decs,raid,activity' && seen.feat === 'details,notes,check,map,links,tasks,files,decs,raid,activity' && seen.ms === 'details,notes,check,map,links,files,decs,raid,activity' && seen.ext === seen.ms, 'an objective, a feature, a milestone and an external each have a page, with their own sections');
  {await go(`#item/${id}/${items.find(x => x.id === it).parent}`); const chip = $$('#itp-b-links .irow[data-lkey]')[0]; chip.dispatchEvent(new w.MouseEvent('pointerover', {bubbles: true})); await settle();
    const lines = $$('#itp-b-map .e.lit'); ok(lines.length && lines.length < $$('#itp-b-map .e').length && lines.every(e => e.dataset.lkf === chip.dataset.lkey), 'on a feature\'s page, pointing at something its tasks are linked to lights those lines');
    lines[0].dispatchEvent(new w.MouseEvent('pointerover', {bubbles: true})); await settle();
    ok(chip.classList.contains('lit') && $$('#itp-b-map .e.lit').length === 1, 'and pointing at one of the lines lights its row')}
  await go(`#item/${id}/${first('feat')}`);
  {const n = $$('#itp-b-tasks .irow').length; $('#itp-b-tasks [data-act=add-task]').click(); await settle();
    ok($$('#itp-b-tasks .irow').length === n + 1 && $('#itemp'), 'Add task on a feature\'s page adds it there, without leaving'); press('z', d, {ctrlKey: true}); await settle();
    ok($$('#itp-b-tasks .irow').length === n, 'and Undo takes it back')}

  // Its own map (#754): the plan's map cut down to what the item is linked to.
  await go(addr);
  {const map = () => $('#itp-b-map .board'), codes = () => map() && $$('#itp-b-map :is(.b .cd, .xd.named b)').map(e => e.textContent).sort().join();
    ok(codes() === '1.2.2,1.3.1,1.3.2,1.3.3,2.1.2,X3' && !$('#itp-b-map :is(.labels, .lk, .lnh)') && /upstream · \d+ downstream/.test($('[data-isec=map] h3').textContent), 'the Dependency map section draws the item and its direct links, with no Work breakdown column or link tags');
    $('[data-imap=whole]').click(); await settle();
    const n = $$('#itp-b-map .rbg').length; $('#itp-maprows').click(); await settle();
    ok(n === 12 && $$('#itp-b-map .rbg').length > 12 && !$('#itp-maprows') && w.localStorage.getItem('planner.itemmap') === '1', 'Whole chain starts at 12 rows, Show all draws the rest, and the choice is remembered');
    $('[data-imap=near]').click(); await settle();
    // A line to something that waits on this item opens that item's page, where the link can be changed.
    {const out = $$('#itp-b-map .mhit').find(e => e.dataset.lkey.startsWith(it + '>')), to = out.dataset.lkey.split('>')[1]; out.focus(); press('Enter', out); await until(() => w.location.hash.endsWith(to), 'the page of the item that waits'); await settle();
      ok($('#dlk-' + it) && !$('#dlk-' + it).hidden && d.activeElement.id === 'dlo-' + it, 'a line to something that waits on it opens that link on the waiting item\'s page');
      w.history.back(); await until(() => w.location.hash === addr, 'the page before'); await settle();
      const b = $(`#itp-b-map .b[data-id="${to}"]`); b.focus(); ok(d.activeElement === b, 'a bar takes the focus'); press('Enter', b); await until(() => w.location.hash.endsWith(to), 'its page'); await settle();
      ok($('.itp-crumb [aria-current=page]').textContent === '1.3.3', 'and Enter opens its page'); w.history.back(); await until(() => w.location.hash === addr, 'the page before'); await settle()}
    const ln = $$('#itp-b-map .mhit').find(e => e.dataset.lkey === `${upId}>${it}`), dep = () => d.getElementById('dep-' + upId);
    ln.dispatchEvent(new w.MouseEvent('pointerover', {bubbles: true})); await settle();
    ok(/^1\.3\.2 starts after \S+ finishes\.$/.test(ln.dataset.tip) && dep().classList.contains('lit'), 'pointing at a line says the link in words and lights its row under Linked tickets');
    dep().querySelector('a').focus(); await settle();
    ok($$('#itp-b-map .e.lit').length === 1, 'and a row in focus lights its line');
    ln.focus(); press('Enter', ln); await settle();
    ok(!d.getElementById('dlk-' + upId).hidden && d.activeElement.id === 'dlo-' + upId, 'Enter or a click on a line opens that link in the list');
    pclick($$('#itp-b-map .b').find(b => b.dataset.id === upId)); await settle();
    ok(w.location.hash.endsWith(upId), 'a click on a bar opens that item\'s page');
    w.history.back(); await until(() => w.location.hash === addr, 'the page before'); await settle();
    // Dragging and drawing on it. jsdom lays nothing out, so a pointer's place in the chart is its clientX and Y.
    const drag = async (el, x, y, x1, y1) => {fire(el, 'pointerdown', x, y); fire(w, 'pointermove', x + 9, y); await settle(); fire(w, 'pointermove', x1, y1); await settle(); fire(w, 'pointerup', x1, y1); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true})); await settle()};
    const item = async i => (await plan()).data.items.find(x => x.id === i), step = () => +$('#f-step').value, s0 = step(), mb = () => $$('#itp-b-map .b').find(b => b.dataset.id === it);
    await drag(mb(), 0, 0, -400, 0);
    ok(step() === s0 && /can't move before step \d+/.test($('#toast').textContent) && !mb().style.transform && w.location.hash === addr, 'a bar dragged too early goes back and says why');
    await drag(mb(), 0, 0, 2000, 0); await saved();
    ok(step() > s0 && (await item(it)).earliest === step(), 'a bar dragged to a later step is pinned there');
    press('z', d, {ctrlKey: true}); await saved();
    ok(step() === s0 && !(await item(it)).earliest, 'and one Undo puts it back');
    // Row tops: rows are 42px high, and a bar's ends come from its own box.
    const at = c => {const b = $$('#itp-b-map .b').find(b => b.querySelector('.cd').textContent === c); return {b, id: b.dataset.id, l: parseFloat(b.style.left), r: parseFloat(b.style.left) + parseFloat(b.style.width), y: parseFloat(b.style.top) + 14}};
    const draw = async (from, to) => {const a = at(from), z = at(to); fire(a.b, 'pointerover'); await settle(); await drag($('#itp-b-map .lkh[data-side=F]'), a.r, a.y, z.l + 4, z.y); return [a.id, z.id]};
    let [a, z] = await draw('1.3.2', '1.2.2'); await saved();
    ok(!(await item(z)).deps.some(l => l.id === a) && /would make a loop/.test($('#toast').textContent), 'a link that would make a loop is refused, with the map\'s message');
    await go(`#item/${id}/${at('1.3.3').id}`); $('[data-imap=whole]').click(); await settle(); if ($('#itp-maprows')) {$('#itp-maprows').click(); await settle()}
    [a, z] = await draw('1.2.2', '1.3.3'); await saved();
    ok((await item(z)).deps.some(l => l.id === a && l.type === 'FS') && d.getElementById('dep-' + a) && $('#itemp') && !isOpen(), 'a link drawn on the page is on the item and listed under Linked tickets, with the page still open');
    press('z', d, {ctrlKey: true}); await saved(); ok(!d.getElementById('dep-' + a), 'and one Undo takes it off');
    $('[data-imap=near]').click(); await settle()}

  // Leaving by the sidebar, and Settings over the page.
  await go(`#item/${id}/${first('feat')}`);
  $('#app-set').click(); await until(() => !$('#itemp') && w.location.hash.startsWith('#settings'), 'Settings'); await settle();
  w.history.back(); await until(() => $('#itemp'), 'the page under Settings'); await settle();
  ok(w.location.hash.endsWith(first('feat')), 'Back from Settings is the item\'s page again');
  $('[data-plan]').click(); await until(() => $('#views'), 'the plan'); await settle();
  ok(w.location.hash === `#plan/${id}/map` && !isOpen(), 'picking the plan in the sidebar leaves the page for it, at the plan\'s own address');

  // Deleting it, and addresses that name nothing.
  const gone = items.filter(x => x.type === 'task').at(-1).id;
  $('[data-view=grid]').click(); await settle(); await go(`#item/${id}/${gone}`);
  $('#itp-more-btn').click(); await settle(); $('#itp-more [data-m=del]').click(); await settle(); $('#del-yes').click(); await until(() => $('#views'), 'the Grid back'); await settle();
  ok(!$('#gridv').closest('[hidden]') && !$(`#gridv [data-id="${gone}"]`), 'Delete asks, then goes back to the view the page was opened over');
  await go(`#item/${id}/${gone}`);
  ok($('#itemp h3')?.textContent === 'This item isn\'t in the plan' && !$('#f-name'), 'an item that isn\'t there says so');
  await leave('#itp-plan');
  await go('#item/nothere/x'); await until(() => $('#itp-plan'), 'the message');
  ok($('#itemp h3').textContent === 'You can\'t open this item', 'so does a plan that can\'t be opened');
  await leave('#itp-plan');
  ok($('#ttl').value === 'Sample plan', 'its button goes back to the plan that was open');

  // Opened from the map, so leaving it goes back in the tab's history, a moment after the plan has changed.
  const now = () => w.localStorage.getItem('planner.last');
  const page = async () => {$('[data-view=map]').click(); await settle(); pclick(barOf('1.3.2')); await settle(); $('#ed-page').click(); await settle()};
  const more = async m => {$('#more-btn').click(); await settle(); $(`#more [data-m=${m}]`).click()};
  await page(); w.revealed.length = 0;
  press('k', d, {ctrlKey: true}); await settle(); typeTo($('#qf .qf-q'), '1.1.1'); await settle(); press('Enter', $('#qf .qf-q')); await until(() => $('#grid'), 'the map back'); await settle();
  ok(isOpen() && w.revealed.some(e => e.isConnected && e.closest('#grid .b')?.querySelector('.cd').textContent === '1.1.1'), 'a search pick made on a page brings the item into view on the map');
  await page(); await more('dup'); await until(() => now() !== id && $('#views'), 'the copy'); await settle(); await saved();
  const copy = now();
  ok(w.location.hash === `#plan/${copy}/map` && (await api('plans/' + copy)).name !== 'Sample plan' && $('#ttl').value === (await api('plans/' + copy)).name, 'Duplicate plan on a page leaves you in the copy');
  $('[data-view=backlog]').click(); await settle(); await go(addr); await until(() => $('#f-name'), 'the other plan\'s item'); await settle();
  ok(now() === id && $('.itp-crumb [aria-current=page]').textContent === '1.3.2', 'an address in another plan opens that plan');
  w.history.back(); await until(() => now() === copy && $('#views'), 'the plan before'); await settle();
  ok($('#ttl').value !== 'Sample plan' && !$('#bkv').closest('[hidden]'), 'and Back returns to the plan and view you were in');
  await go('#news'); await go(addr); await until(() => $('#f-name'), 'the other plan\'s item'); await settle();
  {const real = w.fetch; let let1, asked = false; const held = new Promise(r => {let1 = r}), h = `#plan/${copy}/backlog`;
    w.fetch = async (u, o) => {if (String(u).endsWith('/api/plans/' + copy) && !o?.body) {asked = true; await held} return real(u, o)};
    w.history.back(); await until(() => asked, 'the plan before asked for'); w.history.back(); await until(() => w.location.hash === h, 'Back again'); w.fetch = real; let1();
    await until(() => now() === copy && $('#views'), 'the plan before'); await settle();
    ok(w.location.hash === h && !$('#bkv').closest('[hidden]'), 'Back twice from it, the second while its plan loads, ends where the second went')}
  await page(); await more('scn'); await until(() => $('#sc-name'), 'the Scenarios dialog'); typeTo($('#sc-name'), 'What if'); $('#sc-fork').click(); await until(() => $('#sc-bar') && $('#views'), 'the scenario'); await settle();
  ok(now() !== copy && (await api('plans/' + now())).scenario_of === copy, 'a new scenario made on a page leaves you in the scenario');
  $('#sc-back').click(); await until(() => now() === copy, 'the live plan'); await settle();
  await page(); await more('arch'); await until(() => now() !== copy && $('#views'), 'another plan'); await settle();
  ok(now() === id && !(await api('plans')).some(p => p.id === copy), 'Archive plan on a page leaves you in another plan');

  // A server that can't be reached is not a plan that isn't there.
  const real = w.fetch; w.fetch = (u, o) => String(u).endsWith('plans/' + copy) ? Promise.reject(new w.TypeError('Failed to fetch')) : real(u, o);
  await go(addr.replace(id, copy)); await until(() => $('#itp-retry'), 'the message');
  ok($('#itemp h3').textContent === 'This item can\'t be loaded', 'a plan the server can\'t be asked for says so');
  w.fetch = real; $('#itp-retry').click(); await until(() => $('#f-name'), 'the item'); await settle();
  ok(now() === copy, 'and Try again opens it');

  // Back to the plan before, from a page reached by another plan's address: nothing half done is lost.
  const field = async (i, k) => (await api('plans/' + id)).data.items.find(x => x.id === i)[k];
  w.history.back(); await until(() => !$('#itemp'), 'the plan'); await settle();
  $('#new-plan').click(); await until(() => ![id, copy].includes(now()), 'a new plan'); await settle(); await saved(); const mine = now();
  await go(addr); await until(() => $('#f-est'), 'the other plan\'s item'); await settle();
  // A browser fires change as a field someone typed in loses focus; jsdom doesn't.
  $('#f-est').addEventListener('blur', e => e.target.dispatchEvent(new w.Event('change', {bubbles: true})), {once: true});
  typeTo($('#f-est'), '37'); w.history.back(); await until(() => now() === mine && $('#views'), 'the plan before'); await settle();
  ok(await field(it, 'est') === 37, 'a number still being typed is saved when Back opens another plan');
  await go(addr); await until(() => $('#f-name') && now() === id, 'the other plan\'s item'); await settle();
  {const p = await api('plans/' + id); p.data.items.find(x => x.id === it).name = 'Theirs';
    await fetch(w.location.origin + '/api/plans/' + id, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({data: p.data, base_rev: p.rev})})}
  typeTo($('#f-name'), 'Mine'); w.history.back(); await until(() => $('#cf-keep'), 'the conflict dialog'); await settle();
  ok(now() === id && $('#cf-keep'), 'Back with a save conflict stays on that plan, with the dialog asking what to keep');
  $('#cf-keep').click(); await saved();
  ok(await field(it, 'name') === 'Mine', 'and Keep mine still saves the edit');
});
