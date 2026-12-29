// The plan-data logs' one layout (#355): the Decision log and Risks & issues are both built from these, so they can't
// drift apart. A page (LogPage) with the title and count, the list's filters and New; the list's rows (LogList); the
// entry's panel (LogDetails) of titled sections (LogSection) in two columns where the panel is wide; and the centered
// first-run state (LogEmpty). Every change still goes through the log's own state module.
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useStore } from '../state/hooks';
import { beginEdit } from '../state/store';
import { CheckRow, Count, IconButton } from '../ui/controls';
import { SuggestInput } from '../ui/pick';
import { keepScroll, placeOf, scrollOf } from '../ui/hold';
import { useMedia } from '../ui/useMedia';
import { Ico } from '../ui/Icon';
import { Empty } from '../ui/parts';
import { SearchField } from '../ui/SearchField';
import { Arm } from './edparts';
import { LinkTextArea } from './LinkText';
import { PlanPageHead } from './ToolPage';

interface Add { label: string; run: () => void }

/** In a narrow window the open entry (sel) takes the list's place and the whole page scrolls (logs.css). It opens with its
 * top in sight, clear of the bars stuck above it; closing it returns to the list where it was left, the focus on its row. */
function useEntryPlace(pre: string, sel: string | null) {
  const narrow = useMedia('(max-width:900px)'), place = placeOf(useStore(s => s.cur?.id), pre + '-list'), was = useRef<string | null>(null);
  useLayoutEffect(() => {
    const from = was.current; was.current = sel;
    if (!narrow || from === sel) return;
    const on = document.activeElement, lost = !on || on === document.body || !!on.closest('.log-list');
    if (sel) {
      const bars = [...document.querySelectorAll<HTMLElement>('.main>.appbar,.toolbar')].reduce((h, b) => h + b.offsetHeight, 0) + 8;
      const top = document.getElementById(pre + '-pane')!.getBoundingClientRect().top;
      if (top < bars) scrollTo({ top: scrollY + top - bars, behavior: 'instant' });
      if (lost) document.getElementById(pre + '-back')?.focus({ preventScroll: true });
    } else {
      scrollTo({ top: scrollOf(place), behavior: 'instant' });
      if (lost) document.querySelector<HTMLElement>(`#${pre}-ul [data-${pre}="${from}"]`)?.focus({ preventScroll: true });
    }
  }, [pre, narrow, sel, place]);
  // The list's place is kept as it scrolls: by the time an entry shows, the page may have been cut shorter.
  // Outside the page, as an entry may be open when its tab is left and come back to.
  useLayoutEffect(() => {
    if (!narrow || sel) return;
    const keep = () => keepScroll(place);
    keep(); addEventListener('scroll', keep, { passive: true });
    return () => removeEventListener('scroll', keep);
  }, [narrow, sel, place]);
}

/** The page, a panel of the plan's tab row (tab): its head line, then the centered empty state while the log has no
 * entry at all, else the list beside the panel. sel: the open entry's id. word: what the count counts, when that isn't every
 * entry in the log ("11 open"). pre names the ids (`${pre}-h`, `-add`, `-filt`, `-q`, `-arch-on`). */
export function LogPage({ pre, id, tab, icon, title, n, word, noun, add, empty, q, setQ, filters, archived, list, pane, sel }: {
  pre: string; id: string; tab: string; icon: string; title: string; n: number; word?: string; noun: string; add: Add | null; empty: ReactNode | null; q: string; setQ: (q: string) => void;
  filters: ReactNode; archived: { n: number; on: boolean; set: (on: boolean) => void }; list: ReactNode; pane: ReactNode; sel: string | null;
}) {
  useEntryPlace(pre, sel);
  return <div className={'log ' + id + (sel ? ' has-sel' : '')} id={id} role="tabpanel" aria-labelledby={'tab-' + tab}>
    <PlanPageHead icon={icon} title={title} titleId={pre + '-h'} bar={word ? <span className="cnt">{`${n} ${word}`}</span> : <Count n={n} label={`${n} ${noun}`} />}
      end={add ? <button className="btn sm pri" id={pre + '-add'} onClick={add.run}><Ico n="plus" /><span className="bl">{add.label}</span></button> : null} />
    {empty ?? <div className="log-body">
      <section className="log-list" aria-labelledby={pre + '-h'}>
        <div className="log-filt" id={pre + '-filt'}>
          <SearchField id={pre + '-q'} label={'Search ' + noun} placeholder={'Search ' + noun} value={q} onChange={setQ} />
          <div className="log-fsel">{filters}</div>
          {archived.n || archived.on ? <CheckRow cls="ckf" id={pre + '-arch-on'} checked={archived.on} onChange={archived.set}
            inner={<>Show archived<Count n={archived.n} label={`${archived.n} archived`} /></>} /> : null}
        </div>
        {list}
      </section>
      {pane}
    </div>}
  </div>;
}

/** The first-run state, centered in the page both ways: what the log is for, and New. Also the panel while nothing is
 * picked, under its own id. */
export function LogEmpty({ pre, icon, title, say, add, id = pre + '-empty' }: { pre: string; icon: string; title: string; say: string; add: Add | null; id?: string }) {
  return <Empty className="log-empty" id={id} icon={icon} title={title}
    action={add ? <button className="btn pri" id={id === pre + '-empty' ? pre + '-add1' : id + '-add'} onClick={add.run}><Ico n="plus" />{add.label}</button> : null}>{say}</Empty>;
}

