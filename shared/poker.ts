// Scrum poker values both sides need.

/** The Fibonacci deck's value cards: the server's default deck, and what a final estimate picks from when the deck's
 * cards carry no points (T-shirt sizes without size points, #402). */
export const FIB = ["0", "0.5", "1", "2", "3", "5", "8", "13", "21"] as const;

/** The 3, 2, 1 before the cards turn over (#819): the seconds a countdown runs, and the last seconds of a vote timer
 * that every page draws large. */
export const COUNTDOWN_S = 3;

/** The longest description a story keeps. A task's longer Notes are cut to it, and the round says so (#809). */
export const STORY_DESC_MAX = 2000;

/** The story a session moves to after `current`: not estimated, not skipped; the first one below it, then from the top;
 * else none. The server moves on by it and the story list marks it Next (#804). */
export function nextStory(stories: readonly { id: string; sp: number | null; skipped: boolean }[], current: string | null): string | null {
  const open = (x: { id: string; sp: number | null; skipped: boolean }) => x.sp === null && !x.skipped && x.id !== current;
  const i = stories.findIndex(x => x.id === current);
  return (stories.slice(i + 1).find(open) ?? stories.find(open))?.id ?? null;
}
