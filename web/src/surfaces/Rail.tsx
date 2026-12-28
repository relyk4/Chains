// The sidebar: brand, New plan and Import, plan search and list (or the archived list), the open plan's releases and
// the footer (account menu, Settings). Ported from index.html's rail, store.js renderPlans/connSet, views.js
// renderRailRels and wiring.js's rail and account handlers.
import { withKey } from '../state/shortcuts';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { initials } from '../model/compute';
import { blank, live } from '../model/core';
import { openRel } from '../state/actions';
import type { PlanMeta } from '../state/api';
import { useStore } from '../state/hooks';
import { signOut, switchDemo } from '../state/signin';
import { K, LS } from '../state/prefs';
import { ago, newPlan, openPlan, restorePlan, setTheme, setView, toggleArchived } from '../state/store';
import { planDelAsk } from './DeletePlan';
import { Select } from '../ui/fields';
import { Count, IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Logo } from '../ui/Logo';
import { Skeleton } from '../ui/parts';
import { Pop } from '../ui/menus';
import { Conn, MeHint, NameInput, ThemeSeg } from './shared';
import { Tip } from '../ui/Tip';
import { leaveSettings, useSettingsRoute } from '../state/route';
import { usePage, type Page } from '../state/page';
import { moduleOn, people } from '../state/team';
import { mayDelete } from '../model/mayDelete';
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
import { NewsButton } from './News';
import { InboxBell } from './Inbox';

/** A page of the open plan (Decision log, Risks & issues, Status report, High-level roadmap), under its releases. */
function PageRow({ id, on, tip, icon, name, trail, go }: { id: string; on: boolean; tip: string; icon: string; name: string; trail?: ReactNode; go: () => void }) {
  return <Tip tip={tip} side="right"><button className={'rli rail-cal' + (on ? ' on' : '')} id={id} aria-current={on ? 'page' : undefined} onClick={() => { if (leaveSettings()) go() }}>
    <Ico n={icon} /><span className="rln">{name}</span><span className="rlt">{trail}</span></button></Tip>;
}

/** The open plan's own pages, each while its module is on (#330, #328, #332, #397). */
function PlanPages({ page }: { page: Page }) {
  const decOn = useDecOn(), raidOn = useRaidOn(), repOn = useRepOn(), rmOn = useRmOn(), cur = useStore(s => s.cur) !== null;
  // The counts themselves: an entry is edited in place, so its list is the same one before and after (#638).
  const nd = useStore(s => live(s.plan.S.decisions).length), nr = useStore(s => live(s.plan.S.raid).filter(r => r.status === 'open').length);
  if (!cur || !(decOn || raidOn || repOn || rmOn)) return null;
  return <RailSec id="rail-pages" ls={K.pagesRail} summary={<span>This plan</span>}>
    <div className="rail-grp" role="group" aria-label="This plan's pages">
      {decOn ? <PageRow id="dec-btn" on={page === 'decisions'} tip="What was decided in this plan, by whom and why" icon="scale" name="Decision log" go={showDecisions}
        trail={nd ? <Count n={nd} label={nd === 1 ? '1 decision' : `${nd} decisions`} /> : null} /> : null}
      {raidOn ? <PageRow id="raid-btn" on={page === 'raid'} tip="This plan's risks, assumptions, issues and dependencies" icon="alert" name="Risks & issues" go={showRaid}
        trail={nr ? <Count n={nr} label={`${nr} open`} /> : null} /> : null}
      {repOn ? <PageRow id="rpt-btn" on={page === 'report'} tip="A one-page report of this plan to save, print or send" icon="list-checks" name="Status report" go={showReport} /> : null}
      {rmOn ? <PageRow id="rm-btn" on={page === 'roadmap'} tip="A simple, time-based picture of this plan for stakeholders" icon="gantt" name="High-level roadmap" go={showRoadmap} /> : null}
    </div>
  </RailSec>;
}

