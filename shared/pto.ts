// PTO as an hours balance (#210, decision 79): one copy of the rules for the server's Time off tab, its booking check
// and the CSV, so every number agrees. A person's balance in a year runs over the year's events in day order:
// - pay days (the 15th and the last day of each month) add their rate in hours, from the day they joined;
// - PTO days (#207) take 8 h each, a half day (#202) 4 h;
// - ledger entries: an adjustment adds its hours; a payout (year end) takes them; a starting balance, a balance set
//   from HR or a carryover sets the balance outright, after anything else that day.
// The balance starts the year at 0 until one of those sets it. At year end anything over the carryover limit is paid
// out and the rest, negative too, is next year's starting balance (the server records both once). Pure functions.
import { dayNum, dayPair, isoDay, monDay, payDays } from "./dates";

const PTO_DAY_HOURS = 8;
export const DEFAULT_RATE = 6.67;
export const DEFAULT_CARRY = 80;

export type LedgerKind = "start" | "set" | "carry" | "adjust" | "payout";
/** A stored ledger entry (`pto_ledger`). */
export interface LedgerEntry { id: number; day: string; kind: LedgerKind; hours: number; note: string }
/** A rate in hours per pay day from a day on; null: back to the default. */
export interface RateFrom { from: string; rate: number | null }
/** One PTO entry's PTO days; `half`: those that are half days (#202). */
export interface PtoTaken { id: number; start: string; end: string; note: string; days: string[]; half?: readonly string[] }

/** The hours a PTO day takes: 8, or 4 for a half day. */
const dayHours = (d: string, half: readonly string[] | undefined) => (half?.includes(d) ? PTO_DAY_HOURS / 2 : PTO_DAY_HOURS);

export interface PtoInput {
  year: number;
  /** Today; a past year is read at Dec 31, a later one before Jan 1. */
  today: string;
  /** The team's default rate over time. */
  rates: readonly RateFrom[];
  /** The person's own rates over time. */
  own: readonly RateFrom[];
  joined: string | null;
  ledger: readonly LedgerEntry[];
  pto: readonly PtoTaken[];
  carry: number;
}

/** A line of the ledger the page shows (and the CSV writes). */
export interface LedgerLine { day: string; to?: string; kind: LedgerKind | "accrual" | "pto" | "today" | "to_accrue" | "booked" | "projected"; label: string; hours: number | null; days?: number; note?: string }

export interface PtoRow {
  start: number; rate: number; custom: boolean; accrued: number; taken: number; taken_days: number; adjusted: number;
  balance: number; booked: number; booked_days: number; projected: number; payout: number; carries: number;
  /** The year started below zero, carried over from the one before: flagged in January. */
  neg_carry: boolean;
  paydays_done: number; paydays_left: number;
  lines: LedgerLine[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** "6.67 h", "−8 h". */
export const fmtH = (n: number) => `${r2(n)} h`;

/** The rate on day `d`: the person's own from then, else the team's default from then. */
function rateOn(inp: Pick<PtoInput, "rates" | "own">, d: string): { rate: number; custom: boolean } {
  const at = (l: readonly RateFrom[]) => [...l].filter(x => x.from <= d).sort((a, b) => (a.from < b.from ? -1 : 1)).at(-1);
  const own = at(inp.own);
  if (own && own.rate !== null) return { rate: own.rate, custom: true };
  return { rate: at(inp.rates)?.rate ?? DEFAULT_RATE, custom: false };
}

/** The day the year is read at: today, or Dec 31 for a past year, or Dec 31 of the year before for a later one. */
export function readAt(year: number, today: string): string {
  const y = +today.slice(0, 4);
  return year < y ? `${year}-12-31` : year > y ? `${year - 1}-12-31` : today;
}

type Ev = { day: string; ord: number; kind: LedgerKind | "accrual" | "pto"; hours: number; ref?: PtoTaken | LedgerEntry };
/** The entries that set the balance outright, after anything else that day. */
const ABS: ReadonlySet<string> = new Set(["start", "set", "carry"]);
/** Whether an entry sets the balance outright on `day`, so an adjustment that day would change nothing (#573). */
export const setOutright = (ledger: readonly LedgerEntry[], day: string) => ledger.some(l => l.day === day && ABS.has(l.kind));

function events(inp: PtoInput, skip = 0): Ev[] {
  const y = String(inp.year), ev: Ev[] = [];
  for (const p of payDays(inp.year)) if (!inp.joined || p >= inp.joined) ev.push({ day: p, ord: 1, kind: "accrual", hours: rateOn(inp, p).rate });
  for (const t of inp.pto) if (t.id !== skip) for (const d of t.days) if (d.startsWith(y)) ev.push({ day: d, ord: 1, kind: "pto", hours: -dayHours(d, t.half), ref: t });
  for (const l of inp.ledger) if (l.day.startsWith(y)) ev.push({ day: l.day, ord: ABS.has(l.kind) ? 2 + (l.kind === "carry" ? 0 : 1) : 1, kind: l.kind, hours: l.kind === "payout" ? -l.hours : l.hours, ref: l });
  return ev.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.ord - b.ord));
}

