// App Settings (decisions 34, 40, 94; #250): a page at #settings in place of the plan, one centered column of sections
// split by rules, with a section index in the left margin on wide screens. Each section says whose settings it holds:
// yours in this browser, or the server's (modules, integrations, people). People & teams has its own sub-page
// (#settings/people). Back, Escape or the sidebar leave it; unsaved integration edits or a team name typed but not added
// hold it once, however it is left (state/route.ts asks the guard registered here).
import { kl } from '../state/platform';
import { KEY, setSingleKeys, singleKeys } from '../state/shortcuts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { appSample } from '../model/appSample';
import { starter } from '../model/starter';
import { today } from '../../../shared/dates';
import { db, download } from '../state/api';
import { useStore } from '../state/hooks';
import { K, LS } from '../state/prefs';
import { closeSettings, leaveSettings, openSettings, openSettingsPage, setSettingsGuard, settingsHome } from '../state/route';
import { resetSizes as resetAllSizes } from '../state/sizes';
import { newPlan, setLines, setTags, setTheme, setView, store, toast } from '../state/store';
import type { Plan } from '../model/types';
import { moduleOn, people, peoplePage } from '../state/team';
import { CheckRow, IconButton, Segmented, SetRow } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Info } from '../ui/Info';
import { AppBarStart } from './Main';
import { Integrations, useIntegrations } from './Integrations';
import { AuditLog } from './AuditLog';
import { Modules } from './Modules';
import { Tokens } from './Tokens';
import { PeopleTeams } from './People';
import { clickOpensQuick } from './QuickEdit';
import { Conn, NameInput, ThemeSeg } from './shared';
import { SearchBox } from './Search';

function Section({ k, title, scope, help, children }: { k: string; title: string; scope: string; help?: ReactNode; children: ReactNode }) {
  return <section id={'ap-' + k} data-apsec={k} className="apsec" aria-labelledby={'ap-h-' + k}>
    <div className="apsec-hd"><h3 id={'ap-h-' + k} tabIndex={-1}>{title}</h3>
      {help ? <Info id={'ap-hp-' + k} label={'About ' + title.toLowerCase()} className="aphelp-b"><p className="infot">{help}</p></Info> : null}
      <span className="apsec-sc">{scope}</span></div>
    {children}
  </section>;
}

/** An on/off preference: a switch, as every on/off control in Settings (#514). Its name is the row's label and its own
 *  words ("Dependency lines, Show all"). */
const Check = ({ id, lid, checked, onChange, disabled, kbd, children }: { id: string; lid: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; kbd?: string; children: ReactNode }) =>
  <CheckRow cls="ckf swf" role="switch" className="tgl" id={id} aria-labelledby={`${lid} ${id}-t`} checked={checked} disabled={disabled} onChange={onChange} inner={<><span id={id + '-t'}>{children}</span>{kbd ? <kbd className="vkb">{kbd}</kbd> : null}</>} />;

