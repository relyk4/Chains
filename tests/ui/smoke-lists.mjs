// The Grid, the Backlog and the Gantt stay fast on a big plan (#1092): how many rows each draws on opening, and how many it draws again for one
// key, one edit, one change to the view and another person's edit. Counts, never time, so a slow or busy machine changes nothing.
//
// A row counts as drawn again when React gives its element new props: a row its memo() holds back keeps the same ones. That is
// read from React's own commits, as its browser devtools do, so the page needs nothing for it.
//
// A count over its limit: first see whether the change meant to draw more. If so, raise the limit here and say why in the PR.
// `bun run bench:lists` (web/README.md) says what it costs in time.
import {bigPlan} from './big-plan.mjs';
import {settle, saved, startServer, until} from './lib.mjs';
import {ok, open, report} from './smoke-page.mjs';

const N = 1000, JSON_H = {'Content-Type': 'application/json'};
/** Each view's rows, and a row's height, as jsdom lays nothing out. */
const VIEWS = {grid: {row: '#gridv tr[data-index]', px: 36}, backlog: {row: '#bkv .bk-row', px: 69}, gantt: {row: '#ganttv .tlrow[data-index]', px: 30}};
const WHERE = {
  open: 'The view draws rows that are not near the window: see useRows() (web/src/ui/useRows.ts) and what the view passes it, its pins above all',
  grid: 'GridRow\'s memo no longer holds the other rows back: see what Rows passes it, args and hot (web/src/surfaces/Grid.tsx)',
  backlog: 'Row\'s memo no longer holds the other rows back: see what List passes it (web/src/surfaces/bkRow.tsx, bkSection.tsx)',
  gantt: 'Timeline draws more often than it did: see the store fields it reads (web/src/surfaces/Timeline.tsx) and useRows() (web/src/ui/useRows.ts)',
};

