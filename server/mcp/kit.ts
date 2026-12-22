// What every tool file shares (#711): the types a tool is made of, and helpers for its arguments and answers.
import type { Database } from "bun:sqlite";
import type { Person, Role } from "../access";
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
  /** It changes something: needs the module's change access too (#429), and apps ask before running it. */
  writes?: boolean;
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

/** A YYYY-MM-DD argument. */
export const DAY = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "a date, YYYY-MM-DD" };
