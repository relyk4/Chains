// Names of the files the page downloads.

/** A plan's name as part of a file name (#662): its letters in any alphabet, spaces as dashes, without what a file
 * system or a zip refuses (\ / : * ? " < > |, control characters) and the marks that turn text round. */
export const fileSafe = (s: string) => [...String(s || 'plan').normalize().replace(/[\\/:*?"<>|\p{Cc}\p{Cs}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim().replace(/\s+/g, '-')].slice(0, 60).join('') || 'plan';

/** A file name short enough for a toast: cut in the middle, since the end tells one download of a plan from another. */
export function shortFile(name: string, max = 40): string {
  const cs = [...name], end = 17;
  return cs.length > max ? cs.slice(0, max - end - 1).join('') + '…' + cs.slice(-end).join('') : name;
}
