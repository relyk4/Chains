// The Backlog view (#377, #483): the plan's unfinished tasks as one ranked list to groom (model/backlog.ts), in a
// collapsible section per upcoming sprint of the plan team's Calendar plus Unplanned. A row is dragged by its grip, with
// the mouse, touch or keys (ui/dnd.tsx), or moved with Shift+Up and Down, to rank it and, across sections, to set its
// sprint; each move is one plan edit, one Undo step. Status, story points and owner are picked in the row
// (bkPickers.tsx); a new task is added at the top. Each sprint's SP total is held to the team's available SP from
// Capacity. The row checkboxes pick tasks for the bulk bar (Bulk.tsx).
import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { monDay } from '../../../shared/dates';
import { backlogPlace, backlogSame, backlogSections, backlogTasks, UNPLANNED, type BkSection } from '../model/backlog';
import { newItem } from '../model/addAt';
import { planOwners } from '../model/compute';
import { fd } from '../model/core';
import { grpFlagT, grpLate, grpSay } from '../model/grpDates';
import type { Computed, Item } from '../model/types';
import { addHome } from '../state/actions';
import { cell } from '../state/cell';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { calNames, type CalNames, sprintLbl } from '../state/planCal';
import { mutate, setView, store, toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { DragHandle, SortableGroup, SortableGroups, useSortableItem } from '../ui/dnd';
import { Checkbox } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Item as MItem, Sep } from '../ui/menus';
import { Empty, RowMenu, Toolbar } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { mselToggle } from './Bulk';
import { goCalendar } from './commands';
import { OwnerPick, PointsPick, StatusPick } from './bkPickers';
import { openItem } from './QuickEdit';
import { KindGlyph } from './rowbits';

/** The sections folded shut, by sprint; for this visit. */
const shut = cell<ReadonlySet<string>>(new Set());
/** A section's drag container id: '' (Unplanned) can't be one, and a prefix keeps it apart from task ids. */
const SEC = 'sec:';

/** Moves a task to section `to`, before task `before` (null: its end), and keeps focus on it. */
export function bkMove(id: string, to: string, before: string | null) {
  const C = store.get().plan.C, list = backlogTasks(C);
  if (backlogSame(list, id, to, before)) return;
  mutate((S, C) => backlogPlace(S, C, list, id, to, before));
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`#bkv .bk-row[data-id="${id}"] .bk-name`)?.focus());
}

export function Backlog() {
  const on = useStore(s => s.v.view) === 'backlog';
  return <div id="bkv" className="bkv" hidden={!on} role="tabpanel" aria-labelledby="tab-backlog">{on ? <Body /> : null}</div>;
}

const secName = (s: string, cal: CalNames | null) => s === UNPLANNED ? 'Unplanned' : sprintLbl(cal, s);
const label = (C: Computed, t: Item) => `${C.lbl[t.id] ?? ''} ${t.name || 'Untitled'}`.trim();

