// Settings > People & teams (#102), shown only behind a sign-in. Everyone sees the lists; the controls each person
// may use follow the server's `can` answers (admins: everything; PMs: their own team; members: their own name).
// Three tabs (#428): People, a members table with a search, filters and grouping (PeopleList.tsx); Teams, a table of
// teams (Teams.tsx); and Activity, for admins and PMs: recent changes (#135) and, for an admin, who is listed (#212).
// Rows stay minimal; what changes them sits in dialogs from each row's ⋯ (#251).
import { useEffect, useState, type KeyboardEvent } from 'react';
import { ago, toast } from '../state/store';
import { people, setListSettings, teamHistory, teamSeq, type Change, type People as P, type Role } from '../state/team';
import { SetRow } from '../ui/controls';
import { Checkbox, NumberField } from '../ui/fields';
import { PeopleList } from './PeopleList';
import { TeamsTab } from './Teams';
import { Skeleton } from '../ui/parts';

/** An admin decides who People & teams lists (#212): people inactive for a while, and people in no mapped group. */
function Listed({ data }: { data: P }) {
  const s = data.settings;
  return <section className="pt-sec" id="pt-listed"><h4 className="pt-h">Who is listed</h4>
    <SetRow label="Hide inactive people" htmlFor="pt-inactive" help="People who haven't signed in for this many days are left out of the lists. They stay in History and come back when they sign in again.">
      <NumberField id="pt-inactive" min={0} max={3650} value={String(s.inactive_days)} onCommit={v => { const d = Math.round(Number(v)) || 0; if (d !== s.inactive_days) setListSettings({ inactive_days: d }).catch((e: Error) => toast(e.message)) }} />
      <span className="hint">days without a sign-in. 0 lists everyone.</span></SetRow>
    {s.groups ? <SetRow label="Mapped people only" htmlFor="pt-mapped" help="Only people on a team or in a mapped group are listed. Everyone can still sign in and use plans; the others just aren't listed for team tools.">
      <Checkbox id="pt-mapped" checked={s.mapped_only} onChange={v => { setListSettings({ mapped_only: v }).catch((e: Error) => toast(e.message)) }} /></SetRow> : null}
  </section>;
}

/** Recent changes: every team's for an admin (scope null), their own team's for a PM. Reloads when the lists change,
 * here or on someone else's screen. */
function Recent({ data, scope }: { data: P; scope: number | null }) {
  const seq = teamSeq.use(), [list, setList] = useState<Change[] | null>(null);
  useEffect(() => {
    let live = true;
    teamHistory(scope).then(r => { if (live) setList(r) }).catch((e: Error) => toast('Couldn\'t load recent changes: ' + e.message));
    return () => { live = false };
  }, [scope, seq, data]);
  return <section className="pt-sec" id="pt-recent"><h4 className="pt-h">{scope === null ? 'Recent changes, all teams' : 'Recent changes in your team'}</h4>
    {!list ? <Skeleton label="Loading" /> : list.length ? <ul className="pt-list pt-log" id="pt-log">{list.map(c => <li key={c.seq} className="pt-row"><span className="pt-say">{c.summary}</span><span className="pt-meta">{ago(c.at)}</span></li>)}</ul> : <p className="hint">No changes yet.</p>}
  </section>;
}

const YOU: Record<Role, string> = { admin: 'an admin', pm: 'the PM', member: 'a member' };
export const NO_TEAM = 'You are not on a team yet. Ask your PM to add you to a team.';
type Tab = 'people' | 'teams' | 'activity';

/** onDraft and warn: a typed but not yet added team name holds Settings once on closing (#211). */
export function PeopleTeams({ onDraft, warn }: { onDraft: (name: string) => void; warn: boolean }) {
  const data = people.use(), [tab, setTab] = useState<Tab>('people');
  if (!data) return <p className="muted">Loading people and teams…</p>;
  const { me, team } = data, admin = me.role === 'admin';
  // Activity: every team's changes for an admin, their own team's for a PM in one, nothing for anyone else.
  const scope = admin ? null : me.role === 'pm' && me.team_id !== null ? me.team_id : undefined;
  const tabs: [Tab, string][] = [['people', 'People'], ['teams', 'Teams'], ...scope === undefined ? [] : [['activity', 'Activity'] as [Tab, string]]];
  const cur = tabs.some(([k]) => k === tab) ? tab : 'people';
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = tabs.findIndex(([k]) => k === cur), next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]![0];
    setTab(next); document.getElementById('pt-tab-' + next)?.focus();
  };
  return <>
    <p className="hint" id="pt-you">{team ? `You are ${YOU[me.role]} in ${team.name}.` : admin ? 'You are an admin and not on a team.' : NO_TEAM}</p>
    <div className="seg tabs pt-tabs" role="tablist" aria-label="People & teams" onKeyDown={key}>
      {tabs.map(([k, l]) => <button key={k} role="tab" id={'pt-tab-' + k} aria-controls={'pt-p-' + k} aria-selected={cur === k} tabIndex={cur === k ? 0 : -1} onClick={() => setTab(k)}>{l}</button>)}
    </div>
    <div role="tabpanel" className="pt-panel" id={'pt-p-' + cur} aria-labelledby={'pt-tab-' + cur}>
      {cur === 'people' ? <PeopleList data={data} /> : cur === 'teams' ? <TeamsTab data={data} onDraft={onDraft} warn={warn} />
        : <>{scope !== undefined ? <Recent data={data} scope={scope} /> : null}{admin ? <Listed data={data} /> : null}</>}
    </div>
  </>;
}
