// Scrum poker (#157): shown in the main area instead of the plan, like the Calendar (view state `poker`), behind a
// sign-in and while its module is on. Without a session: the lobby (PokerLobby.tsx). In one: the bar (name, who's
// here, the deck, Copy invite link, the options popover and the Session menu), the story list on the left, and the
// current story, the table and your deck (PokerRound.tsx).
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { nextStory } from '../../../shared/poker';
import { DECKS, progressText, revealText, spText, timerText } from '../model/poker';
import { copyInvite, endSession, leaveSession, loadDecks, moveStories, pickStory, pokerDecks, pokerList, pokerSession, removeStories, setOptions, setWatching, showPoker, type Options, type Session, type Story } from '../state/poker';
import { toast } from '../state/store';
import { Count, IconButton, Segmented } from '../ui/controls';
import { DialogShell, focusCancel } from '../ui/Dialog';
import { Checkbox, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Pop, Sep } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { AppBarStart } from './Main';
import { AddStories, type AddTab } from './PokerAdd';
import { ChatButton, ChatPanel } from './Chat';
import { DecksDialog } from './PokerDecks';
import { Lobby } from './PokerLobby';
import { Round } from './PokerRound';
import { SearchBox } from './Search';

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

const plural = (n: number) => `${n} ${n === 1 ? 'story' : 'stories'}`;

/** Change an option, then say what it is now: the same words whoever changes it. */
function opt(o: Partial<Options>, said: string) { void setOptions(o).then(ok => { if (ok) toast(said) }) }
const AP_SAY = { off: 'Auto-point off.', same: 'Auto-point on when every card is the same.', near: 'Auto-point on when cards are within one of each other.' } as const;

async function remove(ids: string[]) {
  const ok = await removeStories(ids);
  if (ok) toast(ids.length === 1 ? 'Story removed.' : `${plural(ids.length)} removed.`);
  return ok;
}
/** Removing the story loses work: a description typed into the session (#646) or an estimate (#816), neither of them
 * kept on a plan task. */
const loses = (x: Story) => x.plan === null && (!!x.desc.trim() || x.sp !== null);
const losesSay = (x: Story) => !x.desc.trim() ? `Its estimate, ${spText(x.sp!)} SP, was made in this session and goes with it.`
  : x.sp === null ? 'Its description was typed in this session and goes with it.' : `Its description and its estimate, ${spText(x.sp)} SP, are only in this session and go with it.`;

