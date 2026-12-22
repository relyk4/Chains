// The Holiday bank (#208, decision 77): each person's Holiday days in a calendar year are the federal holidays that year
// (less any an admin turned off, #104) plus a number of floating holidays. The federal dates count as booked for
// everyone, future ones included, unless the person marked one worked (holiday_worked, in holidays.ts), which makes it
// a working day for them and puts it back in the bank. Each Holiday-type day of a time off entry (#207) on another day
// uses one; the server refuses a booking past what's left. Admin closure days are off for everyone and outside the
// bank. The floating count (#149's allowance): an admin sets everyone's (team_settings, 1 when never set) and a team's
// PM or an admin may give one person their own (people.floating_allowance; null means everyone's). The bank starts
// again on 1 January: nothing carries over. A person with a start date (pto_people.joined, #210) has no federal holidays
// before it (#585). Shared team data (#135): changes are logged and live.
import type { Database } from "bun:sqlite";
import { today } from "../shared/dates";
import type { DaySpec } from "../shared/timeoff";
import { can, type Person } from "./access";
import { logTeamChange } from "./changes";
import { CFG } from "./config";
import { setting } from "./groups";
import { federal } from "./holidays";
import { daysOf, type OooRow } from "./ooo";
import { display, personById } from "./people";
import { now, type Dict } from "./compat";
import { err, type Reply } from "./routes";

/** Server-wide settings shared by every team, one row per key. */
export const SETTINGS_SCHEMA = `
CREATE TABLE IF NOT EXISTS team_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1);
`;

/** The most floating holidays anyone can be given in a year. */
const MAX = 50;
const DEFAULT_KEY = "floating_default";
/** Everyone's floating holidays per year until an admin sets a number. */
const DEFAULT_FLOATING = 1;

/** Everyone's floating holidays per year, unless their own is set. */
export function defaultAllowance(con: Database): number {
  const v = setting(con, DEFAULT_KEY);
  return v === undefined ? DEFAULT_FLOATING : Number(v) || 0;
}

/** Set everyone's floating holidays (an admin's change, or a restore). Returns whether it changed. */
export function setDefaultAllowance(con: Database, me: Person, n: number, ts: number): boolean {
  const was = defaultAllowance(con);
  if (was === n) return false;
  con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1").run(DEFAULT_KEY, String(n));
  logTeamChange(con, me, "floating", "default", null, { allowance: was }, { allowance: n }, ts);
  return true;
}

/** Whether a worked federal holiday goes back in the bank (#222): never ("off"), whenever someone marks it ("any",
 * #208's rule and what a server that never chose keeps), or only once the date has passed and the person had no time
 * off that day ("after": a full day worked). */
type Banking = "off" | "any" | "after";
export const BANKINGS: readonly Banking[] = ["off", "any", "after"];
const BANKING_KEY = "holiday_banking";

export function banking(con: Database): Banking {
  const v = setting(con, BANKING_KEY);
  return BANKINGS.find(m => m === v) ?? "any";
}

/** Set the banking rule (an admin's change, or a restore). Returns whether it changed. */
export function setBanking(con: Database, me: Person, mode: Banking, ts: number): boolean {
  const was = banking(con);
  if (was === mode) return false;
  con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1").run(BANKING_KEY, mode);
  logTeamChange(con, me, "floating", "banking", null, { banking: was }, { banking: mode }, ts);
  return true;
}

const allowanceOf = (con: Database, p: Person) => p.floating_allowance ?? defaultAllowance(con);

/** A person's start date (#210), or null when none is set. */
export const joinedOf = (con: Database, pid: number) => (con.query("SELECT joined FROM pto_people WHERE person_id=?").get(pid) as { joined: string | null } | null)?.joined ?? null;

/** `person`'s Holiday days on other days in `year`, leaving out the entry `skip` (one being changed). */
function otherIn(con: Database, person: number, year: number, skip = 0): number {
  const a = `${year}-01-01`, z = `${year}-12-31`;
  const list = con.query(`SELECT * FROM ooo WHERE person_id=? AND start<=? AND "end">=? AND id!=?`).all(person, z, a, skip) as OooRow[];
  return list.reduce((n, o) => n + daysOf(con, o).filter(d => d.type === "holiday" && d.day >= a && d.day <= z).length, 0);
}

/** A federal holiday in someone's bank: booked, or worked (who marked it and when). */
interface FedDay { date: string; name: string; worked: { by: string; at: number } | null }
/** A person's bank in a year: `size` = federal + floating; `used` = federal booked + Holiday on other days. */
interface Bank { person_id: number; name: string; year: number; federal: FedDay[]; floating: number; own: boolean; size: number; federal_used: number; other_used: number; used: number; left: number }

