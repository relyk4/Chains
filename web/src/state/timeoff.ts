// The Calendar's Time off tab (#210): each person's PTO hours and Holiday bank for a year, from /api/timeoff, which
// computes every number (shared/pto.ts) so the tab, the booking check and the CSV agree. Loaded while the tab shows;
// any calendar change (live updates included) loads it again.
import type { PtoRow } from '../../../shared/pto';
import type { MonthOff, OffDay } from '../../../shared/timeoff';
import { api } from './api';
import { cell } from './cell';
import { K, LS } from './prefs';
import { calendar, calPick } from './ooo';
import { toast } from './store';
import { moduleOn, people } from './team';

export interface TimeOffRow extends PtoRow {
  person_id: number; name: string; joined: string | null; can_edit: boolean; tracked: boolean; closed: boolean; changed: boolean; can_redo: boolean;
  holiday: { size: number; used: number; left: number; federal: { date: string; name: string; worked: { by: number; at: number } | null }[]; floating: number; federal_used: number; other_used: number };
  /** Days off in each month, Jan to Dec (#567), with the days behind them. */
  months: (MonthOff & { days: OffDay[] })[];
}
export interface TimeOff {
  year: number; today: string; team_id: number | null; can_edit: boolean;
  settings: { rate: number; rates: { from: string; rate: number }[]; carry: number; start: string; day_hours: number };
  paydays: { done: number; total: number; next: string | null };
  rows: TimeOffRow[];
  totals: Record<'start' | 'accrued' | 'taken' | 'balance' | 'booked' | 'projected' | 'payout' | 'carries', number> | null;
  /** The team's days off in each month; null with `totals`. */
  months: MonthOff[] | null;
  banner: { days_left: number; people: number; payout: number } | null;
}

export const timeOff = cell<TimeOff | null>(null);
/** The year shown; null: this year. */
export const toYear = cell<number | null>(null);

/** Days off by month (#567): whether federal holidays count and which unit shows large; remembered per person in this
 * browser. */
export interface MonthsPick { fed: boolean; unit: 'h' | 'd' }
const MONTHS_PICK: MonthsPick = { fed: true, unit: 'h' };
/** Who is signed in, as last seen. */
let who: number | null = null;
export const monthsPick = cell<MonthsPick>(MONTHS_PICK);
function readPick(id: number | null): MonthsPick {
  try {
    const v = id === null ? null : JSON.parse(LS.get(K.toMonths(id)) ?? 'null') as Partial<MonthsPick> | null;
    return { fed: v?.fed !== false, unit: v?.unit === 'd' ? 'd' : 'h' };
  } catch { return MONTHS_PICK }
}
export function setMonthsPick(v: MonthsPick) {
  monthsPick.set(v);
  if (who !== null) LS.set(K.toMonths(who), JSON.stringify(v));
}

let asked = 0;
export async function loadTimeOff(): Promise<void> {
  const pick = calPick.get();
  const me = people.get();
  // The Time off tab is PMs' and admins' (#429).
  if (pick.view !== 'timeoff' || !moduleOn(me, 'calendar') || me?.me.role === 'member') return;
  const n = ++asked, y = toYear.get(), t = pick.team === undefined || pick.team === null ? '' : '&team=' + pick.team;
  const r = await api<TimeOff>('GET', `/api/timeoff?${y === null ? '' : 'year=' + y}${t}`);
  if (n === asked) timeOff.set(r);
}
const reload = () => { loadTimeOff().catch((e: Error) => toast.err('Couldn\'t load time off: ' + e.message)) };
calPick.subscribe(reload);
calendar.subscribe(reload);
toYear.subscribe(reload);
// Someone else signed in (a demo switch): the year goes back to this one and their own Days off by month choices load.
// Other reloads of people keep them.
people.subscribe(() => { const id = people.get()?.me.id ?? null; if (id !== who) { who = id; toYear.set(null); monthsPick.set(readPick(id)) } });

/** + Adjustment (hours added, negative to take) or Set balance from HR (as of a day). */
export async function addLedger(person: number, kind: 'adjust' | 'set', day: string, hours: number, note: string) {
  await api('POST', '/api/timeoff/ledger', { person_id: person, kind, day, hours, note });
  await loadTimeOff();
}
/** Unanet's People Accrual Summary against a team's balances (#758): the preview, or with `apply` the balances set. */
export interface Reconciled {
  day: string; dated: boolean; team_id: number; applied: boolean; changes: number;
  /** `how`: matched by the same name, the only same last name, or a link (said now or remembered). */
  rows: { person_id: number; name: string; as: string; how: 'name' | 'last' | 'link'; unanet: number; chains: number; diff: number; hire: string | null }[];
  /** `pick`: nobody matched, so the PM may say who it is. */
  skipped: { name: string; hours: number; why: string; pick: boolean }[]; missing: { person_id: number; name: string }[];
}
/** Who a row of the report is, by the name it gives: a person's id, or null to leave the row alone. */
export type UnanetLinks = Record<string, number | null>;
export async function reconcile(csv: string, team: number | null, day: string, apply: boolean, links: UnanetLinks): Promise<Reconciled> {
  const r = await api<Reconciled>('POST', '/api/timeoff/reconcile', { csv, team, day: day || null, apply, links });
  if (apply) await loadTimeOff();
  return r;
}
/** Record a closed year's end again after its data changed. */
export async function redoYear(person: number, year: number) {
  await api('POST', '/api/timeoff/redo', { person_id: person, year });
  await loadTimeOff();
}
/** PTO settings for the team: default rate (from the next pay day), carryover limit, the day starting balances apply. */
export async function saveSettings(team: number | null, s: { rate?: number; carry?: number; start?: string }) {
  await api('PUT', '/api/timeoff/settings', { team, ...s });
}
/** A person's own rate (null: the team's), start date and starting balance for `year`. */
export async function savePerson(person: number, year: number, s: { rate?: number | null; joined?: string | null; start_balance?: number }) {
  await api('PUT', `/api/timeoff/people/${person}`, { year, ...s });
}
/** The booking check in Add time off: the balance on the first PTO day and what's left after. */
export interface PtoCheck { on: string; hours: number; before: number; after: number; short: number }
/** `half`: those of `days` that are half days (#202). */
export const checkPto = (person: number, days: string[], half: string[], id: number | null) =>
  api<{ check: PtoCheck | null; name: string }>('POST', '/api/timeoff/check', { person_id: person, days, half, id: id ?? 0 });
