// Plan settings in the drawer. Ported from editor.js (calForm, mapSet).
import { fd, dn, okd, okUrl, tkKey, TWMAX, TWMIN } from '../model/core';
import { today } from '../../../shared/dates';
import type { Plan } from '../model/types';
import { kl as keyKl } from '../state/platform';
import { mutate, setPlanTeam } from '../state/store';
import { people } from '../state/team';
import { useStore } from '../state/hooks';
import { Ico } from '../ui/Icon';
import { LiveSync } from './Sync';
import { ScoreSettings } from './ScoreSettings';
import { Rules } from './Rules';
import { CheckRow, PanelHeader } from '../ui/controls';
import { DateField } from '../ui/DateField';
import { NumberField, Select } from '../ui/fields';
import { EditOnly, CommitInput, J } from './edparts';
import { closeEditor } from './Editor';
import { RemovedFiles } from './ItemFiles';
import { useMemo } from 'react';

/** The plan's optional team (#102), behind a sign-in only. Saved at once on the server, not in the plan JSON. */
function PlanTeam() {
  const data = people.use(), cur = useStore(s => s.cur), team = useStore(s => s.plans.find(p => p.id === s.cur?.id)?.team ?? null);
  if (!data || !cur) return null;
  // The server's rule (decision 63): an admin anywhere; a PM between their own team and none; members can't.
  const { me } = data, mine = (id: number | null) => id === null || id === me.team_id;
  // A scenario's team is its live plan's (#409): shown, not picked here.
  const may = !cur.scenario && (me.role === 'admin' || (me.role === 'pm' && me.team_id !== null && mine(team)));
  const name = data.teams.find(t => t.id === team)?.name ?? 'No team';
  const choices = data.teams.filter(t => me.role === 'admin' || mine(t.id));
  return <>
    {may ? <label className="field">Team<Select id="c-team" value={String(team ?? '')} onChange={v => void setPlanTeam(v ? +v : null)} options={[{ v: '', l: 'No team' }, ...choices.map(t => ({ v: String(t.id), l: t.name }))]} /></label>
      : <><div className="field">Team</div><p className="muted" id="c-team-ro">{name}</p></>}
    <p className="hint">{`The team this plan belongs to. Its people see it first in the sidebar, under My team's plans. Everyone can still open it.${may ? '' : ' Only an admin or the PM of the team can change it.'}`}</p>
  </>;
}

/** Flag tasks whose owner is out (#200), for this plan; only with the Calendar on and its option on in Settings. */
function OwnerOutSwitch({ S }: { S: Plan }) {
  const on = useStore(s => !!s.ownerOut?.on);
  if (!on) return null;
  return <CheckRow cls="ckf" id="c-oo" data-pf="ownerOut" checked={S.ownerOut !== false} onChange={v => mutate(S => { if (v) delete S.ownerOut; else S.ownerOut = false })}
      inner={<span>Flag tasks whose owner is out<span className="hint">A task due or in progress while its owner has PTO or a Holiday shows Owner out on the map, the grid and the Gantt. Owners match a person in People &amp; teams by name or sign-in id.</span></span>} />;
}

/** Files on items no longer in the plan (#417). */
function PlanFiles({ S }: { S: Plan }) {
  const pid = useStore(s => s.cur?.id), ids = useMemo(() => new Set(S.items.map(i => i.id)), [S.items]);
  return pid ? <RemovedFiles key={pid} pid={pid} ids={ids} /> : null;
}

