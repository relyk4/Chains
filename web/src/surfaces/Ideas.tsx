// Ideas (#390): the ideas of the teams you see, shown in the main area instead of the plan (view state `tool`), behind
// a sign-in and while its module is on. Add one, vote, set its status, and promote it into a plan you can edit as a
// task or a feature; a promoted idea links to its item. Most votes first.
import { useEffect, useState, type FormEvent } from 'react';
import { stampDay } from '../../../shared/dates';
import { norm } from '../model/core';
import { FACTORS, scoreFrom } from '../../../shared/score';
import { numIn } from '../model/numText';
import { api, type PlanDoc } from '../state/api';
import { useStore } from '../state/hooks';
import { addIdea, deleteIdea, editIdea, ideas, ideasErr, promoteIdea, retryIdeas, showIdeas, STATUS_LABEL, voteIdea, type Idea, type IdeaScore, type IdeaStatus } from '../state/ideas';
import { go } from '../state/items';
import { K, LS } from '../state/prefs';
import { openPlan, toast } from '../state/store';
import { people } from '../state/team';
import { Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Card, CardHead, CardList, CardText, Empty, ErrorRetry, FieldGroup, Meta, RowMenu, Skeleton, Toolbar } from '../ui/parts';
import { Item } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { Board, Matrix } from './Discovery';
import { ToolPage } from './ToolPage';

const STATUSES = Object.keys(STATUS_LABEL) as IdeaStatus[];
type IdeasView = 'list' | 'board' | 'matrix';

/** The sidebar's Ideas button, under Health check's. */
export function IdeasButton({ on }: { on: boolean }) {
  return <Tip tip="Your team's ideas" side="right"><button className={'rli rail-cal rail-pk' + (on ? ' on' : '')} id="id-btn" aria-current={on ? 'page' : undefined} onClick={showIdeas}>
    <Ico n="help" /><span className="rln">Ideas</span><span className="rlt"></span>
  </button></Tip>;
}

