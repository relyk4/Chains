// The sidebar: brand, New plan and Import, plan search and list (or the archived list), the open plan's releases and
// the footer (account menu, Settings). Ported from index.html's rail, store.js renderPlans/connSet, views.js
// renderRailRels and wiring.js's rail and account handlers.
import { withKey } from '../state/shortcuts';
import { useState, type ReactNode } from 'react';
import { initials } from '../model/compute';
import { blank, live } from '../model/core';
import { openRel } from '../state/actions';
import { auth, type PlanMeta } from '../state/api';
import { useStore } from '../state/hooks';
import { K, LS } from '../state/prefs';
import { ago, newPlan, openPlan, restorePlan, setTheme, setView, switchDemo, toast, toggleArchived } from '../state/store';
import { Select } from '../ui/fields';
import { Count, IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Logo } from '../ui/Logo';
import { Pop } from '../ui/menus';
import { Conn, MeHint, NameInput, ThemeSeg } from './shared';
import { Tip } from '../ui/Tip';
import { leaveSettings, useSettingsRoute } from '../state/route';
import { moduleOn, people } from '../state/team';
import { NO_TEAM } from './People';
import { CalendarButton } from './Calendar';
import { showDecisions, useDecOn } from '../state/decisions';
import { showRaid, useRaidOn } from '../state/raid';
import { showReport, useRepOn } from '../state/report';
import { showRoadmap, useRmOn } from '../state/roadmap';
import { ChangePassword } from './Password';
import { PokerButton } from './Poker';
import { RetroButton } from './Retro';
import { StandupButton } from './Standup';
import { HealthButton } from './Health';
import { DashboardButton } from './Dashboard';
import { IdeasButton } from './Ideas';
import { ObjectivesButton } from './ObjectivesPage';
import { PortfolioButton } from './Portfolio';
import { InboxBell } from './Inbox';

/** The Calendar button, behind a sign-in only (#103) and while its module is on (#181). */
function CalendarEntry() {
  const calOn = moduleOn(people.use(), 'calendar'), cal = useStore(s => s.v.calendar), setOn = useSettingsRoute() !== null, on = cal && !setOn;
  return calOn ? <CalendarButton on={on} /> : null;
}
/** The open plan's Decision log (#330), under its releases, while the module is on. */
function DecisionsEntry() {
  const on = useDecOn(), cur = useStore(s => s.cur) !== null, decs = useStore(s => s.plan.S.decisions), n = live(decs).length, open = useStore(s => s.v.decisions), setOn = useSettingsRoute() !== null;
  return on && cur ? <div className="rail-dec"><Tip tip="What was decided in this plan, by whom and why" side="right">
    <button className={'rli rail-cal' + (open && !setOn ? ' on' : '')} id="dec-btn" aria-current={open && !setOn ? 'page' : undefined} onClick={() => { if (leaveSettings()) showDecisions() }}>
      <Ico n="scale" /><span className="rln">Decision log</span><span className="rlt">{n ? <Count n={n} label={n === 1 ? '1 decision' : `${n} decisions`} /> : null}</span></button></Tip></div> : null;
}
/** The open plan's Status report (#332), under Risks & issues, while the module is on. */
function ReportEntry() {
  const on = useRepOn(), cur = useStore(s => s.cur) !== null, open = useStore(s => s.v.report), setOn = useSettingsRoute() !== null;
  return on && cur ? <div className="rail-dec"><Tip tip="A one-page report of this plan to save, print or send" side="right">
    <button className={'rli rail-cal' + (open && !setOn ? ' on' : '')} id="rpt-btn" aria-current={open && !setOn ? 'page' : undefined} onClick={() => { if (leaveSettings()) showReport() }}>
      <Ico n="list-checks" /><span className="rln">Status report</span></button></Tip></div> : null;
}
/** The open plan's Risks & issues log (#328), under the Decision log, while the module is on; the count is its open entries. */
function RaidEntry() {
  const on = useRaidOn(), cur = useStore(s => s.cur) !== null, n = live(useStore(s => s.plan.S.raid)).filter(r => r.status === 'open').length, open = useStore(s => s.v.raid), setOn = useSettingsRoute() !== null;
  return on && cur ? <div className="rail-dec"><Tip tip="This plan's risks, assumptions, issues and dependencies" side="right">
    <button className={'rli rail-cal' + (open && !setOn ? ' on' : '')} id="raid-btn" aria-current={open && !setOn ? 'page' : undefined} onClick={() => { if (leaveSettings()) showRaid() }}>
      <Ico n="alert" /><span className="rln">Risks &amp; issues</span><span className="rlt">{n ? <Count n={n} label={`${n} open`} /> : null}</span></button></Tip></div> : null;
}
/** The open plan's High-level roadmap (#397), under the Status report, while the module is on. */
function RoadmapEntry() {
  const on = useRmOn(), cur = useStore(s => s.cur) !== null, open = useStore(s => s.v.roadmap), setOn = useSettingsRoute() !== null;
  return on && cur ? <div className="rail-dec"><Tip tip="A simple, time-based picture of this plan for stakeholders" side="right">
    <button className={'rli rail-cal' + (open && !setOn ? ' on' : '')} id="rm-btn" aria-current={open && !setOn ? 'page' : undefined} onClick={() => { if (leaveSettings()) showRoadmap() }}>
      <Ico n="gantt" /><span className="rln">High-level roadmap</span></button></Tip></div> : null;
}
/** The Scrum poker button, under the Calendar's: behind a sign-in only and while its module is on (#157). */
function PokerEntry() {
  const pkOn = moduleOn(people.use(), 'poker'), pk = useStore(s => s.v.poker), setOn = useSettingsRoute() !== null, on = pk && !setOn;
  return pkOn ? <PokerButton on={on} /> : null;
}
/** The Retrospectives button, under Scrum poker's: behind a sign-in only and while its module is on (#329). */
function RetroEntry() {
  const rtOn = moduleOn(people.use(), 'retros'), rt = useStore(s => s.v.retro), setOn = useSettingsRoute() !== null;
  return rtOn ? <RetroButton on={rt && !setOn} /> : null;
}
/** The Standup button, under Retrospectives': behind a sign-in only and while its module is on (#386). */
function StandupEntry() {
  const on = moduleOn(people.use(), 'standup'), shown = useStore(s => s.v.tool === 'standup'), setOn = useSettingsRoute() !== null;
  return on ? <StandupButton on={shown && !setOn} /> : null;
}
/** The Health check button, under Standup's: behind a sign-in only and while its module is on (#405). */
function HealthEntry() {
  const on = moduleOn(people.use(), 'health'), shown = useStore(s => s.v.tool === 'health'), setOn = useSettingsRoute() !== null;
  return on ? <HealthButton on={shown && !setOn} /> : null;
}
/** The Ideas button, under Health check's: behind a sign-in only and while its module is on (#390). */
function IdeasEntry() {
  const on = moduleOn(people.use(), 'ideas'), shown = useStore(s => s.v.tool === 'ideas'), setOn = useSettingsRoute() !== null;
  return on ? <IdeasButton on={shown && !setOn} /> : null;
}

