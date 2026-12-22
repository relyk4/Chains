// Dashboard tool (#722): a team's dashboard widgets (velocity, burndown, flow and progress, each for a plan), through
// /api/dashboard as the token's owner; pins of plans they can't open are left out, as in the page.
import type { JsonVal } from "../compat";
import { call, type Tool } from "./kit";
import { isOut, plural } from "./planread";

const KIND: Record<string, string> = { velocity: "Velocity", burndown: "Burndown", flow: "Flow", progress: "Progress" };

export const DASHBOARD: Tool[] = [
  {
    name: "team_dashboard", title: "Team dashboard", description: "Your team's dashboard: its widgets (velocity, burndown, flow, progress) and the plan each shows. Read the numbers with the plan and calendar tools.",
    input: { type: "object", properties: { team_id: { type: "integer", description: "another team's id you can see; default yours" } }, additionalProperties: false },
    covers: ["GET / PUT /api/dashboard"],
    async run(ctx, a) {
      const r = await call(ctx, "GET", `/api/dashboard${a.team_id === undefined ? "" : `?team=${String(a.team_id)}`}`); if (isOut(r)) return r;
      const pins = (r.pins as JsonVal[]).map(p => ({ widget: KIND[p.kind as string] ?? p.kind, ...(p.plan ? { plan: p.plan_name, plan_id: p.plan } : {}) }));
      return { summary: `${plural(pins.length, "widget")} on the dashboard.`, data: { team: r.team, widgets: pins } };
    },
  },
];