function General() {
  const theme = useStore(s => s.theme), hasPlan = useStore(s => s.cur) !== null;
  const plan = () => { if (leaveSettings()) setView({ calendar: false, calOpen: true, sel: null, selRel: null, histOpen: false }) };
  return <>
    <SetRow label="Your name" htmlFor="ap-me"><NameInput id="ap-me" placeholder="Shown in History" /></SetRow>
    <SetRow label="Theme" labelId="ap-thm-l"><ThemeSeg labelledBy="ap-thm-l" theme={theme} onPick={setTheme} /></SetRow>
    <KeysPref />
    {hasPlan ? <SetRow label="Plan settings" help="Status date, item IDs, ticket links, team and map layout, for everyone who uses the open plan. They open in the side panel.">
      {lid => <button className="btn sm" id="ap-plan" aria-labelledby={`${lid} ap-plan`} onClick={plan}><Ico n="settings" />Open</button>}</SetRow> : null}
  </>;
}
/** Single-key shortcuts (#256): off for people whose speech input or switch device types letters by accident (WCAG 2.1.4). */
function KeysPref() {
  const on = singleKeys.use();
  return <SetRow label="Single-key shortcuts" help={`Letters and symbols such as N, E, G then M, and ? act on their own. Turn them off if you use speech input. ${KEY.find}, Esc, Enter, Delete and the arrow keys still work.`}>
    {lid => <Check id="ap-keys" lid={lid} checked={on} onChange={setSingleKeys}>On</Check>}</SetRow>;
}
function MapPrefs() {
  const lines = useStore(s => s.v.linesOn), tags = useStore(s => s.v.tagsOn), [edmore, setEdmore] = useState(LS.get(K.edmore) === '1');
  const [click, setClick] = useState<'quick' | 'panel'>(() => clickOpensQuick() ? 'quick' : 'panel');
  const resetSizes = () => { resetAllSizes(); toast('Sizes and zoom are back to their defaults.') };
  return <>
    <SetRow label="Dependency lines">{lid => <Check id="ap-lines" lid={lid} checked={lines} onChange={setLines} kbd="L">Show all</Check>}</SetRow>
    <SetRow label="Link tags" help={lines ? undefined : 'Turn on Dependency lines to see link tags.'}>{lid => <Check id="ap-tags" lid={lid} checked={tags} onChange={setTags} disabled={!lines} kbd="T">Show type and lag</Check>}</SetRow>
    <SetRow label="Editor">{lid => <Check id="ap-edmore" lid={lid} checked={edmore} onChange={on => { setEdmore(on); LS.set(K.edmore, on ? '1' : '0') }}>Open <i>More options</i></Check>}</SetRow>
    <SetRow label="Clicking an item" labelId="ap-click-l" help={`Applies to tasks, milestones and external items. ${kl('Mod click')} always opens the side panel.`}>
      <Segmented aria-labelledby="ap-click-l" id="ap-click" attr="data-click" value={click} onPick={c => { setClick(c); LS.set(K.clickOpens, c) }}
        choices={[{ v: 'quick', label: 'Quick edit' }, { v: 'panel', label: 'Full panel' }]} /></SetRow>
    <SetRow label="Sizes and zoom" help="Puts the panel, column, step and timeline sizes and the map zoom back to their defaults.">
      {lid => <button className="btn sm" id="ap-lay" aria-labelledby={`${lid} ap-lay`} onClick={resetSizes}><Ico n="reset" />Reset</button>}</SetRow>
  </>;
}
/** A new plan called name, or "name 2" and on when the list already has one, so its rows can be told apart (#687). */
function newNamed(S: Plan, name: string) {
  const used = new Set(store.get().plans.map(p => p.name));
  let t = name; for (let n = 2; used.has(t); n++) t = `${name} ${n}`;
  return newPlan({ ...S, title: t }, t);
}
function PlansPrefs() {
  const server = useStore(s => s.server);
  const backup = async () => { try { download('relyk-chains-backup-' + today() + '.json', JSON.stringify(await db.exportAll())) } catch (e) { toast((e as Error).message) } };
  return <>
    <SetRow label="Storage" help={<span>{server.up ? `The server at ${location.host}${server.ver ? ' (version ' + server.ver + ')' : ''}, in planner.db. Every version and the change log are saved there too.` : 'The server cannot be reached, so nothing can be saved.'}</span>}><Conn id="ap-conn" /></SetRow>
    <SetRow label="Backup" help={<>To restore one, use <b>Import</b>. Behind a sign-in, an admin's backup also holds the people, teams and Calendar data.</>}>
      <button className="btn sm" id="ap-backup" onClick={backup}><Ico n="download" />Back up every plan</button></SetRow>
    <SetRow label="Starter plan" help="A small plan whose tasks are short lessons, to learn the basics.">
      <button className="btn sm" id="ap-starter" onClick={async () => { if (leaveSettings()) await newNamed(starter(null), 'Starter plan') }}><Ico n="plus" />New starter plan</button></SetRow>
    <SetRow label="Sample plan" help="A plan that shows every feature, to try things out.">
      <button className="btn sm" id="ap-sample" onClick={async () => { if (leaveSettings()) await newNamed(appSample(), 'Sample plan') }}><Ico n="plus" />New sample plan</button></SetRow>
  </>;
}

interface Entry { k: string; title: string; scope: string; help?: ReactNode; body: ReactNode; page?: boolean }

/** The row that opens People & teams: its label, how many people and teams there are, and a chevron; all one button. */
function PeopleRow() {
  const ps = people.use(), [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!ps) return;
    let live = true;
    peoplePage('all', '', 0, 1).then(p => { if (live) setN(p.total) }).catch((e: Error) => toast(e.message));
    return () => { live = false };
  }, [ps]);
  const t = ps?.teams.length;
  const sum = [n === null ? '' : `${n} ${n === 1 ? 'person' : 'people'}`, t === undefined ? '' : `${t} ${t === 1 ? 'team' : 'teams'}`].filter(Boolean).join(' · ');
  return <button className="aprow aprow-go" id="ap-people" onClick={() => openSettingsPage('people')}>
    <span className="aprow-l">Manage</span>
    <span className="aprow-c aprow-sum">{sum}</span>
    <Ico n="chev-right" />
  </button>;
}

