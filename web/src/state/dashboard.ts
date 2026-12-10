// A person's dashboard layout (#486, decision 167): which widgets, in what order, how wide and with what settings.
// Kept in this browser per person and team (prefs K.dash), never in a plan; the team's pins (server/dashboard.ts) are
// the default it starts from and goes back to on Reset.
import { K, LS } from './prefs';
import { nid } from '../model/core';

export type Kind = 'velocity' | 'burndown' | 'flow' | 'progress';
export const KINDS: readonly Kind[] = ['progress', 'burndown', 'flow', 'velocity'];
export type Width = 1 | 2 | 3;
export type Unit = 'sp' | 'count';
export const WEEKS = [2, 4, 8, 12] as const;
/** As many widgets as the team's dashboard holds pins. */
export const MAX_WIDGETS = 12;

export interface Widget {
  id: string; kind: Kind; plan: string | null; w: Width; tall: boolean;
  /** Settings: a title of one's own (else the kind's name), the flow's weeks, the burndown's unit. */
  title?: string; weeks?: number; unit?: Unit;
}
/** A team pin, as the server sends it. */
export interface Pin { id: string; kind: Kind; plan: string | null; plan_name: string | null }

const ID = /^[\w-]{1,64}$/;
const WIDE: Record<Kind, Width> = { velocity: 2, burndown: 2, flow: 2, progress: 1 };

export const newWidget = (kind: Kind, plan: string | null, id = 'w' + Date.now().toString(36) + nid()): Widget =>
  ({ id, kind, plan: kind === 'velocity' ? null : plan, w: WIDE[kind], tall: false });

/** The layout the team's pins give: each pin a widget at its kind's usual width. */
export const fromPins = (pins: readonly Pin[]): Widget[] => pins.map(p => newWidget(p.kind, p.plan, ID.test(p.id) ? p.id : undefined));

/** One stored widget, checked: anything this version doesn't know is dropped. */
function widgetOf(x: unknown): Widget | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== 'string' || !ID.test(o.id) || !KINDS.includes(o.kind as Kind)) return null;
  const kind = o.kind as Kind, plan = kind === 'velocity' ? null : typeof o.plan === 'string' && ID.test(o.plan) ? o.plan : null;
  if (kind !== 'velocity' && !plan) return null;
  const w: Widget = { id: o.id, kind, plan, w: o.w === 1 || o.w === 2 || o.w === 3 ? o.w : WIDE[kind], tall: o.tall === true };
  if (typeof o.title === 'string' && o.title.trim()) w.title = o.title.trim().slice(0, 80);
  if (kind === 'flow' && WEEKS.includes(o.weeks as 4)) w.weeks = o.weeks as number;
  if (kind === 'burndown' && (o.unit === 'sp' || o.unit === 'count')) w.unit = o.unit;
  return w;
}

/** The saved layout, or null when this person hasn't changed the team's. */
export function loadLayout(person: number, team: number): Widget[] | null {
  const raw = LS.get(K.dash(person, team));
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { widgets?: unknown };
    if (!Array.isArray(v.widgets)) return null;
    const out = v.widgets.map(widgetOf).filter((w): w is Widget => w !== null), ids = new Set(out.map(w => w.id));
    return ids.size === out.length ? out.slice(0, MAX_WIDGETS) : null;
  } catch { return null }
}

export function saveLayout(person: number, team: number, widgets: readonly Widget[] | null) {
  if (widgets) LS.set(K.dash(person, team), JSON.stringify({ widgets }));
  else LS.del(K.dash(person, team));
}
