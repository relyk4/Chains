// Plan settings' Prioritisation score section (#388): the plan's scoring model and where each factor comes from, and
// Rank by score, which seeds the priority list from the scores. Each change is one plan edit (mutate), one Undo step.
import { Fragment } from 'react';
import { nid } from '../model/core';
import { MAX_FIELDS } from '../model/fields';
import { FACTORS, MAX_WEIGHT, MODELS, numFields, rankByScore, scoreOf, scoreStart, SP_SRC, type ScoreCfg, type ScoreModel } from '../model/score';
import type { Plan } from '../model/types';
import { mutate, toast } from '../state/store';
import { NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { openFields } from './CustomFields';

const HINT: Record<ScoreModel, string> = {
  rice: 'Score = Reach × Impact × Confidence % ÷ Effort. Higher first.',
  wsjf: 'Score = (Business value + Time criticality + Risk reduction) ÷ Job size: the cost of delay over the job size. Higher first.',
  custom: 'Score = the sum of each field\'s value times its weight. Fields without a weight don\'t count; a negative weight counts against.',
};

function setCfg(fn: (c: ScoreCfg) => void) {
  mutate(S => { if (!S.score) return; const c: ScoreCfg = { ...S.score, f: { ...S.score.f }, w: { ...S.score.w } }; fn(c); if (!Object.keys(c.f!).length) delete c.f; if (!Object.keys(c.w!).length) delete c.w; S.score = c });
}

/** Adds a number field for each factor without a source, named for it, and points the factor at it. */
function addFields(model: Exclude<ScoreModel, 'custom'>) {
  mutate(S => {
    const c = S.score; if (!c) return;
    const f = { ...c.f }, add = FACTORS[model].filter(x => !f[x.k]).slice(0, MAX_FIELDS - (S.fields?.length ?? 0)).map(x => ({ x, id: nid() }));
    for (const { x, id } of add) f[x.k] = id;
    // A new list, never an edit of the old one (gridCols.defaultView() keys on it).
    S.fields = [...S.fields ?? [], ...add.map(({ x, id }) => ({ id, name: x.l, type: 'number' as const }))];
    S.score = { ...c, f };
  });
}

function rank() {
  const n = mutate((S, C) => { const before = S.prio.join(); S.prio = rankByScore(S, C.rank); return before === S.prio.join() ? 0 : S.items.filter(it => it.status !== 'done' && scoreOf(S, it) !== null).length });
  if (n !== undefined) toast(n ? `${n} ${n === 1 ? 'task' : 'tasks'} ranked by score. Undo puts the old order back.` : 'The priority list already follows the scores.');
}

export function ScoreSettings({ S }: { S: Plan }) {
  const c = S.score, nums = numFields(S), scored = c ? S.items.filter(it => it.status !== 'done' && scoreOf(S, it) !== null).length : 0;
  const fieldOpts = nums.map(f => ({ v: f.id, l: f.name }));
  return <>
    <h3>Prioritisation score</h3>
    <label className="field">Scoring model<Select id="c-score" data-pf="score" value={c?.model ?? ''} options={[{ v: '', l: 'None' }, ...MODELS.map(([v, l]) => ({ v, l }))]}
      onChange={v => mutate(S => { if (v) S.score = scoreStart(S, v as ScoreModel); else delete S.score })} /></label>
    <p className="hint">{c ? HINT[c.model] + ' Each task\'s score shows in the Grid\'s Score column, where you can sort by it.' : 'Score tasks with RICE, WSJF or your own weighted number fields, then rank the priority list by score.'}</p>
    {c && c.model !== 'custom' ? <>
      {FACTORS[c.model].map(x => <Fragment key={x.k}><label className="field">{x.l}<Select data-sf={x.k} value={c.f?.[x.k] ?? ''} aria-describedby={'sfh-' + x.k}
        options={[{ v: '', l: 'Not set' }, ...(x.k === 'effort' || x.k === 'size' ? [{ v: SP_SRC, l: 'Story points' }] : []), ...fieldOpts]}
        onChange={v => setCfg(c => { if (v) c.f![x.k] = v; else delete c.f![x.k] })} /></label><p className="hint" id={'sfh-' + x.k}>{x.hint}</p></Fragment>)}
      {FACTORS[c.model].some(x => !c.f?.[x.k]) ? <div className="btns"><button className="btn" data-act="score-fields" disabled={(S.fields?.length ?? 0) >= MAX_FIELDS} onClick={() => addFields(c.model as Exclude<ScoreModel, 'custom'>)}><Ico n="plus" />Add number fields for the rest</button></div> : null}
    </> : null}
    {c?.model === 'custom' ? nums.length
      ? nums.map(f => <label key={f.id} className="field">{`Weight of ${f.name}`}<NumberField data-sw={f.id} min={-MAX_WEIGHT} max={MAX_WEIGHT} step={0.5} value={String(c.w?.[f.id] ?? '')} placeholder="Not counted"
        onCommit={v => { const n = v.trim() === '' ? 0 : Number(v); if (Number.isFinite(n)) setCfg(c => { if (n) c.w![f.id] = n; else delete c.w![f.id] }) }} /></label>)
      : <><p className="hint">The plan has no number fields yet. Add some, such as Value or Urgency, then give each a weight.</p><div className="btns"><button className="btn" data-act="score-cf" onClick={openFields}><Ico n="list-checks" />Add fields…</button></div></> : null}
    {c ? <>
      <div className="btns"><button className="btn" data-act="score-rank" disabled={!scored} onClick={rank}><Ico n="rank" />Rank by score</button></div>
      <p className="hint">{scored ? `Puts the ${scored} unfinished ${scored === 1 ? 'task' : 'tasks'} with a score at the top of the priority list, highest first. The rest keep their order below. You can still reorder by hand.` : 'No unfinished task has a score yet: fill in its fields in the editor or the Grid.'}</p>
    </> : null}
  </>;
}
