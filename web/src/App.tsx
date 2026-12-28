// The page: the rail, the main column, the side panels and every dialog, with the ids and classes the styles and tests
// select on (web/ARCHITECTURE.md).
import { useEffect, useLayoutEffect, useState, type MouseEvent } from 'react';
import { useStore } from './state/hooks';
import { boot, conflictKeep, conflictLoad, pollBusyWhen, setView, store, toastClear } from './state/store';
import { download } from './state/api';
import { fileSafe } from './model/fileName';
import { exportText } from './model/export';
import type { Delta } from './model/conflict';
import { useItemRoute } from './state/itemRoute';
import { openSettings, useSettingsRoute } from './state/route';
import { usePage, type Page } from './state/page';
import { setFull } from './state/actions';
import { Calendar } from './surfaces/Calendar';
import { Poker } from './surfaces/Poker';
import { Decisions } from './surfaces/Decisions';
import { Roadmap } from './surfaces/Roadmap';
import { Raid } from './surfaces/Raid';
import { Report } from './surfaces/Report';
import { Retro } from './surfaces/Retro';
import { Standup } from './surfaces/Standup';
import { Health } from './surfaces/Health';
import { Ideas } from './surfaces/Ideas';
import { Dashboard } from './surfaces/Dashboard';
import { ObjectivesPage } from './surfaces/ObjectivesPage';
import { Portfolio } from './surfaces/Portfolio';
import { ItemPage } from './surfaces/ItemPage';
import { Editor } from './surfaces/Editor';
import { TimelinePick } from './surfaces/TimelinePick';
import { QuickEdit } from './surfaces/QuickEdit';
import { BulkBar } from './surfaces/Bulk';
import { ContextMenus } from './surfaces/ContextMenus';
import { Main } from './surfaces/Main';
import { NewsCard, NewsPage } from './surfaces/News';
import { PanelEdge } from './surfaces/PanelEdge';
import { Rail, startPlan } from './surfaces/Rail';
import { Settings } from './surfaces/Settings';
import { SignIn } from './surfaces/SignIn';
import { Shortcuts } from './surfaces/Find';
import { HitBar, QuickFind } from './surfaces/Search';
import { History, SaveVersion } from './surfaces/History';
import { DeletePlan } from './surfaces/DeletePlan';
import { LeaveUnsaved } from './surfaces/LeaveUnsaved';
import { Import } from './surfaces/Import';
import { Keys } from './surfaces/Keys';
import { SyncRunner } from './surfaces/Sync';
import { DialogShell } from './ui/Dialog';
import { carrying } from './ui/dnd';
import { dragging, pressed } from './ui/press';
import { hsBusyWhen } from './state/hscroll';
import { Empty, ErrorRetry, Skeleton } from './ui/parts';
import { AppBarStart } from './surfaces/Main';
import { Ico } from './ui/Icon';
import { ToolPage } from './surfaces/ToolPage';
import { TipLayer, TipProvider } from './ui/Tip';

pollBusyWhen(carrying); pollBusyWhen(dragging); hsBusyWhen(pressed);

const SHOW = 6;
/** One side's changes in the conflict dialog, the first few, then how many more. both: changes the other side made too. */
function Deltas({ id, title, ds, both }: { id: string; title: string; ds: readonly Delta[]; both: ReadonlySet<string> }) {
  const lbl = useStore(s => s.plan.C.lbl);
  if (!ds.length) return null;
  const line = (d: Delta) => `${d.id ? `${lbl[d.id] ? lbl[d.id] + ' ' : ''}${d.name}: ` : ''}${d.from || d.to ? `${d.field} ${d.from} → ${d.to}` : d.field}${both.has(d.id + ':' + d.field) ? ' (you both changed this)' : ''}`;
  return <><p className="fh" id={id + '-h'}>{title}</p>
    <ul className="hint" id={id} aria-labelledby={id + '-h'}>{ds.slice(0, SHOW).map(d => <li key={d.id + ':' + d.field}>{line(d)}</li>)}
      {ds.length > SHOW ? <li>{`and ${ds.length - SHOW} more`}</li> : null}</ul></>;
}

/** "This plan changed somewhere else": a 409 on save. It lists what each copy changed (#690); Load drops local edits,
 * which Download my copy keeps as a plan file first; Keep saves over theirs, putting back what they changed, and their
 * copy stays in Versions (#617). */
