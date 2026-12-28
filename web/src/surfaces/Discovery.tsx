// Product discovery views over Ideas (#422): a now/next/later board and a value/effort matrix. Who may change an idea
// drags it between the board's columns (or picks Move to in its menu) and scores it with the pickers on its matrix
// card; everyone else reads where it sits.
import { HORIZON_LABEL, HORIZONS, quadrant, QUADRANT_LABEL, QUADRANTS, type Horizon } from '../model/discovery';
import { useEffect } from 'react';
import { editIdea, STATUS_LABEL, type Idea } from '../state/ideas';
import { DragHandle, SortableGroup, SortableGroups, useSortableItem } from '../ui/dnd';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Item } from '../ui/menus';
import { Card, Empty, Meta, RowMenu, SectionHead } from '../ui/parts';
import { Tip } from '../ui/Tip';

const SCORES = [{ v: '', l: '–' }, ...[1, 2, 3, 4, 5].map(n => ({ v: String(n), l: String(n) }))];
const num = (v: string) => (v ? Number(v) : null);
/** The board's columns: the ideas not sorted yet first, then now, next and later. */
const COLS: readonly { k: string; h: Horizon | null; l: string }[] = [{ k: 'none', h: null, l: 'Not sorted' }, ...HORIZONS.map(h => ({ k: h, h, l: HORIZON_LABEL[h] }))];
const colOf = (i: Idea) => i.horizon ?? 'none';
const ideasSay = (n: number) => `${n} ${n === 1 ? 'idea' : 'ideas'}`;

function MiniMeta({ i, scores }: { i: Idea; scores: boolean }) {
  return <Meta as="span" icon="arrow-up">{`${i.votes} · ${STATUS_LABEL[i.status]}${scores && i.value !== null && i.effort !== null ? ` · value ${i.value}, effort ${i.effort}` : ''}`}</Meta>;
}

/** One idea on the matrix, small: title, votes, status, and its value and effort pickers. */
function Mini({ i }: { i: Idea }) {
  return <Card compact data-idea={i.id}>
    <span className="card-t">{i.title}</span>
    <MiniMeta i={i} scores={false} />
    {!i.can_edit ? null : <div className="id-score">
      <label className="field">Value<Select aria-label={`Value of ${i.title}`} data-value={i.id} value={String(i.value ?? '')} options={SCORES} onChange={v => void editIdea(i.id, { value: num(v) })} /></label>
      <label className="field">Effort<Select aria-label={`Effort of ${i.title}`} data-effort={i.id} value={String(i.effort ?? '')} options={SCORES} onChange={v => void editIdea(i.id, { effort: num(v) })} /></label>
    </div>}
  </Card>;
}

function Col({ id, title, tip, list }: { id: string; title: string; tip?: string; list: Idea[] }) {
  return <section className="id-col" data-col={id} aria-label={title}>
    <SectionHead title={<Tip tip={tip}><span>{title}</span></Tip>} count={list.length} countLabel={ideasSay(list.length)} />
    {list.length ? list.map(i => <Mini key={i.id} i={i} />) : <Empty>None</Empty>}
  </section>;
}

/** The idea just moved, until the list shows it in its new column. */
let moved: { id: string; to: string } | null = null;
/** Moves an idea to another column. Its card is drawn anew there, so focus on the old one goes to its grip (BoardCard). */
async function moveTo(i: Idea, c: (typeof COLS)[number]) {
  const m = moved = { id: i.id, to: c.k };
  if (!await editIdea(i.id, { horizon: c.h }) && moved === m) moved = null;
}

/** One idea on the board: its grip and Move to menu for who may change it. */
function BoardCard({ i }: { i: Idea }) {
  const { setNode, style, dragging, handle } = useSortableItem(i.id, `Move ${i.title}`), at = colOf(i);
  useEffect(() => {
    if (moved?.id !== i.id || moved.to !== at) return;
    moved = null;
    if (document.activeElement === document.body) document.querySelector<HTMLElement>(`#id-board [data-idea="${i.id}"] .drag-handle`)?.focus();
  }, [i.id, at]);
  return <li ref={setNode} style={style} className={dragging ? 'drag-gap' : undefined}>
    <Card compact className="id-bc" data-idea={i.id}>
      {i.can_edit ? <DragHandle {...handle} /> : null}
      <span className="card-t">{i.title}</span>
      {i.can_edit ? <RowMenu id={`id-hz-${i.id}`} label={`Move ${i.title}`} tip="Move to" data-horizon={i.id}>
        {COLS.filter(c => c.k !== at).map(c => <Item key={c.k} data-to={c.k} onSelect={() => void moveTo(i, c)}><Ico n="swap" />{`Move to ${c.l}`}</Item>)}
      </RowMenu> : null}
      <MiniMeta i={i} scores />
    </Card>
  </li>;
}

/** Now, next and later, with the ideas not sorted yet first. Dropping an idea in another column sets when it's for. */
export function Board({ list }: { list: Idea[] }) {
  const by = new Map(list.map(i => [i.id, i]));
  const groups = Object.fromEntries(COLS.map(c => [c.k, list.filter(i => colOf(i) === c.k).map(i => i.id)]));
  const move = (id: string, to: string) => {
    const i = by.get(id), c = COLS.find(x => x.k === to);
    if (i && c && colOf(i) !== to) void moveTo(i, c);
  };
  return <SortableGroups groups={groups} onMove={move} ordered={false} name={id => by.get(id)?.title ?? ''} groupName={k => COLS.find(c => c.k === k)?.l ?? ''}
    overlay={id => <div className="drag-card"><Ico n="grip" />{by.get(id)?.title ?? ''}</div>}>
    <div className="id-board" id="id-board">{COLS.map(c => <SortableGroup key={c.k} id={c.k}>{(ids, dropRef, isOver) =>
      <section ref={dropRef} className={'id-col' + (isOver ? ' over' : '')} data-col={c.k} aria-label={c.l}>
        <SectionHead title={c.l} count={ids.length} countLabel={ideasSay(ids.length)} />
        {ids.length ? <ul className="id-cards">{ids.map(id => { const i = by.get(id); return i ? <BoardCard key={id} i={i} /> : null })}</ul> : <Empty>None</Empty>}
      </section>}
    </SortableGroup>)}</div>
  </SortableGroups>;
}

/** Value up, effort across: four quadrants, and the ideas without both scores under them. */
export function Matrix({ list }: { list: Idea[] }) {
  const un = list.filter(i => quadrant(i.value, i.effort) === null);
  return <>
    <div className="id-matrix" id="id-matrix" role="group" aria-label="Value and effort">
      <span className="id-ax id-axv"><Ico n="arrow-up" />More value</span><span className="id-ax id-axe">More effort<Ico n="chev-right" /></span>
      {QUADRANTS.map(q => <Col key={q} id={q} title={QUADRANT_LABEL[q].l} tip={QUADRANT_LABEL[q].tip} list={list.filter(i => quadrant(i.value, i.effort) === q)} />)}
    </div>
    {un.length ? <div className="id-board"><Col id="unscored" title="Not scored yet" list={un} /></div> : null}
  </>;
}
