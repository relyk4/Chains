// A retro card (#329): its words, who wrote it, its votes (dots and, since #359, dislikes, each with a take-back), its
// task, and its comment thread, which opens under it. Someone else's card before the reveal shows none of that but its
// place and votes.
import { useState, type DragEvent, type FormEvent } from 'react';
import { addComment, dot, editCard, groupCard, removeCard, removeComment, type Board, type Card, type TaskRef } from '../state/retro';
import { IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Item, Menu, Sep } from '../ui/menus';
import { Tip } from '../ui/Tip';

/** The card id being dragged, shared by the columns and cards (one drag at a time). */
let dragging: string | null = null;
export const drag = { take: () => { const id = dragging; dragging = null; return id } };

export const taskSay = (t: TaskRef) => t.gone ? `Task gone from ${t.plan_name}` : `Task in ${t.plan_name} · ${t.status === 'done' ? 'Done' : t.status === 'doing' ? 'In progress' : 'To do'}`;
const stamp = (sec: number) => new Date(sec * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function CardView({ b, c, ro, onTask }: { b: Board; c: Card; ro: boolean; onTask: (c: Card) => void }) {
  const [menu, setMenu] = useState(false), [over, setOver] = useState(false), [thread, setThread] = useState(false);
  const hidden = c.text === null, canGroup = !ro && !hidden, n = c.comments?.length ?? 0;
  const drop = (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation(); setOver(false);
    const id = drag.take();
    if (id && id !== c.id) void groupCard(id, c.id);
  };
  const vote = !ro && !hidden;
  return <div className={'rt-card' + (hidden ? ' hid' : '') + (c.mine ? ' mine' : '') + (over ? ' over' : '')} data-card={c.id} draggable={canGroup}
    onDragStart={e => { dragging = c.id; e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => { dragging = null }}
    onDragOver={canGroup ? e => { e.preventDefault(); e.stopPropagation(); setOver(true) } : undefined} onDragLeave={() => setOver(false)} onDrop={canGroup ? drop : undefined}>
    <p className="rt-ct">{hidden ? 'Hidden until the reveal' : c.text}</p>
    {c.task ? <span className={'chip rt-task' + (c.task.gone ? ' gone' : '')} data-task={c.task.item}>{taskSay(c.task)}</span> : null}
    <span className="pk-sm rt-by">{c.by_name ?? 'Someone'}{c.owner ? ` · Owner ${c.owner}` : ''}</span>
    <div className="rt-cf">
      <Votes c={c} down={false} on={vote} />
      <Votes c={c} down on={vote} />
      {c.comments ? <button className={'rt-vote rt-cmt' + (thread ? ' on' : '')} data-comments={c.id} aria-expanded={thread} aria-label={`${n} ${n === 1 ? 'comment' : 'comments'}. ${thread ? 'Hide' : 'Show'} the thread`} onClick={() => setThread(t => !t)}>
        <Ico n="message" />{String(n)}
      </button> : null}
      <span className="pk-sp" />
      {ro || hidden && !c.mine ? null : <Menu id={`rt-cm-${c.id}`} label="Card" open={menu} onOpenChange={setMenu} trigger={<button className="btn sm quiet rt-cmb" aria-label="Card actions"><Ico n="more" /></button>}>
        {c.col === 'actions' && !c.task && !hidden ? <Item data-mktask={c.id} onSelect={() => onTask(c)}><Ico n="map" />Make a plan task…</Item> : null}
        {c.group ? <Item data-ungroup={c.id} onSelect={() => void groupCard(c.id, null)}><Ico n="unlink" />Take out of the group</Item> : null}
        {b.columns.filter(x => x.id !== c.col).map(x => <Item key={x.id} onSelect={() => void editCard(c.id, { col: x.id })}><Ico n="swap" />{`Move to ${x.name}`}</Item>)}
        {c.mine || b.can_facilitate ? <><Sep /><Item className="danger" data-rmcard={c.id} onSelect={() => void removeCard(c.id)}><Ico n="trash" />Remove card</Item></> : null}
      </Menu>}
    </div>
    {thread && c.comments ? <Thread c={c} ro={ro} /> : null}
  </div>;
}

/** A card's dots (or dislikes): the count gives one, the minus beside it takes yours back. */
function Votes({ c, down, on }: { c: Card; down: boolean; on: boolean }) {
  const all = down ? c.downs : c.votes, mine = down ? c.downed : c.voted, what = down ? 'dislike' : 'dot';
  const words = `${all} ${all === 1 ? what : what + 's'}${mine ? `, ${mine} yours` : ''}`;
  return <span className="rt-vg">
    <Tip tip={on ? `${words}. Give a ${what}` : words}><button className={'rt-vote' + (down ? ' down' : ' up') + (mine ? ' on' : '')} disabled={!on} aria-pressed={mine > 0}
      data-dot={down ? undefined : c.id} data-down={down ? c.id : undefined} aria-label={`${words}. Give a ${what}`} onClick={() => void dot(c.id, true, down)}>
      {down ? <Ico n="thumbs-down" /> : <span className="pk-dot" />}{String(all)}
    </button></Tip>
    {on && mine ? <IconButton icon="minus" className="sm quiet rt-undo" data-undot={down ? undefined : c.id} data-undown={down ? c.id : undefined} label={`Take back a ${what}`} onClick={() => void dot(c.id, false, down)} /> : null}
  </span>;
}

function Thread({ c, ro }: { c: Card; ro: boolean }) {
  const [text, setText] = useState(''), list = c.comments ?? [];
  const send = (e: FormEvent) => { e.preventDefault(); const t = text.trim(); if (t) void addComment(c.id, t).then(ok => { if (ok) setText('') }) };
  return <div className="rt-thread" data-thread={c.id}>
    {list.length ? <ul>{list.map(m => <li key={m.id} data-comment={m.id}>
      <div className="rt-cmh"><span className="rt-cmw"><span className="rt-cma">{m.by_name}</span><span className="pk-sm">{stamp(m.at)}</span></span>
        {!ro && m.can_delete ? <IconButton icon="x" className="sm quiet" data-rmcomment={m.id} label={`Delete ${m.mine ? 'your' : `${m.by_name}'s`} comment`} onClick={() => void removeComment(c.id, m.id)} /> : null}</div>
      <p className="rt-ct">{m.text}</p>
    </li>)}</ul> : <p className="pk-sm">No comments yet.</p>}
    {ro || list.length >= 50 ? null : <form className="rt-add" onSubmit={send}>
      <input data-comment-add={c.id} aria-label="Add a comment" maxLength={500} placeholder="Add a comment…" value={text} onChange={e => setText(e.target.value)} />
      <IconButton icon="plus" type="submit" label="Add comment" disabled={!text.trim()} />
    </form>}
  </div>;
}
