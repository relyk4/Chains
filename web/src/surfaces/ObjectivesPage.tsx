// The Objectives page (#357, #370): a team's objectives for one period at the team's level (a PI by default, or a
// sprint, quarter or year, decision 117), full width, with its predictability as a stat card and the confidence vote
// in a card of its own (beside the table on wide screens, under it on narrow ones). Reached from the sidebar while the
// Objectives and Calendar modules are on, or from the summary under a PI on the Team tab.
import { useEffect, useState, type ReactNode } from 'react';
import { today } from '../../../shared/dates';
import { LEVELS, type Level } from '../../../shared/objectives';
import { pl } from '../model/core';
import { currentPeriod, LEVEL_NAME, periodsFor, type Period } from '../model/periods';
import { api } from '../state/api';
import { getLevel, objPick, piErr, piSection, putLevel, retryObjectives, showObjectives, watchObjectives, type TeamLevel } from '../state/objectives';
import { openSettings } from '../state/route';
import { sprintTitle, type Sprints } from '../state/sprints';
import { toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { Empty, ErrorRetry, Skeleton } from '../ui/parts';
import { ObjectiveDialog, ObjectiveList, predPct, VotePanel } from './PiObjectives';
import { ChatButton, ChatPanel } from './Chat';
import { ToolPage } from './ToolPage';

/** The sidebar's Objectives button, under the Calendar's, while both modules are on. */
export function ObjectivesButton({ on: cur }: { on: boolean }) {
  const p = people.use();
  if (!moduleOn(p, 'objectives') || !moduleOn(p, 'calendar')) return null;
  return <Tip tip="Your team's objectives and confidence vote" side="right">
    <button className={'rli rail-cal' + (cur ? ' on' : '')} id="pio-btn" aria-current={cur ? 'page' : undefined} onClick={() => showObjectives()}>
      <Ico n="flag" /><span className="rln">Objectives</span></button></Tip>;
}

/** What the page needs of a team: its level and its PIs and sprints. */
interface TeamData { team: number; level: TeamLevel; cal: Sprints }

export function ObjectivesPage() {
  const p = people.use(), pick = objPick.use();
  // Only the teams you can see: an admin's are all of them, anyone else's their own.
  const teams = !p ? [] : p.me.role === 'admin' ? p.teams : p.teams.filter(t => t.id === p.me.team_id);
  const team = teams.find(t => t.id === pick.team)?.id ?? teams.find(t => t.id === p?.me.team_id)?.id ?? teams[0]?.id ?? null;
  // The team's level, PIs and sprints, or why they couldn't load; try bumps to ask again.
  const [got, setGot] = useState<{ team: number; data: TeamData | null; err: string }>({ team: -1, data: null, err: '' }), [tries, setTries] = useState(0);
  useEffect(() => {
    if (team === null) return;
    let live = true;
    Promise.all([getLevel(team), api<Sprints>('GET', '/api/sprints?team=' + team)]).then(([level, cal]) => { if (live) setGot({ team, data: { team, level, cal }, err: '' }) }, (e: Error) => {
      if (!live) return;
      setGot({ team, data: null, err: e.message }); toast.err('Couldn\'t load the team\'s periods: ' + e.message);
    });
    return () => { live = false };
  }, [team, tries]);
  const mine = got.team === team ? got : null, d = mine?.data ?? null, t = today();
  const level = d?.level.level ?? 'pi';
  const list: Period[] | null = d ? periodsFor(level, d.cal.pis, d.cal.sprints.map(s => ({ ...s, name: sprintTitle(s) })), t) : null;
  const period = list ? list.find(x => x.key === pick.period) ?? currentPeriod(list, t) : undefined;
  const setLevel = (v: Level) => {
    if (!d) return;
    putLevel(d.team, v).then(r => {
      if (got.team !== r.team_id) return;
      setGot({ team: r.team_id, data: { ...d, level: r }, err: '' }); objPick.set({ team: r.team_id, period: null });
      toast(`Objectives are now set per ${v === 'pi' ? 'PI' : v}. Objectives at other levels are kept.`);
    }, (e: Error) => toast.err('Couldn\'t change the level: ' + e.message));
  };
  return <ToolPage id="pio" className="pio-page" icon="flag" title="Objectives" titleId="pio-h" bodyClass="pio-content" wide end={<ChatButton module="objectives" room={team !== null && period ? `objectives:${team}:${period.key}` : null} />} bar={<div className="pio-picks">
      {teams.length > 1 && team !== null ? <Select id="pio-team" aria-label="Team" value={String(team)} options={teams.map(x => ({ v: String(x.id), l: x.name }))}
        onChange={v => objPick.set({ team: Number(v), period: null })} /> : null}
      {d?.level.can_edit ? <Tip tip="The time level this team sets its objectives at"><Select id="pio-level" data-tip={undefined} aria-label="Level" value={level}
        options={LEVELS.map(v => ({ v, l: `Per ${v === 'pi' ? 'PI' : v}` }))} onChange={v => setLevel(v as Level)} /></Tip> : null}
      {list?.length && period ? <Select id="pio-pi" aria-label={LEVEL_NAME[level]} value={period.key} options={list.map(x => ({ v: x.key, l: x.name }))}
        onChange={v => objPick.set({ team, period: v })} /> : null}
    </div>}>
      {team === null ? (p?.me.role === 'admin'
        ? <PioEmpty title="No teams yet" text="Objectives belong to a team. Add teams in Settings > People & teams."><button className="btn pri" id="pio-teams" onClick={() => openSettings('people')}><Ico n="users" />People &amp; teams</button></PioEmpty>
        : <PioEmpty title="You're not on a team yet" text="Objectives belong to a team. Ask an admin to add you to one." />)
        : mine?.err ? <ErrorRetry className="pio-empty" retryId="pio-retry" onRetry={() => { setGot({ team: -1, data: null, err: '' }); setTries(tries + 1) }}>{`Couldn't load the team's periods: ${mine.err}`}</ErrorRetry>
        : !d ? <Skeleton label="Loading objectives" />
        : !period ? <PioEmpty title={level === 'pi' ? 'No PIs yet' : 'No sprints yet'} text={`This team has no ${level === 'pi' ? 'PIs' : 'sprints'}. A PM or admin adds them on the Calendar's Team tab, with Edit sprints${d.level.can_edit ? ', or sets objectives per quarter or year instead' : ''}.`} />
        : <SetPage key={team + ' ' + period.key} team={team} period={period} />}
      <ChatPanel />
  </ToolPage>;
}

function PioEmpty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return <Empty className="pio-empty" id="pio-empty" title={title} level={2} action={children}>{text}</Empty>;
}

