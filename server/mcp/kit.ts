// What every tool file shares (#711): the types a tool is made of, and helpers for its arguments and answers.
import type { Database } from "bun:sqlite";
import type { Person, Priv, Role } from "../access";
import type { Dict, JsonVal } from "../compat";

/** An /api reply as a tool sees it: the status and the parsed body. */
export interface Res { status: number; body: JsonVal }

/** What a tool gets: who it acts for and the API as them. */
export interface Ctx {
  me: Person;
  /** One /api call as the token's owner, path from /api on ("/api/ooo?from=…"), in its own transaction. */
  api: (method: string, path: string, body?: Dict) => Promise<Res>;
  /** One read straight from the database, for what no endpoint answers (a helper's lookup, never a permission). */
  read: <T>(f: (con: Database) => T) => T;
}

/** A tool's answer: `summary` is the tool's own words (no text anyone typed: names and notes go in `data`). */
export interface Out { summary: string; data?: Dict; error?: boolean }

export interface Tool {
  name: string;
  title: string;
  description: string;
  /** JSON Schema of the arguments: an object of string, integer, boolean and enum properties. */
  input: { type: "object"; properties: Record<string, Dict>; required?: string[]; additionalProperties: false };
  /** The module it belongs to: offered while that module is on and the owner may use it. */
  module?: string;
  /** The least role it needs; a member isn't offered a PM's tool. */
  role?: Role;
  /** A privilege (#748) that offers it to someone without that role. */
  priv?: Priv;
  /** It changes something: needs the module's change access too (#429), and apps ask before running it. */
  writes?: boolean;
  /** A change the module lets its viewers make (a member's confidence vote under `view`): offered without change access. */
  viewerWrites?: boolean;
  /** It deletes or overwrites something: apps should ask first. */
  destructive?: boolean;
  /** Offered only while this holds, for a tool an admin's option turns off (Holiday banking for marking a day worked). */
  offered?: (con: Database) => boolean;
  /** The API rows it covers, as docs/API.md lists them (method cell, then the path without its query). */
  covers: string[];
  run: (ctx: Ctx, args: Dict) => Promise<Out>;
}

/** A refusal from the API, in its own words, as a tool error. */
export const refusal = (r: Res, extra: Dict = {}): Out => ({ summary: typeof r.body?.error === "string" ? r.body.error : `The server answered ${r.status}`, data: extra, error: true });

/** One /api call's body, or its refusal as the tool's answer. */
export async function call(ctx: Ctx, method: string, path: string, body?: Dict): Promise<JsonVal> {
  const r = await ctx.api(method, path, body);
  return r.status >= 400 ? refusal(r) : r.body;
}

/** The one entry of `list` that `ref` names: its id, one of `keys` exactly (any case), else the one entry whose key
 * contains it; several or none answer as a tool error naming the matches, never a guess. */
export function pick(list: readonly JsonVal[], ref: unknown, keys: readonly string[], what: string): JsonVal {
  const low = String(ref).trim().toLowerCase(), has = (x: JsonVal, f: (s: string) => boolean) => keys.some(k => f(String(x[k] ?? "").toLowerCase()));
  const hit = list.filter(x => String(x.id) === low || has(x, s => s === low)), near = hit.length ? hit : list.filter(x => has(x, s => s.includes(low)));
  if (near.length === 1) return near[0];
  return { summary: near.length ? `${near.length} ${what}s match that; name one exactly.` : `No ${what} matches that.`, data: { matches: near.slice(0, 20).map(x => ({ id: x.id, name: x[keys[0]!] })) }, error: true } satisfies Out;
}

/** A YYYY-MM-DD argument. */
export const DAY = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "a date, YYYY-MM-DD" };
