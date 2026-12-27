// Whether a sprint is planned, active or closed (#745), the one answer every part of the server asks for. A team's
// sprints start and close by hand (teams.sprint_mode 'hand', what a new team gets) or by their dates (null, as before
// #745). A sprint synced from a tracker takes its state from there, whatever the team's setting: the sync writes the
// same started and closed columns a person's Start and Close do.
import type { Database } from "bun:sqlite";
import { dateState, type SprintState } from "../shared/sprintstate";
import { today } from "../shared/dates";
import { CFG } from "./config";
import { loads, type Dict } from "./compat";
import type { SprintRow } from "./sprints";

/** Does the team start and close its sprints by hand? */
export const byHand = (con: Database, team: number): boolean =>
  (con.query("SELECT sprint_mode m FROM teams WHERE id=?").get(team) as { m: string | null } | null)?.m === "hand";

/** The tracker a sprint's state comes from: it was synced with one, and the team still takes its sprints from there. */
export function tracker(con: Database, s: SprintRow): "jira" | "gitlab" | null {
  if (s.ext_id === null || !s.synced || (loads(s.synced) as Dict).state === undefined) return null;
  return (con.query("SELECT 'jira' k FROM jira_boards WHERE team_id=?1 UNION ALL SELECT 'gitlab' FROM gitlab_iterations WHERE team_id=?1").get(s.team_id) as { k: "jira" | "gitlab" } | null)?.k ?? null;
}

/** As its Start and Close say. */
export const handState = (s: Pick<SprintRow, "started" | "closed">): SprintState => (s.closed !== null ? "closed" : s.started !== null ? "active" : "planned");
/** Its state is someone's say, or a tracker's, rather than its dates'. */
export const stated = (con: Database, s: SprintRow): boolean => byHand(con, s.team_id) || tracker(con, s) !== null;
export const sprintState = (con: Database, s: SprintRow): SprintState => (stated(con, s) ? handState(s) : dateState(s, today(CFG.timezone)));
export const ended = (con: Database, s: SprintRow): boolean => sprintState(con, s) === "closed";

/** A day as the time kept for it: its noon, so it reads as that day in any time zone. */
export const dayTs = (day: string): number => Date.parse(day + "T12:00:00Z") / 1000;

/** A team switched to starting and closing by hand: its sprints begin where their dates had them, so nothing that had
 * ended opens again and the one under way stays active. */
export function takeOver(con: Database, team: number): void {
  const day = today(CFG.timezone);
  for (const s of con.query("SELECT * FROM sprints WHERE team_id=?").all(team) as SprintRow[]) {
    if (tracker(con, s) !== null || s.closed !== null) continue;
    const st = dateState(s, day), started = st === "planned" ? null : s.started ?? dayTs(s.start), closed = st === "closed" ? dayTs(s.end) : null;
    if (started !== s.started || closed !== s.closed) con.query("UPDATE sprints SET started=?, closed=? WHERE id=?").run(started, closed, s.id);
  }
}
