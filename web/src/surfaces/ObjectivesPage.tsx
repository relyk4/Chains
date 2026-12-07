// The PI objectives page (#357): a team's objectives for one PI, full width, with its predictability as a stat card and
// the confidence vote in a card of its own (beside the table on wide screens, under it on narrow ones). Reached from the
// sidebar while the PI objectives and Calendar modules are on, or from the summary under a PI on the Team tab.
import { useEffect, useState, type ReactNode } from 'react';
import { today } from '../../../shared/dates';
import { pl } from '../model/core';
import { api } from '../state/api';
import { useStore } from '../state/hooks';
import { objPick, piSection, showObjectives, watchObjectives } from '../state/objectives';
import { leaveSettings, useSettingsRoute } from '../state/route';
import type { Pi, Sprints } from '../state/sprints';
import { toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { AppBarStart } from './Main';
import { ObjectiveDialog, ObjectiveList, predPct, VotePanel } from './PiObjectives';
import { SearchBox } from './Search';

/** The sidebar's PI objectives button, under the Calendar's, while both modules are on. */
export function ObjectivesButton() {
  const p = people.use(), setOn = useSettingsRoute() !== null, cur = useStore(s => s.v.pio) && !setOn;
  if (!moduleOn(p, 'objectives') || !moduleOn(p, 'calendar')) return null;
  return <Tip tip="Your team's PI objectives and confidence vote" side="right">
    <button className={'rli rail-cal' + (cur ? ' on' : '')} id="pio-btn" aria-current={cur ? 'page' : undefined} onClick={() => { if (leaveSettings()) showObjectives() }}>
      <Ico n="flag" /><span className="rln">PI objectives</span></button></Tip>;
}

/** The PI today falls in, else the next, else the last. */
function currentPi(list: readonly Pi[]): Pi | undefined {
  const t = today();
  return list.find(x => x.start !== null && x.end !== null && x.start <= t && t <= x.end) ?? list.find(x => x.start !== null && x.start > t) ?? list[list.length - 1];
}

export function ObjectivesPage() {
  const p = people.use(), pick = objPick.use();
  // Only the teams you can see: an admin's are all of them, anyone else's their own.
  const teams = !p ? [] : p.me.role === 'admin' ? p.teams : p.teams.filter(t => t.id === p.me.team_id);
  const team = teams.find(t => t.id === pick.team)?.id ?? teams.find(t => t.id === p?.me.team_id)?.id ?? teams[0]?.id ?? null;
  const [pis, setPis] = useState<{ team: number; list: Pi[] } | null>(null);
  useEffect(() => {
    if (team === null) return;
    let live = true;
    api<Sprints>('GET', '/api/sprints?team=' + team).then(r => { if (live) setPis({ team, list: r.pis }) }, (e: Error) => toast('Couldn\'t load the PIs: ' + e.message));
    return () => { live = false };
  }, [team]);
  const list = pis?.team === team ? pis.list : null, pi = list ? list.find(x => x.id === pick.pi) ?? currentPi(list) : undefined;
  return <main className="main pio-page" id="pio">
    <header className="appbar">
      <AppBarStart />
      <h2 className="cal-ttl" id="pio-h"><Ico n="flag" />PI objectives</h2>
      {teams.length > 1 && team !== null ? <Select id="pio-team" aria-label="Team" value={String(team)} options={teams.map(t => ({ v: String(t.id), l: t.name }))}
        onChange={v => objPick.set({ team: Number(v), pi: null })} /> : null}
      {list?.length && pi ? <Select id="pio-pi" aria-label="PI" value={String(pi.id)} options={list.map(x => ({ v: String(x.id), l: x.name }))}
        onChange={v => objPick.set({ team, pi: Number(v) })} /> : null}
      <span className="grow"></span>
      <SearchBox />
    </header>
    <div className="content pio-content">
      {team === null ? <Empty title="You're not on a team yet" text="PI objectives belong to a team. Ask an admin to add you to one." />
        : !list ? <div className="pk-wait" aria-busy="true" />
        : !pi ? <Empty title="No PIs yet" text="This team has no PIs. A PM or admin adds them on the Calendar's Team tab, with Edit sprints." />
        : <PiPage key={pi.id} pi={pi} />}
    </div>
  </main>;
}

function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return <section className="pk-hero pio-empty" id="pio-empty" aria-labelledby="pio-eh"><h1 id="pio-eh">{title}</h1><p>{text}</p>{children}</section>;
}

/** One PI: the stat cards, the objectives and the vote, kept live. */
function PiPage({ pi }: { pi: Pi }) {
  const sec = piSection.use(), [open, setOpen] = useState<number | 'new' | null>(null);
  useEffect(() => watchObjectives(pi.id), [pi.id]);
  const s = sec?.pi_id === pi.id ? sec : null;
  if (!s) return <div className="pk-wait" aria-busy="true" />;
  const obj = typeof open === 'number' ? s.objectives.find(o => o.id === open) : undefined, v = s.vote;
  const add = s.can_edit ? <button className="btn pri" id="pio-add" onClick={() => setOpen('new')}><Ico n="plus" />Add objective</button> : null;
  return <>
    {s.objectives.length ? <>
      <div className="kpis pio-kpis">
        <div className="kpi" id="pio-pred"><b>{predPct(s)}</b><span>{`Predictability${s.objectives.some(o => o.actual_bv === null) ? ' so far' : ''} · ${s.predictability.actual} of ${s.predictability.planned} BV`}</span></div>
        <div className="kpi" id="pio-n"><b>{s.objectives.length}</b><span>{s.objectives.length === 1 ? 'objective' : 'objectives'}</span></div>
        <div className="kpi" id="pio-conf"><b>{v.average ?? '–'}</b><span>{v.count ? `Confidence from ${pl(v.count, 'vote')}` : 'Confidence · no votes yet'}</span></div>
      </div>
      <div className="pio-body">
        <section className="pio-card" aria-labelledby="pio-lh">
          <div className="pio-head"><h3 id="pio-lh">{`Objectives · ${pi.name}`}</h3><span className="grow"></span>{add}</div>
          <ObjectiveList s={s} onOpen={setOpen} />
        </section>
        <VotePanel s={s} />
      </div>
    </> : <Empty title={`No objectives for ${pi.name} yet`} text={s.can_edit ? 'Add the team\'s committed and stretch objectives for this PI, then open the confidence vote.' : 'The team\'s PM adds the objectives for this PI.'}>{add}</Empty>}
    {open !== null && (open === 'new' || obj) ? <ObjectiveDialog key={open} pi={pi.id} s={s} o={obj ?? null} onClose={() => setOpen(null)} /> : null}
  </>;
}
