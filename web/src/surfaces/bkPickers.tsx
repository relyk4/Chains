// The Backlog row's quick pickers (#483, #742): status (a menu of the plan's statuses), sprint (the team's sprints not yet
// ended, or free text), story points (common sizes or any number) and owner (people and the plan's owners, searchable).
// Each pick is one plan edit, one Undo step.
import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { initials, ownKey } from '../model/compute';
import { stOf, statuses } from '../model/statuses';
import type { Item } from '../model/types';
import { useStore } from '../state/hooks';
import { psNames, type CalNames } from '../state/planCal';
import { mutate } from '../state/store';
import { NumberField } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Item as MItem, Menu, Pop } from '../ui/menus';
import { putOwner } from '../model/cells';
import { putCell } from '../state/cells';
import { CommitInput } from './edparts';
import { itm, setStatus } from './ItemEditor';
import { whoColor } from './OooMonth';

interface P { t: Item; label: string; edit: boolean }

export function StatusPick({ t, label, edit }: P) {
  const L = statuses(useStore(s => s.plan.S)), cur = stOf(L, t);
  const face = <><span className={'dot ' + cur.cat}></span><span className="bk-stn">{cur.name}</span></>;
  if (!edit) return <span className="bk-pk bk-stb" data-tip={`Status: ${cur.name}`}>{face}</span>;
  return <Menu id={'bk-st-' + t.id} label={`Status of ${label}`}
    trigger={<button type="button" className="bk-pk bk-stb" data-st={cur.id} data-tip={`Status: ${cur.name}`} aria-label={`Status of ${label}: ${cur.name}`}>{face}</button>}>
    {L.map(s => <MItem key={s.id} data-st={s.id} onSelect={() => { if (s.id !== cur.id) setStatus(t.id, s.id) }}>
      <span className="cm-mk"><span className={'dot ' + s.cat}></span></span>{s.name}{s.id === cur.id ? <Ico n="check" c="cm-on" /> : null}
    </MItem>)}
  </Menu>;
}

/** The sprints a row can go to: the team's not yet ended, the current one marked, then none; the row's own stays listed
 * when it isn't one of them (ended, or not on the Calendar). null: free text, as in the item editor (#336). */
export function sprintOpts(cal: CalNames | null, own: string): { v: string; l: string }[] | null {
  if (!psNames(cal, 'sprint') || !cal) return null;
  const mark = (s: string) => s === cal.now ? ' (current)' : cal.upcoming.includes(s) ? '' : cal.sprints.includes(s) ? ' (ended)' : ' (not on the Calendar)';
  return [...cal.upcoming, ...(own && !cal.upcoming.includes(own) ? [own] : [])].map(s => ({ v: s, l: (cal.titles[s] ?? s) + mark(s) })).concat({ v: '', l: 'No sprint (backlog)' });
}
/** The row's Sprint; onPick moves the row to the end of that section. focus: whether to follow it there. */
export function SprintPick({ t, label, edit, cal, onPick }: P & { cal: CalNames | null; onPick: (sprint: string, focus: boolean) => void }) {
  const cur = t.sprint ?? '', opts = sprintOpts(cal, cur), nm = cur ? cal?.titles[cur] ?? cur : 'No sprint', cls = 'bk-pk bk-spr' + (cur ? '' : ' none');
  if (!edit) return <span className={cls} data-tip={`Sprint: ${nm}`}><span className="bk-stn">{nm}</span></span>;
  // Typed: Enter keeps focus in the field, so it follows the row; a click elsewhere has already moved on.
  if (!opts) return <CommitInput className="bk-pk bk-spr" data-bk-sprint={t.id} value={cur} maxLength={120} placeholder="No sprint" aria-label={`Sprint of ${label}`} onCommit={(v, el) => onPick(v.trim(), document.activeElement === el)} />;
  return <Menu id={'bk-sp-' + t.id} label={`Sprint of ${label}`}
    trigger={<button type="button" className={cls} data-bk-sprint={t.id} data-tip={`Sprint: ${nm}`} aria-label={`Sprint of ${label}: ${nm}`}><span className="bk-stn">{nm}</span></button>}>
    {opts.map(o => <MItem key={o.v || '-'} data-sp={o.v} onSelect={() => { if (o.v !== cur) onPick(o.v, true) }}>{o.l}{o.v === cur ? <Ico n="check" c="cm-on" /> : null}</MItem>)}
  </Menu>;
}

