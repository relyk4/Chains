// A retro board (#329): the bar (name, who's here, votes left, Copy invite link, Reveal and the Retro menu, which
// clears your votes), the timer, last sprint's open actions, then the columns, each with its own colour (#359, picked in
// its menu since #368). Cards are dragged onto a card to group them, or onto a column to move them; each card's menu
// does the same without a mouse. The facilitator adds, renames, colours, moves (by its grip, or Move left and
// right in its menu) and removes columns from their headers. A finished board shows the same, read-only, and can be archived or
// deleted.
import { arrayMove } from '@dnd-kit/sortable';
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { stampDay } from '../../../shared/dates';
import { timerText } from '../model/poker';
import { addCard, addColumn, archiveRetro, clearMyVotes, colourColumn, copyRetroLink, deleteRetro, editCard, finishRetro, leaveRetro, moveColumn, removeColumn, renameColumn, reveal, saveTemplate, setRetroOptions, type Board, type Card } from '../state/retro';
import { orToast, toast } from '../state/store';
import { Confirm } from '../ui/Confirm';
import { giveBack } from '../ui/back';
import { Count, IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { DragHandle, SortableList, useSortableItem } from '../ui/dnd';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { Info } from '../ui/Info';
import { Meta, RowMenu, SectionHead } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { useMedia } from '../ui/useMedia';
import { ChatButton, ChatPanel } from './Chat';
import { AppBarStart } from './Main';
import { CardView, drag, taskSay, type Drafts } from './RetroCard';
import { TaskDialog } from './RetroTask';
import { SearchBox } from './Search';

const TIMERS = [180, 300, 600];
const mmss = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
const pl = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** A column's accent: the three it starts with keep theirs; added ones take 4–6 by their id, so moving keeps it. */
const DEFAULT_TONE: Record<string, number> = { well: 1, improve: 2, actions: 3 };
export const toneOf = (c: { id: string; tone?: number | null }) => c.tone ?? DEFAULT_TONE[c.id] ?? 4 + [...c.id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 3;
const TONES = [1, 2, 3, 4, 5, 6];
const VOTE_TIP = 'Vote on the cards that matter most: everyone gets a few dots, for, and a few holes, against. Give one with a card\'s dot or ring; Clear my votes in the Retro menu takes all of yours back.';

export function BoardView({ b, at }: { b: Board; at: number }) {
  const ro = b.finished !== null, [menu, setMenu] = useState(false), [ending, setEnding] = useState(false), [del, setDel] = useState(false), [task, setTask] = useState<Card | null>(null), [tpl, setTpl] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  // A dropped column stays where it was put while the server is told; one added or removed meanwhile ends that.
  const [put, setPut] = useState<string[] | null>(null), ids = put?.length === b.columns.length && b.columns.every(c => put.includes(c.id)) ? put : b.columns.map(c => c.id);
  const colOf = (id: string) => b.columns.find(c => c.id === id)!, stacked = useMedia('(max-width: 900px)');
  // A reply on its way can take away a column being carried.
  const nameOf = (id: string) => b.columns.find(c => c.id === id)?.name ?? 'Column';
  const moveTo = (id: string, to: number) => { const next = arrayMove(ids, ids.indexOf(id), to); setPut(next); void moveColumn(id, next[to + 1] ?? null).then(() => setPut(p => p === next ? null : p)) };
  const [words, setWords] = useState<Record<string, string>>({});
  const drafts: Drafts = { of: words, set: (id, t) => setWords(w => t === null ? Object.fromEntries(Object.entries(w).filter(([k]) => k !== id)) : { ...w, [id]: t }) };
  const waiting = b.hidden && !b.revealed && !ro, voted = b.dots_left < b.dots || b.downs_left < b.downs;
  return <>
    <header className="appbar pk-bar">
      <AppBarStart />
      <div className="pk-head">
        <h2 className="pk-ttl" id="rt-ttl">{b.name}</h2>
        {ro ? <span className="pk-pill" id="rt-done">{b.archived ? `Archived ${stampDay(b.archived)}` : `Finished ${stampDay(b.finished!)}`}</span>
          : <span className="pk-pill live" id="rt-here" aria-label={`Live, ${b.here} here`}><span className="pk-dot" /><span className="pk-wide-only">{`Live · ${b.here} here`}</span><span className="pk-narrow-only">{String(b.here)}</span></span>}
        {ro ? null : <Tip tip={`${pl(b.dots_left, 'dot')} left of ${b.dots} to vote for cards, ${pl(b.downs_left, 'hole')} left of ${b.downs} to vote against`}>
          <span className="pk-pill rt-left" id="rt-dots" role="img" tabIndex={0} aria-label={`${pl(b.dots_left, 'dot')} left of ${b.dots}, ${pl(b.downs_left, 'hole')} left of ${b.downs}`}>
            <span className="pk-dot" /><span className="pk-wide-only">{`${pl(b.dots_left, 'dot')} left`}</span><span className="pk-narrow-only">{String(b.dots_left)}</span>
            <span className="rt-dl"><span className="rt-hole" /><span className="pk-wide-only">{`${pl(b.downs_left, 'hole')} left`}</span><span className="pk-narrow-only">{String(b.downs_left)}</span></span>
          </span>
        </Tip>}
        {ro ? null : <Info id="rt-votes-info" label="About votes">{VOTE_TIP}</Info>}
      </div>
      <SearchBox />
      {ro ? null : <button className="btn pk-inv" id="rt-invite" aria-label="Copy invite link" onClick={() => copyRetroLink(b)}><Ico n="link" /><span>Copy invite link</span></button>}
      <ChatButton module="retros" room={ro ? null : `retro:${b.id}`} />
      {waiting && b.can_facilitate ? <button className="btn pri" id="rt-reveal" onClick={() => { void reveal().then(ok => { if (ok) toast('Cards revealed.') }) }}><Ico n="eye" />Reveal</button> : null}
      <Menu id="rt-menu" label="Retro" open={menu} onOpenChange={setMenu} trigger={<button className="btn pk-sess" id="rt-more" aria-label="Retro"><span className="pk-wide-only">Retro</span><Ico n="chev-down" c="pk-wide-only" /><Ico n="more" c="pk-narrow-only" /></button>}>
        {!ro && b.can_facilitate ? <>
          <Check id="rt-hide" checked={b.hidden} onSelect={() => { void setRetroOptions({ hidden: !b.hidden }).then(ok => { if (ok) toast(b.hidden ? 'Cards show as they are added.' : 'Cards are hidden until you reveal them.') }) }}>Hide cards until revealed</Check>
          <Sep />
          {TIMERS.map(t => <Item key={t} data-timer={String(t)} onSelect={() => { void setRetroOptions({ timer: t }).then(ok => { if (ok) toast(`Timer set to ${timerText(t)}.`) }) }}><Ico n="clock" />{`Timer: ${timerText(t)}`}</Item>)}
          {b.ends_in !== null ? <Item id="rt-timer-off" onSelect={() => { void setRetroOptions({ timer: 0 }) }}><Ico n="x" />Stop the timer</Item> : null}
          <Sep />
        </> : null}
        {ro ? null : <><Item id="rt-clear" disabled={!voted} tip={voted ? undefined : 'You have no votes on this board'} onSelect={() => setClearing(true)}><Ico n="x" />Clear my votes…</Item><Sep /></>}
        {b.can_facilitate ? <Item id="rt-savetpl" onSelect={() => setTpl('')}><Ico n="copy" />Save columns as template…</Item> : null}
        <Item id="rt-leave" onSelect={() => { void leaveRetro() }}><Ico n="log-out" />{ro ? 'Back to retros' : 'Leave retro'}</Item>
        {!ro && b.can_facilitate ? <Item id="rt-finish" className="danger" onSelect={() => setEnding(true)}><Ico n="check" />Finish retro</Item> : null}
        {ro && b.can_facilitate ? <>
          <Item id="rt-archive" onSelect={() => { void archiveRetro(b.id, !b.archived) }}><Ico n="archive" />{b.archived ? 'Unarchive' : 'Archive'}</Item>
          <Item id="rt-delete" className="danger" onSelect={() => setDel(true)}><Ico n="trash" />Delete retro…</Item>
        </> : null}
      </Menu>
    </header>
    <div className="content rt-body">
      <div className="rt-top">
        <p className="hint rt-sub">{[b.team ?? 'No team', b.sprint ?? '', `Facilitator ${b.facilitator}`, waiting ? 'Cards are hidden until the facilitator reveals them' : ''].filter(Boolean).join(' · ')}</p>
        {b.ends_in !== null && !ro ? <Countdown key={`${b.rev}`} left={b.ends_in} at={at} /> : null}
      </div>
      {b.carried.length ? <section className="rt-carried" id="rt-carried" aria-labelledby="rt-car-h">
        <SectionHead headingId="rt-car-h" title="Open actions from last time" count={b.carried.length} countLabel={pl(b.carried.length, 'open action')} />
        <ul>{b.carried.map(c => <li key={c.id}><Ico n="list-checks" /><span className="rt-ct">{c.text}</span>
          {c.owner ? <Meta as="span">{c.owner}</Meta> : null}{c.task ? <Meta as="span">{taskSay(c.task)}</Meta> : null}<Meta as="span">{c.from}</Meta></li>)}</ul>
      </section> : null}
      <SortableList ids={ids} axis={stacked ? 'y' : 'x'} onMove={moveTo} name={nameOf} overlay={id => <div className="drag-card rt-lift"><Ico n="grip" />{nameOf(id)}</div>}>
        <div className="rt-cols">
          {ids.map((id, i) => <Column drafts={drafts} key={id} b={b} col={colOf(id)} i={i} ro={ro} onTask={setTask} onMove={to => moveTo(id, to)} />)}
          {!ro && b.can_facilitate && b.columns.length < 8 ? <NewColumn /> : null}
        </div>
      </SortableList>
    </div>
    <ChatPanel note={waiting ? 'Chat shows your name.' : undefined} />
    <TaskDialog card={task} onClose={() => setTask(null)} />
    {clearing ? <Confirm id="rt-clr" title="Clear your votes?" icon="x" ok="Clear my votes" run={() => clearMyVotes().then(() => toast('Your votes are cleared.'))} onClose={() => setClearing(false)}>
      <p>{`Your ${pl(b.dots - b.dots_left, 'dot')} and ${pl(b.downs - b.downs_left, 'hole')} on this board come off the cards, so you can give them again. Everyone else's stay.`}</p>
    </Confirm> : null}
    {ending ? <Confirm id="rt-end" title={`Finish ${b.name}?`} icon="check" ok="Finish retro" run={finishRetro} onClose={() => setEnding(false)}>
      <p>The board is kept, read-only, under Finished. Its actions show at the top of the team's next retro.</p>
    </Confirm> : null}
    <DialogShell open={tpl !== null} onClose={() => setTpl(null)} dismiss="backdrop" labelledBy="rt-tpl-h" className="sm">
      <h2 id="rt-tpl-h">Save columns as a template</h2>
      <p>{`${b.team ?? 'Anyone signed in'} can start a retro with these columns, their colours and prompts. The same name replaces that template.`}</p>
      <form onSubmit={e => { e.preventDefault(); const n = tpl?.trim(); if (n) void saveTemplate(n).then(ok => { if (ok) setTpl(null) }) }}>
        <input id="rt-tpl-name" className="field" aria-label="Template name" maxLength={60} autoFocus placeholder="Template name" value={tpl ?? ''} onChange={e => setTpl(e.target.value)} />
        <div className="btns"><button className="btn pri" id="rt-tpl-ok" type="submit" disabled={!tpl?.trim()}><Ico n="check" />Save template</button><button className="btn" type="button" onClick={() => setTpl(null)}>Cancel</button></div>
      </form>
    </DialogShell>
    {del ? <Confirm id="rt-del" title={`Delete ${b.name}?`} icon="trash" ok="Delete retro" danger run={() => deleteRetro(b.id)} onClose={() => setDel(false)}>
      <p>{`Its ${pl(b.cards.length, 'card')} and their comments go for good. Tasks it made stay on their plans.`}</p>
    </Confirm> : null}
  </>;
}

/** The timer, counted down from the server's seconds left as of the reply, so every page shows the same time. It warns
 * in the last minute and says so when it runs out. */
function Countdown({ left, at }: { left: number; at: number }) {
  const [now, setNow] = useState(at);
  useEffect(() => { const t = setInterval(() => setNow(performance.now()), 250); return () => clearInterval(t) }, []);
  const n = Math.max(0, left - Math.max(0, now - at) / 1000), up = n <= 0;
  return <div className={'rt-timer' + (up ? ' up' : n <= 60 ? ' warn' : '')} id="rt-timer" role="timer" aria-live="off" aria-label={up ? 'Time\'s up' : `Timer, ${Math.ceil(n)} seconds left`}>
    <Ico n={up ? 'alert' : 'clock'} />{up ? 'Time\'s up' : mmss(Math.ceil(n))}
  </div>;
}

/** The facilitator's last column: a button that becomes a name field. */
function NewColumn() {
  const [name, setName] = useState<string | null>(null);
  const add = (e: FormEvent) => { e.preventDefault(); const n = name?.trim(); if (n) void addColumn(n).then(ok => { if (ok) setName(null) }) };
  return name === null ? <button className="btn quiet rt-newcol" id="rt-addcol" onClick={() => setName('')}><Ico n="plus" />Add column</button>
    : <form className="rt-col rt-newcol" onSubmit={add}>
      <input id="rt-colname" aria-label="New column name" maxLength={60} autoFocus placeholder="Column name" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setName(null) }} />
      <div className="btns"><button className="btn pri sm" type="submit" disabled={!name.trim()}>Add</button><button className="btn sm" type="button" onClick={() => setName(null)}>Cancel</button></div>
    </form>;
}