/** Cross-plan and team tools, behind a sign-in and each while its module is on. The buttons leave Settings first. */
function Team({ page }: { page: Page }) {
  const p = people.use();
  if (!p) return <div className="rail-grp"><PortfolioButton on={page === 'portfolio'} /></div>;
  const on = (m: string) => moduleOn(p, m);
  return <RailSec id="rail-team" ls={K.teamRail} summary={<span>Team</span>}>
    <div className="rail-grp" role="group" aria-label="Team tools" onClickCapture={e => { if ((e.target as Element).closest('#cal-btn, #pio-btn, #pk-btn, #rt-btn, #su-btn, #hc-btn, #id-btn, #db-btn') && !leaveSettings()) { e.stopPropagation(); e.preventDefault() } }}>
      <PortfolioButton on={page === 'portfolio'} />
      {on('calendar') ? <CalendarButton on={page === 'calendar'} /> : null}
      <ObjectivesButton on={page === 'pio'} />
      {on('poker') ? <PokerButton on={page === 'poker'} /> : null}
      {on('retros') ? <RetroButton on={page === 'retro'} /> : null}
      {on('standup') ? <StandupButton on={page === 'standup'} /> : null}
      {on('ideas') ? <IdeasButton on={page === 'ideas'} /> : null}
      <DashboardButton on={page === 'dashboard'} />
      {on('health') ? <HealthButton on={page === 'health'} /> : null}
    </div>
  </RailSec>;
}

