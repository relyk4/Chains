// The Backlog view (#377, #483, #742): the plan's unfinished tasks as one ranked list to groom (model/backlog.ts), in a
// collapsible section per upcoming sprint of the plan team's Calendar, then the Backlog for tasks in none (bkSection.tsx).
// The current sprint shows its done tasks too, struck through. A row (bkRow.tsx) is dragged by its grip, with the mouse,
// touch or keys (ui/dnd.tsx), moved with Shift+Up and Down, or given another Sprint, to rank it and, across sections, to
// set its sprint (bkMove.tsx); each move is one plan edit, one Undo step. The row checkboxes pick tasks for the bulk bar
// (Bulk.tsx). A row opens in the item editor docked beside the list (EditorDock, #743).
import { useLayoutEffect, useMemo, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { backlogSections, backlogTasks } from '../model/backlog';
import { planOwners } from '../model/compute';
import type { Computed } from '../model/types';
import { addHome } from '../state/actions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { calNames } from '../state/planCal';
import { setView } from '../state/store';
import { shownRows } from '../state/shownRows';
import { jump } from '../ui/hold';
import '../state/sprintNames';
import { moduleOn, people } from '../state/team';
import { SortableGroups } from '../ui/dnd';
import { Ico } from '../ui/Icon';
import { Item as MItem, Sep } from '../ui/menus';
import { Empty, Toolbar } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { addTask } from './bkAdd';
import { bkMove, MoveDoneAsk, secName } from './bkMove';
import { QuickFilters } from './bkFilter';
import { rowLabel } from './bkRow';
import { CreateSprint, SprintDialogs } from './bkSprint';
import { SEC, Section, shut, tasksN, wanted } from './bkSection';
import { EditorDock } from './Editor';
import { SprintAsk } from './SprintActs';
import { goCalendar } from './commands';

export function Backlog() {
  const on = useStore(s => s.v.view) === 'backlog';
  return <div id="bkv" className="bkv" hidden={!on} role="tabpanel" aria-labelledby="tab-backlog">{on ? <Body /> : null}</div>;
}

function Body() {
  const { S, C } = usePlan(), cal = calNames.use(), edit = useCanEdit(), closed = shut.use();
  const ps = useStore(s => s.ownerOut?.people);
  const all = useMemo(() => backlogTasks(C, cal?.now, true), [C, cal]);
  const secs = useMemo(() => backlogSections(all, cal, C.fs), [all, cal, C]);
  // Who a task can go to: every owner the plan names and the people the user may see.
  const owners = useMemo(() => planOwners(C, ps?.map(p => p.name)), [ps, C]);
  const groups = useMemo(() => Object.fromEntries(secs.map(s => [SEC + s.sprint, closed.has(s.sprint) ? [] : s.tasks.map(t => t.id)])), [secs, closed]);
  // Every row listed, for what reads or looks for one the page may not hold.
  useLayoutEffect(() => {
    shownRows.backlog = { ids: Object.values(groups).flat(), draw: id => { jump(); flushSync(() => wanted.set(id)) }, place: () => null, over: () => -1 };
    return () => { delete shownRows.backlog };
  }, [groups]);
  const sum = (k: 'sp' | 'shownSp') => secs.reduce((n, s) => n + s[k], 0), shown = secs.reduce((n, s) => n + s.tasks.length, 0);
  const move = (id: string, c: string, at: number) => { const rest = groups[c]!.filter(x => x !== id); bkMove(id, c.slice(SEC.length), rest[at] ?? null) };
  return <>
    <Toolbar label="Backlog">
      {edit ? <QuickAdd C={C} /> : null}
      <span className="muted bk-n" data-tip="SP: story points">{C.fs ? `${shown} of ${tasksN(all.length)} · ${sum('shownSp')} of ${sum('sp')} SP` : `${tasksN(all.length)} · ${sum('sp')} SP`}</span>
      <CreateSprint cal={cal} id="bk-sp-new" />
    </Toolbar>
    <QuickFilters S={S} C={C} all={all} />
    <div className="bk-split"><div className="bk-col">{all.length || secs.length > 1
      ? <SortableGroups groups={groups} onMove={move} name={id => { const t = C.map[id]; return t ? rowLabel(C, t) : '' }}
        groupName={c => secName(c.slice(SEC.length), cal)}
        overlay={id => { const t = C.map[id]; return t ? <div className="drag-card"><Ico n="grip" />{rowLabel(C, t)}</div> : null }}>
        {secs.map(s => <Section key={s.sprint} s={s} secs={secs} S={S} C={C} cal={cal} edit={edit} open={!closed.has(s.sprint)} owners={owners} />)}
      </SortableGroups>
      : <Empty icon="rank" framed title="Every task is done, or there are none yet">
        {edit ? 'Add a task above. The backlog lists the tasks not done yet, ranked, by sprint.' : 'The backlog lists the tasks not done yet, ranked, by sprint.'}
      </Empty>}</div>
      <EditorDock /></div>
    <MoveDoneAsk />
    <SprintAsk />
    <SprintDialogs cal={cal} />
  </>;
}

/** The Backlog's options, in the toolbar's View menu (#1085): its sections open or shut, and the selection. */
export function BacklogOpts() {
  const { C } = usePlan(), cal = calNames.use(), calOn = moduleOn(people.use(), 'calendar'), any = useStore(s => s.v.msel.length > 0);
  const every = () => backlogSections(backlogTasks(C, cal?.now, true), cal, C.fs).map(s => s.sprint);
  return <>
    <p className="fh" aria-hidden="true">Sections</p>
    <MItem id="bk-exp" onSelect={() => shut.set(new Set())}><Ico n="unfold" />Expand all sections</MItem>
    <MItem id="bk-col" onSelect={() => shut.set(new Set(every()))}><Ico n="fold" />Collapse all sections</MItem>
    {calOn ? <><Sep /><MItem id="bk-cal" onSelect={goCalendar} tip="Sprints, their dates and the team's capacity live in the Calendar"><Ico n="calendar" />Plan sprints in the Calendar</MItem></> : null}
    <Sep />
    <MItem id="bk-unsel" onSelect={() => setView({ msel: [] })} disabled={!any}><Ico n="x" />Clear the selection</MItem>
  </>;
}

/** A new task, ranked first, in the feature of the selected item or else the plan's last; in no sprint. */
function QuickAdd({ C }: { C: Computed }) {
  const [name, setName] = useState(''), sel = useStore(s => s.v.sel), home = addHome(C, sel, 'task');
  const add = (e: FormEvent) => { e.preventDefault(); if (home && addTask(name, home, null)) setName('') };
  return <form className="bk-add" onSubmit={add}>
    <Tip tip={home ? `Adds a task to ${C.lbl[home.id]} ${home.name || 'Untitled'}, ranked first` : 'Add a feature first'}>
      <input id="bk-add" value={name} disabled={!home} maxLength={500} placeholder="Add a task at the top" aria-label="New task name" onChange={e => setName(e.target.value)} />
    </Tip>
    <button className="btn sm" id="bk-add-go" disabled={!home || !name.trim()}><Ico n="plus" />Add</button>
  </form>;
}
