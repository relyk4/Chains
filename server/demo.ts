// Demo sign-in (--demo-users): sample people the page can switch between, and the sample data they share. Only used
// when the setting is on; without it nothing here runs and the X-Demo-User header is ignored.
import type { Database } from "bun:sqlite";
import { dayNum, isWorkday, isoDay, today, weekday } from "../shared/dates";
import { teamHolidays } from "./holidays";
import { CFG } from "./config";
import { now } from "./compat";

/** The header the page sets to the chosen person's sign-in id. It takes the trusted sign-in header's place. */
export const DEMO_HEADER = "X-Demo-User";
/** Demo sign-in's groups header (#212): a request may send its own groups in it (tests do); without it the server
 * uses the sample person's groups, as a sign-in proxy would send them. */
export const DEMO_GROUPS_HEADER = "X-Demo-Groups";

type DemoRole = "admin" | "pm" | "member";

/** One sample person: the sign-in id the page sends, the display name the server records, and the role and team
 * they are meant to have once people and teams exist (#102). team is null for someone not on a team yet. groups: what
 * a sign-in proxy would send for them (#212). */
interface DemoPerson { id: string; name: string; role: DemoRole; team: string | null; groups: readonly string[] }

export const DEMO_TEAM = "Data platform";
/** The sample team's group and PM group, mapped to it by the "groups" seed step (the team stays managed in Chains
 * until an admin switches it to follow the group). */
const DEMO_GROUP = "/teams/data-platform", DEMO_PM_GROUP = "/teams/data-platform/pms";

export const DEMO_PEOPLE: readonly DemoPerson[] = [
  { id: "ada@demo.example", name: "Ada Admin", role: "admin", team: DEMO_TEAM, groups: [DEMO_GROUP] },
  { id: "pat@demo.example", name: "Pat Manager", role: "pm", team: DEMO_TEAM, groups: [DEMO_GROUP, DEMO_PM_GROUP] },
  { id: "mo@demo.example", name: "Mo Member", role: "member", team: DEMO_TEAM, groups: [DEMO_GROUP] },
  { id: "sam@demo.example", name: "Sam Member", role: "member", team: DEMO_TEAM, groups: [DEMO_GROUP] },
  // In the team's group but not on the team yet: she joins it at her next sign-in once the team follows its group.
  { id: "new@demo.example", name: "Nia Newcomer", role: "member", team: null, groups: [DEMO_GROUP] },
];

/** One step of sample data. Each runs once per database, in this order, and is remembered by its key. */
interface SeedStep { key: string; run: (con: Database) => void }

