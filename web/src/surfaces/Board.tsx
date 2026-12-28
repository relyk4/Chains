// The Board view (#374): the plan's tasks as cards in one column per status (model/board.ts), for one sprint or all,
// optionally in swimlanes by owner, feature or objective. The plan's Filter (status, owner, team, My work) applies.
// Cards and columns drag on the shared layer (ui/dnd.tsx, #482): a card moves within its swimlane to another column or
// place, by mouse, touch or keyboard (Space, arrows, Space); Shift+arrows move it too, as does its right-click menu.
// Each drop is one plan edit, one Undo step: a status change and, where its place differs, its rank (S.prio, as the
// Backlog). Columns reorder by their header's grip; their menus and Column settings live in BoardCols.tsx.
import { LabelChips } from './Labels';
import { memo, useMemo, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ALL, boardLanes, boardPlace, colOf, boardTasks, colCounts, NO_SPRINT, shownCols, sprintNames, stepCol, type BCol, type BLane, type BLanes } from '../model/board';
import { held, heldUp, taskState } from '../model/compute';
import { checkTxt, days, fd } from '../model/core';
import { GRP_ORDER, grpFlagT, grpLate, grpOrderOk, grpRisk, grpSay, setGrpDate } from '../model/grpDates';
import type { Computed } from '../model/types';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { statuses, type PStatus } from '../model/statuses';
import { singleKeys } from '../state/shortcuts';
import { calNames, sprintLbl } from '../state/planCal';
import { canEdit, mutate, setView, store, toast } from '../state/store';
import { SortableGroup, SortableGroups, SortableList, useSortableItem } from '../ui/dnd';
import { Count } from '../ui/controls';
import { DateField } from '../ui/DateField';
import { Item, Pop, Sep } from '../ui/menus';
import { Empty, RowMenu, Toolbar } from '../ui/parts';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { BoardMenu, ColDialogHost, ColHead, moveCol, noDelete } from './BoardCols';
import { openItem } from './QuickEdit';
import { fcol } from './rowbits';

const q = (id: string | undefined) => id ? document.querySelector<HTMLElement>(`#kanv .kn-card[data-id="${id}"]`) : null;

/** Drops a card into column `to` of its swimlane before the card `cell[at]` (cell: that column's cards as shown,
 * without it; at null: wherever its rank puts it), as one Undo step; says so and keeps focus on it. A move a field
 * lock refuses (#421) leaves the lock's message as the only word (#629). */
function placeCard(id: string, to: BCol, cell: readonly string[], at: number | null) {
  if (!canEdit(store.get())) return; // a viewer's Board doesn't move cards (#375)
  const { S, C } = store.get().plan, n = C.map[id], L = statuses(S), s = L.find(x => x.id === to);
  if (!n || !s) return;
  const moved = colOf(L, n) !== to;
  // The card's neighbours, for focus when the filter hides the column it moves to.
  const li = q(id)?.closest('li'), near = [li?.nextElementSibling, li?.previousElementSibling].map(x => x?.querySelector<HTMLElement>('.kn-card')?.dataset.id);
  const done = mutate((S, C) => { boardPlace(S, C, statuses(S), cell, id, to, at); return true });
  if (done && moved) toast(`${C.lbl[id]} ${n.name || 'Untitled'} moved to ${s.name}`);
  requestAnimationFrame(() => (q(id) ?? q(near[0]) ?? q(near[1]) ?? document.querySelector<HTMLElement>('#kanv .kn-scroll'))?.focus());
}

/** Moves a card to another column, to wherever its rank puts it there (the right-click menu's Move to). */
export function moveCard(id: string, to: BCol) {
  const { S, C } = store.get().plan, n = C.map[id];
  if (n && colOf(statuses(S), n) !== to) placeCard(id, to, [], null);
}

export function Board() {
  const on = useStore(s => s.v.view) === 'board';
  return <div id="kanv" className="kanv" hidden={!on} role="tabpanel" aria-labelledby="tab-board">{on ? <Body /> : null}</div>;
}

