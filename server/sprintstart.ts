// Starting, closing and reopening a sprint by hand (#745), and a team's setting for it. Closing early ends the sprint
// that day and keeps the end it was planned to have; reopening puts that back while it still fits.
import type { Database } from "bun:sqlite";
import { today } from "../shared/dates";
import { can, type Person } from "./access";
import { logTeamChange } from "./changes";
import { now, type Dict } from "./compat";
import { CFG } from "./config";
import { stale } from "./people";
import { err, type Reply } from "./routes";
import { mayPriv, seesSprints } from "./privs";
import { NOT_ALLOWED, NOT_SPRINTS, overlap, ownSprint, saveSprint, sprintById, sprintFields, sprintJson, sprintList, sprintRec, teamArg, type SprintRow } from "./sprints";
import { byHand, sprintState, stated, takeOver } from "./sprintstate";

const BY_DATES = "This team's sprints start and close by their dates. Switch the team to By hand first";

/** The team's other sprint that is active, which has to close first. */
const otherActive = (con: Database, s: SprintRow) =>
  (con.query("SELECT * FROM sprints WHERE team_id=? AND id!=? ORDER BY start").all(s.team_id, s.id) as SprintRow[]).find(x => sprintState(con, x) === "active") ?? null;

/** /api/sprints/mode and /api/sprints/{id}/start, /close and /reopen. null for any other path. */
export function routeSprintStart(method: string, p: string[], b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "sprints" || !me) return null;
  if (p.length === 2 && p[1] === "mode") return modeRoute(method, b, con, me);
  if (p.length !== 3 || !["start", "close", "reopen"].includes(p[2]!) || method !== "POST") return null;
  const s = Number.isInteger(Number(p[1])) ? sprintById(con, Number(p[1])) : null;
  if (!s || !seesSprints(con, me, s.team_id)) return err(404, "Sprint not found");
  if (!mayPriv(con, me, "sprints", s.team_id)) return err(403, NOT_SPRINTS);
  const conflict = stale(con, b, "sprint", s.rev, s.id, () => sprintJson(con, s));
  if (conflict) return conflict;
  if (!stated(con, s)) return err(409, BY_DATES);
  return p[2] === "start" ? start(con, me, s, b) : p[2] === "close" ? close(con, me, s) : reopen(con, me, s);
}

const done = (con: Database, me: Person, was: SprintRow, ts: number, extra: Dict = {}): Reply => {
  const s = sprintById(con, was.id)!;
  logTeamChange(con, me, "sprint", s.id, s.team_id, sprintRec(was), sprintRec(s), ts);
  return [{ ...sprintJson(con, s), ...extra }, 200];
};

function start(con: Database, me: Person, s: SprintRow, b: Dict): Reply {
  if (sprintState(con, s) !== "planned") return err(409, `${s.name} has already started`);
  const other = otherActive(con, s);
  if (other) return err(409, `Close ${other.name} first`);
  const f = sprintFields(b, s);
  if (Array.isArray(f)) return f;
  const ts = now(), bad = saveSprint(con, me, s, f, ts);
  if (bad) return bad;
  con.query("UPDATE sprints SET started=?, started_by=?, updated=?, rev=rev+1 WHERE id=?").run(ts, me.id, ts, s.id);
  return done(con, me, s, ts);
}

function close(con: Database, me: Person, s: SprintRow): Reply {
  if (sprintState(con, s) !== "active") return err(409, s.closed === null ? `${s.name} hasn't started` : `${s.name} is already closed`);
  const ts = now(), day = today(CFG.timezone), early = day < s.end;
  // A repeating sprint closed early no longer fills its slot, so it is the PM's now and the cadence leaves the slot be.
  if (early) ownSprint(con, s, ts);
  // Started and closed before its first day: its first day is all that is left of it.
  con.query('UPDATE sprints SET closed=?, closed_by=?, "end"=?, planned_end=?, updated=?, rev=rev+1 WHERE id=?')
    .run(ts, me.id, early ? (day < s.start ? s.start : day) : s.end, early ? s.end : null, ts, s.id);
  return done(con, me, s, ts);
}

function reopen(con: Database, me: Person, s: SprintRow): Reply {
  if (sprintState(con, s) !== "closed") return err(409, `${s.name} isn't closed`);
  const other = otherActive(con, s);
  if (other) return err(409, `Close ${other.name} first`);
  const ts = now(), clash = s.planned_end === null ? null : overlap(con, s.team_id, s.start, s.planned_end, s.id);
  con.query('UPDATE sprints SET started=COALESCE(started, ?), closed=NULL, closed_by=NULL, "end"=?, planned_end=?, updated=?, rev=rev+1 WHERE id=?')
    .run(ts, clash ? s.end : s.planned_end ?? s.end, clash ? s.planned_end : null, ts, s.id);
  return done(con, me, s, ts, clash ? { note: `It still ends ${s.end}: its planned end, ${s.planned_end}, no longer fits. ${(clash[0] as { error: string }).error}` } : {});
}

/** PUT /api/sprints/mode {team_id, by_hand}: whether the team starts and closes its sprints by hand. */
function modeRoute(method: string, b: Dict, con: Database, me: Person): Reply {
  if (method !== "PUT") return err(404, "Unknown endpoint");
  const team = teamArg(b.team_id, me);
  if (Array.isArray(team)) return team;
  if (team === null) return err(400, "You are not on a team, so there are no sprints to set");
  if (!con.query("SELECT 1 FROM teams WHERE id=?").get(team)) return err(404, "Team not found");
  if (!can(me, "team", { team_id: team })) return err(403, NOT_ALLOWED);
  if (typeof b.by_hand !== "boolean") return err(400, "by_hand must be true or false");
  if (byHand(con, team) !== b.by_hand) {
    con.query("UPDATE teams SET sprint_mode=? WHERE id=?").run(b.by_hand ? "hand" : null, team);
    if (b.by_hand) takeOver(con, team);
    logTeamChange(con, me, "sprint_mode", team, team, { team_id: team, by_hand: !b.by_hand }, { team_id: team, by_hand: b.by_hand }, now());
  }
  return [sprintList(con, me, team), 200];
}
