// Workload per person (#411): for a team's sprints from the running one on, each person's available SP (the capacity
// table's rule, OOO included, #105/#106) next to the story points and tasks assigned to them in the team's plans. A
// task counts for a person in a sprint when its sprint field names the sprint and its owner is them (the person picked
// in the editor, #200, else their exact name or sign-in id: shared/ownerout.ts ownerOf). Only plans the asker may view count (per-plan access, #375); archived
// plans don't. Read only: it changes nothing.
import type { Database } from "bun:sqlite";
import { today } from "../shared/dates";
import { canSee, type Person } from "./access";
import { ownerOf } from "../shared/ownerout";
import { loads, type Dict } from "./compat";
import { CFG } from "./config";
import { planLevel } from "./planaccess";
import type { PlanRow } from "./plans";
import { err, type Reply } from "./routes";
import { sprintTable, sprintTitle, teamArg, type SprintRow } from "./sprints";

/** How many sprints from the running one the view covers. */
export const WORKLOAD_SPRINTS = 6;

/** counted (#556): whether the sprint's team totals include them; their own cell shows either way. */
interface Cell { available_sp: number | null; planned_sp: number | null; counted: boolean; assigned_sp: number; tasks: number; done: number }
const blank = (): Cell => ({ available_sp: null, planned_sp: null, counted: true, assigned_sp: 0, tasks: 0, done: 0 });

/** The team's tasks in the sprints named, from every plan of the team `me` may view: [owner id or null, owner name,
 * sprint, SP, done]. */
function teamTasks(con: Database, me: Person, team: number, names: ReadonlySet<string>): { plans: number; tasks: [number | null, string, string, number, boolean][] } {
  const rows = con.query("SELECT * FROM plans WHERE team_id=? AND archived=0").all(team) as PlanRow[];
  const out: [number | null, string, string, number, boolean][] = [];
  let plans = 0;
  for (const r of rows) {
    if (planLevel(me, r) === "none") continue;
    plans++;
    const items = (loads(r.data) as Dict).items;
    if (!Array.isArray(items)) continue;
    for (const it of items as Dict[]) {
      if (it?.type !== "task" || typeof it.sprint !== "string" || !names.has(it.sprint)) continue;
      const sp = typeof it.sp === "number" && Number.isFinite(it.sp) ? it.sp : 0;
      out.push([typeof it.ownerId === "number" ? it.ownerId : null, typeof it.owner === "string" ? it.owner : "", it.sprint, sp, it.status === "done"]);
    }
  }
  return { plans, tasks: out };
}

/** GET /api/workload?team= */
export function routeWorkload(method: string, p: string[], q: Map<string, string>, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "workload") return null;
  if (!me) return err(404, "Workload needs a sign-in proxy (--trust-user-header)");
  if (p.length !== 1 || method !== "GET") return err(404, "Unknown endpoint");
  const team = teamArg(q.get("team"), me);
  if (Array.isArray(team)) return team;
  if (team === null) return [{ team_id: null, sprints: [], people: [], unassigned: [], plans: 0 }, 200];
  if (team !== me.team_id && !canSee(me, { team_id: team })) return err(403, "You can only see your own team's workload");
  const sprints = con.query('SELECT * FROM sprints WHERE team_id=? AND "end">=? ORDER BY start LIMIT ?').all(team, today(CFG.timezone), WORKLOAD_SPRINTS) as SprintRow[];
  const col = new Map(sprints.map((s, i) => [s.name, i]));
  const people = new Map<number, { person_id: number; name: string; in_team: boolean; sprints: Cell[] }>();
  const row = (id: number, name: string, inTeam: boolean) => {
    let r = people.get(id);
    if (!r) people.set(id, r = { person_id: id, name, in_team: inTeam, sprints: sprints.map(blank) });
    return r;
  };
  sprints.forEach((s, i) => {
    for (const c of (sprintTable(con, s) as { rows: { person_id: number; name: string; in_team: boolean; planned_sp: number | null; available_sp: number | null; counted: boolean }[] }).rows) {
      const cell = row(c.person_id, c.name, c.in_team).sprints[i]!;
      cell.planned_sp = c.planned_sp;
      cell.available_sp = c.available_sp;
      cell.counted = c.counted;
    }
  });
  const login = new Map((con.query("SELECT id, login FROM people").all() as { id: number; login: string }[]).map(x => [x.id, x.login]));
  const who = [...people.values()].map(r => ({ id: r.person_id, name: r.name, login: login.get(r.person_id) ?? "" }));
  const { plans, tasks } = teamTasks(con, me, team, new Set(col.keys()));
  const unassigned = sprints.map(blank);
  for (const [oid, owner, sprint, sp, done] of tasks) {
    const p = ownerOf(oid === null ? { owner } : { owner, ownerId: oid }, who), i = col.get(sprint)!, r = p && people.get(p.id);
    const cell = r ? r.sprints[i]! : unassigned[i]!;
    cell.assigned_sp += sp;
    cell.tasks++;
    if (done) cell.done++;
  }
  // People off the team with nothing assigned and no SP here are history, not workload.
  const list = [...people.values()].filter(r => r.in_team || r.sprints.some(c => c.tasks || c.planned_sp !== null))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return [{ team_id: team, sprints: sprints.map(s => ({ id: s.id, name: s.name, title: sprintTitle(s), start: s.start, end: s.end })), people: list,
    unassigned: unassigned.map(c => ({ assigned_sp: c.assigned_sp, tasks: c.tasks, done: c.done })), plans }, 200];
}