/** The balance at the end of day `d` (`skip`: leave out that PTO entry; `payout`: count a year-end payout). */
export function balanceAt(inp: PtoInput, d: string, skip = 0, payout = true): number {
  let b = 0;
  for (const e of events(inp, skip)) {
    if (e.day > d) break;
    if (e.kind === "payout" && !payout) continue;
    b = ABS.has(e.kind) ? e.hours : b + e.hours;
  }
  return r2(b);
}

/** A person's year: the Time off row and the ledger lines. */
export function ptoYear(inp: PtoInput): PtoRow {
  const at = readAt(inp.year, inp.today), jan1 = `${inp.year}-01-01`, dec31 = `${inp.year}-12-31`, ev = events(inp);
  const sum = (f: (e: Ev) => boolean) => r2(ev.filter(f).reduce((n, e) => n + e.hours, 0));
  // The year's starting entry: the first starting balance or carryover (HR's wins over a carryover the same day). With
  // starting balances on a day other than Jan 1 it sits there, and only what comes after it counts.
  const starts = inp.ledger.filter(l => l.kind === "start" || l.kind === "carry"), sday0 = starts.map(l => l.day).sort()[0];
  const startEntry = starts.filter(l => l.day === sday0).sort((a, b) => (a.kind === "carry" ? -1 : 1) - (b.kind === "carry" ? -1 : 1)).at(-1);
  const sday = startEntry?.day ?? jan1, after = (d: string) => (startEntry ? d > sday : true);
  const pays = payDays(inp.year).filter(p => (!inp.joined || p >= inp.joined) && after(p));
  const done = pays.filter(p => p <= at), left = pays.filter(p => p > at);
  const accrued = sum(e => e.kind === "accrual" && after(e.day) && e.day <= at);
  const takenEv = ev.filter(e => e.kind === "pto" && after(e.day) && e.day <= at), bookedEv = ev.filter(e => e.kind === "pto" && e.day > at);
  const start = balanceAt(inp, sday), balance = balanceAt(inp, at), projected = balanceAt(inp, dec31, 0, false);
  const payout = r2(Math.max(0, projected - inp.carry)), carries = r2(projected - payout);
  const { rate, custom } = rateOn(inp, at < jan1 ? jan1 : at);

  const lines: LedgerLine[] = [];
  const startLbl = !startEntry ? "Starting balance" : startEntry.kind === "carry" ? `Starting balance (carried over from ${inp.year - 1})` : "Starting balance (per HR)";
  lines.push({ day: sday, kind: startEntry?.kind ?? "start", label: startLbl, hours: start, note: startEntry?.note || undefined });
  // Accrual so far, grouped by rate: "Accrued: 22 pay days × 6.67 h".
  const runs = (ps: string[]) => {
    const out: { from: string; to: string; n: number; rate: number }[] = [];
    for (const p of ps) { const r = rateOn(inp, p).rate, l = out.at(-1); if (l && l.rate === r) { l.to = p; l.n++ } else out.push({ from: p, to: p, n: 1, rate: r }) }
    return out;
  };
  const doneEvents: LedgerLine[] = [
    ...runs(done).map(r => ({ day: r.from, to: r.to, kind: "accrual" as const, label: `Accrued: ${r.n} pay ${r.n === 1 ? "day" : "days"} × ${fmtH(r.rate)}`, hours: r2(r.n * r.rate) })),
    ...ptoLines(takenEv),
    ...ev.filter(e => e.ref && "kind" in e.ref && e.ref !== startEntry && after(e.day) && e.day <= at && e.kind !== "payout").map(e => ledgerLine(e.ref as LedgerEntry)),
  ].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  lines.push(...doneEvents);
  if (at >= sday && at < dec31) {
    lines.push({ day: at, kind: "today", label: "Balance", hours: balance });
    for (const r of runs(left)) lines.push({ day: r.from, to: r.to, kind: "to_accrue", label: `Still to accrue: ${r.n} pay ${r.n === 1 ? "day" : "days"} × ${fmtH(r.rate)}`, hours: r2(r.n * r.rate) });
    lines.push(...ptoLines(bookedEv, true));
    for (const e of ev.filter(e => e.ref && "kind" in e.ref && e.day > at && e.kind !== "payout")) lines.push(ledgerLine(e.ref as LedgerEntry));
  }
  lines.push({ day: dec31, kind: "projected", label: at >= dec31 ? "Balance at year end" : "Projected balance", hours: projected });
  if (payout > 0) lines.push({ day: dec31, kind: "payout", label: `Paid out: over the ${fmtH(inp.carry)} carryover limit`, hours: -payout });
  lines.push({ day: `${inp.year + 1}-01-01`, kind: "carry", label: `Starting balance ${inp.year + 1} (carried over)`, hours: carries });

  return {
    start, rate, custom, accrued, adjusted: sum(e => e.kind === "adjust" && e.day <= at),
    taken: r2(-takenEv.reduce((n, e) => n + e.hours, 0)), taken_days: ptoDays(takenEv),
    balance, booked: r2(-bookedEv.reduce((n, e) => n + e.hours, 0)), booked_days: ptoDays(bookedEv),
    projected, payout, carries, neg_carry: startEntry?.kind === "carry" && startEntry.hours < 0,
    paydays_done: done.length, paydays_left: left.length, lines,
  };
}