/** The Dashboard button, under Ideas: behind a sign-in only (#410). */
function DashboardEntry() {
  const on = people.use() !== null, shown = useStore(s => s.v.tool === 'dashboard'), setOn = useSettingsRoute() !== null;
  return on ? <DashboardButton on={shown && !setOn} /> : null;
}

/** A sidebar list row (plans, releases): one anatomy, one CSS rule (.rli). */
function RailRow({ on, dot, name, trail, extra, tip, ...rest }: { on?: boolean; dot?: string; name: string; trail?: string; extra?: ReactNode; tip?: string } & Record<string, unknown>) {
  return <Tip tip={tip} side="right"><div className={'rli' + (on ? ' on' : '')} {...rest}><span className={dot || ''}></span><span className="rln">{name}</span><span className="rlt">{trail}</span>{extra}</div></Tip>;
}
function RailButton({ on, dot, name, trail, tip, ...rest }: { on?: boolean; dot?: string; name: string; trail?: string; tip?: string } & Record<string, unknown>) {
  return <Tip tip={tip} side="right"><button className={'rli' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} {...rest}><span className={dot || ''}></span><span className="rln">{name}</span><span className="rlt">{trail}</span></button></Tip>;
}
/** A <details> whose open state is a per-browser preference. */
function RailSec({ id, ls, summary, children }: { id: string; ls: string; summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(LS.get(ls) !== '0');
  return <details className="rsec" id={id} data-ls={ls} open={open} onToggle={e => { const o = (e.currentTarget).open; if (o !== open) { setOpen(o); LS.set(ls, o ? '1' : '0') } }}>
    <summary><Ico n="chev-right" c="cv" />{summary}</summary>{children}
  </details>;
}

/** Behind a sign-in, someone on no team is told who can add them (#102). Admins manage teams themselves. */
function NoTeam() {
  const me = people.use()?.me;
  return me && me.team_id === null && me.role !== 'admin' ? <p className="pe rail-noteam" id="no-team"><Ico n="info" />{NO_TEAM}</p> : null;
}

function Plans() {
  const plans = useStore(s => s.plans), arch = useStore(s => s.archList), showArch = useStore(s => s.showArch), cur = useStore(s => s.cur), calOn = useStore(s => s.v.calendar || s.v.poker || s.v.retro || s.v.pio || s.v.tool !== null || s.v.portfolio);
  const myTeam = people.use()?.me.team_id ?? null, setOn = useSettingsRoute() !== null;
  const [q, setQ] = useState('');
  const qv = q.trim().toLowerCase(), all = showArch ? arch : plans, list = all.filter(p => !qv || String(p.name).toLowerCase().includes(qv));
  // Behind a sign-in, the plans of your own team come first, under their own heading (#102).
  const mine = myTeam === null || showArch ? [] : list.filter(p => p.team === myTeam), rest = mine.length ? list.filter(p => p.team !== myTeam) : list;
  const pick = (id: string) => { if (!leaveSettings()) return; if (!cur || id !== cur.id) void openPlan(id); else setView({ railOpen: false, calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, portfolio: false }) };
  const archL = showArch ? 'Back to plans' : 'Show archived plans';
  const row = (p: PlanMeta) => <RailRow key={p.id} on={!!cur && p.id === cur.id && !calOn && !setOn} data-plan={p.id} role="button" tabIndex={0} tip={p.name} dot="pdot" name={p.name || 'Untitled plan'} trail={ago(p.updated)}
    onClick={() => pick(p.id)} onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(p.id) } }}
    extra={showArch ? <button className="btn sm pa" data-unarch={p.id} onClick={e => { e.stopPropagation(); void restorePlan(p.id) }}><Ico n="undo" />Restore</button> : null} />;
  return <>
    <label className="rqw"><Ico n="search" /><input id="plan-q" className="rq" type="search" placeholder="Search plans" aria-label="Search plans" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} /></label>
    <div className="rsh"><RailSec id="rail-plans" ls={K.plansRail} summary={<><span id="plans-h">{showArch ? 'Archived plans' : 'Plans'}</span><span id="plans-n">{all.length}</span></>}>
      <div id="plans" className="plans" role="group" aria-label="Plan list">
        {mine.length ? <><p className="rgh" id="plans-mine">My team's plans</p>{mine.map(row)}{rest.length ? <p className="rgh">Other plans</p> : null}</> : null}
        {list.length ? rest.map(row)
          : <p className="pe">{showArch ? 'No archived plans.' : qv ? 'No plans match.' : 'No plans yet.'}</p>}
      </div>
    </RailSec><IconButton icon="archive" className="sm rarch" id="show-arch" aria-pressed={showArch} label={archL} onClick={toggleArchived} /></div>
  </>;
}