let server;
try {
  server = await startServer('planner-ui-');
  const origin = server.origin, errors = [], url = origin + 'api/plans';
  const {id} = await (await fetch(url, {method: 'POST', headers: JSON_H, body: JSON.stringify({name: 'Long lists', data: bigPlan(N)})})).json();
  const html = await (await fetch(origin)).text();
  let commit = () => {};
  const page = await open(origin, html, errors, undefined, w => {
    w.localStorage.setItem('planner.last', id);
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {supportsFiber: true, inject: () => 1, checkDCE() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onCommitFiberRoot: () => commit()};
    const px = el => Object.values(VIEWS).find(v => el.matches(v.row))?.px ?? 0;
    Object.defineProperty(w.HTMLElement.prototype, 'offsetHeight', {configurable: true, get() {return px(this)}});
  });
  const {w, d, $, $$, press, typeTo} = page;

  let row = '', props = new WeakMap(), drawn = 0;
  const own = el => el[Object.keys(el).find(k => k.startsWith('__reactProps$'))];
  commit = () => {for (const el of row ? d.querySelectorAll(row) : []) {const p = own(el); if (props.get(el) !== p) {props.set(el, p); drawn++}}};
  /** Rows drawn, new or again, while act() and all it leads to runs. */
  const count = async (act, wait = settle) => {drawn = 0; await act(); await wait(); return drawn};
  // whole: the view draws rows far from the window, so every other count is up for that and not for its rows' memo.
  let whole = false;
  const within = (view, what, n, max, where = whole ? WHERE.open : WHERE[view]) => ok(n <= max, `${view}: ${what}: ${n}, at most ${max}` + (n <= max ? '' : `. ${where}`));
  const vis = v => {Object.defineProperty(d, 'visibilityState', {value: v, configurable: true}); d.dispatchEvent(new w.Event('visibilitychange'))};
  const theirs = async change => {
    const {data, rev} = await (await fetch(`${url}/${id}`)).json(); change(data.items);
    await fetch(`${url}/${id}`, {method: 'PUT', headers: {...JSON_H, 'X-User': 'Alex'}, body: JSON.stringify({data, base_rev: rev})});
    vis('hidden'); vis('visible');
  };
  const item = async i => (await (await fetch(`${url}/${id}`)).json()).data.items.find(x => x.id === i);

  /** Opens view and checks what every view must hold. limits: rows and els on opening, then the most rows drawn by each step. steps: the
   *  view's own, each [what, act, wait]; it throws if what it did can't be seen. */
  const check = async (view, limits, steps) => {
    row = VIEWS[view].row; props = new WeakMap();
    const n = await count(async () => {$('#tab-' + view).click(); await until(() => $(row), `the ${view}`)});
    ok(n > 20 && $$(row).length > 20, `${view}: the rows are counted`);
    whole = $$(row).length > limits.rows;
    within(view, 'rows on the page after opening', $$(row).length, limits.rows, WHERE.open);
    within(view, 'rows drawn to open', n, limits.open, WHERE.open);
    within(view, 'page elements after opening', d.querySelectorAll('*').length, limits.els, WHERE.open);
    for (const [what, act, wait] of steps) within(view, `rows drawn for ${what}`, await count(act, wait), limits[what]);
    within(view, 'rows drawn for a change to the view only', await count(() => {$('#fs-btn').click()}) + await count(() => {$('#fs-btn').click()}), limits.view);
    const name = `Renamed by Alex, ${view}`;
    within(view, 'rows drawn for another person\'s edit', await count(async () => {await theirs(items => {items.find(x => x.id === 'i4').name = name}); await until(() => $(row.split(' ')[0]).textContent.includes(name), 'their edit')}), limits.theirs);
  };
  // The limits: what each took when this was written, in the comment, and a little room. All of a view's rows drawn at once count as its number of
  // rows, and React sometimes needs one such draw more or fewer for the same thing, so those that draw every row have room for one more.
  // 35 rows; 35, 2253 elements, 2 to 3, 0 to 1, 36, 2, 35.
  const cell = () => $('#gridv td.gsel');
  await check('grid', {rows: 45, open: 80, els: 2700, 'one arrow key': 6, 'one letter': 4, 'saving a cell': 80, view: 6, theirs: 80}, [
    ['one arrow key', async () => {$('#gridv td[data-id=i5][data-k=name]').click(); await settle(); drawn = 0; const was = cell(); press('ArrowDown', $('#gridv .gt')); await settle(); if (!cell() || cell() === was) throw new Error('the arrow key moved nothing')}],
    ['one letter', async () => {press('T', $('#gridv .gt')); await settle(); drawn = 0; typeTo($('#gridv td.editing input, #gridv td.editing textarea'), 'Two')}],
    ['saving a cell', async () => {press('Enter', d.activeElement); await saved(); if ((await item('i6')).name !== 'Two') throw new Error('the cell was not saved')}, saved],
  ]);
  // 25 rows; 25 to 50, 1421 elements, 0, 50, 50, 25.
  const name = i => $(`#bkv .bk-row[data-id=${i}] .bk-name`), first = () => $$('#bkv .bk-row').slice(0, 9).map(e => e.dataset.id);
  await check('backlog', {rows: 32, open: 80, els: 1750, 'one arrow key': 4, 'moving a task': 80, view: 80, theirs: 55}, [
    ['one arrow key', async () => {name(first()[2]).focus(); await settle(); drawn = 0; const was = d.activeElement; press('ArrowDown', was); if (d.activeElement === was) throw new Error('the arrow key moved nothing')}],
    ['moving a task', async () => {const was = first(); press('ArrowDown', name(was[2]), {shiftKey: true}); await saved(); if (first()[3] !== was[2]) throw new Error('the task did not move')}, saved],
  ]);
  // 39 rows; 78 to 117, 1173 elements, 39 to 78, 78, 78, 39.
  const label = i => $(`#ganttv .tll[data-id=${i}]`);
  await check('gantt', {rows: 48, open: 165, els: 1450, 'one arrow key': 120, 'moving a task': 120, view: 120, theirs: 85}, [
    ['one arrow key', async () => {label('i4').focus(); await settle(); drawn = 0; label('i5').focus()}],
    ['moving a task', async () => {const b = $('#ganttv .tk[data-id=i4]'), was = (await item('i4')).due; b.focus(); await settle(); drawn = 0; press('ArrowRight', b); await saved(); if ((await item('i4')).due === was) throw new Error('the bar did not move')}, saved],
  ]);
  ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) {
  ok(false, 'crashed: ' + (e.stack || e));
} finally {
  server?.stop();
}
report();
