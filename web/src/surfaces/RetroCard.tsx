// A retro card (#329): its words, who wrote it, its votes (dots and, since #359, holes; the board's menu clears yours,
// #368), its task, and its comment thread, which opens under it. Someone else's card before the reveal shows none of that but its
// place and votes.
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { addComment, dot, editCard, groupCard, removeCard, removeComment, type Board, type Card, type TaskRef } from '../state/retro';
import { yearOpt } from '../../../shared/dates';
import { toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Item, Sep } from '../ui/menus';
import { Meta, RowMenu } from '../ui/parts';
import { Tip } from '../ui/Tip';

/** The card id being dragged, shared by the columns and cards (one drag at a time). */
let dragging: string | null = null;
export const drag = { take: () => { const id = dragging; dragging = null; return id } };

export const taskSay = (t: TaskRef) => t.gone ? `Task gone from ${t.plan_name}` : `Task in ${t.plan_name} · ${t.status === 'done' ? 'Done' : t.status === 'doing' ? 'In progress' : 'Not started'}`;
const stamp = (sec: number) => new Date(sec * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', ...yearOpt(sec), hour: 'numeric', minute: '2-digit' });

/** Cards' words being changed, by card id: kept by the board, so a card someone moves meanwhile keeps its draft. */
export interface Drafts { of: Record<string, string>; set: (id: string, text: string | null) => void }

export function CardView({ b, c, ro, onTask, drafts }: { b: Board; c: Card; ro: boolean; onTask: (c: Card) => void; drafts: Drafts }) {
  const [menu, setMenu] = useState(false), [over, setOver] = useState(false), [thread, setThread] = useState(false);
  const [grouping, setGrouping] = useState(false);
  const hidden = c.text === null, canGroup = !ro && !hidden, n = c.comments?.length ?? 0;
  const by = (c.by_name ?? 'Someone') + (c.owner ? ` · Owner ${c.owner}` : '');
  const drop = (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation(); setOver(false);
    const id = drag.take();
    if (id && id !== c.id) void groupCard(id, c.id);
  };
  const vote = !ro && !hidden, write = !ro && c.mine && !hidden, draft = write ? drafts.of[c.id] : undefined, start = () => drafts.set(c.id, c.text ?? '');
  // What it can be grouped with: any card shown, a group by its first card, less its own group.
  const mates = canGroup ? b.cards.filter(x => x.text !== null && x.group === null && x.id !== c.id && x.id !== c.group) : [];
  return <div className={'rt-card' + (hidden ? ' hid' : '') + (c.mine ? ' mine' : '') + (over ? ' over' : '')} data-card={c.id} draggable={canGroup && draft === undefined}
    onDragStart={e => { dragging = c.id; e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => { dragging = null }}
    onDragOver={canGroup ? e => { e.preventDefault(); e.stopPropagation(); setOver(true) } : undefined} onDragLeave={() => setOver(false)} onDrop={canGroup ? drop : undefined}>
    {draft !== undefined ? <Words c={c} text={draft} onText={t => drafts.set(c.id, t)} onClose={() => drafts.set(c.id, null)} /> : <p className="rt-ct" onDoubleClick={write ? start : undefined}>{hidden ? 'Hidden until the reveal' : c.text}</p>}
    {c.task ? <span className={'chip rt-task' + (c.task.gone ? ' gone' : '')} data-task={c.task.item}>{taskSay(c.task)}</span> : null}
    <div className="rt-cf">
      <Meta as="span" className="rt-by" data-tip={by} data-tipcut="">{by}</Meta>
      <Votes c={c} down={false} on={vote} left={b.dots_left} />
      <Votes c={c} down on={vote} left={b.downs_left} />
      {c.comments ? <button className={'rt-vote rt-cmt' + (thread ? ' on' : '') + (n || thread ? '' : ' zero')} data-comments={c.id} aria-expanded={thread} aria-label={`${n} ${n === 1 ? 'comment' : 'comments'}. ${thread ? 'Hide' : 'Show'} the thread`} onClick={() => setThread(t => !t)}>
        <Ico n="message" />{String(n)}
      </button> : null}
      {ro || hidden && !c.mine ? null : <RowMenu id={`rt-cm-${c.id}`} label="Card actions" className="rt-cmb" open={menu} onOpenChange={setMenu}>
        {c.col === 'actions' && !c.task && !hidden ? <Item data-mktask={c.id} onSelect={() => onTask(c)}><Ico n="map" />Make a plan task…</Item> : null}
        {write ? <Item data-editcard={c.id} onSelect={start}><Ico n="pencil" />Edit words</Item> : null}
        {mates.length ? <Item data-groupwith={c.id} onSelect={() => setGrouping(true)}><Ico n="link" />Group with…</Item> : null}
        {c.group ? <Item data-ungroup={c.id} onSelect={() => void groupCard(c.id, null)}><Ico n="unlink" />Take out of the group</Item> : null}
        {b.columns.filter(x => x.id !== c.col).map(x => <Item key={x.id} onSelect={() => void editCard(c.id, { col: x.id })}><Ico n="swap" />{`Move to ${x.name}`}</Item>)}
        {c.mine || b.can_facilitate ? <><Sep /><Item className="danger" data-rmcard={c.id} onSelect={() => void removeCard(c.id)}><Ico n="trash" />Remove card</Item></> : null}
      </RowMenu>}
    </div>
    {thread && c.comments ? <Thread c={c} ro={ro} /> : null}
    <DialogShell open={grouping} onClose={() => setGrouping(false)} dismiss="backdrop" labelledBy={`rt-gr-h-${c.id}`} className="sm">
      {grouping ? <GroupWith b={b} c={c} mates={mates} onClose={() => setGrouping(false)} /> : null}
    </DialogShell>
  </div>;
}

/** The writer changes a card's words in place: Enter saves, Escape leaves them. */
function Words({ c, text, onText, onClose }: { c: Card; text: string; onText: (t: string) => void; onClose: () => void }) {
  const busy = useRef(false), box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Once the menu that opened it has given the focus back to its button; closed, the focus goes there again.
    let t = 0;
    const f = requestAnimationFrame(() => { t = window.setTimeout(() => { const el = box.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length) }) });
    return () => { cancelAnimationFrame(f); clearTimeout(t); requestAnimationFrame(() => { if (document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-card="${c.id}"] .rt-cmb`)?.focus() }) };
  }, [c.id]);
  const save = () => {
    const t = text.trim();
    if (!t || busy.current) return;
    if (t === c.text) { onClose(); return }
    busy.current = true;
    void editCard(c.id, { text: t }).then(ok => { busy.current = false; if (ok) onClose() });
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
    else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); save() }
  };
  return <form className="rt-words" onSubmit={e => { e.preventDefault(); save() }}>
    <textarea ref={box} aria-label="The card's words" rows={3} maxLength={500} value={text} data-words={c.id} onChange={e => onText(e.target.value)} onKeyDown={key} />
    <div className="btns"><button className="btn sm pri" type="submit" disabled={!text.trim()}>Save</button><button className="btn sm" type="button" onClick={onClose}>Cancel</button></div>
  </form>;
}

/** Puts the card in a group without dragging it (#684). */
function GroupWith({ b, c, mates, onClose }: { b: Board; c: Card; mates: Card[]; onClose: () => void }) {
  const [into, setInto] = useState(mates[0]?.id ?? ''), pick = mates.some(x => x.id === into) ? into : mates[0]?.id ?? '';
  const colName = (id: string) => b.columns.find(x => x.id === id)?.name ?? '';
  return <form onSubmit={e => { e.preventDefault(); if (pick) void groupCard(c.id, pick).then(ok => { if (ok) onClose() }) }}>
    <h2 id={`rt-gr-h-${c.id}`}>Group with another card</h2>
    <p>{c.text}</p>
    <label className="field">Group it under<Select id="rt-gr-pick" value={pick} onChange={setInto} options={mates.map(x => ({ v: x.id, l: `${x.text} (${colName(x.col)})` }))} /></label>
    <div className="btns"><button className="btn pri" id="rt-gr-ok" type="submit" disabled={!pick}><Ico n="link" />Group</button><button className="btn" type="button" onClick={onClose}>Cancel</button></div>
  </form>;
}

/** A card's dots (or holes, a ring): the count gives one while you have some left. */
function Votes({ c, down, on, left }: { c: Card; down: boolean; on: boolean; left: number }) {
  const all = down ? c.downs : c.votes, mine = down ? c.downed : c.voted, what = down ? 'hole' : 'dot';
  const words = `${all} ${all === 1 ? what : what + 's'}${mine ? `, ${mine} yours` : ''}`;
  // Off, not disabled, once they're used up: it can still be reached and says how to get them back.
  const none = on && left < 1, act = none ? `No ${what}s left. Clear my votes, in the Retro menu, gives them back` : `Give a ${what}`;
  return <Tip tip={on ? `${words}. ${act}` : words}><button className={'rt-vote' + (down ? ' down' : ' up') + (mine ? ' on' : '') + (all ? '' : ' zero')} disabled={!on} aria-disabled={none || undefined} aria-pressed={mine > 0}
    data-dot={down ? undefined : c.id} data-down={down ? c.id : undefined} aria-label={`${words}. ${act}`} onClick={() => { if (none) toast(act + '.'); else void dot(c.id, down) }}>
    <span className={down ? 'rt-hole' : 'pk-dot'} />{String(all)}
  </button></Tip>;
}

function Thread({ c, ro }: { c: Card; ro: boolean }) {
  const [text, setText] = useState(''), list = c.comments ?? [], sending = useRef(false);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending.current) return;
    sending.current = true;
    void addComment(c.id, t).then(ok => { sending.current = false; if (ok) setText('') });
  };
  return <div className="rt-thread" data-thread={c.id}>
    {list.length ? <ul>{list.map(m => <li key={m.id} data-comment={m.id}>
      <div className="rt-cmh"><span className="rt-cmw"><span className="rt-cma">{m.by_name}</span><Meta as="span">{stamp(m.at)}</Meta></span>
        {!ro && m.can_delete ? <IconButton icon="x" className="sm quiet" data-rmcomment={m.id} label={`Delete ${m.mine ? 'your' : `${m.by_name}'s`} comment`} onClick={() => void removeComment(c.id, m.id)} /> : null}</div>
      <p className="rt-ct">{m.text}</p>
    </li>)}</ul> : <Meta>No comments yet.</Meta>}
    {ro || list.length >= 50 ? null : <form className="rt-add" onSubmit={send}>
      <input data-comment-add={c.id} aria-label="Add a comment" maxLength={500} placeholder="Add a comment…" value={text} onChange={e => setText(e.target.value)} />
      <IconButton icon="plus" type="submit" label="Add comment" disabled={!text.trim()} />
    </form>}
  </div>;
}
