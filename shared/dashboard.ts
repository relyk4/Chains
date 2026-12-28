// A person's dashboard layout (#486, #517): which widgets, in what order, how wide and with what settings. The page and
// the server (GET / PUT /api/dashboard/layout) read it through the same check, so neither keeps what the other drops.

export type Kind = "velocity" | "burndown" | "flow" | "progress";
export const KINDS: readonly Kind[] = ["progress", "burndown", "flow", "velocity"];
export type Width = 1 | 2 | 3;
export type Unit = "sp" | "count";
export const WEEKS = [2, 4, 8, 12] as const;
/** As many widgets as the team's dashboard holds pins. */
export const MAX_WIDGETS = 12;

export interface Widget {
  id: string; kind: Kind; plan: string | null; w: Width; tall: boolean;
  /** Settings: a title of one's own (else the kind's name), the flow's weeks, the burndown's unit. */
  title?: string; weeks?: number; unit?: Unit;
}

export const ID = /^[\w-]{1,64}$/;
export const WIDE: Record<Kind, Width> = { velocity: 2, burndown: 2, flow: 2, progress: 1 };

/** One stored widget, checked: anything this version doesn't know is dropped, and what it lacks gets its usual value
 * (a team's pin from before #684 has no size or settings). */
export function widgetOf(x: unknown): Widget | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== "string" || !ID.test(o.id) || !KINDS.includes(o.kind as Kind)) return null;
  const kind = o.kind as Kind, plan = kind === "velocity" ? null : typeof o.plan === "string" && ID.test(o.plan) ? o.plan : null;
  if (kind !== "velocity" && !plan) return null;
  const w: Widget = { id: o.id, kind, plan, w: o.w === 1 || o.w === 2 || o.w === 3 ? o.w : WIDE[kind], tall: o.tall === true };
  if (typeof o.title === "string" && o.title.trim()) w.title = o.title.trim().slice(0, 80);
  if (kind === "flow" && WEEKS.includes(o.weeks as 4)) w.weeks = o.weeks as number;
  if (kind === "burndown" && (o.unit === "sp" || o.unit === "count")) w.unit = o.unit;
  return w;
}

/** A layout's widgets, checked: null when `x` isn't a list or two widgets share an id. At most MAX_WIDGETS. */
export function layoutOf(x: unknown): Widget[] | null {
  if (!Array.isArray(x)) return null;
  const out = x.map(widgetOf).filter((w): w is Widget => w !== null);
  return new Set(out.map(w => w.id)).size === out.length ? out.slice(0, MAX_WIDGETS) : null;
}