// Later tickets append steps here, never edit or reorder ones that shipped: a database seeded by an older build gets
// only the new steps on its next start. #103, #105, #107, #149 and #207 add sample OOO, sprints, past OOO,
// a floating holiday and a part-day OOO for these people.
const STEPS: SeedStep[] = [
  // People and teams had no tables yet when this shipped (#134); "people" below writes them.
  { key: "team", run: () => {} },
  // DEMO_PEOPLE and DEMO_TEAM as rows, with their roles (#102). Someone who already signed in keeps their row.
  { key: "people", run: con => {
    const ts = now();
    con.query("INSERT INTO teams(name, created) VALUES (?, ?) ON CONFLICT(name) DO NOTHING").run(DEMO_TEAM, ts);
    const team = (con.query("SELECT id FROM teams WHERE name=?").get(DEMO_TEAM) as { id: number }).id;
    const add = con.query("INSERT INTO people(login, name, team_id, role, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT(login) DO NOTHING");
    for (const p of DEMO_PEOPLE) add.run(p.id, p.name, p.team === null ? null : team, p.role, ts);
  } },
  // Sample OOO (#103), around the day the database was seeded: Sam is out today, Mo next week, Pat later this month.
  { key: "ooo", run: con => {
    const ts = now(), t = dayNum(today(CFG.timezone))!, monday = t - weekday(t) + 7;
    const add = con.query('INSERT INTO ooo(person_id, start, "end", note, created_by, created, updated) SELECT id, ?, ?, ?, id, ?, ? FROM people WHERE login=?');
    const rows: [string, number, number, string][] = [
      ["sam@demo.example", t, t + 1, "Training"],
      ["mo@demo.example", monday, monday + 2, "Vacation"],
      ["pat@demo.example", monday + 10, monday + 11, ""],
    ];
    for (const [login, a, b, note] of rows) add.run(isoDay(a), isoDay(b), note, ts, ts, login);
  } },
  // Sample sprints and SP (#105): ten two-week sprints for the team, the current one (Sprint 9, which Mo's OOO next
  // week falls in) and the next one, with planned and completed SP for the eight that have ended. The current and next
  // sprints store none, so their planned SP is auto (#493): 1 per working day less time off; only Mo's 10 in the current
  // one is typed, so his OOO next week flags it.
  { key: "sprints", run: con => {
    const ts = now(), t = dayNum(today(CFG.timezone))!, monday = t - weekday(t);
    const team = (con.query("SELECT id FROM teams WHERE name=?").get(DEMO_TEAM) as { id: number } | null)?.id;
    if (team === undefined) return;
    const members = con.query("SELECT id FROM people WHERE team_id=? ORDER BY id").all(team) as { id: number }[];
    const mo = (con.query("SELECT id FROM people WHERE login='mo@demo.example'").get() as { id: number } | null)?.id;
    const sprint = con.query('INSERT INTO sprints(team_id, name, start, "end", created, updated) VALUES (?, ?, ?, ?, ?, ?)');
    const cap = con.query("INSERT INTO capacity(sprint_id, person_id, planned_sp, completed_sp, updated, rev) VALUES (?, ?, ?, ?, ?, 1)");
    for (let i = 1; i <= 10; i++) {
      const start = monday + (i - 9) * 14, end = start + 11;
      const id = Number(sprint.run(team, `Sprint ${i}`, isoDay(start), isoDay(end), ts, ts).lastInsertRowid);
      members.forEach((m, j) => {
        const planned = 6 + ((i * 3 + j * 2) % 5), done = end < t ? planned - ((i + j) % 4 === 0 ? 2.5 : (i + j) % 3 === 0 ? 1 : 0) + ((i * j) % 5 === 1 ? 1 : 0) : null;
        if (end < t) cap.run(id, m.id, planned, done, ts);
        else if (i === 9 && m.id === mo) cap.run(id, m.id, 10, null, ts);
      });
    }
  } },
  // OOO in past sprints (#107), so velocity's available SP differ from planned: a day or three for each person.
  { key: "velocity", run: con => {
    const ts = now(), t = dayNum(today(CFG.timezone))!, monday = t - weekday(t), start = (i: number) => monday + (i - 9) * 14;
    const add = con.query('INSERT INTO ooo(person_id, start, "end", note, created_by, created, updated) SELECT id, ?, ?, ?, id, ?, ? FROM people WHERE login=?');
    const rows: [string, number, number, string][] = [
      ["ada@demo.example", start(4) + 2, start(4) + 2, ""],
      ["mo@demo.example", start(6) + 7, start(6) + 8, "Vacation"],
      ["sam@demo.example", start(7) + 2, start(7) + 4, "Training"],
      ["pat@demo.example", start(8), start(8) + 1, ""],
      ["mo@demo.example", start(3) + 3, start(3) + 4, "Out sick"],
    ];
    for (const [login, a, b, note] of rows) add.run(isoDay(a), isoDay(b), note, ts, ts, login);
  } },
  // Floating holidays (#149): 2 a year for everyone, and Sam took one in Sprint 8 (when that was this year).
  { key: "floating", run: con => {
    const ts = now(), t = dayNum(today(CFG.timezone))!;
    // Thursday two weeks back, or the working day before it when that is a holiday.
    let n = t - weekday(t) - 14 + 3;
    const hol = teamHolidays(con, isoDay(n - 14), isoDay(n));
    while (!isWorkday(isoDay(n), hol)) n--;
    const day = isoDay(n);
    con.query("INSERT INTO team_settings(key, value) VALUES ('floating_default', '2') ON CONFLICT(key) DO NOTHING").run();
    if (day.slice(0, 4) !== isoDay(t).slice(0, 4)) return;
    con.query(`INSERT INTO ooo(person_id, start, "end", note, kind, created_by, created, updated) SELECT id, ?, ?, '', 'floating', id, ?, ? FROM people p
      WHERE login='sam@demo.example' AND NOT EXISTS (SELECT 1 FROM ooo o WHERE o.person_id=p.id AND o.start<=? AND o."end">=?)`).run(day, day, ts, ts, day, day);
  } },
  // Time off types (#207): Ada away for part of next Tuesday morning, which doesn't change her capacity.
  { key: "types", run: con => {
    const ts = now(), t = dayNum(today(CFG.timezone))!, day = isoDay(t - weekday(t) + 8);
    con.query(`INSERT INTO ooo(person_id, start, "end", note, days, created_by, created, updated) SELECT id, ?, ?, 'Dentist', ?, id, ?, ? FROM people p
      WHERE login='ada@demo.example' AND NOT EXISTS (SELECT 1 FROM ooo o WHERE o.person_id=p.id AND o.start<=? AND o."end">=?)`)
      .run(day, day, JSON.stringify([{ day, type: "ooo", from: "09:00", to: "10:30" }]), ts, ts, day, day);
  } },
  // Teams from groups (#212): the sample team's group and PM group, still managed in Chains, so an admin only has to
  // switch it to follow its group. A group already mapped to another team is left alone.
  { key: "groups", run: con => {
    con.query("UPDATE teams SET grp=?, pm_grp=? WHERE name=? AND grp IS NULL AND NOT EXISTS (SELECT 1 FROM teams WHERE grp IN (?, ?) OR pm_grp IN (?, ?))")
      .run(DEMO_GROUP, DEMO_PM_GROUP, DEMO_TEAM, DEMO_GROUP, DEMO_PM_GROUP, DEMO_GROUP, DEMO_PM_GROUP);
  } },
  // PTO (#210): starting balances from HR on Jan 1 this year, and Sam starting on Mar 1, so Time off has numbers.
  { key: "pto", run: con => {
    const ts = now(), y = today(CFG.timezone).slice(0, 4);
    for (const [login, hours] of [["ada@demo.example", 24], ["mo@demo.example", 40], ["pat@demo.example", 8], ["sam@demo.example", 0]] as const)
      con.query("INSERT INTO pto_ledger(person_id, day, kind, hours, note, by, ts) SELECT id, ?, 'start', ?, '', NULL, ? FROM people WHERE login=? ON CONFLICT DO NOTHING").run(`${y}-01-01`, hours, ts, login);
    con.query("INSERT INTO pto_people(person_id, joined) SELECT id, ? FROM people WHERE login='sam@demo.example' ON CONFLICT DO NOTHING").run(`${y}-03-01`);
  } },
  // A PI (#227) over Sprints 7 to 10, so the Team tab plans one: two ended, the current one and the next.
  { key: "pis", run: con => {
    const team = (con.query("SELECT id FROM teams WHERE name=?").get(DEMO_TEAM) as { id: number } | null)?.id;
    if (team === undefined) return;
    const ts = now(), id = Number(con.query("INSERT INTO pis(team_id, name, created, updated) VALUES (?, 'PI 1', ?, ?)").run(team, ts, ts).lastInsertRowid);
    con.query("UPDATE sprints SET pi_id=? WHERE team_id=? AND name IN ('Sprint 7', 'Sprint 8', 'Sprint 9', 'Sprint 10')").run(id, team);
  } },
];

/** Run the seed steps this database hasn't had yet, in one transaction. Returns the keys it ran. */
export function seedDemo(con: Database): string[] {
  return con.transaction(() => {
    con.run("CREATE TABLE IF NOT EXISTS demo_seed(step TEXT PRIMARY KEY, ts REAL NOT NULL)");
    const done = new Set((con.query("SELECT step FROM demo_seed").all() as { step: string }[]).map(r => r.step));
    const ran: string[] = [];
    for (const s of STEPS) {
      if (done.has(s.key)) continue;
      s.run(con);
      con.run("INSERT INTO demo_seed(step, ts) VALUES (?, ?)", [s.key, now()]);
      ran.push(s.key);
    }
    return ran;
  })();
}
