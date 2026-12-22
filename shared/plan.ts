// Plan constants the server and the page share.

/** Plan fields that are view state: saved, but without a new rev, and kept as they are when someone else's version
 * loads. Each item's `collapsed` is view state too. */
export const VIEW_KEYS = ["view", "relOpen", "msCollapsed", "extCollapsed", "relCollapsed", "tl", "sample", "board", "story", "rmView"] as const;

/** The longest plan name (#641): the plan list keeps this much, so the name typed in the app bar stops there too. */
export const PLAN_NAME_MAX = 200;

/** The most story points a task or sprint capacity takes (#157); values go in halves from 0. */
export const MAX_SP = 999;

/** A task's dates as people read them (#562), by stored field; objectives' and features' own startBy and due read the
 * same. Milestones' and externals' dates keep their own words. */
export const DATE_LABELS = { startBy: "Target start", due: "Target end", startedOn: "Actual start", doneOn: "Actual end" } as const;