function Body() {
  const { C } = usePlan(), cal = calNames.use(), edit = useCanEdit(), closed = shut.use();
  const ps = useStore(s => s.ownerOut?.people);
  const tasks = useMemo(() => backlogTasks(C), [C]);
  const secs = useMemo(() => backlogSections(tasks, cal), [tasks, cal]);
  // Who a task can go to: every owner the plan names and the people the user may see.
  const owners = useMemo(() => planOwners(C, ps?.map(p => p.name)), [ps, C]);
  const groups = useMemo(() => Object.fromEntries(secs.map(s => [SEC + s.sprint, closed.has(s.sprint) ? [] : s.tasks.map(t => t.id)])), [secs, closed]);
  const sp = secs.reduce((n, s) => n + s.sp, 0);
  const move = (id: string, c: string, at: number) => { const rest = groups[c]!.filter(x => x !== id); bkMove(id, c.slice(SEC.length), rest[at] ?? null) };
  return <>
    <Toolbar label="Backlog">
      {edit ? <QuickAdd C={C} /> : null}
      <span className="muted bk-n">{`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'} · ${sp} SP`}</span>
      <BarMenu secs={secs} />
    </Toolbar>
    {tasks.length || secs.length > 1
      ? <SortableGroups groups={groups} onMove={move} name={id => { const t = C.map[id]; return t ? label(C, t) : '' }}
        groupName={c => secName(c.slice(SEC.length), cal)}
        overlay={id => { const t = C.map[id]; return t ? <div className="drag-card"><Ico n="grip" />{label(C, t)}</div> : null }}>
        <div className={edit ? 'bk-cols ed' : 'bk-cols'} aria-hidden="true"><span className="bk-ct">Task</span><span className="bk-stb">Status</span><span className="bk-pts">Points</span><span className="bk-own">Owner</span>{edit ? <span className="bk-cm" /> : null}</div>
        {secs.map(s => <Section key={s.sprint} s={s} secs={secs} C={C} cal={cal} edit={edit} open={!closed.has(s.sprint)} owners={owners} />)}
      </SortableGroups>
      : <Empty icon="rank" framed title={C.fs ? 'No unfinished tasks match the filter' : 'Every task is done, or there are none yet'}>
        {edit ? 'Add a task above. The backlog lists the tasks not done yet, ranked, by sprint.' : 'The backlog lists the tasks not done yet, ranked, by sprint.'}
      </Empty>}
  </>;
}

/** The backlog's secondary actions, out of the way of the list. */
function BarMenu({ secs }: { secs: BkSection[] }) {
  const cal = moduleOn(people.use(), 'calendar'), any = useStore(s => s.v.msel.length > 0);
  return <RowMenu id="bk-more" triggerId="bk-more-btn" size="md" label="Backlog actions" tip="More">
    <MItem onSelect={() => shut.set(new Set())}><Ico n="unfold" />Expand all sections</MItem>
    <MItem onSelect={() => shut.set(new Set(secs.map(s => s.sprint)))}><Ico n="fold" />Collapse all sections</MItem>
    {cal ? <><Sep /><MItem onSelect={goCalendar} tip="Sprints, their dates and the team's capacity live in the Calendar"><Ico n="calendar" />Plan sprints in the Calendar</MItem></> : null}
    <Sep />
    <MItem onSelect={() => setView({ msel: [] })} disabled={!any}><Ico n="x" />Clear the selection</MItem>
  </RowMenu>;
}

/** A new task, ranked first, in the feature of the selected item or else the plan's last; Unplanned. */
function QuickAdd({ C }: { C: Computed }) {
  const [name, setName] = useState(''), sel = useStore(s => s.v.sel), home = addHome(C, sel, 'task');
  const add = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim(); if (!n || !home) return;
    const it = newItem('task'); it.name = n.slice(0, 500); it.parent = home.id;
    mutate(S => { S.items.push(it); S.prio = [it.id, ...S.prio] });
    setName('');
    const fs = store.get().plan.C.fs;
    toast(fs && !fs.has(it.id) ? `${n} added to ${home.name || 'Untitled'}, but the filter hides it. Clear the filter to see it.` : `${n} added to ${home.name || 'Untitled'}, at the top of the backlog`);
  };
  return <form className="bk-add" onSubmit={add}>
    <Tip tip={home ? `Adds a task to ${C.lbl[home.id]} ${home.name || 'Untitled'}, ranked first` : 'Add a feature first'}>
      <input id="bk-add" value={name} disabled={!home} maxLength={500} placeholder="Add a task at the top" aria-label="New task name" onChange={e => setName(e.target.value)} />
    </Tip>
    <button className="btn sm" id="bk-add-go" disabled={!home || !name.trim()}><Ico n="plus" />Add</button>
  </form>;
}

