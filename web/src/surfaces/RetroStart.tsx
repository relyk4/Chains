// Start a retro (#329, #492): the dialog the lobby's Add board tiles open (#394), preset to the tile's team. Who can
// see it lists your team (an admin: every team) and Anyone signed in; with the Calendar on, the picked team's sprints.
import { useEffect, useState, type FormEvent } from 'react';
import { monDay, today } from '../../../shared/dates';
import { api } from '../state/api';
import { deleteTemplate, newRetro, retroTemplates, type Template } from '../state/retro';
import { sprintTitle, type Sprints } from '../state/sprints';
import { toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';

const defaultName = () => `Retro, ${monDay(today())}`;

/** The dialog, open while `team` is set: a team id, or 'none' for a board anyone signed in can see. */
export function StartDialog({ team, onClose }: { team: number | 'none' | null; onClose: () => void }) {
  return <DialogShell open={team !== null} onClose={onClose} className="ooo-dlg" id="rt-start" labelledBy="rt-start-h" describedBy="rt-start-p" dismiss="backdrop">
    {team !== null ? <StartForm team0={team} onClose={onClose} /> : null}
  </DialogShell>;
}

/** The retro's team (or anyone), sprint (or name) and template. */
function StartForm({ team0, onClose }: { team0: number | 'none'; onClose: () => void }) {
  const p = people.use(), calOn = moduleOn(p, 'calendar');
  const teams = p?.me.role === 'admin' ? p.teams : p?.team ? [p.team] : [];
  const [who, setWho] = useState(String(team0)), team = who === 'none' ? null : Number(who);
  const [sp, setSp] = useState<Sprints | null>(null);
  useEffect(() => {
    if (!calOn || team === null) return;
    let live = true;
    api<Sprints>('GET', '/api/sprints?team=' + team).then(r => { if (live) setSp(r) }, (e: Error) => toast.err('Couldn\'t load the sprints: ' + e.message));
    return () => { live = false };
  }, [calOn, team]);
  // Newest first: the sprint just ended is the one a retro is usually for.
  const sprints = calOn && team !== null && sp?.team_id === team ? [...sp.sprints].reverse() : [];
  const [tpls, setTpls] = useState<Template[]>([]), [tpl, setTpl] = useState('default'), [tplN, setTplN] = useState(0);
  useEffect(() => {
    let live = true;
    retroTemplates().then(r => { if (live) setTpls(r) }, (e: Error) => toast.err('Couldn\'t load the retro templates: ' + e.message));
    return () => { live = false };
  }, [tplN]);
  const picked = tpls.find(x => x.id === tpl);
  const [name, setName] = useState(''), [sprint, setSprint] = useState('name'), [busy, setBusy] = useState(false);
  const pickWho = (v: string) => { setWho(v); setSprint('name') };
  const create = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const template = picked && tpl !== 'default' ? { template: tpl } : {};
    newRetro(sprint !== 'name' ? { sprint_id: Number(sprint), ...template } : { name: name.trim() || defaultName(), team_id: team, ...template })
      .then(() => { toast('Retro started. Copy the link to bring people in.'); onClose() }, (x: Error) => { toast.err('Couldn\'t start the retro: ' + x.message); setBusy(false) });
  };
  return <>
    <h2 id="rt-start-h">Start a retro</h2>
    <p id="rt-start-p">Pick who it's for and the sprint it looks back on, or give it a name.</p>
    <form onSubmit={create}>
    {/* A team's retro is for whoever can see the team; one for anyone signed in has no team. */}
    {teams.length ? <label className="field">Who can see it<Select id="rt-team" value={who} onChange={pickWho} aria-describedby="rt-team-hint"
      options={[...teams.map(t => ({ v: String(t.id), l: t.name })), { v: 'none', l: 'Anyone signed in' }]} /></label> : null}
    <p className="hint" id="rt-team-hint">{team === null ? 'Anyone signed in can join from its invite link.'
      : `Its invite link works only for ${teams.find(t => t.id === team)?.name ?? 'the team'} and admins. To invite someone else, pick Anyone signed in.`}</p>
    {sprints.length ? <label className="field">Sprint<Select id="rt-sprint" value={sprint} onChange={setSprint}
      options={[{ v: 'name', l: 'No sprint: name it' }, ...sprints.map(s => ({ v: String(s.id), l: sprintTitle(s) }))]} /></label> : null}
    {sprint !== 'name' ? null : <label className="field">Name<input id="rt-name" maxLength={120} placeholder={defaultName()} value={name} onChange={e => setName(e.target.value)} /></label>}
    {tpls.length ? <label className="field">Template<Select id="rt-tpl" value={picked ? tpl : 'default'} onChange={setTpl}
      options={tpls.map(x => ({ v: x.id, l: x.builtin ? x.name : `${x.name} (${x.team ?? 'Anyone'})` }))} /></label> : null}
    {picked?.can_delete ? <div className="btns"><button type="button" className="btn sm" id="rt-tpl-del"
      onClick={() => { void deleteTemplate(picked).then(ok => { if (ok) { setTpl('default'); setTplN(n => n + 1) } }) }}><Ico n="trash" />{`Delete the template ${picked.name}`}</button></div> : null}
    <div className="btns"><span className="grow"></span>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button className="btn pri" id="rt-go" type="submit" disabled={busy}><Ico n="plus" />Start retro</button>
    </div>
  </form></>;
}