function Releases() {
  const { C } = useStore(s => s.plan), view = useStore(s => s.v.view), relPage = useStore(s => s.v.relPage);
  const setOn = useSettingsRoute() !== null, on = (id: string | null) => !setOn && view === 'rel' && relPage === id;
  return <RailSec id="rail-rel" ls={K.relRail} summary={<><span>Releases</span><span id="rail-rel-n">{C.rel.length}</span></>}>
    <div className="rail-rel-l" id="rail-rel-l" aria-label="Releases in this plan" role="group">
      <RailButton on={on(null)} data-rp="" name="All releases" onClick={() => { if (leaveSettings()) openRel(null) }} />
      {C.rel.map(x => <RailButton key={x.r.id} on={on(x.r.id)} data-rp={x.r.id} tip={x.r.name + (x.od ? ', overdue' : x.rk ? ', at risk' : '')} dot={`rail-rel-d ${x.r.status}${x.od || x.rk ? ' bad' : ''}`} name={x.r.name || 'Untitled release'} trail={`${x.done}/${x.ts.length}`} onClick={() => { if (leaveSettings()) openRel(x.r.id) }} />)}
    </div>
  </RailSec>;
}

/** Built-in sign-in's Sign out (#395): end the session, then the page reloads to the sign-in form. */
const signOut = () => { auth.logout().then(() => location.reload(), (e: Error) => toast('Couldn\'t sign out: ' + e.message)) };

