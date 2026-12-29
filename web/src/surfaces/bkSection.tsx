// A Backlog section (#742): a sprint, or the Backlog for tasks in none. Its header has the sprint's dates, goal and people,
// its points by status and against the team's available SP, and its menu; its foot adds a task to it and sums it up.
import { placeOf } from '../ui/hold';
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { dayPair } from '../../../shared/dates';
import { UNPLANNED, type BkSection } from '../model/backlog';
import { planOwners } from '../model/compute';
import type { Computed, Plan } from '../model/types';
import { addHome } from '../state/actions';
import { cell } from '../state/cell';
import { useStore } from '../state/hooks';
import type { CalNames } from '../state/planCal';
import { clearFlt } from '../state/store';
import { moduleOn, people } from '../state/team';
import { SortableGroup, useDraggedId } from '../ui/dnd';
import { useRows, type RowList } from '../ui/useRows';
import { Ico } from '../ui/Icon';
import { Item as MItem, Sep } from '../ui/menus';
import { Empty, RowMenu } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { addTask } from './bkAdd';
import { secName } from './bkMove';
import { Avatars } from './bkPickers';
import { Row } from './bkRow';
import { CreateSprint, goReport, SprintItems, useOwnCal } from './bkSprint';
import { CompleteActive, CompleteItems, ReopenItem, StateButton, StateChips } from './SprintActs';
import { goCalendar } from './commands';

/** The sections folded shut, by sprint; for this visit. */
export const shut = cell<ReadonlySet<string>>(new Set());
/** A section's drag container id: '' (the Backlog) can't be one, and a prefix keeps it apart from task ids. */
export const SEC = 'sec:';
export const tasksN = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

interface SecP { s: BkSection; secs: BkSection[]; S: Plan; C: Computed; cal: CalNames | null; edit: boolean; open: boolean; owners: readonly string[] }
export function Section({ s, secs, S, C, cal, edit, open, owners }: SecP) {
  const name = secName(s.sprint, cal), hid = 'bk-h-' + secs.indexOf(s);
  return <SortableGroup id={SEC + s.sprint}>{(ids, dropRef, isOver) =>
    <section ref={dropRef} className={'bk-sec' + (isOver ? ' over' : '') + (open ? '' : ' shut')} data-sprint={s.sprint} aria-labelledby={hid}>
      <Header s={s} name={name} hid={hid} cal={cal} open={open} C={C} />
      {open
        ? <><List ids={ids} name={name} S={S} C={C} cal={cal} secs={secs} edit={edit} owners={owners}>
          {ids.length ? null : <li><Empty className="bk-empty">{C.fs && s.n ? 'No tasks match the filter.' + (!edit ? '' : s.sprint === UNPLANNED ? ' Drag a task here to take it out of its sprint.' : ' Drag tasks here to plan them for this sprint.') : edit ? (s.sprint === UNPLANNED ? 'Nothing here. Drag a task here to take it out of its sprint.' : 'Nothing planned yet. Drag tasks here to plan them for this sprint.') : 'No tasks.'}</Empty></li>}
        </List>
        <footer className="bk-ft">
          {edit ? <CreateTask C={C} sprint={s.sprint} name={name} /> : null}
          <span className="bk-sum">{C.fs ? `${s.tasks.length} of ${tasksN(s.n)} · ${s.shownSp} of ${s.sp} SP shown` : `${tasksN(s.n)} · ${s.sp} SP${s.unest ? ` · ${s.unest} not estimated` : ''}`}</span>
        </footer></>
        : null}
    </section>}
  </SortableGroup>;
}

/** The row asked for by Go to, a move or a search hit: drawn wherever the page is. */
export const wanted = cell<string | undefined>(undefined);
/** A section's rows: all of them, or the ones near the window when the Backlog is long (ui/useRows.ts). */
function List({ ids, name, children, ...p }: Omit<SecP, 's' | 'open'> & { ids: readonly string[]; name: string; children: ReactNode }) {
  const box = useRef<HTMLOListElement>(null), dragged = useDraggedId(), sel = useStore(s => s.v.sel), want = wanted.use(), cur = useStore(s => s.cur?.id);
  const all = p.secs.reduce((n, s) => n + (shut.get().has(s.sprint) ? 0 : s.tasks.length), 0);
  const list = useMemo((): RowList => ({ ids, kind: () => 'row', stops: [() => true] }), [ids]);
  const { on, parts, measure } = useRows(list, box, { all, pins: [dragged ?? undefined, sel ?? undefined, want], guess, still: dragged !== null, place: placeOf(cur, 'backlog'), part: name, under: stuck, heads: '#bkv .bk-sec' });
  return <ol className={'bk-list' + (on ? ' win' : '')} aria-label={name} ref={box}>
    {parts.map(x => {
      if ('gap' in x) return <li key={x.k} aria-hidden="true" style={{ height: x.gap + 'px' }}></li>;
      const id = ids[x.row]!, t = p.C.map[id];
      return t ? <Row key={id} t={t} {...p} {...on ? { at: x.row, of: ids.length, measure } : {}} /> : null;
    })}
    {children}
  </ol>;
}
/** A row's height before one is drawn: its two lines. */
const guess = () => 69;
/** The foot of the toolbar stuck to the window's top. */
const stuck = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stk')) || 0;

