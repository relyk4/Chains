// The Story map view (#406, #484, model/storymap.ts): user activities (features, under their objectives) across as the
// backbone, each in its feature colour, and slices down, by release or by sprint, each a swimlane with its counts. A
// cell holds that feature's tasks in that slice. A card is dragged by its grip (the shared layer, ui/dnd.tsx) to another
// cell or place, or moved with Shift and the arrow keys; either is one plan edit (one Undo step). + Add adds a task in a
// cell. The slices and compact cards are a view field (S.story). A viewer reads it only (#375).
import { memo, useMemo, type CSSProperties, type KeyboardEvent, type MouseEvent, type UIEvent } from 'react';
import { newItem } from '../model/addAt';
import { sprintNames } from '../model/board';
import { days } from '../model/core';
import { statuses, stOf } from '../model/statuses';
import { normStory, smKey, smMove, smPlace, storyMap, type SmCol, type SmRow, type SmSlice, type StoryMap } from '../model/storymap';
import type { Computed, Plan } from '../model/types';
import { nameFocus } from '../state/actions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { calNames } from '../state/planCal';
import { taskState } from '../model/compute';
import { editView, mutate, store, toast } from '../state/store';
import { Count } from '../ui/controls';
import { DragHandle, SortableGroup, SortableGroups, useSortableItem } from '../ui/dnd';
import { Ico } from '../ui/Icon';
import { Check } from '../ui/menus';
import { Empty, Meter } from '../ui/parts';
import { openItem } from './QuickEdit';
import { fcol } from './rowbits';

export function Story() {
  const on = useStore(s => s.v.view) === 'story';
  return <div id="smv" className="smv" hidden={!on} role="tabpanel" aria-labelledby="tab-story">{on ? <Body /> : null}</div>;
}

const SLICES = [{ v: 'rel', label: 'Releases', tip: 'Rows group the tasks by release. Everyone who opens the plan sees it.' }, { v: 'sprint', label: 'Sprints', tip: 'Rows group the tasks by sprint. Everyone who opens the plan sees it.' }] as const;
const sliceOf = (S: Plan): SmSlice => S.story?.slice ?? 'rel';
/** The map as the page shows it now, for handlers. */
export function current() {
  const { S, C } = store.get().plan, slice = sliceOf(S);
  return { S, C, slice, M: storyMap(S, C, slice, slice === 'sprint' ? sprintNames(C, calNames.get()?.sprints ?? null) : []) };
}
const rowName = (M: StoryMap, row: string) => M.rows.find(r => r.id === row)?.name ?? '';

/** Moves task id to the cell (feat, row), before or after task `at` when given; says so and keeps focus on the card. */
export function move(id: string, feat: string, row: string, at?: { id: string; after: boolean }) {
  const { C, slice, M } = current(), t = C.map[id];
  if (!t) return;
  const same = t.parent === feat && M.cell(feat, row).some(x => x.id === id);
  if (same && !at) return;
  const done = mutate(P => {
    const x = P.items.find(i => i.id === id), a = at && P.items.find(i => i.id === at.id);
    if (!x) return;
    if (!same) smMove(P, x, feat, row, slice);
    if (a) smPlace(P, x, a, at.after);
    return true;
  });
  if (done) toast(same ? `${t.name || 'Untitled'} moved` : `${t.name || 'Untitled'} moved to ${C.map[feat]?.name || 'Untitled'}, ${rowName(M, row)}`);
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`#smv .sm-card[data-id="${id}"]`)?.focus());
}

function addTask(feat: string, row: string) {
  const it = newItem('task'), id = it.id, slice = sliceOf(store.get().plan.S);
  mutate(P => { it.parent = feat; P.items.push(it); smMove(P, it, feat, row, slice) });
  openItem(id, { full: true });
  requestAnimationFrame(nameFocus); // its name selected, ready to type over, as other adds do (#607)
}

/** Shift and an arrow moves a card to the next cell that way. */
function cardKey(e: KeyboardEvent<HTMLButtonElement>) {
  const d = e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey ? { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] : undefined;
  const cell = e.currentTarget.closest<HTMLElement>('.sm-cell');
  if (!d || !cell || !canMove()) return;
  e.preventDefault();
  const { M } = current(), ci = M.cols.findIndex(c => c.feat.id === cell.dataset.feat), ri = M.rows.findIndex(r => r.id === cell.dataset.rel);
  const c = M.cols[ci + d[0]!], r = M.rows[ri + d[1]!];
  if (c && r) move(e.currentTarget.dataset.id!, c.feat.id, r.id);
}
const canMove = () => !!document.querySelector('#smv .sm-scroll.edit');
const cardClick = (e: MouseEvent<HTMLButtonElement>) => openItem(e.currentTarget.dataset.id!, { el: e.currentTarget });