export function Ideas() {
  const l = ideas.use(), err = ideasErr.use(), [f, setF] = useState<'all' | IdeaStatus>('all'), [promote, setPromote] = useState<Idea | null>(null), [scoring, setScoring] = useState<Idea | null>(null);
  const [adding, setAdding] = useState(false), [editing, setEditing] = useState<Idea | null>(null), [deleting, setDeleting] = useState<Idea | null>(null);
  const [by, setBy] = useState<'votes' | 'score'>('votes');
  // By score: scored ideas highest first, then the rest as listed (most votes first).
  const [view, setV] = useState<IdeasView>(() => { const v = LS.get(K.ideasView); return v === 'board' || v === 'matrix' ? v : 'list' });
  const pickView = (v: IdeasView) => { setV(v); if (v === 'list') LS.del(K.ideasView); else LS.set(K.ideasView, v) };
  const list = (l?.ideas.filter(i => f === 'all' || i.status === f) ?? []).map((i, n) => ({ i, n, s: i.score?.value ?? null }))
    .sort((a, b) => by === 'votes' ? a.n - b.n : (b.s ?? -Infinity) - (a.s ?? -Infinity) || a.n - b.n).map(x => x.i);
  const n = (s: IdeaStatus) => l?.ideas.filter(i => i.status === s).length ?? 0;
  // A status with no ideas isn't offered, unless it is the one picked.
  const shown = STATUSES.filter(s => s === f || n(s) > 0);
  return <ToolPage id="ideas" className="ideas" icon="help" title="Ideas" narrow bar={
    <Segmented id="id-view" aria-label="View" attr="data-v" value={view} onPick={pickView}
      choices={[{ v: 'list', label: 'List' }, { v: 'board', label: 'Now · next · later', tip: 'When each idea is meant for' }, { v: 'matrix', label: 'Value · effort', tip: 'Quick wins, big bets, fill-ins and time sinks' }]} />}>
      <Toolbar label="Ideas">
        <Select id="id-filter" aria-label="Status" value={f} onChange={v => setF(v as 'all' | IdeaStatus)}
          options={[{ v: 'all', l: `All statuses · ${l?.ideas.length ?? 0}` }, ...shown.map(s => ({ v: s, l: `${STATUS_LABEL[s]} · ${n(s)}` }))]} />
        {view === 'list' ? <Select id="id-sort" aria-label="Order" value={by} onChange={v => setBy(v === 'score' ? 'score' : 'votes')} options={[{ v: 'votes', l: 'Most votes' }, { v: 'score', l: 'Highest score' }]} /> : null}
        <span className="grow"></span>
        <button className="btn pri sm" id="id-new-btn" onClick={() => setAdding(true)}><Ico n="plus" />New idea</button>
      </Toolbar>
      {!l ? (err ? <ErrorRetry id="id-err" retryId="id-retry" onRetry={retryIdeas}>{`Couldn't load the ideas: ${err}`}</ErrorRetry> : <Skeleton label="Loading ideas" />)
        : !list.length ? <Empty id="id-none" icon="help">{l.ideas.length ? 'No ideas with that status.' : 'No ideas yet. Add the first one with New idea.'}</Empty>
        : view === 'board' ? <Board list={list} /> : view === 'matrix' ? <Matrix list={list} />
        : <CardList id="id-list">{list.map(i => <li key={i.id}><IdeaCard i={i} onPromote={() => setPromote(i)} onScore={() => setScoring(i)} onEdit={() => setEditing(i)} onDelete={() => setDeleting(i)} /></li>)}</CardList>}
    <PromoteDialog idea={promote} onClose={() => setPromote(null)} />
    <ScoreDialog idea={scoring} onClose={() => setScoring(null)} />
    <DialogShell open={adding} onClose={() => setAdding(false)} className="ooo-dlg" id="id-new" labelledBy="id-new-h" describedBy="id-new-p" dismiss="backdrop">
      {adding ? <IdeaForm onClose={() => setAdding(false)} /> : null}
    </DialogShell>
    <DialogShell open={!!editing} onClose={() => setEditing(null)} className="ooo-dlg" id="id-edit" labelledBy="id-new-h" dismiss="backdrop">
      {editing ? <IdeaForm key={editing.id} idea={editing} onClose={() => setEditing(null)} /> : null}
    </DialogShell>
    <DeleteIdea idea={deleting} onClose={() => setDeleting(null)} />
  </ToolPage>;
}