/** A sidebar list row (plans, releases): one anatomy, one CSS rule (.rli). */
/** on: the page shown. cur: the open plan while one of its own pages (Releases) is shown, drawn quieter (#535). */
function RailRow({ on, cur, dot, name, trail, extra, tip, ...rest }: { on?: boolean; cur?: boolean; dot?: string; name: string; trail?: string; extra?: ReactNode; tip?: string } & Record<string, unknown>) {
  return <Tip tip={tip} side="right"><div className={'rli' + (on ? ' on' : cur ? ' cur' : '')} aria-current={on ? 'page' : cur ? 'true' : undefined} {...rest}><span className={dot || ''}></span><span className="rln">{name}</span><span className="rlt">{trail}</span>{extra}</div></Tip>;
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

function Plans({ page }: { page: Page }) {
  const plans = useStore(s => s.plans), arch = useStore(s => s.archList), showArch = useStore(s => s.showArch), cur = useStore(s => s.cur), unloaded = useStore(s => s.bootErr !== null), loading = useStore(s => s.loading);
  const me = people.use()?.me, myTeam = me?.team_id ?? null, view = useStore(s => s.v.view);
  // The open plan is the page, or (quieter) what the page is about: its releases, its log, its report (#535, #642).
  const isCur = (p: PlanMeta) => p.id === cur?.id, own = page === 'decisions' || page === 'raid' || page === 'report' || page === 'roadmap';
  const [q, setQ] = useState('');
  const qv = q.trim().toLowerCase(), all = showArch ? arch : plans, list = all.filter(p => !qv || String(p.name).toLowerCase().includes(qv));
  // Behind a sign-in, the plans of your own team come first, under their own heading (#102).
  const mine = myTeam === null || showArch ? [] : list.filter(p => p.team === myTeam), rest = mine.length ? list.filter(p => p.team !== myTeam) : list;
  const pick = (id: string) => { if (!leaveSettings()) return; if (!cur || id !== cur.id) void openPlan(id); else setView({ railOpen: false, calendar: false, poker: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, portfolio: false }) };
  // A folded list would hide what the search finds (#642).
  const showList = () => { const l = document.getElementById('rail-plans') as HTMLDetailsElement | null; if (l && !l.open) l.open = true };
  const archL = showArch ? 'Back to plans' : 'Show archived plans';
  const row = (p: PlanMeta) => <RailRow key={p.id} on={isCur(p) && page === 'plan' && view !== 'rel'} cur={isCur(p) && (own || page === 'plan' && view === 'rel')} data-plan={p.id} role="button" tabIndex={0} tip={p.name} dot="pdot" name={p.name || 'Untitled plan'} trail={ago(p.updated)}
    onClick={() => pick(p.id)} onKeyDown={(e: React.KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(p.id) } }}
    extra={showArch ? <span className="pa"><button className="btn sm" data-unarch={p.id} onClick={e => { e.stopPropagation(); void restorePlan(p.id) }}><Ico n="undo" />Restore</button>
      {mayDelete({ ...p, my: p.my_access }, me) ? <IconButton icon="trash" className="sm" data-delplan={p.id} label="Delete for good…" onClick={e => { e.stopPropagation(); planDelAsk.set({ id: p.id, name: p.name || 'Untitled plan' }) }} /> : null}</span> : null} />;
  return <>
    <label className="rqw"><Ico n="search" /><input id="plan-q" className="rq" type="search" placeholder="Search plans" aria-label="Search plans" autoComplete="off" value={q} onChange={e => { setQ(e.target.value); showList() }} /></label>
    <div className="rsh"><RailSec id="rail-plans" ls={K.plansRail} summary={<><span id="plans-h">{showArch ? 'Archived plans' : 'Plans'}</span><span id="plans-n">{all.length}</span></>}>
      <div id="plans" className="plans" role="group" aria-label="Plan list">
        {mine.length ? <><p className="rgh" id="plans-mine">My team's plans</p>{mine.map(row)}{rest.length ? <p className="rgh">Other plans</p> : null}</> : null}
        {list.length ? rest.map(row) : loading ? <Skeleton label="Loading plans" />
          : <p className="pe">{unloaded ? 'Plans not loaded.' : qv ? 'No plans match.' : showArch ? 'No archived plans.' : 'No plans yet.'}</p>}
      </div>
    </RailSec><IconButton icon="archive" className="sm rarch" id="show-arch" aria-pressed={showArch} label={archL} onClick={toggleArchived} /></div>
  </>;
}

function Releases({ page }: { page: Page }) {
  const { C } = useStore(s => s.plan), view = useStore(s => s.v.view), relPage = useStore(s => s.v.relPage), none = useStore(s => s.noPlans);
  const on = (id: string | null) => page === 'plan' && view === 'rel' && relPage === id;
  // No plan to open (#770): no releases to list.
  if (none) return null;
  return <RailSec id="rail-rel" ls={K.relRail} summary={<><span>Releases</span><span id="rail-rel-n">{C.rel.length}</span></>}>
    <div className="rail-rel-l" id="rail-rel-l" aria-label="Releases in this plan" role="group">
      <RailButton on={on(null)} data-rp="" name="All releases" onClick={() => { if (leaveSettings()) openRel(null) }} />
      {C.rel.map(x => <RailButton key={x.r.id} on={on(x.r.id)} data-rp={x.r.id} tip={x.r.name + (x.od ? ', overdue' : x.rk ? ', at risk' : '')} dot={`rail-rel-d ${x.r.status}${x.od || x.rk ? ' bad' : ''}`} name={x.r.name || 'Untitled release'} trail={`${x.done}/${x.ts.length}`} onClick={() => { if (leaveSettings()) openRel(x.r.id) }} />)}
    </div>
  </RailSec>;
}

/** Built-in sign-in's Sign out (#395): end the session, then the page reloads to the sign-in form. */

/** The account button: initials and name, or a person icon and "Add your name" (with a nudge dot) while none is set. */
function Account({ openSettings }: { openSettings: () => void }) {
  const me = useStore(s => s.me), si = useStore(s => s.signin) !== null, theme = useStore(s => s.theme), out = useStore(s => s.signOut), local = useStore(s => s.localVia === 'local'), [open, setOpen] = useState(false), [pwd, setPwd] = useState(false);
  const n = me.trim(), ini = initials(n), tip = n ? (si ? `Signed in as ${n}. Change your theme or connection` : `${n}. Change your name, theme or connection`) : 'Add your name and choose a theme';
  return <><Pop id="acct" className="menu acct" label="Your name and theme" open={open} onOpenChange={setOpen}
    trigger={<Tip tip={tip}><button className={'rail-me' + (n ? '' : ' nudge')} id="acct-btn" aria-haspopup="true"><span className="avi" id="avi" aria-hidden="true">{ini || <Ico n="user" />}</span><span className="rail-mn" id="me-n">{n || 'Add your name'}</span><span className="vh">{n ? (si ? ', signed in. Change your theme or connection' : '. Change your name, theme or connection') : ' and choose a theme'}</span><Ico n="chev-up" c="cv" /></button></Tip>}>
    <label className="field">Your name<NameInput id="me" placeholder="e.g. Alex Kim" /></label>
    <MeHint id="me-h" />
    <p className="fh" id="thm-l">Theme</p>
    <ThemeSeg labelledBy="thm-l" theme={theme} onPick={setTheme} />
    <DemoSwitch />
    <hr /><Conn id="conn" />
    <button className="btn sm acct-all" id="acct-set" onClick={() => { setOpen(false); openSettings() }}><Ico n="settings" />All settings</button>
    {local ? <button className="btn sm quiet acct-all" id="acct-pwd" onClick={() => { setOpen(false); setPwd(true) }}><Ico n="lock" />Change password</button> : null}
    {local ? <button className="btn sm quiet acct-out" id="acct-out" onClick={() => void signOut()}><Ico n="log-out" />Sign out</button>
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
  return <label className="field acct-demo">Signed in as<Select id="demo-as" value={demo.id} options={opts} onChange={v => void switchDemo(v)} /></label>;
}

/** New plan: an empty one, opened with its name selected to type over. */
export async function startPlan() {
  if (!leaveSettings()) return;
  await newPlan(blank(), 'Untitled plan');
  const t = document.getElementById('ttl') as HTMLInputElement | null;
  t?.focus(); t?.select();
}

/** The sidebar as a drawer, in a narrow window (#687): opening it moves focus in, Tab stays inside, Esc closes it, and
 * a close hands focus back to the button that opens it. Beside the page (a wide window) it is never open this way. */
function useDrawer(nav: RefObject<HTMLElement | null>) {
  const open = useStore(s => s.v.railOpen);
  useEffect(() => {
    const el = nav.current; if (!open || !el) return;
    el.querySelector<HTMLElement>('#new-plan')?.focus();
    // A window made wide shows the sidebar beside the page: no drawer is left to stay inside.
    const narrow = window.matchMedia?.('(max-width:900px)'), wide = () => { if (!narrow.matches) setView({ railOpen: false }) };
    narrow?.addEventListener('change', wide);
    return () => { narrow?.removeEventListener('change', wide); const a = document.activeElement; if (!a || a === document.body || el.contains(a)) document.getElementById('rail-tg')?.focus() };
  }, [open, nav]);
  return (e: ReactKeyboardEvent<HTMLElement>) => {
    // A menu or popover opened from here draws elsewhere and answers its own keys.
    if (!open || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
    if (e.key === 'Escape') { e.preventDefault(); setView({ railOpen: false }); return }
    if (e.key !== 'Tab') return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input,a[href],summary,[tabindex="0"]')].filter(x => x.checkVisibility?.() ?? true);
    const end = e.shiftKey ? all[0] : all.at(-1);
    if (e.target === end) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0])?.focus() }
  };
}

