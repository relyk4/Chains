// The Backlog view (#377): the plan's unfinished tasks as one ranked list to groom (model/backlog.ts), in a section per
// upcoming sprint of the plan team's Calendar plus Unplanned. A row is dragged (or moved with Shift+Up and Down) to
// rank it and, across sections, to set its sprint; each move is one plan edit, one Undo step. Story points, owner and
// sprint are edited in the row; a new task is added at the top. Each sprint's SP total is held to the team's
// available SP from Capacity. The row checkboxes pick tasks for the bulk bar (Bulk.tsx).
import { useMemo, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { backlogPlace, backlogSections, backlogTasks, UNPLANNED, type BkSection } from '../model/backlog';
import { newItem } from '../model/addAt';
import { okSp } from '../model/core';
import type { Computed, Item } from '../model/types';
import { addHome } from '../state/actions';
import { cell } from '../state/cell';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { calNames, psNames, psOpts, type CalNames } from '../state/planCal';
import { mutate, store, toast } from '../state/store';
import { Count } from '../ui/controls';
import { Checkbox, NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { mselToggle } from './Bulk';
import { OwnerF } from './ItemEditor';
import { openItem } from './QuickEdit';

/** Where a dragged row would land: its section and the row it goes before (null: the section's end). */
const drop = cell<{ id: string; to: string; before: string | null } | null>(null);

/** Moves a task to section `to`, before task `before` (null: its end), and keeps focus on it. */
export function bkMove(id: string, to: string, before: string | null) {
  const C = store.get().plan.C, list = backlogTasks(C);
  mutate((S, C) => backlogPlace(S, C, list, id, to, before));
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`#bkv .bk-row[data-id="${id}"] .bk-name`)?.focus());
}

export function Backlog() {
  const on = useStore(s => s.v.view) === 'backlog';
  return <div id="bkv" className="bkv" hidden={!on} role="tabpanel" aria-labelledby="tab-backlog">{on ? <Body /> : null}</div>;
}

function Body() {
  const { C } = usePlan(), cal = calNames.use(), edit = useCanEdit(), msel = useStore(s => s.v.msel), dr = drop.use();
  const tasks = useMemo(() => backlogTasks(C), [C]);
  const secs = useMemo(() => backlogSections(tasks, cal), [tasks, cal]);
  const sp = secs.reduce((n, s) => n + s.sp, 0);
  return <>
    <div className="bk-bar">
      {edit ? <QuickAdd C={C} /> : null}
      <span className="muted bk-n">{`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'} · ${sp} SP`}</span>
    </div>
    {secs.map(s => <Section key={s.sprint} s={s} secs={secs} C={C} cal={cal} edit={edit} msel={msel} dr={dr} />)}
  </>;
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
    toast(`${n} added to ${home.name || 'Untitled'}, at the top of the backlog`);
  };
  return <form className="bk-add" onSubmit={add}>
    <Tip tip={home ? `Adds a task to ${C.lbl[home.id]} ${home.name || 'Untitled'}, ranked first` : 'Add a feature first'}>
      <input id="bk-add" value={name} disabled={!home} maxLength={500} placeholder="Add a task at the top" aria-label="New task name" onChange={e => setName(e.target.value)} />
    </Tip>
    <button className="btn sm" id="bk-add-go" disabled={!home || !name.trim()}><Ico n="plus" />Add</button>
  </form>;
}

interface SecP { s: BkSection; secs: BkSection[]; C: Computed; cal: CalNames | null; edit: boolean; msel: string[]; dr: { id: string; to: string; before: string | null } | null }
function Section({ s, secs, C, cal, edit, msel, dr }: SecP) {
  const name = s.sprint === UNPLANNED ? 'Unplanned' : cal?.titles[s.sprint] ?? s.sprint, over = s.cap !== null && s.sp > s.cap, here = dr?.to === s.sprint;
  const over$ = (e: DragEvent<HTMLElement>) => {
    const id = dr?.id; if (!id) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    // The row under the pointer: before it in its top half, after it in its bottom half.
    const row = (e.target as HTMLElement).closest<HTMLElement>('.bk-row'), ids = s.tasks.map(t => t.id).filter(x => x !== id);
    let before: string | null = null;
    if (row && row.dataset.id !== id) { const b = row.getBoundingClientRect(), k = ids.indexOf(row.dataset.id!); before = e.clientY < b.top + b.height / 2 ? row.dataset.id! : ids[k + 1] ?? null }
    else if (row) return; // over itself: where it was last
    if (dr.to !== s.sprint || dr.before !== before) drop.set({ id, to: s.sprint, before });
  };
  const drop$ = (e: DragEvent<HTMLElement>) => { e.preventDefault(); const d = drop.get(); drop.set(null); if (d && d.before !== d.id) bkMove(d.id, d.to, d.before) };
  return <section className={'bk-sec' + (here ? ' over' : '')} data-sprint={s.sprint} aria-label={name} onDragOver={edit ? over$ : undefined} onDrop={edit ? drop$ : undefined}>
    <h3 className="bk-sh">
      <span className="bk-st">{name}</span><Count n={s.tasks.length} label={`${s.tasks.length} ${s.tasks.length === 1 ? 'task' : 'tasks'}`} />
      {s.cap !== null
        ? <Tip tip={over ? `Over the team's available ${s.cap} SP by ${s.sp - s.cap}` : `The team has ${s.cap} SP available (Capacity)`}><span className={'bk-cap' + (over ? ' over' : '')} data-cap={over ? 'over' : 'ok'}>{`${s.sp} of ${s.cap} SP`}</span></Tip>
        : <span className="bk-cap">{`${s.sp} SP`}</span>}
    </h3>
    <ol className="bk-list" aria-label={name}>
      {s.tasks.map(t => <Row key={t.id} t={t} C={C} cal={cal} secs={secs} edit={edit} picked={msel.includes(t.id)} lifted={dr?.id === t.id} mark={here && dr.before === t.id && dr.id !== t.id} />)}
      {here && dr.before === null ? <li className="bk-mark" aria-hidden="true"></li> : null}
      {s.tasks.length ? null : <li className="muted bk-empty">{edit ? 'No tasks. Drag one here to put it in this sprint.' : 'No tasks.'}</li>}
    </ol>
  </section>;
}

