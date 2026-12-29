// The second half of the page's smoke test, run at once with smoke.mjs (header there): the Grid and Gantt, Grid views,
// plan settings, the Board and releases, other people's saves, the account menu, integrations, the editor drawer, History,
// downloads and imports, decisions, risks and status reports. It starts on a fresh sample plan of its own.
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT, boxTxt, dateTxt, fields, instrument, pageFetch, settle, saved, until} from './lib.mjs';
import {ok, smoke} from './smoke-page.mjs';

await smoke(async ({origin, base, html, w, d, $, $$, fire, pclick, key, api, press, isOpen, opts, isOn, setVal, typeTo, commit, pick}) => {
  const planSet = async () => {$('#more-btn').click(); await settle(); $('#more [data-m=plan]').click(); await settle()};
  const id = w.localStorage.getItem('planner.last'), plan = () => api('plans/' + encodeURIComponent(id));
  const mplan = () => api('plans/' + encodeURIComponent(w.localStorage.getItem('planner.last')));
  // One of the toolbar's View options for the tab that shows (#1085).
  const viewPick = async sel => {$('#vw-btn').click(); await settle(); $('#vwl ' + sel).click(); await settle()};
  // The open plan's address on the tab that is showing (#649).
  const TABW = {rel: 'releases', story: 'story-map', raid: 'risks'}, planAt = (t = $('[role=tab][data-view][aria-selected=true]').dataset.view) => `#plan/${w.localStorage.getItem('planner.last')}/${TABW[t] ?? t}`;
  const PE = w.PointerEvent || w.MouseEvent;
  const at = (el, type, x, y, o = {}) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, isPrimary: true, ...o}));
  const barOf = c => $$('#grid .b').find(b => b.querySelector('.cd').textContent === c);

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
  // Another column's edge (#1046): Esc and a cancelled pointer put its width back; let go, it stays; two presses reset it
  {const th = () => $('#gridv th[data-col=due]'), wide = () => th().style.width, edge = () => th().querySelector('.gcw.sep'), was = wide();
    const drag = async (stop, el = edge()) => {fire(el, 'pointerdown', 100, 5); fire(w, 'pointermove', 300, 5); const on = wide(); if (stop === 'esc') d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); else if (stop) fire(w, stop, 300, 5); if (stop !== 'pointerup') await settle(); const then = wide(); fire(w, 'pointerup', 300, 5); await settle(); return on === '200px' && then === was && wide() === was};
    ok(await drag('pointercancel') && await drag('esc'), 'a column resize that is cancelled, or stopped with Esc, puts the width back');
    const twin = th().nextElementSibling.querySelector('.gcw.nx');
    fire(twin, 'pointerdown', 100, 5); fire(w, 'pointermove', 300, 5); fire(w, 'pointerup', 300, 5); await settle();
    ok(wide() === '200px' && edge().getAttribute('aria-valuenow') === '200', 'a column resized from the half of its edge in the next header keeps its new width');
    for (let i = 0; i < 2; i++) {fire(edge(), 'pointerdown', 100, 5); fire(w, 'pointerup', 100, 5)} await settle();
    ok(wide() === was, 'pressing a column\'s edge twice puts its own width back')}
  // A column drag released off the headers gets no click; the next sort click must still sort.
  {const th = $('#gridv th[data-col=prio]'); d.elementFromPoint = () => d.body;
    fire(th, 'pointerdown', 100, 5); fire(th, 'pointermove', 140, 5); fire(th, 'pointerup', 140, 5); await settle(); delete d.elementFromPoint;
    pclick($('#gridv [data-sort=due]')); await settle();
    ok($('#gridv th[data-col=due]').getAttribute('aria-sort') === 'ascending', 'a sort click after a column drag that dropped nowhere still sorts');
    $('#gridv [data-sort=due]').click(); await settle(); $('#gridv [data-sort=due]').click(); await settle()}
  // A finger's sideways swipe on a header scrolls the Grid (#1046); a mouse's drag moves the column.
  {const cols = () => $$('#gridv th[data-col]').map(t => t.dataset.col), was = cols(), over = $(`#gridv th[data-col=${was[2]}]`), view = JSON.stringify(was);
    const drag = async pointerType => {const th = $(`#gridv th[data-col=${was[1]}]`); d.elementFromPoint = () => over;
      at(th, 'pointerdown', 100, 5, {pointerType}); at(w, 'pointermove', 210, 5, {pointerType}); const taken = d.documentElement.classList.contains('gcdrag'); at(w, 'pointerup', 210, 5, {pointerType}); await settle(); delete d.elementFromPoint; return taken};
    ok(!await drag('touch') && JSON.stringify(cols()) === view, 'swiping sideways on a column header by touch leaves the column where it is');
    ok(await drag('mouse') && cols()[1] === was[2] && cols()[2] === was[1], 'the same with a mouse moves the column');
    const back = $(`#gridv th[data-col=${was[1]}]`); d.elementFromPoint = () => $(`#gridv th[data-col=${was[2]}]`);
    at(back, 'pointerdown', 210, 5); at(w, 'pointermove', 100, 5); at(w, 'pointerup', 100, 5); await settle(); delete d.elementFromPoint;
    ok(JSON.stringify(cols()) === view, 'and dragging it back restores the order')}
  {const cell = (c, k) => $$(`#gridv td[data-k=${k}]`).find(t => t.parentNode.querySelector('.gcd')?.textContent === c);
    const typeIn = async (td, v) => {td.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle(); const inp = td.querySelector('input'); Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(inp, v); inp.dispatchEvent(new w.Event('input', {bubbles: true})); await settle(); inp.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await settle()};
    ok(cell('1.1.3', 'deps').textContent === '1.1.2 FF', 'grid dependencies show the ID and link type');
    await typeIn(cell('1.1.2', 'key'), 'UDM-1031');
    ok(cell('1.1.2', 'key').textContent === 'UDM-1031' && $('#gridv td.gsel')?.dataset.k === 'key' && $('#gridv td.gsel') === cell('1.1.3', 'key'), 'a ticket key typed in the grid saves, and Enter moves down a row');
    await typeIn(cell('1.1.3', 'deps'), 'udm-1031 ss');
    ok(cell('1.1.3', 'deps').textContent === '1.1.2 SS', 'typing a key and link type in the grid links to it');
    await typeIn(cell('1.1.3', 'sprint'), ' Sprint 9 '); await saved();
    ok(cell('1.1.3', 'sprint').textContent === 'Sprint 9' && (await mplan()).data.items.some(i => i.sprint === 'Sprint 9'), 'a sprint typed in the Grid saves on the task, trimmed (#336)');
    {const st = () => cell('1.1.3', 'step'), s0 = +st().textContent;
      await typeIn(st(), String(s0 + 2)); await settle();
      ok(st().textContent === `${s0 + 2}, pinned` && st().querySelector('.gpin'), 'a step typed in the Grid moves the task there, marked as pinned (#506)');
      $('#undo').click(); await settle();
      ok(st().textContent === String(s0) && !st().querySelector('.gpin'), 'one Undo puts the Grid step back')}
    // Five rows moved to step 6 (#592): the three that wait on the others land after them, and the toast says so.
    {const five = ['1.1.1', '1.1.2', '1.1.3', '1.2.1', '1.2.2'], rnOf = c => cell(c, 'step').parentNode.querySelector('td.rn');
      for (const c of ['1.1.1', '1.2.2']) rnOf(c).dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, shiftKey: true}));
      await settle();
      // A Step cell left with nothing typed moves none of them (#832); Enter on it gives its step to all of them.
      {const steps = () => five.map(c => cell(c, 'step').textContent).join(), was = steps(), open = async () => {cell('1.1.2', 'step').dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle(); return cell('1.1.2', 'step').querySelector('input')};
        (await open()).blur(); await settle();
        ok(steps() === was && !$('#gridv td.editing'), 'with five rows selected, a Step cell opened and left without typing moves none of them (#832)');
        (await open()).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await settle();
        const all = steps(); $('#undo').click(); await settle();
        ok(all !== was && steps() === was, 'Enter in it still gives its step to every selected row, in one Undo: ' + all)}
      await typeIn(cell('1.2.2', 'step'), '6'); await settle();
      ok(five.map(c => cell(c, 'step').textContent).join() === '6, pinned,7,7,6, pinned,8' && $('#toast').textContent.startsWith('2 moved to step 6; 3 snapped to their earliest step.'), 'five rows typed to step 6: two move there, the three that wait on them snap to 7 and 8, and the toast counts each (#592)');
      $('#undo').click(); await settle(); $('#bulk-x').click(); await settle()}
    ok($('#gridv .gt').getAttribute('role') === 'grid' && $('#gridv .gt').tabIndex === 0 && $$('#gridv button[data-tog][aria-expanded]').length > 0 && $('#gridv [data-add] > button'), 'the Grid is one focusable grid whose collapse and Add controls are buttons (#610)');
    {const g = $('#gridv .gt'), hit = async (k, o = {}) => {d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...o})); await settle()}, n = () => $$('#gridv tr.msel').length, on = () => $('#gridv td.gsel')?.dataset.id;
      const ids = $$('#gridv tr.task td.nmc').map(c => c.dataset.id), cell = id => $(`#gridv td.nmc[data-id="${id}"]`);
      cell(ids[0]).click(); await settle();
      await hit(' ', {shiftKey: true}); for (const k of ['ArrowDown', 'ArrowDown']) await hit(k, {shiftKey: true});
      const three = n(); await hit('ArrowUp', {shiftKey: true});
      ok(three === 3 && n() === 2, 'Shift+Up after Shift+Down gives back the last row (#610)');
      await hit('Escape'); const kept = n(), left = !on(); await hit('Escape');
      ok(kept === 2 && left && n() === 0, 'one Esc leaves the cell and keeps the rows selected; the next clears them (#610)');
      // Opened and shut again, the first task stays selected; the cell then moves on to the second.
      cell(ids[0]).click(); await settle(); await hit('Enter', {shiftKey: true}); await until(() => d.activeElement?.id === 'f-name', 'the side panel'); await hit('Escape');
      g.focus(); await hit('ArrowDown'); const at = on(), code = at && cell(at).querySelector('.gcd').textContent; await hit('Delete');
      ok(at === ids[1] && $('#del-h')?.textContent === `Delete ${code}?`, 'Delete in the Grid asks about the selected cell\'s item, not the one left selected (#610): ' + $('#del-h')?.textContent);
      $('#del-no')?.click(); await settle();
      await hit(' ', {shiftKey: true}); await hit('ArrowDown', {shiftKey: true}); await hit('Delete'); const bulk = n() > 1 && !$('#del-h'); $('#bulk-x').click(); await settle();
      g.focus(); $(`#gridv td.ro[data-id="${at}"]`).click(); await settle(); await hit('Backspace');
      ok(bulk && !$('#del-h') && $('#gridv td.gsel.ro'), 'Delete asks nothing with several rows selected, nor in a cell that is worked out (#610)');
      cell(at).dispatchEvent(new w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 40})); await settle(); await hit('Escape');
      await until(() => d.activeElement === g, 'focus back on the Grid after a cell\'s menu (#610)');
      const row = $$('#gridv tr.feat').find(r => r.nextElementSibling?.matches('.task')), fid = row.querySelector('.nmc').dataset.id, tog = () => cell(fid).querySelector('[data-tog]').click();
      cell(row.nextElementSibling.querySelector('.nmc').dataset.id).click(); await settle(); const named = g.hasAttribute('aria-activedescendant'); tog(); await settle();
      ok(named && !g.hasAttribute('aria-activedescendant'), 'collapsing the selected cell\'s feature leaves the Grid naming no cell (#610)');
      tog(); await settle(); g.focus(); await hit('Escape'); await hit('Escape')}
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
      ok(st.querySelector('.sel') && opts().join() === 'todo,doing,blocked,done', 'a Grid status cell opens its list of the plan\'s statuses at once');
      ok($('.sel-m').getAttribute('aria-label').startsWith('Status, 1.1.3'), 'an open list is named after its field (#674): ' + $('.sel-m').getAttribute('aria-label'));
      $$('.sel-m [role=option]').find(o => o.dataset.v === 'blocked').click(); await settle();
      ok(cell('1.1.3', 'status').textContent.includes('Blocked') && !$('#gridv td.editing') && !$('.sel-m') && d.activeElement?.closest('#gridv'), 'clicking a status in the list saves it, closes the cell editor and keeps focus in the Grid');
      const s2 = cell('1.1.3', 'status'); s2.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      key('ArrowDown'); await settle(); key('Enter'); await settle();
      ok(!$('.sel-m') && cell('1.1.3', 'status').textContent.includes('Done') && $('#gridv td.gsel')?.dataset.k === 'status' && $('#gridv td.gsel') !== cell('1.1.3', 'status'), 'Enter in a Grid status list picks and moves down a row');
      cell('1.1.3', 'status').dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      key('Tab'); await settle();
      ok(!$('.sel-m') && !$('#gridv td.editing') && $('#gridv td.gsel')?.dataset.k !== 'status' && d.activeElement?.closest('#gridv'), 'Tab in a Grid status list moves to the next cell');
      // #565: fields the plan keeps for a kind are editable in its Grid row, and read back in its editor.
      {const pick = async (c, k, l) => {cell(c, k).dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle(); $$('.sel-m [role=option]').find(o => o.textContent === l).click(); await settle()};
        const panel = async c => {cell(c, 'name').parentNode.querySelector('td.rn[data-open]').click(); await settle()}, shut = async () => {$('#dr [data-act=close]').click(); await settle()};
        const rel = (await mplan()).data.releases[1], relShown = () => $('#dr #f-rel')?.value === rel.id;
        for (const c of ['1', 'M1', 'X1']) {await pick(c, 'rel', rel.name); const g = cell(c, 'rel').textContent; await panel(c); ok(g === rel.name && relShown(), `a release picked in the Grid for ${c} shows there and in its editor (#565)`); await shut(); $('#undo').click(); await settle()}
        await typeIn(cell('M1', 'key'), 'UDM-77'); await panel('M1'); ok(cell('M1', 'key').textContent === 'UDM-77' && $('#dr #f-key').value === 'UDM-77', 'a ticket typed on a milestone\'s row shows in its editor (#565)'); await shut(); $('#undo').click(); await settle();
        await typeIn(cell('X2', 'startBy'), '2020-03-02'); await panel('X2'); ok(cell('X2', 'startBy').textContent === dateTxt('2020-03-02') && $('#dr #f-startBy').value === boxTxt('2020-03-02'), 'a target start typed on an external\'s row shows in its editor (#565)'); await shut(); $('#undo').click(); await settle();
        const na = cell('M1', 'startBy').querySelector('.gna'); cell('M1', 'startBy').dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
        ok(na?.dataset.tip === 'Milestones have one date: Target end' && !$('#gridv td.editing'), 'a cell that doesn\'t apply to its kind says why and doesn\'t open (#565)')}
      {await saved(); const x = (await mplan()).data.items.find(i => i.type === 'ext' && i.due && !i.xref), td = $$('#gridv td[data-k=startBy]').find(t => t.dataset.id === x.id), mk = () => $(`#ganttv .tmk[data-id="${x.id}"]`);
        await typeIn(td, x.due); $('[data-view=gantt]').click(); await settle(); mk().focus(); press('ArrowLeft', mk()); await settle(); const say = $('#toast').textContent; await saved();
        ok(/before target start/i.test(say) && (await mplan()).data.items.find(i => i.id === x.id).due === x.due, 'the Gantt refuses an external\'s target end before its target start, as the Grid does (#565): ' + say); $('[data-view=grid]').click(); await settle(); $('#undo').click(); await settle()}
      // #565: a worked-out cell opens what it comes from; a change there shows in the cell and in the items' own rows
      {const f = '1.2', at = (c, k) => cell(c, k), pop = () => $('#gsp'), openSrc = async (c, k) => {at(c, k).dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle()}, shut = async () => {press('Escape', w.document.activeElement); await settle()};
        const kids = $$('#gridv td[data-k=name] .gcd').map(e => e.textContent).filter(c => c.startsWith(f + '.')), before = (await saved(), JSON.stringify((await mplan()).data.items));
        const undoAll = async n => {for (let i = 0; i < n; i++) {$('#undo').click(); await settle()}}, sel = pick;
        ok(at(f, 'status').classList.contains('src') && at(f, 'status').dataset.tip.startsWith('Worked out from its tasks'), 'a worked-out cell is marked and its tip says so (#565)');
        await openSrc(f, 'status'); ok(kids.some(c => at(c, 'status').textContent !== 'Done') && pop()?.querySelectorAll('[data-src]').length === kids.length, 'a feature\'s Status lists its tasks');
        await sel($('#gs-all'), 'done'); ok(pop() && at(f, 'status').textContent === `${kids.length} of ${kids.length} done` && kids.every(c => at(c, 'status').textContent === 'Done'), 'Set all open tasks to… changes each task and the cell, and stays open'); await shut();
        ok(!pop() && w.document.activeElement === $('#gridv .gt') && at(f, 'status').getAttribute('aria-haspopup') === 'dialog' && !!$('#gridv td.gsel'), 'Esc closes it and goes back to the cell'); await undoAll(1);
        await openSrc(f, 'sp'); for (const c of kids) {const i = pop().querySelector(`[data-src="${at(c, 'name').dataset.id}"]`); commit(i, '4.5'); await settle()}
        ok(at(f, 'sp').textContent === String(4.5 * kids.length) && at(kids[0], 'sp').textContent === '4.5' && $('.gsp-t').textContent.includes(String(4.5 * kids.length)), 'story points set in a feature\'s popover add up in its cell'); await shut(); await undoAll(kids.length);
        await openSrc(f, 'status'); $('#more-btn').click(); await settle(); {const m = $('#more'), was = !pop() && !!m?.contains(d.activeElement); await shut(); ok(was && !$('#more'), 'opening More closes it, and More stays open with the focus')}
        await openSrc(f, 'step'); const step = c => parseInt(at(c, 'step').textContent), was = kids.map(step); pop().querySelector('[data-shift="1"]').click(); await settle();
        ok(kids.every((c, i) => step(c) === was[i] + 1), 'a feature\'s tasks move a step later together: ' + kids.map(step).join()); await shut(); await undoAll(1); ok(kids.every((c, i) => step(c) === was[i]), 'and one Undo puts them back');
        await openSrc(kids[0], 'flags'); ok($('#gs-due') && pop().querySelector('[data-src]'), 'Flags opens the item\'s status and target end'); await sel(pop().querySelector('[data-src]'), 'blocked'); ok(/Blocked/.test(at(kids[0], 'flags').textContent) && $('#gs-blocker'), 'Blocked from there shows its flag and asks what blocks it'); await shut(); await undoAll(1);
        await openSrc('M1', 'check'); typeTo($('#gs-ckadd'), 'Sign off'); press('Enter', $('#gs-ckadd')); await settle(); ok(at('M1', 'check').textContent === '0/1', 'a checklist step added from the Grid shows in its cell'); await shut(); await undoAll(1);
        await openSrc(f, 'sp'); {const i = pop().querySelector('[data-src]'), v = i.value; commit(i, '-3'); await settle(); ok($('#toast').textContent.startsWith('Story points are a number from 0') && at(kids[0], 'sp').textContent === v, 'story points of -3 are refused there, not made 0'); await shut()}
        await openSrc(f, 'startedOn'); {const i = pop().querySelector('.datef input'), v = i.value; commit(i, 'foo'); await settle(); ok($('#toast').textContent.startsWith('Not a date.') && at(kids[0], 'startedOn').textContent !== 'foo', 'a refused date there says why in a message, which stays when the popover goes'); await shut(); ok(v !== 'foo', 'and the date stays')}
        // The row goes from under its popover: the Grid takes clicks and keys again
        $(`#gridv tr.addr [data-add=task]`).click(); await settle(); await settle(); press('Enter', $('#gridv td.editing input')); await settle();
        {const nw = $$('#gridv td[data-k=name]').find(t => t.textContent.includes('New task')), code = nw.querySelector('.gcd').textContent; await openSrc(code, 'flags'); const was = !!pop(); $('#undo').click(); await settle();
          ok(was && !pop() && !cell(code, 'name')?.textContent.includes('New task') && $('#gridv').contains(d.activeElement), 'a popover goes with its row, and focus goes back to the Grid'); at('1.1.2', 'name').click(); await settle(); press('Enter', $('#gridv')); await settle();
          ok($('#gridv td.editing input')?.getAttribute('aria-label').startsWith('Name, 1.1.2'), 'and the Grid still opens cells'); press('Escape', $('#gridv td.editing input')); await settle()}
        await saved(); ok(JSON.stringify((await mplan()).data.items) === before, 'and Undo has put the plan back as it was')}
      // #565: rows. Parent, Type, Alt+arrows, a drag, and the row's own menu
      {const codes = () => $$('#gridv tr.task td[data-k=name]').map(t => t.dataset.id), at = id => $(`#gridv td[data-id="${id}"][data-k=name]`), of = (id, k) => $(`#gridv td[data-id="${id}"][data-k=${k}]`);
        const dbl = async el => {el.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle()}, opt = async v => {$$('.sel-m [role=option]').find(o => o.dataset.v === v).click(); await settle()}, undo1 = async () => {$('#undo').click(); await settle()};
        const id = cell('1.2.1', 'name').dataset.id, to = cell('1.1', 'name').dataset.id, from = cell('1.2', 'name').dataset.id, order = codes().join();
        const panel = async () => {pclick(at(id).parentNode.querySelector('td.rn[data-open]')); await settle(); const v = $('#dr #f-parent')?.value; $('#dr [data-act=close]').click(); await settle(); return v};
        ok($$('#gridv tr.addr td.nmc').slice(-3).map(t => t.dataset.add).join() === 'obj,ms,ext', 'the Grid ends with rows that add an objective, a milestone and an external item (#565)');
        await dbl(of(id, 'parent')); await opt(to); ok(of(id, 'parent').textContent.startsWith('1.1 ') && at(id).querySelector('.gcd').textContent.startsWith('1.1.') && await panel() === to, 'picking a Parent moves the row there, and its editor says the same'); await undo1();
        press('Escape', $('#gridv')); await settle(); at(id).click(); await settle(); press('ArrowUp', $('#gridv'), {altKey: true}); await settle(); ok(await panel() === to && codes().indexOf(id) === order.split(',').indexOf(id), 'Alt+Up on a feature\'s first task takes it last into the feature before'); await undo1();
        press('Escape', $('#gridv')); await settle(); at(id).click(); await settle(); press('ArrowDown', $('#gridv'), {altKey: true}); await settle(); ok(codes().indexOf(id) === order.split(',').indexOf(id) + 1 && of(id, 'name').classList.contains('gsel'), 'Alt+Down moves it past the task below, and it stays selected'); await undo1();
        await dbl(of(id, 'kind')); await opt('ms'); const says = $('#ty-dlg')?.textContent ?? ''; $('#ty-no').click(); await settle();
        ok(says.includes('This is removed') && of(id, 'kind').textContent === 'Task', 'changing a task to a milestone lists what goes first, and Cancel leaves it a task');
        await dbl(of(id, 'kind')); await opt('ms'); $('#ty-ok').click(); await settle(); ok(of(id, 'kind').textContent === 'Milestone' && of(id, 'sp').textContent.startsWith('—'), 'Change type makes it a milestone in its own row'); await undo1(); ok(of(id, 'kind').textContent === 'Task' && codes().join() === order, 'and one Undo makes it a task again');
        const menu = async () => {at(id).querySelector('[data-gmore]').click(); await settle(); await settle()}, sub = async k => {const b = $(`#cm [data-sub=${k}]`); b.focus(); press('ArrowRight', b); await settle(); await settle()};
        await menu(); $('#cm [data-cm=dup]').click(); await settle(); const cp = codes()[codes().indexOf(id) + 1]; ok(codes().length === order.split(',').length + 1 && at(cp).textContent.includes('(copy)'), 'Duplicate in the row\'s menu copies it under itself'); await undo1();
        await menu(); await sub('ins'); $('#cm-ins [data-ins=above]').click(); await settle(); $('#cm-ins [data-add=task]').click(); await settle(); await settle();
        {const inp = $('#gridv td.editing input'), nid = inp?.closest('td').dataset.id; ok(inp?.value === 'New task' && codes().indexOf(nid) === codes().indexOf(id) - 1, 'Insert row › Above adds a task there with its Name open'); if (inp) press('Escape', inp); await settle(); await undo1()}
        await menu(); await sub('under'); $(`#cm-under [data-under="${to}"]`).click(); await settle(); ok(await panel() === to, 'Move to in the menu does the same as Parent'); await undo1();
        await menu(); await sub('del'); $('#cm-del [data-cm=del-yes]').click(); await settle(); ok(!at(id), 'Delete in the menu removes the row'); await undo1(); ok(codes().join() === order, 'and Undo brings it back');
        // A drag by the row number; the rows get heights, as jsdom lays nothing out.
        {const trs = $$('#gridv tr[data-row]'), H = 36; trs.forEach((r, i) => {r.getBoundingClientRect = () => ({top: 200 + i * H, bottom: 200 + (i + 1) * H, height: H, left: 0, right: 900, width: 900})});
          const y = x => 200 + trs.findIndex(r => r.dataset.row === x) * H, last = $$('#gridv tr.task').map(r => r.dataset.row).filter(x => of(x, 'parent').textContent.startsWith('1.1 ')).at(-1), rn = at(id).parentNode.querySelector('td.rn');
          fire(rn, 'pointerdown', 10, y(id) + 18); fire(w, 'pointermove', 10, y(id) + 6); fire(w, 'pointermove', 10, y(last) + H - 4); await settle(); const say = $('#gridv .rdl')?.textContent; fire(w, 'pointerup', 10, y(last) + H - 4); await settle();
          ok(/^Move to after 1\.1\./.test(say) && !$('#gridv .rdl') && await panel() === to, 'dragging a row by its number into another feature moves it there: ' + say); await undo1();
          ok(codes().join() === order && of(id, 'parent').textContent.startsWith('1.2 ') && at(from), 'and Undo puts it back')}}
      // #565: several rows at once, blocks of cells, the clipboard and fill down
      {const id = c => cell(c, 'name').dataset.id, of = (x, k) => $(`#gridv td[data-id="${x}"][data-k=${k}]`), txt = (xs, k) => xs.map(x => of(x, k).textContent).join('|'), g = $('#gridv .gt'), toast = () => $('#toast').textContent, undo1 = async () => {$('#undo').click(); await settle()};
        const xs = ['1.2.1', '1.2.2', '1.2.3'].map(id), was = {owner: txt(xs, 'owner'), sp: txt(xs, 'sp')}, sel = async (x, k) => {press('Escape', g); press('Escape', g); await settle(); of(x, k).click(); await settle()};
        const clip = async (type, text) => {const e = new w.Event(type, {bubbles: true, cancelable: true}), got = {}; e.clipboardData = {setData: (_, t) => {got.t = t}, getData: () => text}; g.dispatchEvent(e); await settle(); return got.t};
        const ctrl = async k => {press(k, g, {ctrlKey: true}); await settle()}, shift = async k => {press(k, g, {shiftKey: true}); await settle()};
        await sel(xs[0], 'owner'); await clip('paste', 'Grid Ada\nGrid Bo\nGrid Cy'); ok(txt(xs, 'owner') === 'Grid Ada|Grid Bo|Grid Cy', 'a pasted column fills the cells down from the selected one (#565)'); ok(toast() === '3 cells pasted.', 'and it says how many');
        await shift('ArrowDown'); await shift('ArrowDown'); ok($$('#gridv td.grng').length === 3 && await clip('copy') === 'Grid Ada\nGrid Bo\nGrid Cy', 'Shift+arrows select a block, and Ctrl+C copies it as a spreadsheet does');
        await ctrl('d'); ok(txt(xs, 'owner') === 'Grid Ada|Grid Ada|Grid Ada', 'Ctrl+D fills the block down from its top row');
        press('Delete', g); await settle(); ok(xs.every(x => !of(x, 'owner').textContent), 'Delete clears the block'); await undo1(); await undo1(); await undo1(); ok(txt(xs, 'owner') === was.owner, 'and each of paste, fill and clear is one Undo');
        await sel(xs[0], 'sp'); await clip('paste', '3\nlots\n5'); ok(of(xs[0], 'sp').textContent === '3' && of(xs[2], 'sp').textContent === '5' && of(xs[1], 'sp').textContent === was.sp.split('|')[1] && /2 cells pasted\. Not pasted: 1\.2\.2 .*: Story points are a number/.test($('#toast').textContent), 'a value that doesn\'t fit is left out, and the toast names the cell and why: ' + $('#toast').textContent); await undo1();
        const all = async () => {await saved(); return JSON.stringify((await mplan()).data.items.map(({collapsed, ...i}) => i))}, before = await all(), fold = async () => {$(`#gridv [data-tog="${id('1.2')}"]`).click(); await settle(); g.focus()};
        await sel(xs[0], 'owner'); await clip('paste', ''); ok(await all() === before && toast() === 'Nothing pasted: the clipboard has no text.', 'a paste without text, such as a picture, changes nothing and says so');
        await sel(xs[0], 'owner'); await fold(); await clip('paste', 'X\nY\nZ'); ok(await all() === before && toast().startsWith('Nothing pasted: the selected cells aren\'t shown'), 'a paste with the selected row collapsed away changes nothing, above all not the rows at the top: ' + toast()); await fold();
        await sel(xs[0], 'owner'); await shift('ArrowRight'); await shift('ArrowDown'); press('Delete', g); await settle(); ok(/^Not cleared: |cleared\. Not cleared: /.test(toast()) && /Status: A status can't be blank/.test(toast()) && $$('#gridv tr.task').length && !$('#del-h'), 'Delete on a block names what it can\'t clear, and doesn\'t ask to delete the items: ' + toast()); if (await all() !== before) await undo1();
        await sel(xs[0], 'name'); press(' ', g, {shiftKey: true}); await settle(); const one = $$('#gridv tr.msel').length; await shift('ArrowDown'); ok(one === 1 && $$('#gridv tr.msel').length === 2 && !$('#gridv td.grng'), 'Shift+Space selects the row, and Shift+Down then adds the next'); $('#bulk-x').click(); await settle();
        for (const x of [xs[0], xs[2]]) {const b = of(x, 'name').closest('tr').querySelector('td.rn'); b.dispatchEvent(new w.MouseEvent('click', {bubbles: true, shiftKey: true})); await settle()}
        ok($('#bulk')?.textContent.includes('3') && $('#bulk-under-btn') && $('#bulk-type-btn') && $('#bulk-dup'), 'the bar for several rows has Move to, Type and Duplicate');
        await typeIn(of(xs[1], 'sp'), '8');
        ok(txt(xs, 'sp') === '8|8|8', 'an edit in one of several selected rows goes to them all: ' + txt(xs, 'sp')); await undo1(); ok(txt(xs, 'sp') === was.sp, 'as one Undo');
        {const o = id('1.1.1'), rn = of(o, 'name').closest('tr').querySelector('td.rn'); rn.dispatchEvent(new w.MouseEvent('click', {bubbles: true, shiftKey: true})); await settle(); const more = $$('#gridv tr.msel').length; await fold(); const shown = $$('#gridv tr.msel').length;
          await typeIn(of(o, 'owner'), 'Only shown'); const said = toast(); await fold(); ok(more > shown && of(o, 'owner').textContent === 'Only shown' && xs.every(x => of(x, 'owner').textContent !== 'Only shown') && /selected rows? (isn't|aren't) shown/.test(said), 'selected rows that are collapsed away stay as they are, and it says so: ' + said); await undo1(); if (!of(xs[0], 'name')) await fold();
          $('#bulk-x')?.click(); await settle(); const ts = $$('#gridv tr.task').map(r => r.querySelector('td.rn').dataset.open), last = ts[ts.indexOf(xs[0]) - 1];
          for (const x of [last, xs[1]]) {of(x, 'name').closest('tr').querySelector('td.rn').dispatchEvent(new w.MouseEvent('click', {bubbles: true, shiftKey: true})); await settle()} await fold();
          const sh = $$('#gridv tr.msel').length; await typeIn(of(last, 'owner'), 'One shown'); ok(sh === 1 && /^1 cell changed\. 2 selected rows aren't shown/.test(toast()), 'also with only one of them still shown: ' + sh + ' ' + toast()); await undo1(); if (!of(xs[0], 'name')) await fold()}
        $('#bulk-x').click(); await settle(); for (const x of [xs[0], xs[2]]) {of(x, 'name').closest('tr').querySelector('td.rn').dispatchEvent(new w.MouseEvent('click', {bubbles: true, shiftKey: true})); await settle()}
        const n = $$('#gridv tr.task').length; $('#bulk-dup').click(); await settle(); ok($$('#gridv tr.task').length === n + 3, 'Duplicate copies every selected row'); await undo1();
        $('#bulk-x')?.click(); await settle(); press('Escape', g); await settle()}
      // #594: typing starts the edit in a date or list cell as in a text cell, and Priority refuses a decimal as Step does.
      cell('1.1.3', 'due').click(); await settle(); key('2'); await settle();
      {const i = cell('1.1.3', 'due').querySelector('input'); ok(i?.value === '2' && i.selectionStart === 1 && d.activeElement === i, 'typing 2 on a selected date cell opens it with 2 typed'); key('Escape'); await settle()}
      {const td = () => cell('1.1.3', 'due'), v0 = td().textContent, away = async () => {td().querySelector('input').blur(); await settle()};
        press('Escape', $('#gridv')); await settle(); td().click(); await settle(); key(' '); await settle(); const v = td().querySelector('input')?.value; await away();
        ok(v0 && /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(v) && td().textContent === v0, 'Space on a selected date cell opens it with its date, which stays');
        press('Escape', $('#gridv')); await settle(); td().click(); await settle(); key('x'); await settle(); await away();
        ok(td().textContent === v0 && $('#toast').textContent.startsWith('Not a date.'), 'one wrong character typed on a date cell keeps the date and says why: ' + $('#toast').textContent)}
      cell('1.1.3', 'status').click(); await settle(); key('b'); await settle(); await settle();
      ok($('.sel-m') && d.activeElement?.dataset.v === 'blocked', 'typing b on a selected Status cell opens its list at Blocked'); key('Escape'); await settle();
      {const p0 = cell('1.1.3', 'prio').textContent; await typeIn(cell('1.1.3', 'prio'), '2.7');
        ok(cell('1.1.3', 'prio').textContent === p0 && $('#toast').textContent.startsWith('Priority is a whole number from 1'), 'a priority of 2.7 is refused, not rounded')}
      // A month ahead: the sample's dates move with today, and the target end can't be before the target start.
      const soon = new Date(Date.now() + 30 * 864e5), soonTxt = dateTxt(soon.toLocaleDateString('sv')), soonIn = soon.toLocaleDateString('en-US', {year: '2-digit', month: 'numeric', day: 'numeric'});
      const dd = cell('1.1.3', 'due'); dd.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      const di = dd.querySelector('input'); setVal(di, soonIn); di.dispatchEvent(new w.Event('input', {bubbles: true})); di.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle();
      ok(cell('1.1.3', 'due').textContent === soonTxt && !$('#gridv td.editing'), 'a Grid date cell takes a date typed as 12/5/26 on Enter');
      cell('1.1.3', 'due').dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      // Typed a key at a time, 2027-02-3 is Feb 3 on the way to 2027-02-31 (#578).
      const d2 = cell('1.1.3', 'due').querySelector('input');
      for (const s of ['2027-02-3', '2027-02-31']) {setVal(d2, s); d2.dispatchEvent(new w.Event('input', {bubbles: true})); await settle()}
      d2.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle();
      const d3 = cell('1.1.3', 'due').querySelector('input');
      ok(d3?.value === '2027-02-31' && d3.getAttribute('aria-invalid') === 'true' && $('#toast').textContent.includes('There\'s no February 31, 2027: February 2027 has 28 days.'), 'a Grid date cell refuses 2027-02-31 on Enter: the text stays, marked, and a toast says February 2027 has 28 days (#578)');
      d3.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
      ok(cell('1.1.3', 'due').textContent === soonTxt && !$('#gridv td.editing'), 'Esc then leaves the cell with the date it had, not Feb 3');
      cell('1.1.3', 'due').dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle();
      const d4 = cell('1.1.3', 'due').querySelector('input'); setVal(d4, 'garbage'); d4.dispatchEvent(new w.Event('input', {bubbles: true})); d4.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle();
      ok(cell('1.1.3', 'due').querySelector('input[aria-invalid=true]')?.value === 'garbage' && $('#toast').textContent.startsWith('Not a date. Type one such as Mar 31, 2027') && $('#gridv td.gsel') === cell('1.1.3', 'due'),
        'text that is not a date is refused in a Grid cell with a toast saying how to write one, and the selection stays on the cell (#613)');
      cell('1.1.3', 'due').querySelector('input').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
      ok(cell('1.1.3', 'due').textContent === soonTxt, 'and the cell keeps its date');
      // A task's dates keep their order and follow its status (#612).
      const typeRef = async (c, k, v) => {cell(c, k).dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle(); const i = cell(c, k).querySelector('input'); setVal(i, v); i.dispatchEvent(new w.Event('input', {bubbles: true})); i.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle();
        const ok1 = !!cell(c, k).querySelector('input[aria-invalid=true]'), msg = $('#toast').textContent; cell(c, k).querySelector('input')?.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle(); return ok1 && msg};
      const s123 = cell('1.2.3', 'startedOn').textContent;
      ok(await typeRef('1.1.3', 'due', '1999-12-31') === 'Target end can\'t be before target start.' && cell('1.1.3', 'due').textContent === soonTxt, 'a task\'s target end before its target start is refused in the Grid, as on features (#612)');
      ok(await typeRef('1.2.3', 'startedOn', '2026-12-01') === 'A task that hasn\'t started has no actual start: set its status to In progress first.' && cell('1.2.3', 'startedOn').textContent === s123, 'an actual start on a task that has not started is refused, saying to set the status');
      ok((await typeRef('1.1.3', 'doneOn', '2199-01-01')).startsWith('An actual date can\'t be after today'), 'an actual end in the future is refused')}
    for (let i = 0; i < 5; i++) $('#undo').click(); await settle();
    ok(cell('1.1.2', 'key') && cell('1.1.3', 'deps').textContent === '1.1.2 FF', 'undo takes the grid edits back one at a time');
    // #614: a name or owner of only spaces is no name or owner at all, so the row reads Untitled
    {const id = cell('1.2.3', 'name').dataset.id, it = async () => (await mplan()).data.items.find(i => i.id === id);
      await typeIn(cell('1.2.3', 'name'), '   '); await typeIn(cell('1.2.3', 'owner'), '   '); await saved();
      const t = await it();
      ok(t.name === '' && t.owner === '' && cell('1.2.3', 'name').textContent.endsWith('Untitled'), 'a Grid name or owner of three spaces is saved as none, and the row reads Untitled');
      $('#undo').click(); await settle(); $('#undo').click(); await settle();
      cell('1.2.3', 'name').parentNode.querySelector('td.rn[data-open]').click(); await settle();
      typeTo($('#dr #f-name'), '   '); await saved();
      ok($('#dr #f-name').value === '' && (await it()).name === '', 'the editor\'s Name of three spaces is saved as none');
      $('#undo').click(); await settle(); $('#dr [data-act=close]').click(); await settle()}}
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
  // Start and Due on a feature (#557): typed in the Grid (Due before Start refused), shown in its editor, stepped and
  // dragged on the Gantt, one Undo each
  {const cell = (c, k) => $$(`#gridv td[data-k=${k}]`).find(t => t.parentNode.querySelector('.gcd')?.textContent === c);
    const typeIn = async (td, v) => {td.dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await settle(); const inp = td.querySelector('input'); setVal(inp, v); inp.dispatchEvent(new w.Event('input', {bubbles: true})); await settle(); inp.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); await settle()};
    const feat = async () => (await mplan()).data.items.find(i => i.name === 'Source connectors'), fid = (await feat()).id;
    ok($('#gridv [data-sort=startBy]').textContent === 'Target start' && $('#gridv [data-sort=due]').textContent === 'Target end' && $('#gridv [data-sort=startedOn]').textContent === 'Actual start' && $('#gridv [data-sort=doneOn]').textContent === 'Actual end', 'the Grid date columns read Target start, Target end, Actual start and Actual end (#562)');
    ok(!cell('1.2', 'startBy').textContent && !cell('1.2', 'due').textContent, 'a feature without dates of its own has blank Target start and Target end cells, as before');
    {const its = (await mplan()).data.items, k = n => its.find(i => i.name === n), md = dateTxt;
      const a = (c, k2) => cell(c, k2).querySelector('.muted')?.textContent;
      const s111 = md(k('Define source schema contract').startedOn);
      ok(a('1.1', 'startedOn') === s111 && a('1.1', 'doneOn') === md(k('Build connector framework').doneOn) && a('1.2', 'startedOn') === md(k('Request schema registry access').startedOn) && a('1.2', 'doneOn') === 'In progress' && a('1', 'startedOn') === s111 && a('1', 'doneOn') === 'In progress',
        'objectives and features show their worked-out Actual start and end in the Grid, muted, "In progress" while a task is open (#590)')}
    await typeIn(cell('1.2', 'startBy'), '2027-03-01'); await typeIn(cell('1.2', 'due'), '2027-03-31'); await saved();
    let f = await feat();
    ok(f.startBy === '2027-03-01' && f.due === '2027-03-31' && cell('1.2', 'due').textContent === dateTxt('2027-03-31'), 'a feature\'s target start and end typed in the Grid save on the feature');
    await typeIn(cell('1.2', 'due'), '2027-02-01'); await saved();
    ok((await feat()).due === '2027-03-31' && $('#toast').textContent.includes('Target end can\'t be before target start') && cell('1.2', 'due').querySelector('input[aria-invalid=true]'), 'a target end before its target start is refused, with a message, the editor left open on it');
    cell('1.2', 'due').querySelector('input').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    cell('1.2', 'name').parentNode.querySelector('td.rn[data-open]').click(); await settle();
    ok($('#dr #f-startBy')?.value === boxTxt('2027-03-01') && $('#dr #f-due')?.value === boxTxt('2027-03-31') && $('#dr .dsay')?.textContent.includes('tasks run'), 'the feature\'s editor shows its target start and end beside the span its tasks run');
    ok($('#dr output#f-startedOn')?.textContent && $('#dr output#f-doneOn')?.textContent === 'In progress' && !$('#dr input#f-startedOn'), 'its Actual start and end are worked out from its tasks, shown, not edited (#562)');
    $('#dr [data-act=close]').click(); await settle();
    $('[data-view=gantt]').click(); await settle();
    const gbar = () => $(`#ganttv .tsum[data-id="${fid}"][data-tdrag]`);
    ok(gbar() && $(`#ganttv .tsband`), 'the Gantt draws the feature\'s own Start to Due as a bar over its tasks\' span');
    gbar().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true})); await settle(); await saved();
    f = await feat();
    ok(f.startBy === '2027-03-02' && f.due === '2027-04-01', 'the right arrow on a feature\'s Gantt bar moves both its dates a day later');
    $('#undo').click(); await settle(); await saved();
    f = await feat(); ok(f.startBy === '2027-03-01' && f.due === '2027-03-31', 'one Undo puts them back');
    at(gbar(), 'pointerdown', 300, 5); at(w, 'pointermove', 363, 5); await settle(); at(w, 'pointerup', 363, 5); await settle(); await saved();
    f = await feat();
    ok(f.startBy === '2027-03-08' && f.due === '2027-04-07', 'dragging a feature\'s Gantt bar a week later moves its Start and Due a week');
    $('#undo').click(); await settle(); $('#undo').click(); await settle(); $('#undo').click(); await settle(); await saved();
    f = await feat(); ok(!f.startBy && !f.due && !$('#ganttv .tsband'), 'Undo takes the drag and both Grid edits back, one step each');
    at(gbar(), 'pointerdown', 300, 5); at(w, 'pointermove', 363, 5); await settle(); at(w, 'pointerup', 363, 5); await settle(); await saved();
    f = await feat(); ok(f.startBy && f.due > f.startBy && $('#ganttv .tsband'), 'dragging the bar of a feature without target dates sets them from its tasks\' span (#594)');
    $('#undo').click(); await settle();
    at($('#ganttv .tlp'), 'pointerdown', 5, parseFloat(gbar().style.top) + 2); at(w, 'pointermove', 65, 5); await settle(); const drew = !!$('#ganttv .tk.draw'); at(w, 'pointerup', 5, 5); await settle();
    ok(!drew, 'a press on the empty part of a feature\'s row draws no dates while its tasks have some');
    $('[data-view=grid]').click(); await settle();
    // A mouse's drag on a row without dates draws them; a finger's is a swipe, which only scrolls (#1077).
    await typeIn(cell('1.1.3', 'startBy'), ''); await typeIn(cell('1.1.3', 'due'), ''); await saved();
    $('[data-view=gantt]').click(); await settle(); $('#vw-btn').click(); await settle(); const dated = $('#vwl #tl-only').getAttribute('aria-checked'); $(dated === 'true' ? '#vwl #tl-only' : '#vw-btn').click(); await settle();
    const pane = () => $('#ganttv .tlp'), drawn = () => !!$('#ganttv .tk.draw'), dates = async () => JSON.stringify((await mplan()).data.items.map(i => [i.id, i.startBy || '', i.due || '']));
    const drag = (y, pointerType) => {at(pane(), 'pointerdown', 50, y, {pointerType}); at(w, 'pointermove', 110, y, {pointerType}); const hit = drawn(); w.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); return hit};
    let y = 2; while (y < 3000 && !drag(y, 'mouse')) y += 10;
    ok(y < 3000 && !drawn(), 'dragging a mouse along a Gantt row without dates draws them, and Esc takes them away');
    await saved(); const was = await dates();
    at(pane(), 'pointerdown', 50, y, {pointerType: 'touch'}); at(w, 'pointermove', 110, y, {pointerType: 'touch'}); const swiped = drawn(); at(w, 'pointerup', 110, y, {pointerType: 'touch'}); await settle(); await saved();
    ok(!swiped && await dates() === was, 'swiping along it by touch draws nothing and saves nothing');
    if (dated === 'true') await viewPick('#tl-only');
    $('#undo').click(); await settle(); $('#undo').click(); await settle(); await saved();
    $('[data-view=grid]').click(); await settle()}
  // A task's actual dates (#562): quick edit edits all four of its dates; the bulk Dates popover sets and clears the
  // picked tasks' actual dates, one Undo each
  {const pc = (el, o = {}) => {fire(el, 'pointerdown'); fire(el, 'pointerup'); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: 5, clientY: 5, ...o}))};
    const rn = () => $$('#gridv tr.task td.rn[data-open]')[0], tid = rn().dataset.open, act = k => $(`#gridv td[data-id="${tid}"][data-k=${k}]`).textContent;
    const s0 = act('startedOn'), e0 = act('doneOn');
    w.localStorage.setItem('planner.clickopens', 'quick'); pc(rn()); await settle();
    ok(['q-startBy', 'q-due', 'q-startedOn', 'q-doneOn'].every(i => $('#qe #' + i)), 'quick edit on a task holds its Target start, Target end, Actual start and Actual end');
    // Its actual start's own day: an actual end can't be before the start or after today (#612).
    typeTo($('#q-doneOn'), (await mplan()).data.items.find(i => i.id === tid).startedOn); await settle();
    const qOk = act('doneOn') === s0 && s0 !== e0; $('#undo').click(); await settle();
    ok(qOk && act('doneOn') === e0, 'an actual end typed in quick edit shows in the Grid, and one Undo takes it back');
    press('Escape', $('#q-name')); await settle(); w.localStorage.setItem('planner.clickopens', 'panel');
    pc(rn(), {shiftKey: true}); await settle();
    $('#bulk-dt-btn').click(); await settle(); typeTo($('#bulk-act-sb'), '2027-01-04'); await settle(); $('#bulk-act-sb-go').click(); await settle();
    const bOk = act('startedOn') === dateTxt('2027-01-04'); $('#bulk-act-clear').click(); await settle();
    const cOk = !act('startedOn') && !act('doneOn'); $('#undo').click(); await settle(); const uOk = act('startedOn') === dateTxt('2027-01-04'); $('#undo').click(); await settle();
    ok(bOk && cOk && uOk && act('startedOn') === s0 && act('doneOn') === e0, 'Dates > Set actual start and Clear actual dates apply to the picked task, one Undo each');
    $('#bulk-x').click(); await settle()}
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
    {const k = () => $('#ganttv .tk[data-tdrag]'), x0 = k().style.left; k().focus(); k().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true})); await settle();
      ok(k().style.left !== x0 && /target start/.test($('#toast').textContent), 'Right arrow on a focused task bar moves its target dates a day (#610)'); $('#undo').click(); await settle();
      const mk = $('#ganttv .tmk[data-tdrag]'), x1 = mk.style.left; mk.focus(); const say = $('#toast').textContent; mk.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true})); await settle();
      ok($('#toast').textContent === say && $('#ganttv .tmk[data-tdrag]').style.left === x1, 'Alt + arrow on a milestone, which has no end of its own, changes and says nothing (#610)')}
    const t = codes('#ganttv .tll');
    ok(t.indexOf('X5') > t.indexOf('1.2.3') && t.indexOf('X5') < t.indexOf('1.3'), 'the Gantt shows it under the same feature');
    // The Gantt's scale, swimlanes and Suggest dates are in the toolbar's View, not on a line of the Gantt's own (#1085).
    await viewPick('#tl-z-months'); $('#vw-btn').click(); await settle();
    ok(!$('#ganttv [data-tl]') && !$('#ganttv #sched-open') && $('#tl-z-months').getAttribute('aria-checked') === 'true' && $$('#ganttv .tlu.up').length > 0, 'the Gantt timescale switches to months, from the toolbar\'s View');
    press('Escape'); await settle(); await viewPick('#tl-z-weeks');
    await viewPick('#tl-l-owner'); await saved(); const lanes = (await plan()).data.tl.lanes; await viewPick('#tl-l-none'); await saved();
    await viewPick('#sched-open');
    ok(lanes === 'owner' && !(await plan()).data.tl.lanes && $('#sched-dlg'), 'View on the Gantt also holds its swimlanes and Suggest dates');
    $('#sched-discard').click(); await settle()}
  $('[data-view=map]').click(); await settle();

  // Grid views (#187): hide Notes and sort by Due, save it as my view, reload, share it, filter and group, back to Default
  {$('[data-view=grid]').click(); await settle();
    const heads = () => $$('#gridv thead th').map(th => th.dataset.col || (th.classList.contains('nmc') ? 'name' : '')).filter(Boolean).join();
    const h0 = heads(), pid = w.localStorage.getItem('planner.last'), btn = () => $('#gv-btn').textContent;
    ok(btn().startsWith('Saved view:') && btn().includes('Default') && !btn().includes('edited') && h0.startsWith('name,') && h0.includes('notes') && !$('#gvchips') && $('#gridv tr.addr'), 'the Grid opens on the Default saved view: every column and the breakdown');
    $('#gvf-btn').click(); await settle(); $('#gvf [data-fs=done]').click(); await settle();
    ok($('.tools #gvf-btn') && !$('.gvbar #gvf-btn') && $('#gvf-btn').compareDocumentPosition($('#vw-btn')) & 4 && $('#rows-sw').compareDocumentPosition($('#gvf-btn')) & 4, 'the Grid\'s Filter sits in the toolbar, where Filter is on every tab, not on the Grid\'s own line (#1085)');
    ok($('#flt-btn').hidden && !$('#gvf [data-gvf^="status:"]') && $('#gvf-btn .cnt')?.textContent === '1' && !$$('#gridv td[data-k=status]').some(t => t.textContent.includes('Done')), 'on the Grid there is one Filter: in Default its one Status list is the status filter, and unticking Done hides done tasks');
    $('#gvf [data-gvf="type:task"]').click(); await settle();
    const two = $('#gvf-btn .cnt')?.textContent; $('#gvf-clear').click(); await settle();
    ok(two === '2' && !$('#gvf-btn .cnt') && $('#gvf-clear').disabled && $$('#gridv td[data-k=status]').some(t => t.textContent.includes('Done')), 'Clear filters in Default clears the status filter too, so every row is back (#594)');
    $('#gvf-btn').click(); await settle();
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
        w3.fetch = pageFetch(base); for (const [k, v] of Object.entries(keep)) w3.localStorage.setItem(k, v); instrument(w3); ld3 = new Promise(r => w3.addEventListener('load', r))}});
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

  // A task's Team (#608): set in its Details, it gives Metrics its Team picker
  {const row = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c);
    // Range and Team are in the toolbar's View on Metrics (#1085): a panel, since they pick from lists.
    const view = async () => {$('#vw-btn').click(); await settle()}, shut = async () => {if ($('#vwl')) {$('#vw-btn').click(); await settle()}};
    $('[data-view=metrics]').click(); await settle(); await view();
    const before = !!$('#met-team'), range = !!$('#vwl #met-range') && !$('#metv #met-range'); await shut();
    $('[data-view=map]').click(); await settle(); row('1.1.2').click(); await settle();
    const has = !!$('#f-team');
    if (has) {typeTo($('#f-team'), 'Data platform  '); $('#f-team').blur(); await saved()}
    const t = (await mplan()).data.items.find(i => i.name === $('#f-name').value);
    $('#dr [data-act=close]').click(); $('[data-view=metrics]').click(); await settle(); await view();
    ok(!before && has && t?.team === 'Data platform' && $('#vwl #met-team'), 'a task\'s Team, typed in its Details, is saved without the spaces after it and brings up the Metrics Team picker (#608, #833)');
    ok(range && !$('#vw-btn').disabled && $('#flt-btn').disabled && $('#met-what').textContent === 'Last 12 weeks', 'on Metrics the range and team are picked in the toolbar\'s View, and the page says what is picked');
    await shut();
    {const days = () => $$('#met-cfd .met-day'), stops = () => days().filter(e => e.tabIndex === 0).length;
      if (days().length) {const n0 = days().length; days()[0].focus(); await settle(); const one = stops() === 1 && days()[0].tabIndex === 0;
        await view(); await pick($('#met-range'), '4'); await settle();
        ok(one && days().length < n0 && stops() === 1 && $('#met-what').textContent === 'Last 4 weeks', 'a chart keeps its one Tab stop when a shorter range drops the day it was on (#610)');
        if (!$('#vwl')) await view(); await pick($('#met-range'), '12'); await settle(); await shut()}
      else ok(false, 'the Metrics page has a cumulative flow chart to test')}
    $('[data-view=map]').click(); await settle(); row('1.1.2').click(); await settle();
    if (has) {typeTo($('#f-team'), ''); await settle()}
    $('#dr [data-act=close]').click(); await settle()}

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
    // The sample's tasks carry story points (#517): a bar's text less its SP chip.
    const txt = c => [...bar(c).childNodes].filter(n => !n.classList?.contains('bsp')).map(n => n.textContent).join('');
    ok(txt('1.1.2') === 'UDM-1031' && bar('1.1.2').getAttribute('aria-label').includes(nm) && txt('1.1.1') === '1.1.1', 'Task box shows: Ticket key only shows the key, or the ID when a task has none; the name stays in the tooltip');
    for (let i = 0; i < 6; i++) $('#undo').click(); await settle();
    ok(box(bar('1.1.2'))[1] === c0 - 28 && txt('1.1.2') === '1.1.2' + nm && ws().every(x => x === c0), 'undo brings back bars that fill their step and show ID and name')}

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
    ok(card().closest('.kn-cell').dataset.col === 'doing', 'one undo puts the card back')
    $('[data-colm=doing]').click(); await settle(); $('#kn-cm-doing [data-act=right]').click(); await settle();
    ok($$('#kanv .kn-ch').map(h => h.dataset.col).join() === 'todo,blocked,doing,done', 'a column\'s menu moves it right, reordering the statuses');
    $('#undo').click(); await settle();
    $('[data-colm=doing]').click(); await settle();
    ok($('#kn-cm-doing [data-act=delete]').getAttribute('aria-disabled') === 'true', 'Delete column is off while the column has tasks');
    $('[data-colm=doing]').click(); await settle();
    $(`[data-mv="${card().dataset.id}"]`).click(); await settle(); $(`#kn-mv-${card().dataset.id} [data-to=done]`).click(); await settle();
    ok(card().closest('.kn-cell').dataset.col === 'done', 'a card\'s menu moves it to another column without dragging');
    $('#undo').click(); await settle();
    // Held up by its own external blocker (#816): said on the card and the Gantt's bar, neither as a link nor as Blocked.
    const id = card().dataset.id, marks = () => card().querySelector('.kn-held')?.getAttribute('aria-label'), none = marks();
    card().click(); await settle(); $('#f-blocker').focus(); typeTo($('#f-blocker'), 'Waiting on the vendor'); $('#f-blocker').blur(); await settle();
    const held = marks(); $('[data-view=gantt]').click(); await settle();
    const bar = $(`.tk[data-id="${id}"]`), says = `${bar?.className} ${bar?.dataset.tip}`;
    ok(none === undefined && held === 'Held up by its external blocker' && bar?.matches('.chain:not(.blk)') && /Held up by its external blocker/.test(bar.dataset.tip), `a task its external blocker holds up says so on the Board and the Gantt (${none} | ${held} | ${says})`);
    $('[data-view=board]').click(); await settle(); $('#undo').click(); await settle(); key('Escape'); await settle()}
  // the Backlog (#377): the ranked list; Shift+Down on the top task moves it one place down the ranking
  $('[data-view=backlog]').click(); await settle();
  {const top = () => $('#bkv .bk-row .bk-name'), was = top().closest('.bk-row').dataset.id;
    top().focus(); top().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true})); await settle();
    ok($$('#bkv .bk-sec').length >= 1 && $$('#bkv .bk-row')[1]?.dataset.id === was, 'the Backlog lists the tasks ranked; Shift+Down moves one down')}
  // its Sprint field and Create task (#742): free text without a Calendar; a typed sprint makes a section, one Undo takes it back
  {const id = $('#bkv .bk-row').dataset.id, sec = () => $(`#bkv .bk-row[data-id="${id}"]`).closest('.bk-sec').dataset.sprint, was = sec();
    commit($(`[data-bk-sprint="${id}"]`), 'Sprint Z'); await settle();
    ok(sec() === 'Sprint Z', 'a sprint typed in a Backlog row moves it to that sprint\'s section');
    $('[data-bk-new="Sprint Z"]').click(); await settle();
    typeTo($('[data-bk-newname="Sprint Z"]'), 'Made in Z'); $('[data-bk-newname="Sprint Z"]').form.requestSubmit(); await settle();
    ok($$('#bkv .bk-sec[data-sprint="Sprint Z"] .bk-tt').at(-1).textContent === 'Made in Z', 'Create task adds the task last in its section');
    $('#undo').click(); await settle(); $('#undo').click(); await settle();
    ok(sec() === was && !$('[data-bk-new="Sprint Z"]'), 'each is one Undo step')}
  // its row pickers (#483): story points and owner, one Undo each; a section header folds it
  {const row = () => $('#bkv .bk-row'), id = row().dataset.id, r = () => $(`#bkv .bk-row[data-id="${id}"]`);
    r().querySelector('.bk-pts').click(); await settle();
    $$('.bk-sizes button').find(b => b.textContent === '3').click(); await settle();
    ok(r().querySelector('.bk-pts').textContent === '3', 'the Backlog picks story points from the row');
    $('#undo').click(); await settle();
    r().querySelector('.bk-own').click(); await settle();
    {const o = $$('.picklist [role=option]').find(b => b.getAttribute('aria-selected') === 'false' && b.textContent !== 'Unassigned'), who = o.childNodes[1].textContent;
    o.click(); await settle();
    ok(r().querySelector('.bk-own-n').textContent === who, 'the Backlog picks an owner from the row\'s list')}
    $('#undo').click(); await settle();
    const sec = $('#bkv .bk-sec'); sec.querySelector('.bk-tog').click(); await settle();
    ok(sec.querySelector('.bk-tog').getAttribute('aria-expanded') === 'false' && !sec.querySelector('.bk-row'), 'a Backlog section folds from its header');
    sec.querySelector('.bk-tog').click(); await settle()}
  // its details panel (#743): a row opens beside the list, Down moves both, its Status and Sprint edit the task, Esc closes it back on the row
  {const names = () => $$('#bkv .bk-name'), on = () => $('#bkv .bk-row.sel')?.dataset.id, rowOf = id => $(`#bkv .bk-row[data-id="${id}"]`);
    names()[0].focus(); names()[0].click(); await settle();
    const first = on();
    ok($('.bk-dock #dr.open #f-sprint') && !$('#qe') && first === names()[0].closest('.bk-row').dataset.id, 'a Backlog row opens its details beside the list, no popover');
    d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true})); await settle();
    const id = on();
    ok(id !== first && $('#f-name').value === rowOf(id).querySelector('.bk-tt').textContent && d.activeElement.closest('.bk-row') === rowOf(id), 'Down moves the selection, and the panel follows');
    const was = rowOf(id).closest('.bk-sec').dataset.sprint, st0 = $('#f-status').value, st = st0 === 'doing' ? 'todo' : 'doing';
    await pick($('#f-status'), st); commit($('#f-sprint'), 'Sprint Y'); await settle();
    ok(rowOf(id).closest('.bk-sec').dataset.sprint === 'Sprint Y' && $('#f-name'), 'the panel\'s Sprint moves the row, and the panel stays open');
    $('.bk-sec .bk-tog').click(); await settle(); $('.bk-sec .bk-tog').click(); await settle();
    ok($('.bk-dock #dr.open'), 'using the list leaves the panel open');
    $('#f-name').focus(); d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    ok(!$('#dr.open') && d.activeElement === rowOf(id).querySelector('.bk-name'), 'Esc closes it and focus goes back to the row');
    rowOf(id).querySelector('.bk-name').click(); await settle(); $('#bk-full').click(); await settle();
    ok($('#dr.open') && !$('.bk-dock #dr'), 'Open in side panel opens the drawer');
    $('#dr [data-act=close]').click(); await settle();
    $('[data-view=grid]').click(); await settle();
    ok($(`#gridv td[data-id="${id}"][data-k=status]`).textContent.includes(st === 'doing' ? 'In progress' : 'Not started'), 'the Grid shows the status set in the panel');
    $('#undo').click(); await settle(); $('#undo').click(); await settle(); $('[data-view=backlog]').click(); await settle();
    ok(rowOf(id).closest('.bk-sec').dataset.sprint === was, 'each field is one Undo step')}
  // the Story map (#406): features across, releases down; Shift+Down moves a card to the next release, one Undo puts it back
  $('[data-view=story]').click(); await settle();
  {const c = $('#smv .sm-card'), id = c.dataset.id, rel = () => $(`#smv .sm-card[data-id="${id}"]`).closest('.sm-cell').dataset.rel, was = rel();
    c.focus(); c.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true})); await settle();
    ok(rel() !== was, 'the Story map moves a card to the next release with Shift+Down');
    $('#undo').click(); await settle()}
  // its grip with the keyboard (#610): Space, then each arrow goes one cell, an empty one too, says where, and drops there.
  // jsdom lays nothing out, so each cell gets a box by its row and column.
  {const E = w.Element.prototype, box0 = E.getBoundingClientRect, scroll0 = E.scrollIntoView, cells = $$('#smv .sm-row[data-rel]').map(r => [...r.querySelectorAll('.sm-cell')]);
    E.scrollIntoView = () => {};
    E.getBoundingClientRect = function () {const y = cells.findIndex(r => r.includes(this)); return y < 0 ? box0.call(this) : new w.DOMRect(cells[y].indexOf(this) * 100, y * 100, 100, 100)};
    const card = () => $$('#smv .sm-card').find(c => c.querySelector('.sm-name').textContent === 'Reject queue and alerting'), at = () => {const c = card().closest('.sm-cell'); return [cells.findIndex(r => r.includes(c)), cells.find(r => r.includes(c)).indexOf(c), [...c.querySelectorAll('.sm-card')].indexOf(card())].join()};
    const key = async code => {(w.document.activeElement ?? w.document.body).dispatchEvent(new w.KeyboardEvent('keydown', {code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true})); await settle()};
    const said = () => $$('#smv .vh[aria-live=assertive]').map(e => e.textContent).join(''), was = at(), [y, x] = was.split(',').map(Number);
    const grip = async () => {card().parentElement.querySelector('.drag-handle').focus(); await key('Space')};
    await grip(); await key('ArrowRight');
    ok(cells[y][x + 1].contains(card()) && said() === 'Reject queue and alerting moved to position 1 of 1 in Query service, R1 Ingest MVP.', 'a Story map card picked up by its grip goes one cell right, into an empty one, and says where it is (#610)');
    await key('Space'); ok(at() === `${y},${x + 1},0` && said().includes('dropped at position 1 of 1 in Query service, R1 Ingest MVP'), 'Space drops it where it said');
    $('#undo').click(); await settle(); ok(at() === was, 'one Undo puts it back');
    await grip(); await key('ArrowUp'); const up = at(); await key('ArrowLeft'); const left = at(); await key('Escape');
    ok(up === `${y},${x},1` && left === `${y},${x - 1},1` && at() === was, 'up goes one place in the cell, left keeps that place in the next one, and Escape puts the card back');
    E.getBoundingClientRect = box0; if (scroll0) E.scrollIntoView = scroll0; else delete E.scrollIntoView}
  $('#smv .sm-card').dispatchEvent(new w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 40})); await settle();
  ok($('#smv .sm-item .drag-handle') && $$('#smv .sm-feat').some(f => f.style.getPropertyValue('--fc')) && $('#smv .sm-rh .sm-rmeta')?.textContent.includes(' done') && $('[data-sub=move]'), 'the Story map colours each feature, gives cards a drag grip, sums up each slice and offers Move to on right-click');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await settle();
  {const b = $('#smv .sm-add'); b.focus(); b.click(); await settle(); const a = w.document.activeElement;
    ok(a?.id === 'f-name' && a.value === 'New task' && a.selectionStart === 0 && a.selectionEnd === 8, 'the Story map\'s + Add puts focus in the new task\'s Name, selected (#607)');
    $('#undo').click(); await settle()}
  // One toolbar (#1085): View holds each tab's options, so the Board, the Backlog and the Story map keep no gear or
  // menu of their own for them, and View is on for every tab.
  {$('[data-view=board]').click(); await settle(); await viewPick('#kn-ln-owner');
    await saved(); const lanes = $$('#kanv .kn-lane').length, by = (await plan()).data.board?.lanes; await viewPick('#kn-ln-none'); await saved();
    $('#vw-btn').click(); await settle(); const cols = !!$('#vwl #kn-add') && !!$('#vwl [data-act=statuses]'); press('Escape'); await settle();
    ok(!$('#kn-opts-btn') && lanes > 1 && by === 'owner' && !(await plan()).data.board?.lanes && cols, 'the Board\'s swimlanes, Add column and Edit statuses are in the toolbar\'s View');
    $('[data-view=backlog]').click(); await settle(); const rows = () => $$('#bkv .bk-row').length, n0 = rows();
    await viewPick('#bk-col'); const n1 = rows(); await viewPick('#bk-exp');
    ok(!$('#bk-more-btn') && n0 > 0 && n1 === 0 && rows() === n0, 'the Backlog\'s Collapse and Expand all sections are in View too');
    $('[data-view=story]').click(); await settle(); const rowsBy = () => $('#smv .sm-feats .sm-corner').textContent;
    await viewPick('#sm-slice-sprint'); const by2 = rowsBy(); await viewPick('#sm-slice-rel'); await viewPick('#sm-dense'); const dense = !!$('#smv .sm-scroll.dense'); await viewPick('#sm-dense');
    ok(!$('[data-act=sm-opts]') && by2 === 'Sprints' && rowsBy() === 'Releases' && dense && !$('#smv .sm-scroll.dense'), 'and so are the Story map\'s slices and Compact cards');
    $('[data-view=rel]').click(); await settle(); $('#vw-btn').click(); await settle();
    ok($$('#vwl [role^=menuitem]').map(e => e.id).join() === 'vw-find', 'on Releases, which has no options, View still opens, with Find an item');
    press('Escape'); await settle()}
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
    ok((await plan()).data.title === 'Renamed sample' && $('#plans .rli:is(.on,.cur) .rln').textContent === 'Renamed sample' && $('#save').textContent.startsWith('Saved'), 'typing the plan name saves it and renames it in the list');
    $('#undo').click(); await saved();
    ok((await plan()).data.title === 'Sample plan', 'one Undo takes back the whole visit to the field')}
  // #641: the name is trimmed, and a name longer than the plan list keeps is refused, not cut
  {const t = $('#ttl'), listed = async () => (await api('plans')).find(p => p.id === w.localStorage.getItem('planner.last')).name;
    t.focus(); setv(t, '  padded name  '); t.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await saved();
    ok(t.value === 'padded name' && (await plan()).data.title === 'padded name' && await listed() === 'padded name', 'Enter leaves the plan name trimmed, in the plan and in the list');
    t.focus(); setv(t, 'W'.repeat(320)); await settle();
    ok(t.value === 'padded name' && t.getAttribute('aria-invalid') === 'true' && $('#toast').textContent === 'A plan name is at most 200 characters.', 'a 320-character name is refused with the limit said, and the name stays');
    t.blur(); await settle(); $('#undo').click(); await saved();
    ok((await plan()).data.title === 'Sample plan' && !t.getAttribute('aria-invalid'), 'Undo puts the name back')}
  const nPlans = $$('#plans [data-plan]').length;
  // #1090: the sidebar's Search opens the search dialog, which finds plans by name and offers the latest with nothing typed.
  {const b = $('#rail-srch'), find = async q => {setv($('#qf .qf-q'), q); await settle(); return $$('#qf-list [data-g=pl] [role=option]').map(o => o.getAttribute('aria-label'))};
    const x = await api('plans', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: 'Harbour works 2031', data: {title: 'Harbour works 2031', items: []}})});
    ok(b.textContent === $('#srch-box').textContent && b.tagName === 'BUTTON', 'the sidebar and the app bar have the same Search button');
    b.focus(); b.click(); await until(() => $('#qf'), 'search');
    const none = await find('zzz'), all = await find('sample plan'), key = k => $('#qf .qf-q').dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
    ok(!none.length && all[0]?.startsWith('Plan Sample plan') && /Open now/.test(all[0]) && $('#qf-list [data-g]').dataset.g === 'pl', `it finds a plan by name, first when the name is typed in full (${all})`);
    key('Escape'); await settle(); await settle(); ok(!$('#qf') && d.activeElement === b, 'Esc puts the focus back on it');
    await api('plans/' + x.id, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({archived: true})});
    b.click(); await until(() => $('#qf'), 'search'); await find('2031 harb'); await until(() => $('#qf-list [data-g=pl]'), 'the archived plan in search');
    ok(/^Plan Harbour works 2031, Archived$/.test($('#qf-list [data-g=pl] [role=option]').getAttribute('aria-label')), 'an archived plan is found too, by its words in any order, and says so'); key('Escape'); await settle();
    await api('plans/' + x.id, {method: 'DELETE', headers: {'Content-Type': 'application/json'}})}
  ok($('#plans .rli.on[data-plan] .pdot + .rln + .rlt') && $$('#plans .rli[data-plan] .pdot + .rln + .rlt').length === nPlans, 'every plan in the sidebar has one row anatomy: dot, name, trailing note');
  // a scenario compared with its live plan (#518): one comparison bar, nested in the scenario bar, hidden on Releases
  $('#more-btn').click(); await settle(); $('#more [data-m=scn]').click(); await until(() => $('#sc-name'), 'the Scenarios dialog');
  typeTo($('#sc-name'), 'Smoke what-if'); $('#sc-fork').click(); await until(() => $('#sc-bar #cmpbar'), 'the scenario compared with its live plan');
  $('[data-view=gantt]').click(); await settle();
  ok($$('#cmpbar').length === 1 && $('#sc-bar #cmpbar.nest') && !$('#cmpbar').hidden, 'a scenario compared with its live plan shows one comparison, inside the scenario bar');
  $('[data-view=rel]').click(); await settle();
  ok($$('#cmpbar').length === 1 && $('#cmpbar').hidden, 'the scenario\'s comparison hides on Releases, as the plan\'s does');
  $('#more-btn').click(); await settle();
  ok($('#more [data-m=dup]') && !$('#more [data-m=arch]'), 'a scenario\'s More menu has no Archive plan; Discard is its way out (#619)');
  (d.activeElement ?? d).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await until(() => !$('#more [data-m=dup]'), 'the More menu closed');
  // Discarding or applying one takes its bar away before it is done: the next scenario doesn't open on the question (#992).
  {const ask = async (b, what) => {
    $(b).focus(); $(b).click(); await until(() => $('#sc-confirm-ok'), 'the question'); $('#sc-confirm-ok').click(); await until(() => !$('#sc-bar'), 'the live plan again'); await saved();
    const focus = d.activeElement !== d.body;
    $('#more-btn').click(); await settle(); $('#more [data-m=scn]').click(); await until(() => $('#sc-name'), 'the Scenarios dialog');
    typeTo($('#sc-name'), 'Smoke what-if'); $('#sc-fork').click(); await until(() => $('#sc-bar #cmpbar'), 'the next scenario'); await settle();
    ok(focus && !$('#sc-confirm-dlg'), `${what} a scenario keeps the focus on the page, and the next one opens without the question (#992)`);
    if ($('#sc-confirm-dlg')) {$$('#sc-confirm-dlg button').find(b => b.textContent === 'Cancel').click(); await settle()}
  };
  await ask('#sc-discard', 'Discarding'); await ask('#sc-apply', 'Applying')}
  $('#sc-back').click(); await until(() => !$('#sc-bar'), 'back on the live plan');
  $('#more-btn').click(); await settle(); $('#more [data-m=dup]').click(); await saved();
  ok($$('#plans [data-plan]').length === nPlans + 1 && /^Copy of /.test($('#plans .rli:is(.on,.cur) .rln').textContent) && /Copied/.test($('#toast').textContent), 'More > Duplicate plan opens the copy');
  $('#more-btn').click(); await settle(); $('#more [data-m=arch]').click(); await saved();
  ok($$('#plans [data-plan]').length === nPlans && /archived/.test($('#toast').textContent), 'More > Archive plan takes it off the list');
  $('#show-arch').click(); await settle();
  ok($('#plans-h').textContent === 'Archived plans' && $$('#plans [data-unarch]').length === 1 && $('#show-arch').getAttribute('aria-pressed') === 'true', 'the archive button lists archived plans with Restore');
  {const b = $('#plans [data-unarch]'), aid = b.dataset.unarch; b.focus();
    // A browser clicks a focused button on Enter unless a handler cancelled the key (#640).
    if (b.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}))) b.click(); await settle();
    const still = (await api('plans?archived=1')).some(p => p.id === aid && p.archived);
    ok(!$('#plans [data-unarch]') && /restored/.test($('#toast').textContent) && !still, 'Enter on a focused Restore puts the plan back (#640)')}
  $('#show-arch').click(); await settle();
  ok($$('#plans [data-plan]').length === nPlans + 1, 'and Back to plans lists it again');
  // An archived plan open says so, and can be restored or deleted for good, after a question (#642).
  {const x = await api('plans', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: 'Throwaway', data: {title: 'Throwaway', items: []}})});
    await api('plans/' + x.id, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({archived: true})});
    $('#rail-plans').open = false; await settle();
    $('#show-arch').click(); await until(() => $(`#plans [data-plan="${x.id}"]`), 'the archived list');
    $('#rail-plans').open = true; await settle();
    $('#rail-srch').click(); await until(() => $('#qf .qf-q'), 'search'); typeTo($('#qf .qf-q'), 'Throwaway'); await settle(); $('#qf-list [data-g=pl] [role=option]').click(); await until(() => $('#ttl').value === 'Throwaway', 'the archived plan');
    $('#more-btn').click(); await settle();
    ok($('#arch-badge') && $('#more [data-m=unarch]') && !$('#more [data-m=arch]'), 'an archived plan open is marked, with Restore in More');
    $('#more [data-m=del]').click(); await until(() => $('#pdel-yes'), 'the question');
    // Put back by someone else meanwhile: refused, and the question stays with the reason.
    const arch = archived => api('plans/' + x.id, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({archived})});
    await arch(false); $('#pdel-yes').click(); await until(() => $('#pdel-err'), 'the refusal');
    ok($('#pdel-yes') && /Could not delete the plan/.test($('#pdel-err').textContent) && d.activeElement === $('#pdel-no'), 'a delete that fails keeps the question open, says why, and puts the focus on Cancel');
    await arch(true);
    $('#pdel-yes').click(); await until(() => !$('#pdel-yes') && $('#ttl').value !== 'Throwaway', 'the plan to go');
    ok(!(await api('plans?archived=1')).some(p => p.id === x.id) && !$('#arch-badge') && !$(`#plans [data-plan="${x.id}"]`), 'Delete for good removes it, and another plan opens');
    $('#show-arch').click(); await settle()}
  $(`#plans [data-plan="${id}"]`).click(); await settle();
  ok($('#plans .rli:is(.on,.cur)').dataset.plan === id && w.localStorage.getItem('planner.last') === id, 'clicking a plan opens it and remembers it');

  // a save that conflicts with another writer opens the conflict dialog once, holds autosave, and Keep mine saves
  // The page is hidden meanwhile, so the check for other people's saves (#56) can't load theirs before the edit.
  const vis = st => {Object.defineProperty(d, 'visibilityState', {value: st, configurable: true}); d.dispatchEvent(new w.Event('visibilitychange'))};
  {const url = origin + 'api/plans/' + encodeURIComponent(id);
    vis('hidden');
    await saved(); const sv = await (await fetch(url)).json();
    // Theirs is saved by the same name, as from another tab, so it would merge into this page's last version (#617).
    await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-User': encodeURIComponent('Smoke test')}, body: JSON.stringify({data: {...sv.data, title: sv.data.title + ' (theirs)'}, base_rev: sv.rev})});
    let puts = 0; const f0 = w.fetch; w.fetch = (u, o) => {if (o && o.method === 'PUT' && String(u).includes('api/plans/')) puts++; return f0(u, o)};
    const t = $('#ttl'); t.focus(); setv(t, 'Conflict edit'); await saved();
    ok($('#cfd') && puts === 1 && /saved this plan/.test($('#cft').textContent), `a save over someone else's change opens the conflict dialog (${puts} PUT)`);
    await until(() => $('#cf-theirs'), 'the comparison of the two copies');
    ok(/Plan name .+ → .+ \(theirs\) \(you both changed this\)/.test($('#cf-theirs').textContent) && /Plan name .+ → Conflict edit/.test($('#cf-mine').textContent) && /Keeping yours puts back what Smoke test changed above/.test($('#cf-how').textContent),
      'the dialog lists what each copy changed, marks what both changed, and says Keep mine puts theirs back (#690): ' + $('#cf-theirs').textContent);
    ok($('#cfd .btn.pri')?.id === 'cf-dl' && d.activeElement === $('#cfd .dlg'), 'the highlighted button is Download my copy, which drops nothing (#772); the dialog has the focus, so a key typed in passing presses nothing');
    {const e = new w.KeyboardEvent('keydown', {key: 'z', ctrlKey: true, bubbles: true, cancelable: true}); d.activeElement.dispatchEvent(e); await settle();
      ok(e.defaultPrevented && t.value === 'Conflict edit', 'Ctrl+Z over the dialog changes nothing under it, and the browser does not undo the typing there either')}
    $('#undo').click(); await saved();
    ok(puts === 1 && $('#cfd'), `autosave holds while the conflict dialog is open (${puts} PUT)`);
    {const got = [], co = w.URL.createObjectURL, click = w.HTMLAnchorElement.prototype.click;
      w.URL.createObjectURL = b => {got.push(b); return 'blob:smoke'}; w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () {got.name = this.download};
      $('#cf-dl').click(); await settle(); w.URL.createObjectURL = co; w.HTMLAnchorElement.prototype.click = click;
      ok(!/both copies/.test($('#cfd').textContent) && /download your copy first/.test($('#cf-how').textContent) && /-my-copy\.json$/.test(got.name) && $('#cfd'), 'the dialog says Load drops unsaved edits, and Download my copy saves them as a plan file, leaving the dialog open (#617)')}
    $('#cf-keep').click(); await settle();
    const after = await (await fetch(url)).json(), vs = await (await fetch(url + '/versions')).json();
    // Theirs (sv.rev + 1), kept as a version of its own (+ 2), then mine over it (+ 3).
    ok(!$('#cfd') && puts === 2 && after.rev === sv.rev + 3, `Keep mine saves over it and closes the dialog (${puts} PUT, rev ${sv.rev}→${after.rev})`);
    ok(vs[1].note === 'Saved over by Keep mine' && / \(theirs\)$/.test((await (await fetch(url + '/versions/' + vs[1].id)).json()).data.title) && !/ \(theirs\)$/.test(after.data.title), 'the copy Keep mine saved over stays in Versions, though the same name saved both (#617)');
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
    await fetch(url + '/edits', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({edits: [{op: 'set', id: other, set: {name: 'Edited by Alex'}}]})});
    await check();
    ok(nameOf(other) === 'Edited by Alex' && puts === 0, 'a change made one edit at a time (#717) loads into the open plan like any other save');
    // Carrying a card (#972): someone else deletes the one above it; that waits for the drop, which then moves nothing.
    {$('[data-view=story]').click(); await saved(); puts = 0; // the switch of view is saved too
      const was = await (await fetch(url)).json(), list = $$('#smv .stack').find(l => l.querySelectorAll('.sm-card').length > 1), [first, second] = [...list.querySelectorAll('.sm-card')].map(c => c.dataset.id);
      const put = async items => {const sv = await (await fetch(url)).json(); await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({data: {...sv.data, items}, base_rev: sv.rev})})};
      const space = async () => {w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {code: 'Space', key: ' ', bubbles: true, cancelable: true})); await settle()}, card = i => $(`#smv .sm-card[data-id="${i}"]`);
      card(second).parentElement.querySelector('.drag-handle').focus(); await space();
      await put(was.data.items.filter(i => i.id !== first)); await check();
      ok(card(first), 'another person\'s change waits while a card is carried');
      await space(); await check();
      ok(!card(first) && card(second) && puts === 0, 'it loads after the drop, which moved nothing as no arrow was pressed');
      await put(was.data.items); await check(); $('[data-view=map]').click(); await settle()}
    // A date changed in the middle of its text goes in when its box is left (#955). jsdom doesn't fire change on blur, as browsers do.
    {const was = w.localStorage.getItem('planner.clickopens'), row = $(`#grid .lr[data-id="${other}"]`), task = async () => (await (await fetch(url)).json()).data.items.find(t => t.id === other);
      const mid = v => {const i = $('#q-due'); i.focus(); setVal(i, v); i.setSelectionRange(5, 5); i.dispatchEvent(new w.Event('input', {bubbles: true})); i.addEventListener('blur', () => i.dispatchEvent(new w.Event('change', {bubbles: true})), {once: true})};
      const leave = () => {const e = new w.Event('beforeunload', {cancelable: true}); w.dispatchEvent(e); return e.defaultPrevented};
      w.localStorage.setItem('planner.clickopens', 'quick'); await settle(); row.click(); await settle(); commit($('#q-due'), '2030-11-21'); $('#q-due').blur(); await saved();
      const calm = !leave(); mid('Nov 25, 2030'); const asked = leave(); await saved();
      ok(calm && asked && (await task()).due === '2030-11-25', 'reloading with a date half changed in its box asks first and saves it; with nothing changed it doesn\'t ask');
      $('#q-due').focus(); await theirs(ts => {ts.find(t => t.id === other).name = 'While in quick edit'}); await check();
      const held = nameOf(other) === 'Edited by Alex'; $('#q-due').blur(); await settle();
      ok(held && nameOf(other) === 'While in quick edit', 'a newer version waits while a quick edit field has focus, and loads once it is left');
      $('#qe-x').click(); await settle(); if (was === null) w.localStorage.removeItem('planner.clickopens'); else w.localStorage.setItem('planner.clickopens', was);
      $(`#grid .lr[data-id="${tid}"]`).click(); await settle(); puts = 0}
    // A long Grid keeps the reader's place (#1018). The rows get heights and the page a scroll position, as jsdom lays nothing out.
    {const was = await (await fetch(url)).json(), P = w.HTMLElement.prototype, oh = Object.getOwnPropertyDescriptor(P, 'offsetHeight'), sy = Object.getOwnPropertyDescriptor(w, 'scrollY'), feat = was.data.items.find(i => i.type === 'feat').id;
      const task = i => ({id: 'lg' + i, type: 'task', parent: feat, name: 'Long ' + i, status: 'open'}), long = Array.from({length: 400}, (_, i) => task(i)), rest = was.data.items;
      const put = async items => {const sv = await (await fetch(url)).json(); await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({data: {...sv.data, items}, base_rev: sv.rev})}); await check()};
      const to = async y => {Object.defineProperty(w, 'scrollY', {value: y, configurable: true}); w.dispatchEvent(new w.Event('scroll')); await settle()}, went = () => w.scrolls.at(-1)?.[0]?.top;
      const st = w.scrollTo; w.scrollTo = o => {st(o); if (o?.top !== undefined) Object.defineProperty(w, 'scrollY', {value: o.top, configurable: true})};
      Object.defineProperty(P, 'offsetHeight', {configurable: true, get() {return this.tagName === 'TR' ? 36 : 0}});
      const T = w.HTMLTableSectionElement.prototype; T.getBoundingClientRect = () => ({top: -w.scrollY, bottom: 0, left: 0, right: 0, width: 0, height: 0});
      await put([...long, ...rest]); $('[data-view=grid]').click(); await settle(); await to(7200);
      ok($$('#gridv tbody tr').length < 100 && $('#gridv .gt').getAttribute('aria-rowcount') > 400, 'a long Grid draws only the rows near the window, and says how many there are');
      w.scrolls.length = 0; await put([...Array.from({length: 5}, (_, i) => task('new' + i)), ...long, ...rest]);
      ok(went() === 7200 + 5 * 36, 'rows another person adds above move the page with them, so the rows being read stay put: ' + went()); await to(went());
      $('[data-view=rel]').click(); await settle(); await to(0); w.scrolls.length = 0; $('[data-view=grid]').click(); await settle();
      ok(went() === 7200 + 5 * 36, 'back from another view, the Grid is where it was left: ' + went());
      await to(0); await put(rest); Object.defineProperty(P, 'offsetHeight', oh); delete T.getBoundingClientRect; Object.defineProperty(w, 'scrollY', sy); w.scrollTo = st; $('[data-view=map]').click(); await settle()}
    // Every tab opens where it was left on this visit, down and sideways, and at its top the first time.
    {const st = w.scrollTo, sy = Object.getOwnPropertyDescriptor(w, 'scrollY'), at = y => Object.defineProperty(w, 'scrollY', {value: y, configurable: true}), box = () => $('#kanv .kn-scroll');
      const to = async y => {at(y); w.dispatchEvent(new w.Event('scroll')); await settle()}, go = async t => {$(`#tab-${t}`).click(); await settle()}, across = (e, x) => {e.scrollLeft = x; e.dispatchEvent(new w.Event('scroll'))};
      w.scrollTo = o => {if (o?.top !== undefined) at(o.top)};
      await to(900); await go('board'); across(box(), 240); await to(300);
      await go('map'); const map = w.scrollY; await go('board');
      ok(map === 900 && w.scrollY === 300 && box().scrollLeft === 240, `the Board and the Map come back to where each was left: ${[map, w.scrollY, box().scrollLeft]}`);
      // Back: the browser scrolls for the page it goes to while this one still shows.
      w.dispatchEvent(new w.PopStateEvent('popstate')); await to(50); await go('map'); await go('board');
      ok(w.scrollY === 300, 'a scroll the browser makes on Back is not taken for the place of the page being left: ' + w.scrollY);
      await go('report'); const desk = () => $('#rpt .rpt-stage'); desk().scrollTop = 120; desk().dispatchEvent(new w.Event('scroll')); await go('map'); await go('report');
      ok(desk().scrollTop === 120, 'the report, which scrolls in its own box, comes back to where it was left: ' + desk().scrollTop);
      await go('map'); $(`#grid .lr[data-id="${tid}"]`).click(); await saved(); puts = 0; // the report closed the open item
      await to(0); await to(0); w.scrollTo = st; if (sy) Object.defineProperty(w, 'scrollY', sy); else delete w.scrollY}
    // An external following an item that is gone (#621): its map row and Grid status say Broken link, not its status.
    {const follow = async xref => {const sv = await (await fetch(url)).json(), x = sv.data.items.find(i => i.type === 'ext' && i.name === 'Schema registry access granted');
        if (xref) x.xref = xref; else delete x.xref;
        await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({data: sv.data, base_rev: sv.rev})}); await check(); return x.id};
      const xid = await follow({plan: 'gone-plan', item: 'gone-item'}), row = () => $(`#grid .lr[data-id="${xid}"]`);
      const mapSays = row()?.querySelector('.xbrk')?.textContent === 'Broken link' && !row().textContent.includes('Not delivered') && /: Broken link/.test($(`#grid .xk[data-id="${xid}"]`)?.dataset.tip)
          && /: Broken link/.test(row().getAttribute('aria-label')) && row().querySelector('[role=img]').getAttribute('aria-label') === 'Broken link';
      // The view is saved with the plan, so on a slow machine the switch to the Grid is itself a save: it isn't counted.
      const none = puts === 0;
      $('[data-view=grid]').click(); await settle();
      const gridSays = [...$$('#gridv tr')].find(r => r.textContent.includes('Schema registry access granted'))?.querySelector('td[data-k=status] .xbrk')?.textContent === 'Broken link';
      $('[data-view=map]').click(); await saved(); puts = 0; await follow(null);
      ok(mapSays && gridSays && !row()?.querySelector('.xbrk') && none && puts === 0, `an external whose followed item is gone shows Broken link on its map row, marker and Grid status, and the mark goes once it stops following (#621): map ${mapSays}, grid ${gridSays}`)}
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
    ok(say.test($('#toast')?.textContent), 'a check for others\' changes that fails says why');
    await until(() => !$('#toast'), 'the toast to go', undefined, 4200); await check();
    ok(!$('#toast'), 'and says it only once');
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
    key('Escape'); await settle(); $('#app-set').click(); await settle(); $('#ap-tags').click(); await settle();
    const named = b => b.getAttribute('aria-labelledby').split(' ').map(i => d.getElementById(i).textContent).join(' '), l0 = isOn($('#ap-lines'));
    if (l0) {$('#ap-lines').click(); await settle()}
    ok($('#ap-tags').disabled && named($('#ap-tags')) === 'Link tags Show type and lag', 'Link tags is off limits while Dependency lines is off, and is read without its key (#687)');
    if (l0) {$('#ap-lines').click(); await settle()}}
  // The sidebar as a drawer: focus goes in, Esc closes it and hands focus back (#687).
  {$('#ap-x').click(); await until(() => $('#rail-tg'), 'the plan to show again');
    $('#rail-tg').focus(); $('#rail-tg').click(); await settle();
    const rail = $('#rail'), all = () => [...rail.querySelectorAll('button:not(:disabled),input,a[href],summary,[tabindex="0"]')];
    ok($('#rail-tg').getAttribute('aria-expanded') === 'true' && d.activeElement === $('#new-plan'), 'opening the drawer says so and moves focus into it');
    all().at(-1).focus(); all().at(-1).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Tab', bubbles: true, cancelable: true}));
    ok(d.activeElement === all()[0], 'Tab stays in the open drawer');
    d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    ok(!$('#app').classList.contains('railopen') && d.activeElement === $('#rail-tg') && $('#rail-tg').getAttribute('aria-expanded') === 'false', 'Esc closes it and focus goes back to its button');
    $('#rail-tg').click(); await settle(); $('#rail-srch').focus(); $('#rail-srch').click(); await until(() => $('#qf'), 'search from the drawer'); await settle();
    const gone = !$('#app').classList.contains('railopen'); $('#qf .qf-q').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle(); await settle();
    ok(gone && !$('#qf') && ['rail-tg', 'rail-srch'].includes(d.activeElement.id), `Search in the drawer closes the drawer, and Esc keeps the focus on the page (${d.activeElement.id})`);
    $('#app-set').click(); await settle()}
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
    ok(!$('#apd') && $('#views') && w.location.hash === planAt(), 'Back leaves Settings for the plan, at the plan\'s own address');
    w.location.hash = '#settings/plans'; await until(() => $('#apd'), 'a #settings/plans link to open Settings');
    ok(d.activeElement === $('#ap-h-plans'), 'a link to #settings/plans opens Settings at that section');
    $('#ap-plan').click(); await until(() => !$('#apd') && isOpen(), 'General > Plan settings > Open to show Plan settings');
    ok($('#dr #c-ids') && w.location.hash === planAt(), 'Plan settings > Open leaves Settings for Plan settings in the side panel');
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
    ok($('#ap-lock') && !$('#ap-adm') && d.activeElement === $('#ap-lock') && d.getElementById($('#ap-lock').getAttribute('aria-describedby')).textContent === 'Unlocked', 'the right token unlocks, with focus on Lock, which reads Unlocked');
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
    pane('server').querySelector('[data-ik=base_url]').value = 'https://127.0.0.1:9/?x=1'; card().querySelector('[data-ia=save]').click();
    await until(() => pane('server').querySelector('[data-ik=base_url]').getAttribute('aria-invalid') === 'true', 'the refused address');
    {const f = pane('server').querySelector('[data-ik=base_url]'); await settle();
      ok(d.activeElement === f && /can't have a \? part/.test(d.getElementById(f.getAttribute('aria-describedby')).textContent) && /Check the marked field/.test(card().querySelector('[role=status]').textContent), 'a refused Save marks its field, says why beside it and moves there')}
    pane('server').querySelector('[data-ik=base_url]').value = 'https://127.0.0.1:9'; pane('server').querySelector('[data-ik=token]').value = 'tok-123';
    card().querySelector('[data-ia=save]').click();
    await until(() => chip() === 'Nothing allowed yet' && /token is saved/.test(card().textContent), 'the card to say that no project is allowed and that the token is saved');
    ok(!isOn(card().querySelector('[data-ik=can_write]')) && !card().querySelector('.chip.ok') && /token is saved/.test(card().textContent) && pane('server').querySelector('[data-ik=token]').value === '' && !d.body.innerHTML.includes('tok-123'), 'saving turns Jira on, read only; the token is kept on the server and never shown again');
    ok(!card().querySelector('[data-ia=test]').disabled, 'unlocked, an on Jira offers Test connection');
    $('#ap-lock').click(); await settle();
    ok(card().querySelector('[data-ia=test]').disabled && card().querySelector('[data-ia=save]').disabled, 'locked, Test connection is off like Save (#668)');
    await submit('smoke-admin-token');
    await flip(false);
    ok(chip() === 'Off' && !card().querySelector('[data-ik]'), 'switching Jira off hides its settings');
    await flip(true);
    ok(chip() === 'Nothing allowed yet' && !pane('server').hidden && pane('server').querySelector('[data-ik=base_url]').value === 'https://127.0.0.1:9' && /token is saved/.test(card().textContent), 'switching it back on shows the saved settings again');
    {const f = card().querySelector('[data-ik=allow]'); f.value = 'TYPED'; f.dispatchEvent(new w.Event('input', {bubbles: true}))}
    {const cw = card().querySelector('[data-ik=can_write]'); cw.click(); await settle();
      ok(!card().querySelector('[data-ik=can_create]').disabled, 'allowing writing enables creating issues');
      card().querySelector('[data-ik=can_create]').click(); cw.click(); await settle();
      ok(card().querySelector('[data-ik=can_create]').disabled && !isOn(card().querySelector('[data-ik=can_create]')), 'turning writing off also turns creating off')}
    {const gh = () => $('#ap-intb [data-int=github]'), gp = k => gh().querySelector(`[data-pane=${k}]`), gl = $('#ap-intb [data-int=gitlab]');
      ok(gh() && gl && !gh().querySelector('[data-ik]') && !gl.querySelector('[data-ik]'), 'GitHub and GitLab get their own cards, folded while off');
      const s = gh().querySelector('[data-ion]'); s.focus(); s.click(); await settle();
      ok(gh().querySelector('.chip').textContent === 'Not saved yet' && /Fill in the settings below/.test(gh().textContent), 'GitHub switched on for the first time is not on until Save, like Jira');
      ok(!gp('cloud').hidden && gp('cloud').querySelector('input[readonly]').value === 'https://api.github.com' && !gp('cloud').querySelector('[data-ik=base_url]') && !gp('cloud').querySelector('[data-ik=email]') && gp('cloud').querySelector('[data-ik=token]'), 'GitHub.com shows its fixed API address read only, and a token');
      ok(card().querySelector('[data-ik=allow]').value === 'TYPED', 'switching GitHub on redraws only its card: Jira keeps what was typed');
      w.location.hash = '#settings/gen'; await settle(); w.location.hash = '#settings/int'; await settle();
      ok(card().querySelector('[data-ik=allow]').value === 'TYPED' && card().hasAttribute('data-dirty'), 'moving between sections keeps what was typed in a card and its unsaved mark');
      gh().querySelector('[data-idep=server]').click(); await settle();
      ok(gp('cloud').hidden && gp('server').querySelector('[data-ik=base_url]').placeholder === 'https://github.example.mil/api/v3' && gp('server').querySelector('[data-ik=ca_file]') && [...gh().querySelectorAll('[data-idep]')].map(b => b.textContent).join('|') === 'GitHub.com|Enterprise Server', 'the Enterprise Server tab swaps in its own address and the certificate options');
      gh().querySelector('[data-ion]').click(); await settle();
      ok(!gh().querySelector('[data-ik]'), 'switching GitHub off folds it again')}
    {const gl = () => $('#ap-intb [data-int=gitlab]'); gl().querySelector('[data-ion]').click(); await settle();
      ok(gl().querySelector('[data-ihook-url]').value.endsWith('/api/integrations/gitlab/hook') && gl().querySelector('[data-ik=hook_token]') && /schedule above stays the default/.test(gl().textContent) && !$('#ap-intb [data-int=github] [data-ihook-url]'), 'the GitLab card shows its webhook address, a token field and that polling stays the default');
      ok(/Sprints for the Calendar/.test(gl().textContent) && /as iterations/.test(gl().textContent), 'GitLab\'s card offers each team\'s iteration group for Calendar sprints (#539)');
      gl().querySelector('[data-ion]').click(); await settle()}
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
      ok(sec('det') && !sec('det').open && sec('det').contains($('#f-key')) && sec('det').contains($('#f-prio')) && sec('step').contains($('#f-step')) && sec('notes').contains($('#f-notes')), 'ticket key, priority, step field and notes sit in collapsed sections');
      // Dates in the page's current month, so the calendar shows today beside them whatever day the test runs.
      {const due = () => $('#f-due'), cal = () => due().parentElement.querySelector('[aria-label^="Choose date"]');
        const p2 = n => String(n).padStart(2, '0');
        const now = new w.Date(), y = now.getFullYear(), m = now.getMonth() + 1, ym = `${y}-${p2(m)}`;
        // The day after the 28th, then the same day a month on (kept inside a shorter month).
        const d1 = new w.Date(y, m - 1, 29), nx = new w.Date(d1.getFullYear(), d1.getMonth() + 1, 1), last = new w.Date(nx.getFullYear(), nx.getMonth() + 1, 0).getDate();
        const want = `${nx.getFullYear()}-${p2(nx.getMonth() + 1)}-${p2(Math.min(d1.getDate(), last))}`;
        typeTo(due(), `${m}/24/${y}`); await settle(); commit(due(), due().value); await settle();
        ok(due().value === boxTxt(ym + '-24'), `a date typed as ${m}/24/${y} is taken and shown as the app writes it, with its year: ${due().value} (#955)`);
        commit(due(), due().value); await settle(); ok(due().value === boxTxt(ym + '-24') && due().getAttribute('aria-invalid') !== 'true', 'the text the box shows is a date it takes');
        // Taking the 4 out of "Jan 24, 2026" makes Jan 2, a whole date, on the way to another day.
        {const mid = boxTxt(ym + '-24').replace('24,', '2,'), i = due(); i.focus(); Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(i, mid); i.setSelectionRange(5, 5); i.dispatchEvent(new w.Event('input', {bubbles: true})); await saved();
          const kept = (await mplan()).data.items.filter(x => x.name === $('#f-name').value); ok(kept.some(x => x.due === ym + '-24') && !kept.some(x => x.due === ym + '-02'), 'a day half changed in the shown text is not saved until the field is left'); commit(i, `${m}/24/${y}`); await settle()}
        commit(due(), 'next tuesday-ish'); await settle();
        ok(due().value === 'next tuesday-ish' && due().getAttribute('aria-invalid') === 'true' && $('#f-due-err')?.textContent === 'Not a date. Type one such as Mar 31, 2027, 3/31/2027 or 2027-03-31.',
          'a typed text that is not a date is refused: it stays, marked, with a message saying how to write a date (#613)');
        // Typed a key at a time, 2027-02-3 reads as Feb 3 on the way to 2027-02-31 (#578).
        typeTo(due(), '2027-02-3'); await settle(); typeTo(due(), '2027-02-31'); await settle(); commit(due(), due().value); await saved();
        const mine = (await mplan()).data.items.filter(i => i.name === $('#f-name').value);
        ok(due().value === '2027-02-31' && due().getAttribute('aria-invalid') === 'true' && due().getAttribute('aria-describedby') === 'f-due-err'
          && $('#f-due-err')?.textContent === 'There\'s no February 31, 2027: February 2027 has 28 days.' && mine.some(i => i.due === ym + '-24') && !mine.some(i => i.due === '2027-02-03'),
        'a day that does not exist (2027-02-31) is refused: the typed text stays, marked, a message under it says February 2027 has 28 days, and the date stays as it was (#578)');
        commit(due(), `${y}-13-45`); await settle();
        ok(due().getAttribute('aria-invalid') === 'true' && $('#f-due-err')?.textContent === 'There\'s no month 13: months run from 1 to 12.', 'month 13 is refused the same way');
        commit(due(), 'jan 1'); await settle();
        ok(due().value === (m === 1 && now.getDate() === 1 ? `Jan 1, ${y}` : `Jan 1, ${y + 1}`), 'a date typed without a year is the next time that day comes');
        commit(due(), `${m}/24/${y}`); await settle();
        cal().click(); await until(() => d.activeElement?.closest?.('.dcal'), 'focus in the date calendar');
        ok($('.dcal [role=grid]') && $('.dcal td[aria-selected=true]')?.dataset.date === ym + '-24' && d.activeElement === $(`.dcal td[data-date="${ym}-24"]`) && $('.dcal td.tdy')?.getAttribute('aria-current') === 'date'
          && $$('.dcal th').map(t => t.textContent).join() === 'Mo,Tu,We,Th,Fr,Sa,Su', 'the calendar opens on the date, focused, weeks starting Monday, today marked');
        $(`.dcal td[data-date="${ym}-28"]`).click(); await until(() => !$('.dcal') && d.activeElement === due(), 'the calendar to close with focus on the date field');
        ok(due().value === boxTxt(ym + '-28') && !$('.dcal') && d.activeElement === due(), 'clicking a day picks it, closes the calendar and returns to the field');
        cal().click(); await until(() => d.activeElement?.closest?.('.dcal'), 'focus in the date calendar'); key('ArrowRight'); await settle(); key('PageDown'); await settle(); key('Enter'); await until(() => !$('.dcal'), 'the calendar to close');
        ok(due().value === boxTxt(want), 'arrow keys and PageDown move through the calendar and Enter picks');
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
    $('#f-pick').click(); await settle(); key('Escape', {}, $('#f-q')); await settle();
    ok(d.activeElement === $('#f-pick') && !$('#f-q') && $('#dr.open'), 'Esc in the link search closes only the search (#677)');
    $('#f-labels').focus(); setv($('#f-labels'), 'half'); await settle(); key('Escape', {}, $('#f-labels')); await settle();
    ok($('#dr.open') && !$('#f-labels').value && !$$('#dr [data-rmlab=half]').length, 'Esc in the label box drops the typed label and keeps the editor open (#616)');
    setv($('#f-ckadd'), 'step'); await settle(); $('#dr [data-act=ck-add]').click(); await settle();
    {const s = $('#dr .ckl li input:not([type=checkbox])'); s.focus(); setv(s, ''); await settle(); s.blur(); await settle()}
    ok(!$('#dr .ckl li'), 'a checklist step emptied of its words goes (#616)');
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
      // The suggestions are drawn outside the panel: a press on one is still the panel's (#995).
      {const t = $('#f-labels'); t.focus(); t.click(); await settle(); const row = $('.sug-m [role=option]'), l = row?.textContent; if (row) pclick2(row); await settle();
        ok(l && open() && $('#dr').textContent.includes(l), `a press on a suggested label takes it and leaves the editor open (${l})`)}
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
    setv($('#f-name'), '   '); await settle();
    // The view stays where it was (#615); the new release is read by name in the Releases list, the sidebar having none (#1067).
    $('#tab-rel').click(); await settle();
    const relNames = () => $$('#relv .rr .rn-t b').map(e => e.textContent);
    ok($('#f-name').value === '' && relNames().includes('Untitled release'), 'a release name of three spaces is no name: the Releases list reads Untitled release (#614)');
    setv($('#f-name'), 'R9 Smoke'); await settle();
    ok(relNames().includes('R9 Smoke') && !relNames().includes('Untitled release'), 'typing the release name renames it in the Releases list');
    typeTo($('#dr #f-notes'), '**Ship** it'); await settle(); $('#dr #f-name').focus(); await settle();
    ok($('#dr [data-ltview=f-notes] strong')?.textContent === 'Ship', 'a release\'s notes show **bold** once you leave the field (#597)');
    {const b = $('#dr [data-act=del-rel]'); b.click(); await settle(); ok(b.textContent.startsWith('Click again'), 'Delete release asks for a second click'); b.click(); await settle();
      ok(!open() && $$('#relv .rr').length === 3, 'the second click deletes the release')}
    $('[data-view=map]').click(); await settle()}
  // History, Save version, Quick find, the shortcuts panel and Import (smoke.mjs 790-821, 852-857, 862-917)
  {    $('#hist-btn').click(); await settle();
    ok($('#hp #ver-btn') && $('#hist-btn').getAttribute('aria-pressed') === 'true', 'History opens with Save version at its top');
    ok(d.activeElement === $('#hp'), 'opening History moves focus into it (#623)');
    ok($('#hp').parentElement.getAttribute('role') === 'complementary' && $('#hp').parentElement.querySelector('[data-pw=hpw]'), 'open History and its width handle share one landmark');
    ok($('#hp.open #hpl .hc') && /Smoke test/.test($('#hpl').textContent), 'the change log lists who changed what');
    $('#ver-btn').click(); await settle();
    ok($('#vdl') && d.activeElement === $('#vdn'), 'Save version opens its dialog with the name field focused');
    $('.dlg-x').click(); await settle(); ok(!$('#vdl'), 'a dialog closes from the button in its corner (#677)');
    $('#ver-btn').click(); await settle();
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
    const S = (await api('plans/' + $('#plans .rli:is(.on,.cur)').dataset.plan)).data, ts = S.items.filter(i => i.type === 'task'), name = ts[ts.length - 1].name;
    const back = $('#hist-btn'); back.focus();
    key('k', {ctrlKey: true}); await settle();
    const dlg = () => $('#qf'), q = $('#qf .qf-q');
    ok(dlg() && dlg().getAttribute('role') === 'dialog' && dlg().getAttribute('aria-modal') === 'true' && d.activeElement === q, 'Ctrl+K opens the Quick find dialog with the search box focused');
    setv(q, name); await settle();
    const opts = $$('#qf-list [role=option]');
    ok(opts.length >= 1 && opts[0].querySelector('.qf-nm').textContent === name && opts[0].querySelector('mark') && q.getAttribute('aria-activedescendant') === opts[0].id, `typing a task name filters to it (${opts.length} match)`);
    key('Enter', {}, q); await settle();
    ok(!dlg() && isOpen() && $('#f-name')?.value === name, 'Enter opens the match in the editor');
    key('Escape'); await settle(); const shutEsc = !isOpen();
    key('k', {ctrlKey: true}); await settle(); setv($('#qf .qf-q'), name); await settle(); key('Enter', {}, $('#qf .qf-q')); await settle();
    ok(shutEsc && isOpen() && $('#f-name')?.value === name, 'after Esc closes the editor, going to the same item again reopens it');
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
    ok(['General', 'Go to', 'Items', 'Map', 'Grid', 'Calendar', 'Scrum poker'].every(g => $$('#qf-keys .qf-kh').some(h => h.textContent === g)), 'the shortcuts sheet lists its groups, Scrum poker included');
    ok($$('#qf-keys dt').some(t => t.textContent === 'Page Down / Page Up'), 'the shortcuts sheet names Page Down / Page Up');
    const kt = [...$$('#qf-keys dt'), $('#srch-box')].map(t => t.textContent).join('|');
    ok($$('#qf-keys dt').some(t => t.textContent === 'Ctrl + K') && $('#srch-box kbd').textContent === 'Ctrl+K' && !/⌘|Cmd|Ctrl\//.test(kt), 'off a Mac, shortcut labels say Ctrl, never Ctrl/⌘ or Cmd');
    // #996: the sheet's search, by words, a group's name or a key
    {const rows = () => $$('#qf-keys dt').length, all = rows(), find = async q => {setv($('#qf-kq'), q); await settle(); return rows()};
      ok(d.activeElement === $('#qf-kq') && await find('fill down') === 1 && await find('scrum poker') > 3 && await find('zzq') === 0 && /No shortcut matches/.test($('#qf-keys').textContent) && await find('ctrl+z') === 2 && await find('ctrl z') === 2 && await find('') === all, 'the shortcuts sheet has a search box, with focus as it opens')}
    {const q = $('#qf-kq'); key('?', {shiftKey: true}, q); await settle(); const kept = !!ks(); $('#qf-kg').focus(); key('?', {shiftKey: true}); await settle();
      ok(kept && !ks(), '? in the sheet\'s search box is typed, and elsewhere in the sheet closes it')}
    {const was = $('[role=tab][id^=tab-][aria-selected=true]').id; back.focus(); key('g'); key('g', {repeat: true}); key('g', {repeat: true}); await settle();
      ok($('[role=tab][id^=tab-][aria-selected=true]').id === was, `a held G goes nowhere (${was})`)}
    key('g'); await settle();
    ok(tab('grid'), 'G then G goes to the Grid');
    back.focus(); key('п', {code: 'KeyG'}); key('ь', {code: 'KeyM'}); await settle(); const ru = tab('map');
    back.focus(); key('п', {code: 'KeyG'}); key('п', {code: 'KeyG'}); await settle();
    ok(ru && tab('grid'), 'on a Russian layout the same keys work (#996)');
    // #1066: the plan's own pages sit in the tab row, so each has a G shortcut as the views do
    back.focus(); key('g'); key('d'); await settle(); const gd = !!$('#decs') && tab('decisions');
    back.focus(); key('g'); key('h'); await settle(); const gh = !!$('#rm') && tab('roadmap');
    back.focus(); key('g'); key('g'); await settle();
    ok(gd && gh && tab('grid') && !$('#rm'), 'G then D goes to the Decision log, G then H to the High-level roadmap, and G then G back to the Grid');
    $('#ttl').focus(); key('g'); key('m'); key('?', {shiftKey: true}); await settle();
    ok(tab('grid') && !ks(), 'keys typed in a field do nothing');
    back.focus(); key('k', {ctrlKey: true}); await settle();
    setv($('#qf .qf-q'), 'go to dependency map'); await settle();
    ok(dlg() && $('#qf-list [role=option] .qf-nm')?.textContent === 'Go to Dependency map' && $('#qf-list [role=option] kbd')?.textContent === 'G M', 'Ctrl+K opens the palette, which finds actions by name with their keys');
    key('Enter', {}, $('#qf .qf-q')); await settle();
    ok(!dlg() && tab('map'), 'Enter on an action runs it');
    // #242: the visible search box, notes, filters, plans and Find on map
    $('#srch-box').click(); await settle();
    ok(dlg() && d.activeElement === $('#qf .qf-q') && $('#qf-g-rc, #qf-list [data-g^=cmd]'), 'the app bar\'s search box opens search, with recent picks or actions while it is empty');
    const noted = S.items.find(i => i.type === 'task' && /\w{6,}/.test(i.notes || '')), nw = noted && (noted.notes.match(/\w{6,}/g) || []).find(x => !noted.name.toLowerCase().includes(x.toLowerCase()));
    if (nw) {setv($('#qf .qf-q'), nw); await settle();
      ok($$('#qf-list [role=option] .qf-sn mark').some(m => m.textContent.toLowerCase() === nw.toLowerCase()), 'a word only in an item\'s notes finds it, with a notes snippet')}
    setv($('#qf .qf-q'), 'ing'); await settle(); const qfg = () => [...new Set($$('#qf-list [data-g]').map(g => g.dataset.g.split('-')[0]).filter(g => g === 'tp' || g === 'cmd'))].join();
    // #993: the box names the marked row to a screen reader after every key, and a group's rows past the first 8 stay a key away.
    const mark = () => {const o = $('#qf-list [role=option][aria-selected=true]'); return o && $('#qf .qf-q').getAttribute('aria-activedescendant') === o.id && $$('#qf-list [aria-selected=true]').length === 1 ? o.closest('[data-g]').dataset.g.split('-')[0] : 'none'}, marks = [mark()];
    for (const k of ['PageDown', 'ArrowUp', 'PageUp', 'ArrowDown']) {key(k, {}, $('#qf .qf-q')); await settle(); marks.push(mark())}
    ok(marks[0] === 'tp' && marks[1] === 'cmd' && !marks.includes('none'), `Page Down goes to the next group, and the search box always names the marked row (${marks})`);
    const itemsFirst = qfg(); setv($('#qf .qf-q'), '>sett'); await settle();
    ok(itemsFirst === 'tp,cmd' && qfg() === 'cmd', 'Quick find lists plan items above actions, unless the search starts with >');
    setv($('#qf .qf-q'), 'type:task'); await settle();
    const nt = +($('#qf-g-tp')?.textContent.split('· ')[1]);
    ok($('.qf-chip.on')?.textContent === 'type:task' && nt > 8 && $$('[data-g=tp] .qf-ic .dot').length === 8 && $('[data-g=tp] .qf-more'), `type:task shows as a chip and finds the plan's ${nt} tasks, 8 at a time with Show all`);
    // #993: after Show all the mark is on the first new row of that group, not back at the top of the list.
    {const q = () => $('#qf .qf-q'), on = () => $('#qf-list [aria-selected=true]'); setv(q(), 't'); await settle();
      const g = () => [...$$('#qf-list [data-g]')].filter(g => g.querySelector('.qf-more')).at(-1), id = g().dataset.g, first = $('#qf-list [data-g]').dataset.g;
      for (let i = 0; i < 80 && on() !== g().querySelector('.qf-more'); i++) {key('ArrowDown', {}, q()); await settle()}
      key('Enter', {}, q()); await settle(); const rows = [...$$(`#qf-list [data-g="${id}"] [role=option]`)];
      ok(id !== first && rows.length > 8 && rows.indexOf(on()) === 8 && q().getAttribute('aria-activedescendant') === on().id, `Show all marks the first row it adds (${id}, ${rows.indexOf(on())} of ${rows.length})`)}
    setv($('#qf .qf-q'), 'owner:'); await settle();
    ok($('#qf-g-sg') && $$('#qf-list [role=option]').some(o => /^owner:/.test(o.textContent)), 'typing owner: suggests owners');
    setv($('#qf .qf-q'), 'zq '.repeat(11)); await settle();
    ok(/at most 200 characters and 10 words/.test($('[data-g=op]')?.textContent || ''), 'a search past 10 words says so instead of asking the server');
    // #685: a search past 200 characters, a bad date and a day that doesn't exist say why, not show the start screen
    const qe = () => [$('[data-g=qe] .qf-none')?.textContent || '', $$('#qf-list [role=group]').length, !!$('#qf-g-rc, #qf-g-rq, #qf-list [data-g^=cmd]')];
    setv($('#qf .qf-q'), 'connector framework '.repeat(11)); await settle();
    ok(qe()[0] === 'A search can be at most 200 characters and 10 words' && qe()[1] === 1 && !qe()[2], 'a search past 200 characters says so, not the start screen');
    setv($('#qf .qf-q'), 'due<banana'); await settle();
    ok(qe()[0] === 'Not understood: due<banana. Dates are YYYY-MM-DD; sp takes a number.' && qe()[1] === 1 && !qe()[2], 'a bad date in search says why, as the Filter does');
    setv($('#qf .qf-q'), 'due<2027-13-45'); await settle();
    ok(qe()[0] === 'Not understood: due<2027-13-45. Dates are YYYY-MM-DD; sp takes a number.' && !$('#qf-g-tp'), 'a day that doesn\'t exist is refused, not matched');
    setv($('#qf .qf-q'), $('#ttl').value); await until(() => $('#qf-g-pl'), 'the Plans group');
    ok(/Plans · \d/.test($('#qf-g-pl').textContent), 'search finds plans by name, from the server');
    setv($('#qf .qf-q'), 'type:task'); await settle();
    // #994: an item's actions are a second step, its values a third; Backspace on an empty box goes back, and a pick is one Undo step.
    {const me = ts.find(i => i.name !== 'New task' && ts.filter(x => x.name.includes(i.name)).length === 1), name = me.name, box = () => $('#qf .qf-q'), row = t => $$('#qf-list [role=option]').find(o => o.querySelector('.qf-nm').textContent === t), head = () => $('.qf-step-n')?.textContent ?? '', task = async id => (await saved(), (await api('plans/' + w.localStorage.getItem('planner.last'))).data.items.find(i => i.id === id));
      setv(box(), name); await settle(); key('k', {ctrlKey: true}, box()); await settle();
      const l2 = head(), names = $$('#qf-list .qf-nm').map(e => e.textContent), other = me.status === 'doing' ? ['Done', 'done'] : ['In progress', 'doing'];
      ok(l2.startsWith('Actions for') && l2.endsWith(name) && ['Open', 'Change status…', 'Change owner…', 'Move to sprint…', 'Add a link…'].every(x => names.includes(x)) && names.some(x => x.startsWith('Delete ')), `Ctrl+K on a found item lists what you can do with it (${names})`);
      row('Change status…').click(); await settle();
      const l3 = head(); key('Backspace', {}, box()); await settle(); const up = head(); key('Backspace', {}, box()); await settle();
      ok(l3.startsWith('Status of') && up === l2 && !head() && $('.qf-chips') && d.activeElement === box(), 'Backspace on an empty box goes back a step at a time, to the search');
      setv(box(), name); await settle(); $('#qf-acts').click(); await settle(); row('Change status…').click(); await settle(); setv(box(), other[0]); await settle(); key('Enter', {}, box()); await settle();
      const say = $('#toast')?.textContent ?? '', got = (await task(me.id)).status;
      ok(!dlg() && got === other[1] && say.includes(other[0]), `picking a status there sets it and says so (${got}: ${say})`);
      $('#undo').click(); await settle(); ok((await task(me.id)).status === me.status, 'and Undo puts it back');
      $('#toast-act').click(); await settle(); ok((await task(me.id)).status === me.status && /^That is already undone: /.test($('#toast').textContent), 'the message\'s own Undo then takes nothing else back, and says so (#1006): ' + $('#toast').textContent);
      // Two edits in a row: the first one's Undo leaves both, says which stays, and the page's Undo still takes them back.
      {const to = async l => {$('#srch-box').click(); await settle(); setv(box(), name); await settle(); $('#qf-acts').click(); await settle(); row('Change status…').click(); await settle(); setv(box(), l); await settle(); key('Enter', {}, box()); await settle(); return $('#toast')}, two = ['Done', 'done'].includes(other[0]) ? 'In progress' : 'Done', a = await to(other[0]); await to(two); const mid = (await task(me.id)).status;
        a.querySelector('.toast-act').click(); await settle(); const say = $('#toast').textContent, end = (await task(me.id)).status;
        $('#undo').click(); await settle(); $('#undo').click(); await settle();
        ok(end === mid && say.startsWith('You changed something else since, so this stays: ') && say.includes(other[0]) && /Ctrl\+Z still undoes both/.test(say) && (await task(me.id)).status === me.status, 'an Undo with a newer edit after it leaves both, says what stays, and Undo still steps back through them (#1055): ' + say)}
      // Typing to reach a step: a second Enter takes the value it has now, a held one takes nothing, and a new link waits for a choice.
      {const to = async w => {$('#srch-box').click(); await settle(); setv(box(), me.name); await settle(); key('k', {ctrlKey: true}, box()); await settle(); setv(box(), w); await settle(); key('Enter', {}, box()); await settle()}, now = async () => {const t = await task(me.id); return JSON.stringify([t.status, t.owner, t.sprint, t.deps])}, was = await now(), left = [];
        for (const w of ['owner', 'status', 'sprint', 'link']) {await to(w); key('Enter', {repeat: true}, box()); await settle(); const held = !!dlg(); key('Enter', {}, box()); await settle(); left.push([w, held, !!dlg(), await now() === was]); if (dlg()) {key('Escape', {}, box()); await settle()}}
        ok(left.every(([w, held, open, same]) => held && same && open === (w === 'link')), `typing to reach a step, a second Enter changes nothing, nor does a held one (${JSON.stringify(left)})`)}
      // The rows under Selected act on the item the heading names, however search was opened.
      {const [a, b] = ts.filter(t => $(`#grid .lr[data-id="${t.id}"]`)).slice(-2), pick = async t => {$(`#grid .lr[data-id="${t.id}"]`).click(); await settle()}, sel = () => $('#qf-g-cmd-sel')?.textContent ?? '', code = t => $(`#grid .lr[data-id="${t.id}"] .cd`)?.textContent ?? '';
        await pick(a); key('k', {ctrlKey: true}, d.body); await settle(); const one = sel(); key('Escape', {}, box()); await settle();
        await pick(b); $('#vw-btn').click(); await settle(); $('#vw-find').click(); await settle(); const two = sel();
        setv(box(), '>delete the selection'); await settle(); key('Enter', {}, box()); await until(() => $('#del-h'), 'the Delete question');
        ok(one.includes(a.name) && two.includes(b.name) && one !== two && $('#del-h').textContent.includes(two.match(/Selected: (\S+)/)[1] + '?'), `View > Find an item acts on the item selected now (${one}; ${two}; ${$('#del-h').textContent})`);
        $('#del-no').click(); await settle()}
      // Go to History and Plan settings from an open item panel, and from an item's page.
      {const go = async t => {$('#srch-box').click(); await settle(); setv(box(), '>' + t); await settle(); key('Enter', {}, box()); await settle(); await settle()}, id = me.id, seen = [];
        const open = async () => {$(`#grid .lr[data-id="${id}"]`).dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, ctrlKey: true})); await until(isOpen, 'the side panel')};
        await open(); await go('history'); seen.push(!!$('#hist-btn[aria-pressed=true]') && !$('#f-name'));
        await open(); await go('plan settings'); seen.push(!$('#f-name') && isOpen());
        for (const [t, there] of [['history', () => $('#hist-btn[aria-pressed=true]')], ['plan settings', () => isOpen() && !$('#f-name')], ['go to grid', () => $('#tab-grid[aria-selected=true]')]]) {
          $('#srch-box').click(); await settle(); setv(box(), me.name); await settle(); key('k', {ctrlKey: true}, box()); await settle(); row('Open its page').click(); await until(() => $('#itemp'), 'the item\'s page');
          await go(t); await until(() => !$('#itemp'), t + ' from the page'); seen.push(!!there())}
        await go('go to dependency map');
        ok(seen.every(Boolean), `Go to History and Plan settings take the place of an open item, in the panel or on its page (${seen})`);
        key('Escape', {}, d.body); await settle(); key('Escape', {}, d.body); await settle()}
      // Search over another layer, and a change made from it: the focus goes back where it was, or to the button of what closed meanwhile.
      {const lr = () => $(`#grid .lr[data-id="${me.id}"]`), at = () => d.activeElement === lr() ? 'row' : d.activeElement?.id || d.activeElement?.tagName, esc = async () => {key('Escape'); await settle(); await settle()}, find = async () => {key('k', {ctrlKey: true}); await settle()}, was = w.localStorage.getItem('planner.clickopens'), got = [];
        w.localStorage.setItem('planner.clickopens', 'quick'); lr().click(); await until(() => $('#qe'), 'quick edit'); await settle();
        await find(); await esc(); got.push(at()); await esc(); got.push(at());
        if (was === null) w.localStorage.removeItem('planner.clickopens'); else w.localStorage.setItem('planner.clickopens', was);
        $('#flt-btn').click(); await settle(); await find(); await esc(); got.push(at());
        lr().focus(); lr().dispatchEvent(new w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: 5, clientY: 5})); await until(() => $('#cm'), 'the menu'); await settle(); await find(); await esc(); got.push(at());
        d.activeElement.blur(); const bar = $(`#grid .b[data-id="${me.id}"]`); bar.dispatchEvent(new w.MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: 5, clientY: 5})); await until(() => $('#cm'), 'the menu'); await settle(); await esc(); got.push(at());
        ok(got.join() === 'q-name,row,flt-btn,row,row', `search over quick edit, the Filter and the right-click menu gives the focus back (${got})`);
        const change = async (step, v) => {await find(); setv(box(), name); await settle(); key('k', {ctrlKey: true}, box()); await settle(); row(step).click(); await settle(); setv(box(), v); await settle(); key('Enter', {}, box()); await settle(); await settle()};
        lr().focus(); await change('Change status…', other[0]); const st = at(); await change('Change owner…', 'Zoe'); const ow = at(), t = await task(me.id);
        $('#tab-backlog').click(); await settle(); const bk = () => $(`#bkv .bk-row[data-id="${me.id}"] .bk-name`); bk()?.focus(); await change('Move to sprint…', 'Sprint Z'); const sp = !!bk() && d.activeElement === bk();
        const pts = () => $(`#bkv .bk-row[data-id="${me.id}"] [aria-controls="bk-pt-${me.id}"]`); pts().focus(); await change('Move to sprint…', 'Sprint Y'); const pt = !!pts() && d.activeElement === pts();
        for (let i = 0; i < 4; i++) {$('#undo').click(); await settle()} $('#tab-map').click(); await settle();
        ok(st === 'row' && ow === 'row' && sp && pt && t.owner === 'Zoe' && t.status === other[1], `a change made from search leaves the focus where search was opened, a Backlog row that moved included (${st}, ${ow}, ${sp}, ${pt})`)}
      // The item goes while its actions, or the rows for the selected item, are up: nothing is marked, so Enter does nothing.
      {const count = async () => (await saved(), (await api('plans/' + w.localStorage.getItem('planner.last'))).data.items.length), marked = () => $('#qf-list [aria-selected=true]')?.textContent, seen = [];
        for (const step of [true, false]) {
          d.activeElement.blur(); key('n', {}, d.body); await settle(); await settle(); const n = await count(); d.activeElement.blur(); key('k', {ctrlKey: true}, d.body); await settle();
          if (step) {row('Change status…').click(); await settle()}
          $('#undo').click(); await settle(); const m = marked(), says = head(); key('Enter', {}, box()); await settle(); seen.push([m ?? '-', says, !!dlg(), await count() - n].join('/')); key('Escape', {}, box() ?? d.body); await settle(); key('Escape', {}, d.body); await settle()}
        ok(seen.join() === '-/This item was deleted/true/-1,-//true/-1', `an item deleted while search is on it: search says so and Enter adds nothing (${seen})`)}
      // Go to every settings section there is (commands.ts keeps their names).
      $('#srch-box').click(); await settle(); setv(box(), '>settings:'); await settle(); $('#qf-list [data-g=cmd-set] .qf-more')?.click(); await settle();
      const go = $$('#qf-list [data-g=cmd-set] .qf-nm').map(e => e.textContent.replace('Settings: ', ''));
      row('Settings: Integrations').click(); await settle(); await until(() => $('#apd'), 'Settings');
      ok(w.location.hash === '#settings/int' && go.join() === $$('#apd [data-api] .rln').map(e => e.textContent).join(), `search goes to every section Settings has (${go})`);
      $('#ap-x').click(); await until(() => !$('#apd'), 'the plan'); await settle(); $('#srch-box').click(); await settle(); setv(box(), 'type:task'); await settle()}
    // #275: the Gantt's own collapsed rows open for the current match when it shows, and as ‹ › step
    const gtogs = () => $$('#ganttv .tll [data-gtog]:not([data-gtog^="__"])'), hitAt = () => $('#hitbar').previousElementSibling.textContent.match(/\[data-id="([\w-]+)"\]\{outline:var\(--hit-ring-at\)/)[1];
    key('Escape', {}, $('#qf .qf-q')); await settle(); $('[data-view=gantt]').click(); await settle();
    for (const b of gtogs().filter(b => b.getAttribute('aria-expanded') === 'true' && b.closest('.tll.obj'))) b.click();
    await settle(); $('[data-view=map]').click(); await settle();
    $('#srch-box').click(); await settle(); setv($('#qf .qf-q'), 'type:task'); await settle();
    key('Enter', {ctrlKey: true}, $('#qf .qf-q')); await settle();
    $('[data-view=gantt]').click(); await settle();
    ok($(`#ganttv .tll[data-id="${hitAt()}"]`) && gtogs().some(b => b.getAttribute('aria-expanded') === 'false'), 'switching to the Gantt opens the collapsed row holding the current match, and only that');
    $('#hit-prev').click(); await settle();
    {const id = w.localStorage.getItem('planner.last'), P = (await api('plans/' + id)).data.items, gcol = JSON.parse(w.localStorage.getItem('planner.gcol.' + id) || '[]');
      const up = []; for (let x = P.find(i => i.id === hitAt()); x?.parent; x = P.find(i => i.id === x.parent)) up.push(x.parent);
      ok(up.length && !up.some(a => gcol.includes(a)), '‹ on the Gantt opens the rows holding the match it lands on')}
    for (let b; (b = gtogs().find(b => b.getAttribute('aria-expanded') === 'false'));) {b.click(); await settle()}
    $('[data-view=map]').click(); await settle();
    $('#srch-box').click(); await settle(); setv($('#qf .qf-q'), 'type:task'); await settle();
    key('Enter', {ctrlKey: true}, $('#qf .qf-q')); await settle();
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
    ok(rowIds() === 'nph,a,b,c' && await vwDis('#exp') && await vwDis('#col'), 'Priority rows: no objective or feature rows, every task under Not prioritised in outline order; Expand all and Collapse features are off');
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
    const gp = () => $$('#gridv tr.task td[data-k=prio]').map(td => td.textContent).join();
    ok(gp() === '1,3,2', 'the Grid has a Priority column');
    $('#gridv [data-sort=prio]').click(); await settle();
    ok(gp() === '1,2,3' && $$('#gridv td[data-k=name]').map(td => td.dataset.id).join() === 'a,c,b', 'clicking its header sorts the Grid by priority');
    $('#gridv [data-sort=prio]').click(); await settle(); $('#gridv [data-sort=prio]').click(); await settle();
    $('.tabs [data-view=map]').click(); await settle();
    ok(rowIds() === 'a,c,b,nph', 'the map keeps Priority rows after switching views');
    $('#rows-sw [data-rows=tree]').click(); await settle();
    {$('#grid .lr[data-id=f]').click(); await settle(); if (!isOpen()) {$('#grid .lr[data-id=f]').click(); await settle()}
      ok($('#f-colbtn').getAttribute('aria-label') === 'Colour: #0588f0', 'a feature\'s colour button shows its colour, an earlier palette\'s shown as today\'s');
      $('#f-colbtn').click(); await settle();
      ok($$('#f-colors [data-col]').length === 11 && $('#f-colors [data-col="#0588f0"]').getAttribute('aria-pressed') === 'true', 'the colour popover lists the palette and No color, the current one pressed');
      $('#f-colors [data-col="#3e9b4f"]').click(); await settle();
      ok(!$('#f-colors') && $('#f-colbtn').getAttribute('aria-label') === 'Colour: #3e9b4f', 'clicking a swatch sets the colour and closes the popover');
      $('#f-colbtn').click(); await settle(); typeTo($('#f-color'), '#12345'); await settle();
      ok($('#f-colbtn').getAttribute('aria-label') === 'Colour: #3e9b4f', 'a half-typed hex colour is not taken');
      typeTo($('#f-color'), '#AB34CD'); await settle();
      ok($('#f-colbtn').getAttribute('aria-label') === 'Colour: #ab34cd', 'a full hex colour typed in the popover is taken');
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
  ok(d.title.endsWith(' · Relyk Chains') && $('.brand h1').textContent === 'Relyk Chains', 'tab title and sidebar heading say Relyk Chains');
  {const got = [], click = w.HTMLAnchorElement.prototype.click, co = w.URL.createObjectURL;
    w.URL.createObjectURL = () => 'blob:smoke'; w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = function () {if (this.download) got.push(this.download); else click.call(this)};
    $('#app-set').click(); await settle();
    $('#ap-backup').click(); await settle(); $('#ap-x').click(); await settle();
    for (const m of ['json', 'csv']) {$('#export-btn').click(); await settle(); $(`#export [data-m=${m}]`).click(); await settle()}
    w.HTMLAnchorElement.prototype.click = click; w.URL.createObjectURL = co;
    ok(/^relyk-chains-backup-\d{4}-\d\d-\d\d\.json$/.test(got.find(n => n.includes('backup'))) && got.filter(n => /^relyk-chains-.+\.(json|csv)$/.test(n)).length === 3, 'backup and plan downloads are named relyk-chains-… (' + got.join(', ') + ')')}

  // Downloads through the sidebar's Export (#1073), read back from the Blob they make.
  const grab = async name => {const got = [], co = w.URL.createObjectURL, click = w.HTMLAnchorElement.prototype.click;
    w.URL.createObjectURL = b => {got.push(b); return 'blob:smoke'}; w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () {got.name = this.download};
    $('#export-btn').click(); await settle(); $(`#export [data-m=${name}]`).click(); await settle();
    w.URL.createObjectURL = co; w.HTMLAnchorElement.prototype.click = click;
    const text = await new Promise(r => {const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(got[0])});
    return {text, name: got.name}};
  const src = readFileSync(join(ROOT, 'web', 'test', 'classic', 'import.js'), 'utf8'), parseCSV = new Function(src.slice(src.indexOf('function parseCSV'), src.indexOf('const colIdx')) + 'return parseCSV')();
  {const live = async () => (await api('plans')).length, n0 = await live(), all = await (await fetch(origin + 'api/export')).text();
    $('#imp-file').click(); await settle(); const imp = $('#impf');
    Object.defineProperty(imp, 'files', {configurable: true, value: [Object.assign(new w.File([all], 'planner-backup-2026-01-01.json'), {text: async () => all})]});
    imp.dispatchEvent(new w.Event('change', {bubbles: true})); await settle();
    // A backup lists its plans and waits (#651); its plans are all here already, so each is flagged and unticked.
    const k = JSON.parse(all).plans.length, rows = $$('#impbk [data-bk]');
    ok(k > 0 && await live() === n0 && rows.length === k && rows.every(r => r.getAttribute('aria-checked') === 'false') && $$('#impbk .pk').every(r => /Already in your plans/.test(r.textContent)) && $('#impgo').disabled && new RegExp(`^A backup of .+ with ${k} plans?\\.`).test($('#impbk-say').textContent), 'a backup lists its plans and restores nothing yet; plans already here are flagged and unticked');
    for (const r of rows) {r.click(); await settle()}
    $('#impgo').click(); await saved();
    ok(await live() === n0 + k && !$('#impd') && $('#toast').textContent === `Restored ${k} plan${k === 1 ? '' : 's'} from the backup.`, `an old planner-backup-….json still imports once its plans are ticked (${k} plans restored)`)}
  // A backup with a plan that can't be read, and one with none (#651): the restore says what it left out.
  {const good = (await api('plans/' + w.localStorage.getItem('planner.last'))).data, live = async () => (await api('plans')).length, n0 = await live();
    const pickTxt = async (t, n) => {$('#imp-file').click(); await settle(); const imp = $('#impf'); Object.defineProperty(imp, 'files', {configurable: true, value: [Object.assign(new w.File([t], n), {text: async () => t})]}); imp.dispatchEvent(new w.Event('change', {bubbles: true})); await settle()};
    await pickTxt(JSON.stringify({plans: [{name: 'QA good', data: good}, {name: 'QA bad', data: {nope: 1}}]}), 'backup-mixed.json');
    ok($('#impbk [data-bk="0"]').getAttribute('aria-checked') === 'true' && $('#impbk [data-bk="1"]').disabled && /Can't be read/.test($('#impbk [data-bk="1"]').closest('.pk').textContent) && $('#impgo').textContent === 'Restore 1 plan', 'a plan that can\'t be read is listed, greyed out, and left out');
    $('#impgo').click(); await saved();
    ok(await live() === n0 + 1 && $('#toast').textContent === 'Restored 1 of 2 plans from the backup. "QA bad" could not be read.', 'the restore says how many came back and which couldn\'t be read: ' + $('#toast').textContent);
    await pickTxt('{"plans":[]}', 'backup-empty.json');
    ok($('#impd') && $('#impmsg').textContent === 'This backup holds no plans.' && await live() === n0 + 1, 'an empty backup says so and the dialog stays open');
    $('#impclose').click(); await settle()}

  // Jira: a Jira CSV export maps to the plan, the Jira download parses back, and importing it into the same plan adds nothing
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli:is(.on,.cur)').dataset.plan)).data}, jtxt = readFileSync(join(ROOT, 'tests', 'jira-export.csv'), 'utf8');
    const drop = async (txt, name) => {$('#imp-file').click(); await settle(); const imp = $('#impf'); Object.defineProperty(imp, 'files', {configurable: true, value: [Object.assign(new w.File([txt], name), {text: async () => txt})]}); imp.dispatchEvent(new w.Event('change', {bubbles: true})); await settle()};
    const toCur = () => pick($('#im-dest'), 'cur');
    // A file dropped on the drop zone (#514): one Import can't read is refused with a reason and no name shown.
    {$('#imp-file').click(); await settle(); const f = new w.File(['x'], 'photo.png'), ev = new w.Event('drop', {bubbles: true, cancelable: true});
      Object.defineProperty(ev, 'dataTransfer', {value: {files: [f], types: ['Files']}}); $('.dropz').dispatchEvent(ev); await settle();
      ok(/Can't import photo\.png/.test($('#impmsg').textContent) && !$('#impfn'), 'a dropped file of another type is refused and says why');
      $('#impclose').click(); await settle()}
    // A file that can't be read after one that could (#654): the first one's preview goes, so Import can't bring it in.
    {const pickFile = f => {const imp = $('#impf'); Object.defineProperty(imp, 'files', {configurable: true, value: [f]}); imp.dispatchEvent(new w.Event('change', {bubbles: true}))};
      const txt = 'Summary,Issue Type\nPlain task,Task\n', mkf = (t, n) => Object.assign(new w.File([t], n), {text: async () => t});
      $('#imp-file').click(); await settle(); pickFile(mkf(txt, 'plain.csv')); await settle();
      ok($('#impsum') && !$('#impgo').disabled, 'a readable file shows its preview');
      pickFile(mkf('Summary,Issue Type\n', 'empty.csv')); await settle();
      ok($('#impfn')?.textContent === 'empty.csv' && $('#impmsg').textContent === 'That file has no data rows.' && !$('#impsum') && $('#impgo').disabled, 'a file with no rows after it leaves no preview of the first, and Import is off');
      pickFile(mkf(txt, 'plain.csv')); await settle();
      const big = mkf('x', 'over20mb.csv'); Object.defineProperty(big, 'size', {value: 21e6}); pickFile(big); await settle();
      ok(/over20mb\.csv is larger than 20 MB/.test($('#impmsg').textContent) && !$('#impsum') && $('#impgo').disabled, 'a file over 20 MB is refused with a message in the dialog, and nothing is left to import');
      $('#impclose').click(); await settle()}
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
    ok(jd.name === 'relyk-chains-jira-export-jira.csv', 'Export > For Jira (CSV) saves ' + jd.name);
    await drop(jd.text, 'jira-again.csv'); await toCur();
    ok($('#impsum').textContent === 'Nothing to add, nothing to update.', 'importing the Jira download into the same plan matches every item: ' + $('#impsum').textContent);
    ok($('#impgo').disabled, 'and Import is off, with nothing to import');
    $('#impclose').click(); await settle();
    $('#app-set').click(); await settle(); $('#ap-sample').click(); await saved();
    const sp = await plan(), sd = await grab('jira'), srows = parseCSV(sd.text), sh = srows[0], lab = srows.filter(r => r.some((v, i) => sh[i] === 'Labels' && v === 'relyk-milestone')).length;
    ok(lab === sp.items.filter(i => i.type === 'ms').length && srows.some(r => /-- Relyk Chains --\n[^]*\(SS/.test(r[sh.indexOf('Description')])), 'milestones go out labelled and SS links as description text');
    await drop(sd.text, 'sample-jira.csv'); await toCur();
    ok($('#impsum').textContent === 'Nothing to add, nothing to update.', 'the sample plan round-trips through the Jira download without duplicates: ' + $('#impsum').textContent);
    $('#impclose').click(); await settle();
    ok(!$('#impd'), 'Cancel closes Import')}

  // Import into this plan (#239): a tasks-only file goes in the feature selected in the plan, or one picked, with no
  // objective or feature made up; a row's Goes under can be changed; one Undo takes the import back
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli:is(.on,.cur)').dataset.plan)).data};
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
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli:is(.on,.cur)').dataset.plan)).data};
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
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli:is(.on,.cur)').dataset.plan)).data};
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
    ok(!box('S-2') && on('S-3') === 'true' && on('S-1') === 'mixed' && /^Will add 1 feature, 2 tasks and 1 link\. 2 rows not selected\.$/.test($('#impsum').textContent), 'Only new unticks and hides the rows already in the plan: ' + $('#impsum').textContent);
    $('#impgo').click(); await saved();
    const p2 = await plan(), by = k => p2.items.find(i => i.key === k);
    ok(by('S-2').name === 'A one' && by('S-3').parent === by('S-1').id && by('S-3').deps[0]?.id === by('S-2').id && by('S-5') && p2.items.length === 6, 'importing only the new rows updates nothing, puts them under the features already there and keeps a new task\'s link to a task of the plan (#663)')}

  // Import, group 7 of the QA work order (#697): one block, so other branches' lines don't land between these.
  {const plan = async () => {await saved(); return (await api('plans/' + $('#plans .rli:is(.on,.cur)').dataset.plan)).data};
    const paste = async t => {$('#imp-file').click(); await settle(); $('#impx').value = t; $('#impparse').click(); await settle()};
    const back = $('#plans .rli:is(.on,.cur)').dataset.plan, again = f => readFileSync(join(ROOT, 'tests', 'imports', f), 'utf8');
    // Import opened with a mouse click keeps the feature selected on the map, and offers it for tasks with no feature (#663).
    {const PE = w.PointerEvent || w.MouseEvent, f = $('#grid .lr.feat'), at = {bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5};
      f.click(); await settle();
      const b = $('#imp-file'); b.dispatchEvent(new PE('pointerdown', at)); b.dispatchEvent(new PE('pointerup', at)); b.dispatchEvent(new w.MouseEvent('click', at)); await settle();
      $('#impx').value = 'Summary,Status\nLoose one,To Do\n'; $('#impparse').click(); await settle(); await pick($('#im-dest'), 'cur');
      ok(f.dataset.id && $('#im-feat')?.value === 'f:' + f.dataset.id, 'Import opened with the mouse still offers the feature selected on the map');
      $('#impclose').click(); await settle()}
    // A link that would make a loop with the plan's own links (#659): C waits on B waits on A, then a file says A waits on C.
    await paste('Summary,Issue key,Issue Type,Parent,Inward issue link (Blocks)\nLoop,L-1,Epic,,\nA,L-11,Story,L-1,\nB,L-21,Story,L-1,L-11\nC,L-22,Story,L-1,L-21\n'); await pick($('#im-dest'), 'cur'); $('#impgo').click(); await saved();
    await paste('Summary,Issue key,Issue Type,Parent,Inward issue link (Blocks)\nLoop,L-1,Epic,,\nA,L-11,Story,L-1,L-22\nC,L-22,Story,L-1,\n'); await pick($('#im-dest'), 'cur');
    ok(/^Nothing to add, nothing to update\./.test($('#impsum').textContent) && /1 link would make a loop and will be skipped: L-11 waits on L-22\./.test($('#impnote').textContent) && $('#impgo').disabled, 'a link that would make a loop with the plan\'s links is named as skipped, not added, and Import is off: ' + $('#impsum').textContent + ' ' + $('#impnote').textContent);
    // Importing again (#663), with the fixtures in tests/imports: the counts are of what changes, Only new keeps a new
    // task's link to a task of the plan, and a key twice in the file or on another kind of item is flagged.
    await paste(again('again-plan.csv')); $('#impgo').click(); await saved();
    await paste(again('again-plan.csv')); await pick($('#im-dest'), 'cur');
    ok($('#impsum').textContent === 'Nothing to add, nothing to update.' && $$('#imprev tbody tr[data-imk]').length === 7, 'the same file again adds and updates nothing, and lists only its own rows: ' + $('#impsum').textContent);
    await paste(again('again-v2.csv')); await pick($('#im-dest'), 'cur'); $('#imnew').click(); await settle();
    ok(/^Will add 1 task to .*Query API and 1 link\. No objectives or features created\. 7 rows not selected\.$/.test($('#impsum').textContent) && !$('#imprev .imw'), 'Only new keeps the new task\'s link to a task already in the plan: ' + $('#impsum').textContent);
    $('#impgo').click(); await saved();
    const p = await plan(), k = key => p.items.find(i => i.key === key);
    ok(k('UDM-23').deps[0]?.id === k('UDM-22').id && $('#toast').textContent === 'Imported into this plan: 1 added, 0 updated.', 'and the toast counts what changed: ' + $('#toast').textContent);
    await paste(again('again-edge.csv')); await pick($('#im-dest'), 'cur');
    ok(/Repeated key: not imported/.test($('#imprev tr.none')?.textContent) && /New: key in use \(task\)/.test($('#imprev').textContent) && /1 row repeats a ticket key/.test($('#impnote').textContent), 'a key twice in the file and a key on another kind of item are flagged: ' + $('#impnote').textContent);
    // Other tools' files (#660): a field is guessed from whole words, and a tool's file shows its own types and lists
    // as not imported only the columns that aren't read.
    await paste(again('jira-all-fields.csv'));
    ok($('#im-pi').value === '-1' && $('#im-pi').textContent === 'Not in file' && $('#im-feature').textContent === 'Custom field (Epic Link)', 'PI is not guessed from the letters inside "Epic Link": ' + $('#im-pi').textContent);
    await paste(again('azure-devops.csv'));
    const tys = $$('#imprev tbody tr[data-imk] .imty').map(c => c.textContent);
    ok(tys[0] === 'Objective · Epic' && tys[1] === 'Feature · Feature' && $('#ix-type').textContent === 'Epic' && $('#ix-sprint').textContent === 'Sprint 3' && /Not imported, no matching plan field: Area Path, Priority\.$/.test($('#impnote').textContent), 'an Azure DevOps file shows its own type words, no sprint named after the project, and only the unread columns as not imported: ' + $('#impnote').textContent);
    $('#impclose').click(); await settle();
    $(`#plans [data-plan="${back}"]`).click(); await settle();
    // The app's own downloads (#661): the CSV is recognised and comes back as the plan it was, and says what it doesn't
    // hold; the "For Jira" file never starts a description with an apostrophe.
    {const p0 = await plan(), n = (p, t) => p.items.filter(i => i.type === t).length, links = p => p.items.reduce((s, i) => s + i.deps.length, 0), cd = await grab('csv'), jd = await grab('jira');
      ok(parseCSV(cd.text)[0].includes('Ticket key') && !jd.text.includes('\'-- Relyk Chains --'), 'the CSV download has a Ticket key column, and no description in the Jira download starts with an apostrophe');
      await paste(cd.text);
      const want = ['obj', 'feat', 'task', 'ms', 'ext'].map(t => n(p0, t));
      ok(/export from Relyk Chains/.test($('#impmap .hint').textContent) && $('#impsum').textContent === `Found ${want[0]} objective${want[0] === 1 ? '' : 's'}, ${want[1]} feature${want[1] === 1 ? '' : 's'}, ${want[2]} task${want[2] === 1 ? '' : 's'}${want[3] ? `, ${want[3]} milestone${want[3] === 1 ? '' : 's'}` : ''}${want[4] ? `, ${want[4]} external${want[4] === 1 ? '' : 's'}` : ''}, ${links(p0)} link${links(p0) === 1 ? '' : 's'} and ${p0.releases.length} release${p0.releases.length === 1 ? '' : 's'}.` && /own CSV download, a report\. It does not hold the whole plan/.test($('#impnote').textContent), 'the CSV download imports back as the plan it was, and the notes say what it does not hold: ' + $('#impsum').textContent);
      $('#impclose').click(); await settle()}
    // A long file (#655): only the rows the list shows are drawn, every row still counts, and a row's list of parents
    // is made when it is opened.
    {const long = 'Summary,Issue key,Issue Type,Parent\nBig epic,BG-1,Epic,\nOther epic,BG-2,Epic,\n' + Array.from({length: 600}, (_, i) => `Story ${i},BG-${i + 3},Story,BG-1`).join('\n') + '\n';
      await paste(long);
      const drawn = $$('#imprev tbody tr[data-imk]').length;
      ok(drawn < 100 && $('#imcount').textContent === '602 of 602 rows selected.' && /^Found 1 objective, 2 features, 600 tasks/.test($('#impsum').textContent), `a 602-row file draws only the rows in view (${drawn}) and counts them all: ` + $('#impsum').textContent);
      ok($('#imprev').getAttribute('aria-rowcount') === '604' && $('#imprev tr[data-imk="r2"]').getAttribute('aria-rowindex') === '4', 'and the table gives its whole length, head included, and each row its place in it');
      const under = () => $('#imprev [aria-label="BG-3 Story 0 goes under"]');
      ok(under().textContent === 'BG-1 Big epic' && !$('.sel-m'), 'a row shows where it goes without its list of parents being made');
      await pick(under(), 'r:1');
      // The row is now under the other epic, 600 rows down and not drawn: Find brings it into view.
      typeTo($('#imq'), 'Story 0'); await settle();
      ok(under()?.textContent === 'BG-2 Other epic', 'and the list opens and works when asked: ' + under()?.textContent);
      typeTo($('#imq'), ''); await settle();
      $('#imnone').click(); await settle();
      ok($('#imcount').textContent === '0 of 602 rows selected.' && $('#impgo').disabled, 'Select none unticks the rows that are not drawn too');
      $('#impclose').click(); await settle()}
    // A workbook of several sheets (#662): the first with rows is read, and any other can be picked.
    {const bytes = readFileSync(join(ROOT, 'tests', 'imports', 'three-sheets.xlsx')), imp = $('#impf'); $('#imp-file').click(); await settle();
      const imp2 = $('#impf') ?? imp; Object.defineProperty(imp2, 'files', {configurable: true, value: [Object.assign(new w.File(['x'], 'three-sheets.xlsx'), {arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)})]}); imp2.dispatchEvent(new w.Event('change', {bubbles: true}));
      await until(() => $('#im-sheet'), 'the sheet list');
      ok($('#im-sheet').textContent === 'Notes' && /^1 row in sheet "Notes" of three-sheets\.xlsx\./.test($('#impmap .hint').textContent), 'a workbook says which sheet was read: ' + $('#impmap .hint').textContent.slice(0, 60));
      await pick($('#im-sheet'), '2'); await until(() => /sheet "Plan"/.test($('#impmap .hint').textContent), 'the Plan sheet');
      ok(/Design/.test($('#imprev').textContent) && $('#imcount').textContent === '2 of 2 rows selected.', 'and reads another one when picked');
      await pick($('#im-sheet'), '0'); await until(() => $('#impmsg').textContent, 'the message');
      ok($('#impmsg').textContent === 'Sheet "Cover" has no data rows.' && $('#im-sheet').textContent === 'Plan', 'a sheet with no rows says so and leaves the one on show');
      // Name on no column: the dialog says what is missing, beside the field and over the button.
      await pick($('#im-name'), '-1');
      ok($('#ix-name').textContent === 'Choose a column' && /^Choose the column that holds each item's name/.test($('#impsum').textContent) && $('#imcount').textContent === "0 of 2 rows selected, 2 can't be imported." && $('#impgo').disabled, 'with no Name column the dialog says so: ' + $('#impsum').textContent);
      await pick($('#im-name'), '0');
      // A double click makes one plan (#662).
      const n0 = (await api('plans')).length; $('#impgo').click(); $('#impgo')?.click(); await until(() => !$('#impgo'), 'the import to finish'); await saved();
      ok((await api('plans')).length === n0 + 1, 'a double click on Import makes one plan')}
    // Damaged or wrong files (#652): a cut-off CSV says what it lost, a file that isn't text or isn't a plan file is
    // refused in plain words, and a plan file with items that lost their place is repaired and says so.
    {const pickFile = (t, n) => {const imp = $('#impf'); Object.defineProperty(imp, 'files', {configurable: true, value: [Object.assign(new w.File([t], n), {text: async () => t})]}); imp.dispatchEvent(new w.Event('change', {bubbles: true}))};
      const n0 = (await api('plans')).length;
      $('#imp-file').click(); await settle(); pickFile(again('unclosed-quote.csv'), 'unclosed-quote.csv'); await settle();
      ok($$('#imprev tbody tr[data-imk] .imkey').length && !/Broken row/.test($('#imprev').textContent) && /^The file ends inside a quoted cell that opens on line 3, so its last 4 lines could not be read/.test($('#impnote li').textContent), 'a CSV cut off inside a quoted cell keeps the rows above and says what was lost: ' + $('#impnote li').textContent);
      pickFile(again('png-renamed.csv'), 'png-renamed.csv'); await settle();
      ok($('#impmsg').textContent === 'Could not read that file: it is not a text file. Choose a CSV, an Excel (.xlsx) file or a plan file (.json).' && !$('#impsum') && $('#impgo').disabled, 'an image under a .csv name is refused: ' + $('#impmsg').textContent);
      pickFile('{"title": broken', 'broken.json'); await settle();
      ok($('#impmsg').textContent === 'Could not read that file: it is not a plan file from Relyk Chains.', 'a plan file that is not JSON gets a plain sentence: ' + $('#impmsg').textContent);
      $('#impx').value = '{"title": broken'; $('#impparse').click(); await settle();
      ok($('#impmsg').textContent === 'Could not read that text: it is not a plan file from Relyk Chains.', 'and so does pasted text: ' + $('#impmsg').textContent);
      // A CSV as Excel saves plain "CSV" (Windows-1252, #656): the bytes are read as such, and the dialog says so.
      {const bytes = readFileSync(join(ROOT, 'tests', 'imports', 'latin1.csv')), imp = $('#impf');
        Object.defineProperty(imp, 'files', {configurable: true, value: [new w.File([bytes], 'latin1.csv')]}); imp.dispatchEvent(new w.Event('change', {bubbles: true})); await until(() => $('#impsum'), 'the Windows-1252 file\'s preview');
        ok(/Café rénovation – phase 1/.test($('#imprev').textContent) && /Zoë/.test($('#imprev').textContent) && /^2 rows in latin1\.csv, read as Windows-1252 \(Western European\), since it is not UTF-8\./.test($('#impmap .hint').textContent), 'a Windows-1252 CSV keeps its accented letters, and the dialog says how it was read: ' + $('#impmap .hint').textContent.slice(0, 90));
        pickFile(again('again-plan.csv'), 'again-plan.csv'); await until(() => /again-plan\.csv, read as UTF-8\./.test($('#impmap .hint')?.textContent), 'a UTF-8 file says it was read as UTF-8')}
      pickFile(again('plan-orphans.json'), 'plan-orphans.json'); await saved();
      ok($('#impd') && /^Imported as a new plan, but the file needed repairs: 3 items had no place in the plan and are now under "Unplaced items"; 1 item shared an id/.test($('#impmsg').textContent) && (await api('plans')).length === n0 + 1 && $('#ttl').value === 'QA orphans' && $$('#grid .labels .lr.task').length === 4, 'a plan file with items that lost their place is repaired, shows them, and the dialog stays to say so: ' + $('#impmsg').textContent);
      $('#impclose').click(); await settle();
      $(`#plans [data-plan="${back}"]`).click(); await settle()}}

  // Trackers, group 7 of the QA work order (#697): one block. The smoke has no tracker behind it, so the server's answer
  // to a pull is canned here; the pulls against the fake Jira are in tests/api.
  {const back = $('#plans .rli:is(.on,.cur)').dataset.plan, realFetch = w.fetch;
    // What a pull says once stays in Live sync after the toast has gone (#666): PLAT-12 has our own notes, and Jira's
    // description says something else.
    $('#imp-file').click(); await settle(); $('#impx').value = 'Summary,Issue key,Issue Type,Description\nProfile page,PLAT-12,Story,Our own notes\n'; $('#impparse').click(); await settle();
    await pick($('#im-dest'), 'new'); $('#impgo').click(); await saved();
    const pid = $('#plans .rli:is(.on,.cur)').dataset.plan, note = 'Description changed in Jira for PLAT-12; your notes were kept.', notes = () => $$('#dr [data-synote]').map(p => p.textContent);
    let pulls = 0, desc = 'Jira says: the name and the team', status = 'To Do';
    const pull = () => ({int: 'jira', scope: 'project = PLAT', label: 'Jira', ts: ++pulls, owns: ['name', 'status', 'owner', 'due'], records: [{key: 'PLAT-12', title: 'Profile page', type: 'Story', status, status_category: status === 'To Do' ? 'todo' : 'doing', assignee: '', due: '', start: '', done: '', parent_key: '', blocks: [], labels: [], release: '', url: '', notes: desc}]});
    w.fetch = (u, o) => String(u).endsWith(`/api/plans/${pid}/sync`) ? Promise.resolve(new Response(JSON.stringify(pull()), {headers: {'Content-Type': 'application/json'}})) : realFetch(u, o);
    const tick = async () => {const before = pulls; for (const t of w.ticks) t(); await until(() => pulls > before, 'the minute tick to fetch a newer pull'); await saved()};
    await planSet(); await pick($('#c-sync'), 'jira'); await settle();
    // Linking pulls by itself, as the minute tick does.
    {const f = $('#c-scope'); typeTo(f, 'project = PLAT'); f.dispatchEvent(new w.Event('change', {bubbles: true})); f.blur(); await until(() => pulls > 0, 'the first pull'); await saved()}
    ok($('#toast').textContent.includes(note) && notes().join() === note + ' Dismiss' && (await api('plans/' + pid)).data.items.find(i => i.key === 'PLAT-12').notes === 'Our own notes', 'a pull that finds Jira\'s description differs from our notes keeps ours, says so in the toast and lists it in Live sync: ' + notes().join());
    await tick();
    ok(notes().join() === note + ' Dismiss' && JSON.parse(w.localStorage.getItem('planner.syncsay.' + pid)).desc.join() === 'PLAT-12', 'a later pull applied by itself, with nothing to say, leaves the sentence listed');
    $('#dr [data-synote] button').click(); await settle();
    ok(!notes().length && w.localStorage.getItem('planner.syncsay.' + pid) === null, 'Dismiss takes it off the list');
    desc = 'Jira says: the name, the team and a photo'; $('#dr [data-sa=now]').click(); await saved();
    ok($('#toast').textContent.includes(note) && notes().join() === note + ' Dismiss', 'Jira\'s description changes again and Sync now lists it again');
    $('#dr [data-sa=now]').click(); await saved();
    ok($('#toast').textContent === 'Up to date with Jira.' && !notes().length, 'the next Sync now, with nothing to say, clears the list');
    // Another tab's list (#856 review): what it saved since is kept by this tab's next pull and by Dismiss here.
    const sayKey = 'planner.syncsay.' + pid, saved2 = o => w.localStorage.setItem(sayKey, JSON.stringify({int: 'jira', scope: 'project = PLAT', holds: [], desc: [], kept: [], ...o}));
    desc = 'Jira says: a photo'; await tick(); saved2({desc: ['PLAT-12', 'PLAT-77']});
    $('#dr [data-synote=desc] button').click(); await settle();
    ok(notes().join() === note.replace('PLAT-12', 'PLAT-77') + ' Dismiss', 'Dismiss leaves an issue another tab has listed since: ' + notes().join());
    saved2({desc: ['PLAT-88']}); await tick();
    ok(notes().join() === note.replace('PLAT-12', 'PLAT-88') + ' Dismiss', 'a pull starts from the saved list, not this tab\'s old copy: ' + notes().join());
    // What every pull repeats has no Dismiss. The plan's own Blocked is such a line.
    const open = async p => {if ($('#dr [data-act=close]')) $('#dr [data-act=close]').click(); await settle(); $(`#plans [data-plan="${p}"]`).click(); await settle()};
    const put = async f => {const p = await api('plans/' + pid); f(p.data); const r = await fetch(origin + 'api/plans/' + pid, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({data: p.data, base_rev: p.rev})}); if (!r.ok) throw Error('PUT the plan: ' + r.status)};
    await open(back); await put(S => {S.items.find(i => i.key === 'PLAT-12').status = 'blocked'}); await open(pid); await planSet(); $('#dr [data-sa=now]').click(); await saved();
    ok(/^Blocked was set in this plan for PLAT-12 .*done\.$/.test(notes().join()) && !$('#dr [data-synote] button'), 'a line that holds until something changes is listed without Dismiss: ' + notes().join());
    // Someone else points the plan at another scope: the old link's lines are not shown for it.
    saved2({desc: ['PLAT-12']}); await open(back); await put(S => {S.sync.scope = 'project = OPS'; S.items.find(i => i.key === 'PLAT-12').status = 'todo'}); await open(pid); await planSet();
    ok($('#c-scope').value === 'project = OPS' && !notes().length, 'lines about an old link are not shown for the new one: ' + notes().join());
    // Jira's own Blocked on an issue with a description: after the plan is opened again, nothing new is "up to date" (#854 review).
    await open(back); await put(S => {S.sync.scope = 'project = PLAT'; S.items.find(i => i.key === 'PLAT-12').notes = ''}); status = 'Blocked'; await open(pid); await planSet(); $('#dr [data-sa=now]').click(); await saved();
    // Opening the plan pulls by itself; it would toast "1 updated" if it thought something changed.
    const said = $('#toast')?.textContent, late = () => $('#toast')?.textContent ?? ''; await open(back); {const n = pulls; await open(pid); await until(() => pulls > n, 'the pull on opening the plan'); await saved()}
    ok(said === 'Up to date with Jira.' && !late().includes('updated') && (await api('plans/' + pid)).data.items.find(i => i.key === 'PLAT-12').synced.blocked === true, 'a Blocked that Jira brought is not an update at every sync: ' + [said, late()].join(' | '));
    w.fetch = realFetch; await open(back)}

  // Undo and the L key reach the page when no field has focus
  {const before = $('#ttl').value; const t = $('#ttl'); t.focus(); setv(t, before + ' x'); t.blur(); await settle();
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'z', ctrlKey: true, bubbles: true, cancelable: true})); await settle();
    ok($('#ttl').value === before, 'Ctrl+Z outside a field undoes the last change');
    const lines = () => w.localStorage.getItem('planner.lines'), l0 = lines();
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'l', bubbles: true, cancelable: true})); await settle();
    ok(lines() !== l0, 'L toggles dependency lines');
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'l', bubbles: true, cancelable: true})); await settle()}

  // #1066: the plan's four own pages are tabs of its tab row, not sidebar rows; opening one is no plan edit
  {const rev0 = (await mplan()).rev, sel = () => $$('[role=tab][id^=tab-][aria-selected=true]').map(t => t.id).join();
    ok(!$('#rail-pages') && !$('#rail').textContent.includes('This plan'), 'the sidebar has no "This plan" section (#1066)');
    for (const [t, id, name] of [['decisions', 'decs', 'Decision log'], ['raid', 'raids', 'Risks & issues'], ['report', 'rpt', 'Status report'], ['roadmap', 'rm', 'High-level roadmap']]) {
      $('#tab-' + t).click(); await settle();
      ok($('#views #' + id)?.getAttribute('aria-labelledby') === 'tab-' + t && sel() === 'tab-' + t && $('#ttl') && $('#tal') && $('#' + id + ' .pph h2')?.textContent === name && $(`[data-plan="${w.localStorage.getItem('planner.last')}"]`).getAttribute('aria-current') === 'page',
        `${name} opens from its tab, under the plan's top bar, summary and tab row, the plan still the sidebar's page`);
    }
    ok($('#flt-btn').disabled && $('#vw-btn').disabled && $('#add-btn').disabled && $('#lgd-btn').disabled && $('#fs-btn').disabled && $('#undo') && $('#rows-sw').hidden, 'on such a page the tools that do nothing there are off, in their places (decision 173)');
    $('#tab-roadmap').focus(); $('#tab-roadmap').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true})); await settle();
    ok($('#rpt') && !$('#rm') && d.activeElement === $('#tab-report'), 'arrow keys move along the tabs onto a page and keep the focus on its tab');
    $('#tal [data-focus]').click(); await settle();
    ok(!$('#rpt') && sel() === 'tab-map' && $('#tal [data-focus]').getAttribute('aria-pressed') === 'true', 'a summary chip clicked on a page goes to the map and highlights there');
    $('#tal [data-focus]').click(); await settle();
    $('#tab-decisions').click(); await settle(); $('#tab-grid').click(); await settle();
    ok(!$('#decs') && !$('#gridv').hidden && sel() === 'tab-grid', 'a view\'s tab leaves the page for the view');
    $('#tab-map').click(); await settle(); await saved();
    ok((await mplan()).rev === rev0, 'opening the plan\'s pages made no new rev')}
  // Decision log (#330): add a decision, edit and link it, Undo, find it by a word in its reason, and see it in the item's editor
  {ok($('#tab-decisions'), 'without a sign-in the Decision log is a tab of the plan (#1066)');
    $('#tab-decisions').click(); await settle();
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
    // Text over a field's limit (#634): the field stops at it and says so, so what shows is what is kept.
    typeTo($('#dec-title'), 'T'.repeat(220) + ' <<THE END'); d.activeElement.blur(); await saved();
    ok($('#dec-title').maxLength === 200 && $('#dec-title').value.length === 200 && $('#dec-title-max')?.textContent === 'This field holds up to 200 characters.' && (await mplan()).data.decisions[0].title.length === 200 && $('#dec-text').maxLength === 10000, 'a decision\'s title stops at its 200 characters and says so, and only that is saved');
    typeTo($('#dec-title'), 'Use the vendor feed'); d.activeElement.blur(); await saved();
    ok(!$('#dec-title-max'), 'the limit note goes once the text is shorter');
    // Someone else's save lands while a field has focus, before anything is typed in it: Undo takes back only the typing (#955).
    {const put = async f => {const sv = await mplan(), t = sv.data.items.find(i => i.type === 'task'); const was = t.name; t.name = f; await fetch(origin + 'api/plans/' + encodeURIComponent(sv.id), {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({data: sv.data, base_rev: sv.rev})});
        for (const v of ['hidden', 'visible']) {Object.defineProperty(d, 'visibilityState', {value: v, configurable: true}); d.dispatchEvent(new w.Event('visibilitychange'))} await settle(); return was};
      const now = async () => {const p = (await mplan()).data; return [p.items.find(i => i.type === 'task').name, p.decisions[0].title].join('|')};
      $('#dec-title').focus(); const was = await put('Renamed by Alex'); const in1 = $('#toast').textContent.startsWith('Updated with Alex');
      typeTo($('#dec-title'), 'Typed after'); d.activeElement.blur(); await saved(); const typed = await now(); press('z', d.body, {ctrlKey: true}); await saved(); const undone = await now();
      ok(in1 && typed === 'Renamed by Alex|Typed after' && undone === 'Renamed by Alex|Use the vendor feed', 'Undo after someone else\'s change came in while a field had focus keeps their change, on the server too: ' + undone);
      await put(was); await saved()}
    typeTo($('#dec-q'), 'zz-nothing'); await settle();
    ok($('#dec-none')?.textContent === 'No decisions match.', 'the list search says when nothing matches');
    typeTo($('#dec-q'), ''); await settle();
    $('#dec-fs [data-st=superseded]').click(); await settle();
    ok(!$(`#dec-ul [data-dec="${dec.id}"]`) && $('#dec-fs [data-st=superseded]').getAttribute('aria-pressed') === 'true', 'the list\'s status choices filter it');
    $('#dec-fs [data-st=all]').click(); await settle();
    $('#dec-back').click(); await settle();
    ok($('#dec-nosel #dec-nosel-add') && $(`#dec-ul [data-dec="${dec.id}"]`), 'with nothing picked the panel is a centered page with New decision');
    $(`#dec-ul [data-dec="${dec.id}"]`).click(); await settle();
    d.activeElement.blur(); press('k', d, {ctrlKey: true}); await settle(); setv($('#qf .qf-q'), 'bespoke'); await settle();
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
    // A later message, then another Undo, leave the first Undo there; each takes back its own change (#1006).
    {const ts = () => $$('.toast').map(t => t.querySelector('.toast-m').textContent), un = t => $$('.toast').find(x => x.textContent.startsWith(t)).querySelector('.toast-act'), decs = async () => (await mplan()).data.decisions?.map(x => x.title) ?? [];
      $('#dec-add').click(); await settle(); setv($('#dec-title'), 'Second thoughts'); await settle(); $('#dec-del').click(); await settle(); $('#dec-del').click(); await settle();
      $('#acct-btn').click(); await settle(); $('#me').dispatchEvent(new w.Event('change', {bubbles: true})); await settle(); $('#acct-btn').click(); await settle();
      ok(ts().length === 3 && /^Deleted Use the vendor/.test(ts()[0]) && /^Deleted Second/.test(ts()[1]) && /^Name saved/.test(ts()[2]), 'two Undos and a later message show together: ' + ts().join(' | '));
      un('Deleted Second').click(); await settle(); await saved();
      ok((await decs()).join() === 'Second thoughts', 'one Undo puts back its own decision only: ' + (await decs()).join());
      w.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await settle();
      ok(ts().length === 2 && ts()[0].startsWith('Deleted Use'), 'Esc elsewhere on the page takes no message away: ' + ts().join(' | '));
      $('#dec-del').click(); await settle(); $('#dec-del').click(); await settle(); $('#toast .toast-x').click(); await settle();
      ok(ts().length === 2, 'a message can be closed')}
    $$('.toast').find(x => x.textContent.startsWith('Deleted Use')).querySelector('.toast-act').click(); await settle(); await saved();
    ok((await mplan()).data.decisions?.[0]?.id === decId && $('#dec-title')?.value === 'Use the vendor feed', 'Undo puts the decision back where it was');
    $('#dec-links [data-go]').click(); await settle();
    ok(!$('#decs') && $('#f-decs [data-dec-open]')?.textContent === 'Use the vendor feed', 'a linked item opens in the plan, and its editor lists the decision');
    $('#dr [data-act=close]').click(); await settle()}

  // High-level roadmap (#397): add a lane, a roadmap-only bar and a decision star; arrow keys move the bar; nothing reaches the plan's items; Undo
  {ok($('#tab-roadmap'), 'without a sign-in the High-level roadmap is a tab of the plan (#1066)');
    $('#tab-roadmap').click(); await settle();
    const p0 = (await mplan()).data, l0 = p0.roadmap?.lanes.length ?? 0, items0 = p0.items.length;
    ok($('#rm') && ($('#rm-in') || $('#rm-empty')), 'the roadmap opens in the main area: its chart, or an empty state with Add lane');
    if ($('#rm-add-btn')) {$('#rm-add-btn').click(); await settle(); $('#rm-add [data-rm-add=lane]').click()} else $('#rm-add1').click();
    await settle();
    const ln = $$('#rm-lanes [data-rm-ln]').at(-1);
    ok(ln, 'Add lane opens the Lanes dialog with the new lane');
    typeTo(ln, '   '); await settle();
    ok(ln.value === '' && ln.getAttribute('placeholder') === 'Untitled lane', 'a lane name of three spaces is no name, so it reads Untitled lane (#614)');
    typeTo(ln, 'Customer onboarding'); d.activeElement.blur(); await settle();
    $('#rm-lanes-done').click(); await settle(); await saved();
    let rm = (await mplan()).data.roadmap; const lane = rm.lanes.at(-1);
    ok(rm.lanes.length === l0 + 1 && lane.name === 'Customer onboarding' && $(`.rm-lh[data-lane="${lane.id}"]`)?.textContent.includes('Customer onboarding'), 'the lane saves with its name and shows on the chart');
    $(`[data-rm-la="${lane.id}"]`).click(); await settle(); $(`#rm-la-${lane.id} [data-rm-add=bar]`).click(); await settle();
    ok($('#rm-dlg #rm-label'), 'the lane\'s Add bar opens the entry editor');
    typeTo($('#rm-label'), 'Pilot workshops'); d.activeElement.blur(); await settle();
    commit($('#rm-end'), '2000-01-01'); await settle();
    ok($('#rm-end').getAttribute('aria-invalid') === 'true' && $('#rm-end-err')?.textContent === 'End can\'t be before Start.', 'a bar\'s End typed before its Start is refused, with a message under it (#612)');
    $('#rm-done').click(); await settle(); await saved();
    rm = (await mplan()).data.roadmap; const bar = rm.entries.find(e => e.label === 'Pilot workshops');
    ok(bar?.kind === 'bar' && bar.lane === lane.id && !bar.links && bar.start && bar.end > bar.start && $(`.rm-bar[data-rm="${bar.id}"]`), 'the roadmap-only bar saves in that lane with its dates and is drawn');
    $(`.rm-bar[data-rm="${bar.id}"]`).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true})); await settle(); await saved();
    ok((await mplan()).data.roadmap.entries.find(e => e.id === bar.id).start > bar.start, 'the arrow keys move a focused roadmap-only bar, the keyboard way to drag it');
    $(`[data-rm-la="${lane.id}"]`).click(); await settle(); $(`#rm-la-${lane.id} [data-rm-add=dec]`).click(); await settle();
    typeTo($('#rm-label'), 'Pick the reporting tool'); typeTo($('#rm-from'), 'Steering board'); d.activeElement.blur(); await settle();
    $('#rm-done').click(); await settle(); await saved();
    const p1 = (await mplan()).data, star = p1.roadmap.entries.find(e => e.kind === 'dec' && e.label === 'Pick the reporting tool');
    ok(star?.dec === 'open' && star.from === 'Steering board' && $(`.rm-mk.k-dec.open[data-rm="${star.id}"]`)?.getAttribute('data-tip')?.includes('Steering board'), 'a decision star saves open, with who it is needed from, and says so in its tooltip');
    ok(p1.items.length === items0 && !p1.items.some(i => i.name === 'Pilot workshops'), 'roadmap-only entries add nothing to the plan\'s items');
    for (let i = 0; i < 3; i++) {press('z', d.body, {ctrlKey: true}); await settle()}
    await saved();
    const p2 = (await mplan()).data;
    ok(!p2.roadmap.entries.some(e => e.id === star.id) && p2.roadmap.entries.some(e => e.id === bar.id), 'Undo takes back the star step by step and keeps the bar');
    // Undo and Redo at the chart's corner (#571)
    ok($('.rm-corner #rm-undo') && $('.rm-corner #rm-redo') && !$('#rm-redo').disabled, 'the chart\'s corner has Undo and Redo, and Redo is on after an Undo');
    $('#rm-redo').click(); await settle(); await saved();
    ok((await mplan()).data.roadmap.entries.some(e => e.id === star.id), 'Redo puts back what Undo took away');
    $('#rm-undo').click(); await settle(); await saved();
    ok(!(await mplan()).data.roadmap.entries.some(e => e.id === star.id) && !$('#rm-redo').disabled, 'its Undo takes it away again, and Redo stays on until the next change');
    // The keys in a text field: the field's own only once typed in
    {const has = async () => (await mplan()).data.roadmap.entries.some(e => e.id === star.id), box = d.body.appendChild(d.createElement('input')), k = async shiftKey => {press('z', box, {ctrlKey: true, shiftKey}); await settle(); await saved()};
      box.focus(); await k(true); const back = await has(); await k(false); const gone = !(await has());
      typeTo(box, 'zz'); await k(true); const own = !(await has()); box.remove(); await settle();
      ok(back && gone && own, 'in a text field with nothing typed Ctrl+Shift+Z and Ctrl+Z change the plan; once typed in they leave it alone')}
    // A linked milestone's day is the plan's (#571): the arrow keys ask, then change its due date there; Undo puts it back
    {$(`[data-rm-la="${lane.id}"]`).click(); await settle(); $(`#rm-la-${lane.id} [data-rm-add=ms]`).click(); await settle();
      typeTo($('#rm-label'), 'Pilot sign-off'); d.activeElement.blur(); await settle();
      $('#rm-to-plan').click(); await settle(); await saved();
      const pm = (await mplan()).data, mi = pm.items.find(i => i.type === 'ms' && i.name === 'Pilot sign-off'), me = pm.roadmap.entries.find(e => e.kind === 'ms' && e.links?.[0] === mi?.id);
      ok(mi?.due && me && $('#rm-start-hint')?.textContent.includes('due date in the plan'), 'a milestone added to the plan is linked, and its editor\'s Date is the plan\'s due date, to change here');
      commit($('#rm-start'), '2027-02-30'); await settle();
      const rmOk = $('#rm-start').getAttribute('aria-invalid') === 'true' && $('#rm-start-err')?.textContent === 'There\'s no February 30, 2027: February 2027 has 28 days.' && $('#rm-start').getAttribute('aria-describedby') === 'rm-start-hint rm-start-err';
      commit($('#rm-start'), 'abc'); await settle(); const rmAbc = $('#rm-start-err')?.textContent.startsWith('Not a date.');
      commit($('#rm-start'), ''); await settle(); await saved();
      ok(rmOk && rmAbc && $('#rm-start-err')?.textContent === 'This needs a date, such as Mar 31, 2027.' && !$('#rm-start').parentElement.querySelector('[aria-label="Clear date"]') && (await mplan()).data.items.find(i => i.id === mi.id).due === mi.due,
        'the roadmap entry\'s Date refuses 2027-02-30, abc and being left empty, each with a message, and has no clear button; the date stays (#613)');
      $('#rm-done').click(); await settle();
      ok($(`.rm-mk[data-rm="${me.id}"]`), 'the linked milestone is drawn');
      $(`.rm-mk[data-rm="${me.id}"]`).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true})); await settle();
      ok($('#rm-gd-dlg') && $('#rm-gd-h').textContent === 'Change the milestone\'s due date?' && $(`[data-rm-gd="${mi.id}"]`), 'moving it asks before changing the plan, naming the milestone');
      $('#rm-gd-ok').click(); await settle(); await saved();
      ok((await mplan()).data.items.find(i => i.id === mi.id).due > mi.due, 'Change date moves the milestone\'s due date in the plan itself');
      ok($('#rm-redo').disabled, 'a new change ends what could be redone');
      $('#rm-undo').click(); await settle(); await saved();
      ok((await mplan()).data.items.find(i => i.id === mi.id).due === mi.due, 'Undo puts the plan\'s date back');
      const shown = me.label || mi.name; $(`.rm-mk[data-rm="${me.id}"]`).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Delete', bubbles: true, cancelable: true})); await settle();
      ok(!me.label && $('#toast .toast-m')?.textContent === `Deleted ${shown}`, 'deleting a linked entry names it as the chart does (#1055): ' + $('#toast').textContent);
      $('#toast-act').click(); await settle(); ok($(`.rm-mk[data-rm="${me.id}"]`), 'and its Undo puts it back')}
    $(`[data-rm-la="${lane.id}"]`).click(); await settle(); $(`#rm-la-${lane.id} [data-rm-add=bar]`).click(); await settle();
    $('#rm-link').click(); await settle(); $('#rm-dlg [data-dlink]').click(); await settle();
    $('#rm-dlg [data-dlink]').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle();
    ok($('#rm-dlg') && !$('#rm-dlg [data-dlink]') && d.activeElement === $('#rm-link'), 'Esc in the Link items list closes the list and leaves the entry\'s editor open (#605)');
    const px = async v => {typeTo($('#rm-px'), v); $('#rm-px').blur(); await settle(); return $('#rm-px').value};
    ok([await px('-5'), await px('-5'), await px('')].join() === '12,12,12', 'the size box shows the size used after a number out of range, twice over, and after being emptied (#605)');
    $('#rm-done').click(); await settle(); await saved();
    const lk = (await mplan()).data.roadmap.entries.find(e => e.kind === 'bar' && e.links), lel = $(`.rm-bar[data-rm="${lk.id}"]`), t0 = lel.getAttribute('transform');
    lel.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true})); await settle(); await saved();
    ok(!$('#rm-gd-dlg') && (await mplan()).data.roadmap.entries.find(e => e.id === lk.id).start === lk.start && $(`.rm-bar[data-rm="${lk.id}"]`).getAttribute('transform') === t0, 'the arrow keys leave a bar linked to items with no dates where the plan puts it');
    // Free placement and looks (#554): the down arrow places even a linked bar by hand; a symbol with its shape and size; an arrow to the bar; days zoom
    $(`.rm-bar[data-rm="${lk.id}"]`).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true})); await settle(); await saved();
    ok((await mplan()).data.roadmap.entries.find(e => e.id === lk.id).y > 0 && $(`.rm-bar[data-rm="${lk.id}"]`).getAttribute('transform') !== t0, 'the down arrow places a bar by hand lower in its lane, a linked one too');
    const ids0 = new Set((await mplan()).data.roadmap.entries.map(e => e.id));
    $(`[data-rm-la="${lane.id}"]`).click(); await settle(); $(`#rm-la-${lane.id} [data-rm-add=sym]`).click(); await settle();
    await pick($('#rm-shape'), 'arrow-up'); $('#rm-size [data-rm-size=L]').click(); await settle();
    $('#rm-dlg [data-rm-c="#dc3b5d"]').click(); await settle();
    await pick($('#rm-arw-add'), lk.id); await settle();
    ok($('#rm-dlg [data-rm-arw]'), 'the symbol\'s editor lists the arrow added to the bar');
    const d0 = $('[data-rm-arrow] .rm-ap')?.getAttribute('d');
    $('#rm-dlg [data-rm-arr]').click(); await settle();
    $('#rm-done').click(); await settle(); await saved();
    const p3 = (await mplan()).data.roadmap, sym = p3.entries.find(e => e.kind === 'sym' && !ids0.has(e.id));
    ok(sym?.shape === 'arrow-up' && sym.h === 30 && sym.color === '#dc3b5d' && $(`.rm-mk.k-sym.own[data-rm="${sym.id}"]`), 'a symbol saves its shape, size and colour, and is drawn in it');
    const arw = p3.arrows?.find(a => a.from === sym.id && a.to === lk.id);
    ok(arw && $('[data-rm-arrow] .rm-ap'), 'the arrow from the symbol to the bar saves and is drawn');
    ok(arw?.leg && $('[data-rm-arrow] .rm-ap').getAttribute('d') !== d0, 'a week later moves the arrow\'s upright leg, the keyboard way to drag it sideways');
    $('#rm-zoom [data-rm-z=day]').click(); await settle(); await saved();
    ok((await mplan()).data.rmView?.zoom === 'day' && $$('.rm-u.lo').length >= 21, 'Days zooms in to a column per day');
    $('#rm-zoom [data-rm-z=month]').click(); await settle();
    // A lane's height (#554): its bottom edge's keyboard twin makes it taller than its entries need; Delete puts it back
    const lh = () => Math.round(parseFloat($(`.rm-lh[data-lane="${lane.id}"]`).style.height)), h0 = lh(), edge = $(`[data-rm-lrz="${lane.id}"]`);
    for (let i = 0; i < 3; i++) {edge.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true})); await settle()}
    await saved();
    ok((await mplan()).data.roadmap.lanes.find(l => l.id === lane.id).h === h0 + 24 && lh() === h0 + 24, 'the down arrow on a lane\'s bottom edge makes it taller, by hand');
    $(`[data-rm-lrz="${lane.id}"]`).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Delete', bubbles: true, cancelable: true})); await settle(); await saved();
    ok(!('h' in (await mplan()).data.roadmap.lanes.find(l => l.id === lane.id)) && lh() === h0, 'Delete on the edge puts the lane back to its entries\' height');
    // Dragging by pointer (#1029): Esc puts an entry, an arrow and a lane's edge back; let go, an entry stays where it is put
    {const was = JSON.stringify((await mplan()).data.roadmap), bar = () => $(`.rm-bar[data-rm="${lk.id}"]`), t1 = bar().getAttribute('transform'), dot = () => bar().querySelector('.rm-lk');
      const esc = () => {d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}))};
      const held = async (el, x, y) => {at(el, 'pointerdown', 100, 100); at(w, 'pointermove', 100 + x, 100 + y); await settle()};
      d.elementFromPoint = () => $(`.rm-mk[data-rm="${sym.id}"]`);
      await held(bar(), 0, 30); const moved = bar().getAttribute('transform') !== t1; esc(); await settle(); at(w, 'pointerup', 100, 130); await settle();
      await held(dot(), 60, 0); const linking = !!$('.rm-linking'); esc(); await settle(); at(w, 'pointerup', 160, 100); await settle();
      await held($(`[data-rm-lrz="${lane.id}"]`), 0, 40); const taller = lh() === h0 + 40; esc(); await settle(); at(w, 'pointerup', 100, 140); await settle(); await saved();
      ok(moved && linking && taller && lh() === h0 && !$('.rm-linking') && bar().getAttribute('transform') === t1 && JSON.stringify((await mplan()).data.roadmap) === was, 'Esc stops a drag on the roadmap, and letting go after it changes nothing: ' + [moved, linking, taller]);
      delete d.elementFromPoint;
      await held(bar(), 0, 30); at(w, 'pointerup', 100, 130); bar().dispatchEvent(new w.MouseEvent('click', {bubbles: true})); await settle(); await saved();
      ok((await mplan()).data.roadmap.entries.find(e => e.id === lk.id).y !== JSON.parse(was).entries.find(e => e.id === lk.id).y && !$('#rm-dlg'), 'an entry dragged down stays there, and letting go opens nothing');
      $('#rm-undo').click(); await settle(); await saved()}
    // #571: the legend sits under the chart; Present hides the chrome (Build from the plan is unit-tested: this plan has no dated key dates to add)
    ok($('#rm-in .rm-leg [data-rm-lg]'), 'under the chart sits the legend of what it shows');
    $('#rm-present').click(); await settle();
    ok($('.app.fullmap #rm-exit') && !$('#rm-in .rm-tools') && $('#rm-in .rm-cap')?.textContent.includes('Overall:'), 'Present hides the sidebar, header and lane tools, and captions the roadmap with the plan, the day and the overall status');
    $('#rm-exit').click(); await settle();
    ok(!$('.app.fullmap') && $('#rm-in .rm-tools'), 'Exit brings them back');
    // The SVG download is drawn from plain shapes, so programs other than a browser show it (#577; its colours and text are unit-tested; jsdom lays nothing out, so here it is empty)
    {const got = {}, co = w.URL.createObjectURL, click = w.HTMLAnchorElement.prototype.click;
      w.Range.prototype.getClientRects = () => ({length: 0, item: () => null}); // jsdom has none
      w.URL.createObjectURL = b => {got.blob = b; return 'blob:smoke'}; w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () {got.name = this.download};
      $('#rm-exp-btn').click(); await settle(); $('#rm-svg').click(); await until(() => got.name, 'the roadmap SVG download');
      w.URL.createObjectURL = co; w.HTMLAnchorElement.prototype.click = click;
      const svg = new w.DOMParser().parseFromString(await new Promise(done => {const r = new w.FileReader(); r.onload = () => done(r.result); r.readAsText(got.blob)}), 'image/svg+xml');
      ok(/-roadmap\.svg$/.test(got.name) && svg.documentElement.tagName === 'svg' && !svg.querySelector('foreignObject, style, [class], [style]') && !d.querySelector('.rm-shot'),
        'Download SVG saves an SVG file with no page inside it, and leaves no copy of the roadmap behind (#577)')}
    // Undo on the toast works while the Lanes dialog is open (#599)
    $('#rm-lanes-btn').click(); await settle(); await saved();
    const r0 = (await mplan()).data.roadmap;
    $(`[data-rm-ldel="${lane.id}"]`).click(); await settle();
    const asks = !!$(`[data-rm-lr="${lane.id}"]`) && $(`[data-rm-ldel="${lane.id}"]`).textContent === 'Click again to delete';
    $(`[data-rm-ldel="${lane.id}"]`).click(); await settle();
    const seen = asks && $('#toast') && !$('#toast').closest('[aria-hidden]') && !$(`[data-rm-lr="${lane.id}"]`);
    $('#toast-act').dispatchEvent(new w.MouseEvent('pointerdown', {bubbles: true, cancelable: true, button: 0})); $('#toast-act').click(); await settle(); await saved();
    const r1 = (await mplan()).data.roadmap;
    ok(seen && $('#rm-lanes') && $(`[data-rm-lr="${lane.id}"]`) && r1.lanes.length === r0.lanes.length && r1.entries.length === r0.entries.length,
      'deleting a lane in the Lanes dialog asks for a second click (#605), then offers an Undo that isn\'t hidden under the dialog; it puts the lane and its entries back and the dialog stays (#599)');
    $('#rm-lanes-done').click(); await settle();
    // The arrow keys take a bar into the next lane, as dragging does (#602)
    {$('#rm-add-btn').click(); await settle(); $('#rm-add [data-rm-add=lane]').click(); await settle(); $('#rm-lanes-done').click(); await settle();
      for (let i = 0; i < 30; i++) {$(`.rm-bar[data-rm="${bar.id}"]`).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true})); await settle()}
      await saved();
      const r = (await mplan()).data.roadmap, to = r.entries.find(e => e.id === bar.id).lane;
      ok(r.lanes.at(-1).id !== lane.id && to === r.lanes.at(-1).id, 'the down arrow takes a bar out of its lane into the next one, and it belongs there')}
    // A new line goes under its lane's bars where the chart draws them (#605): with letters this wide a name goes above its bar
    {w.OffscreenCanvas = class {getContext() {return {measureText: t => ({width: t.length * 30})}}};
      const add = async (l, k) => {$(`[data-rm-la="${l}"]`).click(); await settle(); $(`#rm-la-${l} [data-rm-add=${k}]`).click(); await settle()};
      $('#rm-add-btn').click(); await settle(); $('#rm-add [data-rm-add=lane]').click(); await settle(); $('#rm-lanes-done').click(); await settle(); await saved();
      const l = (await mplan()).data.roadmap.lanes.at(-1).id;
      for (let i = 0; i < 4; i++) {await add(l, 'bar'); typeTo($('#rm-label'), 'Pilot'); d.activeElement.blur(); await settle(); $('#rm-done').click(); await settle()}
      await add(l, 'line'); $('#rm-done').click(); await settle(); await saved();
      const es = (await mplan()).data.roadmap.entries.filter(e => e.lane === l), y = b => parseFloat($(`.rm-bar[data-rm="${b.id}"]`).getAttribute('transform').split(',')[1]);
      const line = $(`.rm-line[data-rm="${es.find(e => e.kind === 'line').id}"] line, .rm-line[data-rm="${es.find(e => e.kind === 'line').id}"] path`), ly = +(line.getAttribute('y1') ?? /M[^,]+,([\d.]+)/.exec(line.getAttribute('d'))?.[1]);
      const foot = Math.max(...es.filter(e => e.kind === 'bar').map(y)) + 24;
      ok(es.length === 5 && ly > foot, `a new line is drawn under every bar in its lane, not on one (line at ${ly}, bars down to ${foot})`);
      delete w.OffscreenCanvas}
    $('#tab-report').click(); await settle();
    $('#rpt-rm').click(); await settle();
    ok($('#rpt-rm')?.getAttribute('aria-checked') === 'true' && $('#rpt-roadmap .rm-bar') && !$('#rpt-roadmap .rm-tools'), 'the Status report\'s High-level roadmap box adds the roadmap to the report, read only')}

  // Risks & issues (#328): add an entry, link it, make it overdue, see the flag on the map and in the item's editor, filter, Quick find, Undo
  {ok($('#tab-raid'), 'without a sign-in Risks & issues is a tab of the plan (#1066)');
    $('#tab-raid').click(); await settle();
    ok($('#raids') && $('#raid-empty #raid-add1') && !$('#raid-filt'), 'the Risks & issues log opens in the main area, empty: a centered New risk or issue');
    $('#raid-add1').click(); await settle();
    ok($('#raid-filt') && $('#raid-pane'), 'New risk or issue opens the form beside the list and its filters');
    ok($('#tab-raid .cnt')?.textContent.startsWith('1'), 'the tab counts the new entry at once, not when it is saved (#638)');
    typeTo($('#raid-title'), 'Vendor feed slips'); typeTo($('#raid-notes'), 'The zebrafeed contract is unsigned'); d.activeElement.blur(); await settle();
    commit($('#raid-due'), '2020-01-02'); await settle();
    commit($('#raid-due'), '13/45/2026'); await settle();
    ok($('#raid-due').getAttribute('aria-invalid') === 'true' && $('#raid-due-err')?.textContent && $('#raid-due').getAttribute('aria-describedby') === 'raid-due-hint raid-due-err', 'Risks & issues > Due refuses 13/45/2026 with a message under it (#613)');
    $('#raid-link').click(); await settle(); $('#raid-links button[data-dlink]').click(); await settle(); await saved();
    const r = (await mplan()).data.raid?.[0];
    ok(r?.title === 'Vendor feed slips' && r.type === 'risk' && r.status === 'open' && r.due === '2020-01-02' && r.items.length === 1 && $$('#raid-ul .log-row').length >= 1, 'New entry adds an open risk; its title, notes, due date and link save with the plan');
    ok($('#raid-h').parentElement.querySelector('.cnt').textContent === `${r && $$('#raid-ul .log-row').length} open`, 'the heading counts the open entries, as the tab does');
    // On a phone (jsdom lays nothing out, so the sizes are made up): a tab opens at its top, an entry with its top in sight,
    // and Back goes to the list where it was left.
    {const mm = w.matchMedia, st = w.scrollTo, sy = Object.getOwnPropertyDescriptor(w, 'scrollY'), at = y => Object.defineProperty(w, 'scrollY', {value: y, configurable: true}), E = w.Element.prototype, box0 = E.getBoundingClientRect;
      w.matchMedia = q => ({matches: q === '(max-width:900px)', addEventListener() {}, removeEventListener() {}}); w.scrollTo = o => at(o.top);
      E.getBoundingClientRect = function () {return this.id === 'raid-pane' ? new w.DOMRect(0, -500, 390, 900) : box0.call(this)};
      $('#raid-back').click(); $('#tab-grid').click(); await settle(); at(640); $('#tab-raid').click(); await settle();
      ok(w.scrollY === 0, 'Risks & issues opens at its top, wherever the Grid was scrolled to');
      const row = $('#raid-ul .log-row'), id = row.dataset.raid; at(640); w.dispatchEvent(new w.Event('scroll')); row.focus(); row.click(); await settle();
      ok(w.scrollY === 640 - 500 - 8 && d.activeElement.id === 'raid-back', `an entry opened from down the list shows from its top, the focus on Back (scrolled to ${w.scrollY})`);
      $('#raid-back').click(); await settle();
      ok(w.scrollY === 640 && d.activeElement.dataset.raid === id, `Back returns to the list where it was left, on that row (scrolled to ${w.scrollY})`);
      w.matchMedia = mm; w.scrollTo = st; E.getBoundingClientRect = box0; if (sy) Object.defineProperty(w, 'scrollY', sy); else delete w.scrollY;
      $('#raid-ul .log-row').click(); await settle()}
    ok($('#raid-ul .log-row.on .chip.late.bad') && $('#raid-ul .log-row.on .chip.raid-ty[data-tone=risk]'), 'an open entry past its due date shows as overdue in the list, with its type chip');
    $('#raid-st [data-st=closed]').click(); await settle();
    ok(!$('#raid-ul .log-row.on') && $('#raid-none')?.textContent === 'No entries match these filters.', 'the Open filter hides a closed entry');
    press('z', d.body, {ctrlKey: true}); await settle(); await saved();
    ok((await mplan()).data.raid?.[0]?.status === 'open' && $('#raid-ul .log-row.on'), 'Undo reopens it');
    // The Owner filter offers the owners in use now (#632): a changed owner joins it and the old one leaves.
    {const owners = async () => {$('#raid-fo').click(); await settle(); const v = $$('.sel-m [role=option]').map(o => o.dataset.v);
      d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); await settle(); return v};
      typeTo($('#raid-owner'), 'Priya'); d.activeElement.blur(); await settle();
      const was = await owners();
      typeTo($('#raid-owner'), 'Zed Newowner'); d.activeElement.blur(); await settle();
      const now = await owners();
      ok(was.includes('Priya') && now.includes('Zed Newowner') && !now.includes('Priya'), 'changing an entry\'s owner updates the Owner filter: Zed Newowner offered, Priya gone');
      await pick($('#raid-fo'), 'Zed Newowner');
      ok($('#raid-ul .log-row.on'), 'filtering by the new owner shows the entry');
      typeTo($('#raid-owner'), 'Priya'); d.activeElement.blur(); await settle();
      ok($('#raid-fo').textContent.includes('Anyone') && $('#raid-ul .log-row.on'), 'when the owner filtered by has no entry left, the filter goes back to Anyone and the log shows its entries (#831)');
      await pick($('#raid-fo'), '')}
    d.activeElement?.blur?.(); press('k', d, {ctrlKey: true}); await settle(); setv($('#qf .qf-q'), 'zebrafeed'); await settle();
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
        'Enter inserts the link, adds the item to Linked items and shows it as a chip');
      ok(!$('[data-ltview=raid-notes]').closest('[aria-hidden]') && $('[data-ltview=raid-notes] .lt-chip').tabIndex === 0, 'the chip is a Tab stop and not hidden from a screen reader (#648)');
      $('[data-ltview=raid-notes] .lt-chip').click(); await until(() => d.activeElement?.id === 'f-name', 'focus on the name of the item a chip opened by key (#648)');
      $('#tab-raid').click(); await until(() => $('#raid-links [data-go]'), 'the entry again')}
    const linked = r.items[0];
    $('#raid-links [data-go]').click(); await settle();
    ok(!$('#raids') && $(`[data-id="${linked}"] [data-raid=late]`), 'a linked item opens in the plan with a red RAID flag');
    ok($('#f-raid [data-raid-open]')?.textContent === 'Risk: Vendor feed slips', 'the item editor lists the entry');
    $('#dr [data-act=close]').click(); await settle()}

  // Status report (#332): save one with a summary and RAG, change the plan, and the saved one still reads as it was sent
  {ok($('#tab-report'), 'without a sign-in the Status report is a tab of the plan (#1066)');
    {const f0 = w.fetch; w.fetch = (u, o) => /\/(reports|versions\?limit=2000)$/.test(String(u)) ? Promise.reject(new Error('no network')) : f0(u, o);
      $('#tab-report').click(); await until(() => $$('#rpt .rpt-side .err button').length === 2 && $('#rpt-doc #rpt-prog'), 'both failures and the report').catch(() => {});
      const n = $$('#rpt .rpt-side .err button').length, none = !!$('#rpt-none'), form = $('#rpt-sum'); w.fetch = f0; for (let i = 0; i < n; i++) {$('#rpt .rpt-side .err button')?.click(); await settle()}
      ok($('#rpt-sum') === form, 'Try again on the saved reports leaves the report being written on screen (#1041)');
      ok(n === 2 && !none && $('#rpt-none') && !$('#rpt .err'), `saved reports and versions that can't load each offer Try again, and the page doesn't say there are none (#1041): ${n}, ${none}`)}
    $('#tab-report').click(); await until(() => $('#rpt-doc #rpt-prog'), 'the report');
    ok($('#rpt') && $('#rpt-progress') && $('#rpt-ms') && $('#rpt-ext') && $('#rpt-raid')?.textContent.includes('Vendor feed slips') && $('#rpt-dec'), 'the report opens with progress, milestones, externals, and RAID and decisions while those modules are on');
    typeTo($('#rpt-sum'), 'Steady week.'); $('#rpt-rag [data-rag=amber]').click(); await settle();
    // Leaving the page and coming back keeps the report being written (#635).
    $(`[data-plan="${w.localStorage.getItem('planner.last')}"]`).click(); await settle();
    $('#tab-report').click(); await until(() => $('#rpt-doc #rpt-prog'), 'the report again');
    ok($('#rpt-sum').value === 'Steady week.' && $('#rpt-rag [data-rag=amber]').getAttribute('aria-pressed') === 'true', 'leaving the Status report and coming back keeps the summary and status being written');
    $('#rpt-save').click(); await until(() => $('#rpt-saved-by'), 'the saved report');
    const sent = $('#rpt-doc').textContent;
    ok($$('#rpt-ul [data-rpt]').length === 1 && $('#rpt-summary')?.textContent === 'Steady week.' && $('#rpt-doc .rag.amber') && !$('#rpt-sum'), 'Save report lists it and opens it read-only with its summary and RAG');
    $('#tab-raid').click(); await settle(); if (!$('#raid-title')) {$('#raid-ul .log-row').click(); await settle()}
    typeTo($('#raid-title'), 'Vendor feed renamed'); d.activeElement.blur(); await settle(); await saved();
    $('#tab-report').click(); await until(() => $('#rpt-doc #rpt-prog'), 'the new report');
    ok($('#rpt-raid')?.textContent.includes('Vendor feed renamed'), 'a new report follows the plan');
    $('#rpt-ul [data-rpt]').click(); await until(() => $('#rpt-saved-by'), 'the saved report again');
    ok($('#rpt-doc').textContent === sent && sent.includes('Vendor feed slips'), 'the saved report is unchanged after the plan changes');
    $('#rpt-arch').click(); await until(() => $('#rpt-arch-t'), 'the archived toggle');
    ok(!$('#rpt-ul') && $('#rpt-saved-by').textContent.includes('Archived'), 'Archive moves the report out of the current list (#356)');
    $('#rpt-del').click(); await settle(); $('#rpt-del').click(); await until(() => $('#rpt-save'), 'the new report after Delete');
    ok(!$('#rpt-arch-t') && !$('[data-rpt]'), 'Delete, clicked twice, removes the report');
    $(`[data-plan="${w.localStorage.getItem('planner.last')}"]`).click(); await settle();
    ok(!$('#rpt') && $('#views'), 'picking the plan in the sidebar leaves the report')}

  // Portfolio (#379): the open plan's rows on the shared timeline; a row opens its item in the plan. A plan renamed
  // and straight to the Portfolio, before its autosave, shows there with the new name (#637).
  {const id = w.localStorage.getItem('planner.last'), name = $('#ttl').value + ' renamed';
    const real = w.fetch, reads = []; w.fetch = (u, o) => {if (String(u).includes('/api/portfolio')) reads.push(u); return real(u, o)};
    typeTo($('#ttl'), name); $('#pf-btn').click();
    ok(await until(() => $(`#pf-chart [data-pf-plan="${id}"] .pf-ph b`)?.textContent === name, 'the new name in the Portfolio', 5000).then(() => true, () => false), 'a plan renamed just before opening the Portfolio shows there with its new name');
    await until(() => $('#pf-chart [data-pf-row] .pf-open'), 'the portfolio');
    await settle(); ok(reads.length === 1, 'opened with an unsaved edit, the Portfolio is read once, after the save (#1041): ' + reads.length);
    ok($$('#pf-chart .pf-k-obj').length > 0 && $('#pf-chart .pf-k-rel'), 'the Portfolio shows objectives and releases');
    ok(/\d, \d+ of \d+ tasks done$/.test($('#pf-chart .pf-bar[tabindex="0"]')?.getAttribute('aria-label')), 'a Portfolio bar takes focus and says its dates (#648)');
    // Someone saves the open plan, which moves it up the list, and reading the Portfolio again fails: the chart stays (#1041).
    {const top = () => $('[data-plan]').dataset.plan, other = $$('[data-plan]').map(b => b.dataset.plan).find(x => x !== id), chart = () => $$('#pf-chart [data-pf-plan]').length;
      $(`[data-plan="${other}"]`).click(); await until(() => w.localStorage.getItem('planner.last') === other, 'the other plan'); await settle(); typeTo($('#ttl'), $('#ttl').value + ' too'); await saved();
      $(`[data-plan="${id}"]`).click(); await until(() => w.localStorage.getItem('planner.last') === id, 'the plan again'); await settle(); $('#pf-btn').click(); await until(() => chart(), 'the portfolio again');
      const before = top(), n = chart(), url = origin + 'api/plans/' + encodeURIComponent(id), sv = await mplan();
      w.fetch = (u, o) => String(u).includes('/api/portfolio') ? Promise.reject(new Error('no network')) : real(u, o);
      await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-User': 'Alex'}, body: JSON.stringify({data: {...sv.data, title: name + ' (theirs)'}, base_rev: sv.rev})});
      d.dispatchEvent(new w.Event('visibilitychange')); await until(() => $('#pf-retry') && top() === id, 'the failed refresh').catch(() => {}); const kept = chart(); w.fetch = real;
      const again = $('#pf-retry'); again?.focus(); again?.click();
      ok(before === other && top() === id && kept === n && await until(() => !$('#pf .err') && $(`#pf-chart [data-pf-plan="${id}"] .pf-ph b`)?.textContent.endsWith('(theirs)'), 'the portfolio read again').then(() => true, () => false), `a failed refresh keeps the Portfolio when the save reorders the plans (#1041): ${kept} of ${n}`)}
    // #636: no plan ticked, or a pick of plans you can no longer see, shows No plans picked, never every plan
    $('#pf-pick-btn').click(); await settle();
    for (const b of $$('#pf-pick [data-pf][aria-checked=true]')) {b.click(); await settle()}
    ok($('#pf-pick-btn').textContent.includes('Plans: 0') && $('#pf-empty h2')?.textContent === 'No plans picked' && !$('#pf-chart'), 'unticking every plan shows No plans picked, not every plan (#636)');
    $('#pf-pick-btn').click(); await settle(); $('[data-plan]').click(); await settle();
    w.localStorage.setItem('planner.portfolio', '["gone-plan"]'); $('#pf-btn').click(); await settle();
    ok($('#pf-empty h2')?.textContent === 'No plans picked' && $('#pf-empty').textContent.includes('no longer') && !$('#pf-chart'), 'a pick of a plan you can no longer see says so, not every plan (#636)');
    $('#pf-empty button').click(); await until(() => $('#pf-chart [data-pf-row] .pf-open'), 'every plan again');
    $('#pf-chart .pf-k-feat .pf-open').click(); await settle();
    ok(!$('#pf') && $('#views'), 'a Portfolio row opens its item in the plan');
    // #980: the plan's keys leave the plan behind the Portfolio alone, and a view's key shows that view.
    const key = k => d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true})), look = async () => (await saved(), JSON.stringify([(await api('plans/' + id)).data.items.length, w.localStorage.getItem('planner.lines')]));
    d.activeElement.blur(); key('g'); key('m'); await settle(); const was = await look();
    $('#pf-btn').click(); await settle(); d.activeElement.blur(); key('n'); key('l'); await settle();
    ok($('#pf') && await look() === was, 'N and L on the Portfolio change nothing in the plan behind it (#980)');
    key('g'); key('g'); await settle();
    ok(!$('#pf') && $('#gridv'), 'G then G leaves the Portfolio for the Grid (#980)');
    key('g'); key('m'); await settle()}

  // Behind a sign-in proxy (--trust-user-header) the server's name replaces the typed one, read only. The page reads
  // the server's health once, at load (no Store.db.init global), so a second page loads with health saying so.
  {let ld2; const dom2 = new JSDOM(html, {url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w2) {
      w2.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}}; w2.Element.prototype.scrollIntoView = () => {}; w2.scrollTo = () => {};
      w2.fetch = (u, o) => String(u).endsWith('api/health') ? Promise.resolve(new Response(JSON.stringify({ok: true, version: 'x', signin: true, user: 'Alex Kim', sign_out: '/oauth2/sign_out'}), {status: 200})) : fetch(new URL(u, base), o);
      w2.localStorage.setItem('planner.user', 'Smoke test'); instrument(w2); ld2 = new Promise(r => w2.addEventListener('load', r))}});
    const w2 = dom2.window, $2 = s => w2.document.querySelector(s); await ld2; await saved();
    $2('#acct-btn').click(); await settle();
    $2('#me').focus(); $2('#me').dispatchEvent(new w2.Event('change', {bubbles: true}));
    ok($2('#me').readOnly && $2('#me').value === 'Alex Kim' && $2('#me-n').textContent === 'Alex Kim' && $2('#avi').textContent === 'AK' && $2('#acct-btn').textContent.includes('Alex Kim, signed in') && $2('#me-h').textContent.includes('sign-in') && w2.localStorage.getItem('planner.user') === 'Smoke test', 'signed in through a proxy, Your name shows the sign-in name read only and leaves the typed one alone');
    ok($2('#acct-out')?.getAttribute('href') === '/oauth2/sign_out' && $2('#acct-out').textContent === 'Sign out', 'with --sign-out-url the account menu has Sign out, going to the proxy');
    w2.close();
    $('#acct-btn').click(); await settle();
    ok(!$('#me').readOnly && $('#me').value === 'Smoke test' && !$('#me-h').textContent.includes('sign-in') && !$('#acct-out'), 'without a sign-in proxy Your name is typed as before');
    pclick($('#tal')); await settle()}

  // The server out of reach (#686): at load the page says so in place of a plan and opens the plan once the server
  // answers; while a save fails, the account menu says so too, and saved again once it is back.
  {let ld4, down = true; const dom4 = new JSDOM(html, {url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w4) {
      w4.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}}; w4.Element.prototype.scrollIntoView = () => {}; w4.scrollTo = () => {};
      const f = pageFetch(base); w4.fetch = (u, o) => down && String(u).includes('api/') ? Promise.reject(new TypeError('Failed to fetch')) : f(u, o);
      w4.localStorage.setItem('planner.user', 'Smoke test'); instrument(w4); ld4 = new Promise(r => w4.addEventListener('load', r))}});
    const w4 = dom4.window, $4 = s => w4.document.querySelector(s), f4 = fields(w4); await ld4; await settle();
    ok($4('#unloaded [role=alert]') && $4('#unloaded h2').textContent.includes('Cannot reach the server') && $4('#unloaded-retry') && !$4('#ttl') && !$4('#views') && $4('#plans .pe')?.textContent === 'Plans not loaded.', 'with the server out of reach at load, the page says so with Try again, in place of an editable plan');
    down = false; await until(() => $4('#ttl'), 'the plans to load once the server answers', undefined, 6000);
    const name = $4('#ttl').value;
    ok(!$4('#unloaded') && $4('#plans [data-plan]') && $4('#plans .rli:is(.on,.cur) .rln')?.textContent === name, 'once the server answers, the plans load and one opens, without a reload');
    down = true; f4.typeTo($4('#ttl'), name + ' offline'); await settle();
    await until(() => /cannot reach the server/.test($4('#save')?.getAttribute('aria-label') ?? ''), 'the failed save');
    $4('#acct-btn').click(); await settle();
    ok($4('#conn')?.textContent === 'Cannot reach the server' && !/Failed to fetch/.test($4('#save').getAttribute('aria-label')), 'while saving fails, the account menu says the server cannot be reached, in plain words like the save line');
    ok($4('#savealert[role=alert]')?.textContent.startsWith('Not saved: cannot reach the server') && /Keep this tab open/.test($4('#savealert').textContent), 'while saving fails a lasting notice says so where no panel covers it, and to keep the tab open (#618)');
    down = false; await until(() => /^Saved/.test($4('#save').getAttribute('aria-label') ?? ''), 'the save once the server is back', undefined, 6000);
    ok($4('#conn')?.textContent === 'Saved on the local server' && !$4('#savealert'), 'once a save gets through, it says saved on the server again and the notice goes');
    f4.typeTo($4('#ttl'), name); await until(() => /^Saved/.test($4('#save').getAttribute('aria-label') ?? '') && $4('#ttl').value === name, 'the name put back', undefined, 2000);
    w4.close()}

  // A slow server (#639): until the plan arrives the page shows that it is loading, with no plan to type into.
  {let ld5, go; const held = new Promise(r => { go = r }); const dom5 = new JSDOM(html, {url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w5) {
      w5.ResizeObserver = class {observe() {} unobserve() {} disconnect() {}}; w5.Element.prototype.scrollIntoView = () => {}; w5.scrollTo = () => {};
      const f = pageFetch(base); w5.fetch = (u, o) => /api\/plans/.test(String(u)) ? held.then(() => f(u, o)) : f(u, o);
      w5.localStorage.setItem('planner.user', 'Smoke test'); instrument(w5); ld5 = new Promise(r => w5.addEventListener('load', r))}});
    const w5 = dom5.window, $5 = s => w5.document.querySelector(s); await ld5;
    await until(() => $5('#loading'), 'the page to start loading');
    ok($5('#loading [role=status]') && !$5('#ttl') && !$5('#views') && !$5('#add-btn') && $5('#plans [role=status]') && !$5('#plans .pe'), 'while the plans load the page shows that it is loading: no Untitled plan to type into, no "No plans yet"');
    go(); await until(() => $5('#ttl'), 'the plan to arrive');
    ok(!$5('#loading') && $5('#ttl').value === $5('#plans .rli:is(.on,.cur) .rln')?.textContent && $5('#ttl').value !== 'Untitled plan', 'then the stored plan opens in its place');
    w5.close()}
});