function Header({ s, name, hid, cal, open, C }: { C: Computed; s: BkSection; name: string; hid: string; cal: CalNames | null; open: boolean }) {
  const plain = s.sprint === UNPLANNED, over = s.cap !== null && s.sp > s.cap, span = cal?.spans[s.sprint], goal = cal?.goals[s.sprint];
  const sprint = plain ? undefined : cal?.list.find(x => x.name === s.sprint), ctx = { all: cal?.list ?? [], byHand: !!cal?.byHand, canEdit: !!cal?.canEdit };
  const own = useOwnCal(cal?.team ?? -1), report = sprint && own ? () => goReport(sprint) : undefined;
  const who = useMemo(() => planOwners({ order: s.tasks }), [s.tasks]);
  const toggle = () => { const x = new Set(shut.get()); if (open) x.add(s.sprint); else x.delete(s.sprint); shut.set(x) };
  return <header className="bk-sh">
    <div className="bk-shl">
      <div className="bk-sh1">
        <h3><button type="button" id={hid} className="bk-tog" aria-expanded={open} onClick={toggle}>
          <Ico n={open ? 'chev-down' : 'chev-right'} /><span className="bk-st">{name}</span>
        </button></h3>
        {!plain && cal?.now === s.sprint ? <span className="chip bk-now">Current</span> : null}
        {sprint ? <StateChips s={sprint} x={ctx} /> : null}
        <span className="bk-cnt">{C.fs ? `${s.tasks.length} of ${tasksN(s.n)}` : tasksN(s.n)}</span>
        {C.fs ? <button type="button" className="btn sm quiet bk-clr" data-bk-clear={s.sprint} aria-label="Clear filters" onClick={clearFlt}>Clear filters</button> : null}
      </div>
      <div className="bk-sh2">
        {plain ? <span>Tasks not in a sprint, in priority order</span> : <>
          {span ? <span className="bk-dt">{dayPair(span.start, span.end).join(' – ')}</span> : null}
          {goal ? <span className="bk-goal" data-tip={goal}>{goal}</span> : null}
          <Avatars names={who} /></>}
      </div>
    </div>
    <div className="bk-shr">
      {plain ? <CreateSprint cal={cal} id="bk-sp-new2" /> : <Pills s={s} />}
      {s.cap !== null
        ? <Tip tip={over ? `Over the team's available ${s.cap} SP by ${s.sp - s.cap}` : `The team has ${s.cap} SP available (Capacity)`}><span className={'bk-cap' + (over ? ' over' : '')} data-cap={over ? 'over' : 'ok'}>{`${s.sp} of ${s.cap} SP`}</span></Tip>
        : <span className="bk-cap" data-tip="SP: story points">{`${s.sp} SP`}</span>}
      {!sprint ? null : sprint.state === 'active' ? <CompleteActive s={sprint} x={ctx} report={report} /> : <StateButton s={sprint} x={ctx} />}
      <SectionMenu name={name} hid={hid} open={open} toggle={toggle}>{sprint ? <><CompleteItems s={sprint} x={ctx} report={report} /><ReopenItem s={sprint} x={ctx} /><SprintItems s={sprint} canEdit={ctx.canEdit} /></> : null}</SectionMenu>
    </div>
  </header>;
}

/** The section's points by status category. */
function Pills({ s: { by } }: { s: BkSection }) {
  const pill = (k: 'todo' | 'doing' | 'done', tip: string) => <span className={'bk-pill ' + k} data-pill={k} role="img" aria-label={tip} data-tip={tip}>{by[k]}</span>;
  return <span className="bk-pills">
    {pill('todo', `To do: ${by.todo} SP`)}
    {pill('doing', `In progress: ${by.doing} SP${by.blocked ? `, ${by.blocked} of them blocked` : ''}`)}
    {pill('done', `Done: ${by.done} SP`)}
  </span>;
}

function SectionMenu({ name, hid, open, toggle, children }: { name: string; hid: string; open: boolean; toggle: () => void; children: ReactNode }) {
  const cal = moduleOn(people.use(), 'calendar');
  return <RowMenu id={hid + '-m'} triggerId={hid + '-mb'} className="bk-sm" label={`Actions for ${name}`} tip="More">
    <MItem data-sec-act="fold" onSelect={toggle}><Ico n={open ? 'fold' : 'unfold'} />{open ? 'Collapse' : 'Expand'}</MItem>
    {children}
    {cal ? <><Sep /><MItem data-sec-act="cal" onSelect={goCalendar}><Ico n="calendar" />Open in the Calendar</MItem></> : null}
  </RowMenu>;
}

/** Create task at a section's foot: a button that turns into a field. Enter adds the task and leaves the field for the
 * next one; Esc, or leaving it empty, closes it. */
function CreateTask({ C, sprint, name }: { C: Computed; sprint: string; name: string }) {
  const [text, setText] = useState<string | null>(null), sel = useStore(s => s.v.sel), home = addHome(C, sel, 'task');
  if (text === null) return <Tip tip={home ? undefined : 'Add a feature first'} wrap={!home}><button type="button" className="btn sm quiet bk-new" data-bk-new={sprint} disabled={!home} onClick={() => setText('')}><Ico n="plus" />Create task</button></Tip>;
  const add = (e: FormEvent) => { e.preventDefault(); if (home && addTask(text, home, sprint)) setText('') };
  return <form className="bk-newf" onSubmit={add}>
    {/* Opened by the button it replaces, so focus belongs in it. */}
    <input ref={el => { if (el && !el.dataset.up) { el.dataset.up = '1'; el.focus() } }} data-bk-newname={sprint} value={text} maxLength={500} placeholder={home ? `Task name, in ${home.name || 'Untitled'}` : ''} aria-label={`New task in ${name}`}
      onChange={e => setText(e.target.value)} onBlur={() => { if (!text.trim()) setText(null) }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setText(null) } }} />
    <button className="btn sm" disabled={!home || !text.trim()}><Ico n="plus" />Create</button>
  </form>;
}
