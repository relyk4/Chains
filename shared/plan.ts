// Plan constants the server and the page share.

/** Plan fields that are view state: saved, but without a new rev, and kept as they are when someone else's version
 * loads. Each item's `collapsed` is view state too. */
export const VIEW_KEYS = ["view", "relOpen", "msCollapsed", "extCollapsed", "relCollapsed", "tl", "sample", "board", "story", "rmView"] as const;

/** The most story points a task or sprint capacity takes (#157); values go in halves from 0. */
export const MAX_SP = 999;