function setStory(p: { slice?: SmSlice | undefined; dense?: true | undefined }) {
  editView(S => { const v = normStory({ ...S.story, ...p }); if (v) S.story = v; else delete S.story });
}
/** The Story map's options, in the toolbar's View menu (#1085): what its rows are, and compact cards. Kept in the
 * plan, so everyone who opens it sees the same. */
export function StoryOpts() {
  const { S } = usePlan(), slice = sliceOf(S), dense = !!S.story?.dense;
  return <>
    <p className="fh" aria-hidden="true">Slices</p>
    {SLICES.map(o => <Check key={o.v} id={'sm-slice-' + o.v} checked={slice === o.v} tip={o.tip} onSelect={() => setStory({ slice: o.v })}>{o.label}</Check>)}
    <p className="fh" aria-hidden="true">Cards</p>
    <Check id="sm-dense" checked={dense} onSelect={() => setStory({ dense: dense ? undefined : true })}>Compact cards</Check>
  </>;
}

/** The header and the slices scroll sideways together, whichever moved (a Tab onto a feature scrolls the header). */
function follow(e: UIEvent<HTMLElement>) {
  const a = e.currentTarget, b = a.nextElementSibling ?? a.previousElementSibling;
  if (b && b.scrollLeft !== a.scrollLeft) b.scrollLeft = a.scrollLeft;
}

function Body() {
  const { S, C } = usePlan(), edit = useCanEdit(), sel = useStore(s => s.v.sel), cal = calNames.use(), slice = sliceOf(S), dense = !!S.story?.dense;
  const sprints = useMemo(() => slice === 'sprint' ? sprintNames(C, cal?.sprints ?? null) : [], [slice, C, cal]);
  const M = useMemo(() => storyMap(S, C, slice, sprints), [S, C, slice, sprints]);
  const groups = useMemo(() => Object.fromEntries(M.rows.flatMap(r => M.cols.map(c => [smKey(c.feat.id, r.id), M.cell(c.feat.id, r.id).map(t => t.id)]))), [M]);
  if (!M.cols.length) return <Empty id="sm-none" icon="storymap">No features yet. Add objectives and features on the map to lay out the story map.</Empty>;
  const total = M.rows.reduce((a, r) => a + r.n, 0), done = M.rows.reduce((a, r) => a + r.done, 0);
  const onMove = (id: string, to: string, i: number) => {
    const [feat, row] = to.split('\n') as [string, string], list = (groups[to] ?? []).filter(x => x !== id), next = list[i], prev = list[i - 1];
    move(id, feat, row, next ? { id: next, after: false } : prev ? { id: prev, after: true } : undefined);
  };
  const cellName = (k: string) => { const [f, r] = k.split('\n'); return `${C.map[f!]?.name || 'Untitled'}, ${rowName(M, r!)}` };
  return <>
    <div className="sm-bar">
      <span className="sm-sum">{`${total} ${total === 1 ? 'task' : 'tasks'} · ${done} done · ${M.cols.length} ${M.cols.length === 1 ? 'feature' : 'features'}`}</span>
    </div>
    <SortableGroups groups={groups} onMove={onMove} aim name={id => C.map[id]?.name || 'Untitled'} groupName={cellName}
      overlay={id => <div className="drag-card"><Ico n="grip" />{C.map[id]?.name || 'Untitled'}</div>}>
      <div className="sm-t" role="table" aria-label="Story map" style={{ ['--sm-cols' as string]: M.cols.length }}><div className="sm-hd" role="rowgroup" onScroll={follow}>
        <div className="sm-row sm-objs" role="row"><span className="sm-rh sm-corner" role="columnheader">Activities</span>
          {M.groups.map(g => <span key={g.obj?.id ?? ''} className="sm-obj" role="columnheader" style={{ gridColumn: `span ${g.n}` }}>{g.obj ? g.obj.name || 'Untitled' : 'Other features'}</span>)}</div>
        <div className="sm-row sm-feats" role="row"><span className="sm-rh sm-corner" role="columnheader">{slice === 'sprint' ? 'Sprints' : 'Releases'}</span>
          {M.cols.map(c => <FeatHead key={c.feat.id} C={C} c={c} />)}</div></div>
        <div className={'sm-scroll' + (dense ? ' dense' : '') + (edit ? ' edit' : '')} role="rowgroup" onScroll={follow}>
        {M.rows.map(r => <div key={r.id} className="sm-row" role="row" data-rel={r.id}>
          <RowHead r={r} />
          {M.cols.map(c => <Cell key={c.feat.id} C={C} S={S} c={c} row={r} edit={edit} dense={dense} sel={sel} />)}
        </div>)}
        </div>
      </div>
    </SortableGroups>
  </>;
}

const fcVar = (fc: string | null): CSSProperties | undefined => fc ? { ['--fc' as string]: fc } : undefined;

