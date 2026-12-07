// The Status report (#332): the open plan's one-page report in the main area (view state `report`) while its module is
// on. The saved reports on the left; on the right either a new report (Since picker, RAG, summary, Save, and the
// report as it stands) or a saved one, read-only as it was sent. Print shows only the report (report.css).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { norm } from '../model/core';
import { planCalc } from '../model/compute';
import { buildReport, defaultSince, RAGS, type Rag, type ReportData, type ReportRow } from '../model/report';
import type { Computed, Plan } from '../model/types';
import { api } from '../state/api';
import { useDecOn } from '../state/decisions';
import { usePlan, useStore } from '../state/hooks';
import { useRaidOn } from '../state/raid';
import { getReport, listReports, saveReport, type Frozen, type Saved, type SavedMeta } from '../state/report';
import { dtFmt, flush, toast } from '../state/store';
import { Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { baseName } from './Baseline';
import { AppBarStart } from './Main';

interface Version { id: number; ts: number; note: string }
const RAG_KEYS = Object.keys(RAGS) as Rag[];
const longDate = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const vName = (v: { note: string; ts: number }) => `${baseName(v.note)}, ${dtFmt(v.ts)}`;

export function Report({ plan }: { plan: string }) {
  const title = useStore(s => s.plan.S.title);
  const [list, setList] = useState<SavedMeta[] | null>(null), [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    listReports(plan).then(r => { if (live) setList(r) }).catch((e: Error) => { if (live) { setList([]); toast('Couldn\'t load the saved reports: ' + e.message) } });
    return () => { live = false };
  }, [plan]);
  const saved = (m: SavedMeta) => { setList(l => [m, ...l ?? []]); setOpen(m.id) };
  return <main className={'main rpts' + (open !== null ? ' has-sel' : '')} id="rpt">
    <header className="appbar">
      <AppBarStart />
      <h2 className="dec-h" id="rpt-h">Status report</h2><span className="dec-pn muted">{title}</span>
      <span className="grow"></span>
      <button className="btn" id="rpt-print" onClick={() => window.print()}><Ico n="printer" /><span className="bl">Print or save as PDF</span></button>
    </header>
    <div className="rpt-body">
      <section className="rpt-list" aria-labelledby="rpt-saved-h">
        <button className={'btn' + (open === null ? ' pri' : '')} id="rpt-new" aria-current={open === null ? 'true' : undefined} onClick={() => setOpen(null)}><Ico n="plus" />New report</button>
        <h3 className="rpt-lh" id="rpt-saved-h">Saved reports</h3>
        {list === null ? <p className="dec-none">Loading…</p> : list.length ? <ul className="dec-ul" id="rpt-ul">{list.map(m => <li key={m.id}>
          <button className={'dec-row' + (m.id === open ? ' on' : '')} data-rpt={m.id} aria-current={m.id === open ? 'true' : undefined} onClick={() => setOpen(m.id)}>
            <span className="dec-rt">{dtFmt(m.ts)}</span>
            <span className="dec-rm"><RagChip rag={m.rag} />{m.user ? <span>{m.user}</span> : null}</span>
          </button></li>)}</ul>
          : <p className="dec-none" id="rpt-none">No saved reports yet. Save one to keep it as it was sent.</p>}
      </section>
      {open !== null ? <SavedView key={open} plan={plan} id={open} back={() => setOpen(null)} />
        : list ? <Draft plan={plan} lastAt={list[0]?.at_vid ?? null} onSaved={saved} /> : <section className="rpt-pane" />}
    </div>
  </main>;
}

function RagChip({ rag }: { rag: Rag }) { return <i className={'chip rag ' + rag}>{RAGS[rag]}</i> }

/** A new report: pick the version to compare with, the RAG and the summary; the report below follows the plan. */
function Draft({ plan, lastAt, onSaved }: { plan: string; lastAt: number | null; onSaved: (m: SavedMeta) => void }) {
  const { S, C } = usePlan(), raidOn = useRaidOn(), decOn = useDecOn();
  const [got, setGot] = useState<{ all: Version[]; now: number } | null>(null), [pick, setPick] = useState<number | null>(null), [bad, setBad] = useState<number[]>([]);
  // A version that failed to load drops out of the list, so the default falls back to another (or none) instead of waiting.
  const vs = got ? got.all.filter(x => !bad.includes(x.id)) : null;
  const [base, setBase] = useState<{ vid: number; S: Plan; C: Computed } | null>(null);
  const [rag, setRag] = useState<Rag>('green'), [summary, setSummary] = useState(''), [busy, setBusy] = useState(false);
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
  const data = useMemo(() => !ready ? null : b ? buildReport(b.S, S, { raid: raidOn, dec: decOn }, b.C, C) : buildReport(S, S, { raid: raidOn, dec: decOn }, C, C),
    [ready, b, S, C, raidOn, decOn]);
  const v = vs?.find(x => x.id === since), sinceMeta = v ? { vid: v.id, ts: v.ts, note: v.note } : null;
  const save = async () => {
    if (!data) return;
    setBusy(true);
    try {
      await flush();
      const m = await saveReport(plan, { rag, summary: summary.trim(), since_vid: since, data: { report: data, since: sinceMeta } });
      toast('Report saved.');
      onSaved(m);
    } catch (e) { toast('Couldn\'t save the report: ' + (e as Error).message) } finally { setBusy(false) }
  };
  return <section className="rpt-pane" aria-label="New report">
    <div className="rpt-tools">
      <label className="field" id="rpt-since-l">Since
        {vs?.length ? <Select id="rpt-since" aria-labelledby="rpt-since-l" value={String(since ?? '')} onChange={x => setPick(Number(x))} options={vs.map(x => ({ v: String(x.id), l: vName(x) }))} />
          : <span className="muted">{vs ? 'No saved versions yet: the report compares the plan with itself.' : 'Loading…'}</span>}</label>
      <div className="field" id="rpt-rag-l">Status
        <Segmented aria-labelledby="rpt-rag-l" id="rpt-rag" attr="data-rag" value={rag} onPick={setRag} choices={RAG_KEYS.map(k => ({ v: k, label: RAGS[k] }))} /></div>
      <label className="field">Summary
        <textarea id="rpt-sum" value={summary} placeholder="Where the plan stands, in a few sentences for leadership" onChange={e => setSummary(e.target.value)} /></label>
      <div className="rpt-act"><button className="btn pri" id="rpt-save" disabled={!data || busy} onClick={() => void save()}><Ico n="check" />Save report</button>
        <span className="hint">A saved report is kept as it is now, even after the plan changes.</span></div>
    </div>
    {data ? <ReportDoc d={data} rag={rag} summary={summary} since={sinceMeta} /> : <p className="dec-none">Loading…</p>}
  </section>;
}