/** One period's set: the stat cards, the objectives and the vote, kept live. */
function SetPage({ team, period }: { team: number; period: Period }) {
  const sec = piSection.use(), err = piErr.use(), [open, setOpen] = useState<number | 'new' | null>(null);
  useEffect(() => watchObjectives(team, period.key), [team, period.key]);
  const s = sec?.team_id === team && sec.period === period.key ? sec : null;
  if (!s && err) return <ErrorRetry className="pio-empty" id="pio-err" retryId="pio-retry" onRetry={retryObjectives}>{`Couldn't load the objectives: ${err}`}</ErrorRetry>;
  if (!s) return <Skeleton label="Loading objectives" />;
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
          <div className="pio-head"><h3 id="pio-lh">{`Objectives · ${s.name}`}</h3><span className="grow"></span>{add}</div>
          <ObjectiveList s={s} onOpen={setOpen} />
        </section>
        <VotePanel s={s} />
      </div>
    </> : <PioEmpty title={`No objectives for ${s.name} yet`} text={s.can_edit ? 'Add the team\'s committed and stretch objectives for this period. The confidence vote opens with the first one.' : 'The team\'s PM adds the objectives for this period.'}>{add}</PioEmpty>}
    {open !== null && (open === 'new' || obj) ? <ObjectiveDialog key={open} s={s} o={obj ?? null} onClose={() => setOpen(null)} /> : null}
  </>;
}
