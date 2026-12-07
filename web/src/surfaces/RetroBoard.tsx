// A retro board (#329): the bar (name, who's here, votes left, Copy invite link, Reveal and the Retro menu), the timer,
// last sprint's open actions, then the columns, each with its own colour (#359). Cards are dragged onto a card to group
// them, or onto a column to move them; each card's menu does the same without a mouse. The facilitator adds, renames,
// moves and removes columns from their headers. A finished board shows the same, read-only, and can be archived or
// deleted.
import { useEffect, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { timerText } from '../model/poker';
import { addCard, addColumn, archiveRetro, copyRetroLink, deleteRetro, editCard, finishRetro, leaveRetro, moveColumn, removeColumn, renameColumn, reveal, setRetroOptions, type Board, type Card } from '../state/retro';
import { toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { AppBarStart } from './Main';
import { when } from './Retro';
import { CardView, drag, taskSay } from './RetroCard';
import { TaskDialog } from './RetroTask';
import { SearchBox } from './Search';

const TIMERS = [180, 300, 600];
const mmss = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
const pl = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** A column's accent: the three it starts with keep theirs; added ones take 4–6 by their id, so moving keeps it. */
const DEFAULT_TONE: Record<string, number> = { well: 1, improve: 2, actions: 3 };
const toneOf = (id: string) => DEFAULT_TONE[id] ?? 4 + [...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 3;
const VOTE_TIP = 'Vote for the cards that matter most: everyone gets a few dots and a few dislikes. Give one with a card\'s dot or thumb; the minus next to it takes it back.';

export function BoardView({ b, at }: { b: Board; at: number }) {
  const ro = b.finished !== null, [menu, setMenu] = useState(false), [ending, setEnding] = useState(false), [del, setDel] = useState(false), [task, setTask] = useState<Card | null>(null);
  const waiting = b.hidden && !b.revealed && !ro;
  return <>
    <header className="appbar pk-bar">
      <AppBarStart />
      <div className="pk-head">
        <h2 className="pk-ttl" id="rt-ttl">{b.name}</h2>
        {ro ? <span className="pk-pill" id="rt-done">{b.archived ? `Archived ${when(b.archived)}` : `Finished ${when(b.finished!)}`}</span>
          : <span className="pk-pill live" id="rt-here" aria-label={`Live, ${b.here} here`}><span className="pk-dot" /><span className="pk-wide-only">{`Live · ${b.here} here`}</span><span className="pk-narrow-only">{String(b.here)}</span></span>}
        {ro ? null : <Tip tip={VOTE_TIP}><span className="pk-pill rt-left" id="rt-dots" tabIndex={0} aria-label={`${pl(b.dots_left, 'vote')} left of ${b.dots}, ${pl(b.downs_left, 'dislike')} left of ${b.downs}. ${VOTE_TIP}`}>
          <span className="pk-dot" /><span className="pk-wide-only">{`${pl(b.dots_left, 'vote')} left`}</span><span className="pk-narrow-only">{String(b.dots_left)}</span><span className="pk-wide-only rt-dl"><Ico n="thumbs-down" />{String(b.downs_left)}</span><Ico n="info" c="pk-wide-only" />
        </span></Tip>}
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
        <h3 className="pk-h" id="rt-car-h">{`Open actions from last time · ${b.carried.length}`}</h3>
        <ul>{b.carried.map(c => <li key={c.id}><Ico n="list-checks" /><span className="rt-ct">{c.text}</span>
          {c.owner ? <span className="pk-sm">{c.owner}</span> : null}{c.task ? <span className="pk-sm">{taskSay(c.task)}</span> : null}<span className="pk-sm">{c.from}</span></li>)}</ul>
      </section> : null}
      <div className="rt-cols">
        {b.columns.map((c, i) => <Column key={c.id} b={b} col={c} i={i} ro={ro} onTask={setTask} />)}
        {!ro && b.can_facilitate && b.columns.length < 8 ? <NewColumn /> : null}
      </div>
    </div>
    <TaskDialog card={task} onClose={() => setTask(null)} />
    <DialogShell open={ending} onClose={() => setEnding(false)} dismiss="backdrop" labelledBy="rt-end-h" className="sm">
      <h2 id="rt-end-h">Finish {b.name}?</h2>
      <p>The board is kept, read-only, under Finished. Its actions show at the top of the team's next retro.</p>
      <div className="btns"><button className="btn pri" id="rt-end-ok" onClick={() => { void finishRetro().then(() => setEnding(false)) }}><Ico n="check" />Finish retro</button><button className="btn" onClick={() => setEnding(false)}>Cancel</button></div>
    </DialogShell>
    <DialogShell open={del} onClose={() => setDel(false)} dismiss="backdrop" labelledBy="rt-del-h" className="sm">
      <h2 id="rt-del-h">Delete {b.name}?</h2>
      <p>{`Its ${pl(b.cards.length, 'card')} and their comments go for good. Tasks it made stay on their plans.`}</p>
      <div className="btns"><button className="btn danger" id="rt-del-ok" onClick={() => { void deleteRetro(b.id).then(ok => { if (ok) setDel(false) }) }}><Ico n="trash" />Delete retro</button><button className="btn" onClick={() => setDel(false)}>Cancel</button></div>
    </DialogShell>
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

function Column({ b, col, i, ro, onTask }: { b: Board; col: Board['columns'][number]; i: number; ro: boolean; onTask: (c: Card) => void }) {
  const [text, setText] = useState(''), [naming, setNaming] = useState<string | null>(null), [over, setOver] = useState(false), [menu, setMenu] = useState(false), [rm, setRm] = useState(false);
  const roots = b.cards.filter(c => c.col === col.id && (!c.group || !b.cards.some(x => x.id === c.group)));
  const n = b.cards.filter(c => c.col === col.id).length, last = b.columns.length - 1;
  const add = (e: FormEvent) => { e.preventDefault(); const t = text.trim(); if (t) void addCard(col.id, t).then(ok => { if (ok) setText('') }) };
  const name = () => { const v = naming?.trim(); setNaming(null); if (v && v !== col.name) void renameColumn(col.id, v) };
  const remove = () => { if (n) setRm(true); else void removeColumn(col.id) };
  const drop = (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const c = b.cards.find(x => x.id === drag.take());
    if (c && (c.col !== col.id || c.group)) void editCard(c.id, { col: col.id });
  };
  return <section className={'rt-col' + (over ? ' over' : '')} data-col={col.id} data-tone={toneOf(col.id)} aria-labelledby={`rt-ch-${col.id}`}
    onDragOver={ro ? undefined : e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={ro ? undefined : drop}>
    <div className="rt-ch">
      {naming !== null ? <input className="rt-cn" aria-label="Column name" maxLength={60} autoFocus value={naming} onChange={e => setNaming(e.target.value)} onBlur={name}
        onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') name(); else if (e.key === 'Escape') setNaming(null) }} />
        : <h3 className="pk-h" id={`rt-ch-${col.id}`}>{col.name}</h3>}
      {naming === null ? <span className="chip rt-n" aria-label={pl(n, 'card')}>{String(n)}</span> : null}
      {ro || naming !== null ? null : b.can_facilitate
        ? <Menu id={`rt-colm-${col.id}`} label="Column" open={menu} onOpenChange={setMenu} trigger={<button className="btn sm quiet rt-cmb" data-colmenu={col.id} aria-label={`${col.name} column actions`}><Ico n="more" /></button>}>
          <Item data-rename={col.id} onSelect={() => setNaming(col.name)}><Ico n="pencil" />Rename</Item>
          {i > 0 ? <Item data-colleft={col.id} onSelect={() => void moveColumn(col.id, i - 1)}><Ico n="chev-left" />Move left</Item> : null}
          {i < last ? <Item data-colright={col.id} onSelect={() => void moveColumn(col.id, i + 1)}><Ico n="chev-right" />Move right</Item> : null}
          {col.id !== 'actions' ? <><Sep /><Item className="danger" data-rmcol={col.id} onSelect={remove}><Ico n="trash" />Remove column…</Item></> : null}
        </Menu>
        : <IconButton icon="pencil" className="sm" data-rename={col.id} label={`Rename ${col.name}`} onClick={() => setNaming(col.name)} />}
    </div>
    <ul className="rt-cards">{roots.map(c => <li key={c.id}>
      <CardView b={b} c={c} ro={ro} onTask={onTask} />
      {b.cards.some(x => x.group === c.id) ? <ul className="rt-group">{b.cards.filter(x => x.group === c.id).map(x => <li key={x.id}><CardView b={b} c={x} ro={ro} onTask={onTask} /></li>)}</ul> : null}
    </li>)}</ul>
    {ro ? null : <form className="rt-add" onSubmit={add}>
      <input data-add={col.id} aria-label={`Add a card to ${col.name}`} maxLength={500} placeholder="Add a card…" value={text} onChange={e => setText(e.target.value)} />
      <IconButton icon="plus" type="submit" label={`Add to ${col.name}`} disabled={!text.trim()} />
    </form>}
    <DialogShell open={rm} onClose={() => setRm(false)} dismiss="backdrop" labelledBy={`rt-rmc-h-${col.id}`} className="sm">
      <h2 id={`rt-rmc-h-${col.id}`}>Remove {col.name}?</h2>
      <p>{`Its ${pl(n, 'card')}, with their votes and comments, go too.`}</p>
      <div className="btns"><button className="btn danger" id="rt-rmcol-ok" onClick={() => { void removeColumn(col.id).then(ok => { if (ok) setRm(false) }) }}><Ico n="trash" />Remove column</button><button className="btn" onClick={() => setRm(false)}>Cancel</button></div>
    </DialogShell>
  </section>;
}
