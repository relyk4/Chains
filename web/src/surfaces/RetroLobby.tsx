// The Retrospectives lobby (#394), like EasyRetro's dashboard: a toolbar (counts, filter, grid or list, newest or oldest
// first, Show archived), then one section per team, yours first, the rest by name, and Anyone signed in last; an admin
// gets every team's. Each section folds, starts with an Add board tile (the Start a retro dialog, preset to its team)
// and holds its boards: open and finished ones, archived too when shown. A board is a widget (or a row in the list):
// name, sprint, date, cards, who's here, a preview of its columns in their colours, and Join or Open, Share, Clone and
// a menu with Open, Archive and Delete for its facilitator or an admin.
import { useState } from 'react';
import { K, LS } from '../state/prefs';
import { archiveRetro, cloneRetro, copyRetroLink, deleteRetro, openRetro, retroList, type Summary } from '../state/retro';
import { people } from '../state/team';
import { Count, IconButton, Segmented, CheckRow } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Item, Menu, Sep } from '../ui/menus';
import { AppBarStart } from './Main';
import { when } from './Retro';
import { toneOf } from './RetroBoard';
import { StartDialog } from './RetroStart';
import { SearchBox } from './Search';

type View = 'grid' | 'list';
type Order = 'new' | 'old';
const VIEWS = [{ v: 'grid', label: <><Ico n="grid" />Grid</> }, { v: 'list', label: <><Ico n="menu" />List</> }] as const;
const ORDERS = [{ v: 'new', label: 'Newest' }, { v: 'old', label: 'Oldest' }] as const;
const pl = (n: number, one: string) => `${n} ${n === 1 ? one : one + 's'}`;
/** A section: a team's id, or 'none' for the boards anyone signed in can see. */
interface Sec { key: number | 'none'; name: string; boards: Summary[] }
const dateOf = (x: Summary) => x.archived ?? x.finished ?? x.created;

export function Lobby() {
  const list = retroList.use(), p = people.use();
  const [view, setV] = useState<View>(() => LS.get(K.retroView) === 'list' ? 'list' : 'grid');
  const pickView = (v: View) => { setV(v); if (v === 'list') LS.set(K.retroView, v); else LS.del(K.retroView) };
  const [order, setOrder] = useState<Order>('new'), [arch, setArch] = useState(false), [q, setQ] = useState('');
  const [folded, setFolded] = useState<ReadonlySet<number | 'none'>>(new Set());
  const [start, setStart] = useState<number | 'none' | null>(null), [del, setDel] = useState<Summary | null>(null);
  const needle = q.trim().toLowerCase();
  const all = list ? [...list.boards, ...list.finished, ...(arch ? list.archived : [])]
    .filter(x => !needle || x.name.toLowerCase().includes(needle) || !!x.sprint?.toLowerCase().includes(needle))
    .sort((a, b) => order === 'new' ? dateOf(b) - dateOf(a) : dateOf(a) - dateOf(b)) : [];
  const mine = p?.me.team_id ?? null, admin = p?.me.role === 'admin';
  // Your team and Anyone signed in always show, so there's somewhere to start a board; an admin sees every team.
  const named = new Map<number, string>();
  if (!needle) for (const t of admin ? p.teams : p?.team ? [p.team] : []) named.set(t.id, t.name);
  for (const x of all) if (x.team_id !== null) named.set(x.team_id, x.team ?? 'Team');
  const secs: Sec[] = [...named].sort(([a, an], [b, bn]) => Number(b === mine) - Number(a === mine) || an.localeCompare(bn))
    .map(([id, name]) => ({ key: id, name, boards: all.filter(x => x.team_id === id) }));
  const loose = all.filter(x => x.team_id === null);
  if (!needle || loose.length) secs.push({ key: 'none', name: 'Anyone signed in', boards: loose });
  const fold = (k: number | 'none') => setFolded(s => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n });
  const teams = secs.filter(s => s.key !== 'none').length;
  return <>
    <header className="appbar"><AppBarStart /><h2 className="cal-ttl"><Ico n="note" />Retrospectives</h2><span className="grow"></span><SearchBox /></header>
    <div className="content rt-lobby">
      <div className="rt-tools" role="toolbar" aria-label="Boards">
        <span className="chip" id="rt-nteams">{pl(teams, 'team')}</span><span className="chip" id="rt-nboards">{pl(all.length, 'board')}</span>
        <label className="srch rt-q"><Ico n="search" /><input id="rt-q" type="search" placeholder="Filter your boards" aria-label="Filter boards by name or sprint" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} /></label>
        <span className="grow"></span>
        <Segmented id="rt-view" aria-label="View" attr="data-rtview" choices={VIEWS} value={view} onPick={pickView} />
        <Segmented id="rt-order" aria-label="Order" attr="data-rtorder" choices={ORDERS} value={order} onPick={setOrder} />
        <CheckRow cls="ckf rt-arch" id="rt-show-arch" checked={arch} onChange={setArch} inner={<span>Show archived</span>} />
      </div>
      {!list ? <div className="pk-wait" aria-busy="true" /> : <div id="rt-boards" className="rt-secs">
        {all.length ? null : <p className="pk-none" id="rt-none"><Ico n="users" />{needle ? 'No boards match the filter.' : 'No retros yet. Add a board and share the link; anyone who can see it can join.'}</p>}
        {secs.map(s => <section key={s.key} className="rt-sec" aria-labelledby={`rt-sh-${s.key}`} data-team={s.key}>
          <div className="rt-sh">
            <h3 className="pk-h" id={`rt-sh-${s.key}`}>{s.name}</h3><Count n={s.boards.length} label={pl(s.boards.length, 'board')} />
            <span className="grow"></span>
            <button className="btn quiet sm" data-fold={s.key} aria-expanded={!folded.has(s.key)} aria-controls={`rt-sl-${s.key}`} onClick={() => fold(s.key)}>
              <Ico n={folded.has(s.key) ? 'chev-right' : 'chev-down'} />{folded.has(s.key) ? 'Show boards' : 'Hide boards'}</button>
          </div>
          {folded.has(s.key) ? null : <ul className={'rt-ws ' + view} id={`rt-sl-${s.key}`}>
            {needle ? null : <li className="rt-add-w"><button className="rt-addb" id={s.key === (mine ?? 'none') ? 'rt-new' : undefined} data-addboard={s.key}
              aria-label={`Add a board for ${s.name}`} onClick={() => setStart(s.key)}><Ico n="plus" />Add board</button></li>}
            {s.boards.map(x => <Widget key={x.id} x={x} onDelete={setDel} />)}
          </ul>}
        </section>)}
      </div>}
    </div>
    <StartDialog team={start} onClose={() => setStart(null)} />
    <DialogShell open={del !== null} onClose={() => setDel(null)} dismiss="backdrop" labelledBy="rt-ldel-h" className="sm">
      <h2 id="rt-ldel-h">{`Delete ${del?.name ?? ''}?`}</h2>
      <p>{`Its ${pl(del?.cards ?? 0, 'card')} and their comments go for good. Tasks it made stay on their plans.`}</p>
      <div className="btns"><button className="btn danger" id="rt-ldel-ok" onClick={() => { if (del) void deleteRetro(del.id).then(ok => { if (ok) setDel(null) }) }}><Ico n="trash" />Delete retro</button><button className="btn" onClick={() => setDel(null)}>Cancel</button></div>
    </DialogShell>
  </>;
}

