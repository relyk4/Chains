// The Status report (#332): the open plan's one-page report in the main area (view state `report`) while its module is
// on. The left column holds the form (Since, RAG, summary, Save) or a saved report's actions, over the saved reports;
// the right column shows the report as a page: the live preview of a new one, or a saved one as it was sent (#356).
// Print shows only the report (report.css).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { norm, pl } from '../model/core';
import { planCalc } from '../model/compute';
import { buildReport, decHeads, defaultSince, ragChip, RAGS, type Rag, type ReportData, type ReportRow } from '../model/report';
import type { Computed, Plan } from '../model/types';
import { api } from '../state/api';
import { useDecOn } from '../state/decisions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { useRaidOn } from '../state/raid';
import { go } from '../state/items';
import { usePlanModCan } from '../state/planModules';
import { archiveReport, deleteReport, getReport, listReports, saveReport, type Frozen, type Saved, type SavedMeta } from '../state/report';
import { dtFmt, flush, toast } from '../state/store';
import { K, person, SS } from '../state/prefs';
import { CheckRow, Count, Segmented } from '../ui/controls';
import { calendar } from '../state/ooo';
import { currentSprint } from '../../../shared/sprintstate';
import { sprints } from '../state/sprints';
import { BurnView, useBurn } from './Burndown';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { baseName } from './Baseline';
import { Arm } from './edparts';
import { LinkText, LinkTextArea } from './LinkText';
import { freezeLinks } from '../model/textLinks';
import { planRag, showRoadmap } from '../model/roadmapView';
import { useRmOn } from '../state/roadmap';
import { RoadmapChart } from './RoadmapChart';
import { Empty, ErrorRetry, FieldGroup, Meter, SectionHead, Skeleton } from '../ui/parts';
import { PageHeader } from './ToolPage';

interface Version { id: number; ts: number; note: string }
const RAG_KEYS = Object.keys(RAGS) as Rag[];
const longDate = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const vName = (v: { note: string; ts: number }) => `${baseName(v.note)}, ${dtFmt(v.ts)}`;
/** A new report as it is being written (#635): kept for the session, per plan, so leaving the page (a link in the
 * preview, another page) and coming back finds it as it was. rag null: the plan's suggestion; since null: the default. */
interface DraftState { rag: Rag | null; summary: string; burn: boolean; rm: boolean; since: number | null }
const NO_DRAFT: DraftState = { rag: null, summary: '', burn: false, rm: false, since: null };
function readDraft(plan: string): DraftState {
  try {
    const o = JSON.parse(SS.get(K.rptDraft(person.get(), plan)) || '{}') as Record<string, unknown>;
    return { rag: RAG_KEYS.includes(o.rag as Rag) ? o.rag as Rag : null, summary: typeof o.summary === 'string' ? o.summary : '', burn: o.burn === true, rm: o.rm === true,
      since: Number.isInteger(o.since) ? o.since as number : null };
  } catch { return NO_DRAFT }
}

