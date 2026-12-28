// Quick edit (decision 53): a plain click on a task, milestone or external opens a small popover next to it with the
// fields people change most; its header button swaps it for the drawer. Cmd/Ctrl+click, the Full panel preference
// (Settings > Map), features, objectives and a phone-width window open the drawer directly, as a click did before. On
// the Backlog a click opens neither but the panel docked beside the list (state/dock.ts, #743), or the drawer in a window
// with no room for it.
// The item stays v.sel, so the dependency chain highlight and Esc work as with the drawer; v.qe marks it as quick.
// It opens on the side that covers least of that chain (qePlace.ts); its header drags it anywhere (v.qePos) and
// collapses it to the header (v.qeMin), both until it closes (#179).
import * as PO from '@radix-ui/react-popover';
import { useLayoutEffect, useMemo, useState, type PointerEvent as RPointerEvent } from 'react';
import { KIND, XS } from '../model/core';
import { itemDateWhy, type DateKey } from '../model/taskDates';
import { today } from '../../../shared/dates';
import type { Computed, Item, Plan } from '../model/types';
import { dockOpen } from '../state/dock';
import { usePlan, useStore } from '../state/hooks';
import { K, LS } from '../state/prefs';
import { kl } from '../state/platform';
import { openItemPage } from '../state/itemRoute';
import { mutate, setView, store } from '../state/store';
import { IconButton } from '../ui/controls';
import { Select } from '../ui/fields';
import { inFlow } from '../ui/menus';
import { EditOnly, DateIn } from './edparts';
import { edBack } from './Editor';
import { XrefFacts } from './Xref';
import { F, itm, OwnerF, relName, relOpts, setStatus, SpField } from './ItemEditor';
import { statuses, stOf } from '../model/statuses';
import { bestSide, GAP, inView, PAD, type Side } from './qePlace';

/** Narrower than this, a click opens the drawer: it already fills the screen there. */
const NARROW = 600;
const QUICK: Record<string, true> = { task: true, ms: true, ext: true };
/** The element the open quick edit was opened from; re-found by id when a render replaced it. */
let anchor: HTMLElement | null = null;

export const clickOpensQuick = () => LS.get(K.clickOpens) !== 'panel';
/**
 * Opens an item from a click or key: quick edit, or the drawer when `full` (Cmd/Ctrl+click, Shift+Enter) or quick edit
 * doesn't apply. A click on the open item closes it (toggle), except Cmd/Ctrl+click on one in quick edit, which moves
 * it to the drawer. Opening the drawer from a key focuses its Name.
 */
export function openItem(id: string, o: { full?: boolean; el?: Element | null; toggle?: boolean; key?: boolean } = {}) {
  const v = store.get().v, n = store.get().plan.C.map[id];
  const bk = v.view === 'backlog';
  if (o.toggle && v.sel === id && v.drShut !== id && !(o.full && v.qe === id)) { setView({ sel: null, selRel: null }); return }
  const q = !o.full && !bk && !!n && !!QUICK[n.type] && clickOpensQuick() && innerWidth > NARROW;
  anchor = o.el instanceof HTMLElement ? o.el : null;
  setView({ sel: id, selRel: null, calOpen: false, qe: q ? id : null, drShut: null, drFull: o.full && bk ? id : null, ...(v.msel.length ? { msel: [] } : {}) });
  // The Backlog's panel follows the list, so focus stays on the row.
  if (!q && o.key && !dockOpen()) requestAnimationFrame(() => document.getElementById('f-name')?.focus());
}
/** The item's element in the view on screen: where it was clicked, else its bar, row or Grid name cell. */
function anchorOf(id: string): Element | null {
  if (anchor?.isConnected && (anchor.dataset.id === id || anchor.dataset.open === id)) return anchor;
  return [...document.querySelectorAll(`[data-id="${id}"],[data-open="${id}"]`)].find(e => !e.closest('[hidden],#dr,.menu')) ?? null;
}
const close = () => setView({ sel: null, selRel: null });
/** Esc: as in the side panel, the item stays selected, so the arrows go on from it; Esc again clears it (#687). */
const shut = (id: string) => setView({ sel: id, selRel: null, qe: null, drShut: id });
const toPanel = (id: string) => { setView({ sel: id, qe: null, drShut: null }); requestAnimationFrame(() => document.getElementById('f-name')?.focus()) };

/**
 * A press on the header (not its buttons) drags the popover: its wrapper moves directly, the store gets the drop
 * point once (as the map's drags do), and from then on the popover is anchored there instead of to its item.
 */
function dragFrom(e: RPointerEvent<HTMLElement>) {
  if (e.button !== 0 || (e.target as Element).closest('button')) return;
  const box = document.getElementById('qe'), wrap = box?.parentElement; if (!box || !wrap) return;
  e.preventDefault();
  const hd = e.currentTarget, r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, x0 = e.clientX, y0 = e.clientY;
  let to: { x: number; y: number } | null = null;
  const move = (ev: PointerEvent) => {
    if (!to && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) return;
    to = inView(ev.clientX - dx, ev.clientY - dy, r.width, hd.offsetHeight); wrap.style.transform = `translate(${to.x}px, ${to.y}px)`;
  };
  const end = () => {
    hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', end); hd.removeEventListener('pointercancel', end);
    if (to) setView({ qePos: to });
  };
  hd.setPointerCapture(e.pointerId);
  hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', end); hd.addEventListener('pointercancel', end);
}