function SessionView({ s, at }: { s: Session; at: number }) {
  const [add, setAdd] = useState<AddTab | null>(null), [ending, setEnding] = useState(false), [menu, setMenu] = useState(false), [picking, setPicking] = useState(false), [clearing, setClearing] = useState(false), [decks, setDecks] = useState(false);
  const me = s.people.find(p => p.me), estimated = s.stories.filter(x => x.sp !== null).map(x => x.id);
  const end = () => { void endSession().then(() => setEnding(false)) };
  // removing: stories to remove that hold a typed description, or an estimate, while their question is open (#646); then: what to do once
  // they're gone. Stories without one (a title, a plan task, a Jira key) are quick to add again, so they go at once.
  const [removing, setRemoving] = useState<{ ids: string[]; then?: () => void } | null>(null);
  const typed = removing ? s.stories.filter(x => removing.ids.includes(x.id) && loses(x)) : [];
  const askRemove = (ids: string[], then?: () => void) => {
    if (s.stories.some(x => ids.includes(x.id) && loses(x))) setRemoving({ ids, then });
    else void remove(ids).then(ok => { if (ok) then?.() });
  };
  return <>
    <header className="appbar pk-bar">
      <AppBarStart />
      <IconButton icon="chev-left" className="quiet" id="pk-back" label="Leave for the lobby" tip="Back to all sessions" onClick={() => { void leaveSession().then(() => toast('You left the session.')) }} />
      {/* Grows from 8em, so the bar's buttons never wrap under it: the name shortens instead. */}
      <div className="pk-head">
        <h2 className="pk-ttl" id="pk-ttl">{s.name}</h2>
        <span className="pk-pill live" id="pk-here" aria-label={`Live, ${s.here} here`}><span className="pk-dot" /><span className="pk-wide-only">{`Live · ${s.here} here`}</span><span className="pk-narrow-only">{String(s.here)}</span></span>
        <span className="pk-pill pk-deckpill" id="pk-deckname">{s.deck_name}</span>
      </div>
      <SearchBox />
      <button className="btn pk-inv" id="pk-invite" aria-label="Copy invite link" onClick={() => copyInvite(s.id)}><Ico n="link" /><span>Copy invite link</span></button>
      <ChatButton module="poker" room={`poker:${s.id}`} />
      <OptionsPop o={s.options} deckName={s.deck_name} onDecks={() => setDecks(true)} />
      <Menu id="pk-menu" label="Session" open={menu} onOpenChange={setMenu} trigger={<Tip tip="Session: add stories, end or clear the session"><button className="btn pk-sess" id="pk-session" aria-label="Session"><span className="pk-wide-only">Session</span><Ico n="chev-down" c="pk-wide-only" /><Ico n="more" c="pk-narrow-only" /></button></Tip>}>
        <Item id="pk-m-plan" onSelect={() => setAdd('plan')}><Ico n="map" />Add from plan…</Item>
        <Item id="pk-m-keys" onSelect={() => setAdd('keys')}><Ico n="link" />Paste Jira keys…</Item>
        <Item id="pk-m-type" onSelect={() => setAdd('type')}><Ico n="pencil" />Type a story…</Item>
        <Sep />
        <Item id="pk-m-select" disabled={!s.stories.length} onSelect={() => setPicking(true)}><Ico n="list-checks" />Select stories to remove</Item>
        <Item id="pk-m-clear" disabled={!estimated.length} onSelect={() => setClearing(true)}><Ico n="trash" />Remove estimated stories{estimated.length ? <Count n={estimated.length} /> : null}</Item>
        <Sep />
        <Check id="pk-watch" checked={!!me?.watching} onSelect={() => { void setWatching(!me?.watching).then(ok => { if (ok) toast(me?.watching ? 'You\'re voting again.' : 'You\'re watching; no card for you.') }) }}>Watching (no card)</Check>
        <Sep />
        <Item id="pk-leave" onSelect={() => { void leaveSession().then(() => toast('You left the session.')) }}><Ico n="log-out" />Leave session</Item>
        <Item id="pk-end" className="danger" onSelect={() => setEnding(true)}><Ico n="x" />End session for everyone</Item>
      </Menu>
    </header>
    <div className="pk-body">
      <Stories s={s} onAdd={setAdd} picking={picking} setPicking={setPicking} onRemove={askRemove} />
      <Round s={s} at={at} onAdd={() => setAdd('plan')} />
    </div>
    <ChatPanel />
    <AddStories tab={add} onTab={setAdd} s={s} />
    <DecksDialog open={decks} onClose={() => setDecks(false)} />
    <DialogShell open={clearing} onClose={() => setClearing(false)} dismiss="backdrop" labelledBy="pk-clr-h" onOpenAutoFocus={focusCancel} className="sm">
      <h2 id="pk-clr-h">{`Remove ${plural(estimated.length)} with points?`}</h2>
      <p>They leave this session's list. Points saved to plan tasks stay on the tasks.</p>
      <div className="btns"><button className="btn danger" id="pk-clr-ok" onClick={() => { void remove(estimated).then(() => setClearing(false)) }}><Ico n="trash" />Remove</button><button className="btn" onClick={() => setClearing(false)}>Cancel</button></div>
    </DialogShell>
    <DialogShell open={!!removing} onClose={() => setRemoving(null)} dismiss="backdrop" labelledBy="pk-rm-h" onOpenAutoFocus={focusCancel} id="pk-rm-dlg" className="sm">
      {removing ? <><h2 id="pk-rm-h">{removing.ids.length === 1 ? `Remove ${typed[0]?.title ?? 'the story'}?` : `Remove ${plural(removing.ids.length)}?`}</h2>
        <p>{(removing.ids.length === 1 ? typed[0] && losesSay(typed[0])
          : `${typed.length === 1 ? typed[0]!.title : `${typed.length} of them`} ${typed.length === 1 ? 'has' : 'have'} a description or an estimate that is only in this session and goes too.`) + ' This can\'t be undone.'}</p>
        <div className="btns"><button className="btn danger" id="pk-rm-ok" onClick={() => { void remove(removing.ids).then(ok => { if (ok) { setRemoving(null); removing.then?.() } }) }}><Ico n="trash" />Remove</button>
          <button className="btn" onClick={() => setRemoving(null)}>Cancel</button></div></> : null}
    </DialogShell>
    <DialogShell open={ending} onClose={() => setEnding(false)} dismiss="backdrop" labelledBy="pk-end-h" onOpenAutoFocus={focusCancel} className="sm">
      <h2 id="pk-end-h">End {s.name}?</h2>
      <p>It closes for everyone and moves to the archive. Saved points stay on their tasks.</p>
      <div className="btns"><button className="btn danger" id="pk-end-ok" onClick={end}><Ico n="x" />End session</button><button className="btn" onClick={() => setEnding(false)}>Cancel</button></div>
    </DialogShell>
  </>;
}