/** Delete asks first (#684), saying what goes with the idea. */
function DeleteIdea({ idea, onClose }: { idea: Idea | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const del = (i: Idea) => { setBusy(true); void deleteIdea(i.id).then(ok => { setBusy(false); if (ok) { toast('Idea deleted.'); onClose() } }) };
  const goes = idea ? [idea.votes ? `its ${idea.votes === 1 ? '1 vote' : `${idea.votes} votes`}` : '', idea.score ? 'its score' : ''].filter(Boolean).join(' and ') : '';
  return <DialogShell open={!!idea} onClose={onClose} dismiss="backdrop" labelledBy="id-del-h" id="id-del-dlg" className="sm">
    {idea ? <>
      <h2 id="id-del-h">{`Delete ${idea.title}?`}</h2>
      <p>{`${goes ? `The idea goes, with ${goes}` : 'The idea goes'}.${idea.promoted && !idea.promoted.gone ? ' What it became in the plan stays.' : ''} This can't be undone.`}</p>
      <div className="btns"><button type="button" className="btn danger" id="id-del-ok" disabled={busy} onClick={() => del(idea)}><Ico n="trash" />Delete idea</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </> : null}
  </DialogShell>;
}

/** Adds an idea or, with `idea`, changes that one's words and who asked. */
function IdeaForm({ idea, onClose }: { idea?: Idea; onClose: () => void }) {
  const p = people.use(), team = p?.me.team_id ?? null;
  const [title, setTitle] = useState(idea?.title ?? ''), [desc, setDesc] = useState(idea?.description ?? ''), [asked, setAsked] = useState(idea?.asked_by ?? ''), [who, setWho] = useState('team'), [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    const b = { title: title.trim(), description: desc, asked_by: asked.trim() };
    void (idea ? editIdea(idea.id, b) : addIdea({ ...b, team_id: team !== null && who === 'team' ? team : null })).then(ok => {
      if (ok) { toast(idea ? 'Idea changed.' : 'Idea added.'); onClose() } else setBusy(false);
    });
  };
  return <>
    <h2 id="id-new-h">{idea ? 'Edit idea' : 'New idea'}</h2>
    {idea ? null : <p id="id-new-p">Anyone who can see it can vote for it; you can promote it into a plan later.</p>}
    <form onSubmit={submit}>
      <label className="field">Title<input id="id-title" maxLength={200} autoFocus value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label className="field">Description<textarea id="id-desc" className="su-ta" rows={3} maxLength={5000} value={desc} placeholder="Optional" onChange={e => setDesc(e.target.value)} /></label>
      <label className="field">Who asked<input id="id-asked" maxLength={200} value={asked} placeholder={idea ? idea.by_name : p ? `You (${p.me.name || p.me.login})` : 'You'} onChange={e => setAsked(e.target.value)} /></label>
      {/* A team's idea is for whoever can see the team; one for anyone signed in has no team. */}
      {!idea && team !== null ? <label className="field">Who sees it<Select id="id-team" value={who} onChange={setWho} options={[{ v: 'team', l: p?.team?.name ?? 'My team' }, { v: 'none', l: 'Anyone signed in' }]} /></label> : null}
      <div className="btns"><span className="grow"></span>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" id="id-add" type="submit" disabled={busy || !title.trim()}>{idea ? <><Ico n="check" />Save</> : <><Ico n="plus" />Add idea</>}</button>
      </div>
    </form>
  </>;
}

function IdeaCard({ i, onPromote, onScore, onEdit, onDelete }: { i: Idea; onPromote: () => void; onScore: () => void; onEdit: () => void; onDelete: () => void }) {
  const pr = i.promoted && !i.promoted.gone ? i.promoted : null, asker = i.asked_by || i.by_name;
  return <Card data-idea={i.id}>
    <CardHead as="div">
      <button className={'btn sm id-vote' + (i.voted ? ' on' : '')} data-vote={i.id} aria-pressed={i.voted} aria-label={`${i.voted ? 'Take back your vote for' : 'Vote for'} ${i.title}, ${i.votes} ${i.votes === 1 ? 'vote' : 'votes'}`}
        onClick={() => void voteIdea(i.id, !i.voted)}><Ico n="arrow-up" />{String(i.votes)}</button>
      <span className="card-t">{i.title}</span>
      {i.score ? <span className="chip" data-score={i.id} data-tip={i.score.value === null ? 'Set every factor to get a score' : undefined}>{`${i.score.model === 'rice' ? 'RICE' : 'WSJF'} ${i.score.value ?? '–'}`}</span> : null}
      {i.can_edit ? <Select className="id-st" aria-label={`Status of ${i.title}`} data-status={i.id} value={i.status} onChange={v => void editIdea(i.id, { status: v as IdeaStatus })} options={STATUSES.map(s => ({ v: s, l: STATUS_LABEL[s] }))} />
        : <span className="chip" data-status={i.id}>{STATUS_LABEL[i.status]}</span>}
      {i.can_edit ? <RowMenu id={`id-menu-${i.id}`} label={`Actions for ${i.title}`} data-more={i.id}>
        <Item data-edit={i.id} onSelect={onEdit}><Ico n="pencil" />Edit…</Item>
        <Item className="danger" data-del={i.id} onSelect={onDelete}><Ico n="trash" />Delete…</Item>
      </RowMenu> : null}
    </CardHead>
    {i.description ? <CardText>{i.description}</CardText> : null}
    <Meta>{`${asker === i.by_name ? `Asked by ${asker}` : `Asked by ${asker} · added by ${i.by_name}`}, ${stampDay(i.created)} · ${i.team ?? 'Anyone signed in'}`}</Meta>
    {pr || i.can_edit ? <div className="btns">
      {pr ? (pr.plan && pr.plan_name ? <button className="btn sm" data-promoted={i.id} onClick={() => { if (pr.plan) void openPlan(pr.plan).then(ok => { if (ok) go(pr.item) }) }}>
        <Ico n="link" />{`${pr.type === 'task' ? 'Task' : 'Feature'} in ${pr.plan_name}`}</button> : <span className="chip" data-promoted={i.id}>In a plan</span>)
        : !i.can_edit ? null : <button className="btn sm" data-promote={i.id} onClick={onPromote}><Ico n="upload" />Promote to plan</button>}
      {i.can_edit ? <button className="btn sm" data-score-edit={i.id} onClick={onScore}><Ico n="rank" />Score</button> : null}
    </div> : null}
  </Card>;
}

function PromoteDialog({ idea, onClose }: { idea: Idea | null; onClose: () => void }) {
  return <DialogShell open={!!idea} onClose={onClose} dismiss="backdrop" labelledBy="id-pr-h" id="id-pr">
    {idea ? <PromoteForm key={idea.id} idea={idea} onClose={onClose} /> : null}
  </DialogShell>;
}

interface Parent { id: string; name: string }
/** Pick a plan you can edit, a task or a feature, and the feature (or objective) it goes under. */
function PromoteForm({ idea, onClose }: { idea: Idea; onClose: () => void }) {
  const plans = useStore(s => s.plans).filter(p => p.my_access !== 'view'), cur = useStore(s => s.cur?.id);
  const [plan, setPlan] = useState(cur && plans.some(p => p.id === cur) ? cur : plans[0]?.id ?? ''), [type, setType] = useState<'task' | 'feat'>('task');
  const [items, setItems] = useState<{ plan: string; feats: Parent[]; objs: Parent[] } | null>(null), [parent, setParent] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!plan) return;
    let live = true;
    api<PlanDoc>('GET', '/api/plans/' + encodeURIComponent(plan)).then(r => {
      if (!live) return;
      const all = norm(r.data)?.items ?? [], of = (t: string) => all.filter(i => i.type === t).map(i => ({ id: i.id, name: i.name || 'Untitled' }));
      setItems({ plan, feats: of('feat'), objs: of('obj') });
    }, (e: Error) => toast('Couldn\'t load that plan: ' + e.message));
    return () => { live = false };
  }, [plan]);
  const list = items && items.plan === plan ? (type === 'task' ? items.feats : items.objs) : null, pick = list?.some(x => x.id === parent) ? parent : list?.[0]?.id ?? '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !pick) return;
    setBusy(true);
    void promoteIdea(idea.id, { plan, type, parent: pick }, plans.find(p => p.id === plan)?.name ?? 'the plan').then(ok => { setBusy(false); if (ok) onClose() });
  };
  return <form onSubmit={submit}>
    <h2 id="id-pr-h">Promote to a plan</h2>
    <p>{idea.title}</p>
    <label className="field">Plan
      {plans.length ? <Select id="id-pr-plan" value={plan} options={plans.map(p => ({ v: p.id, l: p.name }))} onChange={setPlan} /> : <span className="hint">There's no plan you can edit.</span>}
    </label>
    <FieldGroup label="Add it as" labelId="id-pr-as">{l => <Segmented aria-labelledby={l} attr="data-as" value={type} onPick={setType} choices={[{ v: 'task', label: 'Task' }, { v: 'feat', label: 'Feature' }]} />}</FieldGroup>
    <label className="field">{type === 'task' ? 'Under the feature' : 'Under the objective'}
      {list && !list.length ? <span className="hint" id="id-pr-none">{`That plan has no ${type === 'task' ? 'features' : 'objectives'} yet.`}</span>
        : <Select id="id-pr-parent" value={pick} disabled={!list} options={(list ?? []).map(x => ({ v: x.id, l: x.name }))} onChange={setParent} />}
    </label>
    <div className="btns">
      <button className="btn pri" id="id-pr-ok" type="submit" disabled={busy || !pick}><Ico n="plus" />{type === 'task' ? 'Add task' : 'Add feature'}</button>
      <button className="btn" type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}