export function QuickEdit() {
  const id = useStore(s => s.v.qe !== null && s.v.qe === s.v.sel ? s.v.qe : null), { S, C } = usePlan(), it = id ? C.map[id] : undefined;
  const pos = useStore(s => s.v.qePos), min = useStore(s => s.v.qeMin);
  const vref = useMemo(() => ({ current: { getBoundingClientRect: () => pos ? new DOMRect(pos.x, pos.y, 0, 0) : (id && anchorOf(id)?.getBoundingClientRect()) || new DOMRect() } }), [id, pos]);
  const [placed, setPlaced] = useState<{ id: string; side: Side } | null>(null), side = placed?.id === id ? placed.side : 'bottom';
  const at = pos ? { side: 'bottom', sideOffset: 0, avoidCollisions: false } as const : { side, sideOffset: GAP, collisionPadding: PAD, sticky: 'always' } as const;
  return <PO.Root open={!!it} onOpenChange={o => { if (!o && id) shut(id) }}>
    <PO.Anchor virtualRef={vref} />
    <PO.Portal>
      {it ? <PO.Content key={it.id} id="qe" className={'menu qe' + (min ? ' min' : '')} aria-labelledby="qe-h" align="start" {...at}
        style={inFlow('popover')}
        onOpenAutoFocus={e => { e.preventDefault(); document.getElementById('q-name')?.focus() }}
        // A press outside is the page's: the views switch or close it on their click, the outside click closes it after a
        // press that didn't drag (Editor.tsx useOutsideClose), so a drag on a bar leaves it open.
        onInteractOutside={e => e.preventDefault()}
        onCloseAutoFocus={e => { e.preventDefault(); const v = store.get().v; if ((!v.sel || v.drShut === it.id) && (!document.activeElement || document.activeElement === document.body)) edBack(v, it.id, null, false) }}>
        <div className="panel-hd" onPointerDown={dragFrom}><h2 id="qe-h" data-tip="Drag to move it out of the way">{`${KIND[it.type]} ${C.lbl[it.id] || ''}`}</h2>
          <IconButton icon={min ? 'chev-down' : 'chev-up'} id="qe-min" label={min ? 'Expand quick edit' : 'Collapse quick edit'} tip={min ? 'Expand' : 'Collapse to this bar'} aria-expanded={!min} onClick={() => setView({ qeMin: !min })} />
          <IconButton icon="panel" id="qe-full" label="Open in side panel" tip={`Open in the side panel (${kl('Mod click')}, ${kl('Shift Enter')})`} onClick={() => toPanel(it.id)} />
          <IconButton icon="maximize" id="qe-page" label="Open as page" tip="Open as page" onClick={() => openItemPage(it.id)} />
          <IconButton icon="x" id="qe-x" label="Close quick edit" tip="Close" onClick={close} /></div>
        <Placer id={it.id} set={setPlaced} />
        {min ? null : <EditOnly><QuickFields S={S} C={C} it={it} /></EditOnly>}
      </PO.Content> : null}
    </PO.Portal>
  </PO.Root>;
}

/**
 * Picks the side once per opening. It sits inside the content, so it runs once the portal has drawn the popover (a
 * commit after the one that drew the item's chain), before paint.
 */
function Placer({ id, set }: { id: string; set: (p: { id: string; side: Side }) => void }) {
  useLayoutEffect(() => {
    const box = document.getElementById('qe'), a = anchorOf(id); if (!box || !a) return;
    set({ id, side: bestSide(a.getBoundingClientRect(), box.offsetWidth, box.offsetHeight) });
  }, [id, set]);
  return null;
}

/** The fields: the drawer's own (same Undo, autosave and change log), the ones changed most for each kind. */
function QuickFields({ S, C, it }: { S: Plan; C: Computed; it: Item }) {
  const id = it.id, ext = it.type === 'ext';
  const status = (label: string, opts: [string, string][], val = it.status) => <label className="field">{label}<Select id="q-status" data-f="status" value={val} onChange={v => setStatus(id, v)} options={opts.map(([v, l]) => ({ v, l }))} /></label>;
  const date = (f: DateKey, label: string) => <DateIn label={label} id={'q-' + f} data-f={f} value={it[f]} set={(S, v) => { itm(S, id)![f] = v }} check={v => itemDateWhy(it, f, v, today())} />;
  const owner = <label className="field">{ext ? 'Contact' : 'Owner'}{ext ? <F it={it} f="owner" id="q-owner" placeholder="Who to ask on their side" /> : <OwnerF it={it} id="q-owner" placeholder="Unassigned" />}</label>;
  const frn = relName(S, C.map[it.parent!]?.rel || '');
  return <>
    <label className="field">Name<F it={it} f="name" id="q-name" /></label>
    {it.type === 'task' ? <>
      <div className="two">{status('Status', statuses(S).map(s => [s.id, s.name]), stOf(statuses(S), it).id)}{owner}</div>
      <div className="two">{date('startBy', 'Target start')}{date('due', 'Target end')}</div>
      <div className="two">{date('startedOn', 'Actual start')}{date('doneOn', 'Actual end')}</div>
      <div className="two"><label className="field">Release<Select id="q-rel" data-f="rel" value={it.rel} onChange={v => mutate(S => { itm(S, id)!.rel = v })} options={[{ v: '', l: `Same as feature (${frn || 'none'})` }, { v: '-', l: 'No release' }, ...relOpts(S)]} /></label><SpField it={it} id="q-sp" /></div>
      <p className="hint">{`Step ${C.step[id]} of ${C.N}`}</p>
    </> : it.type === 'ms' ? <>
      <div className="two">{status('Reached', [['todo', 'When links are met'], ['done', 'Yes, marked by hand']], it.status === 'done' ? 'done' : 'todo')}{owner}</div>
      {date('due', 'Due date')}
      <p className="hint">{`Gate after step ${C.step[id]}`}</p>
    </> : <>
      {it.xref ? <XrefFacts it={it} /> : <div className="two">{status('Status', XS)}{date('due', 'Due date')}</div>}
      {owner}
    </>}
  </>;
}