/** The section index (wide screens): the sections in order, the one in view marked; People & teams opens its page. */
function Index({ list, cur }: { list: Entry[]; cur: string }) {
  const go = (e: Entry) => {
    if (e.page) { openSettingsPage(e.k); return }
    openSettings(e.k);
    const h = document.getElementById('ap-h-' + e.k); h?.closest('section')?.scrollIntoView({ block: 'start' }); h?.focus({ preventScroll: true });
  };
  return <nav className="setp-idx" aria-label="Settings sections">
    {list.map(e => <button key={e.k} className={'rli' + (cur === e.k ? ' on' : '')} data-api={e.k} aria-current={cur === e.k ? 'location' : undefined} onClick={() => go(e)}>
      <span className="rln">{e.title}</span>{e.page ? <Ico n="chev-right" c="rlt" /> : null}</button>)}
  </nav>;
}

/** sec: the section the address asked for, scrolled into view ('' for the top), or 'people' for that sub-page. */
export function Settings({ sec }: { sec: string }) {
  const int = useIntegrations(() => { const h = document.getElementById('ap-h-int'); h?.closest('section')?.scrollIntoView({ block: 'start' }) });
  const signin = useStore(s => s.signin) !== null, ps = people.use(), admin = ps?.me.role === 'admin', hasPlan = useStore(s => s.cur) !== null, psReady = !!ps, intReady = !!int.intg;
  // Access tokens (#710): while an admin has the module on, for whoever may use it.
  const tokens = signin && moduleOn(ps, 'tokens');
  const page = sec === 'people' && signin ? 'people' : '';
  // A New team name typed but not added holds People & teams once, as unsaved card edits hold the page.
  const draft = useRef(''), [teamWarn, setTeamWarn] = useState(false), [onDraft] = useState(() => (n: string) => { draft.current = n });
  const guard = (to: string | null): boolean | string => {
    if (page && to !== 'people' && draft.current && !teamWarn) { setTeamWarn(true); setTimeout(() => document.getElementById('pt-new')?.focus()); return false }
    if (to === null && !int.canClose()) return page ? 'int' : false;
    setTeamWarn(false); return true;
  };
  const guardRef = useRef(guard);
  useEffect(() => { guardRef.current = guard });
  useLayoutEffect(() => { setSettingsGuard(to => guardRef.current(to)); return () => setSettingsGuard(null) }, []);
  const close = () => {
    if (page) { if (guard('') === true) settingsHome(); return }
    const r = guard(null);
    if (typeof r === 'string') openSettings(r); else if (r) closeSettings();
  };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close });
  // Escape goes back, unless something on the page (a menu, a list, a dialog) took it first.
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.ov,[role=dialog],[role=menu],[role=listbox]')) closeRef.current() };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  }, []);
  // The section asked for, once its heading exists: sections wait for the sign-in, the plan and the people list, and
  // Integrations grows when its settings land, so it scrolls again as each arrives. Focus moves once per address; back
  // from People & teams it lands on the row that opened it, which stays in view.
  const focused = useRef<string | null>(null), back = useRef(false);
  useEffect(() => {
    const h = document.getElementById(page ? 'aph' : sec ? 'ap-h-' + sec : 'aph'); if (!h) return;
    if (focused.current !== sec) {
      const row = focused.current === 'people' && !page ? document.getElementById('ap-people') : null;
      focused.current = sec; back.current = !!row;
      if (row) { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'center' }) } else h.focus({ preventScroll: true });
    }
    if (back.current) return;
    if (sec && !page) h.closest('section')?.scrollIntoView({ block: 'start' }); else scrollTo(0, 0);
  }, [sec, page, signin, hasPlan, psReady, intReady]);
  // Leaving hands focus back to the sidebar's Settings button. A layout cleanup runs while the page is still there.
  useLayoutEffect(() => () => { const a = document.activeElement; if (!a || a === document.body || document.getElementById('apd')?.contains(a)) document.getElementById('app-set')?.focus({ preventScroll: true }) }, []);

  const list: Entry[] = [
    { k: 'gen', title: 'General', scope: 'This browser', body: <General /> },
    { k: 'map', title: 'Map', scope: 'This browser', body: <MapPrefs /> },
    { k: 'plans', title: 'Plans and storage', scope: 'This server', body: <PlansPrefs /> },
    // Modules and people only behind a sign-in (#102, #181): without one the app has no people.
    ...(signin ? [{ k: 'mod', title: 'Modules', scope: 'This server', body: <Modules /> }] : []),
    { k: 'int', title: 'Integrations', scope: 'This server', help: 'The server makes every call to the trackers and keeps the tokens. Each tracker starts as read only, and one that is turned off is never contacted.', body: <Integrations api={int} /> },
    ...(signin ? [{ k: 'team', title: 'People & teams', scope: 'This server', help: 'Who is on which team, their roles and capacity, and who is listed.', body: <PeopleRow /> }] : []),
    ...(tokens ? [{ k: 'tok', title: 'Access tokens', scope: 'Yours', help: 'Secrets that let a script or an AI assistant use Relyk Chains as you. Each expires on the day you pick, or never, and stops at once when revoked.', body: <Tokens /> }] : []),
    ...(admin ? [{ k: 'audit', title: 'Audit log', scope: 'This server', help: 'Who changed modules, integrations, roles, teams and plan access, and when. The server keeps the newest 5000 changes.', body: <AuditLog /> }] : []),
  ];
  const idx = list.map(e => e.k === 'team' ? { ...e, k: 'people', page: true } : e);
  const [inView, setInView] = useState(sec), keys = list.map(e => e.k).join(' ');
  // The index and the sections' scroll margin stick under the app bar (--ab), whose height (the demo bar wraps into it)
  // only the map measures; a reload straight into Settings must measure it here too, or the index slides under it.
  const pg = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = pg.current!, bar = el.querySelector<HTMLElement>('.appbar')!, set = () => el.style.setProperty('--ab', bar.offsetHeight + 'px');
    set(); const ro = new ResizeObserver(set); ro.observe(bar); return () => ro.disconnect();
  }, []);
  // The index marks the last section whose top has reached the app bar's foot. At the end of the page, where the last
  // sections can't scroll that far, it marks the last one once you scroll there yourself (#514), and until then the one
  // the address asked for (an index click or a link to a section).
  useEffect(() => {
    if (page) return;
    const ks = keys.split(' ');
    let own = false;
    const f = () => {
      const top = (document.querySelector('#apd .appbar')?.getBoundingClientRect().bottom ?? 0) + 48;
      let c = ks[0]!; for (const k of ks) { const t = document.getElementById('ap-' + k)?.getBoundingClientRect().top; if (t !== undefined && t <= top) c = k }
      if (scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2) c = !own && ks.includes(sec) ? sec : ks[ks.length - 1]!;
      setInView(c === 'team' ? 'people' : c);
    };
    const mine = () => { own = true };
    f(); addEventListener('scroll', f, { passive: true }); addEventListener('resize', f);
    for (const t of ['wheel', 'touchmove', 'keydown'] as const) addEventListener(t, mine, { passive: true });
    return () => { removeEventListener('scroll', f); removeEventListener('resize', f); for (const t of ['wheel', 'touchmove', 'keydown'] as const) removeEventListener(t, mine) };
  }, [page, keys, sec]);
  return <main className="main setp" id="apd" aria-labelledby="aph" ref={pg}>
    <header className="appbar">
      <AppBarStart />
      <IconButton icon="chev-left" id="ap-x" label={page ? 'Back to Settings' : 'Back'} tip={page ? 'Back to Settings (Esc)' : 'Back (Esc)'} onClick={close} />
      <h2 className="pg-ttl setp-ttl" id="aph" tabIndex={-1}>{page ? 'People & teams' : 'Settings'}</h2>
      <span className="grow"></span>
      <SearchBox />
    </header>
    <div className="setp-wrap">
      {page ? null : <Index list={idx} cur={inView} />}
      {/* The main column stays mounted under the sub-page, so unsaved card edits survive a visit to People & teams. */}
      <div className="setp-col" hidden={!!page}>
        {list.map(e => <Section key={e.k} k={e.k} title={e.title} scope={e.scope} help={e.help}>{e.body}</Section>)}
      </div>
      {page ? <div className="setp-col wide" id="ap-ppl"><PeopleTeams onDraft={onDraft} warn={teamWarn} /></div> : null}
    </div>
  </main>;
}