/** `p`'s Holiday bank in `year`; `skip`: an entry whose days don't count (one being changed). */
export function bank(con: Database, p: Person, year: number, skip = 0): Bank {
  const worked = new Map((con.query("SELECT w.day, w.ts, b.name, b.proxy_name, b.login FROM holiday_worked w LEFT JOIN people b ON b.id=w.by WHERE w.person_id=? AND w.day LIKE ?")
    .all(p.id, `${year}-%`) as { day: string; ts: number; name: string | null; proxy_name: string | null; login: string | null }[])
    .map(r => [r.day, { by: r.login ? display({ ...r, login: r.login }) : "", at: r.ts }]));
  const joined = joinedOf(con, p.id);
  const fed = federal(con, year).filter(h => !joined || h.date >= joined).map(h => ({ ...h, worked: worked.get(h.date) ?? null }));
  // With banking off (#222) a worked mark stays, but the day isn't back in the bank: every federal date counts.
  const off = banking(con) === "off";
  const floating = allowanceOf(con, p), size = fed.length + floating, federal_used = fed.filter(h => off || !h.worked).length, other_used = otherIn(con, p.id, year, skip);
  const used = federal_used + other_used;
  return { person_id: p.id, name: display(p), year, federal: fed, floating, own: p.floating_allowance !== null, size, federal_used, other_used, used, left: Math.max(0, size - used) };
}

/** "11 federal + 1 floating". */
const parts = (b: Bank) => `${b.federal.length} federal + ${b.floating} floating`;

/** 400 when the Holiday days among `days` would use more than `p` has left in a year they touch. `skip`: the entry
 * being changed, whose days are given back first. */
export function overBank(con: Database, p: Person, days: readonly DaySpec[], skip: number): Reply | null {
  const years = new Map<number, number>();
  for (const d of days) if (d.type === "holiday") years.set(+d.day.slice(0, 4), (years.get(+d.day.slice(0, 4)) ?? 0) + 1);
  for (const [y, need] of years) {
    const b = bank(con, p, y, skip);
    if (!b.left) return err(400, `${b.name} has no Holiday days left in ${y} (${parts(b)} used). Pick PTO instead, or a PM can free one by marking a federal day as worked.`);
    if (need > b.left) return err(400, `That would use ${need} Holiday days in ${y}, but ${b.name} has ${b.left} left (${parts(b)}). Pick PTO for the rest.`);
  }
  return null;
}

/** /api/floating: PUT /api/floating/default {allowance} (admins), PUT /api/floating/banking {mode} (admins, #222), PUT /api/floating/people/{id} {allowance or null}
 * (the person's PM or an admin; null goes back to the default). null for any other path. */
export function routeFloating(method: string, p: string[], b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "floating") return null;
  if (!me) return err(404, "Floating holidays need a sign-in proxy (--trust-user-header)");
  if (method !== "PUT") return err(404, "Unknown endpoint");
  const n = b.allowance;
  const bad = () => err(400, `allowance must be a whole number from 0 to ${MAX}`);
  const ts = now();
  if (p.length === 2 && p[1] === "default") {
    if (!can(me, "admin", { team_id: null })) return err(403, "Only an admin can set everyone's floating holidays");
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > MAX) return bad();
    setDefaultAllowance(con, me, n, ts);
    return [{ allowance: n }, 200];
  }
  if (p.length === 2 && p[1] === "banking") {
    if (!can(me, "admin", { team_id: null })) return err(403, "Only an admin can change Holiday banking");
    const mode = BANKINGS.find(m => m === b.mode);
    if (!mode) return err(400, `mode must be one of ${BANKINGS.join(", ")}`);
    setBanking(con, me, mode, ts);
    return [{ mode }, 200];
  }
  if (p.length === 3 && p[1] === "people") {
    const person = Number.isInteger(Number(p[2])) ? personById(con, Number(p[2])) : null;
    if (!person) return err(404, "Person not found");
    if (!can(me, "team", { team_id: person.team_id })) return err(403, "Only an admin or the person's PM can change their floating holidays");
    // As for People & teams: only an admin changes an admin.
    if (person.role === "admin" && me.role !== "admin") return err(403, "Only an admin can change an admin's floating holidays");
    if (n !== null && (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > MAX)) return bad();
    if (n !== person.floating_allowance) {
      con.query("UPDATE people SET floating_allowance=?, rev=rev+1 WHERE id=?").run(n, person.id);
      logTeamChange(con, me, "floating", person.id, person.team_id, { name: display(person), person_id: person.id, team_id: person.team_id, allowance: person.floating_allowance },
        { name: display(person), person_id: person.id, team_id: person.team_id, allowance: n }, ts);
    }
    return [bank(con, personById(con, person.id)!, +today(CFG.timezone).slice(0, 4)), 200];
  }
  return err(404, "Unknown endpoint");
}