function Body() {
  const { S, C } = usePlan(), pick = useStore(s => s.v.bdSprint), sel = useStore(s => s.v.sel), cal = calNames.use(), edit = useCanEdit();
  const b = S.board, by: BLanes = b?.lanes ?? 'none', sprint = pick ?? cal?.now ?? ALL, L = statuses(S);
  const cols = useMemo(() => shownCols(L, b), [L, b]);
  const why = useMemo(() => Object.fromEntries(cols.map(s => [s.id, edit ? noDelete(S, L, s) : 'View only'])), [S, L, cols, edit]);
  const names = useMemo(() => sprintNames(C, cal?.sprints ?? null), [C, cal]);
  const lanes = useMemo(() => boardLanes(C, boardTasks(C, sprint), by, L), [C, sprint, by, L]);
  const counts = useMemo(() => colCounts(lanes, L), [lanes, L]);
  const opts = [{ v: ALL, l: 'All sprints' }, ...names.map(n => ({ v: n, l: sprintLbl(cal, n) })), ...(sprint !== ALL && sprint !== NO_SPRINT && !names.includes(sprint) ? [{ v: sprint, l: sprintLbl(cal, sprint) }] : []), { v: NO_SPRINT, l: 'No sprint' }];
  const total = lanes.reduce((n, l) => n + l.n, 0), shut = b?.collapsed ?? [];
  // Collapsed columns keep a narrow strip that still takes a drop.
  const grid = { gridTemplateColumns: cols.map(s => shut.includes(s.id) ? 'var(--kn-col-shut)' : 'minmax(var(--kn-col-w),1fr)').join(' ') } as CSSProperties;
  const nameOf = (id: string) => cols.find(s => s.id === id)?.name ?? 'Column';
  return <>
    <Toolbar label="Board">
      {names.length ? <label className="kn-f"><span>Sprint</span><Select id="kn-sprint" aria-label="Sprint" value={sprint} options={opts} onChange={v => setView({ bdSprint: v })} /></label> : null}
      <span className="muted kn-n">{`${total} ${total === 1 ? 'task' : 'tasks'}`}</span>
      <BoardMenu S={S} by={by} />
    </Toolbar>
    <div className="kn-scroll" role="region" aria-label="Board" tabIndex={-1}>
      <SortableList ids={cols.map(s => s.id)} axis="x" onMove={(id, to) => { const t = cols[to]; if (edit && t) moveCol(id, t.id) }} name={nameOf}
        overlay={id => <div className="drag-card"><Ico n="grip" />{nameOf(id)}</div>}>
        <div className="kn-head" style={grid}>{cols.map((s, i) => <ColHead key={s.id} st={s} n={counts[s.id] ?? 0} b={b} i={i} last={i === cols.length - 1} collapsed={shut.includes(s.id)} why={why[s.id] ?? ''} />)}</div>
      </SortableList>
      {lanes.length ? lanes.map(l => <Lane key={l.id} C={C} L={L} cols={cols} shut={shut} l={l} by={by} grid={grid} sel={sel} edit={edit} />) : total ? null : <Empty icon="board">No tasks here. Pick another sprint, or clear the filter.</Empty>}
    </div>
    <ColDialogHost S={S} />
  </>;
}