export function Report({ plan }: { plan: string }) {
  const title = useStore(s => s.plan.S.title);
  const [list, setList] = useState<SavedMeta[] | null>(null), [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    listReports(plan).then(r => { if (live) setList(r) }).catch((e: Error) => { if (live) { setList([]); toast('Couldn\'t load the saved reports: ' + e.message) } });
    return () => { live = false };
  }, [plan]);
  const [showArch, setShowArch] = useState(false), mayChange = usePlanModCan('reports');
  const saved = (m: SavedMeta) => { setList(l => [m, ...l ?? []]); setOpen(m.id) };
  const changed = (m: SavedMeta) => setList(l => l?.map(x => x.id === m.id ? m : x) ?? null);
  const gone = (id: number) => { setList(l => l?.filter(x => x.id !== id) ?? null); setOpen(null) };
  const cur = list?.filter(m => !m.archived) ?? [], arch = list?.filter(m => m.archived) ?? [];
  // The open report's group stays open, so the list always shows what is on the right.
  const archOpen = showArch || arch.some(m => m.id === open);
  const row = (m: SavedMeta) => <li key={m.id}>
    <button className={'log-row' + (m.id === open ? ' on' : '')} data-rpt={m.id} aria-current={m.id === open ? 'true' : undefined} onClick={() => setOpen(m.id)}>
      <span className="log-rt">{dtFmt(m.ts)}</span>
      <span className="log-rm"><RagChip rag={m.rag} />{m.user ? <span>{m.user}</span> : null}</span>
    </button></li>;
  const saves = <section className="rpt-list" aria-labelledby="rpt-saved-h">
    <SectionHead title="Saved reports" headingId="rpt-saved-h" count={cur.length} />
    {list === null ? <Skeleton label="Loading the saved reports" /> : cur.length ? <ul className="log-ul" id="rpt-ul">{cur.map(row)}</ul>
      : <Empty id="rpt-none" icon="list-checks">{arch.length ? 'No current reports. Archived ones are below.' : (mayChange ? 'None yet. Save one to keep it as it was sent.' : 'No saved reports yet.')}</Empty>}
    {arch.length ? <>
      <button className="btn sm quiet" id="rpt-arch-t" aria-expanded={archOpen} onClick={() => setShowArch(!archOpen)}><Ico n={archOpen ? 'chev-down' : 'chev-right'} />Archived<Count n={arch.length} /></button>
      {archOpen ? <ul className="log-ul" id="rpt-arch-ul">{arch.map(row)}</ul> : null}</> : null}
  </section>;
  return <main className={'main rpts' + (open !== null ? ' has-sel' : '')} id="rpt">
    <PageHeader icon="list-checks" title="Status report" titleId="rpt-h" search={false} bar={<span className="log-pn muted" data-tip={title} data-tipcut="">{title}</span>}
      end={<button className="btn" id="rpt-print" onClick={() => window.print()}><Ico n="printer" /><span className="bl">Print or save as PDF</span></button>} />
    <div className="rpt-body">
      {open !== null ? <SavedView key={open} plan={plan} id={open} back={() => setOpen(null)} saves={saves} onChange={changed} onGone={gone} />
        : list ? <Draft plan={plan} lastAt={cur[0]?.at_vid ?? list[0]?.at_vid ?? null} onSaved={saved} saves={saves} />
          : <><aside className="rpt-side" aria-label="Reports">{saves}</aside><Stage label="Preview" /></>}
    </div>
  </main>;
}

/** The right column: the report as a page on a plain desk, under a label saying what it is. */
function Stage({ label, note, children }: { label: string; note?: ReactNode; children?: ReactNode }) {
  return <section className="rpt-stage" aria-labelledby="rpt-stage-h">
    <div className="rpt-stage-h"><Ico n="eye" /><h3 id="rpt-stage-h">{label}</h3>{note}</div>
    {children ?? <Skeleton label="Loading the report" className="rpt-skel" />}
  </section>;
}

function RagChip({ rag }: { rag: Rag }) { return <i className={ragChip(rag)}>{RAGS[rag]}</i> }

