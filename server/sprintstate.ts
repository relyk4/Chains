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

/** The tracker a sprint's state comes from: it was synced with one that is on and still syncs it, from the board or group
 * the team takes its sprints from. One no longer synced would keep its last state for good, so it goes by the team's own
 * setting. */
export function tracker(con: Database, s: SprintRow): "jira" | "gitlab" | null {
  if (!CFG.integrations || s.ext_id === null || !s.synced || (loads(s.synced) as Dict).state === undefined) return null;
  return (con.query(`SELECT 'jira' k FROM jira_boards b JOIN integrations i ON i.id='jira' AND i.enabled=1 WHERE b.team_id=?1 AND b.board_id=?2
    UNION ALL SELECT 'gitlab' FROM gitlab_iterations g JOIN integrations i ON i.id='gitlab' AND i.enabled=1 WHERE g.team_id=?1 AND g.scope=?2`).get(s.team_id, s.board_id) as { k: "jira" | "gitlab" } | null)?.k ?? null;
}

/** As its Start and Close say. */
export const handState = (s: Pick<SprintRow, "started" | "closed">): SprintState => (s.closed !== null ? "closed" : s.started !== null ? "active" : "planned");
/** Its state is someone's say, or a tracker's, rather than its dates'. */
export const stated = (con: Database, s: SprintRow): boolean => byHand(con, s.team_id) || tracker(con, s) !== null;
export const sprintState = (con: Database, s: SprintRow): SprintState => (stated(con, s) ? handState(s) : dateState(s, today(CFG.timezone)));
export const ended = (con: Database, s: SprintRow): boolean => sprintState(con, s) === "closed";

/** A day as the time kept for it: its noon, so it reads as that day in any time zone. */
export const dayTs = (day: string): number => Date.parse(day + "T12:00:00Z") / 1000;

/** Start and close a sprint nobody has closed where its dates have it by now. */
export function fromDates(con: Database, s: SprintRow): void {
  const st = dateState(s, today(CFG.timezone)), started = st === "planned" ? null : s.started ?? dayTs(s.start), closed = st === "closed" ? dayTs(s.end) : null;
  if (s.closed === null && (started !== s.started || closed !== null)) con.query("UPDATE sprints SET started=?, closed=? WHERE id=?").run(started, closed, s.id);
}
/** A team switched to starting and closing by hand: its sprints begin where their dates had them, so nothing that had
 * ended opens again and the one under way stays active. */
export function takeOver(con: Database, team: number): void {
  for (const s of con.query("SELECT * FROM sprints WHERE team_id=?").all(team) as SprintRow[]) if (tracker(con, s) === null) fromDates(con, s);
}
