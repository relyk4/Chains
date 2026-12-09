// The Story map view (#406, model/storymap.ts): user activities (features, under their objectives) across and releases
// down; each cell holds that feature's tasks in that release. A card is dragged to another cell, or moved with
// Shift and the arrow keys; either changes its feature and release in one plan edit (one Undo step). + adds a task in
// a cell. A viewer reads it only (#375).
import { useMemo, useState, type DragEvent, type KeyboardEvent } from 'react';
import { newItem } from '../model/addAt';
import { smMove, storyMap, type StoryMap } from '../model/storymap';
import type { Computed, Item } from '../model/types';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { mutate, store, toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { openItem } from './QuickEdit';

export function Story() {
  const on = useStore(s => s.v.view) === 'story';
  return <div id="smv" className="smv" hidden={!on} role="tabpanel" aria-labelledby="tab-story">{on ? <Body /> : null}</div>;
}

/** Moves task id to the cell (feat, rel), says so and keeps focus on the card. */
function move(id: string, feat: string, rel: string) {
  const { S, C } = store.get().plan, t = C.map[id];
  if (!t || (t.parent === feat && (C.relOf[id] ?? '') === rel)) return;
  mutate(P => { const x = P.items.find(i => i.id === id); if (x) smMove(P, x, feat, rel) });
  const f = C.map[feat], r = S.releases.find(x => x.id === rel);
  toast(`${t.name || 'Untitled'} moved to ${f?.name || 'Untitled'}, ${r ? r.name || 'Untitled release' : 'no release'}`);
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`#smv .sm-card[data-id="${id}"]`)?.focus());
}

function addTask(feat: string, rel: string) {
  const it = newItem('task'), id = it.id;
  mutate(P => { it.parent = feat; P.items.push(it); smMove(P, it, feat, rel) });
  openItem(id, { full: true });
}

function Body() {
  const { S, C } = usePlan(), edit = useCanEdit(), M = useMemo(() => storyMap(S, C), [S, C]), [over, setOver] = useState<string | null>(null);
  if (!M.cols.length) return <p className="pk-none sm-none" id="sm-none"><Ico n="board" />No features yet. Add objectives and features on the map to lay out the story map.</p>;
  const key = (e: KeyboardEvent, t: Item, ci: number, ri: number) => {
    if (!edit || !e.shiftKey) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const c = M.cols[ci + d[0]!], r = M.rows[ri + d[1]!];
    if (c && r) move(t.id, c.feat.id, r.id);
  };
  const drop = (e: DragEvent, feat: string, rel: string) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('application/x-chains-task'); if (id) move(id, feat, rel) };
  return <div className="sm-scroll" role="table" aria-label="Story map" style={{ ['--sm-cols' as string]: M.cols.length }}>
    <div className="sm-row sm-objs" role="row"><span className="sm-rh" role="columnheader">Activities</span>
      {M.groups.map(g => <span key={g.obj?.id ?? ''} className="sm-obj" role="columnheader" style={{ gridColumn: `span ${g.n}` }}>{g.obj ? g.obj.name || 'Untitled' : 'Other features'}</span>)}</div>
    <div className="sm-row sm-feats" role="row"><span className="sm-rh" role="columnheader">Releases</span>
      {M.cols.map(c => <button key={c.feat.id} className="sm-feat" role="columnheader" data-id={c.feat.id} onClick={() => openItem(c.feat.id, { full: true })}>{c.feat.name || 'Untitled'}</button>)}</div>
    {M.rows.map((r, ri) => <div key={r.id} className="sm-row" role="row" data-rel={r.id}>
      <span className="sm-rh" role="rowheader">{r.name}</span>
      {M.cols.map((c, ci) => <Cell key={c.feat.id} M={M} C={C} feat={c.feat.id} rel={r.id} edit={edit} over={over === c.feat.id + '\n' + r.id}
        onOver={() => setOver(c.feat.id + '\n' + r.id)} onDrop={e => drop(e, c.feat.id, r.id)} onKey={(e, t) => key(e, t, ci, ri)} />)}
    </div>)}
  </div>;
}

function Cell({ M, C, feat, rel, edit, over, onOver, onDrop, onKey }: { M: StoryMap; C: Computed; feat: string; rel: string; edit: boolean; over: boolean; onOver: () => void;
  onDrop: (e: DragEvent) => void; onKey: (e: KeyboardEvent, t: Item) => void }) {
  const ts = M.cell(feat, rel);
  return <div className={'sm-cell' + (over ? ' over' : '')} role="cell" data-feat={feat} data-rel={rel}
    onDragOver={edit ? e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!over) onOver() } : undefined} onDrop={edit ? onDrop : undefined}>
    {ts.map(t => <button key={t.id} className={'sm-card' + (C.done(t.id) ? ' done' : '')} data-id={t.id} draggable={edit}
      aria-keyshortcuts={edit ? 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown' : undefined}
      onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-chains-task', t.id); e.dataTransfer.setData('text/plain', t.name) }}
      onKeyDown={e => onKey(e, t)} onClick={e => openItem(t.id, { el: e.currentTarget })}>
      <span className="sm-lbl">{C.lbl[t.id]}</span>{t.name || 'Untitled'}</button>)}
    {edit ? <IconButton icon="plus" className="sm quiet sm-add" label="Add a task here" onClick={() => addTask(feat, rel)} /> : null}
  </div>;
}
