// Sprint tools (#720): sprints and their cadence, a sprint's capacity table, velocity, workload and program increments,
// through the Calendar's own /api routes as the token's owner, so who may change what, overlaps and the capacity rules
// are the routes'. Sprints and PIs are named as people say them (name, "Sprint 4 · Payments", or id); a sprint left out
// is the one in progress, else the next. Changing tools are a PM's (an admin's too) and need the Calendar module.
import { today } from "../../shared/dates";
import { currentSprint, hasEnded } from "../../shared/sprintstate";
import { velocity } from "../../web/src/model/velocity";
import type { Dict, JsonVal } from "../compat";
import { CFG } from "../config";
import { call, DAY, pick, type Ctx, type Out, type Tool } from "./kit";
import { isOut, plural } from "./planread";

const TEAM = { team_id: { type: "integer", description: "another team's id (admins); default your own team" } };
const SPRINT = { type: "string", description: "the sprint, by name (\"Sprint 4\") or id; default the one in progress, else the next" };
const PERSON = { type: "integer", description: "the person's id (from calendar_capacity)" };
const SP = { type: "number", description: "story points, 0 to 999 in halves" };

const q = (a: Dict) => a.team_id === undefined ? "" : `?team=${String(a.team_id)}`;
const title = (s: JsonVal) => s.label ? `${String(s.name)} · ${String(s.label)}` : String(s.name);

/** The sprint list of a's team, and the sprint `ref` names in it (default: in progress, else next). */
async function sprintOf(ctx: Ctx, a: Dict, ref: unknown = a.sprint): Promise<{ list: JsonVal; s: JsonVal } | Out> {
  const list = await call(ctx, "GET", `/api/sprints${q(a)}`); if (isOut(list)) return list;
  const ss = list.sprints as JsonVal[], day = today(CFG.timezone);
  if (ref === undefined) {
    const s = currentSprint(ss, day);
    return s && !hasEnded(s, day) ? { list, s } : { summary: "Your team has no sprint in progress or to come; calendar_sprints lists them.", error: true };
  }
  const low = String(ref).trim().toLowerCase(), by = (f: (x: JsonVal) => boolean) => ss.filter(f);
  const hit = [by(x => String(x.id) === low), by(x => String(x.name).toLowerCase() === low || title(x).toLowerCase() === low), by(x => title(x).toLowerCase().includes(low))].find(h => h.length);
  if (hit?.length === 1) return { list, s: hit[0] };
  return { summary: hit ? `${hit.length} sprints match that; name one exactly.` : "Your team has no sprint by that name; calendar_sprints lists them.", data: { matches: (hit ?? []).map(x => ({ id: x.id, name: title(x) })) }, error: true };
}
/** Sprint ids for comma-separated names. */
async function sprintIds(ctx: Ctx, a: Dict, refs: string): Promise<number[] | Out> {
  const out: number[] = [];
  for (const ref of refs.split(",").map(s => s.trim()).filter(Boolean)) { const s = await sprintOf(ctx, a, ref); if (isOut(s)) return s; out.push(s.s.id as number) }
  return out;
}
/** The PI `ref` names among a's team's. */
async function piOf(ctx: Ctx, a: Dict): Promise<JsonVal> {
  const r = await call(ctx, "GET", `/api/pis${q(a)}`);
  return isOut(r) ? r : pick(r.pis as JsonVal[], a.pi, ["name"], "PI");
}

const sprintOut = (s: JsonVal) => ({ id: s.id, name: title(s), ...(s.goal ? { goal: s.goal } : {}), start: s.start, end: s.end, ...(s.state ? { state: s.state } : {}), workdays: s.workdays, ...(s.repeats ? { repeats: true } : {}),
  ...(s.totals ? { planned_sp: s.totals.planned_sp, available_sp: s.totals.available_sp, completed_sp: s.totals.completed_sp } : {}) });
const rowOut = (r: JsonVal) => ({ person_id: r.person_id, name: r.name, planned_sp: r.planned_sp, ...(r.planned_auto ? { planned_auto: true } : {}), available_sp: r.available_sp,
  completed_sp: r.completed_sp, days_off: r.ooo_days, ...(r.worked_days ? { holidays_worked: r.worked_days } : {}), ...(r.flag ? { flag: r.flag === "open" ? "over capacity" : "kept anyway" } : {}),
  ...(r.counted === false ? { counted: false } : {}) });
