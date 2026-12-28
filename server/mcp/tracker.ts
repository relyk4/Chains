// Tracker tools (#721): sync a linked plan from Jira, GitLab or GitHub now, send its changes back, read an issue's
// merge requests, and import a team's sprints from a Jira board or GitLab iterations. A plan's pull is applied the way
// the page applies it (model/sync.ts syncApply, then one save with the rev it read); what Send would write is the
// page's syncPending. The routes do the fetching, the allow-lists and the writing rules; no tool sees a tracker token.
import { eq } from "../../shared/eq";
import { heldSay, syncApply, syncGone, syncPending, syncUpdated, type SyncState } from "../../web/src/model/sync";
import type { Dict, JsonVal } from "../compat";
import { CFG } from "../config";
import { refusal, type Ctx, type Out, type Tool } from "./kit";
import { findItem, isOut, ITEM, openPlan, PLAN, plural, type Opened } from "./planread";

type Pulled = SyncState & { records: NonNullable<SyncState["records"]> };
/** Offered only on a server started with --integrations. */
const on = () => CFG.integrations;
const SOURCE = { type: "string", enum: ["jira", "gitlab"], description: "where the team's sprints come from: a Jira board or GitLab iterations" };
const TEAM = { team_id: { type: "integer", description: "another team's id (admins); default yours" } };

/** Pulls the plan's issues now and applies them as the page does; the counts, or why not. */
async function pull(ctx: Ctx, o: Opened): Promise<{ st: Pulled; added: number; updated: number; gone: number; say: string[] } | Out> {
  const link = o.S.sync;
  if (!link?.int || !link.scope) return { summary: "This plan isn't linked to a tracker; link it in the page (Plan settings > Sync).", error: true };
  const r = await ctx.api("POST", `/api/plans/${o.id}/sync`, {});
  if (r.status >= 400) return refusal(r);
  const st = r.body as SyncState;
  if (st.running) return { summary: "A sync of these issues is already running; ask again in a moment.", error: true };
  if (st.int !== link.int || st.scope !== link.scope || !st.records) return { summary: "The plan's link changed during the sync; ask again.", error: true };
  const p = st as Pulled, T = structuredClone(o.S), x = syncApply(T, p), gone = syncGone(T, p).length;
  const say = [...x.say, ...p.warnings ?? []];
  if (eq(T, o.S)) return { st: p, added: 0, updated: 0, gone, say };
  const s = await ctx.api("PUT", `/api/plans/${o.id}`, { data: T, base_rev: o.rev });
  if (s.status === 409) return { summary: "Someone saved this plan during the sync, so nothing was applied; try again.", error: true };
  if (s.status >= 400) return refusal(s);
  return { st: p, added: x.add.filter(i => i.key).length, updated: syncUpdated(o.S.items, T.items), gone, say };
}