/** A board: its facts, a bar per column (height by its cards, in its colour), and what you can do with it. */
function Widget({ x, onDelete }: { x: Summary; onDelete: (x: Summary) => void }) {
  const done = x.finished !== null, here = x.here ?? 0, most = Math.max(1, ...x.columns.map(c => c.cards));
  const date = x.archived ? `Archived ${when(x.archived)}` : done ? `Finished ${when(x.finished!)}` : `Started ${when(x.created)}`;
  return <li className={'rt-w' + (x.archived ? ' arch' : '')} data-board={x.id}>
    <div className="rt-wh">
      <h4 className="rt-wn">{x.name}</h4>
      {here ? <span className="pk-pill live rt-here"><span className="pk-dot" />{`${here} here`}</span> : null}
    </div>
    <p className="rt-wm">{[x.sprint && x.sprint !== x.name ? x.sprint : '', date, pl(x.cards, 'card'), done ? pl(x.actions, 'action') : ''].filter(Boolean).join(' · ')}</p>
    <div className="rt-pv" role="img" aria-label={x.columns.map(c => `${c.name} ${pl(c.cards, 'card')}`).join(', ')}>
      {x.columns.map(c => <span key={c.id} className="rt-pvb" data-tone={toneOf(c)} style={{ height: `${Math.round(c.cards / most * 100)}%` }} />)}
    </div>
    <div className="rt-wf">
      {done ? <button className="btn sm" data-finished={x.id} aria-label={`Open ${x.name}`} onClick={() => void openRetro(x.id)}><Ico n="eye" />Open</button>
        : <button className="btn sm pri" data-join={x.id} aria-label={`Join ${x.name}`} onClick={() => void openRetro(x.id)}><Ico n="log-in" />Join</button>}
      <span className="grow"></span>
      <IconButton icon="link" className="sm quiet" label={`Share ${x.name}`} tip="Share: copy the invite link" data-share={x.id} onClick={() => copyRetroLink(x.id)} />
      <IconButton icon="copy" className="sm quiet" label={`Clone ${x.name}`} tip="Clone: a new board with these columns" data-clone={x.id} onClick={() => void cloneRetro(x.id)} />
      <Menu id={`rt-wmenu-${x.id}`} label={`${x.name} actions`} trigger={<button className="btn icon sm quiet" data-wmore={x.id} aria-label={`More for ${x.name}`}><Ico n="more" /></button>}>
        <Item onSelect={() => void openRetro(x.id)}><Ico n={done ? 'eye' : 'log-in'} />{done ? 'Open' : 'Join'}</Item>
        {done && x.can_facilitate ? <>
          <Sep />
          <Item data-warchive={x.id} onSelect={() => { void archiveRetro(x.id, !x.archived) }}><Ico n="archive" />{x.archived ? 'Unarchive' : 'Archive'}</Item>
          <Item data-wdelete={x.id} className="danger" onSelect={() => onDelete(x)}><Ico n="trash" />Delete retro…</Item>
        </> : null}
      </Menu>
    </div>
  </li>;
}
