// The plan-data logs' one layout (#355): the Decision log and Risks & issues are both built from these, so they can't
// drift apart. A page (LogPage) with the title and count, the list's filters and New; the list's rows (LogList); the
// entry's panel (LogDetails) of titled sections (LogSection) in two columns where the panel is wide; and the centered
// first-run state (LogEmpty). Every change still goes through the log's own state module.
import type { ReactNode } from 'react';
import { useStore } from '../state/hooks';
import { beginEdit } from '../state/store';
import { CheckRow, Count, IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Arm } from './edparts';
import { LinkTextArea } from './LinkText';
import { AppBarStart } from './Main';
import { SearchBox } from './Search';

interface Add { label: string; run: () => void }

/** The page: header, then the centered empty state while the log has no entry at all, else the list beside the panel.
 * pre names the ids (`${pre}-h`, `-add`, `-filt`, `-q`, `-arch-on`). */
export function LogPage({ pre, id, title, n, noun, add, empty, q, setQ, filters, archived, list, pane, sel }: {
  pre: string; id: string; title: string; n: number; noun: string; add: Add; empty: ReactNode | null; q: string; setQ: (q: string) => void;
  filters: ReactNode; archived: { n: number; on: boolean; set: (on: boolean) => void }; list: ReactNode; pane: ReactNode; sel: boolean;
}) {
  const plan = useStore(s => s.plan.S.title);
  return <main className={'main log ' + id + (sel ? ' has-sel' : '')} id={id}>
    <header className="appbar">
      <AppBarStart />
      <h2 className="log-h" id={pre + '-h'}>{title}</h2><Count n={n} label={`${n} ${noun}`} /><span className="log-pn muted">{plan}</span>
      <span className="grow"></span>
      <SearchBox />
      <button className="btn pri" id={pre + '-add'} onClick={add.run}><Ico n="plus" /><span className="bl">{add.label}</span></button>
    </header>
    {empty ?? <div className="log-body">
      <section className="log-list" aria-labelledby={pre + '-h'}>
        <div className="log-filt" id={pre + '-filt'}>
          <span className="srch"><Ico n="search" /><input id={pre + '-q'} type="search" aria-label={'Search ' + noun} placeholder={'Search ' + noun} autoComplete="off" value={q} onChange={e => setQ(e.target.value)} /></span>
          <div className="log-fsel">{filters}</div>
          {archived.n || archived.on ? <CheckRow cls="ckf" id={pre + '-arch-on'} checked={archived.on} onChange={archived.set}
            inner={<>Show archived<Count n={archived.n} label={`${archived.n} archived`} /></>} /> : null}
        </div>
        {list}
      </section>
      {pane}
    </div>}
  </main>;
}

/** The first-run state, centered in the page both ways: an icon, what the log is for, and New. Also the panel while
 * nothing is picked, under its own id. */
export function LogEmpty({ pre, icon, say, add, id = pre + '-empty' }: { pre: string; icon: string; say: string; add: Add; id?: string }) {
  return <section className="log-empty" id={id}>
    <span className="log-empty-i"><Ico n={icon} /></span>
    <p>{say}</p>
    <button className="btn pri" id={id === pre + '-empty' ? pre + '-add1' : id + '-add'} onClick={add.run}><Ico n="plus" />{add.label}</button>
  </section>;
}

/** One row of the list. tone: the colour of its edge (a status or a type, matched in logs.css). */
export interface LogRow { id: string; name: string; tone: string; archived: boolean; meta: ReactNode }
/** The list's rows, or why there are none. data: the data attribute each row carries its id in. */
export function LogList({ pre, rows, sel, pick, none, data }: { pre: string; rows: LogRow[]; sel: string | null; pick: (id: string) => void; none: string; data: `data-${string}` }) {
  if (!rows.length) return <p className="log-none" id={pre + '-none'}>{none}</p>;
  return <ul className="log-ul" id={pre + '-ul'}>{rows.map(x => <li key={x.id}>
    <button className={'log-row' + (x.id === sel ? ' on' : '') + (x.archived ? ' arch' : '')} data-tone={x.tone} {...{ [data]: x.id }}
      aria-current={x.id === sel ? 'true' : undefined} onClick={() => pick(x.id)}>
      <span className="log-rt">{x.name}</span>
      <span className="log-rm">{x.meta}{x.archived ? <i className="chip log-arch">Archived</i> : null}</span>
    </button></li>)}</ul>;
}

/** The panel when no entry is picked. */
export const LogNoSel = ({ say }: { say: string }) => <section className="log-pane log-nosel"><p className="log-none">{say}</p></section>;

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

/** One text field of an entry, typed straight in (one Undo step per visit: beginEdit on focus, then the log's soft()).
 * The single place the logs' text fields are drawn: a long one (area) links with `#` (LinkTextArea, #353). */
export function LogText({ label, hint, area, value, onType, id, data, placeholder }: {
  label: string; hint?: string; area?: boolean; value: string; onType: (v: string) => void; id: string; data: Record<`data-${string}`, string>; placeholder?: string;
}) {
  const p = { id, value, placeholder, onFocus: beginEdit, 'aria-describedby': hint ? id + '-hint' : undefined, ...data };
  return <div className="log-fld">
    <label className="field">{label}{area
      ? <LinkTextArea {...p} onType={onType} />
      : <input {...p} autoComplete="off" onChange={e => onType(e.target.value)} />}</label>
    {hint ? <LogHint id={id + '-hint'}>{hint}</LogHint> : null}
  </div>;
}

/** A person's name, as the item editor's owner field: free text, with People & teams' names to pick from when known. */
export function LogOwner({ label, hint, value, onType, id, data, placeholder }: {
  label: string; hint: string; value: string; onType: (v: string) => void; id: string; data: Record<`data-${string}`, string>; placeholder: string;
}) {
  const ps = useStore(s => s.ownerOut?.people), list = ps?.length ? id + '-people' : undefined;
  return <div className="log-fld">
    <label className="field">{label}<input id={id} value={value} list={list} placeholder={placeholder} autoComplete="off" aria-describedby={id + '-hint'} onFocus={beginEdit} onChange={e => onType(e.target.value)} {...data} /></label>
    {list ? <datalist id={list}>{ps!.map(p => <option key={p.id} value={p.name}>{p.login}</option>)}</datalist> : null}
    <LogHint id={id + '-hint'}>{hint}</LogHint>
  </div>;
}
