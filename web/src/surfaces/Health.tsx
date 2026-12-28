// Team health check (#405): a team's pulse rounds, shown in the main area instead of the plan (view state `tool`),
// behind a sign-in and while its module is on. The open round to answer (or a form to start one), then the trend of
// closed rounds as a bar chart in plain SVG like Velocity's (its classes and helpers), or the same as a table.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { DUP_QUESTION, dupQuestion, MAX_QUESTIONS, MIN_ANSWERS, QUESTION_LEN, questionCols } from '../../../shared/pulse';
import { chartLabel } from '../model/velocity';
import { api } from '../state/api';
import { answerRound, closeRound, deleteRound, pickPulseTeam, pulse, pulseErr, pulseTeam, reopenRound, retryPulse, saveQuestions, showHealth, startRound, type Pulse, type Round } from '../state/pulse';
import { sprintTitle, type Sprints } from '../state/sprints';
import { toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { DialogShell, focusCancel } from '../ui/Dialog';
import { FieldErr, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { IconButton, Segmented } from '../ui/controls';
import { Item } from '../ui/menus';
import { Card, Empty, ErrorRetry, FieldGroup, Meta, RowMenu, SectionHead, Skeleton, Toolbar } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { ToolPage } from './ToolPage';
import { when } from './Retro';

const SCALE = ['1', '2', '3', '4', '5'] as const;
/** Closed rounds the trend shows, newest last. */
const TREND = 12;

/** The sidebar's Health check button, under Standup's. */
export function HealthButton({ on }: { on: boolean }) {
  return <Tip tip="Your team's pulse survey" side="right"><button className={'rli rail-cal rail-pk' + (on ? ' on' : '')} id="hc-btn" aria-current={on ? 'page' : undefined} onClick={showHealth}>
    <Ico n="status" /><span className="rln">Health check</span><span className="rlt"></span>
  </button></Tip>;
}

export function Health() {
  const d = pulse.use(), err = pulseErr.use(), team = pulseTeam.use(), p = people.use(), [edit, setEdit] = useState(false);
  const teams = p?.me.role === 'admin' ? p.teams : p?.team ? [p.team] : [];
  return <ToolPage id="health" className="hck" icon="status" title="Health check" narrow>
      <Toolbar>
        {p?.me.role === 'admin' && teams.length ? <Select id="hc-team" aria-label="Team" value={team || String(p?.me.team_id ?? '')} onChange={v => pickPulseTeam(v === String(p?.me.team_id) ? '' : v)}
          options={teams.map(t => ({ v: String(t.id), l: t.name }))} /> : <h3 className="sec-h">{d?.team ?? p?.team?.name ?? ''}</h3>}
        <span className="grow"></span>
        {d?.can_manage ? <button className="btn sm" id="hc-qs" onClick={() => setEdit(true)}><Ico n="pencil" />Questions</button> : null}
      </Toolbar>
      {!d ? (p && p.me.team_id === null && !team ? <Empty id="hc-noteam" icon="users">Health checks are per team; you're not on one.</Empty>
        : err ? <ErrorRetry id="hc-err" retryId="hc-retry" onRetry={retryPulse}>{`Couldn't load the health check: ${err}`}</ErrorRetry> : <Skeleton label="Loading the health check" />) : <>
        {d.open ? <OpenRound key={d.open.id} r={d.open} size={d.team_size} manage={d.can_manage} mine={p?.me.team_id === d.team_id} /> : <Start d={d} />}
        <Trend rounds={d.rounds} d={d} />
      </>}
    {d ? <QuestionsDialog open={edit} d={d} onClose={() => setEdit(false)} /> : null}
  </ToolPage>;
}

/** Start a round: the hero, and its form in a dialog. */
function Start({ d }: { d: Pulse }) {
  const [open, setOpen] = useState(false);
  return <section className="pk-hero" aria-labelledby="hc-hero-h">
    <h2 id="hc-hero-h">How is the team doing?</h2>
    {/* Says what others see, no more (#682): the page shows no one's scores, but an admin's backup holds them by person. */}
    <p>{`Everyone scores ${d.questions.length} ${d.questions.length === 1 ? 'statement' : 'statements'} from 1 to 5. The page shows no one's scores: the team sees how many answered and, once the round is closed with at least ${MIN_ANSWERS} answers, only the averages. An admin's backup of the team data does hold each person's answers.`}</p>
    <div className="pk-start"><button className="btn pri lg" id="hc-new" onClick={() => setOpen(true)}><Ico n="plus" />Start round</button></div>
    <DialogShell open={open} onClose={() => setOpen(false)} className="ooo-dlg" id="hc-start" labelledBy="hc-start-h" describedBy="hc-start-p" dismiss="backdrop">
      {open ? <StartForm d={d} onClose={() => setOpen(false)} /> : null}
    </DialogShell>
  </section>;
}

/** For one of the team's sprints when the Calendar is on, else under a free name. */
function StartForm({ d, onClose }: { d: Pulse; onClose: () => void }) {
  const p = people.use(), calOn = moduleOn(p, 'calendar'), [sp, setSp] = useState<Sprints | null>(null);
  useEffect(() => {
    if (!calOn) return;
    let live = true;
    api<Sprints>('GET', '/api/sprints?team=' + d.team_id).then(r => { if (live) setSp(r) }, (e: Error) => toast('Couldn\'t load the sprints: ' + e.message));
    return () => { live = false };
  }, [calOn, d.team_id]);
  const sprints = calOn && sp?.team_id === d.team_id ? [...sp.sprints].reverse() : [];
  const [name, setName] = useState(''), [sprint, setSprint] = useState('name'), [busy, setBusy] = useState(false);
  const def = `Health check, ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    void startRound(sprint !== 'name' ? { sprint_id: Number(sprint) } : { name: name.trim() || def, team_id: d.team_id }).then(ok => { if (ok) onClose(); else setBusy(false) });
  };
  return <>
    <h2 id="hc-start-h">Start a round</h2>
    <p id="hc-start-p">The round asks the team's current questions and stays open until you close it.</p>
    <form onSubmit={submit}>
      {sprints.length ? <label className="field">Sprint<Select id="hc-sprint" value={sprint} onChange={setSprint}
        options={[{ v: 'name', l: 'No sprint: name it' }, ...sprints.map(s => ({ v: String(s.id), l: sprintTitle(s) }))]} /></label> : null}
      {sprint === 'name' ? <label className="field">Name<input id="hc-name" maxLength={120} placeholder={def} value={name} onChange={e => setName(e.target.value)} /></label> : null}
      <div className="btns"><span className="grow"></span>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" id="hc-go" type="submit" disabled={busy}><Ico n="plus" />Start round</button>
      </div>
    </form>
  </>;
}

/** Delete round asks first; its dialog closes once the round is gone (an open round's answers, or a closed one's place
 * in the trend, #680). */
function DeleteRound({ r, open, onClose }: { r: Round; open: boolean; onClose: () => void }) {
  const [gone, setGone] = useState(false);
  const del = () => { setGone(true); void deleteRound(r.id).then(ok => { setGone(false); if (ok) onClose() }) };
  return <DialogShell open={open} onClose={onClose} dismiss="backdrop" labelledBy="hc-del-h" onOpenAutoFocus={focusCancel} id="hc-del-dlg" className="sm">
    <h2 id="hc-del-h">{`Delete ${r.name}?`}</h2>
    <p>{`Its answers go with it${r.closed !== null ? ', and it leaves the trend' : ''}. This can't be undone.`}</p>
    <div className="btns"><button className="btn danger" type="button" id="hc-del-ok" disabled={gone} onClick={del}><Ico n="trash" />Delete round</button><button className="btn" type="button" onClick={onClose}>Cancel</button></div>
  </DialogShell>;
}

/** Close round asks first (#680), saying how many of the team answered and whether that's enough for averages; Reopen
 * in the trend's table takes it back. */
function CloseRound({ r, size, open, onClose }: { r: Round; size: number; open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const close = () => { setBusy(true); void closeRound(r.id).then(ok => { setBusy(false); if (ok) onClose() }) };
  return <DialogShell open={open} onClose={onClose} dismiss="backdrop" labelledBy="hc-close-h" onOpenAutoFocus={focusCancel} id="hc-close-dlg" className="sm">
    <h2 id="hc-close-h">{`Close ${r.name}?`}</h2>
    <p>{`${r.answers} of ${size} answered. ` + (r.answers < MIN_ANSWERS ? `Averages show only once at least ${MIN_ANSWERS} people answered, so this round will show none.`
      : 'The team then sees the averages, and answers can no longer change.') + ' A closed round can be reopened from the trend\'s table.'}</p>
    <div className="btns"><button className="btn pri" type="button" id="hc-close-ok" disabled={busy} onClick={close}><Ico n="lock" />Close round</button><button className="btn" type="button" onClick={onClose}>Cancel</button></div>
  </DialogShell>;
}

function OpenRound({ r, size, manage, mine }: { r: Round; size: number; manage: boolean; mine: boolean }) {
  const [ask, setAsk] = useState(false), [closing, setClosing] = useState(false);
  const answer = () => r.questions.map((_, i) => String(r.mine?.[i] ?? '')), saved = r.mine?.join() ?? '';
  const [s, setS] = useState<string[]>(answer), [was, setWas] = useState(saved), [busy, setBusy] = useState(false);
  // Your answer changed under the form (sent from another tab or device): show that one (#679).
  if (saved !== was) { setWas(saved); setS(answer()) }
  const full = s.every(Boolean), keys = questionCols(r.questions);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !full) return;
    setBusy(true);
    void answerRound(r.id, s.map(Number)).then(ok => { setBusy(false); if (ok) toast('Thanks, your answer is in.') });
  };
  return <Card as="form" id="hc-open" onSubmit={submit} aria-labelledby="hc-open-h">
    <SectionHead headingId="hc-open-h" title={`${r.name} · open`}><Meta as="span" id="hc-count">{`${r.answers} of ${size} answered`}</Meta>
      {/* Delete stays out of the row of answer and Close round, in the round's ⋯ menu. */}
      {manage ? <RowMenu id="hc-more" triggerId="hc-more-btn" label={`Actions for ${r.name}`} tip="More">
        <Item id="hc-del" className="danger" onSelect={() => setAsk(true)}><Ico n="trash" />Delete round…</Item>
      </RowMenu> : null}</SectionHead>
    {mine ? <p className="hint" id="hc-who">{`1: not at all, 5: completely. You can change your answer until the round is closed. The team sees how many answered and, once it's closed with at least ${MIN_ANSWERS} answers, the averages; an admin's backup holds your answer with your name.`}</p> : null}
    {mine ? r.questions.map((q, i) => <FieldGroup className="hc-q" key={keys[i]} label={q} labelId={`hc-q${i}`}>
      <Segmented aria-labelledby={`hc-q${i}`} attr="data-score" value={s[i] ?? ''} onPick={v => setS(xs => xs.map((x, j) => j === i ? v : x))}
        choices={SCALE.map(v => ({ v, label: v, tip: v === '1' ? 'Not at all' : v === '5' ? 'Completely' : undefined }))} />
    </FieldGroup>) : <p className="hint">Only the team's people answer its health check.</p>}
    <div className="btns">
      {mine ? <button className="btn pri" id="hc-send" type="submit" disabled={busy || !full}><Ico n="check" />{r.mine ? 'Update answer' : 'Send answer'}</button> : null}
      {r.can_close ? <button className="btn" type="button" id="hc-close" onClick={() => setClosing(true)}><Ico n="lock" />Close round…</button> : null}
    </div>
    <DeleteRound r={r} open={ask} onClose={() => setAsk(false)} />
    <CloseRound r={r} size={size} open={closing} onClose={() => setClosing(false)} />
  </Card>;
}

/** The questions the closed rounds shown asked, one asked twice in a round counted as two, as the table lists them. */
const colsOf = (shown: Round[]) => [...new Set(shown.flatMap(r => questionCols(r.questions)))];
/** One question's average, or the average of all, per closed round. */
const avgOf = (r: Round, q: string) => {
  const cols = questionCols(r.questions), xs = (r.scores ?? []).filter((x, i): x is number => x !== null && (q === 'all' || cols[i] === q));
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : null;
};

function Trend({ rounds, d }: { rounds: Round[]; d: Pulse }) {
  const [q, setQ] = useState('all'), [table, setTable] = useState(false);
  const shown = rounds.slice(0, TREND).reverse(), qs = colsOf(shown), asks = (x: string) => d.questions.includes(x), pick = qs.includes(q) ? q : 'all';
  // A round closed with too few answers shows no averages: a gap in the chart, dashes in the table (#680).
  const few = shown.some(r => r.answers < MIN_ANSWERS);
  return <section className="vel" aria-labelledby="hc-trend-h">
    <SectionHead className="vel-hd" title="Trend" headingId="hc-trend-h">
      {shown.length ? <Select id="hc-q" aria-label="Question" value={pick} onChange={setQ} options={[{ v: 'all', l: 'All questions' }, ...qs.filter(asks).map(x => ({ v: x, l: x })), ...qs.filter(x => !asks(x)).map(x => ({ v: x, l: `${x} (earlier rounds)` }))]} /> : null}
      {shown.length ? <Segmented aria-label="Show trend as" attr="data-hc-as" value={table ? 'table' : 'chart'} onPick={v => setTable(v === 'table')}
        choices={[{ v: 'chart', label: 'Chart' }, { v: 'table', label: 'Table' }]} /> : null}
    </SectionHead>
    {!shown.length ? <p className="hint" id="hc-none">The trend shows once a round is closed.</p> : table ? <TrendTable shown={shown} qs={qs} d={d} />
      : <Chart shown={shown} q={pick} />}
    {few ? <p className="hint" id="hc-few">{`A round answered by fewer than ${MIN_ANSWERS} people shows no averages: with so few, they would give people's scores away.`}</p> : null}
    {shown.length && !table && (d.can_manage || shown.some(r => r.can_close)) ? <p className="hint" id="hc-manage">Reopen or delete a closed round from the Table.</p> : null}
  </section>;
}

const W = 640, H = 200, LEFT = 28, BOTTOM = 28, TOP = 8, CHAR = 7.5;
function Chart({ shown, q }: { shown: Round[]; q: string }) {
  const fig = useRef<HTMLElement>(null), [w, setW] = useState(W);
  useLayoutEffect(() => {
    const el = fig.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(LEFT * 8, Math.floor(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const y = (n: number) => TOP + (H - TOP - BOTTOM) * (1 - n / 5), band = (w - LEFT) / shown.length, bar = Math.max(4, Math.min(28, band - 12));
  const every = Math.max(1, Math.ceil(CHAR * 8 / band));
  return <figure className="vel-fig" ref={fig}>
    <svg className="vel-svg" id="hc-chart" width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`Average score of the last ${shown.length} rounds, 1 to 5. Use Table for the numbers.`}>
      {[1, 2, 3, 4, 5].map(t => <g key={t}><line className="vel-grid" x1={LEFT} x2={w} y1={y(t)} y2={y(t)} /><text className="vel-ax" x={LEFT - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text></g>)}
      {shown.map((r, i) => {
        const v = avgOf(r, q), lbl = chartLabel(r.sprint ?? r.name, Math.floor(band * every / CHAR));
        return <g key={r.id} data-round={r.id}>
          {v !== null ? <rect className="vel-done" x={LEFT + i * band + (band - bar) / 2} y={y(v)} width={bar} height={y(0) - y(v)}><title>{`${r.name}: ${v}`}</title></rect> : null}
          {(shown.length - 1 - i) % every === 0 ? <text className="vel-ax" x={LEFT + i * band + band / 2} y={H - 8} textAnchor="middle">{lbl}</text> : null}
        </g>;
      })}
    </svg>
  </figure>;
}

function TrendTable({ shown, qs, d }: { shown: Round[]; qs: string[]; d: Pulse }) {
  // deleting: the closed round whose Delete question is open.
  const [deleting, setDeleting] = useState<Round | null>(null);
  // A round's ⋯ sits at its name's end, in the pinned Round column, as a person's does in the Capacity table: the
  // question columns scroll sideways under it, so it is in view at any width (#815).
  return <div className="cap-scroll"><table className="cap-t vel-t cal-stack" id="hc-table" aria-label="Average score per question and round">
    <thead><tr><th scope="col" className="cap-who">Round</th><th scope="col">Answers</th>{qs.map(q => <th key={q} scope="col">{q}</th>)}</tr></thead>
    <tbody>{shown.map(r => <tr key={r.id} data-round={r.id}><th scope="row" className="cap-who"><span className="cap-whoi"><span>{r.name + ' '}<Meta as="span">{`· ${when(r.closed ?? r.created)}`}</Meta></span>
      {r.can_close || d.can_manage ? <RowMenu id={`hc-rm-${r.id}`} label={`Actions for ${r.name}`} tip="More">
        {r.can_close ? <Item data-reopen={r.id} disabled={!!d.open} tip={d.open ? `Close ${d.open.name} first: a team has one round open at a time.` : undefined}
          onSelect={() => { void reopenRound(r.id).then(ok => { if (ok) toast(`${r.name} is open again.`) }) }}><Ico n="undo" />Reopen round</Item> : null}
        {d.can_manage ? <Item data-delround={r.id} className="danger" onSelect={() => setDeleting(r)}><Ico n="trash" />Delete round…</Item> : null}
      </RowMenu> : null}</span></th>
      <td data-l="Answers">{r.answers < MIN_ANSWERS ? `${r.answers}, too few for averages` : r.answers}</td>
      {qs.map(q => { const i = questionCols(r.questions).indexOf(q), v = i < 0 ? null : r.scores?.[i] ?? null; return <td key={q} data-l={q}>{v ?? <span className="muted">–</span>}</td> })}</tr>)}</tbody>
  </table>
  {deleting ? <DeleteRound key={deleting.id} r={deleting} open onClose={() => setDeleting(null)} /> : null}</div>;
}

/** The team's PM (or an admin) changes the questions; a round asks those it started with. */
function QuestionsDialog({ open, d, onClose }: { open: boolean; d: Pulse; onClose: () => void }) {
  return <DialogShell open={open} onClose={onClose} dismiss="backdrop" labelledBy="hc-qs-h" id="hc-qs-dlg">
    {open ? <QuestionsForm d={d} onClose={onClose} /> : null}
  </DialogShell>;
}
function QuestionsForm({ d, onClose }: { d: Pulse; onClose: () => void }) {
  const [qs, setQs] = useState(() => d.questions.map((q, i) => ({ k: i, q }))), [busy, setBusy] = useState(false), [n, setN] = useState(d.questions.length), [bad, setBad] = useState(false);
  const dup = bad ? dupQuestion(qs.map(x => x.q)) : -1;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (dupQuestion(qs.map(x => x.q)) >= 0) { setBad(true); return }
    setBusy(true);
    void saveQuestions(d.team_id, qs.map(x => x.q.trim()).filter(Boolean)).then(ok => { setBusy(false); if (ok) { toast('Questions saved. The next round asks them.'); onClose() } });
  };
  const move = (i: number, by: 1 | -1) => setQs(xs => xs.map((x, j) => j === i ? xs[i + by]! : j === i + by ? xs[i]! : x));
  // A question's trend goes by its words, so a reworded one starts over.
  const reworded = d.rounds.length + (d.open ? 1 : 0) > 0 && qs.some(x => x.q.trim() && x.k < d.questions.length && x.q.trim() !== d.questions[x.k]);
  return <form onSubmit={submit}>
    <h2 id="hc-qs-h">{`${d.team}'s questions`}</h2>
    <p className="hint">{`Each is scored 1 to 5. Up to ${MAX_QUESTIONS} questions of ${QUESTION_LEN} characters; one left empty isn't saved. A change applies from the next round.`}</p>
    {qs.map((x, i) => <div className="field" key={x.k}><div className="su-brow">
      <input aria-label={`Question ${i + 1}`} data-q={i} maxLength={QUESTION_LEN} aria-invalid={dup === i ? true : undefined} aria-describedby={dup === i ? 'hc-q-err' : undefined} value={x.q} onChange={e => setQs(xs => xs.map(y => y.k === x.k ? { ...y, q: e.target.value } : y))} />
      <IconButton type="button" icon="arrow-up" className="sm quiet" label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} />
      <IconButton type="button" icon="arrow-down" className="sm quiet" label={`Move question ${i + 1} down`} disabled={i === qs.length - 1} onClick={() => move(i, 1)} />
      <button type="button" className="btn sm" aria-label={`Remove question ${i + 1}`} disabled={qs.length === 1} onClick={() => setQs(xs => xs.filter(y => y.k !== x.k))}><Ico n="x" /></button>
    </div>{dup === i ? <FieldErr id="hc-q-err" msg={DUP_QUESTION + '.'} /> : null}</div>)}
    {qs.length < MAX_QUESTIONS ? <button type="button" className="btn sm su-addb" id="hc-add-q" onClick={() => { setQs(xs => [...xs, { k: n, q: '' }]); setN(n + 1) }}><Ico n="plus" />Add a question</button> : null}
    {reworded ? <p className="hint" id="hc-reworded" role="status">A reworded question starts a new trend. The old wording stays in the trend's list, for the rounds that asked it.</p> : null}
    <div className="btns">
      <button className="btn pri" id="hc-qs-ok" type="submit" disabled={busy || !qs.some(x => x.q.trim())}><Ico n="check" />Save</button>
      <button className="btn" type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}