/** One swimlane: its own drag context, so a card moves between the columns of its lane only. */
function Lane({ C, L, cols, shut, l, by, grid, sel, edit }: { C: Computed; cols: readonly PStatus[]; shut: readonly BCol[]; L: readonly PStatus[]; l: BLane; by: BLanes; grid: CSSProperties; sel: string | null; edit: boolean }) {
  const groups = useMemo(() => Object.fromEntries(cols.map(s => [s.id, shut.includes(s.id) ? [] : (l.cells[s.id] ?? []).map(t => t.id)])), [cols, shut, l]);
  const lane = by === 'none' ? '' : ', ' + l.name;
  const onMove = (id: string, to: string, at: number) => placeCard(id, to, (l.cells[to] ?? []).map(t => t.id).filter(x => x !== id), shut.includes(to) ? null : at);
  const card = (id: string, h?: Handle) => { const t = C.map[id]!, f = C.df[id] || {};
    return <Card id={id} col={colOf(L, t)} lbl={C.lbl[id] ?? ''} name={t.name} owner={t.owner} sp={t.sp} labels={t.labels} ck={checkTxt(t)} od={f.od} ls={f.ls} rk={f.rk} fc={fcol(C, t)}
      wait={taskState(C, t) === 'waiting'} hold={held(C, id) ? 'work' : heldUp(C, t) ? 'own' : ''} blocker={t.status === 'blocked' ? t.blocker : ''} on={sel === id} ro={!edit} h={h} /> };
  return <section className="kn-lane" aria-label={by === 'none' ? 'Tasks' : l.name}>
    {by === 'none' ? null : <h3 className="kn-lh">{l.name}<Count n={l.n} label={`${l.n} ${l.n === 1 ? 'task' : 'tasks'}`} />{l.item ? <LaneDates C={C} id={l.item} edit={edit} /> : null}</h3>}
    <SortableGroups groups={groups} onMove={onMove} name={id => `${C.lbl[id] ?? ''} ${C.map[id]?.name || 'Untitled'}`} groupName={c => (cols.find(s => s.id === c)?.name ?? 'a column') + lane}
      overlay={id => C.map[id] ? card(id) : null}>
      <div className="kn-row" data-lane={l.id} style={grid}>
        {cols.map(({ id: c, name }) => <SortableGroup key={c} id={c}>{(ids, drop, over) => shut.includes(c)
          ? <div ref={drop} className={'kn-cell shut' + (over ? ' over' : '')} data-col={c} role="group" aria-label={`${name}${lane}, collapsed`}></div>
          : <ul ref={drop} className={'kn-cell' + (over ? ' over' : '')} data-col={c} data-name={name} aria-label={`${name}${lane}`}>
            {ids.map(id => C.map[id] ? <CardItem key={id} id={id} name={C.map[id]?.name || 'Untitled'} edit={edit} render={card} col={c} cols={cols} cell={ids} /> : null)}
          </ul>}</SortableGroup>)}
      </div>
    </SortableGroups>
  </section>;
}

/** Sets an objective's or feature's Start or Due from the Board (#557): one Undo step; refused, changing nothing, when
 * Due would come before Start. */
function setLaneDate(id: string, f: 'startBy' | 'due', v: string) {
  const it = store.get().plan.C.map[id];
  if (!it || it[f] === v) return;
  if (!grpOrderOk(f === 'startBy' ? v : it.startBy, f === 'due' ? v : it.due)) { toast(GRP_ORDER); return }
  mutate(S => { const x = S.items.find(i => i.id === id); if (x) setGrpDate(x, f, v) });
}

/** A feature's or objective's swimlane (#557): its own Due by its name ("Due Mar 31"; its Start while it has no Due),
 * late or at risk by its dates; an editor clicks it (or Dates, while it has none) for its Start and Due, Clear dates,
 * or the whole item in its editor. */
