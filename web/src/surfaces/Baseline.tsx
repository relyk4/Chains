// Baseline compare (#335): the summary bar under the toolbar (counts, the removed items, Stop comparing) and the Grid's
// Change cell. The map and Gantt draw their own marks from the same comparison (state/baseline.ts).
import { Fragment } from 'react';
import { fd, dn, KIND, XSL } from '../model/core';
import { DATE_KEYS, stepTxt, type DateKey, type ItemDiff } from '../model/compare';
import { compared, stopCompare } from '../state/baseline';
import { dtFmt } from '../state/store';
import { useStore } from '../state/hooks';
import { Count } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { DATE_LABELS } from '../../../shared/plan';

/** A date's name by the item's type: milestones' and externals' dates keep their own words (#562). */
const dateL = (d: ItemDiff, k: DateKey): string => (d.type === 'ms' && k === 'due' ? 'Due' : d.type === 'ext' && k === 'due' ? 'Expected' : d.type === 'ext' && k === 'doneOn' ? 'Delivered' : DATE_LABELS[k]);
const TASK_ST: Record<string, string> = { todo: 'Not started', doing: 'In progress', done: 'Done', blocked: 'Blocked' };
const stTxt = (d: ItemDiff, s: string) => (d.type === 'ext' ? XSL[s] : d.type === 'ms' ? (s === 'done' ? 'Reached' : 'Open') : TASK_ST[s]) ?? s;
const dTxt = (v: string) => v ? fd(dn(v)!) : 'none';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What changed on one item, as short chips (each with its sentence for the tooltip). */
export function changeParts(d: ItemDiff): { k: string; short: string; long: string; cls: string }[] {
  if (d.kind === 'added') return [{ k: 'new', short: 'New', long: 'Not in the baseline', cls: 'ok' }];
  if (d.kind === 'removed') return [{ k: 'gone', short: 'Removed', long: 'Removed since the baseline', cls: 'late' }];
  const o: { k: string; short: string; long: string; cls: string }[] = [];
  if (d.step) o.push({ k: 'step', short: `Step ${stepTxt(d.step.delta)}`, long: `Step ${d.step.from} to ${d.step.to}`, cls: d.step.delta > 0 ? 'late' : 'ok' });
  if (d.unplaced) o.push({ k: 'step', short: 'No step', long: `Step ${d.unplaced} in the baseline; it waits on nothing now, so it has no step`, cls: 'late' });
  const ds = DATE_KEYS.filter(k => d.dates?.[k]);
  if (ds.length) o.push({ k: 'dates', short: ds.length === 1 ? dateL(d, ds[0]!) : 'Dates', long: ds.map(k => `${dateL(d, k)} ${dTxt(d.dates![k]!.from)} to ${dTxt(d.dates![k]!.to)}`).join('; '), cls: '' });
  if (d.owner) o.push({ k: 'owner', short: 'Owner', long: `Owner ${d.owner.from || 'none'} to ${d.owner.to || 'none'}`, cls: '' });
  if (d.status) o.push({ k: 'status', short: 'Status', long: `Status ${stTxt(d, d.status.from)} to ${stTxt(d, d.status.to)}`, cls: '' });
  if (d.parent) o.push({ k: 'parent', short: 'Moved', long: `Moved from ${d.parent.from || 'the top level'} to ${d.parent.to || 'the top level'}`, cls: '' });
  if (d.itemType) o.push({ k: 'type', short: 'Type', long: `Type ${KIND[d.itemType.from]} to ${KIND[d.itemType.to]}`, cls: '' });
  const la = d.linksAdded.length, lr = d.linksRemoved.length;
  if (la || lr) o.push({ k: 'links', short: 'Links', long: [la ? `Now waits on ${d.linksAdded.map(l => `${l.label} ${l.type}`).join(', ')}` : '', lr ? `No longer waits on ${d.linksRemoved.map(l => `${l.label} ${l.type}`).join(', ')}` : ''].filter(Boolean).join('; '), cls: '' });
  return o;
}

/** The Grid's Change column. */
export function ChangeCell({ id }: { id: string }) {
  const d = compared.use()?.byId[id];
  if (!d) return null;
  return <>{changeParts(d).map((p, i) => <Fragment key={p.k}>{i ? ' ' : null}<i className={'chip ' + p.cls} data-tip={p.long}>{p.short}</i></Fragment>)}</>;
}

/** The baseline's name as History lists it. */
export const baseName = (note: string) => note || 'Autosaved edits';

/** The summary bar while comparing: what moved, the removed items, and the way out. Hidden on views that show no
 * dates (Releases, Metrics, Board, Backlog, Story map). A scenario compared with its live plan shows it inside the
 * scenario's bar (nested), one bar instead of two. */
export function BaselineBar({ nested = false }: { nested?: boolean }) {
  const c = compared.use(), of = useStore(s => s.cur?.scenario?.of), view = useStore(s => s.v.view);
  const hidden = view === 'rel' || view === 'metrics' || view === 'board' || view === 'backlog' || view === 'story';
  if (!c || nested !== (!!of && c.meta.plan === of)) return null;
  const t = c.totals, moved = t.later + t.earlier + t.unplaced, gone = c.items.filter(d => d.kind === 'removed');
  const counts = `${t.later} moved later, ${t.earlier} earlier, ${t.unplaced ? `${t.unplaced} without a step now, ` : ''}${t.added} added, ${t.removed} removed`;
  return <div className={'cmpbar' + (nested ? ' nest' : '')} id="cmpbar" role="status" hidden={hidden}>
    <Ico n="swap" c="nti" />
    <p><span className="muted">Compared with </span><b>{baseName(c.meta.note)}</b><span className="muted">{`, ${dtFmt(c.meta.ts)}: `}</span>{counts}{t.changed > moved ? <span className="muted">{` · ${plural(t.changed - moved, 'other item changed', 'other items changed')}`}</span> : null}</p>
    {gone.length ? <Pop id="cmp-gone" label="Removed since the baseline" className="menu cmpgone" trigger={<button className="btn sm" id="cmp-gone-btn"><Ico n="trash" />Removed<Count n={gone.length} /></button>}>
      <p className="fh">Removed since the baseline</p>
      <ul>{gone.map(d => <li key={d.id}><span className="muted">{KIND[d.type]}</span>{' '}<b>{d.label}</b>{' '}{d.name || 'Untitled'}</li>)}</ul>
    </Pop> : null}
    <Tip tip="Turn the comparison off"><button className="btn sm" id="cmp-off" onClick={stopCompare}><Ico n="x" />Stop comparing</button></Tip>
  </div>;
}
