// PI and sprint planning on the Calendar's Team tab (#227): which PI or sprint is shown, the day columns under its
// sprint bands, and the capacity totals per person, per sprint and for the PI. Pure, so the numbers are tested without
// a page; every SP comes from the server's capacity tables (the Capacity tab's), only summed here.
import { dayNum, isoDay, weekday } from '../../../shared/dates';

export type Zoom = 'pi' | 'sprint' | 'month';
interface SprintLike { id: number; name: string; start: string; end: string; pi_id: number | null }
interface PiLike { id: number; name: string; start: string | null; end: string | null; sprint_ids: number[]; ip_sprint_id: number | null }

/** The PI to start on: the one today falls in, else the next one, else the last. Only PIs with sprints count. */
export function defaultPi<P extends PiLike>(pis: readonly P[], today: string): P | null {
  const real = pis.filter(p => p.start && p.end);
  return real.find(p => p.end! >= today) ?? real[real.length - 1] ?? null;
}

/** The sprint to start on: the one today falls in, else the next one, else the last. */
function defaultSprint<S extends SprintLike>(list: readonly S[], today: string): S | null {
  return list.find(s => s.end >= today) ?? list[list.length - 1] ?? null;
}

export interface Plan<S, P> { zoom: 'pi' | 'sprint'; pi: P | null; sprints: S[]; from: string; to: string }

/** What the Team tab plans: the PI picked (else the default) in PI zoom, the sprint picked in Sprint zoom. With no PI
 * PI zoom falls back to Sprint, and with no sprint either to Month (null). */
export function planOf<S extends SprintLike, P extends PiLike>(sprints: readonly S[], pis: readonly P[], pick: { zoom: Zoom; pi: number | null; sprint: number | null }, today: string): Plan<S, P> | null {
  if (pick.zoom === 'month') return null;
  if (pick.zoom === 'pi') {
    const pi = pis.find(p => p.id === pick.pi && p.start) ?? defaultPi(pis, today);
    if (pi) {
      const ss = sprints.filter(s => s.pi_id === pi.id);
      return { zoom: 'pi', pi, sprints: ss, from: pi.start!, to: pi.end! };
    }
  }
  const s = sprints.find(x => x.id === pick.sprint) ?? defaultSprint(sprints, today);
  if (!s) return null;
  return { zoom: 'sprint', pi: pis.find(p => p.id === s.pi_id) ?? null, sprints: [s], from: s.start, to: s.end };
}

/** The day numbers from `from` to `to`, weekends left out unless `weekends`. */
export function planDays(from: string, to: string, weekends: boolean): number[] {
  const out: number[] = [];
  for (let n = dayNum(from)!; n <= dayNum(to)!; n++) if (weekends || weekday(n) < 5) out.push(n);
  return out;
}

/** The bands over the day columns: one per sprint (its columns), and null for columns between sprints; first: the day
 * number of a band's first column. */
export function bands<S extends SprintLike>(days: readonly number[], sprints: readonly S[]): { sprint: S | null; cols: number; first: number }[] {
  const out: { sprint: S | null; cols: number; first: number }[] = [];
  for (const n of days) {
    const d = isoDay(n), s = sprints.find(x => x.start <= d && x.end >= d) ?? null, last = out[out.length - 1];
    if (last && last.sprint === s) last.cols++;
    else out.push({ sprint: s, cols: 1, first: n });
  }
  return out;
}

interface Row { person_id: number; planned_sp: number | null; available_sp: number | null; flag: '' | 'open' | 'ack' }
interface Table { sprint: { id: number }; ended?: boolean; rows: readonly Row[]; totals: { planned_sp: number; available_sp: number; flagged: number } }

interface Sp { planned: number; available: number }
/** The sums over the sprints, and `live`: over those that haven't ended, null when all have. Only a sprint still open can
 * be over capacity (#589, decision 214): an ended one's available SP is its plan less days off, so it always would be. */
export interface Sum extends Sp { live: Sp | null }
function sum(tables: readonly Table[], of: (t: Table) => Sp): Sum {
  const add = (ts: readonly Table[]) => ts.map(of).reduce<Sp>((a, b) => ({ planned: a.planned + b.planned, available: a.available + b.available }), { planned: 0, available: 0 });
  const open = tables.filter(t => !t.ended);
  return { ...add(tables), live: tables.length && !open.length ? null : add(open) };
}

/** One person's PI tally: planned and available SP summed over the sprints. */
export const tally = (tables: readonly Table[], person: number): Sum => sum(tables, t => {
  const r = t.rows.find(x => x.person_id === person);
  return { planned: r?.planned_sp ?? 0, available: r?.available_sp ?? 0 };
});

/** The team's PI total: each sprint's totals summed, and the open flags. */
export const piTotal = (tables: readonly Table[]): Sum & { flagged: number } =>
  ({ ...sum(tables, t => ({ planned: t.totals.planned_sp, available: t.totals.available_sp })), flagged: tables.reduce((n, t) => n + t.totals.flagged, 0) });

/** A tally's SP left (#553): "7 free", or "2 over" when more is planned than available; pct: planned as a share of
 * available for the load bar, null when something is planned with nothing available; fill: the bar, 0 to 100. */
export function load(planned: number, available: number): { over: boolean; text: string; pct: number | null; fill: number; tip: string } {
  const free = available - planned, over = free < 0;
  const pct = available > 0 ? Math.round(planned / available * 100) : planned > 0 ? null : 0;
  return { over, text: over ? `${-free} over` : `${free} free`, pct, fill: over ? 100 : pct ?? 0, tip: `${planned} of ${available} SP planned${pct === null ? '' : ` (${pct}%)`}` };
}

/** A difference as shown: "−5", "+3", "±0". */
export const diff = (n: number) => (n < 0 ? `−${-n}` : n > 0 ? `+${n}` : '±0');