/** The account button: initials and name, or a person icon and "Add your name" (with a nudge dot) while none is set. */
function Account({ openSettings }: { openSettings: () => void }) {
  const me = useStore(s => s.me), si = useStore(s => s.signin) !== null, theme = useStore(s => s.theme), out = useStore(s => s.signOut), local = useStore(s => s.localVia === 'local'), [open, setOpen] = useState(false), [pwd, setPwd] = useState(false);
  const n = me.trim(), ini = initials(n), tip = n ? (si ? `Signed in as ${n}. Change your theme or connection` : `${n}. Change your name, theme or connection`) : 'Add your name and choose a theme';
  return <><Pop id="acct" className="menu acct" label="Your name and theme" open={open} onOpenChange={setOpen}
    trigger={<Tip tip={tip}><button className={'rail-me' + (n ? '' : ' nudge')} id="acct-btn" aria-haspopup="true"><span className="avi" id="avi" aria-hidden="true">{ini || <Ico n="user" />}</span><span className="rail-mn" id="me-n">{n || 'Add your name'}</span><span className="vh">{n ? (si ? ', signed in. Change your theme or connection' : '. Change your name, theme or connection') : ' and choose a theme'}</span><Ico n="chev-up" c="cv" /></button></Tip>}>
    <label className="field">Your name<NameInput id="me" placeholder="Shown next to your changes in History" /></label>
    <MeHint id="me-h" />
    <p className="fh" id="thm-l">Theme</p>
    <ThemeSeg labelledBy="thm-l" theme={theme} onPick={setTheme} />
    <hr /><Conn id="conn" />
    <button className="btn sm acct-all" id="acct-set" onClick={() => { setOpen(false); openSettings() }}><Ico n="settings" />All settings</button>
    {local ? <button className="btn sm quiet acct-all" id="acct-pwd" onClick={() => { setOpen(false); setPwd(true) }}><Ico n="lock" />Change password</button> : null}
    {local ? <button className="btn sm quiet acct-out" id="acct-out" onClick={signOut}><Ico n="log-out" />Sign out</button>
      : out && <a className="btn sm quiet acct-out" id="acct-out" href={out}><Ico n="log-out" />Sign out</a>}
  </Pop><ChangePassword open={pwd} onClose={() => setPwd(false)} /></>;
}

/** The gear: goes to the Settings page, and shows it is the page you are on. */
function SettingsEntry({ openSettings }: { openSettings: () => void }) {
  const on = useSettingsRoute() !== null;
  return <IconButton icon="settings" className={'sm' + (on ? ' on' : '')} id="app-set" aria-current={on ? 'page' : undefined} label="Settings" tip={withKey('Settings for you, this browser and the server', 'settings')} onClick={openSettings} />;
}

const ROLE: Record<string, string> = { admin: 'admin', pm: 'PM', member: 'member' };
/** Demo sign-in (--demo-users): who you are acting as, switchable between the sample people. */
function DemoSwitch() {
  const demo = useStore(s => s.demo);
  if (!demo) return null;
  const opts = demo.people.map(p => ({ v: p.id, l: `${p.name} (${ROLE[p.role] ?? p.role}${p.team ? '' : ', no team'})` }));
  return <label className="field rail-demo">Signed in as<Select id="demo-as" value={demo.id} options={opts} onChange={switchDemo} /></label>;
}

export function Rail({ openSettings, openImport }: { openSettings: () => void; openImport: () => void }) {
  return <nav className="rail" id="rail" aria-label="Plans, releases and tools">
    <div className="brand"><Logo /><h1>Relyk Chains</h1><InboxBell /></div>
    <div className="rail-acts">
      <button className="btn pri" id="new-plan" onClick={async () => { if (!leaveSettings()) return; await newPlan(blank(), 'Untitled plan'); const t = document.getElementById('ttl') as HTMLInputElement | null; t?.focus(); t?.select() }}><Ico n="plus" />New plan</button>
      <Tip tip="Import a CSV, Excel or plan file"><button className="btn" id="imp-file" onClick={() => { if (!leaveSettings()) return; setView({ railOpen: false }); openImport() }}><Ico n="upload" />Import</button></Tip>
    </div>
    <Plans />
    <Releases />
    <DecisionsEntry />
    <RaidEntry />
    <ReportEntry />
    <RoadmapEntry />
    {/* Rail footer: you and this app, not the open plan (decision 34). Pinned to the bottom of the rail. */}
    <NoTeam />
    {/* The Calendar, Objectives, Scrum poker and Retrospectives buttons leave Settings, even when that is what Settings was opened from. */}
    <div className="rail-ft" onClickCapture={e => { if ((e.target as Element).closest('#cal-btn, #pio-btn, #pf-btn, #pk-btn, #rt-btn') && !leaveSettings()) { e.stopPropagation(); e.preventDefault() } }}>
      <DemoSwitch />
      <PortfolioButton />
      <CalendarEntry />
      <ObjectivesButton />
      <PokerEntry />
      <RetroEntry />
      <StandupEntry />
      <HealthEntry />
      <IdeasEntry />
      <DashboardEntry />
      <Account openSettings={openSettings} />
      <SettingsEntry openSettings={openSettings} />
    </div>
  </nav>;
}