/** A new report: pick the version to compare with, the RAG and the summary on the left; the preview on the right follows the plan. */
function Draft({ plan, lastAt, onSaved, saves }: { plan: string; lastAt: number | null; onSaved: (m: SavedMeta) => void; saves: ReactNode }) {
  const edit = useCanEdit();
  const { S, C } = usePlan(), raidOn = useRaidOn(), decOn = useDecOn();
  const [draft, setDraft] = useState(() => readDraft(plan)), pick = draft.since;
  const keep = (p: Partial<DraftState>) => { const n = { ...draft, ...p }; setDraft(n); SS.set(K.rptDraft(person.get(), plan), JSON.stringify(n)) };
  const [got, setGot] = useState<{ all: Version[]; now: number } | null>(null), [bad, setBad] = useState<number[]>([]);
  // A version that failed to load drops out of the list, so the default falls back to another (or none) instead of waiting.
  const vs = got ? got.all.filter(x => !bad.includes(x.id)) : null;
  const [base, setBase] = useState<{ vid: number; S: Plan; C: Computed } | null>(null);
  // The RAG starts from the plan (late or blocked work red, at risk amber) until the PM picks one.
  const suggested = useMemo(() => planRag(C), [C]), rag = draft.rag ?? suggested, summary = draft.summary, withBurn = draft.burn, withRm = draft.rm;
  const [busy, setBusy] = useState(false);
  // The server's today, as the Calendar uses: none without a sign-in, and then no sprints either.
  const sl = sprints.use(), day = calendar.use()?.today ?? '', sprint = useMemo(() => (sl?.sprints.length && day ? currentSprint(sl.sprints, day) : null), [sl, day]);
  const burn = useBurn(withBurn ? sprint : null, day, 'sp');
  useEffect(() => {
    let live = true;
    api<Version[]>('GET', `/api/plans/${encodeURIComponent(plan)}/versions?limit=2000`).then(r => { if (live) setGot({ all: r, now: Date.now() / 1000 }) })
      .catch((e: Error) => { if (live) { setGot({ all: [], now: 0 }); toast('Couldn\'t load the versions: ' + e.message) } });
    return () => { live = false };
  }, [plan]);
  const since = got && vs ? (pick !== null && !bad.includes(pick) ? pick : defaultSince(vs, lastAt, got.now)) : null;
  useEffect(() => {
    if (since === null) return;
    let live = true;
    api<{ data: unknown }>('GET', `/api/plans/${encodeURIComponent(plan)}/versions/${since}`).then(v => {
      const B = norm(v.data);
      if (!B) throw new Error('that version could not be read');
      if (live) setBase({ vid: since, S: B, C: planCalc(B) });
    }).catch((e: Error) => { if (live) { setBad(b => [...b, since]); toast('Couldn\'t load that version, so the report compares with another: ' + e.message) } });
    return () => { live = false };
  }, [plan, since]);
  const ready = vs !== null && (since === null || base?.vid === since);
  const b = ready && since !== null ? base : null;
  const plain = useMemo(() => !ready ? null : b ? buildReport(b.S, S, { raid: raidOn, dec: decOn }, b.C, C) : buildReport(S, S, { raid: raidOn, dec: decOn }, C, C),
    [ready, b, S, C, raidOn, decOn]);
  const rmOn = useRmOn(), rm = rmOn && S.roadmap?.lanes.length ? S.roadmap : null;
  const roadmap = useMemo(() => (withRm && rm ? showRoadmap(S, C, rm, C.T, { view: S.rmView, dec: decOn, drop: true }) : null), [withRm, rm, S, C, decOn]);
  const data = useMemo(() => { const d = plain && withBurn && burn ? { ...plain, burn } : withBurn && burn === undefined ? null : plain; return d && roadmap ? { ...d, roadmap } : d }, [plain, withBurn, burn, roadmap]);
  const v = vs?.find(x => x.id === since), sinceMeta = v ? { vid: v.id, ts: v.ts, note: v.note } : null;
  // Members with "Members view only" (#429) build and print a report but don't save one.
  const mayChange = usePlanModCan('reports');
  const save = async () => {
    if (!data) return;
    setBusy(true);
    try {
      await flush();
      const sum = summary.trim();
      const m = await saveReport(plan, { rag, summary: sum, since_vid: since, data: { report: data, since: sinceMeta, links: freezeLinks(sum, S, C) } });
      toast('Report saved.');
      SS.del(K.rptDraft(person.get(), plan));
      onSaved(m);
    } catch (e) { toast('Couldn\'t save the report: ' + (e as Error).message) } finally { setBusy(false) }
  };
  return <>
    <aside className="rpt-side" aria-label="Reports">
      <section className="rpt-tools" aria-labelledby="rpt-new-h">
        <h3 className="rpt-fh" id="rpt-new-h">New report</h3>
        <label className="field"><span id="rpt-since-l">Compare with</span>
          {vs?.length ? <Select id="rpt-since" aria-labelledby="rpt-since-l" value={String(since ?? '')} onChange={x => keep({ since: Number(x) })} options={vs.map(x => ({ v: String(x.id), l: vName(x) }))} />
            : <span className="muted">{vs ? 'No saved versions yet: the report compares the plan with itself.' : 'Loading…'}</span>}
          <span className="hint">The report lists what changed since this version.</span></label>
        <FieldGroup label="Overall status" labelId="rpt-rag-l">
          <Segmented aria-labelledby="rpt-rag-l" id="rpt-rag" attr="data-rag" value={rag} onPick={r => keep({ rag: r })} choices={RAG_KEYS.map(k => ({ v: k, label: RAGS[k] }))} />
          <span className="hint" id="rpt-rag-hint">{rag === suggested ? 'Suggested from the plan: red for blocked or late work, amber for work at risk.' : `The plan suggests ${RAGS[suggested]}.`}</span></FieldGroup>
        {sprint && sprint.start <= day ? <CheckRow cls="ckf" id="rpt-burn" checked={withBurn} onChange={on => keep({ burn: on })}
          inner={<span>{`Sprint burndown: ${sprint.name}`}<span className="hint">The plan's tasks in the sprint, day by day.</span></span>} /> : null}
        {rm ? <CheckRow cls="ckf" id="rpt-rm" checked={withRm} onChange={on => keep({ rm: on })}
          inner={<span>High-level roadmap<span className="hint">The plan's roadmap for stakeholders, read only.</span></span>} /> : null}
        <label className="field">Summary
          <LinkTextArea id="rpt-sum" aria-label="Summary" value={summary} placeholder="Where the plan stands, in a few sentences for leadership. Type # to link an item" onType={s => keep({ summary: s })} /></label>
        {mayChange ? <div className="rpt-act">{edit ? <button className="btn pri" id="rpt-save" disabled={!data || busy} onClick={() => void save()}><Ico n="check" />Save report</button> : null}
          <span className="hint">Saved, it stays as it is now, even after the plan changes.</span></div>
          : <p className="hint" id="rpt-ro">Only PMs and admins save reports. You can print this one.</p>}
      </section>
      {saves}
    </aside>
    <Stage label="Preview" note={<span className="hint">Updates as you type and as the plan changes.</span>}>
      {data ? <ReportDoc d={data} rag={rag} summary={summary} since={sinceMeta} /> : null}</Stage>
  </>;
}

/** A saved report, read-only, as it was saved, with Archive (or Restore) and Delete. */
function SavedView({ plan, id, back, saves, onChange, onGone }: { plan: string; id: number; back: () => void; saves: ReactNode; onChange: (m: SavedMeta) => void; onGone: (id: number) => void }) {
  const [r, setR] = useState<Saved | null>(null), [bad, setBad] = useState(''), [busy, setBusy] = useState(false), mayChange = usePlanModCan('reports');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    getReport(plan, id).then(x => { if (live) setR(x) }).catch((e: Error) => { if (live) setBad('Couldn\'t open that report: ' + e.message) });
    return () => { live = false };
  }, [plan, id, tries]);
  const retry = () => { setBad(''); setTries(t => t + 1) };
  const archive = async (on: boolean) => {
    setBusy(true);
    try {
      const m = await archiveReport(plan, id, on);
      setR(x => x && { ...x, archived: m.archived });
      onChange(m);
      toast(on ? 'Report archived.' : 'Report restored.');
    } catch (e) { toast('Couldn\'t change that report: ' + (e as Error).message) } finally { setBusy(false) }
  };
  const del = async () => {
    setBusy(true);
    try { await deleteReport(plan, id); toast('Report deleted.'); onGone(id) }
    catch (e) { setBusy(false); toast('Couldn\'t delete that report: ' + (e as Error).message) }
  };
  return <>
    <aside className="rpt-side" aria-label="Reports">
      <section className="rpt-tools" aria-labelledby="rpt-ro-h">
        <button className="btn sm" id="rpt-back" onClick={back}><Ico n="chev-left" />New report</button>
        <h3 className="rpt-fh" id="rpt-ro-h">Saved report</h3>
        {r ? <p className="hint" id="rpt-saved-by">{`Saved ${dtFmt(r.ts)}${r.user ? ' by ' + r.user : ''}. Read-only.${r.archived ? ' Archived.' : ''}`}</p> : null}
        {r && mayChange ? <div className="rpt-act">
          <button className="btn sm" id="rpt-arch" disabled={busy} onClick={() => void archive(!r.archived)}><Ico n={r.archived ? 'undo' : 'archive'} />{r.archived ? 'Restore' : 'Archive'}</button>
          <Arm className="btn sm danger" id="rpt-del" icon="trash" tip="Delete this report for good" label="Delete" armed="Click again to delete" disabled={busy} onFire={() => void del()} />
        </div> : null}
      </section>
      {saves}
    </aside>
    <Stage label="Saved report" note={<span className="hint">As it was sent.</span>}>
      {r ? <ReportDoc d={r.data.report} rag={r.rag} summary={r.summary} since={r.data.since} links={r.data.links} /> : bad ? <ErrorRetry onRetry={retry}>{bad}</ErrorRetry> : null}</Stage>
  </>;
}

function Rows({ rows, heads }: { rows: ReportRow[]; heads: string[] }) {
  const { C } = usePlan();
  return <table className="rpt-tbl"><thead><tr>{heads.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map(x => <tr key={x.type + x.id}>
      <td className="rpt-lbl">{(x.type === 'obj' || x.type === 'feat') && C.map[x.id] ? <button type="button" className="lnk inl" data-go={x.id} onClick={() => go(x.id)}>{x.label}</button> : x.label}</td><td className="rpt-nm">{x.name}</td><td className="rpt-own">{x.owner}</td><td className="rpt-note">{x.note}</td></tr>)}</tbody></table>;
}

/** A section: its heading and count over its rows, or one quiet line when it has none. */
function Sec({ id, title, n, none, children }: { id: string; title: string; n?: number; none?: string; children: ReactNode }) {
  if (n === 0 && none) return <section className="rpt-sec rpt-quiet" id={'rpt-' + id}><h4>{title}</h4><Empty>{none}</Empty></section>;
  return <section className="rpt-sec" id={'rpt-' + id}><h4>{title}{n !== undefined ? <Count n={n} /> : null}</h4>{children}</section>;
}

/** The report itself, the part that prints. */
function ReportDoc({ d, rag, summary, since, links }: { d: ReportData; rag: Rag; summary: string; since: Frozen['since']; links?: Frozen['links'] }) {
  const p = d.progress, sum = summary.trim();
  const S = (id: string, title: string, rows: ReportRow[], note: string, none: string) =>
    <Sec id={id} title={title} n={rows.length} none={none}><Rows rows={rows} heads={['Id', 'Name', 'Owner', note]} /></Sec>;
  return <article className="rpt-doc" id="rpt-doc" aria-label="Report">
    <header className="rpt-dh">
      <h3>{d.title}</h3><p className="muted">{`Status report as of ${longDate(d.asof)} · since ${since ? vName(since) : 'no earlier version'}`}</p>
    </header>
    <div className={'rpt-rag rag ' + rag} id="rpt-ragb">
      <p className="rpt-rl"><span className="rpt-dot" aria-hidden="true"></span>{`Overall status: ${RAGS[rag]}`}</p>
      {sum ? <p className="rpt-sum" id="rpt-summary"><LinkText text={sum} frozen={links} /></p> : null}
    </div>
    <Sec id="progress" title="Overall progress">
      <div className="rpt-prog"><strong className="rpt-pct">{`${p.pct}%`}</strong>
        <Meter className="rpt-bar" tone="ok" value={p.pct} max={100} label={`${p.pct}% of tasks done`} /></div>
      <p id="rpt-prog">{`${p.pct}% done: ${p.done} of ${pl(p.tasks, 'task')} done, ${p.doing} in progress, ${p.blocked} blocked, ${p.todo} not started. ${p.msDone} of ${pl(p.ms, 'milestone')} reached, ${p.extDone} of ${pl(p.ext, 'external item')} delivered.`}</p>
    </Sec>
    {S('finished', 'Finished', d.finished, 'Finished', 'Nothing finished since.')}
    {S('slipped', 'Slipped', d.slipped, 'What moved', 'Nothing moved later.')}
    {S('ms', 'Late, at-risk and held-up milestones', d.milestones, 'Why', 'No milestone is late, at risk or held up by late work.')}
    {S('ext', 'Late, at-risk and held-up external items', d.externals, 'Why', 'No external item is late, at risk or held up by late work.')}
    {d.groups ? S('grp', 'Late and at-risk objectives and features', d.groups, 'Why', 'No objective or feature is late or at risk.') : null}
    {S('added', 'Added', d.added, 'Kind', 'Nothing added.')}
    {S('removed', 'Removed', d.removed, 'Kind', 'Nothing removed.')}
    {d.roadmap ? <Sec id="roadmap" title="High-level roadmap"><RoadmapChart v={d.roadmap} /></Sec> : null}
    {d.burn ? <Sec id="burn" title={`Sprint burndown: ${d.burn.sprint}`}><BurnView b={d.burn} mode="down" plan={d.title} /></Sec> : null}
    {d.raid ? <Sec id="raid" title="Risks & issues" n={d.raid.open} none="No open entries.">
      <p className="muted">{`${d.raid.open} open, ${d.raid.added} new since, ${d.raid.overdue} overdue.`}</p><Rows rows={d.raid.rows} heads={['Type', 'Risk or issue', 'Owner', 'Due']} /></Sec> : null}
    {d.decisions ? <Sec id="dec" title="Decisions made" n={d.decisions.length} none="No decisions made since."><Rows rows={d.decisions} heads={decHeads(d.decisions)} /></Sec> : null}
  </article>;
}