interface SecP { s: BkSection; secs: BkSection[]; C: Computed; cal: CalNames | null; edit: boolean; open: boolean; owners: readonly string[] }
function Section({ s, secs, C, cal, edit, open, owners }: SecP) {
  const name = secName(s.sprint, cal), over = s.cap !== null && s.sp > s.cap, span = cal?.spans[s.sprint], n = s.tasks.length;
  const now = s.sprint !== UNPLANNED && cal?.now === s.sprint, hid = 'bk-h-' + secs.indexOf(s);
  const toggle = () => { const x = new Set(shut.get()); if (open) x.add(s.sprint); else x.delete(s.sprint); shut.set(x) };
  return <SortableGroup id={SEC + s.sprint}>{(ids, dropRef, isOver) =>
    <section ref={dropRef} className={'bk-sec' + (isOver ? ' over' : '') + (open ? '' : ' shut')} data-sprint={s.sprint} aria-labelledby={hid}>
      <h3 className="bk-sh">
        <button type="button" id={hid} className="bk-tog" aria-expanded={open} onClick={toggle}>
          <Ico n={open ? 'chev-down' : 'chev-right'} /><span className="bk-st">{name}</span>
        </button>
        {now ? <span className="chip bk-now">Current</span> : null}
        <span className="bk-cnt">{`${n} ${n === 1 ? 'task' : 'tasks'}`}</span>
        {span ? <span className="bk-dt">{`${monDay(span.start)} – ${monDay(span.end)}`}</span> : null}
        {s.cap !== null
          ? <Tip tip={over ? `Over the team's available ${s.cap} SP by ${s.sp - s.cap}` : `The team has ${s.cap} SP available (Capacity)`}><span className={'bk-cap' + (over ? ' over' : '')} data-cap={over ? 'over' : 'ok'}>{`${s.sp} of ${s.cap} SP`}</span></Tip>
          : <span className="bk-cap">{`${s.sp} SP`}</span>}
      </h3>
      {open
        ? <ol className="bk-list" aria-label={name}>
          {ids.map(id => { const t = C.map[id]; return t ? <Row key={id} t={t} C={C} cal={cal} secs={secs} edit={edit} owners={owners} /> : null })}
          {ids.length ? null : <li><Empty className="bk-empty">{edit ? (s.sprint === UNPLANNED ? 'Nothing unplanned. Drag a task here to take it out of its sprint.' : 'Nothing planned yet. Drag tasks here to plan them for this sprint.') : 'No tasks.'}</Empty></li>}
        </ol>
        : null}
    </section>}
  </SortableGroup>;
}

interface RowP { t: Item; C: Computed; cal: CalNames | null; secs: BkSection[]; edit: boolean; owners: readonly string[] }
function Row({ t, C, cal, secs, edit, owners }: RowP) {
  const l = label(C, t), { setNode, style, dragging, handle } = useSortableItem(t.id, `Move ${l}`);
  const picked = useStore(s => s.v.msel.includes(t.id)), sel = useStore(s => s.v.sel === t.id);
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    if (e.shiftKey) { if (edit) step(secs, t.id, e.key === 'ArrowUp' ? -1 : 1); return }
    const all = [...document.querySelectorAll<HTMLElement>('#bkv .bk-name')], i = all.indexOf(e.currentTarget);
    all[i + (e.key === 'ArrowUp' ? -1 : 1)]?.focus();
  };
  const rk = C.rank[t.id];
  return <li ref={setNode} style={style} data-id={t.id} aria-current={sel ? 'true' : undefined}
    className={'bk-row' + (dragging ? ' drag-gap' : '') + (picked ? ' picked' : '') + (sel ? ' sel' : '')}>
    {edit ? <DragHandle {...handle} /> : null}
    {edit ? <Checkbox className="bk-pick" checked={picked} aria-label={`Select ${l}`} onChange={() => mselToggle(t.id)} /> : null}
    <KindGlyph C={C} n={t} rich />
    <button type="button" className="bk-name" data-tip={rk ? `Priority ${rk}` : 'Not prioritized'} onClick={e => openItem(t.id, { el: e.currentTarget })} onKeyDown={key}>
      <span className="bk-key">{C.lbl[t.id]}</span><span className="bk-tt">{t.name || 'Untitled'}</span>
    </button>
    <FeatDue C={C} t={t} />
    <span className="bk-side">
      <StatusPick t={t} label={l} edit={edit} />
      <PointsPick t={t} label={l} edit={edit} />
      <OwnerPick t={t} label={l} edit={edit} owners={owners} />
    </span>
    {edit ? <MoveMenu t={t} l={l} secs={secs} cal={cal} /> : null}
  </li>;
}

