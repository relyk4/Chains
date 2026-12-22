// whoami (#711): who the token acts as, and the server's today, so the model never guesses the year.
import type { Tool } from "./kit";

export const WHOAMI: Tool = {
  name: "whoami", title: "Who am I",
  description: "Who this token acts as (name, role, team), the token's name, the server's today and time zone, and the modules that are on. Call it first: dates are YYYY-MM-DD in the server's time zone.",
  input: { type: "object", properties: {}, additionalProperties: false },
  covers: ["GET /api/me", "GET /api/health"],
  async run(ctx) {
    const [me, health] = [await ctx.api("GET", "/api/me"), await ctx.api("GET", "/api/health")];
    const p = me.body.person, t = me.body.team;
    const modules = (me.body.modules as { id: string; on: boolean; can: string[] }[]).filter(m => m.on && m.can.includes("view")).map(m => m.id);
    return {
      summary: `This token acts as person ${p.id}, ${p.role === "admin" ? "an admin" : p.role === "pm" ? "a PM" : "a member"}${t ? ` on team ${t.id}` : " with no team"}. Today is ${health.body.today} (${health.body.timezone}).`,
      data: { person: { id: p.id, name: p.name, login: p.login, role: p.role }, team: t ? { id: t.id, name: t.name } : null, token: ctx.me.via_token ?? null,
        today: health.body.today, timezone: health.body.timezone, modules },
    };
  },
};