function Column({ b, col, i, ro, onTask, onMove, drafts }: { drafts: Drafts; b: Board; col: Board['columns'][number]; i: number; ro: boolean; onTask: (c: Card) => void; onMove: (to: number) => void }) {
  const [text, setText] = useState(''), [naming, setNaming] = useState<string | null>(null), [over, setOver] = useState(false), [menu, setMenu] = useState(false), [rm, setRm] = useState(false);
  const roots = b.cards.filter(c => c.col === col.id && (!c.group || !b.cards.some(x => x.id === c.group)));
  const n = b.cards.filter(c => c.col === col.id).length, last = b.columns.length - 1, sending = useRef(false);
  // Enter pressed again before the first card is in would post it twice.
  const add = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending.current) return;
    sending.current = true;
    void addCard(col.id, t).then(ok => { sending.current = false; if (ok) setText('') });
  };
  const name = () => { const v = naming?.trim(); setNaming(null); if (v && v !== col.name) void renameColumn(col.id, v) };
  const remove = () => {
    if (n) { setRm(true); return }
    const btn = document.querySelector<HTMLElement>(`[data-colmenu="${col.id}"]`);
    void orToast(removeColumn(col.id)).then(() => { if (btn && [btn, document.body].includes(document.activeElement as HTMLElement)) giveBack(btn) });
  };
  const drop = (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const id = drag.take(), c = b.cards.find(x => x.id === id);
    if (c && (c.col !== col.id || c.group)) void editCard(c.id, { col: col.id });
  };
  const tone = toneOf(col), { setNode, style, dragging, handle } = useSortableItem(col.id, `Reorder column ${col.name}`);
  return <section ref={setNode} style={style} className={'rt-col' + (over ? ' over' : '') + (dragging ? ' drag-gap' : '')} data-col={col.id} data-tone={tone} aria-labelledby={`rt-ch-${col.id}`}
    onDragOver={ro ? undefined : e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={ro ? undefined : drop}>
    <div className="rt-ch">
      {!ro && b.can_facilitate && naming === null ? <DragHandle {...handle} /> : null}
      {naming !== null ? <input className="rt-cn" aria-label="Column name" maxLength={60} autoFocus value={naming} onChange={e => setNaming(e.target.value)} onBlur={name}
        onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') name(); else if (e.key === 'Escape') setNaming(null) }} />
        : <h3 className="pk-h" id={`rt-ch-${col.id}`}>{col.name}</h3>}
      {naming === null ? <Count n={n} label={pl(n, 'card')} /> : null}
      {ro || naming !== null ? null : b.can_facilitate
        ? <RowMenu id={`rt-colm-${col.id}`} label={`${col.name} column actions`} className="rt-cmb" data-colmenu={col.id} open={menu} onOpenChange={setMenu}>
          <Item data-rename={col.id} onSelect={() => setNaming(col.name)}><Ico n="pencil" />Rename</Item>
          {i > 0 ? <Item data-colleft={col.id} onSelect={() => onMove(i - 1)}><Ico n="chev-left" />Move left</Item> : null}
          {i < last ? <Item data-colright={col.id} onSelect={() => onMove(i + 1)}><Ico n="chev-right" />Move right</Item> : null}
          <Sep />
          <div className="sws rt-sws" role="group" aria-label="Colour">{TONES.map(t => <Item key={t} className={'sw2' + (t === tone ? ' on' : '')} data-tone={String(t)} data-coltone={col.id}
            aria-label={`Colour ${t}${t === tone ? ', current' : ''}`} onSelect={() => { if (t !== tone) void colourColumn(col.id, t) }}>{null}</Item>)}</div>
          {col.id !== 'actions' ? <><Sep /><Item className="danger" data-rmcol={col.id} onSelect={remove}><Ico n="trash" />Remove column…</Item></> : null}
        </RowMenu>
        : <IconButton icon="pencil" className="sm" data-rename={col.id} label={`Rename ${col.name}`} onClick={() => setNaming(col.name)} />}
    </div>
    {col.prompt ? <p className="hint rt-prompt">{col.prompt}</p> : null}
    <ul className="rt-cards">{roots.map(c => <li key={c.id}>
      <CardView b={b} c={c} ro={ro} onTask={onTask} drafts={drafts} />
      {b.cards.some(x => x.group === c.id) ? <ul className="rt-group">{b.cards.filter(x => x.group === c.id).map(x => <li key={x.id}><CardView b={b} c={x} ro={ro} onTask={onTask} drafts={drafts} /></li>)}</ul> : null}
    </li>)}</ul>
    {ro ? null : <form className="rt-add" onSubmit={add}>
      <input data-add={col.id} aria-label={`Add a card to ${col.name}`} maxLength={500} placeholder="Add a card…" value={text} onChange={e => setText(e.target.value)} />
      <IconButton icon="plus" type="submit" label={`Add to ${col.name}`} disabled={!text.trim()} />
    </form>}
    {rm ? <Confirm id="rt-rmcol" title={`Remove ${col.name}?`} icon="trash" ok="Remove column" danger run={() => removeColumn(col.id)} onClose={() => setRm(false)}>
      <p>{`Its ${pl(n, 'card')}, with their votes and comments, go too.`}</p>
    </Confirm> : null}
  </section>;
}
