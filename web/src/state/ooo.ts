// The Calendar's OOO (#103), shared team data behind a sign-in only. Loaded for the month shown whenever the people
// lists load (on sign-in, on a demo switch, and when the team change counter moves, #135), so it is live the same
// way; null without a sign-in. What each person may change comes from the server (`can_edit`), which enforces it.
import { dayNum, isoDay, weekday } from '../../../shared/dates';
import type { DaySpec, DayType } from '../../../shared/timeoff';
import type { Span } from '../../../shared/whosout';
import { api, ApiError } from './api';
import { K, LS } from './prefs';
import { cell } from './cell';
import { toast } from './store';
import { moduleOn, people, type People } from './team';
import { reloadOwnerOut } from './ownerOut';

/** workdays: the server's count of working days in it (weekends and the team's holidays don't count); days: each of
 * them with its type (#207). */
export interface OooEntry { id: number; person_id: number; start: string; end: string; note: string; days: DaySpec[]; rev: number; workdays: number;
  /** "calendar" for an entry calendar sync (#358) brought in: read only here. */
  source?: string }
/** A federal holiday in someone's Holiday bank (#208): booked, or worked (who marked it, and when, in seconds). */
export interface FedDay { date: string; name: string; worked: { by: string; at: number } | null }
/** A person's Holiday bank in a year: the federal holidays plus `floating` (`own`: their own count, not everyone's);
 * used = federal booked + Holiday on other days; can_set: `me` may change their floating count. */
export interface Bank {
  person_id: number; name: string; year: number; federal: FedDay[]; floating: number; own: boolean; size: number;
  federal_used: number; other_used: number; used: number; left: number; can_set: boolean;
}
/** The banks `me` may see for the month's year, and from 1 November who still has days to use by `by`. banking: when
 * a worked federal holiday goes back in the bank (#222). */
export interface Banks {
  year: number; default: number; banking: Banking; can_set_default: boolean; people: Bank[];
  reminder: { year: number; by: string; people: { person_id: number; name: string; left: number }[] } | null;
}
export type Banking = 'off' | 'any' | 'after';
export interface CalPerson { id: number; name: string; role: string; can_edit: boolean }
/** Who's out (#206) in your team over the next ten working days, `from` to `to`: whole days off as stretches, today's
 * absentees first, and the team's holidays in the window. */
export interface OutSoon { from: string; to: string; people: { person_id: number; name: string; spans: Span[] }[]; holidays: { date: string; name: string }[] }
/** half_days: an admin allows half-day PTO (#202). before_start: federal holidays from before a person's start date (#828),
 * which aren't booked as Holiday for them. */
export interface CalData { team_id: number | null; today: string; tz: string; from: string; to: string; out_today: number; out_soon: OutSoon; people: CalPerson[]; ooo: OooEntry[]; worked: { person_id: number; day: string }[]; before_start: { person_id: number; day: string }[]; bank: Banks; half_days: boolean }

/** The Calendar's tabs (#209): Team, a person-by-day grid; Week, hours down the side; Month, weeks as rows like Google
 * Calendar's (#191); Year, twelve small months (#223); Time off, PTO hours and Holiday banks (#210); Capacity (#105); and Workload (#411), each person's assigned SP
 * against what they have available, sprint by sprint. */
type CalView = 'team' | 'week' | 'month' | 'year' | 'timeoff' | 'cap' | 'work';
const CAL_VIEWS: readonly CalView[] = ['team', 'week', 'month', 'year', 'timeoff', 'cap', 'work'];
/** The month shown (YYYY-MM; '' until the server says what today is), the Week view's first day shown (YYYY-MM-DD;
 * '' for the week of the month's first day, or today's in this month), the tab, and, for an admin, the team picked;
 * undefined: their own. span: the PI or sprint the Team tab plans (#227), loaded instead of the month. */
