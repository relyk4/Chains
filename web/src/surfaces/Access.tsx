// Plan > Access… (#375, decision 120): open to everyone, or restricted to the people and teams listed, each with a
// level. Only for whoever may change the plan's access (the server's manage_access); the server checks again.
import { useEffect, useState } from 'react';
import { api, type PlanLevel } from '../state/api';
import { useStore } from '../state/hooks';
import { accessChanged, toast } from '../state/store';
import { people, peoplePage, type Person } from '../state/team';
import { DialogShell } from '../ui/Dialog';
import { CheckRow, IconButton, Segmented } from '../ui/controls';
import { LOCKS } from '../../../shared/locks';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Skeleton } from '../ui/parts';
import { Arm } from './edparts';

interface Grant { person?: number; team?: number; name: string | null; level: PlanLevel }
interface Access { restricted: boolean; creator: { id: number; name: string | null } | null; grants: Grant[]; can_change: boolean; can_transfer: boolean; my_access: PlanLevel | 'none' }

const LEVELS = [{ v: 'view', l: 'Can view' }, { v: 'edit', l: 'Can edit' }, { v: 'manage', l: 'Can manage' }] as const;
const url = (id: string) => `/api/plans/${encodeURIComponent(id)}/access`, lockUrl = (id: string) => `/api/plans/${encodeURIComponent(id)}/locks`;
const key = (g: Grant) => (g.person !== undefined ? 'p' + g.person : 't' + g.team);

