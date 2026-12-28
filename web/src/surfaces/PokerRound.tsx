// Scrum poker's round (#157, #795): the current story; your deck before the reveal, and after it the results, the vote
// chart and the final estimate, or the estimate auto-point saved with Undo; then everyone's card as a list, one row a
// person, under the round's bar (how many voted, the clock, Reveal, Skip, Vote again).
import { keyIs } from '../model/keys';
import { KEY, pressed, SHEET, singleKeys, withKey } from '../state/shortcuts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { byCard, cardKey, cardName, cardText, keyCard, numCards, results, revealText, spText, type Results } from '../model/poker';
import { useStore } from '../state/hooks';
import { addStories, countdown, nextStory, pokerSession, reveal, revote, saveEstimate, setWatching, skip, undoAuto, vote, type Seat, type Session, type Story } from '../state/poker';
import { openPlan, setView, store, toast } from '../state/store';
import { Segmented } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { COUNTDOWN_S, FIB, STORY_DESC_MAX } from '../../../shared/poker';
import { closeEditor } from './Editor';
import { KeyCaps } from './Find';
import { MdText } from './LinkText';

/** A card's story points in the session's deck, or null (#402). */
const spOf = (s: Session) => (c: string) => s.deck_sp[s.deck.indexOf(c)] ?? null;
/** Poker's keys (#261), off while typing in a field or with a dialog or menu open; `on` says whether it took the key. */
function useKeys(on: (e: KeyboardEvent) => boolean) {
  // The latest handler, so the listener is added once rather than on every render.
  const cur = useRef(on);
  useLayoutEffect(() => { cur.current = on });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      // A key another handler took, or a letter, digit or symbol while Settings has single-key shortcuts off (#256).
      if (e.defaultPrevented || e.key.length === 1 && !singleKeys.get()) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || t?.closest('input, textarea, select, [contenteditable=true], [role=dialog], [role=menu], .menu, .panel')) return;
      if (cur.current(e)) e.preventDefault();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
}

export function Round({ s, at, onAdd }: { s: Session; at: number; onAdd: () => void }) {
  const st = s.stories.find(x => x.id === s.current);
  if (!st) {
    // Voting needs a story: Just vote adds an untitled one, for a quick estimate with nothing to look up.
    return <section className="pk-round pk-empty" aria-label="Current story">
      <p>{s.stories.length ? 'Every story is estimated or skipped.' : 'Add stories to estimate, or start voting now.'}</p>
      <div className="pk-acts2">
        <button className="btn pri" id="pk-add-empty" onClick={onAdd}><Ico n="plus" />Add stories</button>
        <button className="btn" id="pk-quick" onClick={() => void addStories([{ title: `Story ${s.stories.length + 1}` }]).then(ok => { if (ok) toast('Story added. Pick a card.') })}><Ico n="cards" />Just vote</button>
      </div>
    </section>;
  }
  const voters = s.people.filter(p => !p.watching), r = s.revealed ? results(voters.flatMap(p => p.card ? [p.card] : []), numCards(s.deck)) : null;
  return <section className="pk-round" aria-label="Current story">
    <StoryCard st={st} sid={s.id} brief={s.revealed} />
    {s.revealed ? s.auto ? <Saved key={st.id} st={st} sp={s.auto.sp} /> : <Revealed key={st.id} s={s} st={st} r={r} /> : <Deck s={s} />}
    <div className="pk-ppl">
      {s.revealed ? <div className="pk-status">
        <span id="pk-status" role="status">{`${voters.filter(p => p.voted).length} of ${voters.length} voted`}</span>
        {s.auto ? null : <span className="pk-btns"><Tip tip={withKey('Vote again', 'again')}><button className="btn" id="pk-revote" aria-keyshortcuts={KEY.again} onClick={() => void revote()}><Ico n="reset" />Vote again</button></Tip></span>}
      </div> : <VoteBar s={s} at={at} voters={voters} />}
      <Table s={s} r={r} />
    </div>
    <KeyLegend canReveal={s.can_reveal} />
  </section>;
}