export const calPick = cell<{ month: string; week: string; view: CalView; team?: number | null; span?: { from: string; to: string } }>({ month: '', week: '', view: 'team' });
export const calendar = cell<CalData | null>(null);
/** The federal holidays among `fed` that are `person`'s: those from before their start date aren't (#828). */
export function fedOf(data: CalData, person: number, fed: ReadonlySet<string>): ReadonlySet<string> {
  const not = data.before_start.filter(b => b.person_id === person).map(b => b.day);
  return not.length ? new Set([...fed].filter(d => !not.includes(d))) : fed;
}
/** Federal holiday `d` for `ps`: how many have it as Holiday, and who worked it. Someone who hadn't started has neither (#828). */
export function fedCount(data: CalData, ps: readonly CalPerson[], d: string): { off: number; worked: CalPerson[] } {
  const on = (l: readonly { person_id: number; day: string }[], p: CalPerson) => l.some(x => x.day === d && x.person_id === p.id);
  const mine = ps.filter(p => !on(data.before_start, p)), worked = mine.filter(p => on(data.worked, p));
  return { off: mine.length - worked.length, worked };
}

const monthEnd = (m: string) => `${m}-${String(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;
/** Do the Week, Month and Year views start weeks on Monday? An admin's Calendar option (#530); Sunday by default. The
 * Team grid and the PI plan always run on Monday-to-Friday work weeks. */
export const weekMonday = (p: People | null) => !!p?.modules.find(m => m.id === 'calendar')?.options.find(o => o.id === 'week_monday')?.on;
/** How many days day `n` is into its week. */
const intoWeek = (n: number, mon: boolean) => (mon ? weekday(n) : (weekday(n) + 1) % 7);
/** The weekdays (DOW's index, Monday 0) in the order a week shows them. */
export const weekOrder = (mon: boolean) => (mon ? [0, 1, 2, 3, 4, 5, 6] : [6, 0, 1, 2, 3, 4, 5]);
/** The days the Month view shows for `m`: from the first day of the week of the 1st to the last of the week of the last. */
export function monthWeeks(m: string, mon: boolean): [string, string] {
  const a = dayNum(m + '-01')!, b = dayNum(monthEnd(m))!;
  return [isoDay(a - intoWeek(a, mon)), isoDay(b + 6 - intoWeek(b, mon))];
}

// The server's today from the first load, before any calendar is loaded: the Week view's first week needs it.
let asked = 0, serverToday = '';
/** The first day of day `d`'s week. */
export const weekOf = (d: string, mon: boolean) => { const n = dayNum(d)!; return isoDay(n - intoWeek(n, mon)) };
/** The Week view's first day: the one picked, else the first of today's week in this month, else of the 1st's. */
function weekStart(p: { month: string; week: string }, today: string, mon: boolean): string {
  return p.week || weekOf(today && today.startsWith(p.month) ? today : p.month + '-01', mon);
}

/** Load the month picked; a reply to an older request is dropped. */
export async function loadOoo(): Promise<void> {
  const n = ++asked, me = people.get(), pick = calPick.get(), { month, team } = pick;
  if (!moduleOn(me, 'calendar')) { calendar.set(null); return }
  if (!month) {
    // Start on the server's this month (its time zone decides today), which loads it.
    const r = await api<CalData>('GET', '/api/ooo');
    serverToday = r.today;
    if (n === asked) calPick.set({ ...calPick.get(), month: r.today.slice(0, 7) });
    return;
  }
  const t = team === undefined || team === null ? '' : '&team=' + team;
  // The Month view loads its first and last weeks too; the Week view two weeks from the Sunday, as a phone's three
  // days may run past Saturday; the Year view the whole year. The banks are the year shown.
  const mon = weekMonday(me), wk = pick.view === 'week' ? weekStart(pick, calendar.get()?.today ?? serverToday, mon) : '';
  const [from, to] = pick.view === 'team' && pick.span ? [pick.span.from, pick.span.to] : pick.view === 'year' ? [`${month.slice(0, 4)}-01-01`, `${month.slice(0, 4)}-12-31`] : pick.view === 'month' ? monthWeeks(month, mon) : wk ? [weekOf(wk, mon), isoDay(dayNum(weekOf(wk, mon))! + 13)] : [`${month}-01`, monthEnd(month)];
  const r = await api<CalData>('GET', `/api/ooo?from=${from}&to=${to}&year=${(pick.view === 'team' && pick.span ? from : wk || month).slice(0, 4)}${t}`);
  if (n === asked) calendar.set(r);
}
const reload = () => { loadOoo().catch((e: Error) => toast.err('Couldn\'t load the calendar: ' + e.message)) };
// Someone else signed in (a demo switch): an admin's team pick isn't theirs to keep, and the view is theirs.
let who: number | null = null;
// The tab is remembered per person; 'ooo' (the single OOO tab before #209) is Team.
const viewOf = (id: number | null): CalView => { const v = id === null ? null : LS.get(K.oooView(id)); return CAL_VIEWS.find(x => x === v) ?? 'team' };
people.subscribe(() => {
  const id = people.get()?.me.id ?? null;
  if (id !== who) {
    who = id;
    const { month, week, team, view } = calPick.get(), mine = viewOf(id);
    if (team !== undefined || view !== mine) { calPick.set({ month, week, view: mine }); return }
  }
  // Time off and Capacity are PMs' and admins' (#429): a member's remembered tab (or a PM's, made a member) goes to Team.
  const pick = calPick.get();
  if (people.get()?.me.role === 'member' && (pick.view === 'timeoff' || pick.view === 'cap')) { calPick.set({ ...pick, view: 'team' }); return }
  reload();
});
calPick.subscribe(reload);

/** Show another month, week or (admins) team. A week keeps the month in step, so Team and Month follow it. */
export function showCal(p: { month?: string; week?: string; team?: number | null }) {
  const next = { ...calPick.get(), ...p };
  if (p.week) next.month = isoDay(dayNum(p.week)! + 3).slice(0, 7);
  else if (p.month) next.week = '';
  calPick.set(next);
}
/** Switch view; remembered per person in this browser. */
export function showView(view: CalView) { if (who !== null) LS.set(K.oooView(who), view); calPick.set({ ...calPick.get(), view }) }

/** Make a change, then load again. A 409 means someone saved first: say who, and show theirs. Other errors reach
 * the caller, which shows them by the form. */
/** What an OOO change did to the person's capacity (#106): a sprint's available SP, from and to. */
interface CapMove { sprint_id: number; sprint: string; planned_sp: number; auto: boolean; from: number; to: number }
/** The OOO tab's note after a change that moved someone's capacity: whose, and the sprints. */
export const oooCapNote = cell<{ person: number; moves: CapMove[] } | null>(null);

/** Resolves to the server's reply (for an add or edit, the entry with its new rev), or null when a 409 meant it
 * wasn't saved (the toast says so: stale, when given); callers offering Undo must not on null. */
async function change<T>(method: string, url: string, body: unknown, person: number, stale?: string): Promise<T | null> {
  oooCapNote.set(null);
  let r: (T & { capacity?: CapMove[] }) | null = null;
  try {
    r = await api<T & { capacity?: CapMove[] }>(method, url, body);
    if (r.capacity?.length) oooCapNote.set({ person, moves: r.capacity });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409 && !(stale && e.status === 404)) throw e;
    const by = typeof e.body.updated_by === 'string' ? e.body.updated_by : 'Someone';
    toast.err(stale ?? `${by} changed this OOO just now, so your change wasn't saved. Showing theirs.`);
  }
  await loadOoo();
  reloadOwnerOut();
  return r;
}
/** days: each working day's type; type: the type of any it leaves out (all of them when there is no days). */
interface OooFields { start: string; end: string; note: string; days: DaySpec[]; type: DayType }
export const addOoo = (person_id: number, f: OooFields) => change<OooEntry>('POST', '/api/ooo', { person_id, ...f }, person_id);
export const editOoo = (o: OooEntry, f: Partial<OooFields>) => change<OooEntry>('PATCH', '/api/ooo/' + o.id, { ...f, rev: o.rev }, o.person_id);
/** Puts an entry back as it was before a change, days and types included, unless anyone has changed or deleted it since
 * that save, which the toast says. */