const TIMERS = [0, 30, 60, 120, 300];
const OPEN_DAYS = [1, 2, 3, 7];
const AUTO = [{ v: 'off', label: 'Off' }, { v: 'same', label: 'Same' }, { v: 'near', label: 'Within 1 card' }] as const;

/** The session options anyone in it may change (decision 96); the button shows the timer when one is set. */
function OptionsPop({ o, deckName, onDecks }: { o: Options; deckName: string; onDecks: () => void }) {
  const team = pokerDecks.use();
  useEffect(() => { void loadDecks() }, []);
  // The built-in decks, the team's (#403), and the session's own when it's a deck you can't see or one deleted since.
  const deckOpts = [...DECKS.map(d => ({ v: d.v, l: d.label })), ...(team ?? []).map(d => ({ v: d.id, l: `${d.name} (${d.team ?? 'Anyone'})` }))];
  if (!deckOpts.some(d => d.v === o.deck)) deckOpts.push({ v: o.deck, l: deckName });
  // own: the minutes field is open. The picker shows the timer as it is, set here or by anyone else; a change from
  // anyone closes the field.
  const custom = !TIMERS.includes(o.timer), [mins, setMins] = useState(''), [own, setOwn] = useState(false), [was, setWas] = useState(o.timer);
  if (was !== o.timer) { setWas(o.timer); setOwn(false) }
  const timerOpts = [{ v: '0', l: 'Off' }, ...TIMERS.slice(1).map(t => ({ v: String(t), l: timerText(t) })), { v: 'custom', l: custom ? `Custom (${timerText(o.timer)})` : 'Custom…' }];
  const setCustom = (e: FormEvent) => {
    e.preventDefault();
    const sec = Math.round(Number(mins) * 60);
    if (sec >= 10 && sec <= 3600) opt({ timer: sec }, `Vote timer set to ${timerText(sec)}.`);
    else toast('A timer runs from 10 seconds to 60 minutes.');
  };
  // An open round (#404): people vote when they can; it reveals at the set time, or when anyone reveals it.
  const openOpts = [{ v: '0', l: 'Off: vote now' }, ...(o.reveal_at !== null ? [{ v: 'set', l: `Until ${revealText(o.reveal_at)}` }] : []),
    ...OPEN_DAYS.map(d => ({ v: String(d), l: d === 7 ? 'For a week' : `For ${d} ${d === 1 ? 'day' : 'days'}` }))];
  return <Pop id="pk-opts-pop" className="menu pk-opts" labelledBy="pk-opts-h" trigger={<Tip tip="Session options: deck, vote timer and who can reveal"><button className="btn pk-optb" id="pk-opts" aria-label={`Session options${o.timer ? `, vote timer ${timerText(o.timer)}` : ''}`}>
    <Ico n="settings" />{o.timer ? <span id="pk-opts-timer">{timerText(o.timer)}</span> : null}</button></Tip>}>
    <h3 id="pk-opts-h">Session options</h3>
    <label className="field">Vote timer
      <Select id="pk-timer-sel" value={own || custom ? 'custom' : String(o.timer)} options={timerOpts} onChange={v => {
        if (v === 'custom') { setOwn(true); setMins(String(o.timer ? o.timer / 60 : 3)) } else { setOwn(false); opt({ timer: Number(v) }, Number(v) ? `Vote timer set to ${timerText(Number(v))}.` : 'Vote timer off.') }
      }} />
    </label>
    {own ? <form className="pk-custom" onSubmit={setCustom}>
      <input id="pk-timer-min" type="number" min="0.5" max="60" step="0.5" aria-label="Minutes" value={mins} onChange={e => setMins(e.target.value)} /><span>min</span>
      <button className="btn sm" id="pk-timer-set" type="submit"><Ico n="check" />Set</button>
    </form> : null}
    <label className="field">Leave the round open
      <Select id="pk-open-sel" value={o.reveal_at === null ? '0' : 'set'} options={openOpts} onChange={v => {
        if (v === 'set') return;
        const at = Number(v) ? Math.floor(Date.now() / 1000) + Number(v) * 86400 : null;
        opt({ reveal_at: at }, at ? `The round stays open for votes until ${revealText(at)}.` : 'The round is live again.');
      }} />
    </label>
    <label className="pk-ck"><Checkbox id="pk-autoreveal" checked={o.auto_reveal} onChange={v => opt({ auto_reveal: v }, v ? 'Cards reveal when everyone has voted.' : 'Auto-reveal off.')} />Reveal when everyone has voted</label>
    <label className="pk-ck"><Checkbox id="pk-clock" checked={o.clock} onChange={v => opt({ clock: v }, v ? 'The round shows how long it has run.' : 'Clock hidden.')} />Show how long the round has run</label>
    <label className="field">Deck
      <Select id="pk-deck" value={o.deck} options={deckOpts} onChange={v => opt({ deck: v }, `Deck changed to ${deckOpts.find(d => d.v === v)?.l ?? v}. The round starts over.`)} />
    </label>
    <button className="btn sm quiet" id="pk-decks-open" type="button" onClick={onDecks}><Ico n="cards" />Team decks…</button>
    {o.deck === 'tshirt' ? <label className="pk-ck"><Checkbox id="pk-sizepts" checked={o.size_points} onChange={v => opt({ size_points: v }, v ? 'Sizes count as story points: XS 1, S 2, M 3, L 5, XL 8, XXL 13.' : 'Sizes no longer count as points; pick the points by hand.')} />Sizes count as points (XS 1 … XXL 13)</label> : null}
    <span className="field" id="pk-ap-l">Auto-point on agreement</span>
    <Segmented choices={AUTO} value={o.auto_point} onPick={v => opt({ auto_point: v }, AP_SAY[v])} attr="data-autopoint" aria-labelledby="pk-ap-l" />
    <p className="hint">Saves the agreed points to the task, with Undo.</p>
  </Pop>;
}

