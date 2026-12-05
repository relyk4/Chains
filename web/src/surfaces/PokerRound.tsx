// Scrum poker's round (#157): the current story, the table with everyone's card, your deck before the reveal, and
// after it the results, the vote chart and the final estimate.
import { useEffect, useState } from 'react';
import { cardName, cardText, DECK, NUMS, results, spText, type Results } from '../model/poker';
import { reveal, revote, saveEstimate, setWatching, skip, vote, type Seat, type Session, type Story } from '../state/poker';
import { openPlan, setView, store } from '../state/store';
import { Ico } from '../ui/Icon';

/** A card's face: a number, or ? and coffee drawn as icons. */
const Face = ({ c }: { c: string }) => c === '?' ? <Ico n="help" /> : c === 'coffee' ? <Ico n="coffee" /> : <>{cardText(c)}</>;

export function Round({ s, at, onAdd }: { s: Session; at: number; onAdd: () => void }) {
  const st = s.stories.find(x => x.id === s.current);
  if (!st) {
    return <section className="pk-round pk-empty" aria-label="Current story">
      {s.stories.length ? <p>Every story has an estimate or was skipped. Pick one on the left to vote on it again, or add more.</p> : <p>Add a story to start estimating.</p>}
      <button className="btn pri" onClick={onAdd}><Ico n="plus" />Add stories</button>
    </section>;
  }
  const voters = s.people.filter(p => !p.watching), r = s.revealed ? results(voters.flatMap(p => p.card ? [p.card] : [])) : null;
  return <section className="pk-round" aria-label="Current story">
    <StoryCard st={st} />
    <Table s={s} r={r} />
    {s.revealed ? <Revealed key={st.id} st={st} r={r} /> : <Voting s={s} at={at} voters={voters} />}
  </section>;
}

async function openInPlan(pid: string, item: string) {
  if (store.get().cur?.id !== pid && !await openPlan(pid)) return;
  setView({ poker: false, calendar: false, sel: item });
}

function StoryCard({ st }: { st: Story }) {
  const p = st.plan, key = st.key && st.key !== st.title ? st.key : '';
  return <div className="pk-box pk-cur" id="pk-cur">
    {key || p ? <p className="pk-meta">{key ? <b>{key}</b> : null}{p ? <>{`${key ? ' · ' : ''}Task ${p.code} in `}<b>{p.name}</b>{p.feature ? ` · Feature ${p.feature}` : ''}</> : null}</p> : null}
    <h3 id="pk-title">{st.title}</h3>
    {st.desc ? <p className="pk-desc">{st.desc}</p> : null}
    {p ? <p className="pk-chips">
      {p.owner ? <span className="chip">{`Owner: ${p.owner}`}</span> : null}
      {p.step ? <span className="chip">{`Step ${p.step}`}</span> : null}
      {p.deps.length ? <span className="chip">{`Depends on ${p.deps.join(', ')}`}</span> : null}
      <button className="chip pk-open" id="pk-open" onClick={() => void openInPlan(p.id, p.item)}>Open in plan<Ico n="external" /></button>
    </p> : null}
  </div>;
}

function Table({ s, r }: { s: Session; r: Results | null }) {
  const mark = (p: Seat) => !r || !p.card || r.lo === r.hi ? '' : p.card === r.hi ? 'hi' : p.card === r.lo ? 'lo' : '';
  return <div className="pk-box pk-table" id="pk-table" role="list" aria-label="The table">
    {s.people.map(p => {
      const m = mark(p), face = p.watching ? 'watch' : s.revealed && p.card ? 'up' : p.voted ? 'down' : 'think';
      const say = p.watching ? 'Watching' : m === 'hi' ? 'Highest' : m === 'lo' ? 'Lowest' : s.revealed ? '' : p.voted ? 'Voted' : 'Thinking';
      return <div key={p.id} className={'pk-seat' + (p.me ? ' me' : '')} role="listitem" data-seat={p.name} aria-label={`${p.name}${p.me ? ' (you)' : ''}: ${[face === 'up' ? cardName(p.card!) : '', say].filter(Boolean).join(', ') || 'No card'}`}>
        <span className={`pk-face ${face} ${m}`} aria-hidden="true">{face === 'up' ? <Face c={p.card!} /> : face === 'watch' ? <Ico n="eye" /> : face === 'think' ? <Ico n="more" /> : null}</span>
        <span className="pk-name">{p.me ? `${p.name} (you)` : p.name}</span>
        <span className={'pk-say ' + (m || (p.voted && !s.revealed ? 'ok' : ''))}>{say}</span>
      </div>;
    })}
  </div>;
}

const mmss = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;