/** The Due of a task's feature (#557), by the task: "1.2 due Mar 31", late when the feature is late by its dates; it
 * opens the feature in the editor, where its Start and Due are set. Nothing while the feature has no Due. */
function FeatDue({ C, t }: { C: Computed; t: Item }) {
  let p = t.parent ? C.map[t.parent] : undefined;
  while (p && p.type !== 'feat') p = p.parent ? C.map[p.parent] : undefined;
  const f = p, g = f && C.gd[f.id];
  if (!f || !g || g.due === null) return null;
  const face = `${C.lbl[f.id] ?? 'Feature'} target end ${fd(g.due)}`, flag = grpFlagT(C, g);
  const say = `Feature ${`${C.lbl[f.id] ?? ''} ${f.name || 'Untitled'}`.trim()}: ${grpSay(g, ', ')}${flag ? '. ' + flag : ''}`;
  // The name starts with the words on screen (WCAG 2.5.3).
  return <button type="button" className={'chip bk-fd' + (grpLate(g) ? ' late' : '')} data-bk-fd={f.id} aria-label={`${face}. ${say}. Opens the feature`} data-tip={say}
    onClick={e => openItem(f.id, { el: e.currentTarget })}>{face}</button>;
}

/** The row's moves for a single click or tap (WCAG 2.5.7): up, down, or to the end of another sprint. */
function MoveMenu({ t, l, secs, cal }: { t: Item; l: string; secs: BkSection[]; cal: CalNames | null }) {
  const si = secs.findIndex(s => s.tasks.some(x => x.id === t.id)), s = secs[si], i = s ? s.tasks.findIndex(x => x.id === t.id) : -1;
  return <RowMenu id={'bk-mv-' + t.id} className="bk-mv" label={`Move ${l}`} tip="Move">
    <MItem data-mv="up" disabled={si <= 0 && i <= 0} onSelect={() => step(secs, t.id, -1)}><Ico n="chev-up" />Move up</MItem>
    <MItem data-mv="down" disabled={!s || (si === secs.length - 1 && i === s.tasks.length - 1)} onSelect={() => step(secs, t.id, 1)}><Ico n="chev-down" />Move down</MItem>
    <Sep />
    <p className="fh">Move to sprint</p>
    {secs.filter(x => x !== s).map(x => <MItem key={x.sprint} data-mv-to={x.sprint} onSelect={() => bkMove(t.id, x.sprint, null)}><Ico n="rank" />{secName(x.sprint, cal)}</MItem>)}
  </RowMenu>;
}

/** Shift+Up or Down: one place up or down the list; past a section's first or last row, into the section before or after. */
function step(secs: BkSection[], id: string, d: -1 | 1) {
  const si = secs.findIndex(s => s.tasks.some(t => t.id === id)), s = secs[si]; if (!s) return;
  const ts = s.tasks.map(t => t.id), i = ts.indexOf(id), j = i + d;
  if (j >= 0 && j < ts.length) { bkMove(id, s.sprint, d < 0 ? ts[j]! : ts[j + 1] ?? null); return }
  const n = secs[si + d]; if (!n) return;
  bkMove(id, n.sprint, d < 0 ? null : n.tasks[0]?.id ?? null);
}