/** The Poker group of the shortcut sheet, so the legend and the sheet can't disagree. */
const POKER_KEYS = SHEET.find(([g]) => g === 'Scrum poker')![1];

/** Poker's keys, always in view under the round (#837). R only for someone who may reveal; nothing where the keys
 * don't work: with single-key shortcuts off here, or on a touch screen there (poker.css). */
function KeyLegend({ canReveal }: { canReveal: boolean }) {
  if (!singleKeys.use()) return null;
  return <dl className="pk-keys" id="pk-keys" aria-label="Keyboard shortcuts">
    {POKER_KEYS.filter(([k]) => canReveal || k !== KEY.reveal).map(([k, d]) => <div key={k}><dt><KeyCaps k={k} /></dt><dd>{d}</dd></div>)}
  </dl>;
}

async function openInPlan(pid: string, item: string) {
  if (store.get().cur?.id !== pid && !await openPlan(pid)) return;
  setView({ poker: false, calendar: false, sel: item });
}

/** Opens the task's side panel beside the round (#809): its plan becomes the open plan, and the session stays up. */
async function openTask(sid: string, pid: string, item: string) {
  if (store.get().cur?.id !== pid && !await openPlan(pid)) return;
  // The plan took a moment to load: the person may have left the session since.
  if (pokerSession.get()?.s.id !== sid) return;
  if (!store.get().plan.C.map[item]) { toast('That task is no longer in its plan.'); return }
  setView({ sel: item, selRel: null, calOpen: false, histOpen: false, drShut: null });
}

/** brief: after the reveal, only the meta line, the title and Task details, as the results need the room. */
function StoryCard({ st, sid, brief }: { st: Story; sid: string; brief: boolean }) {
  const p = st.plan, key = st.key && st.key !== st.title ? st.key : '';
  // The task's panel is open here: this plan's, on this item, and not shut with Escape or held in quick edit.
  const open = useStore(s => !!p && s.cur?.id === p.id && s.v.sel === p.item && s.v.drShut !== p.item && s.v.qe !== p.item);
  // The panel follows the round: open on the last story's task, it moves to this story's, or closes when this story has
  // none. closeEditor() first, so a field being typed in is committed.
  const pid = p?.id ?? null, item = p?.item ?? null, last = useRef({ story: st.id, pid, item });
  useEffect(() => {
    const was = last.current, g = store.get();
    last.current = { story: st.id, pid, item };
    if (was.story === st.id || !was.item || g.cur?.id !== was.pid || g.v.sel !== was.item || g.v.drShut === was.item) return;
    closeEditor();
    if (pid && item) void openTask(sid, pid, item);
  }, [st.id, sid, pid, item]);
  const chips = p ? [p.owner ? `Owner: ${p.owner}` : '', p.step ? `Step ${p.step}` : '', p.deps.length ? `Depends on ${p.deps.join(', ')}` : ''].filter(Boolean) : [];
  return <div className="pk-cur" id="pk-cur">
    {key || p ? <p className="pk-meta">{key ? <b>{key}</b> : null}{p ? <>{`${key ? ' · ' : ''}${p.code ? `Task ${p.code} in ` : 'In '}`}<b>{p.name}</b>{p.feature ? ` · Feature ${p.feature}` : ''}</> : null}</p> : null}
    <div className="pk-curh">
      <h3 id="pk-title">{st.title}</h3>
      {p ? <Tip tip="Open this task's side panel here, without leaving the session"><button className="btn sm" id="pk-task" aria-expanded={open} aria-controls="dr"
        onClick={() => { if (open) closeEditor(); else void openTask(sid, p.id, p.item) }}><Ico n="panel" />Task details</button></Tip> : null}
    </div>
    {st.desc && !brief ? <div className="pk-desc" id="pk-desc">
      <MdText text={st.desc} />
      {p && st.desc.length >= STORY_DESC_MAX ? <p className="pk-more" id="pk-more">The description is longer than this. Task details has the rest.</p> : null}
    </div> : null}
    {(chips.length || p) && !brief ? <div className="pk-chips">
      {chips.map(c => <span key={c} className="chip">{c}</span>)}
      {p ? <button className="lnk bare accent pk-open" id="pk-open" onClick={() => void openInPlan(p.id, p.item)}>Open in plan<Ico n="external" /></button> : null}
    </div> : null}
  </div>;
}

