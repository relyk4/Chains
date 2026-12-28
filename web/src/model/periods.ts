// Objectives' periods (#370, decision 117): the periods a team can set objectives for at its level, keyed as the
// server keys them ("pi:4", "sprint:12", "quarter:2026-Q3", "year:2026"), and how an objective stands against its BV.
import { stateOf, type SprintState } from '../../../shared/sprintstate';
import type { Level } from '../../../shared/objectives';

export interface Period { key: string; name: string; start: string | null; end: string | null;
  /** A sprint's state (#745), which says whether it is current; other periods go by their dates. */
  state?: SprintState }
interface Span { id: number; name: string; start: string | null; end: string | null; state?: SprintState }

/** The levels as the page names them. */
export const LEVEL_NAME: Record<Level, string> = { pi: 'PI', sprint: 'Sprint', quarter: 'Quarter', year: 'Year' };

const pad = (n: number) => String(n).padStart(2, '0');
const QEND = ['03-31', '06-30', '09-30', '12-31'];

/** The periods at `level`: the team's PIs or sprints as given (in date order), or every quarter or year from the
 * year before today's (or the team's first sprint, if earlier) to the year after (or its last). */
export function periodsFor(level: Level, pis: readonly Span[], sprints: readonly Span[], today: string): Period[] {
  if (level === 'pi') return pis.map(p => ({ key: `pi:${p.id}`, name: p.name, start: p.start, end: p.end }));
  if (level === 'sprint') return sprints.map(s => ({ key: `sprint:${s.id}`, name: s.name, start: s.start, end: s.end, state: s.state }));
  const years = [+today.slice(0, 4) - 1, +today.slice(0, 4) + 1];
  for (const s of sprints) for (const d of [s.start, s.end]) if (d) { years[0] = Math.min(years[0]!, +d.slice(0, 4)); years[1] = Math.max(years[1]!, +d.slice(0, 4)) }
  const out: Period[] = [];
  for (let y = Math.max(2000, years[0]!); y <= Math.min(2100, years[1]!); y++) {
    if (level === 'year') out.push({ key: `year:${y}`, name: String(y), start: `${y}-01-01`, end: `${y}-12-31` });
    else for (let q = 1; q <= 4; q++) out.push({ key: `quarter:${y}-Q${q}`, name: `Q${q} ${y}`, start: `${y}-${pad(q * 3 - 2)}-01`, end: `${y}-${QEND[q - 1]}` });
  }
  return out;
}

/** The period today falls in, else the next, else the last. */
export function currentPeriod(list: readonly Period[], today: string): Period | undefined {
  const is = (x: Period, st: SprintState) => x.start !== null && x.end !== null && stateOf({ start: x.start, end: x.end, state: x.state }, today) === st;
  return list.find(x => is(x, 'active')) ?? list.find(x => is(x, 'planned')) ?? list[list.length - 1];
}

/** How an objective did: open until its actual BV is in, then met (at or above planned), partly met or missed (0). */
export type BvState = 'open' | 'met' | 'part' | 'missed';
export const bvState = (planned: number, actual: number | null): BvState =>
  actual === null ? 'open' : actual >= planned ? 'met' : actual > 0 ? 'part' : 'missed';
