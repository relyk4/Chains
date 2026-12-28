// A typed date: the text a date field (ui/DateField.tsx) or a Grid date cell takes, and why it refuses text it can't
// hold (#578). Pure functions; values are YYYY-MM-DD or '' (no date).
import { isoDay, MON, today, yearDay, ymdNum } from '../../../shared/dates';
import { dObj, MONTHS } from './core';

const MON3 = MON.map(m => m.toLowerCase());
/** The years a typed date may fall in. */
const Y0 = 1900, Y1 = 2200;

/** Year, month (1-12) and day as a date, or '' when that day doesn't exist (Feb 31, month 13) or is out of range. */
function ymd(y: number, m: number, d: number) {
  const n = ymdNum(y, m, d), t = dObj(n);
  return y >= Y0 && y <= Y1 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? isoDay(n) : '';
}

/** Typed text as year (null when left out), month and day, before any check that the day exists; null when the text
 * isn't written as a date at all. */
function parts(t: string): { y: number | null; mo: number; d: number } | null {
  let r: RegExpMatchArray | null;
  if ((r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return { y: +r[1]!, mo: +r[2]!, d: +r[3]! };
  if ((r = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/))) {
    const a = +r[1]!, b = +r[2]!, [mo, d] = a > 12 ? [b, a] : [a, b];
    return { y: r[3] ? (r[3].length === 2 ? 2000 + +r[3] : +r[3]) : null, mo, d };
  }
  const name = (s: string) => MON3.indexOf(s) + 1;
  if ((r = t.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*\.?(?:[\s,-]+(\d{4}))?$/)) && name(r[2]!)) return { y: r[3] ? +r[3] : null, mo: name(r[2]!), d: +r[1]! };
  if ((r = t.match(/^([a-z]{3})[a-z]*\.?[\s-]+(\d{1,2})(?:[\s,-]+(\d{4}))?$/)) && name(r[1]!)) return { y: r[3] ? +r[3] : null, mo: name(r[1]!), d: +r[2]! };
  return null;
}

/** The parts as a date, or '' when that day doesn't exist. Without a year it's the next time that day comes, today
 * included. */
function dayOf({ y, mo, d }: { y: number | null; mo: number; d: number }) {
  if (y !== null) return ymd(y, mo, d);
  const now = today(), ty = +now.slice(0, 4);
  let v = ymd(ty, mo, d); if (v && v < now) v = ymd(ty + 1, mo, d); if (!v) v = ymd(ty + 1, mo, d);
  return v;
}

/**
 * Typed text as a date: a month name with the day (Dec 24, 2026 as the box shows it, 24 Dec 2026), M/D/YYYY (D/M/YYYY
 * when the first part can't be a month) or ISO (2026-12-24). A day that doesn't exist is refused, never rolled over. Without a year
 * (Dec 24, 12/24) it's the next time that day comes, today included. While typing only text with a four-digit year
 * counts, so "1/2/20" or "Dec 2" isn't saved halfway through, and an ISO date only with a two-digit day, so
 * "2027-02-3" on the way to "2027-02-31" isn't saved as Feb 3 (#578).
 */
export function readDate(s: string, typing: boolean, min?: string, max?: string): string | null {
  const t = s.trim().toLowerCase(); if (!t) return '';
  const p = parts(t); if (!p) return null;
  if (typing && (p.y === null || !/\d{4}/.test(t) || /^\d{4}-\d{1,2}-\d$/.test(t))) return null;
  const v = dayOf(p);
  return v && (!min || v >= min) && (!max || v <= max) ? v : null;
}

/** What a field says to text that isn't a date at all (#613): the ways it takes one. */
const NOT_DATE = 'Not a date. Type one such as Mar 31, 2027, 3/31/2027 or 2027-03-31.';
/** What a field that must have a date says when it's left empty (#613). */
export const DATE_NEEDED = 'This needs a date, such as Mar 31, 2027.';

/**
 * Why committed text isn't a date a field takes, saying what it does take; '' when the text is one, or blank. Text
 * that isn't written as a date says how to write one (#613); a day that doesn't exist says so ("There's no February
 * 31, 2027: February 2027 has 28 days."); a day outside min..max says `outside` when given (an order rule such as
 * GRP_ORDER), else the range.
 */
export function dateWhy(s: string, min?: string, max?: string, outside?: string): string {
  const t = s.trim().toLowerCase(); if (!t) return '';
  const p = parts(t); if (!p) return NOT_DATE;
  const v = dayOf(p);
  if (!v) {
    if (p.y !== null && (p.y < Y0 || p.y > Y1)) return `Dates run from ${Y0} to ${Y1}.`;
    if (p.mo < 1 || p.mo > 12) return `There's no month ${p.mo}: months run from 1 to 12.`;
    const m = MONTHS[p.mo - 1]!, my = p.y === null ? m : `${m} ${p.y}`, last = dObj(ymdNum(p.y ?? 2000, p.mo + 1, 0)).getUTCDate();
    return `There's no ${m} ${p.d}${p.y === null ? '' : ', ' + p.y}: ${my} has ${p.y === null && p.mo === 2 ? 'at most ' : ''}${last} days.`;
  }
  if ((!min || v >= min) && (!max || v <= max)) return '';
  return outside ?? (min && max ? `Pick a day from ${yearDay(min)} to ${yearDay(max)}.` : min ? `Pick ${yearDay(min)} or later.` : `Pick ${yearDay(max!)} or earlier.`);
}
