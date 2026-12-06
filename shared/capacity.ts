// Suggested planned SP (#204): from the team's recent velocity per available day, each person's working days in the
// sprint (less their days off) and their default capacity. Shared by the server (the rate) and the page (the numbers).

/** One person in an ended sprint: completed SP (null: not entered), their available days and capacity %. */
interface DoneRow { completed_sp: number | null; days: number; capacity_pct: number }

/** SP completed per available person-day at full capacity over `rows` (people with completed SP entered); null when
 * there is nothing to go on. */
export function perDay(rows: readonly DoneRow[]): number | null {
  let sp = 0, days = 0;
  for (const r of rows) if (r.completed_sp !== null) { sp += r.completed_sp; days += r.days * r.capacity_pct / 100 }
  return days > 0 ? sp / days : null;
}

/** The suggested SP: days × capacity × rate, to the nearest half. */
export const suggestSp = (days: number, pct: number, rate: number) => Math.round(days * (pct / 100) * rate * 2) / 2;

/** How it was worked out: "8 days × 0.8 × 1.2 SP/day ≈ 7.5". */
export function suggestWhy(days: number, pct: number, rate: number): string {
  const r = Math.round(rate * 100) / 100;
  return `${days} ${days === 1 ? "day" : "days"} × ${pct / 100} × ${r} SP/day ≈ ${suggestSp(days, pct, rate)}`;
}