// ------------------------------------------------------------------ Plan settings
export function PlanSettings({ S, openSettings }: { S: Plan; openSettings: () => void }) {
  const k = S.itemIds === 'key', tu = S.ticketUrl || '', a = okUrl(tu), ex = S.items.map(tkKey).find(x => x && !okUrl(x)) || 'UDM-123';
  const tw = S.taskW, kl = S.taskLabel === 'key', n = Object.keys(S.stepW || {}).length;
  const set = (fn: (S: Plan) => void) => mutate(fn);
  return <>
    <PanelHeader title="Plan settings" close={{ label: 'Close plan settings', 'data-act': 'close', onClick: closeEditor }} />
    <EditOnly>
    <p className="dsay scope"><Ico n="info" /><span>{'These settings apply to everyone who uses this plan. Your name, theme and map preferences are in '}<button className="lnk inl" data-appset="" onClick={openSettings}>Settings</button>{' at the bottom of the sidebar.'}</span></p>
    <p className="dsay">Late starts, overdue work and risks are worked out as of the status date.</p>
    <DateField label={<>Status date{S.cal.asof ? null : <span className="muted">{` · blank, so it uses today (${fd(dn(today())!)})`}</span>}</>} id="c-asof" data-cf="asof" value={S.cal.asof} placeholder="Today" onCommit={v => set(S => { S.cal.asof = okd(v) })} />
    <p className="hint">{S.cal.asof ? <button className="lnk" data-act="asof-today" onClick={() => { set(S => { S.cal.asof = '' }); document.getElementById('c-asof')?.focus() }}>Use today instead</button> : 'Leave it blank to follow today\'s date.'}</p>
    <label className="field">Item IDs<Select id="c-ids" data-pf="itemIds" value={k ? 'key' : 'outline'} onChange={v => set(S => { S.itemIds = v === 'key' ? 'key' : 'outline' })} options={[{ v: 'outline', l: 'Outline numbers (1.2.3)' }, { v: 'key', l: 'Ticket keys (UDM-123)' }]} /></label>
    <p className="hint">With ticket keys, features and tasks show their ticket key in place of the outline number. Ones without a key keep their number. Objectives, milestones and external items always keep theirs.</p>
    <label className="field">Ticket link address<CommitInput id="c-tku" data-pf="ticketUrl" type="url" value={tu} aria-invalid={tu && !a ? true : undefined} placeholder="e.g. https://jira.example/browse/" autoComplete="off" onCommit={v => set(S => { S.ticketUrl = v.trim() })} /></label>
    <p className="hint">{J(a ? `Ticket keys open in a new tab. For example, ${ex} opens ${a + encodeURIComponent(ex)}` : tu ? [<span className="ferr">Only http:// and https:// addresses work.</span>, ' Ticket keys stay plain text until this is fixed'] : 'With an address, each ticket key becomes a link to the address plus the key. Leave it blank to keep keys as plain text', '. An item\'s custom ticket link always takes priority.')}</p>
    <PlanTeam />
    <OwnerOutSwitch S={S} />
    <ScoreSettings S={S} />
    <Rules S={S} />
    <h3>Map layout</h3>
    <label className="field" style={{ marginTop: 0 }}>Task box width<Select id="c-tw" data-pf="taskW" value={tw ? 'fixed' : 'fill'} onChange={v => set(S => { S.taskW = v === 'fixed' ? S.taskW || 140 : null })} options={[{ v: 'fill', l: 'Fill the step' }, { v: 'fixed', l: 'Fixed' }]} /></label>
    {tw ? <label className="field">Width in pixels<NumberField id="c-twpx" data-pf="taskWpx" min={TWMIN} max={TWMAX} step={10} value={String(tw)} onCommit={v => { const x = Math.round(+v); if (v !== '' && Number.isFinite(x)) set(S => { S.taskW = Math.min(TWMAX, Math.max(TWMIN, x)) }) }} /></label> : null}
    <p className="hint">{tw ? `Every task bar on the map is ${tw}px wide (${TWMIN} to ${TWMAX}), at the start of its step. Widen a step to make room for lines after its bars.` : 'Task bars on the map stretch to the width of their step.'}</p>
    <label className="field">Task box shows<Select id="c-tl" data-pf="taskLabel" value={kl ? 'key' : 'full'} onChange={v => set(S => { S.taskLabel = v === 'key' ? 'key' : 'full' })} options={[{ v: 'full', l: 'ID and name' }, { v: 'key', l: 'Ticket key only' }]} /></label>
    <p className="hint">{kl ? 'Task bars on the map show just their ticket key, or their ID when they have no key. The name is in the bar\'s tooltip and everywhere else.' : 'Task bars on the map show their ID and name.'}</p>
    <div className="field">Step widths</div><p className="hint">{`${n ? `${n} ${n === 1 ? 'step has its' : 'steps have their'} own width. ` : 'Every step uses the default width. '}Drag a step's right edge on the map to resize just that step, or ${keyKl('Shift drag')} to resize all of them.`}</p>
    <div className="btns"><button className="btn" data-act="st-reset" disabled={!n} onClick={() => set(S => { S.stepW = {} })}><Ico n="reset" />Reset step widths</button></div>
    <LiveSync />
    <PlanFiles S={S} />
    </EditOnly>
  </>;
}
