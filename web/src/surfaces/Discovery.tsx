// Product discovery views over Ideas (#422): a now/next/later board and a value/effort matrix. Who may change an idea
// moves it with the pickers on its card; everyone else reads where it sits.
import { HORIZON_LABEL, HORIZONS, quadrant, QUADRANT_LABEL, QUADRANTS, type Horizon } from '../model/discovery';
import { editIdea, STATUS_LABEL, type Idea } from '../state/ideas';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Card, Meta, SectionHead } from '../ui/parts';
import { Tip } from '../ui/Tip';

const SCORES = [{ v: '', l: '–' }, ...[1, 2, 3, 4, 5].map(n => ({ v: String(n), l: String(n) }))];
const num = (v: string) => (v ? Number(v) : null);

/** One idea, small: title, votes, status, and its pickers. */
function Mini({ i, pick }: { i: Idea; pick: 'horizon' | 'score' }) {
  return <Card compact data-idea={i.id}>
    <span className="card-t">{i.title}</span>
    <Meta as="span" icon="arrow-up">{`${i.votes} · ${STATUS_LABEL[i.status]}${pick === 'horizon' && i.value !== null && i.effort !== null ? ` · value ${i.value}, effort ${i.effort}` : ''}`}</Meta>
    {!i.can_edit ? null : pick === 'horizon'
      ? <Select aria-label={`When: ${i.title}`} data-horizon={i.id} value={i.horizon ?? ''} onChange={v => void editIdea(i.id, { horizon: (v || null) as Horizon | null })}
        options={[{ v: '', l: 'Not sorted' }, ...HORIZONS.map(h => ({ v: h, l: HORIZON_LABEL[h] }))]} />
      : <div className="id-score">
        <label className="field">Value<Select aria-label={`Value of ${i.title}`} data-value={i.id} value={String(i.value ?? '')} options={SCORES} onChange={v => void editIdea(i.id, { value: num(v) })} /></label>
        <label className="field">Effort<Select aria-label={`Effort of ${i.title}`} data-effort={i.id} value={String(i.effort ?? '')} options={SCORES} onChange={v => void editIdea(i.id, { effort: num(v) })} /></label>
      </div>}
  </Card>;
}

function Col({ id, title, tip, list, pick }: { id: string; title: string; tip?: string; list: Idea[]; pick: 'horizon' | 'score' }) {
  return <section className="id-col" data-col={id} aria-label={title}>
    <SectionHead title={<Tip tip={tip}><span>{title}</span></Tip>} count={list.length} countLabel={`${list.length} ${list.length === 1 ? 'idea' : 'ideas'}`} />
    {list.length ? list.map(i => <Mini key={i.id} i={i} pick={pick} />) : <p className="hint">None.</p>}
  </section>;
}

/** Now, next and later, with the ideas not sorted yet first. */
export function Board({ list }: { list: Idea[] }) {
  const cols: [string, string, Idea[]][] = [['none', 'Not sorted', list.filter(i => !i.horizon)], ...HORIZONS.map(h => [h, HORIZON_LABEL[h], list.filter(i => i.horizon === h)] as [string, string, Idea[]])];
  return <div className="id-board" id="id-board">{cols.map(([k, l, xs]) => <Col key={k} id={k} title={l} list={xs} pick="horizon" />)}</div>;
}

/** Value up, effort across: four quadrants, and the ideas without both scores under them. */
export function Matrix({ list }: { list: Idea[] }) {
  const un = list.filter(i => quadrant(i.value, i.effort) === null);
  return <>
    <div className="id-matrix" id="id-matrix" role="group" aria-label="Value and effort">
      <span className="id-ax id-axv"><Ico n="arrow-up" />More value</span><span className="id-ax id-axe">More effort<Ico n="chev-right" /></span>
      {QUADRANTS.map(q => <Col key={q} id={q} title={QUADRANT_LABEL[q].l} tip={QUADRANT_LABEL[q].tip} list={list.filter(i => quadrant(i.value, i.effort) === q)} pick="score" />)}
    </div>
    {un.length ? <div className="id-board"><Col id="unscored" title="Not scored yet" list={un} pick="score" /></div> : null}
  </>;
}