function FeatHead({ C, c }: { C: Computed; c: SmCol }) {
  const f = c.feat, all = c.n > 0 && c.done === c.n;
  return <button className={'sm-feat' + (all ? ' done' : '')} role="columnheader" data-id={f.id} style={fcVar(fcol(C, f))} onClick={e => openItem(f.id, { el: e.currentTarget })}>
    <span className="sm-fname">{f.name || 'Untitled'}</span>
    <span className="sm-fmeta">{all ? <Ico n="check" /> : null}{c.n ? `${c.done} of ${c.n} done` : 'No tasks'}</span>
  </button>;
}

function RowHead({ r }: { r: SmRow }) {
  return <span className="sm-rh" role="rowheader">
    <span className="sm-rname">{r.name}<Count n={r.n} label={`${r.n} ${r.n === 1 ? 'task' : 'tasks'}`} /></span>
    <span className="sm-rmeta">{`${r.done} of ${r.n} done${r.sp ? ` · ${r.spDone} of ${r.sp} SP` : ''}`}</span>
    {r.n ? <span aria-hidden="true"><Meter value={r.done} max={r.n} tone="ok" label={`${r.name}: ${r.done} of ${r.n} done`} /></span> : null}
  </span>;
}

function Cell({ C, S, c, row, edit, dense, sel }: { C: Computed; S: Plan; c: SmCol; row: SmRow; edit: boolean; dense: boolean; sel: string | null }) {
  const feat = c.feat.id, L = statuses(S);
  return <SortableGroup id={smKey(feat, row.id)}>{(ids, dropRef, isOver) =>
    <div ref={dropRef} className={'sm-cell' + (isOver ? ' over' : '') + (ids.length ? '' : ' empty')} role="cell" data-feat={feat} data-rel={row.id} style={fcVar(fcol(C, c.feat))}>
      {ids.length ? <ul className="stack">{ids.map(id => {
        const t = C.map[id];
        if (!t) return null;
        const f = C.df[id] ?? {}, st = stOf(L, t);
        return <Card key={id} id={id} lbl={C.lbl[id] ?? ''} name={t.name} owner={t.owner} sp={t.sp} eff={taskState(C, t)} st={st.name} cat={st.cat}
          od={f.od} ls={f.ls} rk={f.rk} blocker={t.status === 'blocked' ? t.blocker || 'Blocked' : ''} fc={fcol(C, t)} edit={edit} dense={dense} on={sel === id} />;
      })}</ul> : null}
      {edit ? <button type="button" className="btn quiet sm sm-add" aria-label={`Add a task to ${c.feat.name || 'Untitled'}, ${row.name}`} onClick={() => addTask(feat, row.id)}><Ico n="plus" />Add</button> : null}
    </div>}
  </SortableGroup>;
}

interface CardP { id: string; lbl: string; name: string; owner: string; sp?: number; eff: string; st: string; cat: string; od?: number; ls?: number; rk?: number;
  blocker: string; fc: string | null; edit: boolean; dense: boolean; on: boolean }
const Card = memo(function Card({ id, lbl, name, owner, sp, eff, st, cat, od, ls, rk, blocker, fc, edit, dense, on }: CardP) {
  const { setNode, style, dragging, handle } = useSortableItem(id, `Move ${name || 'Untitled'}`), late = od || ls;
  return <li ref={setNode} style={{ ...style, ...fcVar(fc) }} className={'sm-item ' + cat + (late ? ' late' : '') + (on ? ' on' : '') + (dragging ? ' drag-gap' : '')}>
    {edit ? <DragHandle {...handle} /> : null}
    <button type="button" className="sm-card" data-id={id} aria-current={on || undefined} onClick={cardClick} onKeyDown={cardKey}
      aria-keyshortcuts={edit ? 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown' : undefined}>
      <span className="sm-top"><span className={'dot ' + eff} role="img" aria-label={st}></span><span className="sm-lbl">{lbl}</span>
        {sp !== undefined ? <span className="chip sm-sp" data-tip="Story points">{`${sp} SP`}</span> : null}</span>
      <span className="sm-name">{name || 'Untitled'}</span>
      {dense ? null : <span className="sm-meta">
        <span className={'sm-own' + (owner ? '' : ' muted')}><Ico n="user" />{owner || 'No owner'}</span>
        {od ? <i className="chip late" data-tip={`Overdue by ${days(od)}`}>{`Overdue ${od}d`}</i>
          : ls ? <i className="chip late" data-tip={`Should have started ${days(ls)} ago`}>{`Late start ${ls}d`}</i>
            : rk ? <i className="chip late rk" data-tip="At risk of missing its date">At risk</i> : null}
        {blocker ? <span className="sm-held" role="img" aria-label={'Blocked: ' + blocker} data-tip={blocker}><Ico n="alert" /></span> : null}
      </span>}
    </button>
  </li>;
});
