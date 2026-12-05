// Scrum poker (#157): shown in the main area instead of the plan, like the Calendar (view state `poker`), behind a
// sign-in and while its module is on. Without a session: the sessions running now, each with Join, and New session.
// In one: the story list on the left, and the current story, the table and your deck (PokerRound.tsx).
import { useState, type DragEvent, type FormEvent } from 'react';
import { spText } from '../model/poker';
import { endSession, inviteLink, joinSession, leaveSession, moveStories, newSession, pickStory, pokerList, pokerSession, removeStory, setWatching, showPoker, type Session, type Story } from '../state/poker';
import { toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { AppBarStart } from './Main';
import { AddStories, type AddTab } from './PokerAdd';
import { Round } from './PokerRound';

export function Poker() {
  const cur = pokerSession.use();
  return <main className="main poker" id="poker">{cur ? <SessionView s={cur.s} at={cur.at} /> : <Lobby />}</main>;
}

/** The sidebar's Scrum poker button, under the Calendar's, with "N live" while any session runs. */
export function PokerButton({ on }: { on: boolean }) {
  const n = pokerList.use()?.live ?? 0, tip = n ? `${n} live ${n === 1 ? 'session' : 'sessions'}` : 'No sessions running';
  return <Tip tip={tip} side="right"><button className={'rli rail-cal rail-pk' + (on ? ' on' : '')} id="pk-btn" aria-current={on ? 'page' : undefined} aria-label={`Scrum poker, ${tip}`} onClick={showPoker}>
    <Ico n="cards" /><span className="rln">Scrum poker</span><span className="rlt">{n ? <span className="pk-badge" id="pk-live">{`${n} live`}</span> : null}</span>
  </button></Tip>;
}

function Lobby() {
  const list = pokerList.use(), [name, setName] = useState(''), [busy, setBusy] = useState(false);
  const create = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    newSession(name.trim()).catch((x: Error) => toast('Couldn\'t start the session: ' + x.message)).finally(() => setBusy(false));
  };
  return <>
    <header className="appbar"><AppBarStart /><h2 className="cal-ttl"><Ico n="cards" />Scrum poker</h2></header>
    <div className="content pk-lobby">
      <section className="pk-box" aria-labelledby="pk-live-h">
        <h3 id="pk-live-h">Running now</h3>
        {!list ? <p className="hint">Loading…</p> : list.sessions.length ? <ul className="pk-sessions" id="pk-sessions">
          {list.sessions.map(x => <li key={x.id}><span className="pk-sn">{x.name}</span><span className="pk-sm">{`${x.here} here · ${x.done} of ${x.stories} estimated`}</span>
            <button className="btn sm pri" data-join={x.id} aria-label={`Join ${x.name}`} onClick={() => void joinSession(x.id)}>Join</button></li>)}
        </ul> : <p className="hint" id="pk-none">No sessions are running. Start one below; anyone signed in can join it.</p>}
      </section>
      <form className="pk-box" onSubmit={create}>
        <h3>New session</h3>
        <label className="field">Session name<input id="pk-name" maxLength={120} placeholder="Sprint 15 refinement" value={name} onChange={e => setName(e.target.value)} /></label>
        <button className="btn pri" id="pk-new" type="submit" disabled={!name.trim() || busy}><Ico n="plus" />New session</button>
      </form>
    </div>
  </>;
}