function Conflict() {
  const msg = useStore(s => s.conflict), dd = useStore(s => s.clashDelta);
  const mine = () => { const S = store.get().plan.S; download('relyk-chains-' + fileSafe(S.title) + '-my-copy.json', exportText(S)) };
  const got = dd && 'theirs' in dd ? dd : null, keys = (ds: readonly Delta[]) => new Set(ds.map(d => d.id + ':' + d.field));
  const both = got ? new Set([...keys(got.theirs)].filter(k => keys(got.mine).has(k))) : new Set<string>();
  const undo = got?.theirs.length ? ` Keeping yours puts back what ${got.by} changed above.` : '';
  return <DialogShell open={msg !== null} ovId="cfd" labelledBy="cfh" dismiss="none">
          <h2 id="cfh">This plan changed somewhere else</h2><p id="cft">{msg}</p>
          {dd === null ? <p className="hint" role="status">Comparing the two copies…</p> : 'err' in dd ? <p className="hint" id="cf-err">{`Couldn't compare the two copies: ${dd.err}`}</p>
            : <><Deltas id="cf-theirs" title={`What ${dd.by} changed`} ds={dd.theirs} both={both} /><Deltas id="cf-mine" title="What you changed" ds={dd.mine} both={both} /></>}
          <p id="cf-how">{`Load the saved copy to see their changes: your unsaved edits are dropped, so download your copy first to keep them. Or keep yours and save over theirs: their copy stays in History, under Versions, to restore.${undo}`}</p>
          <div className="btns">{/* First, so it has the focus: the other two each put one copy's changes aside (#772). */}
            <button className="btn pri" id="cf-dl" onClick={mine}><Ico n="download" />Download my copy</button>
            <button className="btn" id="cf-load" onClick={conflictLoad}>Load saved copy</button><button className="btn" id="cf-keep" onClick={conflictKeep}>Keep mine and save</button></div>
  </DialogShell>;
}

/** The plans could not be loaded at start (#686): said in place of a plan, so nothing looks editable, while the page
 * tries again by itself; the plans open once the server answers. */
function Unloaded({ err }: { err: string }) {
  return <ToolPage id="unloaded" icon="alert" title={err ? 'Plans not loaded' : 'Cannot reach the server'} narrow search={false}>
    <ErrorRetry retryId="unloaded-retry" onRetry={() => void boot()}>{`${err ? `The server could not load your plans: ${err.replace(/\.$/, '')}.` : 'The server cannot be reached, so your plans could not be loaded.'} Nothing is lost: they are kept on the server. This page tries again every few seconds and opens your plan once the server answers.`}</ErrorRetry>
  </ToolPage>;
}

/** Start-up hasn't opened a plan yet (#639): a placeholder in place of the plan, so nothing can be typed that the plan
 * arriving would throw away. */
function Loading() {
  return <main className="main" id="loading" tabIndex={-1}>
    <header className="appbar"><AppBarStart /></header>
    <div className="content"><Skeleton label="Loading your plan" /></div>
  </main>;
}

/** Behind a sign-in, a person with no plan to open (#770): said in place of a plan, with the two ways to get one. The
 * page makes none for them: it would be saved in their name and show in everyone's list. Anyone signed in may make a
 * plan, as the sidebar's New plan lets them. */
function NoPlans() {
  return <ToolPage id="noplans" icon="folder-open" title="Plans">
    <Empty className="pio-empty" id="np-empty" icon="folder-open" level={2} title="You have no plans yet" action={<div className="btns">
      <button className="btn pri" id="np-new" onClick={() => void startPlan()}><Ico n="plus" />New plan</button>
      <button className="btn" id="np-imp" onClick={() => setView({ importOpen: true })}><Ico n="upload" />Import</button></div>}>
      Start one with New plan, or bring one in with Import. A plan that someone shares with you shows here too. To look around first, make a starter or sample plan in Settings, under Plans and storage.
    </Empty>
  </ToolPage>;
}

/** Saving failed (#618): said over everything but dialogs, so a panel covering the save dot can't hide it, until a save
 * gets through. */
function SaveAlert() {
  const save = useStore(s => s.save), open = useStore(s => s.cur !== null);
  if (save.cls !== 'err' || !open) return null;
  return <div className="toast savealert" id="savealert" role="alert"><Ico n="alert" />
    <span>{save.text + (save.retry ? ' Your changes are kept in this tab and saved as soon as saving works again. Keep this tab open until then.' : '')}</span></div>;
}

function Toast() {
  const t = useStore(s => s.toast);
  // The live region is always there, so a toast that appears is announced; only the box inside it hides. An open dialog
  // hides the rest of the page from screen readers, but not what says aria-live (#599).
  return <div role="status" aria-live="polite"><div id="toast" className="toast" hidden={!t}>{t?.msg}
    {t?.act ? <button className="btn sm toast-act" id="toast-act" onClick={() => { const run = t.act!.run; toastClear(); run() }}>{t.act.label}</button> : null}</div></div>;
}

/** Skip to main content: its href names the screen's <main> (or the plan's views), so the link always has a target. */
function SkipLink() {
  const [to, setTo] = useState('views');
  // Follows the screen #app holds as it swaps one <main> for another.
  useEffect(() => {
    const app = document.getElementById('app')!;
    const read = () => setTo(document.getElementById('views') ? 'views' : app.querySelector('main[id]')?.id ?? 'views');
    const mo = new MutationObserver(read);
    mo.observe(app, { childList: true });
    read();
    return () => mo.disconnect();
  }, []);
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    const el = document.getElementById(to);
    if (!el) return;
    e.preventDefault();
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
    el.focus();
  };
  return <a className="skip" href={'#' + to} onClick={go}>Skip to main content</a>;
}

