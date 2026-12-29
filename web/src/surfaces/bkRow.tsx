// A Backlog row (#377, #483, #742), on two lines: the grip, checkbox, status shape, ID and name, with its release,
// feature, owner and points on the right; then its Status and Sprint pickers and target end.
import { memo, useCallback, type KeyboardEvent } from 'react';
import type { BkSection } from '../model/backlog';
import { days, dn, fd } from '../model/core';
import { grpFlagT, grpLate, grpSay } from '../model/grpDates';
import type { Computed, Item, Plan } from '../model/types';
import { dockOpen } from '../state/dock';
import { useStore } from '../state/hooks';
import type { CalNames } from '../state/planCal';
import { DragHandle, useSortableItem } from '../ui/dnd';
import { Checkbox } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Item as MItem, Sep } from '../ui/menus';
import { RowMenu } from '../ui/parts';
import { mselToggle } from './Bulk';
import { afterPress, bkMove, bkStep, secName } from './bkMove';
import { OwnerPick, PointsPick, SprintPick, StatusPick } from './bkPickers';
import { openItem } from './QuickEdit';
import { fcol, KindGlyph } from './rowbits';

export const rowLabel = (C: Computed, t: Item) => `${C.lbl[t.id] ?? ''} ${t.name || 'Untitled'}`.trim();

/** at: its place in the list and the list's length, in a list that draws only some of its rows, each with `measure` as its ref. */
interface RowP { at?: number; of?: number; measure?: (el: HTMLElement | null) => void; t: Item; S: Plan; C: Computed; cal: CalNames | null; secs: BkSection[]; edit: boolean; owners: readonly string[] }
export const Row = memo(function Row({ at, of, measure, t, S, C, cal, secs, edit, owners }: RowP) {
  const l = rowLabel(C, t), { setNode, style, dragging, handle } = useSortableItem(t.id, `Move ${l}`);
  const picked = useStore(s => s.v.msel.includes(t.id)), sel = useStore(s => s.v.sel === t.id);
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    if (e.shiftKey) { if (edit) bkStep(secs, t.id, e.key === 'ArrowUp' ? -1 : 1); return }
    const all = [...document.querySelectorAll<HTMLElement>('#bkv .bk-name')], i = all.indexOf(e.currentTarget);
    const to = all[i + (e.key === 'ArrowUp' ? -1 : 1)], id = to?.closest<HTMLElement>('.bk-row')?.dataset.id;
    to?.focus();
    // The panel open beside the list follows (#743).
    if (id && dockOpen()) openItem(id, { el: to });
  };
  const rk = C.rank[t.id], rel = S.releases.find(r => r.id === C.relOf[t.id]), due = dn(t.due), od = C.df[t.id]?.od;
  const node = useCallback((el: HTMLElement | null) => { setNode(el); measure?.(el) }, [setNode, measure]);
  return <li ref={node} style={style} data-index={at} aria-setsize={of} aria-posinset={at === undefined ? undefined : at + 1} data-id={t.id} aria-current={sel ? 'true' : undefined}
    className={'bk-row' + (dragging ? ' drag-gap' : '') + (picked ? ' picked' : '') + (sel ? ' sel' : '') + (t.status === 'done' ? ' done' : '')}>
    {edit ? <DragHandle {...handle} /> : null}
    {edit ? <Checkbox className="bk-pick" checked={picked} aria-label={`Select ${l}`} onChange={() => mselToggle(t.id)} /> : null}
    <KindGlyph C={C} n={t} rich />
    <div className="bk-main">
      <div className="bk-l1">
        <button type="button" className="bk-name" data-tip={rk ? `Priority ${rk}` : 'Not prioritised'} onClick={e => openItem(t.id, { el: e.currentTarget, full: e.metaKey || e.ctrlKey })} onKeyDown={key}>
          <span className="bk-key">{C.lbl[t.id]}</span><span className="bk-tt">{t.name || 'Untitled'}</span>
        </button>
        <span className="bk-chips">
          {rel ? <span className="chip rel" data-tip={`Release ${rel.name || 'Untitled release'}`}>{rel.name || 'Untitled release'}</span> : null}
          <FeatChip C={C} t={t} />
        </span>
        <span className="bk-side">
          <OwnerPick t={t} label={l} edit={edit} owners={owners} />
          <PointsPick t={t} label={l} edit={edit} />
        </span>
      </div>
      <div className="bk-l2">
        <StatusPick t={t} label={l} edit={edit} />
        <SprintPick t={t} label={l} edit={edit} cal={cal} onPick={(to, focus) => afterPress(() => bkMove(t.id, to, null, focus))} />
        {due === null ? null : <span className={'bk-due' + (od ? ' late' : '')} data-tip={od ? `Overdue by ${days(od)}` : undefined}>{`Target end ${fd(due)}`}</span>}
      </div>
    </div>
    {edit ? <MoveMenu t={t} l={l} secs={secs} cal={cal} /> : null}
  </li>;
});

/** The task's feature, in its colour; it opens the feature. Late when the feature is by its own dates (#557), which its
 * tooltip says. */
function FeatChip({ C, t }: { C: Computed; t: Item }) {
  let f = t.parent ? C.map[t.parent] : undefined;
  while (f && f.type !== 'feat') f = f.parent ? C.map[f.parent] : undefined;
  if (!f) return null;
  const { id } = f, g = C.gd[id], flag = g ? grpFlagT(C, g) : '', name = f.name || 'Untitled', c = fcol(C, f);
  const say = [`Feature ${`${C.lbl[id] ?? ''} ${name}`.trim()}`, g ? grpSay(g, ', ') : '', flag].filter(Boolean).join('. ');
  // The name starts with the words on screen (WCAG 2.5.3).
  return <button type="button" className={'chip bk-fd' + (grpLate(g) ? ' late' : '')} data-bk-fd={id} aria-label={`${name}. ${say}. Opens the feature`} data-tip={say}
    onClick={e => openItem(id, { el: e.currentTarget })}>{c ? <i className="bk-fc" style={{ background: c }} /> : null}{name}</button>;
}

/** The row's moves for a single click or tap (WCAG 2.5.7): up, down, or to the end of another sprint. */
function MoveMenu({ t, l, secs, cal }: { t: Item; l: string; secs: BkSection[]; cal: CalNames | null }) {
  const si = secs.findIndex(s => s.tasks.some(x => x.id === t.id)), s = secs[si], i = s ? s.tasks.findIndex(x => x.id === t.id) : -1;
  return <RowMenu id={'bk-mv-' + t.id} className="bk-mv" label={`Move ${l}`} tip="Move">
    <MItem data-mv="up" disabled={si <= 0 && i <= 0} onSelect={() => bkStep(secs, t.id, -1)}><Ico n="chev-up" />Move up</MItem>
    <MItem data-mv="down" disabled={!s || (si === secs.length - 1 && i === s.tasks.length - 1)} onSelect={() => bkStep(secs, t.id, 1)}><Ico n="chev-down" />Move down</MItem>
    <Sep />
    <p className="fh">Move to sprint</p>
    {secs.filter(x => x !== s).map(x => <MItem key={x.sprint} data-mv-to={x.sprint} onSelect={() => bkMove(t.id, x.sprint, null)}><Ico n="rank" />{secName(x.sprint, cal)}</MItem>)}
  </RowMenu>;
}