/** A saved report, read-only, as it was saved. */
function SavedView({ plan, id, back }: { plan: string; id: number; back: () => void }) {
  const [r, setR] = useState<Saved | null>(null), [bad, setBad] = useState('');
  useEffect(() => {
    let live = true;
    getReport(plan, id).then(x => { if (live) setR(x) }).catch((e: Error) => { if (live) setBad('Couldn\'t open that report: ' + e.message) });
    return () => { live = false };
  }, [plan, id]);
  return <section className="rpt-pane" aria-label="Saved report">
    <div className="rpt-tools rpt-ro"><button className="btn sm" id="rpt-back" onClick={back}><Ico n="chev-left" />New report</button>
      {r ? <span className="hint" id="rpt-saved-by">{`Saved ${dtFmt(r.ts)}${r.user ? ' by ' + r.user : ''}. Read-only.`}</span> : null}</div>
    {r ? <ReportDoc d={r.data.report} rag={r.rag} summary={r.summary} since={r.data.since} /> : <p className="dec-none">{bad || 'Loading…'}</p>}
  </section>;
}

function Rows({ rows, none }: { rows: ReportRow[]; none: string }) {
  return rows.length ? <ul className="rpt-rows">{rows.map(x => <li key={x.type + x.id}>
    <span className="rpt-lbl">{x.label}</span><span className="rpt-nm">{x.name}</span>
    {x.owner ? <span className="muted">{x.owner}</span> : null}{x.note ? <span className="rpt-note">{x.note}</span> : null}</li>)}</ul>
    : <p className="muted rpt-empty">{none}</p>;
}

function Sec({ id, title, n, children }: { id: string; title: string; n?: number; children: ReactNode }) {
  return <section className="rpt-sec" id={'rpt-' + id}><h4>{title}{n !== undefined ? <span className="rlt">{String(n)}</span> : null}</h4>{children}</section>;
}

/** The report itself, the part that prints. */
function ReportDoc({ d, rag, summary, since }: { d: ReportData; rag: Rag; summary: string; since: Frozen['since'] }) {
  const p = d.progress;
  return <article className="rpt-doc" id="rpt-doc" aria-label="Report">
    <header className="rpt-dh">
      <div><h3>{d.title}</h3><p className="muted">{`Status report as of ${longDate(d.asof)} · since ${since ? vName(since) : 'no earlier version'}`}</p></div>
      <RagChip rag={rag} />
    </header>
    {summary.trim() ? <p className="rpt-sum" id="rpt-summary">{summary.trim()}</p> : null}
    <Sec id="progress" title="Overall progress">
      <div className="rpt-bar" role="img" aria-label={`${p.pct}% of tasks done`}><span style={{ width: `${p.pct}%` }} /></div>
      <p id="rpt-prog">{`${p.pct}% done: ${p.done} of ${p.tasks} tasks done, ${p.doing} in progress, ${p.blocked} blocked, ${p.todo} not started. ${p.msDone} of ${p.ms} milestones reached, ${p.extDone} of ${p.ext} externals delivered.`}</p>
    </Sec>
    <Sec id="finished" title="Finished" n={d.finished.length}><Rows rows={d.finished} none="Nothing finished since." /></Sec>
    <Sec id="slipped" title="Slipped" n={d.slipped.length}><Rows rows={d.slipped} none="Nothing moved later." /></Sec>
    <Sec id="added" title="Added" n={d.added.length}><Rows rows={d.added} none="Nothing added." /></Sec>
    <Sec id="removed" title="Removed" n={d.removed.length}><Rows rows={d.removed} none="Nothing removed." /></Sec>
    <Sec id="ms" title="Late and at-risk milestones" n={d.milestones.length}><Rows rows={d.milestones} none="No milestone is late or at risk." /></Sec>
    <Sec id="ext" title="Late and at-risk externals" n={d.externals.length}><Rows rows={d.externals} none="No external is late or at risk." /></Sec>
    {d.raid ? <Sec id="raid" title="Risks & issues" n={d.raid.open}>
      <p className="muted">{`${d.raid.open} open, ${d.raid.added} new since, ${d.raid.overdue} overdue.`}</p><Rows rows={d.raid.rows} none="No open entries." /></Sec> : null}
    {d.decisions ? <Sec id="dec" title="Decisions made" n={d.decisions.length}><Rows rows={d.decisions} none="No decisions made since." /></Sec> : null}
  </article>;
}
