// The sprint after the team's last one (#746), as Create sprint suggests it: the next name in the series, as many days,
// from the day after it. Pure.
import { dayNum, isoDay, weekday } from '../../../shared/dates';
import { sameName } from './core';

/** The Monday on or after day number n. */
const monday = (n: number) => n + (7 - weekday(n)) % 7;
/** The next name in the series: the last number up by one ("27.2.3" gives "27.2.4", "S09" gives "S10"), past any name
 * taken; "Sprint 1" when the name has no number at its end. */
function nextName(last: string | undefined, taken: readonly string[]): string {
  const m = /^(.*?)(\d+)\s*$/.exec(last ?? '') ?? ['', 'Sprint ', '0'];
  for (let n = +m[2] + 1; ; n++) {
    const name = m[1] + String(n).padStart(m[2].length, '0');
    if (!taken.some(t => sameName(t, name))) return name;
  }
}

/** all: the team's sprints in date order. The first day skips a weekend, and is never in the past: after a gap it is
 * today. With no sprint yet: two weeks from the coming Monday. */
export function nextSprint(all: readonly { name: string; start: string; end: string }[], today: string): { name: string; start: string; end: string } {
  const last = all[all.length - 1], name = nextName(last?.name, all.map(s => s.name));
  if (!last) { const s = monday(dayNum(today)!); return { name, start: isoDay(s), end: isoDay(s + 11) } }
  const from = Math.max(dayNum(last.end)! + 1, dayNum(today)!), start = weekday(from) > 4 ? monday(from) : from;
  return { name, start: isoDay(start), end: isoDay(start + dayNum(last.end)! - dayNum(last.start)!) };
}