/** PTO days among PTO events, a half day as 0.5. */
const ptoDays = (ev: readonly Ev[]) => -ev.reduce((n, e) => n + e.hours, 0) / PTO_DAY_HOURS;

/** PTO days grouped by entry: "PTO · 5 days" with the note, from the first day to the last in this part of the year. */
function ptoLines(ev: Ev[], booked = false): LedgerLine[] {
  const by = new Map<number, Ev[]>();
  for (const e of ev) { const t = e.ref as PtoTaken; by.set(t.id, [...(by.get(t.id) ?? []), e]) }
  return [...by.values()].map(es => {
    const t = es[0]!.ref as PtoTaken, n = ptoDays(es), first = es[0]!.day, last = es.at(-1)!.day;
    return { day: first, to: last === first ? undefined : last, kind: booked ? "booked" as const : "pto" as const, label: `PTO · ${n} ${n === 1 ? "day" : "days"}${booked ? " (booked)" : ""}`, hours: -n * PTO_DAY_HOURS, days: n, note: t.note || undefined };
  });
}

function ledgerLine(l: LedgerEntry): LedgerLine {
  const label = l.kind === "adjust" ? "Adjustment" : l.kind === "set" ? "Balance set from HR" : l.kind === "carry" ? "Carried over" : l.kind === "payout" ? "Paid out" : "Starting balance (per HR)";
  return { day: l.day, kind: l.kind, label, hours: l.kind === "payout" ? -l.hours : l.hours, note: l.note || undefined };
}

/** What booking PTO on `days` does (#210): the balance on its first day without it (accrual by then, other PTO
 * booked before it), its hours and what is left after. `half`: those days that are half days (#202). `skip`: the
 * entry being changed. */
export function ptoCheck(inp: PtoInput, days: readonly string[], skip = 0, half: readonly string[] = []): { on: string; hours: number; before: number; after: number; short: number } | null {
  const mine = [...days].sort();
  if (!mine.length) return null;
  const on = mine[0]!, hours = mine.reduce((n, d) => n + dayHours(d, half), 0), before = balanceAt({ ...inp, year: +on.slice(0, 4) }, isoDay(dayNum(on)! - 1), skip);
  // Accrual on the day itself counts: a pay day you take off still pays.
  const accrue = payDays(+on.slice(0, 4)).includes(on) && (!inp.joined || on >= inp.joined) ? rateOn(inp, on).rate : 0;
  const b = r2(before + accrue), after = r2(b - hours);
  return { on, hours, before: b, after, short: after < 0 ? r2(-after) : 0 };
}

/** "Dec 21", "Jan 15 – Nov 30". */
export const lineDays = (l: Pick<LedgerLine, "day" | "to">) => (l.to ? dayPair(l.day, l.to).join(' – ') : monDay(l.day));
