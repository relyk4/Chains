// Risks & issues pieces (#328) shared by the log (Raid.tsx), the item editor and the Map, Grid and Gantt rows, kept apart
// so they don't load the whole log page.
import { useCanEdit } from '../state/hooks';
import { RAIDS, RAIDT, ROAM, type RaidFlagInfo } from '../model/core';
import type { Raid, RaidType } from '../model/types';
import { addRaid, showRaid } from '../state/raid';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';

export const raidName = (r: Raid) => r.title.trim() || `Untitled ${RAIDT[r.type].toLowerCase()}`;
/** Where the entry stands: a risk's ROAM answer once picked, else Open or Closed. */
export const raidSt = (r: Raid) => r.roam ? ROAM[r.roam] : RAIDS[r.status];
/** The status as a chip: closed ones quiet. */
export const RaidChip = ({ r }: { r: Raid }) => <i className={'chip raid-st ' + r.status}>{raidSt(r)}</i>;
/** The type as a chip in its colour (#355). */
export const RaidTypeChip = ({ t }: { t: RaidType }) => <i className="chip raid-ty" data-tone={t}>{RAIDT[t]}</i>;

/** An item's flag for its open RAID entries: a quiet chip with the count, the late colour (.chip.late.bad) while one is
 * overdue. A click opens the log. */
export function RaidFlag({ f }: { f: RaidFlagInfo | undefined }) {
  if (!f) return null;
  const late = f.late > 0, say = `${f.n} open ${f.n === 1 ? 'RAID entry' : 'RAID entries'}${late ? `, ${f.late} overdue` : ''}`;
  return <Tip tip={<span className="raid-tip">{f.tip}</span>}><i className={'chip raid-f' + (late ? ' late bad' : '')} data-raid={late ? 'late' : 'open'} role="img" aria-label={say}><span className="raid-w">RAID </span>{f.n}</i></Tip>;
}

/** The item editor's Risks & issues section: the entries linked to the item, each opening in the log, and New entry. */
export function ItemRaid({ rs, id }: { rs: Raid[]; id: string }) {
  const edit = useCanEdit();
  return <>
    {rs.length ? <div className="ilist" id="f-raid">{rs.map(r => <span key={r.id} className="irow"><button className="lnk" data-raid-open={r.id} onClick={() => showRaid(r.id)}>{`${RAIDT[r.type]}: ${raidName(r)}`}</button><RaidChip r={r} /></span>)}</div>
      : <p className="muted">No risks or issues linked yet.</p>}
    {edit ? <div className="btns"><button className="btn sm" id="f-raid-add" onClick={() => addRaid([id])}><Ico n="plus" />New entry</button></div> : null}
  </>;
}