export function Rail({ openSettings, openImport }: { openSettings: () => void; openImport: () => void }) {
  const page = usePage(), nav = useRef<HTMLElement>(null), drawer = useDrawer(nav);
  return <nav className="rail" id="rail" ref={nav} onKeyDown={drawer} aria-label="Plans, releases and tools">
    <div className="brand"><Logo /><h1>Relyk Chains</h1><InboxBell /></div>
    <div className="rail-acts">
      <button className="btn pri" id="new-plan" onClick={startPlan}><Ico n="plus" />New plan</button>
      <Tip tip="Import a CSV, Excel or plan file"><button className="btn" id="imp-file" onClick={() => { if (!leaveSettings()) return; setView({ railOpen: false }); openImport() }}><Ico n="upload" />Import</button></Tip>
    </div>
    {/* One scroll area for every list and page; only you, What's new and Settings stay pinned at the foot (decisions 34 and 279). */}
    <div className="rail-sc">
      <Plans page={page} />
      <Releases page={page} />
      <PlanPages page={page} />
      <Team page={page} />
      <NoTeam />
    </div>
    <div className="rail-ft">
      <Account openSettings={openSettings} />
      <NewsButton on={page === 'news'} />
      <SettingsEntry openSettings={openSettings} />
    </div>
  </nav>;
}