const SIZES = [0.5, 1, 2, 3, 5, 8, 13, 21];
export function PointsPick({ t, label, edit }: P) {
  const [open, setOpen] = useState(false), v = t.sp === undefined ? '' : String(t.sp);
  const face = <>{v || '–'}</>, tip = v ? `${v} ${+v === 1 ? 'story point' : 'story points'}` : 'Not estimated';
  if (!edit) return <span className="bk-pk bk-pts" data-tip={tip}>{face}</span>;
  const pick = (x: string) => { if (putCell(t.id, 'sp', x)) setOpen(false) };
  return <Pop id={'bk-pt-' + t.id} label={`Story points of ${label}`} className="menu bk-ptp" open={open} onOpenChange={setOpen}
    trigger={<button type="button" className={'bk-pk bk-pts' + (v ? '' : ' none')} data-tip={tip} aria-label={`Story points of ${label}: ${v || 'not estimated'}`}>{face}</button>}>
    <p className="fh">Story points</p>
    <div className="bk-sizes">
      {SIZES.map(n => <button key={n} type="button" className="btn sm" aria-pressed={t.sp === n} onClick={() => pick(String(n))}>{String(n)}</button>)}
    </div>
    <div className="bk-ptrow">
      <NumberField aria-label="Other number of story points" value={v} min={0} step={0.5} placeholder="Other" onCommit={x => { if (x !== v) pick(x) }} />
      <button type="button" className="btn sm quiet" disabled={!v} onClick={() => pick('')}>Clear</button>
    </div>
  </Pop>;
}

/** The avatar: initials on the person's colour, or the accent for an owner who isn't a person on this server. */
export function Avatar({ name, id }: { name: string; id: number | undefined }) {
  return <span className="bk-av" aria-hidden="true" style={id === undefined ? undefined : { '--who': whoColor(id) } as CSSProperties}>{initials(name)}</span>;
}

/** The people who own tasks here, once each, as avatars: the first `max`, then how many more. */
export function Avatars({ names, max = 5 }: { names: readonly string[]; max?: number }) {
  const ps = useStore(s => s.ownerOut?.people), more = names.length - max;
  if (!names.length) return null;
  const all = names.join(', ');
  return <span className="bk-avs" role="img" aria-label={`Owners: ${all}`} data-tip={all}>
    {names.slice(0, max).map(n => <Avatar key={ownKey(n)} name={n} id={ps?.find(p => p.name === n)?.id} />)}{more > 0 ? <span className="bk-av bk-avn" aria-hidden="true">{`+${more}`}</span> : null}
  </span>;
}

export function OwnerPick({ t, label, edit, owners }: P & { owners: readonly string[] }) {
  const ps = useStore(s => s.ownerOut?.people), [open, setOpen] = useState(false), [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null), cur = t.owner.trim(), pid = (n: string) => ps?.find(p => p.name === n)?.id;
  const face = cur ? <><Avatar name={cur} id={pid(cur)} /><span className="bk-own-n">{cur}</span></> : <><span className="bk-av none" aria-hidden="true"><Ico n="user" /></span><span className="bk-own-n">Unassigned</span></>;
  const tip = cur ? `Owner: ${cur}` : 'Unassigned';
  if (!edit) return <span className="bk-pk bk-own" data-tip={tip}>{face}</span>;
  const k = ownKey(q), hits = k ? owners.filter(o => ownKey(o).includes(k)) : owners, exact = owners.some(o => ownKey(o) === k);
  const pick = (v: string) => {
    setOpen(false);
    if (v !== t.owner) mutate(S => { const o = itm(S, t.id); if (o) putOwner(o, v, ps) });
  };
  const toggle = (o: boolean) => {
    setOpen(o); setQ('');
    if (o) requestAnimationFrame(() => {
      box.current?.querySelector('input')?.focus();
      box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    });
  };
  // Up and Down walk the search box and the options; Enter in the box takes the first option.
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...box.current!.querySelectorAll<HTMLElement>('input,[role=option]')], i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus() }
    else if (e.key === 'Enter' && i === 0) { e.preventDefault(); all[1]?.click() }
  };
  const opt = (v: string, body: ReactNode, key: string) => <button key={key} type="button" role="option" aria-selected={v === cur} className="bk-opt" onClick={() => pick(v)}>
    {body}{v === cur ? <Ico n="check" c="bk-on" /> : null}
  </button>;
  return <Pop id={'bk-ow-' + t.id} label={`Owner of ${label}`} className="menu bk-owp" open={open} onOpenChange={toggle}
    trigger={<button type="button" className={'bk-pk bk-own' + (cur ? '' : ' none')} data-tip={tip} aria-label={`Owner of ${label}: ${cur || 'unassigned'}`}>{face}</button>}>
    <div ref={box} className="bk-owbox" onKeyDown={keys}>
      <input className="bk-q" type="search" value={q} maxLength={200} placeholder={ps?.length ? 'Search people' : 'Search or type a name'} aria-label="Search owners" onChange={e => setQ(e.target.value)} />
      <div role="listbox" aria-label="Owners" className="bk-opts">
        {k ? null : opt('', <><span className="bk-av none" aria-hidden="true"><Ico n="user" /></span>Unassigned</>, '-')}
        {hits.map(o => opt(o, <><Avatar name={o} id={pid(o)} />{o}</>, o))}
        {k && !exact ? opt(q.trim(), <><Ico n="plus" />{`Assign to ${q.trim()}`}</>, '+') : null}
      </div>
    </div>
  </Pop>;
}