/** One row of the list. tone: the colour of its edge (a status or a type, matched in logs.css). */
export interface LogRow { id: string; name: string; tone: string; archived: boolean; meta: ReactNode }
/** The list's rows, or why there are none. data: the data attribute each row carries its id in. */
export function LogList({ pre, rows, sel, pick, none, data }: { pre: string; rows: LogRow[]; sel: string | null; pick: (id: string) => void; none: string; data: `data-${string}` }) {
  if (!rows.length) return <Empty id={pre + '-none'} icon="search">{none}</Empty>;
  return <ul className="stack" id={pre + '-ul'}>{rows.map(x => <li key={x.id}>
    <button className={'log-row' + (x.id === sel ? ' on' : '') + (x.archived ? ' arch' : '')} data-tone={x.tone} {...{ [data]: x.id }}
      aria-current={x.id === sel ? 'true' : undefined} onClick={() => pick(x.id)}>
      <span className="log-rt" data-tip={x.name} data-tipcut="">{x.name}</span>
      <span className="log-rm">{x.meta}{x.archived ? <i className="chip log-arch">Archived</i> : null}</span>
    </button></li>)}</ul>;
}

/** An entry's panel: Back (narrow screens), Archive and Delete (asks to confirm; the toast has Undo), then its sections
 * in two columns where the panel is wide: main (what it is) and side (where it stands). tone: tints the bar (logs.css). */
export function LogDetails({ pre, name, noun, tone, archived, back, archive, del, main, side }: {
  pre: string; name: string; noun: string; tone?: string; archived: boolean; back: () => void; archive: (on: boolean) => void; del: () => void; main: ReactNode; side: ReactNode;
}) {
  return <section className={'log-pane' + (archived ? ' arch' : '')} id={pre + '-pane'} aria-label={name}>
    <div className="log-ph" data-tone={tone}>
      <IconButton icon="chev-left" className="sm log-back" id={pre + '-back'} label="Back to the list" onClick={back} />
      {archived ? <span className="log-archn"><Ico n="archive" />{`This ${noun} is archived: it's out of search, flags and reports.`}</span> : <span className="grow"></span>}
      <button className="btn sm" id={pre + '-arch'} onClick={() => archive(!archived)}><Ico n="archive" />{archived ? 'Unarchive' : 'Archive'}</button>
      <Arm className="btn sm danger" id={pre + '-del'} icon="trash" tip={`Delete this ${noun}`} label="Delete" armed="Click again to delete" onFire={del} />
    </div>
    <div className="log-form">
      <div className="log-col">{main}</div>
      <div className="log-col">{side}</div>
    </div>
  </section>;
}

/** A titled group of fields in the panel. */
export function LogSection({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return <section className="log-sec" id={id}><h3 className="log-sh">{title}</h3>{children}</section>;
}

/** A short hint under a field, named by the field's aria-describedby. */
export const LogHint = ({ id, children }: { id: string; children: ReactNode }) => <p className="hint" id={id}>{children}</p>;

/** Said under a field that reached its most characters (max, LOG_MAX), which it stops at (#634). */
const AtMax = ({ id, value, max }: { id: string; value: string; max: number }) =>
  value.length >= max ? <p className="hint" id={id + '-max'} role="status">{`This field holds up to ${max.toLocaleString()} characters.`}</p> : null;

/** One text field of an entry, typed straight in (one Undo step per visit: beginEdit on focus, then the log's soft()).
 * The single place the logs' text fields are drawn: a long one (area) links with `#` (LinkTextArea, #353). max: the
 * most characters it holds (LOG_MAX). */
export function LogText({ label, hint, area, value, onType, id, data, placeholder, max }: {
  label: string; hint?: string; area?: boolean; value: string; onType: (v: string) => void; id: string; data: Record<`data-${string}`, string>; placeholder?: string; max: number;
}) {
  const p = { id, value, placeholder, maxLength: max, onFocus: beginEdit, 'aria-describedby': hint ? id + '-hint' : undefined, ...data };
  return <div className="log-fld">
    <label className="field">{label}{area
      ? <LinkTextArea {...p} aria-label={label} onType={onType} />
      : <input {...p} autoComplete="off" onChange={e => onType(e.target.value)} />}</label>
    {hint ? <LogHint id={id + '-hint'}>{hint}</LogHint> : null}
    <AtMax id={id} value={value} max={max} />
  </div>;
}

/** A person's name, as the item editor's owner field: free text, with People & teams' names to pick from when known. */
export function LogOwner({ label, hint, value, onType, id, data, placeholder, max }: {
  label: string; hint: string; value: string; onType: (v: string) => void; id: string; data: Record<`data-${string}`, string>; placeholder: string; max: number;
}) {
  const ps = useStore(s => s.ownerOut?.people);
  return <div className="log-fld">
    <label className="field">{label}<SuggestInput id={id} value={value} options={ps?.map(p => ({ v: p.name, note: p.login })) ?? []} placeholder={placeholder} maxLength={max} aria-describedby={id + '-hint'} onFocus={beginEdit} onText={onType} {...data} /></label>
    <LogHint id={id + '-hint'}>{hint}</LogHint>
    <AtMax id={id} value={value} max={max} />
  </div>;
}