/** Everyone's card (#795): a row a person, the card at the row's end. Blank while thinking, face down once voted, face up
 * after the reveal, when the rows go in card order so the lowest and the highest stand at the two ends. */
function Table({ s, r }: { s: Session; r: Results | null }) {
  const mark = (p: Seat) => !r || !p.card || r.lo === r.hi ? '' : p.card === r.hi ? 'hi' : p.card === r.lo ? 'lo' : '';
  return <table className="pk-table" id="pk-table" aria-label="Everyone's card">
    <thead><tr><th scope="col">Name</th><th scope="col">{numCards(s.deck).every(c => /^\d+(\.\d+)?$/.test(c)) ? 'Story points' : 'Card'}</th></tr></thead>
    <tbody>
      {(s.revealed ? byCard(s.people, s.deck) : s.people).map(p => {
        const m = mark(p), face = p.watching ? 'watch' : s.revealed && p.card ? 'up' : p.voted ? 'down' : 'think';
        const say = p.watching ? 'Watching' : m === 'hi' ? 'Highest' : m === 'lo' ? 'Lowest' : s.revealed ? '' : p.voted ? 'Voted' : 'Thinking';
        return <tr key={p.id} className={'pk-seat' + (p.me ? ' me' : '')} data-seat={p.name}>
          <th scope="row" className="pk-name">{p.me ? `${p.name} (you)` : p.name}</th>
          <td><div className="pk-cell">
            <span className={'pk-say ' + (m || (p.voted && !s.revealed ? 'ok' : ''))}>{say}</span>
            {face === 'up' ? <span className="vh">{cardName(p.card!)}</span> : null}
            <span className={`pk-face ${face} ${m}`} aria-hidden="true">{face === 'up' ? cardText(p.card!) : face === 'watch' ? <Ico n="eye" /> : face === 'think' ? '…' : null}</span>
          </div></td>
        </tr>;
      })}
    </tbody>
  </table>;
}

const mmss = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;

/** The round's bar while voting: how many voted and the clock (a vote timer, or how long the round has run when that
 * option is on), then 3 · 2 · 1 for everyone, Reveal (or who reveals) and Skip. The last seconds before the cards turn
 * over, a countdown's or a vote timer's, are drawn large for everyone (#819). */
function VoteBar({ s, at, voters }: { s: Session; at: number; voters: Seat[] }) {
  const [now, setNow] = useState(at);
  useEffect(() => { const t = setInterval(() => setNow(performance.now()), 250); return () => clearInterval(t) }, []);
  useKeys(e => {
    if (pressed(e, 'reveal') && s.can_reveal) { void reveal(); return true }
    // Anyone's key, like the button (#843). Pressed while it counts, the server leaves the end where it is.
    if (pressed(e, 'countdown')) { void countdown(); return true }
    return false;
  });
  // The timer counts down from the server's seconds left as of the reply, so every page shows the same time.
  const since = Math.max(0, now - at) / 1000, n = voters.filter(p => p.voted).length;
  const left = s.ends_in === null ? null : Math.max(0, s.ends_in - since), counting = left !== null && left <= COUNTDOWN_S;
  return <div className="pk-status">
    {/* Over the page and clicked through, so a card can still be picked while it counts. 1 stays up until the reveal lands. */}
    {counting ? <div className="pk-count" id="pk-count-big" role="status"><div className="pk-count-in"><b>{String(Math.max(1, Math.ceil(left)))}</b><span>Cards turn over</span></div></div> : null}
    <span id="pk-status" role="status">{`${n} of ${voters.length} voted`}</span>
    {/* A timer role isn't read out on every tick; the 10-second warning is, once. */}
    {s.options.reveal_at !== null ? <span className="pk-elapsed" id="pk-open"><Ico n="clock" />{`Open until ${revealText(s.options.reveal_at)}`}</span>
      : left !== null && !counting ? <span className={'pk-timer' + (left <= 10 ? ' low' : '')} id="pk-timer" role="timer" aria-live="off" aria-label={`Vote timer, ${Math.ceil(left)} seconds left`}><Ico n="clock" />{mmss(Math.ceil(left))}</span>
      : s.options.clock && !counting ? <span className="pk-elapsed" id="pk-elapsed"><Ico n="clock" />{`${mmss(s.started_ago + since)} elapsed`}</span> : null}
    <span className="vh" role="status">{left !== null && left > 0 && left <= 10 ? '10 seconds left to vote' : ''}</span>
    <span className="pk-btns">
      <Tip tip={withKey('Count down 3, 2, 1 on everyone\'s screen, then the cards turn over', 'countdown')}><button className="btn" id="pk-count" aria-keyshortcuts={KEY.countdown} disabled={counting} onClick={() => void countdown()}><Ico n="clock" />3 · 2 · 1</button></Tip>
      {/* Reveal leads only once there's a card to show; only the person in charge or an admin reveals by hand (#781). */}
      {s.can_reveal ? <Tip tip={withKey('Reveal cards', 'reveal')}><button className={'btn' + (n ? ' pri' : '')} id="pk-reveal" aria-keyshortcuts={KEY.reveal} onClick={() => void reveal()}><Ico n="eye" />Reveal cards</button></Tip>
        : s.lead ? <span className="pk-who" id="pk-who-reveals"><Ico n="eye" />{`${s.lead}${left !== null || s.options.reveal_at !== null ? ' or the timer' : ''} reveals the cards`}</span> : null}
      <button className="btn" id="pk-skip" onClick={() => { void skip().then(ok => { if (ok) toast('Story skipped.') }) }}><Ico n="skip" />Skip</button>
    </span>
  </div>;
}

