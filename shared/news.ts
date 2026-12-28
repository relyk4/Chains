// How far one person has got in What's new (#988), the same on the page and the server. The page owns the entries
// (web/src/model/news.ts); this is only which of them were read, and where the person came in.

/** start: how many entries were out before the person's first visit, so those updates aren't new to them; null before
 * that visit. seen: ids of the entries they have read. */
export interface NewsSeen { start: number | null; seen: string[] }

/** The most entries one person's progress holds: decades of updates. */
export const MAX_NEWS = 500;
const ID = /^[a-z0-9-]{1,40}$/;

/** x as progress, each id once; null when it isn't one. Either part may be left out. */
export function newsSeen(x: unknown): NewsSeen | null {
  if (typeof x !== "object" || x === null) return null;
  const { start = null, seen = [] } = x as { start?: unknown; seen?: unknown };
  if (start !== null && !(typeof start === "number" && Number.isInteger(start) && start >= 0 && start <= MAX_NEWS)) return null;
  if (!Array.isArray(seen) || seen.length > MAX_NEWS || !seen.every((id): id is string => typeof id === "string" && ID.test(id))) return null;
  return { start, seen: [...new Set(seen)] };
}

/** Both together. Progress only grows: read stays read, and of two starts the earlier one stands, so no tab or computer
 * that is behind can bring back what was read or hide what wasn't. */
export function mergeNews(a: NewsSeen, b: NewsSeen): NewsSeen {
  return { start: a.start === null ? b.start : b.start === null ? a.start : Math.min(a.start, b.start), seen: [...new Set([...a.seen, ...b.seen])].slice(0, MAX_NEWS) };
}