interface RowP { t: Item; C: Computed; cal: CalNames | null; secs: BkSection[]; edit: boolean; picked: boolean; lifted: boolean; mark: boolean }
function Row({ t, C, cal, secs, edit, picked, lifted, mark }: RowP) {
  const rk = C.rank[t.id], label = `${C.lbl[t.id] ?? ''} ${t.name || 'Untitled'}`.trim();
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    if (e.shiftKey) { if (edit) step(secs, t.id, e.key === 'ArrowUp' ? -1 : 1); return }
    const all = [...document.querySelectorAll<HTMLElement>('#bkv .bk-name')], i = all.indexOf(e.currentTarget);
    all[i + (e.key === 'ArrowUp' ? -1 : 1)]?.focus();
  };
  return <>
    {mark ? <li className="bk-mark" aria-hidden="true"></li> : null}
    <li className={'bk-row' + (lifted ? ' lift' : '')} data-id={t.id} draggable={edit}
      onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', label); drop.set({ id: t.id, to: t.sprint || UNPLANNED, before: t.id }) }}
      onDragEnd={() => drop.set(null)}>
      {edit ? <Checkbox className="bk-pick" checked={picked} aria-label={`Select ${label}`} onChange={() => mselToggle(t.id)} /> : null}
      {edit ? <span className="bk-grip" aria-hidden="true"><Ico n="grip" /></span> : null}
      <span className="bk-rk" data-tip={rk ? `Priority ${rk}` : 'Not prioritized'}>{rk ? `#${rk}` : '–'}</span>
      <button type="button" className="bk-name" onClick={e => openItem(t.id, { el: e.currentTarget })} onKeyDown={key}>
        <span className="bk-key">{C.lbl[t.id]}</span>{t.name || 'Untitled'}
      </button>
      <NumberField className="bk-sp" aria-label={`Story points of ${label}`} value={t.sp === undefined ? '' : String(t.sp)} min={0} step={0.5} disabled={!edit} placeholder="SP" onCommit={v => setSp(t.id, v)} />
      <OwnerF it={t} id={'bk-ow-' + t.id} className="bk-ow" aria-label={`Owner of ${label}`} placeholder="Owner" disabled={!edit} />
      <SprintF t={t} cal={cal} label={label} edit={edit} />
    </li>
  </>;
}

function setSp(id: string, v: string) {
  const n = v.trim() === '' ? undefined : Number(v);
  if (n !== undefined && !okSp(n)) { toast('Story points go from 0 to 999, in halves.'); return }
  if (store.get().plan.C.map[id]?.sp === n) return;
  mutate((_, C) => { const o = C.map[id]; if (!o) return; if (n === undefined) delete o.sp; else o.sp = n });
}

/** The row's sprint: a pick from the team's Calendar, or free text kept when it is left. */
function SprintF({ t, cal, label, edit }: { t: Item; cal: CalNames | null; label: string; edit: boolean }) {
  const names = psNames(cal, 'sprint'), v = t.sprint || '';
  const set = (x: string) => { const s = x.trim().slice(0, 120); if (s !== v) bkMove(t.id, s, null) };
  return names
    ? <Select className="bk-spr" aria-label={`Sprint of ${label}`} value={v} disabled={!edit} options={psOpts(names, v, cal?.titles)} onChange={set} />
    : <input key={v} className="bk-spr" aria-label={`Sprint of ${label}`} defaultValue={v} maxLength={120} placeholder="Sprint" disabled={!edit}
      onBlur={e => set(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />;
}

/** Shift+Up or Down: one place up or down the list; past a section's first or last row, into the section before or after. */
function step(secs: BkSection[], id: string, d: -1 | 1) {
  const si = secs.findIndex(s => s.tasks.some(t => t.id === id)), s = secs[si]; if (!s) return;
  const ts = s.tasks.map(t => t.id), i = ts.indexOf(id), j = i + d;
  if (j >= 0 && j < ts.length) { bkMove(id, s.sprint, d < 0 ? ts[j]! : ts[j + 1] ?? null); return }
  const n = secs[si + d]; if (!n) return;
  bkMove(id, n.sprint, d < 0 ? null : n.tasks[0]?.id ?? null);
}
