// The roadmap's Lanes dialog (#397): every lane in order, to rename, colour (its stripe and default bar colour, and a
// background, #554), fold, reorder or delete. Reordering drags
// by the grip (ui/dnd.tsx) or uses Move up and Move down, so it never needs a drag (WCAG 2.5.7). Changes save as
// they're made; Undo works while it's open.
import { useEffect } from 'react';
import type { RmLane } from '../model/types';
import { PAL, palCss } from '../styles/palette';
import { usePlan } from '../state/hooks';
import { addLane, deleteLane, foldLane, laneEdit, moveLane, setLane, typeLane } from '../state/roadmap';
import { beginEdit } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { DragHandle, SortableList, useSortableItem } from '../ui/dnd';
import { CheckRow, IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Item, Menu } from '../ui/menus';
import { SwatchMenu } from './RoadmapLook';

/** Open while laneEdit holds a lane id (its name is focused) or '' (none). */
export function LanesDialog() {
  const at = laneEdit.use(), { S } = usePlan(), lanes = S.roadmap?.lanes ?? [], folded = S.rmView?.folded ?? [];
  const name = (id: string) => lanes.find(l => l.id === id)?.name || 'Untitled lane';
  useEffect(() => {
    if (!at) return;
    // After the dialog's own open focus, which takes the first field.
    const t = setTimeout(() => { const el = document.querySelector<HTMLInputElement>(`[data-rm-ln="${at}"]`); el?.focus(); el?.select() }, 30);
    return () => clearTimeout(t);
  }, [at]);
  return <DialogShell open={at !== null} onClose={() => laneEdit.set(null)} className="rm-dlg" id="rm-lanes" labelledBy="rm-lanes-h" describedBy="rm-lanes-p" dismiss="backdrop" live>
    <h2 id="rm-lanes-h">Lanes</h2>
    <p id="rm-lanes-p">The stakeholder categories down the roadmap, top to bottom. They are the roadmap's own, separate from objectives. Changes save as you make them.</p>
    <SortableList ids={lanes.map(l => l.id)} onMove={moveLane} name={name} overlay={id => <div className="drag-card"><Ico n="grip" />{name(id)}</div>}>
      <ul className="rm-ll" id="rm-ll">{lanes.map((l, i) => <LaneRow key={l.id} l={l} i={i} n={lanes.length} folded={folded.includes(l.id)} />)}</ul>
    </SortableList>
    <div className="btns"><button className="btn sm" id="rm-lane-add" onClick={addLane}><Ico n="plus" />Add lane</button><span className="grow" />
      <button className="btn pri" id="rm-lanes-done" onClick={() => laneEdit.set(null)}>Done</button></div>
  </DialogShell>;
}

function LaneRow({ l, i, n, folded }: { l: RmLane; i: number; n: number; folded: boolean }) {
  const nm = l.name || 'Untitled lane', { setNode, style, dragging, handle } = useSortableItem(l.id, 'Move ' + nm);
  return <li ref={setNode} style={style} className={'rm-lr' + (dragging ? ' drag-gap' : '')} data-rm-lr={l.id}>
    <DragHandle {...handle} />
    <Menu id={'rm-lc-' + l.id} label={'Colour of ' + nm} className="menu swp" trigger={<button className="btn swp-t" data-rm-lc={l.id} aria-label={'Colour of ' + nm}><span className="sw2" style={{ background: palCss(l.color) }} /><Ico n="chev-down" /></button>}>
      <div className="sws">{PAL.map((c, k) => <Item key={c} className={'sw2' + (c === l.color ? ' on' : '')} data-col={c} aria-label={`Colour ${k + 1}`} onSelect={() => setLane(l.id, x => { x.color = c })}><span className="rm-swi" style={{ background: palCss(c) }} /></Item>)}</div>
    </Menu>
    <SwatchMenu id={'rm-lb-' + l.id} label={'Background of ' + nm} value={l.fill} auto="No background" data-rm-lbg={l.id} set={c => setLane(l.id, x => { if (c) x.fill = c; else delete x.fill })} />
    <input className="rm-lname" data-rm-ln={l.id} aria-label={'Name of lane ' + (i + 1)} value={l.name} placeholder="Untitled lane" autoComplete="off" onFocus={beginEdit} onChange={e => typeLane(l.id, e.target.value)} />
    <CheckRow cls="ckf rm-lfold" data-rm-lf={l.id} checked={folded} onChange={v => foldLane(l.id, v)} inner={<span>Folded</span>} />
    <IconButton icon="arrow-up" className="sm" data-rm-up={l.id} label={'Move up ' + nm} disabled={i === 0} onClick={() => moveLane(l.id, i - 1)} />
    <IconButton icon="arrow-down" className="sm" data-rm-down={l.id} label={'Move down ' + nm} disabled={i === n - 1} onClick={() => moveLane(l.id, i + 1)} />
    <IconButton icon="trash" className="sm danger" data-rm-ldel={l.id} label={`Delete ${nm} and its entries`} onClick={() => deleteLane(l.id)} />
  </li>;
}
