// Retrospectives (#329): shown in the main area instead of the plan, like Scrum poker (view state `retro`), behind a
// sign-in and while its module is on. Without a board: the lobby (a start row, the live boards and the finished ones
// by team). On a board: RetroBoard.tsx. The lobby reuses poker's lobby layout (.pk-lobby and its parts).
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../state/api';
import { deleteTemplate, newRetro, openRetro, retroBoard, retroList, retroTemplates, showRetros, type Summary, type Template } from '../state/retro';
import { sprintTitle, type Sprints } from '../state/sprints';
import { toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { Select } from '../ui/fields';
import { IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { AppBarStart } from './Main';
import { BoardView } from './RetroBoard';
import { SearchBox } from './Search';

export function Retro() {
  const cur = retroBoard.use();
  return <main className="main retro" id="retro">{cur ? <BoardView b={cur.b} at={cur.at} /> : <Lobby />}</main>;
}

/** The sidebar's Retrospectives button, under Scrum poker's, with "N live" while anyone is at a board. */
export function RetroButton({ on }: { on: boolean }) {
  const n = retroList.use()?.live ?? 0, tip = n ? `${n} live ${n === 1 ? 'retro' : 'retros'}` : 'No retros running';
  return <Tip tip={tip} side="right"><button className={'rli rail-cal rail-pk' + (on ? ' on' : '')} id="rt-btn" aria-current={on ? 'page' : undefined} aria-label={`Retrospectives, ${tip}`} onClick={showRetros}>
    <Ico n="note" /><span className="rln">Retrospectives</span><span className="rlt">{n ? <span className="pk-badge" id="rt-live">{`${n} live`}</span> : null}</span>
  </button></Tip>;
}

export const when = (sec: number) => new Date(sec * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const defaultName = () => `Retro, ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
const cards = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;

function Lobby() {
  const list = retroList.use();
  return <>
    <header className="appbar"><AppBarStart /><h2 className="cal-ttl"><Ico n="note" />Retrospectives</h2><span className="grow"></span><SearchBox /></header>
    <div className="content pk-lobby">
      <Hero />
      <section className="pk-sec" aria-labelledby="rt-live-h">
        <h3 id="rt-live-h" className="pk-h">{list?.boards.length ? `Open now · ${list.boards.length}` : 'Open now'}</h3>
        {!list ? <div className="pk-wait" aria-busy="true" /> : list.boards.length ? <ul className="pk-grid" id="rt-boards">
          {list.boards.map(x => <li key={x.id} className="pk-tile">
            <span className="pk-sn">{x.name}</span>
            <span className="pk-sm"><span className={'pk-dot' + (x.here ? '' : ' off')} />{`${x.here ?? 0} here · ${x.team ?? 'No team'} · ${cards(x.cards)}`}</span>
            <span className="pk-tacts">
              <button className="btn sm" data-join={x.id} aria-label={`Join ${x.name}`} onClick={() => void openRetro(x.id)}><Ico n="log-in" />Join</button>
            </span>
          </li>)}
        </ul> : <p className="pk-none" id="rt-none"><Ico n="users" />No retros open. Start one and share the link; anyone signed in can join.</p>}
      </section>
      {list?.finished.length ? <Finished items={list.finished} what="Finished" k="arch" open0 /> : null}
      {list?.archived?.length ? <Finished items={list.archived} what="Archived" k="archived" open0={false} /> : null}
    </div>
  </>;
}

/** Start a retro: for one of your team's sprints when the Calendar is on, else (or by choice) under a free name. */
function Hero() {
  const p = people.use(), calOn = moduleOn(p, 'calendar'), team = p?.me.team_id ?? null;
  const [sp, setSp] = useState<Sprints | null>(null);
  useEffect(() => {
    if (!calOn || team === null) return;
    let live = true;
    api<Sprints>('GET', '/api/sprints?team=' + team).then(r => { if (live) setSp(r) }, (e: Error) => toast('Couldn\'t load the sprints: ' + e.message));
    return () => { live = false };
  }, [calOn, team]);
  // Newest first: the sprint just ended is the one a retro is usually for.
  const sprints = calOn && sp?.team_id === team ? [...sp.sprints].reverse() : [];
  const [tpls, setTpls] = useState<Template[]>([]), [tpl, setTpl] = useState('default'), [tplN, setTplN] = useState(0);
  useEffect(() => {
    let live = true;
    retroTemplates().then(r => { if (live) setTpls(r) }, (e: Error) => toast('Couldn\'t load the retro templates: ' + e.message));
    return () => { live = false };
  }, [tplN]);
  const picked = tpls.find(x => x.id === tpl);
  const [name, setName] = useState(''), [sprint, setSprint] = useState('name'), [who, setWho] = useState('team'), [busy, setBusy] = useState(false);
  const create = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const template = picked && tpl !== 'default' ? { template: tpl } : {};
    newRetro(sprint !== 'name' ? { sprint_id: Number(sprint), ...template } : { name: name.trim() || defaultName(), team_id: team !== null && who === 'team' ? team : null, ...template })
      .then(() => toast('Retro started. Copy the link to bring people in.'), (x: Error) => toast('Couldn\'t start the retro: ' + x.message)).finally(() => setBusy(false));
  };
  return <section className="pk-hero" aria-labelledby="rt-hero-h">
    <h1 id="rt-hero-h">Look back together</h1>
    <p>Everyone adds cards, you reveal them together, vote with dots, and actions become tasks on the plan.</p>
    <form className="pk-start" onSubmit={create}>
      {sprints.length ? <Select id="rt-sprint" aria-label="Sprint" value={sprint} onChange={setSprint}
        options={[{ v: 'name', l: 'No sprint: name it' }, ...sprints.map(s => ({ v: String(s.id), l: sprintTitle(s) }))]} /> : null}
      {/* A team's retro is for whoever can see the team; one for anyone signed in has no team. */}
      {sprint === 'name' && team !== null ? <Select id="rt-team" aria-label="Who can see it" value={who} onChange={setWho}
        options={[{ v: 'team', l: p?.team?.name ?? 'My team' }, { v: 'none', l: 'Anyone signed in' }]} /> : null}
      {sprint !== 'name' ? null : <input id="rt-name" aria-label="Retro name (optional)" maxLength={120} placeholder={defaultName()} value={name} onChange={e => setName(e.target.value)} />}
      {tpls.length ? <Select id="rt-tpl" aria-label="Template" value={picked ? tpl : 'default'} onChange={setTpl}
        options={tpls.map(x => ({ v: x.id, l: x.builtin ? x.name : `${x.name} (${x.team ?? 'Anyone'})` }))} /> : null}
      {picked?.can_delete ? <IconButton icon="trash" id="rt-tpl-del" label={`Delete the template ${picked.name}`}
        onClick={() => { void deleteTemplate(picked).then(ok => { if (ok) { setTpl('default'); setTplN(n => n + 1) } }) }} /> : null}
      <button className="btn pri lg" id="rt-new" type="submit" disabled={busy}><Ico n="plus" />Start retro</button>
    </form>
  </section>;
}

/** Finished (or archived) retros, read-only, by team; each opens the board as it was. */
function Finished({ items, what, k, open0 }: { items: Summary[]; what: string; k: string; open0: boolean }) {
  const [open, setOpen] = useState(open0);
  const teams = [...new Set(items.map(x => x.team ?? 'No team'))];
  return <section className="pk-sec" aria-labelledby={`rt-${k}-h`}>
    <h3 className="pk-h" id={`rt-${k}-h`}><button className="pk-fold" id={`rt-${k}`} aria-expanded={open} aria-controls={`rt-${k}-list`} onClick={() => setOpen(o => !o)}>
      <Ico n={open ? 'chev-down' : 'chev-right'} />{`${what} · ${items.length}`}</button></h3>
    {open ? <div className="rt-fin" id={`rt-${k}-list`}>{teams.map(t => <div key={t} className="pk-sec">
      <h4 className="pk-h">{t}</h4>
      <ul className="pk-arch">
        {items.filter(x => (x.team ?? 'No team') === t).map(a => <li key={a.id}>
          <button className="pk-arow" data-finished={a.id} onClick={() => void openRetro(a.id)}>
            <span className="pk-sn">{a.sprint && a.sprint !== a.name ? `${a.name} · ${a.sprint}` : a.name}</span>
            <span className="pk-sm">{when(a.finished ?? a.created)}</span>
            <span className="pk-sm">{`${cards(a.cards)} · ${a.actions} ${a.actions === 1 ? 'action' : 'actions'}`}</span>
            <Ico n="chev-right" />
          </button>
        </li>)}
      </ul>
    </div>)}</div> : null}
  </section>;
}
