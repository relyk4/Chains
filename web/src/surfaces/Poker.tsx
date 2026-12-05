// Scrum poker (#157): shown in the main area instead of the plan, like the Calendar (view state `poker`), behind a
// sign-in and while its module is on. Without a session: the sessions running now, each with Join, and Start. In one:
// the story list on the left, and the current story, the table and your deck (PokerRound.tsx); the options popover
// (timer, auto-reveal, deck, auto-point) and the Session menu sit in the bar.
import { useState, type DragEvent, type FormEvent } from 'react';
import { DECKS, spText, timerText } from '../model/poker';
import { endSession, inviteLink, joinSession, leaveSession, moveStories, newSession, pickStory, pokerList, pokerSession, removeStory, setOptions, setWatching, showPoker, type Options, type Session, type Story } from '../state/poker';
import { toast } from '../state/store';
import { IconButton, Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Checkbox, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Pop, Sep } from '../ui/menus';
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

/** A name for a session started without one: "Estimating, 5 Dec". */
const defaultName = () => `Estimating, ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;

function Lobby() {
  const list = pokerList.use(), [name, setName] = useState(''), [busy, setBusy] = useState(false);
  const create = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    newSession(name.trim() || defaultName()).catch((x: Error) => toast('Couldn\'t start the session: ' + x.message)).finally(() => setBusy(false));
  };
  return <>
    <header className="appbar"><AppBarStart /><h2 className="cal-ttl"><Ico n="cards" />Scrum poker</h2></header>
    <div className="content pk-lobby">
      <form className="pk-start" onSubmit={create}>
        <input id="pk-name" aria-label="Session name (optional)" maxLength={120} placeholder={defaultName()} value={name} onChange={e => setName(e.target.value)} />
        <button className="btn pri" id="pk-new" type="submit" disabled={busy}>Start a session</button>
      </form>
      <section aria-labelledby="pk-live-h">
        <h3 id="pk-live-h" className="pk-h">Running now</h3>
        {!list ? <p className="hint">Loading…</p> : list.sessions.length ? <ul className="pk-sessions" id="pk-sessions">
          {list.sessions.map(x => <li key={x.id}><span className="pk-sn">{x.name}</span><span className="pk-sm">{`${x.here} here · ${x.done}/${x.stories} done`}</span>
            <button className="btn sm" data-join={x.id} aria-label={`Join ${x.name}`} onClick={() => void joinSession(x.id)}>Join</button></li>)}
        </ul> : <p className="hint" id="pk-none">None yet. Anyone signed in can join yours.</p>}
      </section>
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
      {/* Grows from nothing, so the bar's buttons never wrap under it: the name shortens instead. */}
      <div className="pk-head">
        <h2 className="pk-ttl" id="pk-ttl">{s.name}</h2>
        <span className="pk-here" id="pk-here"><span className="pk-dot" />{`${s.here} here`}</span>
      </div>
      <IconButton icon="link" id="pk-invite" label="Copy invite link" onClick={copy} />
      <OptionsPop o={s.options} />
      <Menu id="pk-menu" label="Session" open={menu} onOpenChange={setMenu} trigger={<button className="btn icon" id="pk-session" aria-label="Session"><Ico n="more" /></button>}>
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
      <p>It closes for everyone. Saved points stay on their tasks.</p>
      <div className="btns"><button className="btn danger" id="pk-end-ok" onClick={() => { setEnding(false); void endSession() }}>End session</button><button className="btn" onClick={() => setEnding(false)}>Cancel</button></div>
    </DialogShell>
  </>;
}

const TIMERS = [0, 30, 60, 120, 300];
const AUTO = [{ v: 'off', label: 'Off' }, { v: 'same', label: 'Same' }, { v: 'near', label: 'Within 1 card' }] as const;

/** The session options anyone in it may change (decision 96); the button shows the timer when one is set. */
function OptionsPop({ o }: { o: Options }) {
  // own: the minutes field is open. The picker shows the timer as it is, set here or by anyone else; a change from
  // anyone closes the field.
  const custom = !TIMERS.includes(o.timer), [mins, setMins] = useState(''), [own, setOwn] = useState(false), [was, setWas] = useState(o.timer);
  if (was !== o.timer) { setWas(o.timer); setOwn(false) }
  const timerOpts = [{ v: '0', l: 'Off' }, ...TIMERS.slice(1).map(t => ({ v: String(t), l: timerText(t) })), { v: 'custom', l: custom ? `Custom (${timerText(o.timer)})` : 'Custom…' }];
  const setCustom = (e: FormEvent) => {
    e.preventDefault();
    const sec = Math.round(Number(mins) * 60);
    if (sec >= 10 && sec <= 3600) void setOptions({ timer: sec });
    else toast('A timer runs from 10 seconds to 60 minutes.');
  };
  return <Pop id="pk-opts-pop" className="menu pk-opts" labelledBy="pk-opts-h" trigger={<button className="btn icon" id="pk-opts" aria-label={`Session options${o.timer ? `, vote timer ${timerText(o.timer)}` : ''}`}>
    <Ico n="settings" />{o.timer ? <span id="pk-opts-timer">{timerText(o.timer)}</span> : null}</button>}>
    <h3 id="pk-opts-h">Session options</h3>
    <label className="field">Vote timer
      <Select id="pk-timer-sel" value={own || custom ? 'custom' : String(o.timer)} options={timerOpts} onChange={v => {
        if (v === 'custom') { setOwn(true); setMins(String(o.timer ? o.timer / 60 : 3)) } else { setOwn(false); void setOptions({ timer: Number(v) }) }
      }} />
    </label>
    {own ? <form className="pk-custom" onSubmit={setCustom}>
      <input id="pk-timer-min" type="number" min="0.5" max="60" step="0.5" aria-label="Minutes" value={mins} onChange={e => setMins(e.target.value)} /><span>min</span>
      <button className="btn sm" id="pk-timer-set" type="submit">Set</button>
    </form> : null}
    <label className="pk-ck"><Checkbox id="pk-autoreveal" checked={o.auto_reveal} onChange={v => void setOptions({ auto_reveal: v })} />Reveal when everyone has voted</label>
    <label className="field">Deck
      <Select id="pk-deck" value={o.deck} options={DECKS.map(d => ({ v: d.v, l: d.label }))} onChange={v => void setOptions({ deck: v as Options['deck'] })} />
    </label>
    <span className="field" id="pk-ap-l">Auto-point on agreement</span>
    <Segmented choices={AUTO} value={o.auto_point} onPick={v => void setOptions({ auto_point: v })} attr="data-autopoint" aria-labelledby="pk-ap-l" />
    <p className="hint">Saves the agreed points to the task, with Undo.</p>
  </Pop>;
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
    <div className="pk-sth"><h3 id="pk-st-h" className="pk-h">{s.stories.length ? `Stories ${done}/${s.stories.length}` : 'Stories'}</h3><IconButton icon="plus" className="sm" id="pk-add" label="Add stories" onClick={() => onAdd('plan')} /></div>
    <ol className="pk-list" id="pk-list">
      {s.stories.map((x, i) => <li key={x.id} className={'pk-story' + (x.id === s.current ? ' on' : '') + (drag === x.id ? ' drag' : '')} data-story={x.id} draggable
        onDragStart={e => { setDrag(x.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => setDrag(null)} onDragOver={e => e.preventDefault()} onDrop={e => drop(e, i)}>
        <button className="pk-pick" aria-current={x.id === s.current ? 'true' : undefined} aria-label={`${x.key && x.key !== x.title ? x.key + ' ' : ''}${x.title}, ${spSay(x, s)}. Estimate this story`} onClick={() => void pickStory(x.id)}>
          {x.key && x.key !== x.title ? <b>{x.key}</b> : null}<span>{x.title}</span>
        </button>
        <span className={'pk-pts' + (x.sp !== null ? ' ok' : '')} aria-hidden="true">{x.sp !== null ? spText(x.sp) : x.skipped ? 'Skipped' : ''}</span>
        <span className="pk-acts">
          <IconButton icon="arrow-up" className="sm" label={`Move ${x.title} up`} disabled={i === 0} onClick={() => move(x.id, i - 1)} />
          <IconButton icon="arrow-down" className="sm" label={`Move ${x.title} down`} disabled={i === s.stories.length - 1} onClick={() => move(x.id, i + 1)} />
          <IconButton icon="trash" className="sm danger" label={`Remove ${x.title}`} onClick={() => void removeStory(x.id)} />
        </span>
      </li>)}
    </ol>
  </aside>;
}

const spSay = (x: Story, s: Session) => x.sp !== null ? `${spText(x.sp)} SP` : x.id === s.current ? 'voting now' : x.skipped ? 'skipped' : 'not estimated';