/** Your cards, first in the round (#795), or the way back in for someone watching. */
function Deck({ s }: { s: Session }) {
  const me = s.people.find(p => p.me), mine = me?.card ?? null;
  useKeys(e => {
    const c = me?.watching ? null : keyCard(k => keyIs(e, k), s.deck);
    if (c) void vote(c);
    return !!c;
  });
  if (me?.watching) return <p className="pk-watching">You're watching. <button className="btn sm" id="pk-unwatch" onClick={() => void setWatching(false)}><Ico n="cards" />Join the vote</button></p>;
  return <div className="pk-deckw">
    <h4 className="pk-h" id="pk-yours">Pick your card</h4>
    <div className="pk-deck" id="pk-deck" role="group" aria-labelledby="pk-yours">
      {s.deck.map(c => {
        const k = cardKey(c, s.deck);
        return <Tip key={c} tip={k ? `${cardName(c)} (${k})` : cardName(c)}><button className="pk-card" data-card={c} aria-pressed={mine === c} aria-label={cardName(c)} aria-keyshortcuts={k || undefined} onClick={() => void vote(mine === c ? null : c)}>{cardText(c)}</button></Tip>;
      })}
    </div>
  </div>;
}

/** Auto-point saved the agreed points (decision 97): say so, with Undo, and move on when the room is ready. */
function Saved({ st, sp }: { st: Story; sp: number }) {
  return <div className="pk-saved" id="pk-saved" role="status">
    <Ico n="check" /><span>{`Saved ${spText(sp)} SP${st.plan ? ` to ${st.plan.code || 'the task'}` : ''}`}</span>
    <button className="btn sm quiet" id="pk-undo" onClick={() => { void undoAuto().then(ok => { if (ok) toast('Estimate taken back.') }) }}><Ico n="undo" />Undo</button>
    <span className="pk-sp" />
    <button className="btn pri" id="pk-next" onClick={() => void nextStory()}><Ico n="chev-right" />Next story</button>
  </div>;
}

