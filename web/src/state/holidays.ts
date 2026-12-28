// Team-wide holidays (#104), behind a sign-in only. The federal holidays are computed by shared/dates.ts, as on the
// server; /api/holidays?year= adds the admins' changes (a holiday turned off, an extra day off). Loaded for the year
// the Calendar shows and the years either side (so a working-day count across New Year agrees with the server), plus
// any year the Holidays dialog asks for, whenever the people lists load (live, #135) or the month changes.
import type { Holiday, HolidayOverrides } from '../../../shared/dates';
import { api } from './api';
import { cell } from './cell';
import { calPick, loadOoo } from './ooo';
import { toast } from './store';
import { moduleOn, people } from './team';

export interface Override { id: number; date: string; name: string; kind: 'off' | 'add'; rev: number }
export interface YearHolidays { year: number; holidays: Holiday[]; federal: (Holiday & { off: number | null })[]; overrides: Override[]; can_edit: boolean }

export const holidayYears = cell<ReadonlyMap<number, YearHolidays>>(new Map());
const wanted = new Set<number>();

let asked = 0;
async function load(): Promise<void> {
  const n = ++asked;
  // No month yet means the calendar hasn't heard the server's today; it loads again once it has.
  if (!moduleOn(people.get(), 'calendar') || !calPick.get().month) { holidayYears.set(new Map()); return }
  const y = +calPick.get().month.slice(0, 4), years = [...new Set([y - 1, y, y + 1, ...wanted])];
  const got = await Promise.all(years.map(yr => api<YearHolidays>('GET', '/api/holidays?year=' + yr)));
  if (n === asked) holidayYears.set(new Map(got.map(h => [h.year, h])));
}
const reload = () => { load().catch((e: Error) => toast.err('Couldn\'t load the holidays: ' + e.message)) };
people.subscribe(reload);
calPick.subscribe(reload);

/** Load `year` too (the Holidays dialog's year), if it isn't already. */
export function wantYear(year: number) { if (!holidayYears.get().has(year) && !wanted.has(year)) { wanted.add(year); reload() } }

/** Every admin change loaded, in the shape shared/dates.ts takes. */
export function overridesOf(m: ReadonlyMap<number, YearHolidays>): HolidayOverrides {
  const all = [...m.values()].flatMap(y => y.overrides);
  return { off: all.filter(o => o.kind === 'off').map(o => o.date), add: all.filter(o => o.kind === 'add').map(o => ({ date: o.date, name: o.name })) };
}

/** Make a change; then holidays and OOO (whose working days it changes) load again. Errors reach the caller. */
async function change(method: string, url: string, body: unknown) {
  await api(method, url, body);
  await Promise.all([load(), loadOoo()]);
}
export const turnOff = (date: string) => change('POST', '/api/holidays', { kind: 'off', date });
export const addDayOff = (date: string, name: string) => change('POST', '/api/holidays', { kind: 'add', date, name });
/** Turn a holiday back on, or remove an added day off. */
export const dropOverride = (o: Pick<Override, 'id' | 'rev'>) => change('DELETE', '/api/holidays/' + o.id, { rev: o.rev });