export const undoOoo = (saved: OooEntry, was: OooEntry) => change<OooEntry>('PATCH', '/api/ooo/' + saved.id, { start: was.start, end: was.end, days: was.days, rev: saved.rev }, was.person_id, 'That time off has changed since, so it stays as it is now.')
  .catch((e: Error) => toast.err(e.message));
export const deleteOoo = (o: OooEntry) => change<unknown>('DELETE', '/api/ooo/' + o.id, { rev: o.rev }, o.person_id);

/** Floating holidays per year in the Holiday bank (#149, #208): everyone's (admins), or one person's (their PM or an
 * admin; null goes back to everyone's). */
export async function setFloatDefault(allowance: number) { await api('PUT', '/api/floating/default', { allowance }); await loadOoo() }
export async function setFloatOwn(person: number, allowance: number | null) { await api('PUT', '/api/floating/people/' + person, { allowance }); await loadOoo() }
export async function setBanking(mode: Banking) { await api('PUT', '/api/floating/banking', { mode }); await loadOoo() }

/** The federal holidays `person` worked, as far as `data` holds them (#208): working days for them. */
export const workedBy = (data: CalData, person: number): Set<string> => new Set([...data.worked.filter(w => w.person_id === person).map(w => w.day),
  ...(data.bank.people.find(b => b.person_id === person)?.federal.filter(h => h.worked).map(h => h.date) ?? [])]);

