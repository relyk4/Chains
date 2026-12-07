// Who's out (#206): your team's whole days off in the next ten working days, "Mo · Dec 8–10 · 3 days", today's
// absentees first, and the team's holidays. A panel at the top of Capacity and lines in the sidebar Calendar button's
// tooltip; both read the calendar the server sends, so they update with it.
import { monDay } from '../../../shared/dates';
import { pl } from '../model/core';
import type { OutSoon } from '../state/ooo';

/** "Dec 8", "Dec 8–10", "Dec 30 – Jan 2". */
const span = (a: string, b: string) => (a === b ? monDay(a) : a.slice(0, 7) === b.slice(0, 7) ? `${monDay(a)}–${+b.slice(8)}` : `${monDay(a)} – ${monDay(b)}`);

export const EMPTY = 'Everyone\'s in for the next two weeks.';

/** One line per stretch and per holiday, in order. */
export function outLines(o: OutSoon, today: string): { key: string; text: string; now: boolean }[] {
  return [
    ...o.people.flatMap(p => p.spans.map(s => ({ key: `${p.person_id}:${s.start}`, text: `${p.name.split(' ')[0]} · ${span(s.start, s.end)} · ${pl(s.days, 'day')}`, now: s.start <= today && s.end >= today }))),
    ...o.holidays.map(h => ({ key: 'h:' + h.date, text: `${h.name} · ${monDay(h.date)} · everyone`, now: false })),
  ];
}

export function WhosOut({ o, today }: { o: OutSoon; today: string }) {
  const lines = outLines(o, today);
  return <section className="who-out" id="who-out" aria-labelledby="who-out-h">
    <h3 id="who-out-h">Who's out <span className="muted">{`· next two weeks, ${span(o.from, o.to)}`}</span></h3>
    {lines.length ? <ul>{lines.map(l => <li key={l.key} className={l.now ? 'now' : undefined}>{l.text}{l.now ? <span className="tt-chip pto">today</span> : null}</li>)}</ul>
      : <p className="hint" id="who-out-none">{EMPTY}</p>}
  </section>;
}
