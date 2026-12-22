// Comments, watching, the inbox and files (#723), through their own /api routes as the token's owner: an item's
// comments and your own to add, change or delete (shown under your name with the token's, #708); what you watch;
// your inbox; and the files on a plan's items, listed only (uploading and downloading are left out, decision 12).
import type { JsonVal } from "../compat";
import { call, pick, type Tool } from "./kit";
import { at, findItem, isOut, ITEM, openPlan, PLAN, plural } from "./planread";

const commentOut = (c: JsonVal) => ({ id: c.id, by: c.by_name, at: at(c.created), body: c.body, ...(c.edited ? { edited: true } : {}), ...(c.mine ? { mine: true } : {}) });

export const PLAN_NOTES: Tool[] = [
  {
    name: "plan_comments", title: "Comments", description: "An item's comments, oldest first; without an item, how many comments each item of the plan has.",
    input: { type: "object", properties: { plan: PLAN, item: ITEM }, required: ["plan"], additionalProperties: false },
    covers: ["GET /api/plans/{id}/comments", "GET / POST /api/plans/{id}/items/{item}/comments"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      if (a.item === undefined) {
        const r = await call(ctx, "GET", `/api/plans/${o.id}/comments`); if (isOut(r)) return r;
        const counts = Object.entries(r.counts as Record<string, number>).filter(([id]) => o.C.map[id]).map(([id, n]) => ({ no: o.C.lbl[id], name: o.C.map[id]!.name, comments: n }));
        return { summary: `${plural(counts.length, "item")} with comments.`, data: { items: counts } };
      }
      const it = findItem(o, a.item); if (isOut(it)) return it;
      const r = await call(ctx, "GET", `/api/plans/${o.id}/items/${it.id}/comments`); if (isOut(r)) return r;
      return { summary: `${plural((r.comments as unknown[]).length, "comment")}.`, data: { item: { no: o.C.lbl[it.id], name: it.name }, comments: (r.comments as JsonVal[]).map(commentOut) } };
    },
  },
  {
    name: "plan_add_comment", title: "Comment on an item", writes: true, description: "Add a comment to a plan item as yourself (@name mentions the person).",
    input: { type: "object", properties: { plan: PLAN, item: ITEM, body: { type: "string", description: "up to 2000 characters" } }, required: ["plan", "item", "body"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const it = findItem(o, a.item); if (isOut(it)) return it;
      const r = await call(ctx, "POST", `/api/plans/${o.id}/items/${it.id}/comments`, { body: a.body }); if (isOut(r)) return r;
      return { summary: "Comment added.", data: { comment: commentOut(r) } };
    },
  },
  {
    name: "plan_change_comment", title: "Change or delete my comment", writes: true, destructive: true,
    description: "Change one of your comments on an item, or delete it (yours, or anyone's as the team's PM or an admin).",
    input: { type: "object", properties: { plan: PLAN, item: ITEM, comment: { type: "string", description: "the comment, by its words (or part of them) or id" },
      body: { type: "string", description: "the new words; left out deletes the comment" } }, required: ["plan", "item", "comment"], additionalProperties: false },
    covers: ["PATCH / DELETE /api/plans/{id}/comments/{cid}"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const it = findItem(o, a.item); if (isOut(it)) return it;
      const l = await call(ctx, "GET", `/api/plans/${o.id}/items/${it.id}/comments`); if (isOut(l)) return l;
      const c = pick(l.comments as JsonVal[], a.comment, ["body"], "comment"); if (isOut(c)) return c;
      const r = await call(ctx, a.body === undefined ? "DELETE" : "PATCH", `/api/plans/${o.id}/comments/${String(c.id)}`, a.body === undefined ? undefined : { body: a.body }); if (isOut(r)) return r;
      return { summary: a.body === undefined ? "Comment deleted." : "Comment changed." };
    },
  },
  {
    name: "plan_watch", title: "Watch a plan or item", writes: true,
    description: "Watch a plan or one of its items (changes and comments come to your inbox), or stop watching; without on, what you watch in the plan.",
    input: { type: "object", properties: { plan: PLAN, item: ITEM, on: { type: "boolean", description: "true to watch, false to stop; left out reads what you watch" } }, required: ["plan"], additionalProperties: false },
    covers: ["GET / PUT /api/plans/{id}/watch"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      let item: string | undefined;
      if (a.item !== undefined) { const it = findItem(o, a.item); if (isOut(it)) return it; item = it.id }
      const r = a.on === undefined ? await call(ctx, "GET", `/api/plans/${o.id}/watch`) : await call(ctx, "PUT", `/api/plans/${o.id}/watch`, { on: a.on, ...(item ? { item } : {}) });
      if (isOut(r)) return r;
      const items = (r.items as string[]).filter(id => o.C.map[id]).map(id => ({ no: o.C.lbl[id], name: o.C.map[id]!.name }));
      return { summary: r.plan ? "You watch the whole plan." : `You watch ${plural(items.length, "item")} in it.`, data: { plan: !!r.plan, items } };
    },
  },
  {
    name: "plan_inbox", title: "My inbox", description: "Your inbox, newest first: changes to what you watch, comments, mentions and tasks newly yours, each with its plan and items; and how many are unread.",
    input: { type: "object", properties: { unread: { type: "boolean", description: "only unread ones" }, limit: { type: "integer", description: "how many at most (default 30)" } }, additionalProperties: false },
    covers: ["GET /api/inbox"],
    async run(ctx, a) {
      const r = await call(ctx, "GET", `/api/inbox?limit=${String(Math.min(200, Math.max(1, (a.limit as number | undefined) ?? 30)))}`); if (isOut(r)) return r;
      const es = (r.entries as JsonVal[]).filter(e => a.unread !== true || !e.read);
      return { summary: `${plural(r.unread as number, "unread entry", "unread entries")}.`,
        data: { unread: r.unread, entries: es.map(e => ({ id: e.id, at: at(e.at), kind: e.kind, by: e.by, read: e.read, plan: e.plan?.name ?? null, items: (e.items as JsonVal[]).map(i => i.name), ...(e.comment ? { comment: e.comment } : {}) })) } };
    },
  },
  {
    name: "plan_inbox_read", title: "Mark my inbox read", writes: true, description: "Mark inbox entries read: some by id, or all.",
    input: { type: "object", properties: { ids: { type: "string", description: "entry ids, comma-separated" }, all: { type: "boolean" } }, additionalProperties: false },
    covers: ["POST /api/inbox/read"],
    async run(ctx, a) {
      const body = a.all === true ? { all: true } : { ids: String(a.ids ?? "").split(",").map(s => Number(s.trim())).filter(Number.isInteger) };
      const r = await call(ctx, "POST", "/api/inbox/read", body); if (isOut(r)) return r;
      return { summary: `${plural(r.unread as number, "unread entry", "unread entries")} left.` };
    },
  },
  {
    name: "plan_files", title: "Files on items", description: "The files attached to a plan's items (or one item): name, size, who added it and when. Uploading and downloading stay in the page.",
    input: { type: "object", properties: { plan: PLAN, item: ITEM }, required: ["plan"], additionalProperties: false },
    covers: ["GET /api/plans/{id}/files", "GET / POST /api/plans/{id}/items/{item}/files"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      let path = `/api/plans/${o.id}/files`;
      if (a.item !== undefined) { const it = findItem(o, a.item); if (isOut(it)) return it; path = `/api/plans/${o.id}/items/${it.id}/files` }
      const r = await call(ctx, "GET", path); if (isOut(r)) return r;
      const fs = (r.files as JsonVal[]).map(f => ({ name: f.name, size: f.size, by: f.by_name, at: at(f.created), ...(o.C.map[f.item] ? { item: `${o.C.lbl[f.item]} ${o.C.map[f.item]!.name}` } : {}) }));
      return { summary: `${plural(fs.length, "file")}.`, data: { files: fs } };
    },
  },
];