/** Mark a federal holiday worked for `person` (#208), or take that back (it's booked as Holiday again). Errors reach
 * the caller; the calendar and capacity reload. */
export const markWorked = (person: number, day: string, worked: boolean) =>
  change<unknown>(worked ? 'POST' : 'DELETE', '/api/ooo/worked', { person_id: person, day }, person);

/** Your calendar feed (#205): whether you have an address, and its path (with the secret token) only in the reply that
 * made it: the server keeps just a hash. */
export interface Feed { on: boolean; created: number | null; path: string | null }
export const getFeed = () => api<Feed>('GET', '/api/feed');
/** A new address; the old one stops working. */
export const newFeed = () => api<Feed>('POST', '/api/feed', {});
export const dropFeed = () => api<Feed>('DELETE', '/api/feed', {});

/** Calendar sync (#358): your secret calendar address (masked: the server never sends it back), filters and the last
 * sync's result. */
export interface CalFilters { keywords: string; all_day_only: boolean; include_free: boolean }
export interface CalSync {
  enabled: boolean; hosts: string[]; has_url: boolean; url: string; filters: CalFilters; defaults: CalFilters; ts: number | null;
  error: string | null; error_ts: number | null; warnings: string[]; imported: number; every: number;
}
const CAL_ME = '/api/integrations/calendar/me';
export const getCalSync = () => api<CalSync>('GET', CAL_ME);
/** Save the address (url; clear_url removes it) or filters; the calendar reloads, since filters apply at once. */
export async function putCalSync(b: { url?: string; clear_url?: true; filters?: Partial<CalFilters> }): Promise<CalSync> {
  const r = await api<CalSync>('PUT', CAL_ME, b);
  loadOoo().catch((e: Error) => toast.err(e.message));
  return r;
}
/** Sync now: the new state, and why it failed ('' when it didn't). A failed sync keeps its error on the server too. */
export async function syncCal(): Promise<{ state: CalSync; error: string }> {
  try {
    return { state: await api<CalSync>('POST', CAL_ME + '/sync', {}), error: '' };
  } catch (e) {
    if (!(e instanceof ApiError) || (e.status !== 502 && e.status !== 429)) throw e;
    return { state: await getCalSync(), error: e.message };
  } finally {
    loadOoo().catch((e: Error) => toast.err(e.message));
  }
}