export const TRACKER_TOOLS: Tool[] = [
  {
    name: "plan_sync", title: "Sync a plan from its tracker", writes: true, offered: on,
    description: "Pull a linked plan's issues from Jira, GitLab or GitHub now and apply them to the plan, as the page's Sync now does.",
    input: { type: "object", properties: { plan: PLAN }, required: ["plan"], additionalProperties: false },
    covers: ["GET / POST /api/plans/{id}/sync"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const r = await pull(ctx, o); if (isOut(r)) return r;
      const n = r.added + r.updated;
      return { summary: n ? `${plural(r.added, "item")} added and ${plural(r.updated, "item")} updated from the tracker.` : "Already up to date with the tracker.",
        data: { tracker: r.st.label, issues: r.st.records.length, added: r.added, updated: r.updated, not_in_pull: r.gone, notes: r.say } };
    },
  },
  {
    name: "plan_push", title: "Send a plan's changes to its tracker", writes: true, offered: on,
    description: "Send what changed in a linked plan to Jira, GitLab or GitHub (status, assignee, due, blocks and writable fields; new issues for tasks without one where allowed), as the page's Send changes does, then sync.",
    input: { type: "object", properties: { plan: PLAN }, required: ["plan"], additionalProperties: false },
    covers: ["POST /api/plans/{id}/push"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      // As the page: compare with the last pull (pulling first would overwrite unsent changes to fields the tracker owns);
      // with none yet, pull once.
      const c = await ctx.api("GET", `/api/plans/${o.id}/sync`); if (c.status >= 400) return refusal(c);
      let st = c.body as SyncState, now = o;
      if (!st.records) {
        const p = await pull(ctx, o); if (isOut(p)) return p;
        st = p.st; const re = await openPlan(ctx, { plan: o.id }); if (isOut(re)) return re; now = re;
      }
      const ints = await ctx.api("GET", "/api/integrations"), it = ints.status === 200 ? ((ints.body).items as JsonVal[]).find(x => x.kind === st.int) : undefined;
      if (!it?.can_write) return { summary: "This tracker is read only; an admin can allow writing in Settings > Integrations.", error: true };
      const pend = syncPending(now.S, st as Pulled, !!it.can_create);
      const held = heldSay(pend.held, st.label);
      if (!pend.say.length) return { summary: `Nothing to send: the tracker already matches this plan.${held && " " + held}` };
      const r = await ctx.api("POST", `/api/plans/${o.id}/push`, { changes: pend.changes, create: pend.create });
      if (r.status >= 400) return refusal(r);
      const b = r.body, made = b.created as { item_id: string; key: string; url?: string }[];
      // New issues' keys go into the plan, as the page does after a send.
      if (made.length) {
        const e = await ctx.api("POST", `/api/plans/${o.id}/edits`, { edits: made.map(c => ({ op: "set", id: c.item_id, set: { key: c.key, ...(c.url ? { url: c.url } : {}) } })) });
        if (e.status >= 400) return refusal(e);
      }
      const again = await openPlan(ctx, { plan: o.id }); if (!isOut(again)) await pull(ctx, again);
      const bad = (b.results as JsonVal[]).filter(x => !x.ok);
      return { summary: `Sent ${plural(b.sent as number, "change")}${made.length ? `; ${plural(made.length, "issue")} created` : ""}${bad.length ? `; ${bad.length} failed` : ""}.${held && " " + held}`,
        data: { sent: pend.say, created: made.map(c => c.key), failed: bad.map(x => ({ key: x.key ?? null, field: x.field, error: x.error })) } };
    },
  },
  {
    name: "plan_merge_requests", title: "An issue's merge requests", offered: on, description: "The GitLab merge requests of a GitLab-linked plan's item: related ones and those that close it, with their state.",
    input: { type: "object", properties: { plan: PLAN, item: ITEM }, required: ["plan", "item"], additionalProperties: false },
    covers: ["GET /api/plans/{id}/sync/mrs"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const it = findItem(o, a.item); if (isOut(it)) return it;
      if (!it.key) return { summary: "That item has no issue key.", error: true };
      const r = await ctx.api("GET", `/api/plans/${o.id}/sync/mrs?key=${encodeURIComponent(it.key)}`);
      if (r.status >= 400) return refusal(r);
      const mrs = (r.body).mrs as JsonVal[], more = (r.body).more as number;
      return { summary: more ? `${mrs.length} of ${mrs.length + more} merge requests; GitLab has the rest.` : `${plural(mrs.length, "merge request")}.`, data: { mrs, more } };
    },
  },
  {
    name: "calendar_tracker_sprints", title: "Tracker sprint import", module: "calendar", offered: on,
    description: "A team's sprint import from a Jira board or GitLab iterations: when it last ran, what it made or filled, and each value that differs from Chains, waiting for the PM to accept it.",
    input: { type: "object", properties: { source: SOURCE, ...TEAM }, required: ["source"], additionalProperties: false },
    covers: ["GET /api/integrations/jira/sprints", "GET /api/integrations/gitlab/sprints"],
    async run(ctx, a) {
      const r = await ctx.api("GET", `/api/integrations/${String(a.source)}/sprints${a.team_id === undefined ? "" : `?team=${String(a.team_id)}`}`);
      if (r.status >= 400) return refusal(r);
      const b = r.body, pending = (b.pending ?? []) as JsonVal[];
      return { summary: b.enabled === false ? "Sprint import isn't set up for this team." : `${plural(pending.length, "value")} waiting to be accepted.`, data: { ...b as Dict } };
    },
  },
  {
    name: "calendar_sync_tracker_sprints", title: "Import sprints now", module: "calendar", role: "pm", writes: true, offered: on,
    description: "Import the team's sprints and completed SP from its Jira board or GitLab iterations now.",
    input: { type: "object", properties: { source: SOURCE, ...TEAM }, required: ["source"], additionalProperties: false },
    covers: ["POST /api/integrations/jira/sprints", "POST /api/integrations/gitlab/sprints"],
    async run(ctx, a) {
      const r = await ctx.api("POST", `/api/integrations/${String(a.source)}/sprints`, a.team_id === undefined ? {} : { team_id: a.team_id });
      if (r.status >= 400) return refusal(r);
      const b = r.body;
      return { summary: `Imported: ${String(b.created ?? 0)} sprints made, ${String(b.updated ?? 0)} updated, ${String(b.filled ?? 0)} SP filled; ${plural(((b.pending ?? []) as unknown[]).length, "value")} waiting.`, data: { ...b as Dict } };
    },
  },
  {
    name: "calendar_accept_tracker_value", title: "Accept a tracker's value", module: "calendar", role: "pm", writes: true, offered: on,
    description: "Take the tracker's value for one difference the sprint import found: a sprint's name, start or end, or a person's completed SP.",
    input: { type: "object", properties: { source: SOURCE, sprint: { type: "string", description: "the sprint, by name" }, field: { type: "string", enum: ["name", "start", "end", "completed_sp"] },
      person_id: { type: "integer", description: "for completed_sp: whose" }, ...TEAM }, required: ["source", "sprint", "field"], additionalProperties: false },
    covers: ["POST /api/integrations/jira/sprints/accept", "POST /api/integrations/gitlab/sprints/accept"],
    async run(ctx, a) {
      const st = await ctx.api("GET", `/api/integrations/${String(a.source)}/sprints${a.team_id === undefined ? "" : `?team=${String(a.team_id)}`}`);
      if (st.status >= 400) return refusal(st);
      const low = String(a.sprint).trim().toLowerCase(), b = st.body;
      const p = ((b.pending ?? []) as JsonVal[]).find(x => String(x.sprint).toLowerCase() === low && x.field === a.field && (a.person_id === undefined || x.person_id === a.person_id));
      if (!p) return { summary: "Nothing is waiting for that sprint and field; calendar_tracker_sprints lists what is.", error: true };
      const r = await ctx.api("POST", `/api/integrations/${String(a.source)}/sprints/accept`, { team_id: b.team_id, sprint_id: p.sprint_id, field: p.field, ...(p.person_id === undefined ? {} : { person_id: p.person_id }) });
      return r.status >= 400 ? refusal(r) : { summary: "Accepted the tracker's value." };
    },
  },
];
