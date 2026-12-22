// Time-off tools (#711): list, who's out, add, change (move) and delete, through /api/ooo as the token's owner, so who
// may change whose time off, overlaps, the Holiday bank and half days are the Calendar's own rules and messages.
import { personHolidays } from "../holidays";
import { tally, workingDays, type DaySpec } from "../../shared/timeoff";
import type { Dict, JsonVal } from "../compat";
import { DAY, refusal, type Ctx, type Out, type Tool } from "./kit";

const TYPE = { type: "string", enum: ["pto", "holiday", "ooo"], description: "pto (paid time off, whole days), holiday (a Holiday day from the person's bank) or ooo (out of office for part of each day, with from and to)" };
const TIME = { type: "string", pattern: "^\\d{2}:\\d{2}$", description: "a time, HH:MM, in quarter hours" };
const HALF = { type: "string", enum: ["am", "pm"], description: "for one PTO day: only the morning (am) or the afternoon (pm), when the server allows half days" };
const ID = { type: "integer", description: "the time-off entry's id, from calendar_list_time_off" };

/** What an entry uses, in words: "3 PTO days, 1 Holiday day, 2 h of OOO". */
function uses(days: DaySpec[]): string {
  const t = tally(days), parts: string[] = [];
  if (t.pto) parts.push(`${t.pto} PTO ${t.pto === 1 ? "day" : "days"}`);
  if (t.holiday) parts.push(`${t.holiday} Holiday ${t.holiday === 1 ? "day" : "days"}`);
  if (t.oooHours) parts.push(`${t.oooHours} h of OOO`);
  return parts.join(", ") || "no working days";
}

/** An entry as the tools give it; `person` is the name, as data, when the reply had it. */
const entry = (o: JsonVal, names: Map<number, string>) => ({ id: o.id, person_id: o.person_id, ...names.has(o.person_id) ? { person: names.get(o.person_id) } : {},
  start: o.start, end: o.end, note: o.note, days: o.days, uses: uses(o.days), rev: o.rev });

/** The sprints whose available SP moved, in words, with the list as data. */
const capacity = (cap: JsonVal[] | undefined) =>
  cap?.length ? ` Available capacity changed in ${cap.length} ${cap.length === 1 ? "sprint" : "sprints"} (see capacity).` : "";

/** The days part of a body: a type for every working day, a half PTO day, or part-day OOO times on each working day. */
function dayFields(ctx: Ctx, a: Dict, person: number, start: string, end: string): Dict | string {
  const type = (a.type as string | undefined) ?? "pto";
  if (a.half !== undefined) {
    if (type !== "pto" || start !== end) return "half needs type pto and start and end on the same day";
    return { days: [{ day: start, type: "pto", half: a.half }] };
  }
  if (type !== "ooo") return a.from !== undefined || a.to !== undefined ? "from and to are only for type ooo" : { type };
  if (typeof a.from !== "string" || typeof a.to !== "string") return "type ooo needs from and to, the times out of office each day";
  const days = ctx.read(con => workingDays(start, end, personHolidays(con, person, start, end)));
  if (!days.length) return "There are no working days from start to end";
  return { days: days.map(day => ({ day, type: "ooo", from: a.from, to: a.to })) };
}

/** People's names by id, from a calendar reply. */
const namesOf = (body: JsonVal) => new Map<number, string>((body.people as { id: number; name: string }[]).map(p => [p.id, p.name]));

async function calendar(ctx: Ctx, a: Dict): Promise<{ body: JsonVal } | Out> {
  const team = a.team_id === undefined ? "" : `&team=${String(a.team_id)}`;
  const r = await ctx.api("GET", `/api/ooo?from=${String(a.from)}&to=${String(a.to)}${team}`);
  return r.status >= 400 ? refusal(r) : { body: r.body };
}

const RANGE = {
  from: { ...DAY, description: "the first day, YYYY-MM-DD" }, to: { ...DAY, description: "the last day, YYYY-MM-DD (at most 366 days after from)" },
  team_id: { type: "integer", description: "another team's id (admins); default your own team" },
};

