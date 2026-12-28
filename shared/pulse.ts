// Team health check (#405): what the server and the page both need.

/** Fewest answers a closed round shows averages for: fewer would give people's scores away. */
export const MIN_ANSWERS = 3;

/** Most questions a team asks, and a question's longest text. */
export const MAX_QUESTIONS = 8, QUESTION_LEN = 120;

/** What a second go at a question already on the list is told. */
export const DUP_QUESTION = 'That question is already on the list';
const key = (q: string) => q.trim().replace(/\s+/g, ' ').toLowerCase();
const repeats = (qs: readonly string[], i: number) => !!key(qs[i]!) && qs.findIndex(q => key(q) === key(qs[i]!)) < i;
/** The place of the first question that repeats an earlier one, capitals and spacing aside; -1 when each is asked once. */
export const dupQuestion = (qs: readonly string[]) => qs.findIndex((_, i) => repeats(qs, i));
/** The questions without the repeats. */
export const uniqueQuestions = (qs: readonly string[]) => qs.filter((_, i) => !repeats(qs, i));
/** A round's questions as columns to tell apart: a round from before repeats were refused may ask one twice, and its
 * second gets " (2)", so each keeps its own average. */
export function questionCols(qs: readonly string[]): string[] {
  const n = new Map<string, number>();
  return qs.map(q => { const k = (n.get(q) ?? 0) + 1; n.set(q, k); return k > 1 ? `${q} (${k})` : q });
}
