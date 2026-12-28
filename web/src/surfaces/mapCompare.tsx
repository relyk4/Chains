// Baseline compare on the map (#335): a ghost outline where each moved item was, a +N/−N step badge on it now, and a
// New mark on added items. Its own layer, drawn by layoutMap() on top of a stage, so link routing never reruns for it.
import type { ReactNode } from 'react';
import { tasksUnder } from '../model/compute';
import { stepTxt, type Comparison } from '../model/compare';
import type { Item } from '../model/types';
import type { MapBase } from './mapLayout';

export function cmpLayer({ C, zf, P, RH, TW, bx, bL, bR, step, rows, cy }: MapBase, cmp: Comparison): ReactNode[] {
  const out: ReactNode[] = [];
  const badge = (id: string, x: number, y: number, txt: string, cls: string, tip: string) => out.push(<span key={'cb' + id} className={'cmpb ' + cls} data-tip={tip} role="img" aria-label={`${C.lbl[id]} ${tip}`} style={{ left: x, top: y }}>{txt}</span>);
  rows.forEach((row, i) => {
    const d = cmp.byId[row.id]; if (!d || d.kind === 'removed') return;
    const it = row as Item, y = i * RH, mv = d.step;
    const moveTip = mv ? `Moved ${mv.delta > 0 ? 'later' : 'earlier'}: step ${mv.from} in the baseline, step ${mv.to} now` : '';
    if (it.type === 'task') {
      const s = step(it.id), h = Math.round(RH - 14 * zf), w = (g: number) => TW || bx(g) - bx(g - 1) - 2 * P;
      if (mv) {
        out.push(<div key={'cg' + it.id} className="bghost" aria-hidden="true" style={{ left: bL(mv.from), top: y + 7 * zf, width: w(mv.from), height: h }}></div>);
        badge(it.id, bR(s) - 10 * zf, y + 1 * zf, stepTxt(mv.delta), mv.delta > 0 ? 'later' : 'earlier', moveTip);
      } else if (d.kind === 'added') badge(it.id, bR(s) - 22 * zf, y + 1 * zf, 'New', 'new', 'New since the baseline');
    } else if (it.type === 'ms' || it.type === 'ext') {
      const g = step(it.id);
      if (d.unplaced) badge(it.id, bx(g) - 24 * zf, cy(i) - 8 * zf, '!', 'later', `Step ${d.unplaced} in the baseline; it waits on nothing now, so it has no step`);
      else if (mv) {
        out.push(<div key={'cg' + it.id} className={'mghost ' + it.type} aria-hidden="true" style={{ left: bx(mv.from) - 8 * zf, top: cy(i) - 8 * zf }}></div>);
        badge(it.id, bx(g) - 34 * zf, cy(i) - 8 * zf, stepTxt(mv.delta), mv.delta > 0 ? 'later' : 'earlier', moveTip);
      } else if (d.kind === 'added') badge(it.id, bx(g) - 42 * zf, cy(i) - 8 * zf, 'New', 'new', 'New since the baseline');
    } else if (d.kind === 'added') {
      const ss = tasksUnder(C, it).map(t => step(t.id)), x = ss.length ? bx(Math.min(...ss) - 1) + P / 2 : 0;
      badge(it.id, x + 2 * zf, y + 1 * zf, 'New', 'new', 'New since the baseline');
    }
  });
  return out;
}