export const CALENDAR: Tool[] = [
  {
    name: "calendar_list_time_off", title: "List time off", module: "calendar",
    description: "Time-off entries (PTO, Holiday days and part-day OOO) of your team, or one person in it, overlapping a date range. Each entry has its id and rev for changing it.",
    input: { type: "object", properties: { ...RANGE, person_id: { type: "integer", description: "only this person's entries" } }, required: ["from", "to"], additionalProperties: false },
    covers: ["GET /api/ooo"],
    async run(ctx, a) {
      const c = await calendar(ctx, a);
      if (!("body" in c)) return c;
      const names = namesOf(c.body), list = (c.body.ooo as JsonVal[]).filter(o => a.person_id === undefined || o.person_id === a.person_id);
      return {
        summary: `${list.length} time-off ${list.length === 1 ? "entry" : "entries"} from ${c.body.from} to ${c.body.to}${a.person_id === undefined ? "" : ` for person ${String(a.person_id)}`}.`,
        data: { from: c.body.from, to: c.body.to, team_id: c.body.team_id, half_days_allowed: c.body.half_days, entries: list.map(o => entry(o, names)) },
      };
    },
  },
  {
    name: "calendar_whos_out", title: "Who's out", module: "calendar",
    description: "Who in your team is out on which days of a date range: PTO and Holiday days, and part-day OOO with its times.",
    input: { type: "object", properties: RANGE, required: ["from", "to"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const c = await calendar(ctx, a);
      if (!("body" in c)) return c;
      const names = namesOf(c.body), from = c.body.from as string, to = c.body.to as string, by = new Map<number, DaySpec[]>();
      for (const o of c.body.ooo as JsonVal[]) for (const d of o.days as DaySpec[]) if (d.day >= from && d.day <= to) by.set(o.person_id, [...by.get(o.person_id) ?? [], d]);
      const people = [...by].map(([id, days]) => ({ person_id: id, person: names.get(id) ?? null, days: days.sort((x, y) => x.day.localeCompare(y.day)), uses: uses(days) }));
      return { summary: `${people.length} of ${names.size} people have time off from ${from} to ${to}.`, data: { from, to, team_id: c.body.team_id, people } };
    },
  },
  {
    name: "calendar_add_time_off", title: "Add time off", module: "calendar", writes: true,
    description: "Book time off for yourself (or, as a PM or admin, for someone on your team): whole PTO or Holiday days, a half PTO day, or part-day OOO. Weekends and holidays in the range don't count.",
    input: {
      type: "object", additionalProperties: false, required: ["start", "end"],
      properties: { person_id: { type: "integer", description: "whose time off; default you" }, start: DAY, end: DAY, type: TYPE,
        note: { type: "string", description: "a short note shown on the Calendar" }, from: TIME, to: TIME, half: HALF },
    },
    covers: ["POST /api/ooo"],
    async run(ctx, a) {
      const person = (a.person_id as number | undefined) ?? ctx.me.id, start = a.start as string, end = a.end as string;
      const d = dayFields(ctx, a, person, start, end);
      if (typeof d === "string") return { summary: d, error: true };
      const r = await ctx.api("POST", "/api/ooo", { person_id: person, start, end, ...(a.note === undefined ? {} : { note: a.note }), ...d });
      if (r.status >= 400) return refusal(r);
      return { summary: `Added time off ${r.body.id} for person ${person}, ${r.body.start} to ${r.body.end}: ${uses(r.body.days)}.${capacity(r.body.capacity)}`,
        data: { entry: entry(r.body, new Map()), capacity: r.body.capacity } };
    },
  },
  {
    name: "calendar_change_time_off", title: "Change or move time off", module: "calendar", writes: true,
    description: "Change one time-off entry: new start and end (moving it keeps each day's type), a new type for every day, or a new note. Give rev from calendar_list_time_off to be sure nobody changed it since; on a conflict the current entry comes back.",
    input: {
      type: "object", additionalProperties: false, required: ["id"],
      properties: { id: ID, start: DAY, end: DAY, type: TYPE, note: { type: "string", description: "a new note; empty to clear it" }, from: TIME, to: TIME, half: HALF,
        rev: { type: "integer", description: "the entry's rev as you last read it" } },
    },
    covers: ["PATCH / DELETE /api/ooo/{id}"],
    async run(ctx, a) {
      const id = a.id as number, body: Dict = {};
      for (const k of ["start", "end", "note", "rev"]) if (a[k] !== undefined) body[k] = a[k];
      if (a.type !== undefined || a.half !== undefined || a.from !== undefined || a.to !== undefined) {
        const was = ctx.read(con => con.query('SELECT person_id, start, "end" FROM ooo WHERE id=?').get(id) as { person_id: number; start: string; end: string } | null);
        if (was) {
          const d = dayFields(ctx, a, was.person_id, (a.start as string | undefined) ?? was.start, (a.end as string | undefined) ?? was.end);
          if (typeof d === "string") return { summary: d, error: true };
          Object.assign(body, d);
        }
      }
      const r = await ctx.api("PATCH", `/api/ooo/${id}`, body);
      if (r.status === 409) return refusal({ status: 409, body: { error: "Someone changed this entry since you read it: here it is now. Check it, then try again with its rev." } }, { current: r.body.current, changed_by: r.body.updated_by });
      if (r.status >= 400) return refusal(r);
      return { summary: `Time off ${id} is now ${r.body.start} to ${r.body.end}: ${uses(r.body.days)}.${capacity(r.body.capacity)}`,
        data: { entry: entry(r.body, new Map()), capacity: r.body.capacity } };
    },
  },
  {
    name: "calendar_delete_time_off", title: "Delete time off", module: "calendar", writes: true, destructive: true,
    description: "Delete one time-off entry. Give rev to be sure nobody changed it since you read it.",
    input: { type: "object", additionalProperties: false, required: ["id"], properties: { id: ID, rev: { type: "integer", description: "the entry's rev as you last read it" } } },
    covers: [],
    async run(ctx, a) {
      const r = await ctx.api("DELETE", `/api/ooo/${String(a.id)}`, a.rev === undefined ? {} : { rev: a.rev });
      if (r.status === 409) return refusal({ status: 409, body: { error: "Someone changed this entry since you read it: here it is now. Check it, then delete it with its rev." } }, { current: r.body.current, changed_by: r.body.updated_by });
      if (r.status >= 400) return refusal(r);
      return { summary: `Deleted time off ${String(a.id)}.${capacity(r.body.capacity)}`, data: { deleted: r.body.deleted, capacity: r.body.capacity } };
    },
  },
];