function LaneDates({ C, id, edit }: { C: Computed; id: string; edit: boolean }) {
  const g = C.gd[id], it = C.map[id];
  if (!g || !it) return null;
  const name = `${C.lbl[id] ?? ''} ${it.name || 'Untitled'}`.trim(), kind = it.type === 'obj' ? 'objective' : 'feature';
  const face = g.due !== null ? `Target end ${fd(g.due)}` : g.sb !== null ? `Target start ${fd(g.sb)}` : '', flag = grpFlagT(C, g);
  const cls = 'chip kn-due' + (grpLate(g) ? ' late' : grpRisk(g) ? ' late rk' : ''), tip = [grpSay(g, ', '), flag].filter(Boolean).join('. ');
  if (!edit) return face ? <span className={cls} data-tip={tip}>{face}</span> : null;
  return <Pop id={'kn-gd-' + id} label={`Dates of ${name}`} className="menu kn-gdp" trigger={<button type="button" className={face ? cls : 'btn sm quiet kn-due'} data-kn-gd={id}
    aria-label={`${face || 'No dates'}. Set the dates of ${name}`} data-tip={tip || `Set the target start and end of ${name}`}>{face || <><Ico n="calendar" />Dates</>}</button>}>
    <div className="kn-gdf">
      <DateField label="Target start" id={'kn-gd-sb-' + id} value={it.startBy} max={it.due || undefined} outside={GRP_ORDER} onCommit={v => setLaneDate(id, 'startBy', v)} />
      <DateField label="Target end" id={'kn-gd-due-' + id} value={it.due} min={it.startBy || undefined} outside={GRP_ORDER} onCommit={v => setLaneDate(id, 'due', v)} />
      {flag ? <p className="hint ltc">{flag}</p> : null}
      <div className="btns">
        <button type="button" className="btn sm" data-kn-gd-clear={id} disabled={!it.startBy && !it.due}
          onClick={() => mutate(S => { const x = S.items.find(i => i.id === id); if (x) { setGrpDate(x, 'startBy', ''); setGrpDate(x, 'due', '') } })}><Ico n="x" />Clear dates</button>
        <span className="grow" />
        <button type="button" className="btn sm" data-kn-gd-open={id} onClick={() => openItem(id, { full: true })}><Ico n="pencil" />{`Open ${kind}`}</button>
      </div>
    </div>
  </Pop>;
}

type Handle = ReturnType<typeof useSortableItem>['handle'];
function CardItem({ id, name, edit, render, col, cols, cell }: { id: string; name: string; edit: boolean; render: (id: string, h?: Handle) => ReactNode; col: BCol; cols: readonly PStatus[]; cell: readonly string[] }) {
  const { setNode, style, dragging, handle } = useSortableItem(id, 'Move card');
  return <li ref={setNode} style={style} className={dragging ? 'drag-gap' : undefined}>{render(id, edit ? handle : undefined)}{edit ? <CardMenu id={id} nm={name} col={col} cols={cols} cell={cell} /> : null}</li>;
}

/** Moving a card without dragging (WCAG 2.5.7): to another column, or a place up or down in its own. */
function CardMenu({ id, nm, col, cols, cell }: { id: string; nm: string; col: BCol; cols: readonly PStatus[]; cell: readonly string[] }) {
  const i = cell.indexOf(id), rest = cell.filter(x => x !== id);
  return <RowMenu id={'kn-mv-' + id} className="kn-mv" data-mv={id} label={`Move ${nm}…`}>
    <Item data-act="up" disabled={i <= 0} onSelect={() => placeCard(id, col, rest, i - 1)}><Ico n="arrow-up" />Move up</Item>
    <Item data-act="down" disabled={i >= rest.length} onSelect={() => placeCard(id, col, rest, i + 1)}><Ico n="arrow-down" />Move down</Item>
    <Sep />
    {cols.filter(c => c.id !== col).map(c => <Item key={c.id} data-to={c.id} onSelect={() => moveCard(id, c.id)}><Ico n="board" />{`Move to ${c.name}`}</Item>)}
  </RowMenu>;
}

interface CardP { id: string; col: BCol; lbl: string; name: string; owner: string; sp?: number; labels?: string[]; ck: string; od?: number; ls?: number; rk?: number; fc: string | null;
  wait: boolean; hold: 'work' | 'own' | ''; blocker: string; on: boolean; ro: boolean; h?: Handle | undefined }
