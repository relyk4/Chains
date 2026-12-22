// Tools for a plan as a whole (#719): make, copy, rename, move to a team, archive and delete it; name and restore
// versions; who can open it, its owner and its field locks; and what-if scenarios. Each calls the plan's own /api
// route as the token's owner, so who may do what, and the refusals, are the page's.
import type { Dict, JsonVal } from "../compat";
import { refusal, type Ctx, type Out, type Tool } from "./kit";
import { at, isOut, openPlan, PLAN, plural, type Opened } from "./planread";
import { LOCK_KEYS } from "../../shared/locks";

/** A plan in an answer. */
const head = (p: JsonVal) => ({ id: p.id, name: p.name, rev: p.rev, ...(p.archived ? { archived: true } : {}) });
/** The access reply in short: open or restricted, the owner, the grants, and what you may do. */
const access = (b: JsonVal) => ({ restricted: b.restricted, owner: b.creator?.name ?? null, grants: ((b.grants ?? []) as JsonVal[]).map(g => ({ [g.person ? "person" : "team"]: g.name, level: g.level })),
  your_access: b.my_access, you_may_change: b.can_change, you_may_transfer: b.can_transfer });

/** One person or team named by `who` (sign-in id or name; exactly, any case, else the one that contains it). */
async function whoOf(ctx: Ctx, who: string, teams: boolean): Promise<{ person?: number; team?: number } | Out> {
  const low = who.trim().toLowerCase(), pick = (list: JsonVal[], keys: string[]): JsonVal[] => {
    const hit = list.filter(x => keys.some(k => String(x[k] ?? "").toLowerCase() === low));
    return hit.length ? hit : list.filter(x => keys.some(k => String(x[k] ?? "").toLowerCase().includes(low)));
  };
  const pr = await ctx.api("GET", "/api/people"), people = pr.status === 200 ? pick(pr.body as JsonVal[], ["login", "name"]) : [];
  const tr = teams ? await ctx.api("GET", "/api/teams") : null, ts = tr?.status === 200 ? pick(tr.body as JsonVal[], ["name"]) : [];
  if (people.length + ts.length === 1) return people.length ? { person: people[0].id as number } : { team: ts[0].id as number };
  return { summary: people.length + ts.length ? `${people.length + ts.length} people or teams match that; name one exactly.` : `Nobody${teams ? " and no team" : ""} by that name.`,
    data: { matches: [...people.map(p => ({ person: p.name, login: p.login })), ...ts.map(t => ({ team: t.name }))] }, error: true };
}

/** The scenario of `o` named by `ref` (id or name). */
async function scenarioOf(ctx: Ctx, o: Opened, ref: unknown): Promise<Dict | Out> {
  const r = await ctx.api("GET", `/api/plans/${o.id}/scenarios`);
  if (r.status >= 400) return refusal(r);
  const low = String(ref).trim().toLowerCase(), list = r.body as JsonVal[];
  const hit = list.filter(s => s.id === ref || String(s.name).toLowerCase() === low), near = hit.length ? hit : list.filter(s => String(s.name).toLowerCase().includes(low));
  if (near.length === 1) return near[0];
  return { summary: near.length ? `${near.length} scenarios match that; name one exactly.` : "This plan has no scenario by that name; plan_scenarios lists them.", data: { matches: near.map(s => ({ id: s.id, name: s.name })) }, error: true };
}

/** A tool that opens `a.plan` first. */
const withPlan = (f: (ctx: Ctx, o: Opened, a: Dict) => Promise<Out>) => async (ctx: Ctx, a: Dict): Promise<Out> => {
  const o = await openPlan(ctx, a);
  return isOut(o) ? o : f(ctx, o, a);
};
const SCENARIO = { type: "string", description: "the scenario, by name (plan_scenarios lists them)" };
const ONLY_PLAN = { type: "object" as const, properties: { plan: PLAN }, required: ["plan"], additionalProperties: false as const };

