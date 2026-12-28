// The PI and sprint names an item can pick (#336): the open plan's team's, from the Calendar, when the module is on and
// the plan has a team. null otherwise, and the fields are free text. Items store the name (decision 110), so a plan
// moved to another server or team keeps what it says.
import { today } from '../../../shared/dates';
import { api, ApiError } from './api';
import { cell } from './cell';
import { sprints, sprintTitle } from './sprints';
import { store, toast } from './store';
import { moduleOn, people } from './team';

/** The team's PI and sprint names, in date order; titles: a sprint's name with its label (#359), shown in pickers; now:
 * the sprint running today, which the Board opens on (#374), null between sprints; upcoming: the sprints not yet ended,
 * in date order, and avail: each sprint's available SP from Capacity (only once someone has SP planned in it, so 0 is a real 0), which the Backlog's sections are held to (#377); spans: each sprint's first and last
 * day, for the Metrics range (#383); goals: the goal of each sprint that has one (#381). */
export interface CalNames { team: number; pis: string[]; sprints: string[]; titles: Record<string, string>; now: string | null; upcoming: string[]; avail: Record<string, number>; spans: Record<string, { start: string; end: string }>; goals: Record<string, string> }
export const calNames = cell<CalNames | null>(null);

interface List { sprints: { name: string; label: string | null; goal: string | null; start: string; end: string; totals: { available_sp: number; planned_sp: number } }[]; pis: { name: string; start: string | null }[] }
const byStart = <T extends { start: string | null }>(a: T, b: T) => (a.start ?? '\uffff').localeCompare(b.start ?? '\uffff');

const teamNow = () => { const s = store.get(); return moduleOn(people.get(), 'calendar') ? s.plans.find(p => p.id === s.cur?.id)?.team ?? null : null };
// last: the team loaded or being loaded; undefined after a failed request, so the next store change tries again.
let asked = 0, last: number | null | undefined = null;
async function load(team: number | null) {
  const n = ++asked;
  // Never another team's names while this one's load.
  calNames.set(null);
  if (team === null) return;
  try {
    const l = await api<List>('GET', '/api/sprints?team=' + team);
    const day = today();
    const ss = [...l.sprints].sort(byStart);
    if (n === asked) calNames.set({ team, pis: [...l.pis].sort(byStart).map(p => p.name), sprints: ss.map(s => s.name), titles: Object.fromEntries(l.sprints.map(s => [s.name, sprintTitle(s)])), now: l.sprints.find(s => s.start <= day && day <= s.end)?.name ?? null,
      upcoming: ss.filter(s => s.end >= day).map(s => s.name), avail: Object.fromEntries(l.sprints.filter(s => s.totals.available_sp > 0 || s.totals.planned_sp > 0).map(s => [s.name, s.totals.available_sp])),
      spans: Object.fromEntries(l.sprints.map(s => [s.name, { start: s.start, end: s.end }])), goals: Object.fromEntries(l.sprints.flatMap(s => s.goal ? [[s.name, s.goal]] : [])) });
  } catch (e) {
    if (n !== asked) return;
    // Not allowed to see that team's Calendar: the fields stay free text, as without a team. Anything else says so
    // and is tried again on the next change.
    if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return;
    last = undefined;
    toast('Couldn\'t load the plan team\'s PIs and sprints: ' + (e as Error).message);
  }
}
const follow = () => { const t = teamNow(); if (t !== last) { last = t; void load(t) } };
store.subscribe(follow);
people.subscribe(follow);
// A sprint or PI added, renamed or removed on the Calendar.
sprints.subscribe(() => { if (typeof last === 'number' && sprints.get()?.team_id === last) void load(last) });

const OFF = ' (not on the Calendar)';
/** A sprint as a view names it: with its label, or marked when the plan team's Calendar doesn't have it (deleted or
 * renamed there, #848). Without a team, or before it has sprints, names are free text and nothing is marked. */
export const sprintLbl = (c: Pick<CalNames, 'sprints' | 'titles'> | null, s: string) => c?.titles[s] ?? (c?.sprints.length && !c.sprints.includes(s) ? s + OFF : s);
/** A PI or sprint picker's choices: none, the team's, and the item's own value when it isn't one of them (renamed or
 * typed before the plan had a team), so picking never loses it silently. */
export function psOpts(names: readonly string[], cur: string, titles: Record<string, string> = {}): { v: string; l: string }[] {
  return [{ v: '', l: 'None' }, ...names.map(n => ({ v: n, l: titles[n] ?? n })), ...(cur && !names.includes(cur) ? [{ v: cur, l: cur + OFF }] : [])];
}
/** The names a field picks from: the team's PIs or sprints; null when it is free text (no team, or none made yet). */
export const psNames = (c: CalNames | null, f: 'pi' | 'sprint') => { const l = c && (f === 'pi' ? c.pis : c.sprints); return l?.length ? l : null };
