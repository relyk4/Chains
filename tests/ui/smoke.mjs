// UI smoke test: starts server.py with a throwaway data folder, loads the page
// in jsdom, creates the sample plan and clicks through the main features.
//   cd tests/ui && npm install && npm test
// Dev-only: jsdom is never needed to run Relyk Chains itself.
import {JSDOM} from 'jsdom';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import net from 'node:net';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const port = await new Promise(r => {const s = net.createServer().listen(0, () => {const p = s.address().port; s.close(() => r(p))})});
const data = mkdtempSync(join(tmpdir(), 'planner-ui-'));
const py = process.platform === 'win32' ? 'python' : 'python3';
// --integrations only allows outside calls; the checks below never make one (the base URL they save is never synced).
const srv = spawn(py, [join(ROOT, 'server.py'), '--port', String(port), '--data', data, '--integrations', '--integrations-admin-token', 'smoke-admin-token'], {env: {...process.env, PLANNER_QUIET: '1'}, stdio: 'ignore'});
const base = `http://127.0.0.1:${port}/`;
let fails = 0, errors = [];
const ok = (cond, msg) => {console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++};
try {
  for (let i = 0; i < 50; i++) {try {await fetch(base + 'api/health'); break} catch {await sleep(100)}}
  const html = await (await fetch(base)).text();
  // resources:'usable' makes jsdom fetch app.css and the js/*.js files from the server.
  let loaded;
  const dom = new JSDOM(html, {url: base, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.ResizeObserver = class {observe() {}};
    w.Element.prototype.scrollIntoView = function () {w.revealed.push(this)};
    w.revealed = []; w.scrolls = []; w.scrollTo = (x, y) => w.scrolls.push([x, y]); w.scrollBy = () => {};
    w.fetch = (u, o) => fetch(new URL(u, base), o);
    w.localStorage.setItem('planner.user', 'Smoke test');
    w.sessionStorage.setItem('planner.intadmin', 'smoke-admin-token');
    w.localStorage.setItem('planner.theme', 'dark');
    w.addEventListener('error', e => errors.push(e.message));
    w.onunhandledrejection = e => errors.push(String(e.reason && e.reason.stack || e.reason));
    loaded = new Promise(r => w.addEventListener('load', r));
  }});
  const w = dom.window, d = w.document, $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
  // Plan settings live in More (decision 34).
  const planSet = () => {$('#more-btn').click(); $('#more [data-m=plan]').click()};
  await loaded; await sleep(1200);
  ok($('#conn').textContent.includes('local server'), 'page talks to the server');

  ok(!$('#more [data-m=sample]') && !$('#more [data-m=backup]') && !$('#more [data-m=csvimp]') && !$('#more [data-m=impjson]') && $('#apd #ap-sample') && $('#apd #ap-backup'), 'More holds only this plan; New sample plan and the backup sit in Settings > Plans');
  $('#ap-sample').click(); await sleep(800);
  const bars = $$('#grid .b').length;
  ok(bars > 10, `map shows task bars (${bars})`);
  ok($$('#grid path.e').length > 10, 'map draws dependency links');
  ok($$('#grid .ch').length >= 5, 'map shows step columns');
  // lines on the same bar edge fan out (#40): each gets its own end, the one from higher up on top; a lone line keeps the middle
  {const end = t => $$('#grid path.e').find(p => p.querySelector('title')?.textContent.startsWith(t + ':')).getAttribute('d').match(/-?[\d.]+/g).map(Number).slice(-2);
    const bar = c => $$('#grid .b').find(b => b.querySelector('.cd').textContent === c), mid = c => parseFloat(bar(c).style.top) + parseFloat(bar(c).style.height) / 2;
    const m = end('M1 → 1.1.2'), k = end('1.1.1 → 1.1.2');
    ok(m[0] === k[0] && m[0] === parseFloat(bar('1.1.2').style.left) && k[1] - m[1] >= 9 && m[1] < mid('1.1.2'), 'two lines into the start of 1.1.2 end an arrowhead apart, the one from higher up on top');
    ok(end('1.1.1 → 1.3.1')[1] === mid('1.3.1'), 'a lone line into a bar edge still ends at its middle');
    const xs = $$('#grid path.e').filter(p => / → M2:/.test(p.querySelector('title')?.textContent)).map(p => p.getAttribute('d').match(/-?[\d.]+/g).map(Number).at(-2)).sort((a, b) => a - b);
    ok(xs.length > 1 && Math.min(...xs.slice(1).map((x, i) => Math.abs(x - xs[i]))) >= 9, 'lines into one milestone end an arrowhead apart')}
  {const ob = $('#grid .sp.obj'); ob.querySelector('span').click(); await sleep(30);
    ok(ob.textContent === '1 of 3 features done' && $('#dr').classList.contains('open') && $('#f-name').value === 'Stand up data ingest' && $('#grid .sp.obj.on'), 'objective bracket shows its features-done count and clicking it opens the objective');
    $('#dr [data-act=close]').click(); await sleep(30)}

  // status filter
  $('#flt-btn').click(); await sleep(20);
  ok(!$('#flt').hidden, 'filter menu opens');
  const doneBars = $$('#grid .b.done').length;
  $('#flt [data-fs=done]').click(); await sleep(50);
  ok($$('#grid .b').length === bars - doneBars && $$('#grid .b.done').length === 0, 'unticking Done hides done tasks');
  ok(!$('#fltsum').hidden, 'filter summary shows');
  $('#fltsum [data-fp=all]').click(); await sleep(50);
  ok($$('#grid .b').length === bars, 'Clear shows every task again');

  // plan summary (#47): progress bar and text, a chip only for each non-zero problem; a click highlights and presses, again clears
  {const pressed = () => $$('#tal [aria-pressed=true]').map(b => b.className).sort().join(), chip = k => $(`#tal .chip.alert[data-focus=${k}]`);
    ok(/^\d+ of 22 tasks done · \d+%$/.test($('#tal .ptx').textContent) && $$('#tal .pbs').length >= 4 && $$('#tal .pbs').every(b => /^[1-9]\d* /.test(b.getAttribute('aria-label'))), 'the summary shows task progress and a bar split by status, labelled with counts');
    ok(chip('blocked') && chip('late') && $$('#tal .chip.alert b').every(b => +b.textContent > 0) && !$('#tal .aok'), 'only problems with a count show as chips');
    chip('blocked').click(); await sleep(30);
    ok(pressed() === 'chip alert a-red,pbs blocked' && $$('#grid .b.dim').length > 0 && $$('#grid .b:not(.dim)').length > 0, 'clicking a chip highlights its tasks and presses the chip and its bar part');
    chip('blocked').click(); await sleep(30);
    ok(pressed() === '' && !$('#grid .b.dim'), 'clicking it again clears the highlight');
    $('#asof-btn').click(); await sleep(30);
    ok(/^As of \w+ \d+$/.test($('#asof-btn').textContent) && $('#dr').classList.contains('open') && $('#c-asof'), 'As of in the header opens the status date in Plan settings');
    $('#dr [data-act=close]').click(); await sleep(30)}

  // editor
  $('#grid .b').click(); await sleep(50);
  ok($('#dr').classList.contains('open'), 'clicking a bar opens the editor');
  // the editor's left edge resizes it (#50): drag, keys, double-click reset; a press there isn't a click outside
  {const PE = w.PointerEvent || w.MouseEvent, at = (el, type, x) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 5}));
    const edge = $('#dr + .drh'), drw = () => d.documentElement.style.getPropertyValue('--drw'), saved = () => w.localStorage.getItem('planner.drw');
    at(edge, 'pointerdown', 580); at(edge, 'pointermove', 480); await sleep(40); at(w, 'pointerup', 480); await sleep(10);
    at(edge, 'pointerdown', 480); at(edge, 'pointerup', 480); edge.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: 480, clientY: 5})); await sleep(30);
    ok(drw() === '540px' && saved() === '540' && edge.getAttribute('aria-valuenow') === '540' && $('#dr').classList.contains('open'), 'dragging the editor edge widens it, remembers the width and keeps the editor open');
    edge.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true})); await sleep(10);
    const k = saved();
    at(edge, 'pointerdown', 580); at(edge, 'pointermove', 0); await sleep(40); at(w, 'pointerup', 0); await sleep(20);
    ok(k === '530' && saved() === String(Math.floor(w.innerWidth * .7)), 'Right arrow narrows it, and dragging stops at 70% of the window');
    for (let i = 0; i < 2; i++) {at(edge, 'pointerdown', 0); at(w, 'pointerup', 0)} await sleep(20);
    ok(drw() === '' && !saved() && edge.getAttribute('aria-valuenow') === '440', 'double-clicking the edge resets the default width')}
  $('#dr [data-act=close]').click(); await sleep(30);

  // link tags are off by default (#66): a selected item's chain and the line under the pointer still show theirs
  const press = (k, el = d) => el.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true}));
  const tags = () => $$('#grid .tp.lk'), tagsOn = () => $('#tags').getAttribute('aria-checked') === 'true';
  ok(!tags().length && !tagsOn() && !w.localStorage.getItem('planner.tags'), 'a fresh browser opens the map with link tags off');
  {const over = el => el.dispatchEvent(new (w.PointerEvent || w.MouseEvent)('pointerover', {bubbles: true})), h = $('#grid .lnh');
    over(h); const t = $('#grid .tp.lk.tgh');
    ok(tags().length === 1 && t?.dataset.li === h.dataset.li, 'with tags off, pointing at a line shows its tag');
    over(t); ok($('#grid .tp.lk.tgh') === t, 'the tag stays while the pointer moves onto it');
    over($('#grid .b')); ok(!tags().length, 'and goes when the pointer leaves the line')}
  {const ttl = $('#ttl'); ttl.focus(); press('t', ttl); ok(!tagsOn() && !tags().length, 'T does nothing while typing in a field'); ttl.blur()}

  // selecting an item shows only its dependency chain
  {const lk = t => $$('#grid path.e').find(p => p.querySelector('title')?.textContent.startsWith(t));
    $$('#grid .b').find(b => b.querySelector('.cd').textContent === '2.1.3').click(); await sleep(50);
    const at = ts => ts.map(t => `${t.dataset.li}@${t.style.left},${t.style.top}`).join(), c0 = at(tags());
    ok(c0 && tags().every(t => $(`#grid path.e[data-li="${t.dataset.li}"]`).classList.contains('cl')), 'with tags off, selecting a task shows tags on its chain\'s links only');
    press('t'); await sleep(30);
    ok(tagsOn() && w.localStorage.getItem('planner.tags') === '1' && at($$('#grid .tp.lk:not(.hid)')) === c0, 'T turns link tags on and remembers it; the chain\'s tags stay where they were');
    ok($$('#grid path.e.hid').length > 0 && $$('#grid path.e.hid.cl').length === 0 && $$('#grid .lk.hid').length > 0, 'selecting a task hides links off its chain, with their tags');
    ok(lk('2.1.1 → 2.1.3').classList.contains('cl1') && lk('3.2.2 → M6').classList.contains('cl') && !lk('3.2.2 → M6').classList.contains('cl1'), 'its direct links are boldest; a link five steps down its chain is bold');
    ok(lk('1.1.2 → 1.1.3').classList.contains('hid') && lk('3.1.3 → 3.2.2').classList.contains('hid') && $('#grid svg.edges').lastElementChild.classList.contains('cl1'), 'links next to the chain but not on it are hidden; direct links draw on top');
    ok($$('#grid .lr .chip.dir.fup').length > 0 && $$('#grid .lr .chip.dir.fdn').length > 0 && $('#grid').classList.contains('sfo'), 'chain rows are marked upstream or downstream');
    d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await sleep(50);
    ok(!$('#grid .hid, #grid .cl, #grid .chip.dir') && !$('#grid').classList.contains('sfo'), 'Esc brings the full map back')}

  // collapsing rows drops the tags of links into hidden tasks; the lines still draw to the collapsed row (tags on)
  {const shown = () => new Set($$('#grid .labels [data-id]').map(e => e.dataset.id)), n0 = tags().length, l0 = $$('#grid path.e').length;
    ok(n0 > 0, 'with tags on, the whole map shows link tags');
    $('#col').click(); await sleep(50);
    const s = shown();
    ok(tags().length > 0 && tags().length < n0 && tags().every(t => s.has(t.dataset.from) && s.has(t.dataset.lk)), 'collapsed features keep only the tags of links whose ends are both on screen');
    ok($$('#grid path.e').length > 0 && $$('#grid path.e').length < l0, 'links into collapsed features still draw to the collapsed row');
    $('#exp').click(); await sleep(50);
    ok(tags().length === n0, 'expanding brings every tag back');
    $('#tags').click(); await sleep(30);
    ok(!tagsOn() && !tags().length && w.localStorage.getItem('planner.tags') === '', 'the Link tags button turns them off again and remembers that')}

  // map zoom and full screen
  const h0 = parseFloat($('#grid .b').style.height);
  $('#zm-in').click(); await sleep(60);
  ok($('#zm-0').textContent === '110%' && parseFloat($('#grid .b').style.height) > h0 && w.localStorage.getItem('planner.mapzoom') === '1.1', 'zoom in redraws the map larger and remembers the level');
  $('#zm-0').click(); await sleep(60);
  ok($('#zm-0').textContent === '100%' && parseFloat($('#grid .b').style.height) === h0, 'reset zoom returns to 100%');
  {const tb = [...$('.toolbar').children].map(e => e.id), at = id => tb.indexOf(id);
    ok(at('flt-btn') < at('vw-btn') && at('vw-btn') < at('add-btn') && at('add-btn') < at('undo'), 'the toolbar groups what you see (Filter, View) before what you change (Add, Undo)');
    $('.tabs [data-view=gantt]').click(); await sleep(50);
    ok($('.zm>.seg').hidden && !$('#lgd-btn').hidden, 'map zoom hides off the map; the legend stays');
    $('.tabs [data-view=map]').click(); await sleep(50);
    ok(!$('.zm>.seg').hidden, 'map zoom is back on the map')}
  $('#fs-btn').click(); await sleep(20);
  ok($('#app').classList.contains('fullmap') && $('#fs-btn').getAttribute('aria-pressed') === 'true', 'Full screen hides the sidebar and header');
  d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await sleep(20);
  ok(!$('#app').classList.contains('fullmap'), 'Esc leaves full screen');
  // Work breakdown column: drag its edge, arrow keys, double-click to reset
  {const PE = w.PointerEvent || w.MouseEvent, at = (el, type, x) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 5}));
    const edge = () => $('#grid .corner .lbw'), lw = () => parseFloat($('#grid .corner').style.width);
    const w0 = lw(), dragTo = async x => {at(edge(), 'pointerdown', w0); at(edge(), 'pointermove', x); await sleep(40); at(w, 'pointerup', x); await sleep(20)};
    const dblPress = async () => {for (let i = 0; i < 2; i++) {at(edge(), 'pointerdown', 0); at(w, 'pointerup', 0)} await sleep(20)};
    await dragTo(w0 + 100);
    ok(lw() === w0 + 100 && $('#grid .labels').style.width === (w0 + 100) + 'px' && w.localStorage.getItem('planner.lbw') === String(w0 + 100), 'dragging the Work breakdown edge widens the column and remembers it');
    edge().focus(); edge().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true})); await sleep(20);
    ok(lw() === w0 + 90 && d.activeElement === edge(), 'Left arrow on the focused edge narrows the column and keeps focus');
    await dblPress();
    ok(lw() === w0 && !w.localStorage.getItem('planner.lbw'), 'double-clicking the edge resets the default width');
    await dragTo(0);
    ok(lw() === 120 && $('#grid').classList.contains('lbn'), 'the column stops at 120px and hides owners and release pills when narrow');
    await dblPress()}
  // Step widths (#53): drag one step's edge to resize only that step (saved with the plan, one undo), Shift+drag for
  // every step without its own width, arrow keys, double-click to reset, Plan settings > Reset step widths
  {const PE = w.PointerEvent || w.MouseEvent, at = (el, type, x, sh) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 5, shiftKey: !!sh}));
    const edge = i => $$('#grid .stw')[i], ws = () => $$('#grid .ch').map(c => parseFloat(c.style.width));
    const dragEdge = async (i, dx, sh) => {at(edge(i), 'pointerdown', 500, sh); at(edge(i), 'pointermove', 500 + dx, sh); await sleep(40); at(w, 'pointerup', 500 + dx, sh); await sleep(20)};
    const dbl = async (i, sh) => {for (let k = 0; k < 2; k++) {at(edge(i), 'pointerdown', 0, sh); at(w, 'pointerup', 0, sh)} await sleep(20)};
    const c0 = ws()[0], n = ws().length, box = b => [parseFloat(b.style.left), parseFloat(b.style.width)], b0 = $$('#grid .b').map(b => [b.dataset.id, ...box(b)]);
    await dragEdge(1, 60);
    ok(ws()[1] === c0 + 60 && ws().every((x, i) => i === 1 || x === c0) && $$('#grid .chart .colln').length === n + 1 && parseFloat($$('#grid .chart .colln')[2].style.left) === 2 * c0 + 60, 'dragging one step edge widens only that step, and the column lines follow');
    ok(b0.some(([, l]) => l > 2 * c0) && b0.every(([id, l, bw]) => {const [l2, w2] = box($(`#grid .b[data-id="${id}"]`)), c = Math.floor(l / c0); return c < 1 ? l2 === l && w2 === bw : c === 1 ? l2 === l && w2 === bw + 60 : l2 === l + 60 && w2 === bw}), 'its bars stretch with it and later steps\' bars shift over');
    ok(!$('#grid .ghost') && !$('#grid').classList.contains('dragging') && !w.localStorage.getItem('planner.stepw') && edge(1).getAttribute('aria-valuenow') === String(c0 + 60), 'the press starts no other drag, and the width is not a browser preference');
    $('#undo').click(); await sleep(30);
    ok(ws()[1] === c0, 'one undo puts the step back');
    await dragEdge(1, 60);
    const id = w.localStorage.getItem('planner.last'); await sleep(1300);
    const sw = (await (await fetch(base + 'api/plans/' + id)).json()).data.stepW;
    ok(sw && sw['2'] === c0 + 60 && Object.keys(sw).length === 1, 'the step\'s width is saved with the plan, by step number');
    $$('#plans [data-plan]').find(p => p.dataset.plan !== id).click(); await sleep(300);
    $(`#plans [data-plan="${id}"]`).click(); await sleep(300);
    ok(ws()[1] === c0 + 60 && ws()[0] === c0, 'it comes back after switching plans and back');
    await dragEdge(0, 20, true);
    ok(ws()[0] === c0 + 20 && ws()[1] === c0 + 60 && ws()[2] === c0 + 20 && w.localStorage.getItem('planner.stepw') === String(c0 + 20), 'Shift+drag resizes every step without its own width and remembers it in this browser');
    edge(2).focus(); edge(2).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true})); await sleep(20);
    ok(ws()[2] === c0 + 10 && ws()[3] === c0 + 20 && d.activeElement === edge(2) && edge(2).getAttribute('aria-valuenow') === String(c0 + 10), 'Left arrow on a focused step edge narrows just that step and keeps focus');
    await dbl(2);
    ok(ws()[2] === c0 + 20 && ws()[1] === c0 + 60, 'double-clicking a step edge resets that step to the default width');
    await dbl(0, true);
    ok(ws()[0] === c0 && ws()[1] === c0 + 60 && !w.localStorage.getItem('planner.stepw'), 'Shift+double-click resets the default width');
    await dragEdge(3, -1000); await dragEdge(4, 2000);
    ok(ws()[3] === 60 && ws()[4] === c0 + 2000, 'a step stops at 60px and has no maximum');
    planSet(); await sleep(30);
    ok($('#dr').textContent.includes('3 steps have their own width'), 'Plan settings counts the steps with their own width');
    $('#dr [data-act=st-reset]').click(); await sleep(30);
    ok(ws().every(x => x === c0) && $('#dr [data-act=st-reset]').disabled, 'Plan settings > Reset step widths puts every step back to the default');
    $('#dr [data-act=close]').click(); await sleep(30)}
  // Timeline: in the header between the step row and the Releases row; drag its bottom edge, arrow keys, double-click to reset
  {const PE = w.PointerEvent || w.MouseEvent, at = (el, type, y) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: 300, clientY: y}));
    ok([...$('#grid .hdr').children].map(c => c.className).join() === 'hst,tl,hrl', 'the map header shows the step row, then the timeline, then the Releases row');
    $('#grid [data-tl=toggle]').click(); await sleep(30);
    const edge = () => $('#grid .tlrz'), tb = () => $('#grid .tl .tlb'), h0 = +edge().getAttribute('aria-valuenow'), m0 = tb().style.maxHeight;
    ok(edge().getAttribute('role') === 'separator' && edge().getAttribute('aria-orientation') === 'horizontal' && m0 && !tb().style.height, 'the open timeline has a resize edge and its automatic height');
    at(edge(), 'pointerdown', 400); at(edge(), 'pointermove', 340); await sleep(40); at(w, 'pointerup', 340); await sleep(20);
    ok(tb().style.height === (h0 - 60) + 'px' && w.localStorage.getItem('planner.tlh') === String(h0 - 60) && !$('#grid .ghost') && !$('#board').classList.contains('panning'), 'dragging the timeline edge up makes it shorter, remembers the height and starts no other drag');
    edge().focus(); edge().dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true})); await sleep(20);
    ok(tb().style.height === (h0 - 50) + 'px' && d.activeElement === edge(), 'Down arrow on the focused edge makes the timeline taller and keeps focus');
    for (let i = 0; i < 2; i++) {at(edge(), 'pointerdown', 0); at(w, 'pointerup', 0)} await sleep(20);
    ok(tb().style.maxHeight === m0 && !tb().style.height && !w.localStorage.getItem('planner.tlh'), 'double-clicking the timeline edge resets the automatic height');
    $('#grid [data-tl=toggle]').click(); await sleep(30)}
  // legend: opens from the toolbar (also in full screen), trims to the view, closes with Esc or a click outside
  const shown = s => {for (let e = $(s); e; e = e.parentElement) if (w.getComputedStyle(e).display === 'none') return false; return true};
  $('#fs-btn').click(); await sleep(20);
  $('#lgd-btn').click(); await sleep(20);
  ok(!$('#lgd').hidden && $('#lgd-btn').getAttribute('aria-expanded') === 'true' && shown('#lgd .b.blocked') && shown('#lgd .tp.SF'), 'Legend opens from the toolbar in full screen with map bars and link types');
  d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await sleep(20);
  ok($('#lgd').hidden && $('#app').classList.contains('fullmap'), 'Esc closes the legend first, then full screen');
  d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await sleep(20);
  $('[data-view=gantt]').click(); await sleep(50);
  $('#lgd-btn').click(); await sleep(20);
  ok(shown('#lgd .tk.blk') && !shown('#lgd .tp.SF') && !shown('#lgd .b.blocked'), 'Legend in Gantt shows Gantt bars, not map links or bars');
  $('#tal').click(); await sleep(20);
  ok($('#lgd').hidden, 'a click outside closes the legend');
  {const k = $('#ganttv .tk[data-id]'), id = k.dataset.id; k.focus(); k.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await sleep(30);
    ok(k.tabIndex === 0 && $('#dr').classList.contains('open') && $('#dr .panel-hd h2').textContent.length && $$('#ganttv .tsum[tabindex="0"], #ganttv .tmk[tabindex="0"]').length > 1, `Enter on a focused Gantt bar opens it (${id})`);
    $('#dr [data-act=close]').click(); await sleep(30)}
  $('[data-view=map]').click(); await sleep(50);
  // milestones and externals: pin to a later gate, reset to auto, undo
  const x2 = () => $$('#grid .xk').find(e => e.title.startsWith('X2')), bar221 = () => $$('#grid .b').find(b => b.querySelector('.cd').textContent === '2.2.1').style.left;
  const left0 = bar221();
  x2().click(); await sleep(50);
  $('#dr [data-act=mvr]').click(); await sleep(50);
  ok(x2().title.includes('pinned to the gate after step 1') && $('#dr [data-act=unpin]') && bar221() !== left0, 'Later gate pins an external item and pushes what waits on it');
  $('#dr [data-act=unpin]').click(); await sleep(50);
  ok(!x2().title.includes('pinned') && !$('#dr [data-act=unpin]') && bar221() === left0, 'Reset to auto clears the pin');
  $('#undo').click(); await sleep(50);
  ok(x2().title.includes('pinned'), 'undo restores the pin');
  $('#undo').click(); await sleep(50);
  $('#dr [data-act=close]').click(); await sleep(30);

  // draw links: drag from an edge handle onto another item; the two edges give the type
  const barOf = c => $$('#grid .b').find(b => b.querySelector('.cd').textContent === c);
  const PE = w.PointerEvent || w.MouseEvent, fire = (el, type, x, y) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y}));
  // jsdom has no layout, so the chart sits at 0,0 and chart coordinates are client coordinates.
  const edgeAt = (b, side) => [parseFloat(b.style.left) + (side === 'S' ? 4 : parseFloat(b.style.width) - 4), parseFloat(b.style.top) + parseFloat(b.style.height) / 2];
  const startLink = (from, side) => {fire(barOf(from), 'pointerover'); const h = $(`#grid .lkh[data-side=${side}]`); fire(h, 'pointerdown', parseFloat(h.style.left), parseFloat(h.style.top)); return h};
  const drawLink = (from, fs, to, ts) => {const h = startLink(from, fs), [x, y] = edgeAt(barOf(to), ts); fire(h, 'pointermove', x, y); const lab = $('#grid .lkt')?.textContent || ''; fire(h, 'pointerup', x, y); return lab};
  fire(barOf('2.1.1'), 'pointerover');
  ok($$('#grid .lkh').length === 2, 'hovering a bar shows a link handle on each edge');
  const pred = barOf('2.1.1').dataset.id;
  for (const [fs, ts] of [['F', 'S'], ['S', 'S'], ['F', 'F'], ['S', 'F']]) {
    const lab = drawLink('2.1.1', fs, '3.1.1', ts); await sleep(30);
    ok(lab.startsWith(fs + ts) && $('#lt-' + pred)?.value === fs + ts, `dragging ${fs === 'S' ? 'start' : 'end'} to ${ts === 'S' ? 'start' : 'end'} draws a ${fs + ts} link and opens it in the editor`);
    $('#undo').click(); await sleep(30);
    ok(!$('#dep-' + pred), `undo removes the drawn ${fs + ts} link`);
  }
  $('#dr [data-act=close]').click(); await sleep(30);
  ok(drawLink('1.1.2', 'F', '1.1.1', 'S') === 'Would make a loop' && $('#toast').textContent.includes('loop') && !$('#dr').classList.contains('open'), 'a link that would loop is refused');
  ok(drawLink('1.1.1', 'F', '1.1.2', 'S') === 'Already linked' && !$('#dr').classList.contains('open'), 'a duplicate link is refused');
  {const h = startLink('2.1.1', 'F'), [x, y] = edgeAt(barOf('3.1.1'), 'S'); fire(h, 'pointermove', x, y);
    d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); fire(h, 'pointerup', x, y); await sleep(30);
    ok(!$('#grid .lkd') && !$('#dr').classList.contains('open'), 'Esc cancels drawing a link')}
  {const b = barOf('2.1.4'), l0 = b.style.left, x = parseFloat(b.style.left) + parseFloat(b.style.width) / 2, y = parseFloat(b.style.top) + 5, cw = parseFloat($('#grid .ch').style.width);
    fire(b, 'pointerdown', x, y); fire(b, 'pointermove', x + cw, y); fire(b, 'pointerup', x + cw, y); await sleep(30);
    ok(barOf('2.1.4').style.left !== l0 && $('#toast').textContent.includes('pinned to step'), 'dragging the middle of a bar still moves it');
    $('#undo').click(); await sleep(30)}
  // The views scroll with the page (#51): no view is a vertical scroll box of its own. Sideways the map slides
  // with a transform on #grid. jsdom has no layout, so the map is made wider than its (zero-width) box for these checks.
  const sx = () => -parseFloat($('#grid').style.transform.replace('translateX(', '')) || 0;
  ok(['#board', '#gridv', '#ganttv'].every(s => {const c = w.getComputedStyle($(s)); return !/auto|scroll|hidden/.test(c.overflow + c.overflowY)}), 'map, grid and Gantt have no vertical scroll box of their own');
  Object.defineProperty($('#grid'), 'offsetWidth', {configurable: true, get: () => 3000});
  // pan: drag empty map space to slide the map sideways and scroll the page; a click after a pan does nothing, a plain click still closes the editor
  {const bd = $('#board'), bg = () => $('#grid .rbg'), bar = $('#board .hsb');
    $('#grid .b').click(); await sleep(30);
    bar.scrollLeft = 100; bar.dispatchEvent(new w.Event('scroll')); w.scrolls.length = 0;
    ok(!bar.hidden && sx() === 100 && ['.labels', '.corner'].every(s => $('#grid ' + s).style.transform === 'translateX(100px)'), 'the scrollbar under a wide map slides it sideways, with the Work breakdown column pinned');
    fire(bg(), 'pointerdown', 300, 200); fire(bg(), 'pointermove', 260, 170); fire(bd, 'pointerup', 260, 170); bg().click(); await sleep(30);
    ok(sx() === 140 && bar.scrollLeft === 140 && w.scrolls.at(-1)?.[1] === 30 && $('#dr').classList.contains('open'), 'dragging empty map space pans the map sideways and the page up and down, and does not close the editor');
    fire(bg(), 'pointerdown', 300, 200); fire(bg(), 'pointerup', 300, 200); bg().click(); await sleep(30);
    ok(sx() === 140 && !$('#dr').classList.contains('open'), 'a click on empty map space without dragging still closes the editor');
    const b = barOf('2.1.4'), l0 = b.style.left;
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', {code: 'Space', key: ' ', bubbles: true}));
    fire(b, 'pointerdown', 300, 200); fire(b, 'pointermove', 200, 200); fire(bd, 'pointerup', 200, 200); await sleep(30);
    d.body.dispatchEvent(new w.KeyboardEvent('keyup', {code: 'Space', key: ' ', bubbles: true}));
    ok(sx() === 240 && barOf('2.1.4').style.left === l0 && !$('#grid .ghost'), 'holding Space and dragging a bar pans instead of moving it');
    const wheel = o => {const e = new w.WheelEvent('wheel', {bubbles: true, cancelable: true, ...o}); bg().dispatchEvent(e); return e};
    ok(wheel({deltaX: 60}).defaultPrevented && sx() === 300, 'a sideways trackpad swipe slides the map, not the page');
    ok(wheel({deltaY: 50, shiftKey: true}).defaultPrevented && sx() === 350, 'Shift+wheel slides the map sideways');
    ok(!wheel({deltaY: 50}).defaultPrevented && sx() === 350, 'a plain wheel is left to scroll the page');
    wheel({deltaX: 60, ctrlKey: true}); await sleep(30);
    ok(sx() === 350, 'Ctrl+wheel zooms and does not slide the map');
    $('#grid .b').click(); await sleep(30); const sx0 = sx(); $('#dr [data-act=close]').click(); await sleep(30);
    ok(sx0 === 350 && sx() === 350, 'redrawing the map keeps its sideways place');
    $('#tags').click(); await sleep(30);
    w.revealed.length = 0; const tg = $$('#grid .tp.lk').find(t => $(`#grid .b[data-id="${t.dataset.lk}"]`)); tg.click(); await sleep(30);
    ok(w.revealed.some(e => e.matches(`#grid .b[data-id="${tg.dataset.lk}"]`)), 'a link tag scrolls the page to the bar it points at');
    $('#dr [data-act=close]').click(); $('#tags').click(); await sleep(30)}
  // nudge lines: drag a piece of a line across; it stops at its limits, is saved with the plan, and
  // a double-click, the editor's Reset and More > Reset all line positions put it back
  {const pathOf = t => $$('#grid path.e').find(p => p.querySelector('title')?.textContent.startsWith(t + ':'));
    const lblOf = h => $(`#grid path.e[data-li="${h.dataset.li}"] title`).textContent.split(':')[0];
    const hitOf = (t, k) => $(`#grid .lnh[data-li="${pathOf(t).dataset.li}"][data-k=${k}]`), at = (t, k, a) => +hitOf(t, k).getAttribute(a);
    const toTask = h => {const t = lblOf(h).split(' → ')[1]; return $(`#grid path.e[data-li="${h.dataset.li}"]`).classList.contains('FS') && barOf(t) ? t : null};
    const click = el => el.dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
    const drag = (el, dx, dy) => {fire(el, 'pointerdown', 100, 100); fire(el, 'pointermove', 100 + dx, 100 + dy); fire(el, 'pointerup', 100 + dx, 100 + dy); click(el)};
    const dbl = el => {for (let i = 0; i < 2; i++) {fire(el, 'pointerdown', 100, 100); fire(el, 'pointerup', 100, 100); click(el)}};
    const open = () => $('#dr').classList.contains('open'), sl = sx(); w.scrolls.length = 0;
    const hx = $$('#grid .lnhs .lnh[data-k=x]').find(toTask), L = lblOf(hx), T = toTask(hx), d0 = pathOf(L).getAttribute('d'), x0 = at(L, 'x', 'x1');
    drag(hx, -8, 0); await sleep(30);
    const x1 = at(L, 'x', 'x1'), d1 = pathOf(L).getAttribute('d');
    ok(x1 < x0 && d1 !== d0 && sl > 0 && sx() === sl && !w.scrolls.length && !open() && !$('#grid .ghost'), 'dragging a line\'s channel moves it left, without panning, moving a bar or opening the editor');
    drag(hitOf(L, 'x'), 400, 0); await sleep(30);
    ok(at(L, 'x', 'x1') <= parseFloat(barOf(T).style.left) - 9, 'a channel stops before the bar it enters');
    $('#undo').click(); await sleep(30);
    ok(at(L, 'x', 'x1') === x1 && pathOf(L).getAttribute('d') === d1, 'one undo reverts one drag');
    const b = barOf(T), top = parseFloat(b.style.top), hgt = parseFloat(b.style.height);
    drag(hitOf(L, 'e'), 0, 100); await sleep(30);
    ok(at(L, 'e', 'y1') > top + hgt / 2 && at(L, 'e', 'y1') < top + hgt, 'the end of a line moves down but stays on its bar');
    const d2 = pathOf(L).getAttribute('d'), id = w.localStorage.getItem('planner.last'); await sleep(1300);
    const nz = (await (await fetch(base + 'api/plans/' + id)).json()).data.items.flatMap(i => i.deps).filter(l => l.nudge);
    ok(nz.length === 1 && nz[0].nudge.x < 0 && nz[0].nudge.e > 0 && $('#save').textContent.startsWith('Saved'), 'the nudges are saved with the plan when the drag ends');
    $$('#plans [data-plan]').find(p => p.dataset.plan !== id).click(); await sleep(300);
    $(`#plans [data-plan="${id}"]`).click(); await sleep(300);
    ok(pathOf(L)?.getAttribute('d') === d2, 'nudged lines come back where they were after switching plans and back');
    dbl(hitOf(L, 'x')); await sleep(30);
    ok(at(L, 'x', 'x1') === x0 && pathOf(L).getAttribute('d') !== d0, 'double-clicking a moved piece puts only that piece back');
    click(barOf(T)); await sleep(30);
    ok($$('#grid .lnh').length > 0 && $$('#grid .lnh').every(h => !$(`#grid path.e[data-li="${h.dataset.li}"]`).classList.contains('hid')), 'with an item selected, only lines on its chain can be grabbed');
    ok($('#dr [data-unnudge]')?.parentNode.textContent.startsWith('Line position: adjusted'), 'the link in the editor says its line position is adjusted');
    $('#dr [data-unnudge]').click(); await sleep(30);
    ok(pathOf(L).getAttribute('d') === d0 && !$('#dr [data-unnudge]'), 'Reset in the editor puts the line back on automatic routing');
    $('#dr [data-act=close]').click(); await sleep(30);
    drag(hitOf(L, 'x'), -8, 0); await sleep(30);
    $('#unnudge').click(); await sleep(30);
    ok($('#vwl #unnudge') && pathOf(L).getAttribute('d') === d0 && $('#toast').textContent.includes('automatic routing'), 'View > Reset line positions puts every line back');
    $('#undo').click(); await sleep(30);
    ok(pathOf(L).getAttribute('d') !== d0, 'undo brings the reset lines back');
    $('#unnudge').click(); await sleep(30)}
  delete $('#grid').offsetWidth;
  // reorder rows: drag a Work breakdown row up or down (no layout in jsdom: row i spans y = i*42 to (i+1)*42)
  {const rows = () => $$('#grid .labels > .lr'), row = c => rows().find(r => r.querySelector('.cd')?.textContent === c), yOf = c => rows().indexOf(row(c)) * 42;
    const name = c => row(c).querySelector('.nm').textContent, n1 = name('1.1.1'), n2 = name('1.1.2'), open = () => $('#dr').classList.contains('open');
    // The pointerup and click go to whatever row is under the pointer by then (Esc redraws the rows).
    const dragRow = (c, y, esc) => {const r = row(c); fire(r, 'pointerdown', 20, yOf(c) + 21); fire(r, 'pointermove', 20, y); const hint = $('#grid .rdl')?.textContent || '';
      if (esc) d.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); fire(r.isConnected ? r : row(c), 'pointerup', 20, y); row(c).click(); return hint};
    let hint = dragRow('1.1.1', yOf('1.1.2') + 40); await sleep(30);
    ok(hint === 'Move to after 1.1.2' && name('1.1.1') === n2 && name('1.1.2') === n1 && !$('#grid .rdl') && !open(), 'dragging a task row below the next one swaps their outline numbers without opening the editor');
    $('#undo').click(); await sleep(30);
    ok(name('1.1.1') === n1 && name('1.1.2') === n2, 'one undo puts the dragged row back');
    hint = dragRow('1.1.1', yOf('1.2.1') + 40); await sleep(30);
    ok(hint === 'Move to after 1.2.1' && name('1.2.2') === n1 && name('1.1.1') === n2, 'a task row dropped among another feature\'s tasks moves into that feature');
    $('#undo').click(); await sleep(30);
    hint = dragRow('1.1.1', yOf('1') + 10); await sleep(30);
    ok(hint.startsWith('Not here') && name('1.1.1') === n1, 'a task row dropped at objective level is refused');
    hint = dragRow('1.1.1', yOf('1.1.2') + 40, true); await sleep(30);
    ok(name('1.1.1') === n1 && !$('#grid .rdl') && !open(), 'Esc cancels a row drag');
    row('1.1.2').click(); await sleep(30); $('#dr [data-act=up]').click(); await sleep(30);
    ok(open() && name('1.1.1') === n2, 'a plain click on a row opens the editor, and Move up still works');
    $('#undo').click(); $('#dr [data-act=close]').click(); await sleep(30)}

  // grid and gantt
  $('[data-view=grid]').click(); await sleep(50);
  ok($$('#gridv tbody tr').length > 20, 'grid view renders rows');
  $('[data-view=gantt]').click(); await sleep(50);
  ok($('#ganttv').innerHTML.length > 1000, 'gantt view renders');
  $('[data-view=map]').click(); await sleep(50);

  // Item IDs: ticket keys in place of outline numbers for features and tasks
  {const bar = c => $$('#grid .b').find(b => b.querySelector('.cd').textContent === c), row = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c);
    row('1.1.2').click(); await sleep(30);
    const k = $('#f-key'); k.focus(); k.value = 'UDM-1031'; k.dispatchEvent(new w.Event('input', {bubbles: true})); await sleep(300);
    $('#dr [data-act=close]').click(); await sleep(30);
    planSet(); await sleep(30);
    ok($('#dr').classList.contains('open') && $('#c-ids'), 'Settings opens the plan settings');
    const s = $('#c-ids'); s.value = 'key'; s.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(50);
    ok(bar('UDM-1031') && !bar('1.1.2') && !row('UDM-1031').querySelector('.ky') && row('1') && row('M1'), 'Ticket keys shows a task\'s key in place of its outline number; objectives and milestones keep theirs');
    $('#dr [data-act=close]').click(); $('[data-view=grid]').click(); await sleep(50);
    const td = () => $$('#gridv td[data-k=deps]').find(t => t.parentNode.querySelector('.gcd')?.textContent === '1.1.3');
    ok(td().textContent === 'UDM-1031 FF', 'grid dependencies show the key');
    td().dispatchEvent(new w.MouseEvent('dblclick', {bubbles: true})); await sleep(20);
    const inp = td().querySelector('input'); inp.value = 'udm-1031 ss'; inp.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); await sleep(50);
    ok(td().textContent === 'UDM-1031 SS', 'typing a key and link type in the grid links to it');
    $('[data-view=map]').click(); planSet(); await sleep(30);
    const s2 = $('#c-ids'); s2.value = 'outline'; s2.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(50);
    ok(bar('1.1.2') && row('1.1.2').querySelector('.ky')?.textContent === 'UDM-1031', 'Outline numbers brings the numbers back');
    $('#dr [data-act=close]').click(); for (let i = 0; i < 4; i++) $('#undo').click(); await sleep(50)}

  // Ticket link address: keys become links that open in a new tab; clearing it makes them plain text again
  {const row = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c), ky = () => row('1.1.2').querySelector('.ky');
    const tkt = () => $$('#gridv td[data-k=key]').find(t => t.parentNode.querySelector('.gcd')?.textContent === '1.1.2');
    const setAddr = async v => {planSet(); await sleep(30); const a = $('#c-tku'); a.focus(); a.value = v; a.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(50); $('#dr [data-act=close]').click(); await sleep(30)};
    const noNav = e => {if (e.target.closest?.('a[href]')) e.preventDefault()}; w.addEventListener('click', noNav, true);
    row('1.1.2').click(); await sleep(30);
    const k = $('#f-key'); k.focus(); k.value = 'UDM-1031'; k.dispatchEvent(new w.Event('input', {bubbles: true})); await sleep(300);
    ok(ky()?.tagName === 'SPAN' && !$('#f-tkl a') && $('#f-tkl [data-cal]'), 'with no ticket link address a key stays plain text');
    $('#dr [data-act=close]').click(); await sleep(30);
    await setAddr('https://jira.example/browse/');
    ok(ky()?.tagName === 'A' && ky().href === 'https://jira.example/browse/UDM-1031' && ky().target === '_blank', 'setting the address makes the key a link on the map that opens in a new tab');
    ky().click(); await sleep(30);
    ok(!$('#dr').classList.contains('open'), 'clicking a ticket link on the map does not open the editor');
    $('[data-view=grid]').click(); await sleep(50);
    ok(tkt().querySelector('a')?.href === 'https://jira.example/browse/UDM-1031' && $$('#gridv td[data-k=key] a').some(a => a.href === 'https://jira.example/browse/PLAT-412'), 'grid Ticket column links keys, external references included');
    $('[data-view=map]').click(); await sleep(50);
    row('1.1.2').click(); await sleep(30);
    ok($('#f-tkl a')?.href === 'https://jira.example/browse/UDM-1031', 'the editor links the key');
    const u = $('#f-url'); u.focus(); u.value = 'https://other.example/t/1'; u.dispatchEvent(new w.Event('input', {bubbles: true})); await sleep(300);
    ok($('#f-tkl a')?.href === 'https://other.example/t/1' && ky().href === 'https://other.example/t/1', 'a link override replaces the address for that item');
    u.value = 'javascript:alert(1)'; u.dispatchEvent(new w.Event('input', {bubbles: true})); await sleep(300);
    ok(!$('#f-tkl a') && $('#f-tkl').textContent.includes('Only http') && ky().href === 'https://jira.example/browse/UDM-1031', 'a non-http override is refused and the address is used');
    $('#dr [data-act=close]').click(); await sleep(30);
    await setAddr('ftp://jira.example/');
    ok(ky()?.tagName === 'SPAN', 'a non-http address makes no links');
    await setAddr('');
    ok(ky()?.tagName === 'SPAN' && !$('#grid .lr a'), 'clearing the address turns keys back into plain text');
    w.removeEventListener('click', noNav, true); for (let i = 0; i < 5; i++) $('#undo').click(); await sleep(50)}

  // Task box width and label (#53): fixed-width bars sit at the start of their step and keep their width when it widens;
  // the lines spread into the free room after them and can be nudged across it; bars can show just the ticket key
  {const bar = c => $$('#grid .b').find(b => b.title.startsWith(c + ' ')), box = b => [parseFloat(b.style.left), parseFloat(b.style.width)];
    const ws = () => $$('#grid .ch').map(c => parseFloat(c.style.width)), c0 = ws()[0];
    const setPlan = async (sel, v) => {if (!$(sel)) {planSet(); await sleep(30)} const s = $(sel); s.focus(); s.value = v; s.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(50)};
    await setPlan('#c-tw', 'fixed');
    ok($('#c-twpx')?.value === '140' && $$('#grid .b').every(b => box(b)[1] === 140), 'Task box width: Fixed makes every task bar 140px wide');
    await setPlan('#c-twpx', '100');
    ok($$('#grid .b').every(b => box(b)[1] === 100 && (box(b)[0] - 14) % c0 === 0), 'a fixed width can be changed, and each bar sits at the start of its step');
    $('#dr [data-act=close]').click(); await sleep(30);
    const pathOf = t => $$('#grid path.e').find(p => p.querySelector('title')?.textContent.startsWith(t + ':'));
    const hx = t => $(`#grid .lnh[data-li="${pathOf(t).dataset.li}"][data-k=x]`), xOf = t => +hx(t).getAttribute('x1');
    const [l1] = box(bar('1.1.1')), [l2] = box(bar('1.1.2')), ci = Math.round((l2 - 14) / c0), gate = () => box(bar('1.1.2'))[0] - 14;
    ok(ci > 0 && l2 > l1 && xOf('1.1.1 → 1.1.2') > gate() - 14, '1.1.1 → 1.1.2 turns in the gap before 1.1.2\'s step');
    const at = (el, type, x, y) => el.dispatchEvent(new PE(type, {bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y ?? 5}));
    {const e = $$('#grid .stw')[ci - 1]; at(e, 'pointerdown', 500); at(e, 'pointermove', 800); await sleep(40); at(w, 'pointerup', 800); await sleep(30)}
    ok(ws()[ci - 1] === c0 + 300 && $$('#grid .b').every(b => box(b)[1] === 100) && box(bar('1.1.1'))[0] === l1, 'widening a step leaves fixed bars their width and place');
    const free = $$('#grid .lnhs .lnh[data-k=x]').map(h => +h.getAttribute('x1')).filter(x => x > l1 + 100 && x < gate() - 14);
    ok(free.length > 0, `automatic routing uses the free room after the bars, not only the gap at the step border (${free.length} lines)`);
    const L = '1.1.1 → 1.1.2', x0 = xOf(L), h = hx(L);
    at(h, 'pointerdown', 100, 100); at(h, 'pointermove', -300, 100); at(h, 'pointerup', -300, 100); h.dispatchEvent(new w.MouseEvent('click', {bubbles: true})); await sleep(30);
    ok(xOf(L) < x0 - 150 && xOf(L) < gate() - 40 && xOf(L) >= l1 + 100 + 9, 'a line can be nudged into the free room, stopping just after the bar it leaves');
    const row = $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === '1.1.2'), nm = row.querySelector('.nm').textContent;
    row.click(); await sleep(30);
    const k = $('#f-key'); k.focus(); k.value = 'UDM-1031'; k.dispatchEvent(new w.Event('input', {bubbles: true})); await sleep(300);
    $('#dr [data-act=close]').click(); await sleep(30);
    await setPlan('#c-tl', 'key'); $('#dr [data-act=close]').click(); await sleep(30);
    ok(bar('1.1.2')?.textContent === 'UDM-1031' && bar('1.1.2').title.includes(nm) && bar('1.1.1').textContent === '1.1.1', 'Task box shows: Ticket key only shows the key, or the ID when a task has none; the name stays in the tooltip');
    for (let i = 0; i < 6; i++) $('#undo').click(); await sleep(50);
    ok(box(bar('1.1.2'))[1] === c0 - 28 && bar('1.1.2').textContent === '1.1.2' + nm && ws().every(x => x === c0), 'undo brings back bars that fill their step and show ID and name')}

  // releases: own tab, a page per release, and links in the left rail
  $('[data-view=rel]').click(); await sleep(50);
  ok(!$('#relv').hidden && $$('#relv .rr').length === 3, 'Releases tab lists the releases');
  $('#relv .rr').click(); await sleep(50);
  ok($('#relv .relp h2')?.textContent === 'R0 Foundations' && $$('#relv .relp-t tbody tr').length > 0, 'clicking a release opens its page with its tasks');
  $$('#rail-rel-l [data-rp]')[2].click(); await sleep(50);
  ok($('#relv .relp h2')?.textContent === 'R1 Ingest MVP' && $('#rail-rel-l .on')?.dataset.rp === $$('#rail-rel-l [data-rp]')[2].dataset.rp, 'a release in the sidebar opens its page');
  $('#relv [data-act=rel-map]').click(); await sleep(50);
  ok(!$('#board').hidden && $('#dr').classList.contains('open') && $('#f-rdue'), 'Show on map focuses the release on the map');
  $('#dr [data-act=close]').click(); await sleep(30);
  // releases on the map (#45): a triangle per release with tasks in the pinned header, none in the step headers
  ok($$('#grid .hdr .rmk').length === 3 && $$('#grid .chart .rgl').length === 3 && $('#grid .rlh .ow')?.textContent === '1 of 3 released' && !$$('#grid .ch').some(c => c.textContent.includes('R0 Foundations')), 'the map header shows a triangle per release, each with its line down the map, and no release text in the step headers');
  $('#grid .rmk.planned').click(); await sleep(50);
  // a selected release (#70): its unfinished work and everything still open that it waits on stay lit, its done tasks quieter
  {const bar = c => $$('#grid .b').find(b => b.title.startsWith(c + ' ')), row = c => $$('#grid .lr[data-id]').find(r => r.querySelector('.cd')?.textContent === c), lit = $$('#grid .b:not(.dim)');
    ok($('#dr').classList.contains('open') && $('#f-name').value === 'R2 Query API' && $('#grid .rmk.on') && $('#grid .rgl.on') && lit.length > 0 && lit.every(b => b.title.includes(', R2 Query API') || b.classList.contains('rpre')) && $$('#grid .b.dim').length > 0 && $('#grid').classList.contains('sfo'), 'clicking a release triangle opens it, keeps its work and what it waits on lit and greys out the rest');
    ok(!bar('1.2.2').classList.contains('dim') && bar('1.2.2').classList.contains('rpre') && row('1.2.2').querySelector('.chip.dir.rpre') && !$$('#grid .mk').find(m => m.title.startsWith('M4 ')).classList.contains('dim') && row('M4').querySelector('.chip.dir.rpre'), 'outside work and milestones the release waits on stay lit and are marked Needed');
    ok(bar('2.1.1').classList.contains('rdn') && !bar('2.1.1').classList.contains('dim') && !bar('2.1.2').classList.contains('rdn') && bar('1.1.1').classList.contains('dim'), 'done tasks in the release show quieter, unrelated ones greyed out');
    ok($$('#grid .e.hid').length > 0 && $$('#grid .e:not(.hid)').length > 0 && !$('#grid .e.dim'), 'only links between highlighted items show');
    ok($$('#grid .rmn').find(s => s.textContent.includes('R2 Query API')).textContent.includes('· 8 left') && /8 tasks left in the release · 6 prerequisites outside it · 2 milestones not reached · 4 externals not delivered/.test($('#dr .info').textContent), 'the release label and editor say what is left (' + $('#dr .info').textContent + ')');
    $('#rl-up').click(); await sleep(30);
    ok($('#rl-up').getAttribute('aria-expanded') === 'true' && $$('#dr .ilist')[0].querySelectorAll('.irow').length === 6 && $$('#dr .ilist')[0].textContent.includes('1.2.2'), 'a part of what is left lists its items');
    const n0 = $$('#grid .lr[data-id]').length;
    $('#f-rhide').click(); await sleep(50);
    ok($('#f-rhide').checked && $$('#grid .lr[data-id]').length < n0 && !row('1.1.1') && row('1.2.2') && row('2.1.1') && !$('#grid .b.dim'), 'Hide the rest leaves only the rows with the release\'s work and what it waits on');
    $('#dr [data-act=close]').click(); await sleep(30);
    ok($$('#grid .lr[data-id]').length === n0 && !$('#grid .b.dim') && !$('#grid .b.rpre'), 'closing the release brings every row back');
    $('#grid .rmk.planned').click(); await sleep(50);
    ok(!$('#f-rhide').checked && $$('#grid .lr[data-id]').length === n0, 'Hide the rest is off again when the release is reselected');}
  $('#dr [data-act=close]').click(); await sleep(30);
  $('#grid .rlh').click(); await sleep(30);
  ok($$('#grid .rmk').length === 3 && !$('#grid .rml') && $('#grid .rlh').getAttribute('aria-expanded') === 'false', 'the Releases row collapses to its triangles');
  $('#grid .rlh').click(); await sleep(30);
  ok($$('#grid .rml').length > 0, 'and expands again');
  {const r0 = () => $('#grid .rmk.released'), x0 = parseFloat(r0().style.left);
    r0().click(); await sleep(50);
    $('#dr [data-act=rg-r]').click(); await sleep(50);
    ok(parseFloat(r0().style.left) > x0 && $('#dr [data-act=rg-x]') && $('#dr').textContent.includes('Pinned to the gate after step 3'), 'Later gate pins a release triangle one gate on');
    $('#dr [data-act=rg-x]').click(); await sleep(50);
    ok(parseFloat(r0().style.left) === x0 && !$('#dr [data-act=rg-x]'), 'Reset to auto puts it back where its last task lands');
    $('#dr [data-act=close]').click(); await sleep(30)}

  // Add menu, keyboard first
  const key = k => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true}));
  $('#add-btn').focus(); key('ArrowDown'); await sleep(20);
  ok(!$('#add').hidden && d.activeElement === $('#add [data-add=obj]'), 'ArrowDown opens the Add menu on its first item');
  key('ArrowDown'); key('ArrowDown'); key('ArrowDown'); key('ArrowDown');
  ok(d.activeElement === $('#add [data-add=ext]'), 'arrow keys move through the Add menu');
  key('Home'); key('ArrowUp');
  ok(d.activeElement === $('#add [data-add=rel]'), 'arrow keys wrap around');
  key('Escape'); await sleep(20);
  ok($('#add').hidden && d.activeElement === $('#add-btn'), 'Esc closes the Add menu and returns focus');
  const objs = $$('#grid .lr.obj').length;
  $('#add-btn').click(); await sleep(20);
  $('#add [data-add=obj]').click(); await sleep(50);
  ok($('#add').hidden && $$('#grid .lr.obj').length === objs + 1 && d.activeElement === $('#f-name'), 'Add > Objective adds one and opens its editor');
  $('#undo').click(); await sleep(50);
  $('#add-btn').click(); await sleep(20);
  $('#add [data-add=rel]').click(); await sleep(50);
  ok(!$('#relv').hidden && $('#relv .relp h2')?.textContent === 'R4' && $('#rail-rel-n').textContent === '4', 'Add > Release opens the new release page');
  $('#undo').click(); await sleep(50);
  ok($('#relv .relp') === null && $$('#relv .rr').length === 3, 'undoing it returns to the release list');
  $('[data-view=map]').click(); await sleep(50);
  // "+" on objective and feature rows; Add > Task and Feature go under the selection
  {const lc = r => r.querySelector('.cd').textContent, feat = $$('#grid .lr.feat')[1], fc = lc(feat), bars0 = $$('#grid .b').length;
    const plus = feat.querySelector('.lra');
    ok(plus && plus.getAttribute('aria-label') === `Add task to ${fc} ${feat.querySelector('.nm').textContent}` && !$('#grid .lr.task .lra'), 'feature rows have a labelled "+", task rows do not');
    plus.click(); await sleep(50);
    const rows = $$('#grid .lr'), nr = $('#grid .lr.on'), next = rows[rows.indexOf(nr) + 1];
    ok($$('#grid .b').length === bars0 + 1 && nr?.classList.contains('task') && lc(nr).startsWith(fc + '.') && !(next?.classList.contains('task') && lc(next).startsWith(fc + '.')) && d.activeElement === $('#f-name') && $('#f-name').value === 'New task', '"+" on a feature adds a task at its end and opens it with the name focused');
    $('#undo').click(); await sleep(50);
    ok($$('#grid .b').length === bars0 && !$('#grid .lr.on') && !$('#dr').classList.contains('open'), 'one undo removes the new task');
    const feats0 = $$('#grid .lr.feat').length;
    $('#grid .lr.obj .lra').click(); await sleep(50);
    ok($$('#grid .lr.feat').length === feats0 + 1 && $('#grid .lr.feat.on') && $('#f-name').value === 'New feature', '"+" on an objective adds a feature');
    $('#undo').click(); await sleep(50);
    $$('#grid .b').find(b => lc(b) === '2.2.1').click(); await sleep(50);
    $('#add-btn').click(); await sleep(20);
    ok($('#add [data-add=task] .msub').textContent.startsWith('In 2.2 ') && $('#add [data-add=feat] .msub').textContent.startsWith('In 2 '), 'Add > Task and Feature name where they will go');
    $('#add [data-add=task]').click(); await sleep(50);
    ok(lc($('#grid .lr.on')).startsWith('2.2.') && $('#f-parent').selectedOptions[0].textContent.startsWith('2.2 '), 'Add > Task adds to the selected task\'s feature');
    $('#undo').click(); await sleep(50);
    $('#flt-btn').click(); await sleep(20); $('#flt [data-fs=ready]').click(); await sleep(50);
    $('#grid .lr.feat .lra').click(); await sleep(50);
    ok($('#grid .lr.task.on') && !$('#toast').hidden && $('#toast').textContent.includes('filter'), 'a task the filter would hide still shows, with a note');
    $('#undo').click(); await sleep(50); $('#fltsum [data-fp=all]').click(); await sleep(50)}

  // milestones and externals shown under an objective or feature
  {const codes = sel => $$(sel).map(r => r.querySelector('.cd, .gcd')?.textContent), at = (l, c) => l.indexOf(c);
    const setSel = (id, v) => {const s = $(id); s.focus(); s.value = v; s.dispatchEvent(new w.Event('change', {bubbles: true}))};
    const row = c => $$('#grid .lr').find(r => r.querySelector('.cd')?.textContent === c), tallies = () => $('#tal').textContent;
    let m = codes('#grid .lr');
    ok(at(m, 'X5') > at(m, '1.2.3') && at(m, 'X5') < at(m, '1.3') && row('X5').style.paddingLeft === row('1.2.1').style.paddingLeft, 'the sample shows X5 under feature 1.2, indented like a task');
    const t0 = tallies(), left0 = barOf('2.2.1').style.left, n0 = $$('#grid path.e').length;
    row('X2').click(); await sleep(30);
    setSel('#f-parent', row('2.2').dataset.id); await sleep(50);
    m = codes('#grid .lr');
    ok(at(m, 'X2') > at(m, '2.2.3') && at(m, 'X2') < at(m, '3') && row('X2').style.paddingLeft === row('2.2.1').style.paddingLeft, 'Show under moves an external to the end of a feature');
    ok(tallies() === t0 && barOf('2.2.1').style.left === left0 && $$('#grid path.e').length === n0, 'placement leaves steps, tallies and links unchanged');
    $('[data-view=grid]').click(); await sleep(30);
    m = codes('#gridv tbody tr');
    ok(at(m, 'X2') > at(m, '2.2.3') && at(m, 'X2') < at(m, '3'), 'the grid shows it under the same feature');
    $('[data-view=gantt]').click(); await sleep(30);
    m = codes('#ganttv .tll');
    ok(at(m, 'X2') > at(m, '2.2.3') && at(m, 'X2') < at(m, '3.1'), 'the Gantt shows it under the same feature');
    $('[data-view=map]').click(); await sleep(30);
    row('2.2').querySelector('[data-tog]').click(); await sleep(30);
    {const ri = $$('#grid .labels > .lr').indexOf(row('2.2')), rh = parseFloat(row('2.2').style.height);
      ok(!row('X2') && $$('#grid .xk').some(e => e.title.startsWith('X2') && Math.abs(parseFloat(e.style.top) - (ri * rh + rh / 2 - 7)) < 1), 'collapsing the feature puts its marker on the feature row')}
    $('#undo').click(); await sleep(50);
    m = codes('#grid .lr');
    ok(at(m, 'X2') < at(m, '1'), 'undo puts it back in the top section in one step');
    $('#dr [data-act=close]').click(); await sleep(30);
    row('1.2').click(); await sleep(30);
    const db = $('#dr [data-act=del]'); db.click(); db.click(); await sleep(50);
    m = codes('#grid .lr');
    const sc = () => $$('#grid .lr.feat .nm').some(n => n.textContent === 'Source connectors');
    ok(!sc() && at(m, 'X5') > -1 && at(m, 'X5') < at(m, '1') && $('#toast').textContent.includes('X5'), 'deleting a feature moves its external back to the top section');
    $('#undo').click(); await sleep(50);
    m = codes('#grid .lr');
    ok(sc() && at(m, 'X5') > at(m, '1.2.3') && at(m, 'X5') < at(m, '1.3'), 'undo restores the feature with X5 under it')}

  // a pointer click outside the editor closes it, and the click still does its own job
  {const pclick = (el, x = 5, y = 5, x2 = x) => {fire(el, 'pointerdown', x, y); fire(el, 'pointerup', x2, y); el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true, clientX: x2, clientY: y}))};
    const open = () => $('#dr').classList.contains('open'), bar = c => $$('#grid .b').find(b => b.querySelector('.cd').textContent === c), rows = () => $$('#grid .labels .lr').length;
    $('#col').click(); await sleep(30); const r0 = rows();
    $$('#grid .lr.feat')[0].click(); await sleep(30);
    pclick($('#exp')); await sleep(30);
    ok(!open() && rows() > r0, 'clicking Expand all with the editor open closes it and expands the features');
    pclick(bar('2.1.1')); await sleep(30); pclick(bar('2.1.3')); await sleep(30);
    ok(open() && $('#dr .panel-hd h2').textContent.endsWith(' 2.1.3'), 'clicking another item switches the editor to it');
    pclick(bar('2.1.3')); await sleep(30);
    ok(!open(), 'clicking the open item again closes it');
    pclick(bar('2.1.3')); await sleep(30);
    pclick($('#dr .info')); pclick($('#tal'), 5, 5, 60); $('#crit').click(); await sleep(30);
    ok(open(), 'clicks inside the editor, a press that moved and keyboard clicks leave it open');
    $('#crit').click(); w.verOpen(); await sleep(20); pclick($('#vdl .dlg')); await sleep(30);
    ok(open() && !$('#vdl').hidden, 'a click in a dialog on top leaves the editor open');
    $('#vd-close').click();
    const n = $('#f-notes'), n0 = n.value; n.focus(); n.value = 'Typed before clicking away'; n.dispatchEvent(new w.Event('input', {bubbles: true}));
    pclick($('#rail .brand')); await sleep(30);
    ok(!open() && !$('#dr').contains(d.activeElement), 'clicking the sidebar closes the editor');
    pclick(bar('2.1.3')); await sleep(30);
    ok($('#f-notes').value === 'Typed before clicking away', 'notes typed before clicking away are saved');
    $('#undo').click(); await sleep(30);
    ok($('#f-notes').value === n0, 'undo restores the notes');
    pclick($('[data-view=grid]')); await sleep(30);
    ok(!open() && !$('#gridv').hidden, 'clicking a view tab closes the editor and switches the view');
    pclick($('[data-view=map]')); await sleep(30);
    $('#acct-btn').click(); await sleep(20);
    pclick($('#tal')); await sleep(30);
    ok($('#acct').hidden, 'a click outside the account menu closes it')}

  // undo
  const name0 = $('#grid .lr.task .nm').textContent;
  $('#grid .lr.task').click(); await sleep(30);
  const f = $('#f-name'); f.focus(); f.value = 'Renamed by smoke test'; f.dispatchEvent(new w.Event('input', {bubbles: true})); f.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(300);
  $('#dr [data-act=close]').click(); await sleep(30);
  ok($('#grid .lr.task .nm').textContent === 'Renamed by smoke test', 'editing a name updates the map');
  $('#undo').click(); await sleep(50);
  ok($('#grid .lr.task .nm').textContent === name0, 'undo restores it');

  // CSV export neutralises spreadsheet formulas but leaves "- note" style text alone
  {const rename = async (row, v) => {row.click(); await sleep(30); const f = $('#f-name'); f.focus(); f.value = v; f.dispatchEvent(new w.Event('input', {bubbles: true})); f.dispatchEvent(new w.Event('change', {bubbles: true})); $('#dr [data-act=close]').click(); await sleep(30)};
    const rows = $$('#grid .lr.task'); await rename(rows[0], '=1+1'); await rename($$('#grid .lr.task')[1], '- note'); await rename($$('#grid .lr.task')[2], '-2+3');
    let blob; const co = w.URL.createObjectURL, click = w.HTMLAnchorElement.prototype.click;
    w.URL.createObjectURL = b => {blob = b; return 'blob:smoke'}; w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () {};
    $('[data-m=csv]').click(); await sleep(50);
    w.URL.createObjectURL = co; w.HTMLAnchorElement.prototype.click = click;
    const text = await new Promise(r => {const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(blob)});
    const cells = text.split(/\r?\n/).flatMap(l => l.split(','));
    ok(cells.includes("'=1+1") && cells.includes('- note') && !cells.includes('=1+1') && cells.includes("'-2+3"), 'CSV export prefixes =1+1 and -2+3 with a quote and leaves "- note" as is')}

  // a save that conflicts with another writer opens the conflict dialog once, holds autosave, and Keep mine saves
  {const id = w.localStorage.getItem('planner.last'), url = base + 'api/plans/' + encodeURIComponent(id);
    await sleep(1500); const sv = await (await fetch(url)).json();
    await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({data: {...sv.data, title: sv.data.title + ' (theirs)'}, base_rev: sv.rev})});
    let puts = 0; const f0 = w.fetch; w.fetch = (u, o) => {if (o && o.method === 'PUT' && String(u).includes('api/plans/')) puts++; return f0(u, o)};
    $('#grid .lr.task').click(); await sleep(30);
    const f = $('#f-name'); f.focus(); f.value = 'Conflict edit'; f.dispatchEvent(new w.Event('input', {bubbles: true})); f.dispatchEvent(new w.Event('change', {bubbles: true}));
    $('#dr [data-act=close]').click(); await sleep(1500);
    ok(!$('#cfd').hidden && puts === 1, `a save over someone else's change opens the conflict dialog (${puts} PUT)`);
    $('#undo').click(); await sleep(3000);
    ok(puts === 1 && !$('#cfd').hidden, `autosave holds while the conflict dialog is open (${puts} PUT)`);
    $('#cf-keep').click(); await sleep(500);
    const after = await (await fetch(url)).json();
    ok($('#cfd').hidden && puts === 2 && after.rev === sv.rev + 2, `Keep mine saves over it and closes the dialog (${puts} PUT, rev ${sv.rev}→${after.rev})`);
    w.fetch = f0}

  // Account menu: name and theme are per browser, outside the plan
  const thm = () => [d.documentElement.dataset.theme || 'system', $('#acct [aria-pressed=true]')?.dataset.thm, w.localStorage.getItem('planner.theme')].join();
  ok(d.documentElement.dataset.theme === 'dark', 'saved Dark theme is applied on load');
  ok($('#avi').textContent === 'ST' && !$('#acct-btn').classList.contains('nudge'), 'the account button shows the name\'s initials');
  $('#acct-btn').click(); await sleep(20);
  ok(!$('#acct').hidden && thm() === 'dark,dark,dark' && $('#me').value === 'Smoke test', 'the account menu holds the name and shows Dark as pressed');
  $('#acct [data-thm=light]').click(); await sleep(20);
  ok(thm() === 'light,light,light', 'Light overrides and is remembered');
  $('#acct [data-thm=system]').click(); await sleep(20);
  ok(thm() === 'system,system,system' && !d.documentElement.hasAttribute('data-theme'), 'System hands control back to the OS setting');
  // Rail footer and the Settings split (decision 34)
  ok($('.rail-ft #acct-btn') && $('.rail-ft #app-set') && !$('.appbar #acct-btn') && !$('#set-btn'), 'the account button and Settings sit in the rail footer, not the app bar');
  ok($('#me-n').textContent === 'Smoke test', 'the rail footer shows your name');
  ok($('#plans .rli.on[data-plan] .pdot + .rln') && $('#rail-rel-l .rli[data-rp=""] .rln').textContent === 'All releases' && $$('#rail-rel-l .rli .rail-rel-d + .rln + .rlt').length === $$('#rail-rel-l .rli').length - 1, 'plans and releases in the sidebar share one row anatomy: dot, name, trailing note');
  $('#acct-set').click(); await sleep(20);
  ok($('#acct').hidden && !$('#apd').hidden && $('#ap-me').value === 'Smoke test' && $('#ap-conn').textContent.includes('local server'), 'All settings opens app Settings with your name and the connection');
  {const t0 = $('#ap-tags').checked; $('#ap-tags').click(); await sleep(20);
    ok(w.localStorage.getItem('planner.tags') === (t0 ? '' : '1') && $('#tags').getAttribute('aria-checked') === String(!t0), 'Settings > Show link tags is the same preference as View > Link tags');
    $('#ap-tags').click(); await sleep(20)}
  {const pn = k => $('#ap-' + k), tab = k => $('#ap-tab-' + k);
    ok(tab('gen').getAttribute('aria-selected') === 'true' && !pn('gen').hidden && pn('map').hidden && pn('plans').hidden && pn('int').hidden, 'Settings shows one section at a time, General first');
    tab('map').click(); await sleep(10);
    ok(!pn('map').hidden && pn('gen').hidden && pn('map').contains($('#ap-tags')) && pn('map').contains($('#ap-lay')) && tab('map').tabIndex === 0 && tab('gen').tabIndex === -1, 'Settings > Map holds link tags and Reset sizes');
    tab('map').focus(); tab('map').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true})); await sleep(10);
    ok(!pn('plans').hidden && d.activeElement === tab('plans') && pn('plans').contains($('#ap-backup')) && pn('plans').contains($('#ap-sample')), 'arrow keys move along the Settings sections; Plans and storage holds backup and the sample plan');
    $('#ap-done').click(); await sleep(10); $('#app-set').click(); await sleep(20);
    ok(!pn('plans').hidden && d.activeElement === tab('plans'), 'Settings opens again on the last section shown');
    tab('gen').click(); await sleep(10)}
  $('#apd [data-thm=dark]').click(); await sleep(20);
  ok(d.documentElement.dataset.theme === 'dark' && $('#acct [data-thm=dark]').getAttribute('aria-pressed') === 'true', 'the theme in Settings and the account menu stay in step');
  $('#apd [data-thm=system]').click(); $('#ap-done').click(); await sleep(20);
  ok($('#apd').hidden && !$('#dr').classList.contains('open'), 'Settings is a dialog, not the plan\'s side panel');
  planSet(); await sleep(30);
  ok($('#dr').classList.contains('open') && $('#dr .panel-hd h2').textContent === 'Plan settings' && $('#dr .dsay.scope'), 'More > Plan settings opens the plan-scoped panel, which says it is for everyone');
  $('#dr [data-act=close]').click(); await sleep(30);
  $('#acct-btn').click(); await sleep(20);
  $('#grid .b').click(); await sleep(30);
  ok($('#acct').hidden && $('#dr').classList.contains('open'), 'opening an item closes the account menu');
  {const mo = () => $('#ed-more');
    ok(mo() && !mo().open && mo().contains($('#f-url')), 'rarely used editor fields sit in a closed More options');
    mo().open = true; mo().dispatchEvent(new w.Event('toggle')); $('#dr [data-act=close]').click(); await sleep(30);
    $('#grid .b').click(); await sleep(30);
    ok(mo().open && w.localStorage.getItem('planner.edmore') === '1', 'More options stays open for this viewer');
    mo().open = false; mo().dispatchEvent(new w.Event('toggle'))}
  {const sec = k => $(`#dr details[data-sec=${k}]`);
    ok($('#f-name') && $('#f-status') && $('#f-owner') && $('#f-due') && !$('#f-name').closest('details') && !$('#f-status').closest('details') && !$('#f-due').closest('details'), 'a task\'s name, status, owner and dates sit above its sections');
    ok(sec('det') && !sec('det').open && sec('det').contains($('#f-key')) && sec('det').contains($('#f-prio')) && sec('step').contains($('#dr [data-act=mvr]')) && sec('notes').contains($('#f-notes')), 'ticket key, priority, step buttons and notes sit in collapsed sections');
    sec('det').open = true; sec('det').dispatchEvent(new w.Event('toggle')); $('#dr [data-act=close]').click(); await sleep(30);
    $('#grid .b').click(); await sleep(30);
    ok(sec('det').open && JSON.parse(w.localStorage.getItem('planner.edsec')).det === true, 'an editor section stays open for this viewer');
    sec('det').open = false; sec('det').dispatchEvent(new w.Event('toggle'));
    ok(!$('#f-q') && $('#dr [data-act=pick]').getAttribute('aria-expanded') === 'false', 'the link search stays closed behind Add link');
    $('#dr [data-act=pick]').click(); await sleep(20);
    ok(d.activeElement === $('#f-q') && $('#pick [data-dep]') && $('#dr [data-act=pick]').getAttribute('aria-expanded') === 'true', 'Add link opens the search and focuses it');
    $('#dr [data-act=pick]').click(); await sleep(20)}
  {let b = false; for (let i = 0; i < $$('#grid .b').length && !b; i++) {$$('#grid .b')[i].click(); await sleep(20); b = !!$('#dr [data-lko][aria-expanded=false]')}
    const t = $('#dr [data-lko][aria-expanded=false]'), body = () => $('#dlk-' + t.dataset.lko);
    ok(b && body().hidden && t.getAttribute('aria-expanded') === 'false', 'a link is one compact row until edited');
    t.click(); await sleep(20);
    ok(!body().hidden && body().querySelector('[data-lf=type]') && $('#dlo-' + t.dataset.lko).getAttribute('aria-expanded') === 'true' && d.activeElement === $('#dlo-' + t.dataset.lko), 'Edit opens a link\'s type, lag, status and note and keeps focus');
    $('#dlo-' + t.dataset.lko).click(); await sleep(20)}
  $('#dr [data-act=close]').click(); await sleep(30);
  $('#hist-btn').click(); await sleep(30);
  ok($('#hp #ver-btn') && $('#hist-btn').getAttribute('aria-pressed') === 'true', 'History opens with Save version at its top');
  $('#hp [data-hp=close]').click(); await sleep(20);

  // Quick find (Ctrl/Cmd+K or /) and the Keyboard shortcuts panel (?). Loads js/find.js itself if index.html doesn't yet.
  if (typeof w.qfOpen !== 'function') {const s = d.createElement('script'); s.src = 'js/find.js'; const on = new Promise(r => s.onload = r); d.body.appendChild(s); await on; await sleep(50)}
  {const key = (k, o = {}, t = d.activeElement || d.body) => t.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...o}));
    const name = w.eval("(()=>{const ts=S.items.filter(i=>i.type==='task');return ts[ts.length-1].name})()");
    const back = $('#tags'); back.focus();
    key('k', {ctrlKey: true}); await sleep(30);
    const dlg = $('#qf'), q = $('#qf-q');
    ok(dlg && !dlg.parentElement.hidden && dlg.getAttribute('role') === 'dialog' && dlg.getAttribute('aria-modal') === 'true' && d.activeElement === q, 'Ctrl+K opens the Quick find dialog with the search box focused');
    q.value = name; q.dispatchEvent(new w.Event('input', {bubbles: true})); await sleep(30);
    const opts = $$('#qf-list [role=option]');
    ok(opts.length >= 1 && opts[0].querySelector('.qf-nm').textContent === name && opts[0].querySelector('mark') && q.getAttribute('aria-activedescendant') === opts[0].id, `typing a task name filters to it (${opts.length} match)`);
    key('Enter', {}, q); await sleep(50);
    ok(dlg.parentElement.hidden && $('#dr').classList.contains('open') && $('#f-name')?.value === name, 'Enter opens the match in the editor');
    $('#dr [data-act=close]').click(); await sleep(30);
    back.focus(); key('/'); await sleep(30);
    ok(!dlg.parentElement.hidden, '/ also opens Quick find');
    key('Escape'); await sleep(30);
    ok(dlg.parentElement.hidden && d.activeElement === back, 'Esc closes Quick find and puts focus back');
    key('?', {shiftKey: true}); await sleep(30);
    const ks = $('#qf-keys');
    ok(ks && !ks.parentElement.hidden && /Quick find/.test(ks.textContent) && /Undo/.test(ks.textContent), '? opens the Keyboard shortcuts panel');
    key('Escape'); await sleep(30);
    ok(ks.parentElement.hidden, 'Esc closes the shortcuts panel')}
  // Priority rows on the map (#73): task 1 blocks tasks 2 and 3; ranked 1, 3, 2 the rows follow the ranks, the steps and links stay
  {const pl = {title: 'Priority smoke', itemIds: 'key', items: [{id: 'o', type: 'obj', parent: null, name: 'Obj'}, {id: 'f', type: 'feat', parent: 'o', name: 'Feat', color: '#2f6fdb'},
      {id: 'a', type: 'task', parent: 'f', name: 'Task 1', key: 'UDM-101'}, {id: 'b', type: 'task', parent: 'f', name: 'Task 2', key: 'UDM-102', deps: [{id: 'a'}]}, {id: 'c', type: 'task', parent: 'f', name: 'Task 3', key: 'UDM-103', deps: [{id: 'a'}]}]};
    $('#imp-file').click(); $('#impx').value = JSON.stringify(pl); $('#impparse').click(); await sleep(800);
    ok($('#impd').hidden && $('#ttl').value === 'Priority smoke', 'a plan file pasted into Import opens as a new plan');
    const rowIds = () => $$('#grid .labels .lr').map(e => e.dataset.id || e.classList[1]).join(), left = id => $(`#grid .b[data-id="${id}"]`).style.left;
    const links = () => $$('#grid path.e title').map(t => t.textContent.split(':')[0]).sort().join();
    const breakdown = rowIds(), links0 = links(), lefts0 = ['a', 'b', 'c'].map(left).join();
    ok(!$('#rows-sw').hidden && $('#rows-sw [data-rows=tree]').getAttribute('aria-pressed') === 'true', 'the Rows switch shows on the map, on Breakdown');
    $('#rows-sw [data-rows=prio]').click(); await sleep(50);
    ok(rowIds() === 'nph,a,b,c' && $('#exp').disabled && $('#col').disabled, 'Priority rows: no objective or feature rows, every task under Not prioritized in outline order; Expand all and Collapse features are off');
    const rank = async (id, v) => {$(`#grid .lr[data-id="${id}"]`).click(); await sleep(30); const p = $('#f-prio'); p.focus(); p.value = v; p.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(50)};
    await rank('a', '1'); await rank('c', '2'); await rank('b', '3');
    ok(rowIds() === 'a,c,b,nph' && $$('#grid .labels .prk').map(e => e.textContent).join() === '1 ·,2 ·,3 ·' && $('#grid .lr[data-id=c] .fpl b')?.textContent === '1.1' && $('#grid .lr[data-id=c] .fpl span')?.textContent === 'Feat', 'ranked 1, 3, 2 the rows run 1, 3, 2 with their rank and feature pill');
    ok(left('b') === left('c') && left('a') !== left('b') && ['a', 'b', 'c'].map(left).join() === lefts0 && links() === links0 && /UDM-101 → UDM-102/.test(links()) && /UDM-101 → UDM-103/.test(links()), 'tasks 2 and 3 still share a step and both links are drawn as before');
    $('#grid .lr[data-id=c]').click(); await sleep(30); $('#dr [data-act=down]').click(); await sleep(50);
    ok(rowIds() === 'a,b,c,nph', 'Move down steps a task down the priority order');
    $('#undo').click(); await sleep(50);
    ok(rowIds() === 'a,c,b,nph', 'one Undo puts it back');
    $('#dr [data-act=close]').click(); await sleep(30);
    $('.tabs [data-view=grid]').click(); await sleep(50);
    const gp = () => $$('#gridv td[data-k=prio]').map(td => td.textContent).join();
    ok(gp() === ',,1,3,2', 'the Grid has a Priority column');
    $('#gridv [data-gsort]').click(); await sleep(30);
    ok(gp() === '1,2,3' && $$('#gridv td[data-k=name]').map(td => td.dataset.id).join() === 'a,c,b', 'clicking its header sorts the Grid by priority');
    $('#gridv [data-gsort]').click(); await sleep(30);
    $('.tabs [data-view=map]').click(); await sleep(50);
    ok(rowIds() === 'a,c,b,nph', 'the map keeps Priority rows after switching views');
    $('#rows-sw [data-rows=tree]').click(); await sleep(50);
    ok(rowIds() === breakdown && !$('#exp').disabled && Object.keys(w.localStorage).some(k => k.startsWith('planner.rows.') && w.localStorage.getItem(k) === 'tree'), 'back on Breakdown the rows are as before, and the choice is remembered for this plan')}

  // keyboard paths: view tabs move with arrow keys; dialogs and the editor give focus back to where it was
  {const tab = v => $(`.tabs [data-view=${v}]`), key = (k, el) => el.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true}));
    tab('map').click(); await sleep(30); tab('map').focus(); key('ArrowRight', tab('map')); await sleep(50);
    ok(d.activeElement === tab('grid') && tab('grid').getAttribute('aria-selected') === 'true' && !$('#gridv').hidden && tab('grid').tabIndex === 0 && tab('map').tabIndex === -1, 'ArrowRight on the Map tab moves focus to Grid and shows it');
    key('Home', tab('grid')); await sleep(50);
    ok(d.activeElement === tab('map') && !$('#board').hidden, 'Home goes back to the first tab');
    const more = $('#imp-file'); more.focus(); more.click(); await sleep(30);
    ok(!$('#impd').hidden && d.activeElement === $('#impf'), 'a dialog takes focus when it opens');
    key('Escape', d); await sleep(30);
    ok($('#impd').hidden && d.activeElement === more, 'Esc closes the dialog and focus goes back to its opener');
    const row = $('#grid .lr.task[data-id]'), id = row.dataset.id; row.focus(); key('Enter', row); await sleep(50);
    ok(d.activeElement === $('#f-name'), 'Enter on a row opens it with focus in the editor');
    key('Escape', $('#f-name')); await sleep(50);
    ok(!$('#dr').classList.contains('open') && d.activeElement?.dataset.id === id, 'closing the editor puts focus back on its row')}

  // the app is named Relyk Chains (#63): title, sidebar and download names; a backup saved under the old name still imports
  ok(d.title === 'Relyk Chains' && $('.brand h1').textContent === 'Relyk Chains', 'tab title and sidebar heading say Relyk Chains');
  {const got = [], click = w.HTMLAnchorElement.prototype.click;
    w.URL.createObjectURL = () => 'blob:smoke'; w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = function () {if (this.download) got.push(this.download); else click.call(this)};
    $('#ap-backup').click(); $('[data-m=json]').click(); $('[data-m=csv]').click(); await sleep(300);
    w.HTMLAnchorElement.prototype.click = click;
    ok(/^relyk-chains-backup-\d{4}-\d\d-\d\d\.json$/.test(got.find(n => n.includes('backup'))) && got.filter(n => /^relyk-chains-.+\.(json|csv)$/.test(n)).length === 3, 'backup and plan downloads are named relyk-chains-… (' + got.join(', ') + ')');
    const live = async () => (await (await fetch(base + 'api/plans')).json()).length, n0 = await live(), all = await (await fetch(base + 'api/export')).text(), imp = $('#impf');
    // jsdom's File has no text(), so give it one
    Object.defineProperty(imp, 'files', {configurable: true, value: [Object.assign(new w.File([all], 'planner-backup-2026-01-01.json'), {text: async () => all})]});
    imp.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(800);
    const k = JSON.parse(all).plans.length; ok(k > 0 && await live() === n0 + k, `an old planner-backup-….json still imports (${k} plans restored)`)}

  // Jira: a Jira CSV export maps to the plan, the Jira download parses back, and importing it into the same plan adds nothing
  {const plan = () => JSON.parse(w.eval('JSON.stringify(S)')), imp = $('#impf'), jtxt = readFileSync(join(ROOT, 'tests', 'jira-export.csv'), 'utf8');
    const drop = async (txt, name) => {$('#imp-file').click(); Object.defineProperty(imp, 'files', {configurable: true, value: [Object.assign(new w.File([txt], name), {text: async () => txt})]}); imp.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(200)};
    await drop(jtxt, 'jira-export.csv');
    ok(/Jira export/.test($('#impmap').textContent) && $('#im-blocks').value !== '-1' && $('#im-cat').value !== '-1' && $('#im-parent').value !== '-1', 'a Jira CSV is recognised and its Parent, Blocks and Status Category columns are mapped');
    ok(/2 objectives, 3 features, 5 tasks, 3 links and 2 releases/.test($('#impsum').textContent), 'the import summary counts what it found: ' + $('#impsum').textContent);
    const nt = $('#impnote').textContent;
    ok(/1 sub-task became a task/.test(nt) && /1 dependency entry names no item/.test(nt) && /1 issue with more than one Fix Version/.test(nt) && /Priority, Sprint, Original estimate, Outward issue link \(Relates\)/.test(nt), 'it says what was skipped and why: ' + nt);
    $('#impgo').click(); await sleep(800);
    const p = plan(), by = k => p.items.find(i => i.key === k), nm = id => p.items.find(i => i.id === id)?.name, rel = k => p.releases.find(r => r.id === by(k).rel)?.name;
    ok(by('INI-1').type === 'obj' && by('PLAT-10').type === 'feat' && by('PLAT-10').parent === by('INI-1').id && by('PLAT-11').parent === by('PLAT-10').id && by('PLAT-13').type === 'task' && by('PLAT-13').parent === by('PLAT-10').id && nm(by('PLAT-20').parent) === 'jira-export' && nm(by('PLAT-30').parent) === 'Ungrouped', 'initiative → objective, epic → feature, story, bug and sub-task → tasks under the epic');
    ok(by('PLAT-12').deps.some(l => l.id === by('PLAT-11').id && l.type === 'FS') && by('PLAT-21').deps.some(l => l.id === by('PLAT-11').id) && by('PLAT-30').deps.map(l => l.id).join() === by('PLAT-21').id, 'outward and inward Blocks links become FS dependencies');
    ok(by('PLAT-11').owner === 'Priya Shah' && by('PLAT-11').status === 'done' && by('PLAT-12').status === 'doing' && by('PLAT-21').status === 'blocked' && by('PLAT-13').status === 'todo' && by('PLAT-11').due === '2027-01-15' && by('PLAT-11').startBy === '2027-01-05' && by('PLAT-11').notes === 'Single sign-on, with "remember me".', 'assignee, status category, dates and description carry over');
    ok(p.releases.map(r => r.name).join() === 'R1,R2' && rel('PLAT-10') === 'R1' && by('PLAT-11').rel === '' && rel('PLAT-21') === 'R2', 'Fix Versions become releases; a task in its epic\'s version inherits it');
    const rows = w.eval('parseCSV(jiraCsv())'), h = rows[0], col = n => h.indexOf(n), row = s => rows.find(r => r[col('Summary')] === s), iid = s => row(s)[col('Issue Id')];
    const blk = s => row(s).filter((v, i) => v && h[i] === 'Outward issue link (Blocks)').sort().join();
    ok(rows.length === 11 && row('Profile page')[col('Parent')] === iid('Account portal') && row('Account portal')[col('Issue Type')] === 'Epic' && row('Customer self-service')[col('Issue Type')] === 'Initiative' && blk('Login page') === [iid('Profile page'), iid('Invoice list')].sort().join() && row('Login page')[col('Assignee')] === 'Priya Shah' && row('Login page')[col('Due date')] === '2027-01-15' && row('Login page')[col('Fix Version/s')] === 'R1' && row('Invoice list')[col('Status')] === 'Blocked', 'the Jira download parses back: Issue Id/Parent hierarchy, Blocks links, assignee, due date, Fix Version');
    {const got = [], click = w.HTMLAnchorElement.prototype.click; w.HTMLAnchorElement.prototype.click = function () {if (this.download) got.push(this.download); else click.call(this)};
      $('[data-m=jira]').click(); await sleep(50); w.HTMLAnchorElement.prototype.click = click;
      ok(got.join() === 'relyk-chains-jira-export-jira.csv', 'More > Download for Jira (CSV) saves ' + got.join())}
    await drop(w.eval('jiraCsv()'), 'jira-again.csv');
    $('#im-dest').value = 'cur'; $('#im-dest').dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(50);
    ok(/10 already in this plan will be updated; 0 will be added/.test($('#impsum').textContent), 'importing the Jira download into the same plan matches every item: ' + $('#impsum').textContent);
    $('#impgo').click(); await sleep(300);
    ok(JSON.stringify(plan().items) === JSON.stringify(p.items) && plan().releases.length === 2, 'and changes nothing');
    $('#ap-sample').click(); await sleep(800);
    const sp = plan(), srows = w.eval('parseCSV(jiraCsv())'), sh = srows[0], lab = srows.filter(r => r.some((v, i) => sh[i] === 'Labels' && v === 'relyk-milestone')).length;
    ok(lab === sp.items.filter(i => i.type === 'ms').length && srows.some(r => /-- Relyk Chains --\n[^]*\(SS/.test(r[sh.indexOf('Description')])), 'milestones go out labelled and SS links as description text');
    await drop(w.eval('jiraCsv()'), 'sample-jira.csv');
    $('#im-dest').value = 'cur'; $('#im-dest').dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(50);
    ok(new RegExp(`${sp.items.length} already in this plan will be updated; 0 will be added`).test($('#impsum').textContent), 'the sample plan round-trips through the Jira download without duplicates: ' + $('#impsum').textContent);
    $('#impclose').click()}

  // Integrations: Settings > Integrations has a module card per tracker; Plan settings > Live sync links a plan.
  {$('#app-set').click(); await sleep(400); $('#ap-tab-int').click();
    const card = () => $('#ap-intb [data-int=jira]'), chip = () => card().querySelector('.chip').textContent, pane = k => card().querySelector(`[data-pane=${k}]`);
    const submit = async v => {$('#ap-adm').value = v; $('#ap-admf').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true})); await sleep(300)};
    const flip = async on => {const s = card().querySelector('[data-ion]'); s.checked = on; s.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(400)};
    ok(/Unlocked/.test($('#ap-intb .ilock').textContent) && $('#ap-lock'), 'Settings > Integrations says it is unlocked and offers Lock');
    $('#ap-lock').click(); await sleep(300);
    ok($('#ap-adm') && /Locked/.test($('#ap-intb .ilock').textContent) && /start command or environment/.test($('#ap-intb .ilock').textContent) && card().querySelector('[data-ion]').disabled, 'Lock shows the locked state, why the token exists, and disables the switches');
    await submit('Smoke-admin-token');
    ok($('#ap-adm') && /isn't this server's admin token/.test($('#ap-admmsg').textContent) && /--integrations-admin-token/.test($('#ap-admmsg').textContent), 'a wrong token (here only its case) says so and where the real one is set');
    await submit('smoke-admin-token');
    ok($('#ap-lock') && !$('#ap-adm'), 'the right token unlocks');
    ok(card() && chip() === 'Off' && !card().querySelector('[data-ik]') && card().querySelector('[data-ion]'), 'an off Jira card is only its head and On switch');
    await flip(true);
    ok(card().querySelector('[data-idep]') && /Fill in the settings below, then Save/.test(card().textContent) && chip() === 'Not saved yet', 'switching a never set up Jira on opens its settings to fill in and says it is not saved yet');
    ok(!pane('cloud').hidden && pane('server').hidden && pane('cloud').querySelector('[data-ik=email]') && !pane('cloud').querySelector('[data-ik=insecure]') && card().querySelector('[data-ik=token]').type === 'password', 'the Cloud tab shows site URL, email and a masked API token, no certificate options');
    card().querySelector('[data-idep=server]').click(); await sleep(20);
    ok(pane('cloud').hidden && !pane('server').hidden && pane('server').querySelector('[data-ik=ca_file]') && !pane('server').querySelector('[data-ik=email]'), 'the Data Center/Server tab swaps in base URL, access token and certificate options');
    ok(!card().querySelector('[data-ik=can_write]').checked && card().querySelector('[data-ik=can_create]').disabled, 'Jira starts read only');
    pane('server').querySelector('[data-ik=base_url]').value = 'https://127.0.0.1:9'; pane('server').querySelector('[data-ik=token]').value = 'tok-123';
    card().querySelector('[data-ia=save]').click(); await sleep(500);
    ok(chip() === 'Read only' && /token is saved/.test(card().textContent) && pane('server').querySelector('[data-ik=token]').value === '' && !d.body.innerHTML.includes('tok-123'), 'saving turns Jira on, read only; the token is kept on the server and never shown again');
    await flip(false);
    ok(chip() === 'Off' && !card().querySelector('[data-ik]'), 'switching Jira off hides its settings');
    await flip(true);
    ok(chip() === 'Read only' && !pane('server').hidden && pane('server').querySelector('[data-ik=base_url]').value === 'https://127.0.0.1:9' && /token is saved/.test(card().textContent), 'switching it back on shows the saved settings again');
    {const gh = () => $('#ap-intb [data-int=github]'), gp = k => gh().querySelector(`[data-pane=${k}]`), gl = $('#ap-intb [data-int=gitlab]');
      ok(gh() && gl && !gh().querySelector('[data-ik]') && !gl.querySelector('[data-ik]'), 'GitHub and GitLab get their own cards, folded while off');
      const s = gh().querySelector('[data-ion]'); s.checked = true; s.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(400);
      ok(!gp('cloud').hidden && gp('cloud').querySelector('input[readonly]').value === 'https://api.github.com' && !gp('cloud').querySelector('[data-ik=base_url]') && !gp('cloud').querySelector('[data-ik=email]') && gp('cloud').querySelector('[data-ik=token]'), 'GitHub.com shows its fixed API address read only, and a token');
      gh().querySelector('[data-idep=server]').click(); await sleep(20);
      ok(gp('cloud').hidden && gp('server').querySelector('[data-ik=base_url]').placeholder === 'https://github.example.mil/api/v3' && gp('server').querySelector('[data-ik=ca_file]') && [...gh().querySelectorAll('[data-idep]')].map(b => b.textContent).join('|') === 'GitHub.com|Enterprise Server', 'the Enterprise Server tab swaps in its own address and the certificate options');
      const t = gh().querySelector('[data-ion]'); t.checked = false; t.dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(400);
      ok(!gh().querySelector('[data-ik]'), 'switching GitHub off folds it again')}
    $('#ap-done').click(); await sleep(20);
    planSet(); await sleep(300);
    ok([...$('#c-sync').options].some(o => o.value === 'jira'), 'Plan settings > Live sync offers Jira once it is on');
    $('#c-sync').value = 'jira'; $('#c-sync').dispatchEvent(new w.Event('change', {bubbles: true})); await sleep(300);
    ok($('#c-scope') && $('#dr [data-sa=push]').disabled && /Read only/.test($('#dr').textContent) && /No projects are allowed/.test($('#dr').textContent), 'linking the plan asks which issues; Send changes stays off while Jira is read only, and it says nothing syncs until an admin allows projects');
    $('#dr [data-act=close]').click(); await sleep(30);
    // A pull goes through the import's matcher: epics become features, Blocks become links; the same pull again changes nothing.
    const rec = (key, title, type, cat, o = {}) => ({key, title, type, status: '', status_category: cat, assignee: '', due: '', start: '', done: '', parent_key: '', blocks: [], labels: [], release: '', url: 'http://jira.example/browse/' + key, ...o});
    const st = {label: 'Jira', owns: ['name', 'status', 'owner', 'due'], records: [rec('SYN-1', 'Epic one', 'Epic', 'doing'), rec('SYN-2', 'Story two', 'Story', 'done', {parent_key: 'SYN-1', assignee: 'Kim', due: '2027-05-01', blocks: ['SYN-3']}), rec('SYN-3', 'Story three', 'Story', 'todo', {parent_key: 'SYN-1'})]};
    const r = JSON.parse(w.eval(`(()=>{const P=JSON.parse(JSON.stringify(S)),st=${JSON.stringify(st)},n=P.items.length;syncApply(P,st);const a=JSON.stringify(P);syncApply(P,st);const same=a===JSON.stringify(P);st.records[1].assignee='';st.records[1].due='';st.records[1].title='Story 2';syncApply(P,st);return JSON.stringify({n,P,same})})()`));
    const by = k => r.P.items.find(i => i.key === k);
    ok(r.P.items.length === r.n + 4 && by('SYN-1').type === 'feat' && by('SYN-2').parent === by('SYN-1').id && by('SYN-3').deps.some(l => l.id === by('SYN-2').id && l.type === 'FS') && by('SYN-2').status === 'done' && by('SYN-1').url === 'http://jira.example/browse/SYN-1' && r.same, 'a pull adds issues like the Jira import (epic → feature, Blocks → FS link) and applying it twice changes nothing');
    ok(by('SYN-2').name === 'Story 2' && by('SYN-2').owner === '' && by('SYN-2').due === '', 'a later pull wins for the fields Jira owns, blanks included')}

  ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) {
  console.log('FAIL crashed: ' + (e.stack || e)); fails++;
} finally {
  srv.kill(); rmSync(data, {recursive: true, force: true});
}
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