export const PLAN_ADMIN: Tool[] = [
  {
    name: "plan_create", title: "Make a plan", writes: true,
    description: "Make a new, empty plan, or a copy of one you can open (a restricted plan's copy keeps its access). You own what you make.",
    input: { type: "object", properties: { name: { type: "string", description: "its name (a copy defaults to \"Copy of …\")" }, copy_of: { ...PLAN, description: "the plan to copy, by id or name" } }, additionalProperties: false },
    covers: ["POST /api/plans"],
    async run(ctx, a) {
      let body: Dict = { name: a.name ?? null };
      if (a.copy_of !== undefined) { const src = await openPlan(ctx, { plan: a.copy_of }); if (isOut(src)) return src; body = { ...body, copy_from: src.id } }
      else if (typeof a.name !== "string" || !a.name.trim()) return { summary: "name is required for a new plan", error: true };
      const r = await ctx.api("POST", "/api/plans", body);
      return r.status >= 400 ? refusal(r) : { summary: a.copy_of === undefined ? "Plan made." : "Plan copied.", data: { plan: head(r.body) } };
    },
  },
  {
    name: "plan_update", title: "Rename a plan or change its team", writes: true,
    description: "Rename a plan, or put it in a team (\"none\" for no team).",
    input: { type: "object", properties: { plan: PLAN, name: { type: "string", description: "its new name" }, team: { type: "string", description: "the team, by name, or \"none\"" } }, required: ["plan"], additionalProperties: false },
    covers: ["PATCH /api/plans/{id}"],
    run: withPlan(async (ctx, o, a) => {
      let done = 0;
      if (typeof a.name === "string") { const r = await ctx.api("PATCH", `/api/plans/${o.id}`, { name: a.name }); if (r.status >= 400) return refusal(r); done++ }
      if (typeof a.team === "string") {
        let team: number | null = null;
        if (a.team.trim().toLowerCase() !== "none") { const w = await whoOf(ctx, a.team, true); if (isOut(w)) return w; if (w.team === undefined) return { summary: "That names a person, not a team.", error: true }; team = w.team }
        const r = await ctx.api("PATCH", `/api/plans/${o.id}`, { team }); if (r.status >= 400) return refusal(r); done++;
      }
      return done ? { summary: "Plan updated." } : { summary: "Nothing to change: give name or team.", error: true };
    }),
  },
  {
    name: "plan_archive", title: "Archive a plan", writes: true, destructive: true,
    description: "Archive a plan (it leaves the plan list, kept in Archived plans), or bring one back with restore.",
    input: { type: "object", properties: { plan: PLAN, restore: { type: "boolean", description: "bring an archived plan back instead" } }, required: ["plan"], additionalProperties: false },
    covers: [],
    run: withPlan(async (ctx, o, a) => {
      const r = await ctx.api("PATCH", `/api/plans/${o.id}`, { archived: a.restore !== true });
      return r.status >= 400 ? refusal(r) : { summary: a.restore === true ? "Plan brought back from the archive." : "Plan archived." };
    }),
  },
  {
    name: "plan_delete", title: "Delete a plan for good", writes: true, destructive: true,
    description: "Delete an archived plan for good, with its versions and History. Archive it first; this can't be undone.",
    input: ONLY_PLAN,
    covers: ["DELETE /api/plans/{id}"],
    run: withPlan(async (ctx, o) => { const r = await ctx.api("DELETE", `/api/plans/${o.id}`); return r.status >= 400 ? refusal(r) : { summary: "Plan deleted." } }),
  },
  {
    name: "plan_save_version", title: "Name a version", writes: true,
    description: "Save the plan as it is now as a named version, to come back to.",
    input: { type: "object", properties: { plan: PLAN, note: { type: "string", description: "the version's name" } }, required: ["plan", "note"], additionalProperties: false },
    covers: ["POST /api/plans/{id}/versions"],
    run: withPlan(async (ctx, o, a) => {
      const r = await ctx.api("POST", `/api/plans/${o.id}/versions`, { note: a.note, base_rev: o.rev });
      if (r.status === 409) return { summary: "Someone saved this plan after it was read, so no version was named; try again.", error: true };
      return r.status >= 400 ? refusal(r) : { summary: `Version saved at rev ${String((r.body).rev)}.` };
    }),
  },
  {
    name: "plan_restore_version", title: "Restore a version", writes: true, destructive: true,
    description: "Put the plan back as it was in an earlier version (plan_versions lists them). The current plan stays in History as a version, so this can be undone the same way.",
    input: { type: "object", properties: { plan: PLAN, version: { type: "integer", description: "the version's id" } }, required: ["plan", "version"], additionalProperties: false },
    covers: ["POST /api/plans/{id}/restore"],
    run: withPlan(async (ctx, o, a) => {
      const r = await ctx.api("POST", `/api/plans/${o.id}/restore`, { version_id: a.version });
      return r.status >= 400 ? refusal(r) : { summary: `Restored; the plan is at rev ${String((r.body).rev)}.`, data: { rev: (r.body).rev, changes: (r.body).changes } };
    }),
  },
  {
    name: "plan_get_access", title: "Who can open a plan", description: "Who can open a plan and at what level (view, edit, manage), its owner, its field locks, and what you may change.",
    input: ONLY_PLAN,
    covers: ["GET /api/plans/{id}/access"],
    run: withPlan(async (ctx, o) => {
      const r = await ctx.api("GET", `/api/plans/${o.id}/access`); if (r.status >= 400) return refusal(r);
      const l = await ctx.api("GET", `/api/plans/${o.id}/locks`);
      const d = access(r.body);
      return { summary: `${d.restricted ? `Restricted to ${plural(d.grants.length, "grant")}` : "Open to everyone"}; you have ${String(d.your_access)} access.`, data: { ...d, locks: l.status === 200 ? (l.body).locks : [] } };
    }),
  },
  {
    name: "plan_set_access", title: "Change who can open a plan", writes: true,
    description: "Open a plan to everyone, or restrict it to some people and teams, each with view, edit or manage. Only its managers may.",
    input: { type: "object", properties: { plan: PLAN, open: { type: "boolean", description: "true: everyone may open it; false: only the grants" },
      grants: { type: "string", description: "who may open it when restricted: \"Sam Member: edit, Data platform: view\" (people or teams, by name or sign-in id)" } }, required: ["plan", "open"], additionalProperties: false },
    covers: ["PUT /api/plans/{id}/access"],
    run: withPlan(async (ctx, o, a) => {
      const grants: Dict[] = [];
      if (a.open === false) {
        for (const part of String(a.grants ?? "").split(",").map(s => s.trim()).filter(Boolean)) {
          const m = /^(.+?)\s*[:=]\s*(view|edit|manage)$/i.exec(part);
          if (!m) return { summary: "Each grant is a name, a colon and view, edit or manage.", error: true };
          const w = await whoOf(ctx, m[1]!, true); if (isOut(w)) return w;
          grants.push({ ...w, level: m[2]!.toLowerCase() });
        }
      }
      const r = await ctx.api("PUT", `/api/plans/${o.id}/access`, a.open === false ? { restricted: true, grants } : { restricted: false });
      return r.status >= 400 ? refusal(r) : { summary: a.open === false ? `Restricted to ${plural(grants.length, "grant")} (and its managers).` : "Open to everyone.", data: access(r.body) };
    }),
  },
  {
    name: "plan_set_owner", title: "Transfer a plan", writes: true,
    description: "Make someone else a plan's owner (who always manages it). Only an admin or its owner may.",
    input: { type: "object", properties: { plan: PLAN, person: { type: "string", description: "the new owner, by name or sign-in id" } }, required: ["plan", "person"], additionalProperties: false },
    covers: ["PUT /api/plans/{id}/owner"],
    run: withPlan(async (ctx, o, a) => {
      const w = await whoOf(ctx, String(a.person), false); if (isOut(w)) return w;
      const r = await ctx.api("PUT", `/api/plans/${o.id}/owner`, { person: w.person });
      if (r.status >= 400) return refusal(r);
      // Handed away with nothing left, the reply says only that.
      return { summary: (r.body).my_access === "none" ? "Owner changed; you can no longer open this plan." : "Owner changed.", data: access(r.body) };
    }),
  },
  {
    name: "plan_set_locks", title: "Lock plan fields", writes: true,
    description: `Set which item fields only the plan's managers may change: any of ${LOCK_KEYS.join(", ")}, or none.`,
    input: { type: "object", properties: { plan: PLAN, locks: { type: "string", description: `comma-separated: ${LOCK_KEYS.join(", ")}; "" or "none" for none` } }, required: ["plan", "locks"], additionalProperties: false },
    covers: ["GET / PUT /api/plans/{id}/locks"],
    run: withPlan(async (ctx, o, a) => {
      const locks = String(a.locks).split(",").map(s => s.trim().toLowerCase()).filter(s => s && s !== "none");
      const r = await ctx.api("PUT", `/api/plans/${o.id}/locks`, { locks });
      return r.status >= 400 ? refusal(r) : { summary: `${plural((r.body).locks.length, "field group")} locked.`, data: { locks: (r.body).locks } };
    }),
  },
  {
    name: "plan_scenarios", title: "List scenarios", description: "A plan's what-if scenarios: drafts to try changes on before applying them to the plan.",
    input: ONLY_PLAN,
    covers: ["GET /api/plans/{id}/scenarios"],
    run: withPlan(async (ctx, o) => {
      const r = await ctx.api("GET", `/api/plans/${o.id}/scenarios`); if (r.status >= 400) return refusal(r);
      const list = r.body as JsonVal[];
      return { summary: `${plural(list.length, "scenario")}.`, data: { scenarios: list.map(s => ({ id: s.id, name: s.name, updated: at(s.updated), updated_by: s.updated_by, behind: s.scenario_rev !== o.rev })) } };
    }),
  },
  {
    name: "plan_make_scenario", title: "Make a scenario", writes: true,
    description: "Make a what-if copy of a plan to try changes on: change it with the plan tools by its name, then apply or discard it.",
    input: { type: "object", properties: { plan: PLAN, name: { type: "string", description: "the scenario's name" } }, required: ["plan", "name"], additionalProperties: false },
    covers: ["POST /api/plans/{id}/scenarios"],
    run: withPlan(async (ctx, o, a) => {
      const r = await ctx.api("POST", `/api/plans/${o.id}/scenarios`, { name: a.name });
      return r.status >= 400 ? refusal(r) : { summary: "Scenario made; change it with the plan tools, giving its id as plan.", data: { scenario: head(r.body) } };
    }),
  },
  {
    name: "plan_apply_scenario", title: "Apply a scenario", writes: true, destructive: true,
    description: "Make a scenario's plan the live plan (saved as one version, so it can be undone by restoring the one before), then remove the scenario.",
    input: { type: "object", properties: { plan: PLAN, scenario: SCENARIO }, required: ["plan", "scenario"], additionalProperties: false },
    covers: ["POST /api/plans/{id}/apply"],
    run: withPlan(async (ctx, o, a) => {
      const s = await scenarioOf(ctx, o, a.scenario); if (isOut(s)) return s;
      const r = await ctx.api("POST", `/api/plans/${String(s.id)}/apply`, { base_rev: o.rev });
      if (r.status === 409) return { summary: "The plan was saved after it was read, so nothing was applied; try again.", error: true };
      return r.status >= 400 ? refusal(r) : { summary: `Applied; the plan is at rev ${String((r.body).rev)}.`, data: { rev: (r.body).rev, changes: (r.body).changes } };
    }),
  },
  {
    name: "plan_discard_scenario", title: "Discard a scenario", writes: true, destructive: true,
    description: "Delete a scenario without applying it.",
    input: { type: "object", properties: { plan: PLAN, scenario: SCENARIO }, required: ["plan", "scenario"], additionalProperties: false },
    covers: ["POST /api/plans/{id}/discard"],
    run: withPlan(async (ctx, o, a) => {
      const s = await scenarioOf(ctx, o, a.scenario); if (isOut(s)) return s;
      const r = await ctx.api("POST", `/api/plans/${String(s.id)}/discard`);
      return r.status >= 400 ? refusal(r) : { summary: "Scenario discarded." };
    }),
  },
];
