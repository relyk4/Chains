// A retro board (#329): the bar (name, who's here, the timer, Copy invite link, Reveal and the Retro menu), last
// sprint's open actions on top, then the three columns. Cards are dragged onto a card to group them, or onto a column
// to move them; each card's menu does the same without a mouse. A finished board shows the same, read-only.
import { useEffect, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { timerText } from '../model/poker';
import { addCard, copyRetroLink, dot, editCard, finishRetro, groupCard, leaveRetro, removeCard, renameColumn, reveal, setRetroOptions, type Board, type Card, type TaskRef } from '../state/retro';
import { toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { AppBarStart } from './Main';
import { when } from './Retro';
import { TaskDialog } from './RetroTask';
import { SearchBox } from './Search';

const TIMERS = [180, 300, 600];
const mmss = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
const taskSay = (t: TaskRef) => t.gone ? `Task gone from ${t.plan_name}` : `Task in ${t.plan_name} · ${t.status === 'done' ? 'Done' : t.status === 'doing' ? 'In progress' : 'To do'}`;

export function BoardView({ b, at }: { b: Board; at: number }) {
  const ro = b.finished !== null, [menu, setMenu] = useState(false), [ending, setEnding] = useState(false), [task, setTask] = useState<Card | null>(null);
  const waiting = b.hidden && !b.revealed && !ro;
  return <>
    <header className="appbar pk-bar">
      <AppBarStart />
      <div className="pk-head">
        <h2 className="pk-ttl" id="rt-ttl">{b.name}</h2>
        {ro ? <span className="pk-pill" id="rt-done">{`Finished ${when(b.finished!)}`}</span>
          : <span className="pk-pill live" id="rt-here" aria-label={`Live, ${b.here} here`}><span className="pk-dot" /><span className="pk-wide-only">{`Live · ${b.here} here`}</span><span className="pk-narrow-only">{String(b.here)}</span></span>}
        {ro ? null : <span className="pk-pill pk-wide-only" id="rt-dots">{`${b.dots_left} of ${b.dots} dots left`}</span>}
        {b.ends_in !== null && !ro ? <Countdown key={`${b.rev}`} left={b.ends_in} at={at} /> : null}
      </div>
      <SearchBox />
      {ro ? null : <button className="btn pk-inv" id="rt-invite" aria-label="Copy invite link" onClick={() => copyRetroLink(b.id)}><Ico n="link" /><span>Copy invite link</span></button>}
      {waiting && b.can_facilitate ? <button className="btn pri" id="rt-reveal" onClick={() => { void reveal().then(ok => { if (ok) toast('Cards revealed.') }) }}><Ico n="eye" />Reveal</button> : null}
      <Menu id="rt-menu" label="Retro" open={menu} onOpenChange={setMenu} trigger={<button className="btn pk-sess" id="rt-more" aria-label="Retro"><span className="pk-wide-only">Retro</span><Ico n="chev-down" c="pk-wide-only" /><Ico n="more" c="pk-narrow-only" /></button>}>
        {!ro && b.can_facilitate ? <>
          <Check id="rt-hide" checked={b.hidden} onSelect={() => { void setRetroOptions({ hidden: !b.hidden }).then(ok => { if (ok) toast(b.hidden ? 'Cards show as they are added.' : 'Cards are hidden until you reveal them.') }) }}>Hide cards until revealed</Check>
          <Sep />
          {TIMERS.map(t => <Item key={t} data-timer={String(t)} onSelect={() => { void setRetroOptions({ timer: t }).then(ok => { if (ok) toast(`Timer set to ${timerText(t)}.`) }) }}><Ico n="clock" />{`Timer: ${timerText(t)}`}</Item>)}
          {b.ends_in !== null ? <Item id="rt-timer-off" onSelect={() => { void setRetroOptions({ timer: 0 }) }}><Ico n="x" />Stop the timer</Item> : null}
          <Sep />
        </> : null}
        <Item id="rt-leave" onSelect={() => { void leaveRetro() }}><Ico n="log-out" />{ro ? 'Back to retros' : 'Leave retro'}</Item>
        {!ro && b.can_facilitate ? <Item id="rt-finish" className="danger" onSelect={() => setEnding(true)}><Ico n="check" />Finish retro</Item> : null}
      </Menu>
    </header>
    <div className="content rt-body">
      <p className="hint rt-sub">{[b.team ?? 'No team', b.sprint ? `Sprint ${b.sprint}` : '', `Facilitator ${b.facilitator}`, waiting ? 'Cards are hidden until the facilitator reveals them' : ''].filter(Boolean).join(' · ')}</p>
      {b.carried.length ? <section className="rt-carried" id="rt-carried" aria-labelledby="rt-car-h">
        <h3 className="pk-h" id="rt-car-h">{`Open actions from last time · ${b.carried.length}`}</h3>
        <ul>{b.carried.map(c => <li key={c.id}><Ico n="list-checks" /><span className="rt-ct">{c.text}</span>
          {c.owner ? <span className="pk-sm">{c.owner}</span> : null}{c.task ? <span className="pk-sm">{taskSay(c.task)}</span> : null}<span className="pk-sm">{c.from}</span></li>)}</ul>
      </section> : null}
      <div className="rt-cols">{b.columns.map(c => <Column key={c.id} b={b} col={c} ro={ro} onTask={setTask} />)}</div>
    </div>
    <TaskDialog card={task} onClose={() => setTask(null)} />
    <DialogShell open={ending} onClose={() => setEnding(false)} dismiss="backdrop" labelledBy="rt-end-h" className="sm">
      <h2 id="rt-end-h">Finish {b.name}?</h2>
      <p>The board is kept, read-only, under Finished. Its actions show at the top of the team's next retro.</p>
      <div className="btns"><button className="btn pri" id="rt-end-ok" onClick={() => { void finishRetro().then(() => setEnding(false)) }}><Ico n="check" />Finish retro</button><button className="btn" onClick={() => setEnding(false)}>Cancel</button></div>
    </DialogShell>
  </>;
}

/** The timer, counted down from the server's seconds left as of the reply, so every page shows the same time. */
function Countdown({ left, at }: { left: number; at: number }) {
  const [now, setNow] = useState(at);
  useEffect(() => { const t = setInterval(() => setNow(performance.now()), 250); return () => clearInterval(t) }, []);
  const n = Math.max(0, left - Math.max(0, now - at) / 1000);
  return <span className={'pk-pill' + (n <= 10 ? ' rt-low' : '')} id="rt-timer" role="timer" aria-live="off" aria-label={`Timer, ${Math.ceil(n)} seconds left`}><Ico n="clock" />{n > 0 ? mmss(Math.ceil(n)) : 'Time\'s up'}</span>;
}

/** The card id being dragged, shared by the columns (one drag at a time). */
let dragging: string | null = null;

function Column({ b, col, ro, onTask }: { b: Board; col: Board['columns'][number]; ro: boolean; onTask: (c: Card) => void }) {
  const [text, setText] = useState(''), [naming, setNaming] = useState<string | null>(null), [over, setOver] = useState(false);
  const roots = b.cards.filter(c => c.col === col.id && (!c.group || !b.cards.some(x => x.id === c.group)));
  const add = (e: FormEvent) => { e.preventDefault(); const t = text.trim(); if (t) void addCard(col.id, t).then(ok => { if (ok) setText('') }) };
  const name = () => { const n = naming?.trim(); setNaming(null); if (n && n !== col.name) void renameColumn(col.id, n) };
  const drop = (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const id = dragging; dragging = null;
    const c = b.cards.find(x => x.id === id);
    if (c && (c.col !== col.id || c.group)) void editCard(c.id, { col: col.id });
  };
  return <section className={'rt-col' + (over ? ' over' : '')} data-col={col.id} aria-labelledby={`rt-ch-${col.id}`}
    onDragOver={ro ? undefined : e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={ro ? undefined : drop}>
    <div className="rt-ch">
      {naming !== null ? <input className="rt-cn" aria-label="Column name" maxLength={60} autoFocus value={naming} onChange={e => setNaming(e.target.value)} onBlur={name}
        onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') name(); else if (e.key === 'Escape') setNaming(null) }} />
        : <h3 className="pk-h" id={`rt-ch-${col.id}`}>{`${col.name} · ${b.cards.filter(c => c.col === col.id).length}`}</h3>}
      {ro || naming !== null ? null : <IconButton icon="pencil" className="sm" data-rename={col.id} label={`Rename ${col.name}`} onClick={() => setNaming(col.name)} />}
    </div>
    <ul className="rt-cards">{roots.map(c => <li key={c.id}>
      <CardView b={b} c={c} ro={ro} onTask={onTask} />
      {b.cards.some(x => x.group === c.id) ? <ul className="rt-group">{b.cards.filter(x => x.group === c.id).map(x => <li key={x.id}><CardView b={b} c={x} ro={ro} onTask={onTask} /></li>)}</ul> : null}
    </li>)}</ul>
    {ro ? null : <form className="rt-add" onSubmit={add}>
      <input data-add={col.id} aria-label={`Add a card to ${col.name}`} maxLength={500} placeholder="Add a card…" value={text} onChange={e => setText(e.target.value)} />
      <IconButton icon="plus" type="submit" label={`Add to ${col.name}`} disabled={!text.trim()} />
    </form>}
  </section>;
}

function CardView({ b, c, ro, onTask }: { b: Board; c: Card; ro: boolean; onTask: (c: Card) => void }) {
  const [menu, setMenu] = useState(false), [over, setOver] = useState(false);
  const hidden = c.text === null, canGroup = !ro && !hidden;
  const drop = (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation(); setOver(false);
    const id = dragging; dragging = null;
    if (id && id !== c.id) void groupCard(id, c.id);
  };
  return <div className={'rt-card' + (hidden ? ' hid' : '') + (c.mine ? ' mine' : '') + (over ? ' over' : '')} data-card={c.id} draggable={canGroup}
    onDragStart={e => { dragging = c.id; e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => { dragging = null }}
    onDragOver={canGroup ? e => { e.preventDefault(); e.stopPropagation(); setOver(true) } : undefined} onDragLeave={() => setOver(false)} onDrop={canGroup ? drop : undefined}>
    <p className="rt-ct">{hidden ? 'Hidden until the reveal' : c.text}</p>
    <div className="rt-cf">
      <span className="pk-sm">{c.by_name ?? 'Someone'}{c.owner ? ` · Owner ${c.owner}` : ''}</span>
      {c.task ? <span className={'chip rt-task' + (c.task.gone ? ' gone' : '')} data-task={c.task.item}>{taskSay(c.task)}</span> : null}
      <span className="pk-sp" />
      <button className={'rt-dots' + (c.voted ? ' on' : '')} disabled={ro || hidden} aria-pressed={c.voted > 0} data-dot={c.id}
        aria-label={`${c.votes} ${c.votes === 1 ? 'dot' : 'dots'}${c.voted ? `, ${c.voted} yours` : ''}. Add a dot`} onClick={() => void dot(c.id, true)}>
        <span className="pk-dot" />{String(c.votes)}
      </button>
      {ro || hidden && !c.mine ? null : <Menu id={`rt-cm-${c.id}`} label="Card" open={menu} onOpenChange={setMenu} trigger={<button className="btn sm quiet rt-cmb" aria-label="Card actions"><Ico n="more" /></button>}>
        {c.voted ? <Item data-undot={c.id} onSelect={() => void dot(c.id, false)}><Ico n="minus" />Take back a dot</Item> : null}
        {c.col === 'actions' && !c.task && !hidden ? <Item data-mktask={c.id} onSelect={() => onTask(c)}><Ico n="map" />Make a plan task…</Item> : null}
        {c.group ? <Item data-ungroup={c.id} onSelect={() => void groupCard(c.id, null)}><Ico n="unlink" />Take out of the group</Item> : null}
        {b.columns.filter(x => x.id !== c.col).map(x => <Item key={x.id} onSelect={() => void editCard(c.id, { col: x.id })}><Ico n="swap" />{`Move to ${x.name}`}</Item>)}
        {c.mine || b.can_facilitate ? <><Sep /><Item className="danger" data-rmcard={c.id} onSelect={() => void removeCard(c.id)}><Ico n="trash" />Remove card</Item></> : null}
      </Menu>}
    </div>
  </div>;
}
