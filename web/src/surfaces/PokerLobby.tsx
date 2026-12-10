// Scrum poker with no session open (#157): a start row, the live sessions as cards with Join and Copy invite
// link, and under them the archive of ended sessions (decision 98), each opening read-only.
import { useState, type FormEvent } from 'react';
import { revealText, spText } from '../model/poker';
import { copyInvite, getArchived, joinSession, newSession, pokerList, type Archived, type ArchivedSummary } from '../state/poker';
import { toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { AppBarStart } from './Main';
import { SearchBox } from './Search';

/** A name for a session started without one: "Estimating, 5 Dec". */
const defaultName = () => `Estimating, ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
const when = (sec: number) => new Date(sec * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const stories = (n: number) => `${n} ${n === 1 ? 'story' : 'stories'}`;

export function Lobby() {
  const list = pokerList.use();
  return <>
    <header className="appbar"><AppBarStart /><h2 className="cal-ttl"><Ico n="cards" />Scrum poker</h2><span className="grow"></span><SearchBox /></header>
    <div className="content pk-lobby">
      <Hero />
      <section className="pk-sec" aria-labelledby="pk-live-h">
        <h3 id="pk-live-h" className="pk-h">{list?.sessions.length ? `Live now · ${list.sessions.length}` : 'Live now'}</h3>
        {!list ? <div className="pk-wait" aria-busy="true" /> : list.sessions.length ? <ul className="pk-grid" id="pk-sessions">
          {list.sessions.map(x => <li key={x.id} className="pk-tile">
            <span className="pk-sn">{x.name}</span>
            <span className="pk-sm"><span className={'pk-dot' + (x.here ? '' : ' off')} />{`${x.here} here · ${x.stories ? `${x.done} of ${stories(x.stories)} done` : 'No stories yet'}`}</span>
            {x.reveal_at !== null ? <span className="pk-sm" data-open={x.id}><Ico n="clock" />{`Open for votes until ${revealText(x.reveal_at)}`}</span> : null}
            <span className="pk-tacts">
              <button className="btn sm" data-join={x.id} aria-label={`Join ${x.name}`} onClick={() => void joinSession(x.id)}><Ico n="log-in" />Join</button>
              <IconButton icon="link" className="sm" data-invite={x.id} label={`Copy invite link to ${x.name}`} tip="Copy invite link" onClick={() => copyInvite(x.id)} />
            </span>
          </li>)}
        </ul> : <p className="pk-none" id="pk-none"><Ico n="users" />No sessions running. Start one and share the invite link; anyone signed in can join.</p>}
      </section>
      {list?.archived.length ? <ArchiveList items={list.archived} /> : null}
    </div>
  </>;
}

function Hero() {
  const [open, setOpen] = useState(false);
  return <section className="pk-hero" aria-labelledby="pk-hero-h">
    <h1 id="pk-hero-h">Estimate together</h1>
    <p>Everyone picks a card in secret, you reveal together, and the agreed points go straight onto the plan's tasks.</p>
    <div className="pk-start"><button className="btn pri lg" id="pk-new" onClick={() => setOpen(true)}><Ico n="plus" />Start session</button></div>
    <DialogShell open={open} onClose={() => setOpen(false)} className="ooo-dlg" id="pk-start" labelledBy="pk-start-h" describedBy="pk-start-p" dismiss="backdrop">
      {open ? <StartForm onClose={() => setOpen(false)} /> : null}
    </DialogShell>
  </section>;
}

function StartForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(''), [busy, setBusy] = useState(false);
  const create = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    newSession(name.trim() || defaultName()).then(() => { toast('Session started. Copy the invite link to bring people in.'); onClose() },
      (x: Error) => { toast('Couldn\'t start the session: ' + x.message); setBusy(false) });
  };
  return <>
    <h2 id="pk-start-h">Start a session</h2>
    <p id="pk-start-p">Name it after what you're estimating, or leave it blank. You pick the deck and add stories once it's open.</p>
    <form onSubmit={create}>
      <label className="field">Name<input id="pk-name" maxLength={120} placeholder={defaultName()} value={name} onChange={e => setName(e.target.value)} /></label>
      <div className="btns"><span className="grow"></span>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" id="pk-go" type="submit" disabled={busy}><Ico n="plus" />Start session</button>
      </div>
    </form>
  </>;
}

function ArchiveList({ items }: { items: ArchivedSummary[] }) {
  const [open, setOpen] = useState(true), [view, setView] = useState<Archived | null>(null);
  const show = (id: string) => { getArchived(id).then(setView, (e: Error) => toast('Couldn\'t open that session: ' + e.message)) };
  return <section className="pk-sec" aria-labelledby="pk-arch-h">
    <h3 className="pk-h" id="pk-arch-h"><button className="pk-fold" id="pk-arch" aria-expanded={open} aria-controls="pk-archive" onClick={() => setOpen(o => !o)}>
      <Ico n={open ? 'chev-down' : 'chev-right'} />{`Archive · ${items.length}`}</button></h3>
    {open ? <ul className="pk-arch" id="pk-archive">
      {items.map(a => <li key={a.id}>
        <button className="pk-arow" data-archived={a.id} onClick={() => show(a.id)}>
          <span className="pk-sn">{a.name}</span>
          <span className="pk-sm">{when(a.ended)}</span>
          <span className="pk-sm">{`${stories(a.stories)} · ${spText(a.points)} SP agreed`}</span>
          <Ico n="chev-right" />
        </button>
      </li>)}
    </ul> : null}
    <DialogShell open={!!view} onClose={() => setView(null)} dismiss="any" labelledBy="pk-av-h" id="pk-av">
      {view ? <ArchivedView a={view} close={() => setView(null)} /> : null}
    </DialogShell>
  </section>;
}

/** An ended session, read-only: its stories and their final estimates. */
function ArchivedView({ a, close }: { a: Archived; close: () => void }) {
  const done = a.stories.filter(x => x.sp !== null);
  return <>
    <h2 id="pk-av-h">{a.name}</h2>
    <p className="hint">{`Ended ${when(a.ended)} · ${done.length} of ${stories(a.stories.length)} estimated · ${spText(done.reduce((n, x) => n + (x.sp ?? 0), 0))} SP agreed`}</p>
    {a.stories.length ? <ol className="pk-avl">
      {a.stories.map(x => <li key={x.id}>
        {x.key && x.key !== x.title ? <b>{x.key}</b> : null}<span className="pk-avt">{x.title}</span>
        {x.plan?.code ? <span className="pk-sm">{`Task ${x.plan.code}`}</span> : null}
        <span className={'pk-pts' + (x.sp !== null ? ' ok' : '')}>{x.sp !== null ? spText(x.sp) : x.skipped ? 'Skipped' : '–'}</span>
      </li>)}
    </ol> : <p className="hint">No stories were added.</p>}
    <div className="btns"><button className="btn" onClick={close}>Close</button></div>
  </>;
}
