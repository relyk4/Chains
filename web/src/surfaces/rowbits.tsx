// Row pieces shared by the map, Grid, Gantt and release page (map.js row helpers, core.js tkHtml and tipA).
import type { ReactNode } from 'react';
import { days, GLYPH, KIND, LBL, tkKey, tkUrl } from '../model/core';
import { held, lateHeld, tasksUnder, taskState } from '../model/compute';
import { grpFlagT, grpLate, grpRisk } from '../model/grpDates';
import type { Computed, Item, Plan } from '../model/types';
import { palCss, palNow } from '../styles/palette';

// A stored colour is any value from a plan file.
// eslint-disable-next-line @typescript-eslint/no-base-to-string
const okc = (v: unknown) => /^#[0-9a-fA-F]{6}$/.test(String(v ?? '')) ? String(v) : '';

/** The feature colour of a row as CSS: its own (feature) or its parent feature's. */
export function fcol(C: Computed, n: Item): string | null {
  const f = n.type === 'feat' ? n : n.type === 'obj' ? null : n.parent && C.map[n.parent]?.type === 'feat' ? C.map[n.parent]! : null;
  return f && palCss(palNow(okc(f.color)));
}
export function Fcs({ C, n }: { C: Computed; n: Item }) {
  const c = fcol(C, n);
  return c ? <i className={'fcs ' + n.type} style={{ background: c }}></i> : null;
}
export const featDone = (C: Computed, f: Item) => { const ts = tasksUnder(C, f); return ts.length > 0 && ts.every(t => t.status === 'done') };
/** Late: a task under it is late, or (#557) it is past its own Due or its tasks run past it. */
export const featLate = (C: Computed, f: Item) => grpLate(C.gd[f.id]) || tasksUnder(C, f).some(t => C.df[t.id]?.od || C.df[t.id]?.ls);
export const featRisk = (C: Computed, f: Item) => !featLate(C, f) && (grpRisk(C.gd[f.id]) || tasksUnder(C, f).some(t => C.df[t.id]?.rk));

/** What an item's glyph and name say: a task behind a blocked link is waiting, not Blocked itself (#595, #816). */
const stateOf = (C: Computed, n: Item) => n.type === 'task' ? taskState(C, n) : C.eff[n.id]!;

/** A row's accessible name: kind, ID, name and state, which the map and Gantt otherwise show only by colour and shape.
 * broken: its follow link into another plan is (#621). */
export function rowLbl(C: Computed, n: Item, broken = false) {
  const ts = n.type === 'obj' || n.type === 'feat' ? tasksUnder(C, n) : null, f = C.df[n.id] || {};
  const gf = grpFlagT(C, C.gd[n.id]);
  return `${KIND[n.type]} ${C.lbl[n.id]} ${n.name || 'Untitled'}: ${ts ? `${ts.filter(t => t.status === 'done').length} of ${ts.length} tasks done` : broken ? 'Broken link' : LBL[stateOf(C, n)]}${f.od ? `, overdue ${days(f.od)}` : f.ls ? `, late start ${days(f.ls)}` : ''}${f.rk && !f.od ? ', at risk' : ''}${gf ? ', ' + gf.split(':')[0]!.toLowerCase() : ''}${!ts && held(C, n.id) ? ', held up by blocked work' : ''}`;
}

/** The status glyph of a task (dot), milestone (diamond) or external (square); nothing for objectives and features.
 *  rich (the map's Work breakdown) adds the held-up marks and a tooltip; broken: its follow link is, so it has no state. */
export function KindGlyph({ C, n, rich, broken }: { C: Computed; n: Item; rich?: boolean; broken?: boolean }) {
  const g = GLYPH[n.type], ef = stateOf(C, n);
  if (!g) return null;
  if (!rich) return <span className={`${g} ${ef}`}></span>;
  const lh = n.type === 'task' && lateHeld(C, n.id), tip = broken ? 'Broken link' : LBL[ef]! + (lh ? ', held up by overdue work' : '');
  return <span data-tip={tip} role="img" aria-label={tip} className={`${g} ${ef}${lh ? ' lchain' : ''}${n.type !== 'ext' && held(C, n.id) ? ' chain' : ''}`}></span>;
}



/** core.js tkHtml: a ticket key as a link that opens in a new tab when the item has a ticket address. */
export function Tk({ S, it, cls, children }: { S: Plan; it: Item; cls?: string; children: ReactNode }) {
  const u = tkUrl(S, it);
  if (u) return <a data-tip={`Open ${tkKey(it)} in a new tab`} className={'tkl' + (cls ? ' ' + cls : '')} href={u} target="_blank" rel="noopener noreferrer">{children}</a>;
  return cls ? <span className={cls}>{children}</span> : <>{children}</>;
}