function SessionView({ s, at }: { s: Session; at: number }) {
  const [add, setAdd] = useState<AddTab | null>(null), [ending, setEnding] = useState(false), [menu, setMenu] = useState(false);
  const me = s.people.find(p => p.me);
  const copy = () => { navigator.clipboard.writeText(inviteLink(s.id)).then(() => toast('Invite link copied.'), () => toast('Copy this invite link: ' + inviteLink(s.id))) };
  return <>
    <header className="appbar pk-bar">
      <AppBarStart />
      <h2 className="pk-ttl" id="pk-ttl">{s.name}</h2>
      <span className="chip ok pk-here" id="pk-here"><span className="pk-dot" />{`Live · ${s.here} here`}</span>
      <span className="chip pk-deckname">Fibonacci</span>
      <span className="pk-sp" />
      <button className="btn sm" id="pk-invite" onClick={copy}><Ico n="link" />Copy invite link</button>
      <Menu id="pk-menu" label="Session" open={menu} onOpenChange={setMenu} trigger={<button className="btn sm" id="pk-session">Session<Ico n="chev-down" /></button>}>
        <Check id="pk-watch" checked={!!me?.watching} onSelect={() => void setWatching(!me?.watching)}>Watching (no card)</Check>
        <Sep />
        <Item id="pk-leave" onSelect={() => void leaveSession()}><Ico n="log-out" />Leave session</Item>
        <Item id="pk-end" className="danger" onSelect={() => setEnding(true)}><Ico n="x" />End session for everyone</Item>
      </Menu>
    </header>
    <div className="pk-body">
      <Stories s={s} onAdd={setAdd} />
      <Round s={s} at={at} onAdd={() => setAdd('plan')} />
    </div>
    <AddStories tab={add} onTab={setAdd} s={s} />
    <DialogShell open={ending} onClose={() => setEnding(false)} dismiss="backdrop" labelledBy="pk-end-h" className="sm">
      <h2 id="pk-end-h">End {s.name}?</h2>
      <p>It closes for everyone in it. Saved story points stay on their plan tasks; the votes and the story list go.</p>
      <div className="btns"><button className="btn danger" id="pk-end-ok" onClick={() => { setEnding(false); void endSession() }}>End session</button><button className="btn" onClick={() => setEnding(false)}>Cancel</button></div>
    </DialogShell>
  </>;
}

function Stories({ s, onAdd }: { s: Session; onAdd: (t: AddTab) => void }) {
  const [drag, setDrag] = useState<string | null>(null), done = s.stories.filter(x => x.sp !== null).length;
  const move = (id: string, to: number) => {
    const ids = s.stories.map(x => x.id).filter(x => x !== id);
    ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
    void moveStories(ids);
  };
  const drop = (e: DragEvent, i: number) => { e.preventDefault(); if (drag) move(drag, i); setDrag(null) };
  return <aside className="pk-stories" aria-labelledby="pk-st-h">
    <div className="pk-sth"><h3 id="pk-st-h">{`Stories · ${done} of ${s.stories.length} done`}</h3><button className="btn sm" id="pk-add" onClick={() => onAdd('plan')}><Ico n="plus" />Add</button></div>
    <ol className="pk-list" id="pk-list">
      {s.stories.map((x, i) => <li key={x.id} className={'pk-story' + (x.id === s.current ? ' on' : '') + (drag === x.id ? ' drag' : '')} data-story={x.id} draggable
        onDragStart={e => { setDrag(x.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => setDrag(null)} onDragOver={e => e.preventDefault()} onDrop={e => drop(e, i)}>
        <button className="pk-pick" aria-current={x.id === s.current ? 'true' : undefined} aria-label={`${x.key && x.key !== x.title ? x.key + ' ' : ''}${x.title}, ${spSay(x, s)}. Estimate this story`} onClick={() => void pickStory(x.id)}>
          {x.key && x.key !== x.title ? <b>{x.key}</b> : null}<span>{x.title}</span>
        </button>
        <span className={'pk-pts' + (x.sp !== null ? ' ok' : '')} aria-hidden="true">{x.sp !== null ? spText(x.sp) : x.id === s.current ? <Ico n="more" /> : x.skipped ? 'Skipped' : <Ico n="minus" />}</span>
        <span className="pk-acts">
          <IconButton icon="arrow-up" className="sm" label={`Move ${x.title} up`} disabled={i === 0} onClick={() => move(x.id, i - 1)} />
          <IconButton icon="arrow-down" className="sm" label={`Move ${x.title} down`} disabled={i === s.stories.length - 1} onClick={() => move(x.id, i + 1)} />
          <IconButton icon="trash" className="sm danger" label={`Remove ${x.title}`} onClick={() => void removeStory(x.id)} />
        </span>
      </li>)}
    </ol>
    {!s.stories.length ? <p className="hint">No stories yet.</p> : null}
    <p className="pk-adds">
      <button className="btn quiet sm" data-add="plan" onClick={() => onAdd('plan')}><Ico n="plus" />Add from plan</button>
      <button className="btn quiet sm" data-add="keys" onClick={() => onAdd('keys')}>Paste Jira keys</button>
      <button className="btn quiet sm" data-add="type" onClick={() => onAdd('type')}>Type a story</button>
    </p>
  </aside>;
}

const spSay = (x: Story, s: Session) => x.sp !== null ? `${spText(x.sp)} SP` : x.id === s.current ? 'voting now' : x.skipped ? 'skipped' : 'not estimated';