export function AccessDialog({ onClose }: { onClose: () => void }) {
  const id = useStore(s => s.cur?.id), plan = useStore(s => s.cur?.name) ?? 'this plan', teams = people.use()?.teams ?? [];
  const [a, setA] = useState<Access | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false);
  const [q, setQ] = useState(''), [found, setFound] = useState<{ q: string; people: Person[] } | null>(null), [xfer, setXfer] = useState(false);
  const [locks, setLocks] = useState<string[]>([]), [locks0, setLocks0] = useState<string[]>([]);
  useEffect(() => {
    if (!id) return;
    let live = true;
    api<Access>('GET', url(id)).then(x => { if (live) setA(x) }).catch((e: Error) => { if (live) setErr(e.message) });
    api<{ locks: string[] }>('GET', lockUrl(id)).then(x => { if (live) { setLocks(x.locks); setLocks0(x.locks) } }).catch((e: Error) => { if (live) setErr(e.message) });
    return () => { live = false };
  }, [id]);
  useEffect(() => {
    const t = q.trim(); let live = true;
    // An empty search clears the list in the handler.
    if (t) peoplePage('all', t, 0, 8, undefined, true).then(r => { if (live) setFound({ q: t, people: r.people }) }).catch((e: Error) => { if (live) setErr(e.message) });
    return () => { live = false };
  }, [q]);
  const edit = (f: (x: Access) => Access) => { setA(x => x && f(x)); setDirty(true) };
  const add = (g: Grant) => edit(x => x.grants.some(h => key(h) === key(g)) ? x : { ...x, grants: [...x.grants, g] });
  const save = async () => {
    if (!id || !a) return;
    setBusy(true); setErr('');
    try {
      if (locks.join() !== locks0.join()) await api('PUT', lockUrl(id), { locks });
      await api('PUT', url(id), { restricted: a.restricted, grants: a.grants.map(g => (g.person !== undefined ? { person: g.person, level: g.level } : { team: g.team, level: g.level })) });
      await accessChanged();
      onClose(); toast(a.restricted ? 'Access saved. Only the people and teams listed can open this plan.' : 'This plan is open to everyone again.');
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  /** Hands the plan to p (#419) at once, apart from the grants being edited. */
  const transfer = async (p: Person) => {
    if (!id) return;
    setBusy(true); setErr('');
    try {
      const x = await api<Access>('PUT', `/api/plans/${encodeURIComponent(id)}/owner`, { person: p.id });
      // With nothing left, the page leaves the plan (#692): the message names it.
      await accessChanged();
      if (x.my_access === 'none') { onClose(); toast(`${p.name} now owns ${plan}. You no longer have access to it.`); return }
      setA(y => y && { ...y, creator: x.creator, can_transfer: x.can_transfer, can_change: x.can_change });
      setXfer(false); setQ(''); setFound(null);
      toast(`${p.name} now owns this plan.`);
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const others = found?.people.filter(p => p.id !== a?.creator?.id) ?? [];
  // Said for a search that has answered; while the next one runs, the last one's people stay.
  const nobody = (n: number) => found && !n && found.q === q.trim() ? <p className="hint" id="acc-nobody" role="status">{`Nobody matches “${found.q}”.`}</p> : null;
  const left = teams.filter(t => !a?.grants.some(g => g.team === t.id));
  return <DialogShell open onClose={onClose} className="acc-dlg" id="acc-dlg" labelledBy="acc-h" dismiss="form" dirty={dirty}>
    <h2 id="acc-h">Who can open this plan</h2>
    {!a && !err ? <Skeleton label="Loading" /> : null}
    {a ? <>
      <p className="acc-own" id="acc-own"><Ico n="user" /><span>{'Owner: '}<b>{a.creator ? a.creator.name ?? '(removed)' : 'Not recorded'}</b></span>
        {a.can_transfer ? <button type="button" className="btn sm quiet" id="acc-xfer" aria-pressed={xfer} onClick={() => { setXfer(x => !x); setQ(''); setFound(null) }}>{xfer ? 'Cancel transfer' : 'Transfer…'}</button> : null}</p>
      {xfer ? <>
        <label className="field">New owner<input id="acc-oq" value={q} placeholder="Search by name" onChange={e => { setQ(e.target.value); if (!e.target.value.trim()) setFound(null) }} /></label>
        <p className="hint">The owner always manages the plan. You keep only what your role or the list below gives you.</p>
        {q.trim() ? nobody(others.length) : null}
        {q.trim() && others.length ? <ul className="acc-found">{others.map(p => <li key={p.id}>
          <Arm className="btn quiet" icon="user" label={`Make ${p.name} the owner`} armed={`Hand to ${p.name}?`} onFire={() => void transfer(p)} />
        </li>)}</ul> : null}
      </> : null}
      <Segmented attr="data-acc" aria-label="Access" value={a.restricted ? 'r' : 'o'} onPick={v => edit(x => ({ ...x, restricted: v === 'r' }))}
        choices={[{ v: 'o', label: <><Ico n="unlock" />Everyone</> }, { v: 'r', label: <><Ico n="lock" />Only those listed</> }]} />
      {a.restricted ? <>
        <p className="hint">Admins{a.creator ? ` and ${a.creator.name ?? 'whoever made the plan'}, who made it,` : ''} can always manage it. Anyone else not listed doesn't see it at all.</p>
        <ul className="acc-list" id="acc-list">
          {a.grants.map(g => <li key={key(g)}>
            <Ico n={g.person !== undefined ? 'user' : 'users'} /><span className="acc-nm">{g.name ?? '(removed)'}</span>
            <Select className="acc-lv" aria-label={`Access for ${g.name ?? ''}`} value={g.level} options={LEVELS} onChange={v => edit(x => ({ ...x, grants: x.grants.map(h => key(h) === key(g) ? { ...h, level: v as PlanLevel } : h) }))} />
            <IconButton icon="x" className="quiet" label={`Remove ${g.name ?? ''}`} onClick={() => edit(x => ({ ...x, grants: x.grants.filter(h => key(h) !== key(g)) }))} />
          </li>)}
          {!a.grants.length ? <li className="hint">Nobody listed yet.</li> : null}
        </ul>
        {xfer ? null : <label className="field">Add a person<input id="acc-q" value={q} placeholder="Search by name" onChange={e => { setQ(e.target.value); if (!e.target.value.trim()) setFound(null) }} /></label>}
        {!xfer && q.trim() ? nobody(found?.people.length ?? 0) : null}
        {!xfer && q.trim() && found?.people.length ? <ul className="acc-found">{found.people.map(p => <li key={p.id}>
          <button type="button" className="btn quiet" onClick={() => { add({ person: p.id, name: p.name, level: 'view' }); setQ(''); setFound(null) }}><Ico n="plus" />{p.name}</button>
        </li>)}</ul> : null}
        {left.length ? <label className="field">Add a team<Select id="acc-team" value="" options={[{ v: '', l: 'Pick a team' }, ...left.map(t => ({ v: String(t.id), l: t.name }))]}
          onChange={v => { const t = left.find(x => String(x.id) === v); if (t) add({ team: t.id, name: t.name, level: 'view' }) }} /></label> : null}
        <p className="fh">Only managers can change</p>
        {LOCKS.map(([k, l]) => <CheckRow key={k} cls="fo" data-lock={k} checked={locks.includes(k)} onChange={on => { setLocks(x => LOCKS.map(m => m[0]).filter(m => m === k ? on : x.includes(m))); setDirty(true) }} inner={<span className="fl1">{l}</span>} />)}
        <p className="hint">People who can edit still change everything else; a change to a locked field is refused. These cover the fields of items: a release's own name, date and status aren't locked.</p>
      </> : <p className="hint">Every signed-in person can open, edit, rename and delete this plan.</p>}
    </> : null}
    {err ? <p className="ferr" id="acc-err" role="alert">{err}</p> : null}
    <div className="btns">
      <span className="grow"></span>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn pri" id="acc-save" disabled={!a || busy || !dirty} onClick={() => void save()}>Save</button>
    </div>
  </DialogShell>;
}

/** The app bar's badge while the open plan is view only for you. */
export function ViewOnlyBadge() {
  const ro = useStore(s => s.cur?.my === 'view');
  return ro ? <span className="chip ro-badge" id="ro-badge" role="status" data-tip="You can view this plan but not change it. Ask one of its managers for edit access."><Ico n="lock" />View only</span> : null;
}