function Revealed({ s, st, r }: { s: Session; st: Story; r: Results | null }) {
  // Cards worth points are picked by their face (a size saves its points); a deck whose cards carry none picks points.
  const pts = spOf(s), worth = numCards(s.deck).filter(c => pts(c) !== null), own = worth.length > 0;
  // Only a card worth points is preselected: the most picked (the higher in a tie). With none, nothing is: a number
  // nobody chose must not be one Enter away from the task (#647).
  const most = own ? (r && pts(r.most) !== null ? r.most : '') : '', opts = !own ? FIB : r ? r.bars.map(b => b.card).filter(c => pts(c) !== null) : worth;
  const [pick, setPick] = useState<string>(most), [was, setWas] = useState(most);
  // A late vote (someone back from another tab) can change the most picked: preselect it again.
  if (was !== most) { setWas(most); setPick(most) }
  const sp = pick === '' ? null : (own ? pts(pick) : null) ?? Number(pick);
  const where = st.plan ? st.plan.code || st.title : '';
  const save = () => { if (sp !== null) void saveEstimate(sp).then(ok => { if (ok) toast(`Saved ${spText(sp)} SP${where ? ` to ${where}` : ''}.`) }) };
  // Enter on a focused button is that button's; anywhere else it saves.
  useKeys(e => {
    if (pressed(e, 'save') && !(e.target instanceof Element && e.target.closest('button, a, [role=button]'))) { save(); return true }
    if (pressed(e, 'again')) { void revote(); return true }
    return false;
  });
  return <>
    {r ? <>
      <div className="pk-tiles" id="pk-stats">
        <div className="pk-tile2"><b>{r.tie ? 'No clear pick' : cardText(r.most)}</b><span>{r.tie ? 'Most picked: a tie' : `Most picked (${r.mostN} of ${r.voted})`}</span></div>
        {r.wide ? <div className="pk-tile2 warn" id="pk-wide"><b>{`${cardText(r.lo)} → ${cardText(r.hi)}`}</b><span>Wide spread: talk it through</span></div>
          : <div className="pk-tile2"><b>{r.lo === r.hi ? cardText(r.lo) : `${cardText(r.lo)} → ${cardText(r.hi)}`}</b><span>{r.lo === r.hi ? 'Everyone agrees' : 'Spread'}</span></div>}
      </div>
      <Chart r={r} />
    </> : <p className="hint">No number cards played. Pick an estimate or vote again.</p>}
    <div className="pk-final">
      <span id="pk-final-l">Final estimate</span>
      <Segmented className="solid" choices={opts.map(c => ({ v: c, label: own && pts(c) !== Number(c) ? `${c} · ${spText(pts(c)!)}` : cardText(c) }))} value={pick} onPick={setPick} attr="data-final" aria-labelledby="pk-final-l" />
      <Tip tip={withKey('Save and go to the next story', 'save')}><button className="btn pri" id="pk-save" aria-describedby="pk-where" aria-keyshortcuts="Enter" disabled={sp === null} onClick={save}><Ico n="check" />{sp === null ? 'Save and next story' : `Save ${spText(sp)} SP and next story`}</button></Tip>
    </div>
    <p className="hint pk-where" id="pk-where">{sp === null ? 'Pick an estimate to save it.' : st.plan ? `Saves ${spText(sp)} SP to task ${where} in ${st.plan.name}` : 'No plan task is linked, so the points stay in this session.'}</p>
  </>;
}

/** How many picked each card, plain SVG like Velocity; the most picked bar solid. */
function Chart({ r }: { r: Results }) {
  const W = 44, H = 64, max = Math.max(...r.bars.map(b => b.n));
  return <div className="pk-chartw"><svg className="pk-chart" viewBox={`0 0 ${r.bars.length * W} ${H + 36}`} width={r.bars.length * W} role="img" aria-label={r.bars.map(b => `${cardName(b.card)}: ${b.n}`).join(', ')}>
    {r.bars.map((b, i) => {
      const h = b.n ? Math.max(4, b.n / max * H) : 0, x = i * W + 6;
      return <g key={b.card}>
        {b.n ? <text className="pk-cn" x={x + 16} y={14 + H - h} textAnchor="middle">{b.n}</text> : null}
        <rect className={!r.tie && b.card === r.most ? 'pk-cb top' : 'pk-cb'} x={x} y={18 + H - h} width="32" height={h} rx="2" />
        <text className="pk-cl" x={x + 16} y={H + 34} textAnchor="middle">{cardText(b.card)}</text>
      </g>;
    })}
  </svg></div>;
}
