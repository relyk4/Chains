// Settings > Audit log (#420, decision 150), admins only: who changed a module, an integration, someone's role or team,
// a team, or a plan's access or team, and when, newest first, a page at a time. The server keeps the newest entries.
import { useEffect, useState } from 'react';
import { api } from '../state/api';
import { ago, toast } from '../state/store';
import { Empty, Skeleton } from '../ui/parts';

interface Entry { id: number; at: number; who: string; action: string; target: string; plan?: { id: string; name: string | null }; before: string; after: string }
interface Page { entries: Entry[]; total: number; offset: number; limit: number }

const WHAT: Record<string, string> = {
  module: 'Module', module_option: 'Module option', integration: 'Integration', role: 'Role', person_team: 'Team of a person',
  team_add: 'Team added', team_rename: 'Team renamed', team_map: 'Team sign-in groups', team_delete: 'Team deleted',
  plan_access: 'Plan access', plan_team: 'Plan team', plan_delete: 'Plan deleted',
  team_restore: 'People and teams restored', list_settings: 'People list settings', plan_owner: 'Plan owner',
  scenario_apply: 'Scenario applied', scenario_discard: 'Scenario discarded', person_add: 'Person added', password: 'Password', setup: 'First admin set up', module_access: 'Who may use a module',
};
const PAGE = 50;

export function AuditLog() {
  const [list, setList] = useState<Entry[] | null>(null), [total, setTotal] = useState(0), [busy, setBusy] = useState(false);
  const load = async (offset: number) => {
    setBusy(true);
    try {
      const p = await api<Page>('GET', `/api/audit?limit=${PAGE}&offset=${offset}`);
      setList(l => offset && l ? [...l, ...p.entries] : p.entries); setTotal(p.total);
    } catch (e) { toast('Couldn\'t load the audit log: ' + (e as Error).message); setList(l => l ?? []) } finally { setBusy(false) }
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch on mount
  useEffect(() => { void load(0) }, []);
  if (!list) return <Skeleton label="Loading the audit log" />;
  if (!list.length) return <Empty id="aud-none" icon="history">Nothing recorded yet.</Empty>;
  return <>
    <table className="aud-t" id="aud-t">
      <thead><tr><th>When</th><th>Who</th><th>What</th><th>Change</th></tr></thead>
      <tbody>{list.map(e => <tr key={e.id} data-aud={e.action}>
        <td data-tip={new Date(e.at * 1000).toLocaleString()}>{ago(e.at)}</td>
        <td>{e.who || 'Unknown'}</td>
        <td>{`${WHAT[e.action] ?? e.action}: ${e.plan?.name ?? e.target}`}</td>
        <td>{e.before && e.after ? `${e.before} → ${e.after}` : e.after || e.before}</td>
      </tr>)}</tbody>
    </table>
    {list.length < total ? <div className="btns"><button className="btn sm" id="aud-more" disabled={busy} onClick={() => void load(list.length)}>{`Show more (${total - list.length} older)`}</button></div> : null}
  </>;
}