/** Score the idea with RICE or WSJF (#388), the same formulas as a plan's tasks; a factor may stay empty for now. */
function ScoreDialog({ idea, onClose }: { idea: Idea | null; onClose: () => void }) {
  return <DialogShell open={!!idea} onClose={onClose} dismiss="backdrop" labelledBy="id-sc-h" id="id-sc">
    {idea ? <ScoreForm key={idea.id} idea={idea} onClose={onClose} /> : null}
  </DialogShell>;
}
/** A typed factor's problem (#673), '' when it's fine: blank may wait; Confidence is a percent from 0 to 100; Effort and
 * Job size divide, so they're above 0; the others are a number from 0. */
function factorWhy(f: { k: string; l: string }, s: string): string {
  if (!s.trim()) return '';
  const n = numIn(s, 0, f.k === 'confidence' ? 100 : Infinity, 0);
  if (f.k === 'confidence') return n === null ? 'Confidence is a percent from 0 to 100.' : '';
  if (f.k === 'effort' || f.k === 'size') return n === null || n <= 0 ? `${f.l} must be above 0.` : '';
  return n === null ? `${f.l} is a number, 0 or more.` : '';
}
function ScoreForm({ idea, onClose }: { idea: Idea; onClose: () => void }) {
  const [model, setModel] = useState<IdeaScore['model']>(idea.score?.model ?? 'rice'), [busy, setBusy] = useState(false);
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(idea.score?.v ?? {}).map(([k, n]) => [k, String(n)])));
  // Each factor's refusal found on Save, by key.
  const [errs, setErrs] = useState<Record<string, string>>({});
  const typed = (k: string) => (v[k] ?? '').trim();
  // The score these factors give, shown before saving (#673).
  const value = scoreFrom(model, FACTORS[model].map(f => typed(f.k) && !factorWhy(f, typed(f.k)) ? Number(typed(f.k)) : undefined));
  const save = (score: Omit<IdeaScore, 'value'> | null) => {
    if (busy) return;
    setBusy(true);
    void editIdea(idea.id, { score }).then(ok => { setBusy(false); if (ok) onClose() });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bad = Object.fromEntries(FACTORS[model].flatMap(f => { const w = factorWhy(f, typed(f.k)); return w ? [[f.k, w]] : [] }));
    setErrs(bad);
    if (Object.keys(bad).length) return;
    save({ model, v: Object.fromEntries(FACTORS[model].flatMap(f => typed(f.k) === '' ? [] : [[f.k, Number(typed(f.k))]])) });
  };
  return <form onSubmit={submit}>
    <h2 id="id-sc-h">Score</h2>
    <p>{idea.title}</p>
    <FieldGroup label="Model" labelId="id-sc-m">{l => <Segmented aria-labelledby={l} attr="data-model" value={model} onPick={setModel} choices={[{ v: 'rice', label: 'RICE' }, { v: 'wsjf', label: 'WSJF' }]} />}</FieldGroup>
    {FACTORS[model].map(f => <label className="field" key={f.k}>{f.l}
      <NumberField id={'id-sc-' + f.k} data-factor={f.k} min={0} step={0.01} value={v[f.k] ?? ''} placeholder={f.hint} check={x => factorWhy(f, x)} err={errs[f.k] ?? ''}
        onInput={x => { setV(o => ({ ...o, [f.k]: x })); setErrs(o => ({ ...o, [f.k]: '' })) }} />
    </label>)}
    <p className="hint" id="id-sc-val" aria-live="polite">{`${model === 'rice' ? 'Reach × Impact × Confidence % ÷ Effort' : '(Business value + Time criticality + Risk reduction) ÷ Job size'}. ${value === null ? 'Set every factor to see the score.' : `Score: ${value}.`}`}</p>
    <div className="btns">
      <button className="btn pri" id="id-sc-ok" type="submit" disabled={busy}><Ico n="check" />Save</button>
      {idea.score ? <button className="btn" type="button" id="id-sc-clear" disabled={busy} onClick={() => save(null)}>Remove score</button> : null}
      <button className="btn" type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}