function Voting({ s, at, voters }: { s: Session; at: number; voters: Seat[] }) {
  const me = s.people.find(p => p.me), mine = me?.card ?? null, [now, setNow] = useState(at), [typed, setTyped] = useState('');
  useEffect(() => { const t = setInterval(() => setNow(performance.now()), 1000); return () => clearInterval(t) }, []);
  // Number keys and Enter pick a card (13 is 1, 3, Enter; . is ½), anywhere but in a field.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (e.ctrlKey || e.metaKey || e.altKey || t?.closest('input, textarea, [role=dialog], [role=menu], .menu') || me?.watching) return;
      if (/^[0-9]$/.test(e.key)) setTyped(x => (x + e.key).slice(-2));
      else if (e.key === '.') setTyped('0.5');
      else if (e.key === '?') { setTyped(''); void vote('?') }
      else if (e.key === 'Escape') setTyped('');
      else if (e.key === 'Enter' && typed) {
        e.preventDefault();
        if ((DECK as readonly string[]).includes(typed)) void vote(typed);
        setTyped('');
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [typed, me?.watching]);
  const elapsed = s.started_ago + Math.max(0, now - at) / 1000, n = voters.filter(p => p.voted).length;
  return <>
    <div className="pk-status">
      <span id="pk-status" role="status">{`${n} of ${voters.length} voted · ${mmss(elapsed)}`}</span>
      <span className="pk-sp" />
      <button className="btn pri sm" id="pk-reveal" onClick={() => void reveal()}>Reveal cards</button>
      <button className="btn sm" id="pk-skip" onClick={() => void skip()}>Skip</button>
    </div>
    {me?.watching ? <p className="pk-watching">You're watching, so you have no card. <button className="btn sm" id="pk-unwatch" onClick={() => void setWatching(false)}>Join the vote</button></p>
      : <div className="pk-deckw">
        <p className="pk-yours" id="pk-yours">{typed ? `Typed ${cardText(typed)}: press Enter to pick it` : 'Your card'}</p>
        <div className="pk-deck" id="pk-deck" role="group" aria-labelledby="pk-yours" aria-describedby="pk-keys">
          {DECK.map(c => <button key={c} className="pk-card" data-card={c} aria-pressed={mine === c} aria-label={cardName(c)} onClick={() => void vote(mine === c ? null : c)}><Face c={c} /></button>)}
        </div>
        <p className="hint pk-keys" id="pk-keys">Type a number and press Enter, or ? for not sure. Change your card as often as you like until the reveal.</p>
      </div>}
  </>;
}

function Revealed({ st, r }: { st: Story; r: Results | null }) {
  const most = r?.most ?? '3', opts = r ? r.bars.map(b => b.card) : NUMS, [pick, setPick] = useState<string>(most), [was, setWas] = useState(most);
  // A late vote (someone back from another tab) can change the most picked: preselect it again.
  if (was !== most) { setWas(most); setPick(most) }
  const sp = Number(pick);
  return <>
    {r ? <div className="pk-stats" id="pk-stats">
      <div className="pk-box"><b>{cardText(r.most)}</b><span>{`Most picked (${r.mostN} of ${r.voted})`}</span></div>
      <div className="pk-box"><b>{String(r.avg)}</b><span>Average</span></div>
      <div className="pk-box"><b>{spText(r.median)}</b><span>Median</span></div>
      {r.wide ? <div className="pk-box pk-wide" id="pk-wide"><b>{`${cardText(r.lo)} → ${cardText(r.hi)}`}</b><span>Wide spread: talk it through</span></div> : null}
    </div> : <p className="hint">Nobody played a number card, so there's nothing to average. Pick an estimate or vote again.</p>}
    {r ? <Chart r={r} /> : null}
    <div className="pk-final">
      <span id="pk-final-l">Final estimate</span>
      <div className="seg" role="group" aria-labelledby="pk-final-l">
        {opts.map(c => <button key={c} type="button" data-final={c} aria-pressed={pick === c} onClick={() => setPick(c)}>{cardText(c)}</button>)}
      </div>
      <button className="btn pri sm" id="pk-save" onClick={() => void saveEstimate(sp)}>{`Save ${spText(sp)} SP and next story`}</button>
      <button className="btn sm" id="pk-revote" onClick={() => void revote()}>Vote again</button>
    </div>
    <p className="hint pk-where">{st.plan ? `Saves ${spText(sp)} SP to task ${st.plan.code || st.title} in ${st.plan.name}.` : 'Kept in this session only.'}</p>
  </>;
}

/** How many picked each card, plain SVG like Velocity; the most picked bar solid. */
function Chart({ r }: { r: Results }) {
  const W = 44, H = 64, max = Math.max(...r.bars.map(b => b.n));
  return <svg className="pk-chart" viewBox={`0 0 ${r.bars.length * W} ${H + 36}`} width={r.bars.length * W} role="img" aria-label={r.bars.map(b => `${cardName(b.card)}: ${b.n}`).join(', ')}>
    {r.bars.map((b, i) => {
      const h = b.n ? Math.max(4, b.n / max * H) : 0, x = i * W + 6;
      return <g key={b.card}>
        {b.n ? <text className="pk-cn" x={x + 16} y={14 + H - h} textAnchor="middle">{b.n}</text> : null}
        <rect className={b.card === r.most ? 'pk-cb top' : 'pk-cb'} x={x} y={18 + H - h} width="32" height={h} rx="2" />
        <text className="pk-cl" x={x + 16} y={H + 34} textAnchor="middle">{cardText(b.card)}</text>
      </g>;
    })}
    <line className="pk-axis" x1="0" x2={r.bars.length * W} y1={H + 18.5} y2={H + 18.5} />
  </svg>;
}
