// Where a sprint stands (#745): planned, active or closed. The server works it out (server/sprintstate.ts: by hand, by
// dates, or from a tracker) and sends it as `state` with every sprint. Whatever asks whether a sprint is current or has
// ended asks here, on the server's MCP tools and on the page alike.

export type SprintState = "planned" | "active" | "closed";
/** A sprint as sent: state is missing only on one from before it was sent, whose dates then say. */
export interface Stated { start: string; end: string; state?: SprintState }
/** With when it closed (Unix seconds) and who closed it, if someone here did. */
export interface Closed extends Stated { closed?: number | null; closed_by?: string | null }

/** By its dates: over the day after its end, under way from its first day. */
export const dateState = (s: { start: string; end: string }, day: string): SprintState => (s.end < day ? "closed" : s.start <= day ? "active" : "planned");
export const stateOf = (s: Stated, day: string): SprintState => s.state ?? dateState(s, day);
export const hasEnded = (s: Stated, day: string): boolean => stateOf(s, day) === "closed";
/** Of a team's sprints in date order: the active one, or null. */
export const activeSprint = <S extends Stated>(list: readonly S[], day: string): S | null => list.find(s => stateOf(s, day) === "active") ?? null;
/** The one to open on: the active one, else the next not closed, else the last. */
export const currentSprint = <S extends Stated>(list: readonly S[], day: string): S | null =>
  activeSprint(list, day) ?? list.find(s => !hasEnded(s, day)) ?? list[list.length - 1] ?? null;
/** Active past its end date: only someone closing it ends it. */
export const pastEnd = (s: Stated, day: string): boolean => stateOf(s, day) === "active" && s.end < day;