const Card = memo(function Card({ id, col, lbl, name, owner, sp, labels, ck, od, ls, rk, fc, wait, hold, blocker, on, ro, h }: CardP) {
  const mark = hold === 'work' ? 'Held up by blocked work' : hold ? 'Held up by its external blocker' : wait ? 'Waiting on a link' : '';
  const { setActivator, ...drag }: Partial<Handle> = { ...h };
  delete drag.label;
  return <button type="button" {...drag} ref={setActivator} className={'kn-card' + (on ? ' on' : '')} data-ro={ro ? '' : undefined} data-id={id} data-col={col} style={fc ? { borderLeftColor: fc } : undefined}
    aria-roledescription="card" onClick={cardClick} onKeyDownCapture={e => { if (cardKey(e)) e.stopPropagation() }}>
    <span className="kn-top"><span className="kn-key">{lbl}</span>{ck ? <span className="chip kn-sp" data-tip="Checklist steps done">{ck}</span> : null}{sp !== undefined ? <span className="chip kn-sp" data-tip="Story points">{`${sp} SP`}</span> : null}</span>
    <span className="kn-name">{name || 'Untitled'}</span>
    <LabelChips ls={labels} />
    <span className="kn-meta">
      <span className={'kn-own' + (owner ? '' : ' muted')}><Ico n="user" />{owner || 'No owner'}</span>
      {/* LateFlag's look with data-tip (TipLayer) instead of a Tip each: a board holds thousands of cards. */}
      {od ? <i className="chip late" data-tip={`Overdue by ${days(od)}`}>{`Overdue ${od}d`}</i>
        : ls ? <i className="chip late" data-tip={`Should have started ${days(ls)} ago`}>{`Late start ${ls}d`}</i>
          : rk ? <i className="chip late rk" data-tip="At risk of missing its date">At risk</i> : null}
      {mark ? <span className={'kn-held' + (hold ? '' : ' wait')} role="img" aria-label={mark} data-tip={mark}><Ico n={hold === 'own' ? 'alert' : 'link'} /></span> : null}
      {blocker ? <span className="kn-held" role="img" aria-label={'Blocked: ' + blocker} data-tip={blocker}><Ico n="alert" /></span> : null}
    </span>
  </button>;
});

function cardClick(e: MouseEvent<HTMLButtonElement>) {
  const el = e.currentTarget;
  openItem(el.dataset.id!, { el });
}

/** Enter opens the card. Arrows move between cards: up and down in the column, left and right to the nearest card of
 * the next column with any. Shift+arrows move the card itself, a column across or a place up or down. True when
 * handled; Space (and anything else) goes on to the drag layer, which picks the card up. */
function cardKey(e: KeyboardEvent<HTMLButtonElement>): boolean {
  const el = e.currentTarget, id = el.dataset.id!, col = el.dataset.col as BCol, d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
  // Picked up: the drag layer has the keys.
  if (el.getAttribute('aria-pressed') === 'true' || e.altKey || e.ctrlKey || e.metaKey) return false;
  if (e.key === 'Enter') { e.preventDefault(); openItem(id, { el }); return true }
  if (e.key.toLowerCase() === 'e' && !e.shiftKey && singleKeys.get()) { e.preventDefault(); openItem(id, { el, full: true, key: true }); return true }
  const cell = el.closest('.kn-cell')!, mine = [...cell.querySelectorAll<HTMLElement>('.kn-card')], i = mine.indexOf(el);
  if (e.shiftKey) {
    const S = store.get().plan.S, v = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (d) { e.preventDefault(); const to = stepCol(shownCols(statuses(S), S.board), col, d); if (to) moveCard(id, to); return true }
    if (v) { e.preventDefault(); const rest = mine.map(x => x.dataset.id!).filter(x => x !== id), at = i + v; if (at >= 0 && at <= rest.length) placeCard(id, col, rest, at); return true }
    return false;
  }
  let next: HTMLElement | undefined;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') next = mine[i + (e.key === 'ArrowUp' ? -1 : 1)];
  else if (d) {
    const cells = [...cell.parentElement!.children];
    for (let j = cells.indexOf(cell) + d; j >= 0 && j < cells.length && !next; j += d) {
      const cs = [...cells[j]!.querySelectorAll<HTMLElement>('.kn-card')];
      next = cs[Math.min(i, cs.length - 1)];
    }
  } else return false;
  e.preventDefault();
  next?.focus();
  return true;
}