/** Each page in the browser tab's words; the plan's own views are just the plan. */
const PAGE_NAME: Record<Page, string> = { plan: '', item: 'Item', settings: 'Settings', poker: 'Scrum poker', retro: 'Retrospectives', standup: 'Standup', health: 'Health check', ideas: 'Ideas', dashboard: 'Dashboard', news: 'What\'s new',
  pio: 'Objectives', calendar: 'Calendar', decisions: 'Decision log', raid: 'Risks & issues', report: 'Status report', roadmap: 'High-level roadmap', portfolio: 'Portfolio' };
/** The browser tab, its bookmarks and history say which plan and page this is (#642): "Decision log · Q1 · Relyk Chains". */
function useTabTitle(page: Page, gated: boolean) {
  const plan = useStore(s => s.cur ? s.plan.S.title.trim() || 'Untitled plan' : '');
  const at = useItemRoute(), item = useStore(s => { const it = at && s.cur?.id === at.plan ? s.plan.C.map[at.item] : undefined; return it ? `${s.plan.C.lbl[it.id]} ${it.name}`.trim() : '' });
  const about = page === 'item' ? item : page === 'plan' || page === 'decisions' || page === 'raid' || page === 'report' || page === 'roadmap';
  const t = [...gated ? ['Sign in'] : [(page === 'item' && item) || PAGE_NAME[page], about ? plan : ''], 'Relyk Chains'].filter(Boolean).join(' · ');
  useEffect(() => { document.title = t }, [t]);
}

export function App() {
  const gated = useStore(s => s.gate !== null), bootErr = useStore(s => s.bootErr), loading = useStore(s => s.loading), none = useStore(s => s.noPlans);
  const railOpen = useStore(s => s.v.railOpen), full = useStore(s => s.v.full), report = useStore(s => s.cur?.id ?? ''), histOpen = useStore(s => s.v.histOpen);
  const set = useSettingsRoute(), page = usePage();
  useTabTitle(page, gated);
  // Full screen belongs to the page it was turned on in, the only one with the button that ends it (#687).
  useLayoutEffect(() => () => { if (store.get().v.full) setFull(false) }, [page]);
  // Built-in sign-in (#395): its form stands in for the whole app until it's done.
  if (gated) return <SignIn />;
  const cls = 'app' + (railOpen ? ' railopen' : '') + (full ? ' fullmap' : '');
  return <TipProvider>
    <SkipLink />
    <div className={cls} id="app">
      <Rail openSettings={() => openSettings()} openImport={() => setView({ importOpen: true })} />
      <div className="scrim" id="scrim" onClick={() => setView({ railOpen: false })}></div>
      {bootErr !== null ? <Unloaded err={bootErr} /> : loading ? <Loading /> : set !== null ? <Settings sec={set} /> : page === 'item' ? <ItemPage /> : page === 'poker' ? <Poker /> : page === 'retro' ? <Retro /> : page === 'standup' ? <Standup /> : page === 'health' ? <Health /> : page === 'ideas' ? <Ideas /> : page === 'dashboard' ? <Dashboard /> : page === 'news' ? <NewsPage /> : page === 'pio' ? <ObjectivesPage /> : page === 'calendar' ? <Calendar /> : page === 'decisions' ? <Decisions /> : page === 'raid' ? <Raid /> : page === 'report' ? <Report key={report} plan={report} /> : page === 'roadmap' ? <Roadmap /> : page === 'portfolio' ? <Portfolio /> : none ? <NoPlans /> : <Main />}
    </div>
    <Editor openSettings={() => openSettings()} planPage={page === 'plan'} />
    <QuickEdit />
    <TimelinePick />
    <PanelEdge pw="drw" controls="dr" label="Side panel width" />
    {/* History and its width handle share one landmark while open (the handle must stay the panel's next sibling). */}
    <div role={histOpen ? 'complementary' : undefined} aria-label={histOpen ? 'History' : undefined}>
      <History />
      <PanelEdge pw="hpw" controls="hp" label="History width" />
    </div>
    <BulkBar />
    <HitBar />
    {bootErr !== null || loading ? null : <NewsCard page={page} />}
    <ContextMenus />
    <Import />
    <SaveVersion />
    <DeletePlan />
    <LeaveUnsaved />
    <QuickFind />
    <Shortcuts />
    <Keys />
    <SyncRunner settingsOpen={set !== null} showSettings={() => openSettings('int')} />
    <Conflict />
    <SaveAlert />
    <Toast />
    {/* The description every map and Gantt row points to (aria-describedby). */}
    <span id="row-hint" hidden>Press Enter to open</span>
    <TipLayer />
  </TipProvider>;
}
