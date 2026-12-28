// Plan constants the server and the page share.

/** Plan fields that are view state: saved, but without a new rev, and kept as they are when someone else's version
 * loads. Each item's `collapsed` is view state too. */
export const VIEW_KEYS = ["view", "relOpen", "msCollapsed", "extCollapsed", "relCollapsed", "tl", "sample", "board", "story", "rmView"] as const;

/** The longest plan name (#641): the plan list keeps this much, so the name typed in the app bar stops there too. */
export const PLAN_NAME_MAX = 200;
/** Longest name the server records a change under, without a sign-in. */
export const USER_NAME_MAX = 80;

/** The most story points a task or sprint capacity takes (#157); values go in halves from 0. */
export const MAX_SP = 999;

/** What a link has where the stored one leaves a field out (an older plan, or one written through the API): norm()
 * fills these in when the page loads the plan, and a field lock compares links after them (#769). */
export const LINK_DEF = { type: "FS", lag: 0, st: "auto", note: "" } as const;

/** The status an item of this type has while its stored one is missing: norm() fills it in, and a field lock compares
 * after it (#769). */
export const statusDef = (type: unknown) => (type === "ext" ? "pending" : "todo");

/** A task's dates as people read them (#562), by stored field; objectives' and features' own startBy and due read the
 * same. Milestones' and externals' dates keep their own words. */
export const DATE_LABELS = { startBy: "Target start", due: "Target end", startedOn: "Actual start", doneOn: "Actual end" } as const;

/** The longest name a person can be given (#589): the server keeps this much, so the fields stop there too. */
export const NAME_MAX = 80;