/** A sprint's capacity table in short, and the words for its flags. */
const table = (t: JsonVal) => ({ sprint: sprintOut(t.sprint), ended: t.ended, rows: (t.rows as JsonVal[]).map(rowOut), totals: t.totals });
const over = (t: JsonVal) => (t.rows as JsonVal[]).filter(r => r.flag === "open").length;

export const SPRINTS: Tool[] = [
  {
    name: "calendar_sprints", title: "List sprints", module: "calendar",
    description: "Your team's sprints in date order with their dates, goal, working days and planned, available and completed SP, the repeating cadence if any, and its PIs.",
    input: { type: "object", properties: TEAM, additionalProperties: false },
    covers: ["GET /api/sprints"],
    async run(ctx, a) {
      const r = await call(ctx, "GET", `/api/sprints${q(a)}`); if (isOut(r)) return r;
      const c = r.cadence;
      return { summary: `${plural((r.sprints as unknown[]).length, "sprint")}${c ? `, repeating every ${plural(c.weeks as number, "week")}` : ""}.`,
        data: { team_id: r.team_id, can_edit: r.can_edit, can_setup: r.can_setup, sprints: (r.sprints as JsonVal[]).map(sprintOut), ...(c ? { cadence: { weeks: c.weeks, first: c.first, pattern: c.pattern, ahead: c.ahead } } : {}),
          pis: ((r.pis ?? []) as JsonVal[]).map(p => ({ id: p.id, name: p.name })) } };
    },
  },
  {
    name: "calendar_add_sprint", title: "Add a sprint", module: "calendar", role: "pm", priv: "sprints", writes: true,
    description: "Add a sprint to your team (it can't overlap another).",
    input: { type: "object", properties: { name: { type: "string" }, start: DAY, end: DAY, label: { type: "string", description: "shown after the name: \"Sprint 4 · Payments\"" },
      goal: { type: "string", description: "the sprint goal, a sentence" }, ...TEAM }, required: ["name", "start", "end"], additionalProperties: false },
    covers: ["POST /api/sprints"],
    async run(ctx, a) {
      const r = await call(ctx, "POST", "/api/sprints", { ...a }); if (isOut(r)) return r;
      return { summary: `Sprint added: ${String(r.start)} to ${String(r.end)}.`, data: { sprint: sprintOut(r) } };
    },
  },
  {
    name: "calendar_change_sprint", title: "Change a sprint", module: "calendar", role: "pm", priv: "sprints", writes: true,
    description: "Change a sprint's name, label, goal or dates. A repeating sprint with new dates or name stops following the cadence.",
    input: { type: "object", properties: { sprint: SPRINT, name: { type: "string" }, label: { type: "string" }, goal: { type: "string" }, start: DAY, end: DAY, ...TEAM }, required: ["sprint"], additionalProperties: false },
    covers: ["GET / PATCH / DELETE /api/sprints/{id}"],
    async run(ctx, a) {
      const s = await sprintOf(ctx, a); if (isOut(s)) return s;
      const body = Object.fromEntries(["name", "label", "goal", "start", "end"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
      const r = await call(ctx, "PATCH", `/api/sprints/${String(s.s.id)}`, { ...body, rev: s.s.rev }); if (isOut(r)) return r;
      return { summary: "Sprint changed.", data: { sprint: sprintOut(r) } };
    },
  },
  {
    name: "calendar_delete_sprint", title: "Delete a sprint", module: "calendar", role: "pm", priv: "sprints", writes: true, destructive: true,
    description: "Delete a sprint with its planned and completed SP.",
    input: { type: "object", properties: { sprint: { ...SPRINT, description: "the sprint, by name or id" }, ...TEAM }, required: ["sprint"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const s = await sprintOf(ctx, a); if (isOut(s)) return s;
      const r = await call(ctx, "DELETE", `/api/sprints/${String(s.s.id)}`, { rev: s.s.rev }); if (isOut(r)) return r;
      return { summary: "Sprint deleted." };
    },
  },
  {
    name: "calendar_sprint_state", title: "Start, close or reopen a sprint", module: "calendar", role: "pm", priv: "sprints", writes: true,
    description: "Start, close or reopen a sprint, for a team that does so by hand or whose sprints come from Jira or GitLab (this never changes theirs). Closing before the end date ends the sprint today. Only one sprint is active at a time.",
    input: { type: "object", properties: { sprint: { ...SPRINT, description: "the sprint, by name or id" }, action: { type: "string", enum: ["start", "close", "reopen"] }, ...TEAM }, required: ["sprint", "action"], additionalProperties: false },
    covers: ["POST /api/sprints/{id}/start", "POST /api/sprints/{id}/close", "POST /api/sprints/{id}/reopen"],
    async run(ctx, a) {
      const s = await sprintOf(ctx, a); if (isOut(s)) return s;
      const act = String(a.action), r = await call(ctx, "POST", `/api/sprints/${String(s.s.id)}/${act}`, { rev: s.s.rev }); if (isOut(r)) return r;
      return { summary: `Sprint ${act === "close" ? "closed" : act === "start" ? "started" : "reopened"}.`, data: { sprint: sprintOut(r), ...(r.note ? { note: r.note } : {}) } };
    },
  },
  {
    name: "calendar_sprint_mode", title: "Start and close sprints by hand or by dates", module: "calendar", role: "pm", writes: true,
    description: "Set whether your team starts and closes its sprints by hand, or they go by their dates.",
    input: { type: "object", properties: { by_hand: { type: "boolean", description: "true: by hand; false: by dates" }, ...TEAM }, required: ["by_hand"], additionalProperties: false },
    covers: ["PUT /api/sprints/mode"],
    async run(ctx, a) {
      const r = await call(ctx, "PUT", "/api/sprints/mode", { ...a }); if (isOut(r)) return r;
      return { summary: r.by_hand ? "Sprints now start and close by hand." : "Sprints now go by their dates.", data: { sprints: (r.sprints as JsonVal[]).map(sprintOut) } };
    },
  },
  {
    name: "calendar_sprint_cadence", title: "Repeat sprints", module: "calendar", role: "pm", writes: true,
    description: "Make your team's sprints repeat (every 1 to 4 weeks from a first start date, named by a pattern such as \"Sprint {n}\"), change that, or stop it. Sprints that haven't started are remade.",
    input: { type: "object", properties: {
      weeks: { type: "integer", description: "each sprint's length in weeks, 1 to 4" }, first: { ...DAY, description: "the first sprint's start, YYYY-MM-DD" },
      pattern: { type: "string", description: "the name, with {n} for the number: \"Sprint {n}\"" }, first_n: { type: "integer", description: "the first number (default 1)" },
      ahead: { type: "integer", description: "how many sprints to keep made ahead (default 3)" }, stop: { type: "boolean", description: "stop repeating instead" }, ...TEAM,
    }, additionalProperties: false },
    covers: ["PUT / DELETE /api/sprints/cadence"],
    async run(ctx, a) {
      const list = await call(ctx, "GET", `/api/sprints${q(a)}`); if (isOut(list)) return list;
      const c = list.cadence, team = list.team_id as number;
      if (a.stop === true) {
        if (!c) return { summary: "Your team's sprints don't repeat.", error: true };
        const r = await call(ctx, "DELETE", "/api/sprints/cadence", { team_id: team, rev: c.rev }); if (isOut(r)) return r;
        return { summary: "Sprints no longer repeat; the ones made stay." };
      }
      const body: Dict = { team_id: team, ...(c ? { weeks: c.weeks, first: c.first, pattern: c.pattern, first_n: c.first_n, ahead: c.ahead, rev: c.rev } : {}) };
      for (const k of ["weeks", "first", "pattern", "first_n", "ahead"]) if (a[k] !== undefined) body[k] = a[k];
      const r = await call(ctx, "PUT", "/api/sprints/cadence", body); if (isOut(r)) return r;
      return { summary: `Sprints repeat every ${plural(r.cadence.weeks as number, "week")}.`, data: { sprints: (r.sprints as JsonVal[]).map(sprintOut) } };
    },
  },
  {
    name: "calendar_capacity", title: "Sprint capacity", module: "calendar",
    description: "A sprint's capacity table, as the Calendar's Capacity tab shows it: per person planned, available (after days off) and completed SP, days off, and who is over capacity; with the totals.",
    input: { type: "object", properties: { sprint: SPRINT, ...TEAM }, additionalProperties: false },
    covers: ["GET /api/capacity"],
    async run(ctx, a) {
      const s = await sprintOf(ctx, a); if (isOut(s)) return s;
      const t = await call(ctx, "GET", `/api/capacity?sprint=${String(s.s.id)}`); if (isOut(t)) return t;
      const n = over(t);
      return { summary: `${plural((t.rows as unknown[]).length, "person", "people")}; ${n ? `${plural(n, "person is", "people are")} over capacity` : "nobody over capacity"}.`, data: table(t) };
    },
  },
  {
    name: "calendar_set_capacity", title: "Set planned or completed SP", module: "calendar", role: "pm", writes: true,
    description: "Set a person's planned or completed SP in a sprint, put planned back to automatic (their available SP), or count them in the team's totals or not.",
    input: { type: "object", properties: { sprint: SPRINT, person_id: PERSON, planned_sp: SP, completed_sp: SP, auto: { type: "boolean", description: "planned SP follows their available SP again" },
      counted: { type: "boolean", description: "count them in this sprint's team totals" }, ...TEAM }, required: ["person_id"], additionalProperties: false },
    covers: ["PATCH /api/capacity/{sprint}/{person}"],
    async run(ctx, a) {
      const s = await sprintOf(ctx, a); if (isOut(s)) return s;
      const t = await call(ctx, "GET", `/api/capacity?sprint=${String(s.s.id)}`); if (isOut(t)) return t;
      const row = (t.rows as JsonVal[]).find(r => r.person_id === a.person_id);
      if (!row) return { summary: "That person isn't in this sprint's table; calendar_capacity lists who is.", error: true };
      const body: Dict = { rev: row.rev };
      if (a.planned_sp !== undefined) body.planned_sp = a.planned_sp;
      if (a.auto === true) body.planned_sp = null;
      for (const k of ["completed_sp", "counted"]) if (a[k] !== undefined) body[k] = a[k];
      const r = await call(ctx, "PATCH", `/api/capacity/${String(s.s.id)}/${String(a.person_id)}`, body); if (isOut(r)) return r;
      const t2 = await call(ctx, "GET", `/api/capacity?sprint=${String(s.s.id)}`); if (isOut(t2)) return t2;
      const mine = (t2.rows as JsonVal[]).find(x => x.person_id === a.person_id);
      return { summary: mine?.flag === "open" ? "Saved; they are now over capacity." : "Saved.", data: { row: mine ? rowOut(mine) : null, totals: t2.totals } };
    },
  },
  {
    name: "calendar_keep_over_capacity", title: "Keep an over-capacity plan", module: "calendar", role: "pm", writes: true,
    description: "Acknowledge a person's over-capacity flag in a sprint (keep the plan anyway at their current days off and available SP), or take that back with undo.",
    input: { type: "object", properties: { sprint: SPRINT, person_id: PERSON, undo: { type: "boolean" }, ...TEAM }, required: ["person_id"], additionalProperties: false },
    covers: ["POST / DELETE /api/capacity/{sprint}/{person}/ack"],
    async run(ctx, a) {
      const s = await sprintOf(ctx, a); if (isOut(s)) return s;
      const r = await call(ctx, a.undo === true ? "DELETE" : "POST", `/api/capacity/${String(s.s.id)}/${String(a.person_id)}/ack`); if (isOut(r)) return r;
      return { summary: a.undo === true ? "The flag is raised again." : "Kept anyway; the flag is down until their days off or available SP change." };
    },
  },
  {
    name: "calendar_copy_capacity", title: "Copy planned SP from the sprint before", module: "calendar", role: "pm", writes: true,
    description: "Copy each team member's pinned planned SP from the sprint before into this one.",
    input: { type: "object", properties: { sprint: SPRINT, ...TEAM }, additionalProperties: false },
    covers: ["POST /api/capacity/{sprint}/copy"],
    async run(ctx, a) {
      const s = await sprintOf(ctx, a); if (isOut(s)) return s;
      const t = await call(ctx, "POST", `/api/capacity/${String(s.s.id)}/copy`); if (isOut(t)) return t;
      return { summary: `Copied; ${over(t) ? `${plural(over(t), "person is", "people are")} over capacity` : "nobody over capacity"}.`, data: table(t) };
    },
  },
  {
    name: "calendar_velocity", title: "Velocity", module: "calendar",
    description: "Your team's velocity: planned, available and completed SP of its ended sprints, and the average the Capacity tab plans against; for a PM or admin, also each person's.",
    input: { type: "object", properties: { last: { type: "integer", description: "how many ended sprints (default 8)" }, ...TEAM }, additionalProperties: false },
    covers: ["GET /api/velocity"],
    async run(ctx, a) {
      const list = await call(ctx, "GET", `/api/sprints${q(a)}`); if (isOut(list)) return list;
      const v = velocity(list.sprints as JsonVal[], today(CFG.timezone)), shown = (v.shown).slice(-Math.max(1, (a.last as number | undefined) ?? 8));
      const per = await ctx.api("GET", `/api/velocity?team=${String(list.team_id)}`);
      return {
        summary: v.average === null ? "No ended sprint has completed SP yet." : `Average ${v.average} SP completed over the last ${plural(v.over, "sprint")}.`,
        data: { average: v.average, over: v.over, sprints: shown.map(sprintOut), ...(v.next ? { next: sprintOut(v.next) } : {}),
          ...(per.status === 200 ? { people: (per.body.people as JsonVal[]).map(p => ({ person_id: p.person_id, name: p.name, sprints: p.sprints })) } : {}) },
      };
    },
  },
  {
    name: "calendar_workload", title: "Workload", module: "calendar",
    description: "Who is loaded how much over the next sprints: per person and sprint, available and planned SP from capacity, and the SP and tasks assigned to them in the team's plans.",
    input: { type: "object", properties: TEAM, additionalProperties: false },
    covers: ["GET /api/workload"],
    async run(ctx, a) {
      const w = await call(ctx, "GET", `/api/workload${q(a)}`); if (isOut(w)) return w;
      const sp = w.sprints as JsonVal[];
      const people = (w.people as JsonVal[]).map(p => ({ person_id: p.person_id, name: p.name, sprints: (p.sprints as JsonVal[]).map((x, i) => ({ sprint: sp[i]?.title ?? sp[i]?.name, ...x })) }));
      const heavy = people.filter(p => p.sprints.some(x => (x.assigned_sp as number) > ((x.available_sp as number | null) ?? Infinity))).length;
      return { summary: `${plural(people.length, "person", "people")} over ${plural(sp.length, "sprint")}${heavy ? `; ${heavy} assigned more SP than available in some sprint` : ""}.`,
        data: { sprints: sp.map(s => ({ id: s.id, name: s.title ?? s.name, start: s.start, end: s.end })), people, unassigned: w.unassigned, plans: w.plans } };
    },
  },
  {
    name: "calendar_pis", title: "Program increments", module: "calendar",
    description: "Your team's program increments (PIs) with their sprints, IP sprint and dates.",
    input: { type: "object", properties: TEAM, additionalProperties: false },
    covers: ["GET /api/pis"],
    async run(ctx, a) {
      const r = await call(ctx, "GET", `/api/pis${q(a)}`); if (isOut(r)) return r;
      return { summary: `${plural((r.pis as unknown[]).length, "PI")}.`, data: { pis: (r.pis as JsonVal[]).map(p => ({ id: p.id, name: p.name, start: p.start, end: p.end, sprint_ids: p.sprint_ids, ip_sprint_id: p.ip_sprint_id, workdays: p.workdays })) } };
    },
  },
  {
    name: "calendar_add_pi", title: "Add a PI", module: "calendar", role: "pm", writes: true,
    description: "Add a program increment of consecutive sprints (a sprint in another PI moves to this one).",
    input: { type: "object", properties: { name: { type: "string" }, sprints: { type: "string", description: "its sprints, comma-separated names" }, ip_sprint: { type: "string", description: "which of them is the IP sprint" }, ...TEAM },
      required: ["name"], additionalProperties: false },
    covers: ["POST /api/pis"],
    async run(ctx, a) {
      const body: Dict = { name: a.name, ...(a.team_id === undefined ? {} : { team_id: a.team_id }) };
      if (typeof a.sprints === "string") { const ids = await sprintIds(ctx, a, a.sprints); if (isOut(ids)) return ids; body.sprint_ids = ids }
      if (typeof a.ip_sprint === "string") { const ip = await sprintOf(ctx, a, a.ip_sprint); if (isOut(ip)) return ip; body.ip_sprint_id = ip.s.id }
      const r = await call(ctx, "POST", "/api/pis", body); if (isOut(r)) return r;
      return { summary: "PI added.", data: { pi: { id: r.id, name: r.name, start: r.start, end: r.end, sprint_ids: r.sprint_ids } } };
    },
  },
  {
    name: "calendar_change_pi", title: "Change a PI", module: "calendar", role: "pm", writes: true,
    description: "Rename a PI or change its sprints or IP sprint.",
    input: { type: "object", properties: { pi: { type: "string", description: "the PI, by name or id" }, name: { type: "string" }, sprints: { type: "string", description: "its sprints, comma-separated names" },
      ip_sprint: { type: "string", description: "its IP sprint" }, ...TEAM }, required: ["pi"], additionalProperties: false },
    covers: ["GET / PATCH / DELETE /api/pis/{id}"],
    async run(ctx, a) {
      const p = await piOf(ctx, a); if (isOut(p)) return p;
      const body: Dict = { rev: p.rev, ...(a.name === undefined ? {} : { name: a.name }) };
      if (typeof a.sprints === "string") { const ids = await sprintIds(ctx, a, a.sprints); if (isOut(ids)) return ids; body.sprint_ids = ids }
      if (typeof a.ip_sprint === "string") { const ip = await sprintOf(ctx, a, a.ip_sprint); if (isOut(ip)) return ip; body.ip_sprint_id = ip.s.id }
      const r = await call(ctx, "PATCH", `/api/pis/${String(p.id)}`, body); if (isOut(r)) return r;
      return { summary: "PI changed.", data: { pi: { id: r.id, name: r.name, start: r.start, end: r.end, sprint_ids: r.sprint_ids } } };
    },
  },
  {
    name: "calendar_delete_pi", title: "Delete a PI", module: "calendar", role: "pm", writes: true, destructive: true,
    description: "Delete a program increment; its sprints stay.",
    input: { type: "object", properties: { pi: { type: "string", description: "the PI, by name or id" }, ...TEAM }, required: ["pi"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const p = await piOf(ctx, a); if (isOut(p)) return p;
      const r = await call(ctx, "DELETE", `/api/pis/${String(p.id)}`, { rev: p.rev }); if (isOut(r)) return r;
      return { summary: "PI deleted; its sprints stay." };
    },
  },
  {
    name: "calendar_pi_capacity", title: "PI capacity", module: "calendar",
    description: "A program increment's capacity: each of its sprints' capacity table, in date order.",
    input: { type: "object", properties: { pi: { type: "string", description: "the PI, by name or id" }, ...TEAM }, required: ["pi"], additionalProperties: false },
    covers: ["GET /api/pis/{id}/capacity"],
    async run(ctx, a) {
      const p = await piOf(ctx, a); if (isOut(p)) return p;
      const r = await call(ctx, "GET", `/api/pis/${String(p.id)}/capacity`); if (isOut(r)) return r;
      const tables = (r.tables as JsonVal[]).map(table), n = (r.tables as JsonVal[]).reduce((s: number, t) => s + over(t), 0);
      return { summary: `${plural(tables.length, "sprint")}; ${n ? `${n} over-capacity ${n === 1 ? "flag" : "flags"}` : "nobody over capacity"}.`, data: { tables } };
    },
  },
];