/** The chip on a story row: its points, … while voting on it, ? once revealed, Next on the one the session moves to, – before. */
const chip = (x: Story, s: Session, next: string | null) => x.sp !== null ? spText(x.sp) : x.id === s.current ? (s.revealed ? '?' : '…') : x.skipped ? 'Skipped' : x.id === next ? 'Next' : '–';

function Stories({ s, onAdd, picking, setPicking, onRemove }: { s: Session; onAdd: (t: AddTab) => void; picking: boolean; setPicking: (on: boolean) => void; onRemove: (ids: string[], then?: () => void) => void }) {
  const [open, setOpen] = useState(false), [drag, setDrag] = useState<string | null>(null), [sel, setSel] = useState<ReadonlySet<string>>(new Set());
  // The story the session moves to next, by the server's own rule, and how far along it is (#804).
  const next = nextStory(s.stories, s.current), far = progressText(s.stories);
  const ids = s.stories.map(x => x.id), chosen = ids.filter(id => sel.has(id));
  const move = (id: string, to: number) => {
    const order = ids.filter(x => x !== id);
    order.splice(Math.max(0, Math.min(order.length, to)), 0, id);
    void moveStories(order);
  };
  const drop = (e: DragEvent, i: number) => { e.preventDefault(); if (drag) move(drag, i); setDrag(null) };
  const stop = () => { setPicking(false); setSel(new Set()); last.current = -1 };
  const last = useRef(-1), shift = useRef(false);
  // Shift-click sets every story from the last one clicked to this one, to this one's new state.
  const toggle = (i: number, on: boolean) => {
    const a = shift.current && last.current >= 0 ? Math.min(last.current, i) : i, b = shift.current && last.current >= 0 ? Math.max(last.current, i) : i;
    last.current = i;
    setSel(p => { const n = new Set(p); for (const id of ids.slice(a, b + 1)) { if (on) n.add(id); else n.delete(id) } return n });
  };
  const at = s.stories.findIndex(x => x.id === s.current), cur = s.stories[at];
  return <aside className={'pk-stories' + (open ? ' open' : '')} aria-labelledby="pk-st-h">
    {/* On a phone the list folds to this one row, so the round comes first. */}
    <button className="pk-stbar" id="pk-stbar" aria-expanded={open} aria-controls="pk-list" onClick={() => setOpen(o => !o)}>
      <span className="pk-stbar-t">{cur ? `Story ${at + 1} of ${s.stories.length} · ${cur.title}` : s.stories.length ? far : 'No stories yet'}</span>
      <Ico n={open ? 'chev-up' : 'chev-down'} />
    </button>
    <div className="pk-sth">
      <h3 id="pk-st-h" className="pk-h">Stories</h3>
      {/* With no story to vote on, the round's own Add stories is the one way in. */}
      {picking ? <button className="btn sm quiet" id="pk-pick-done" onClick={stop}><Ico n="x" />Done</button>
        : cur ? <button className="btn sm" id="pk-add" onClick={() => onAdd('plan')}><Ico n="plus" />Add</button> : null}
    </div>
    {s.stories.length ? <p className="pk-far" id="pk-far">{far}</p> : null}
    {picking ? <div className="pk-pickbar" id="pk-picking">
      <label className="pk-ck"><Checkbox id="pk-sel-all" checked={chosen.length === ids.length && ids.length > 0 ? true : chosen.length ? 'indeterminate' : false} onChange={() => setSel(new Set(chosen.length === ids.length ? [] : ids))} />{`${chosen.length} selected`}</label>
      <span className="pk-sp" />
      <button className="btn sm danger" id="pk-sel-rm" disabled={!chosen.length} onClick={() => onRemove(chosen, stop)}><Ico n="trash" />Remove</button>
    </div> : null}
    <ol className="pk-list" id="pk-list">
      {s.stories.map((x, i) => <li key={x.id} className={'pk-story' + (x.id === s.current ? ' on' : '') + (drag === x.id ? ' drag' : '')} data-story={x.id} draggable={!picking}
        onDragStart={e => { setDrag(x.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => setDrag(null)} onDragOver={e => e.preventDefault()} onDrop={e => drop(e, i)} onClickCapture={e => { shift.current = e.shiftKey }}>
        {picking ? <Checkbox aria-label={`Select ${x.title}`} data-sel={x.id} checked={sel.has(x.id)} onChange={on => toggle(i, on)} /> : null}
        <button className="pk-pick" aria-current={x.id === s.current ? 'true' : undefined} aria-label={`${x.key && x.key !== x.title ? x.key + ' ' : ''}${x.title}, ${spSay(x, s, next)}. ${picking ? 'Select' : 'Estimate this story'}`}
          onClick={() => { if (picking) toggle(i, !sel.has(x.id)); else void pickStory(x.id) }}>
          {x.key && x.key !== x.title ? <b>{x.key}</b> : null}<span>{x.title}</span>
        </button>
        <span className={'pk-pts' + (x.sp !== null ? ' ok' : x.id === s.current ? ' cur' : x.id === next ? ' next' : ' none')} aria-hidden="true">{chip(x, s, next)}</span>
        {picking ? null : <span className="pk-acts">
          <IconButton icon="arrow-up" className="sm" label={`Move ${x.title} up`} disabled={i === 0} onClick={() => move(x.id, i - 1)} />
          <IconButton icon="arrow-down" className="sm" label={`Move ${x.title} down`} disabled={i === s.stories.length - 1} onClick={() => move(x.id, i + 1)} />
          <IconButton icon="trash" className="sm danger" label={`Remove ${x.title}`} onClick={() => onRemove([x.id])} />
        </span>}
      </li>)}
    </ol>
  </aside>;
}

const spSay = (x: Story, s: Session, next: string | null) => x.sp !== null ? `${spText(x.sp)} SP` : x.id === s.current ? 'voting now' : x.skipped ? 'skipped' : x.id === next ? 'next' : 'not estimated';
