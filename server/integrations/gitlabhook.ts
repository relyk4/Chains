// GitLab webhooks (#541): GitLab calls Chains when an issue, merge request or milestone changes, and the plans that
// follow that project are pulled early instead of at the next background poll. The payload is only a trigger: its
// project or group path picks the followed scopes, and the pull itself is the normal one (allow-list, token,
// int_pulls). Nothing from the payload is stored, echoed or fetched.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { CFG } from "../config";
import { secretToken, setSecretToken, tx } from "../db";
import { isDict, loads, type Dict } from "../compat";
import { refScope } from "./common";
import { intRow } from "./registry";
import { intLinks, intPull } from "./sync";

const SECRET = "gitlab_hook";        // its key in the secrets file, beside the integrations' tokens
const HOOK_MAX = 2 * 1024 * 1024;    // bytes; GitLab's issue and merge request events are far smaller
const DEBOUNCE = 2000;               // ms: a burst of events for one scope becomes one pull after the last quiet gap
const BURST = 20, REFILL = 1;        // token bucket: 20 calls at once, then one a second, for the whole server
const REPLAY = 5 * 60;               // seconds a signed call's timestamp may be off

let bucket = BURST, filled = Date.now();
const PENDING = new Map<string, Timer>();   // scope -> its scheduled pull

export const hasHook = () => !!secretToken(SECRET);

/** PUT /api/integrations/gitlab's hook_token: a string sets it, "" clears it. Returns whether it changed. */
export function putHookToken(b: Dict): boolean {
  if (!Object.hasOwn(b, "hook_token")) return false;
  const v = typeof b.hook_token === "string" ? b.hook_token.trim() : "";
  const changed = v !== secretToken(SECRET);
  setSecretToken(SECRET, v);
  return changed;
}

/** Constant time whatever the lengths: both sides are hashed to 32 bytes first. */
const same = (a: string | Uint8Array, b: string | Uint8Array) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

function take(): boolean {
  const at = Date.now();
  bucket = Math.min(BURST, bucket + (at - filled) / 1000 * REFILL);
  filled = at;
  if (bucket < 1) return false;
  bucket -= 1;
  return true;
}

/** Standard Webhooks, as GitLab 19 signs: base64 HMAC-SHA256 of "id.timestamp.body", the key a whsec_ secret's
 * base64 bytes (or the token's own bytes otherwise), and the timestamp within REPLAY of now. */
function signed(h: Headers, raw: Uint8Array, tok: string): boolean {
  const id = h.get("webhook-id"), ts = h.get("webhook-timestamp"), sigs = h.get("webhook-signature");
  if (!id || !ts || !sigs || !/^\d{1,12}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > REPLAY) return false;
  const key = tok.startsWith("whsec_") ? Buffer.from(tok.slice(6), "base64") : Buffer.from(tok, "utf8");
  const want = createHmac("sha256", key).update(`${id}.${ts}.`).update(raw).digest("base64");
  // Every candidate is compared, so the time taken doesn't say which one matched.
  return sigs.split(" ").reduce((ok, s) => s.startsWith("v1,") && same(s.slice(3), want) || ok, false);
}

/** The body, or null once it passes the cap (counted as it arrives, so a chunked body is never held whole). */
async function capped(req: Request): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > HOOK_MAX) return null;
    parts.push(chunk);
  }
  const raw = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { raw.set(part, at); at += part.byteLength }
  return raw;
}

/** The lower-cased project and group paths an event names. */
function paths(b: unknown): { projects: string[]; groups: string[] } {
  const pick = (o: unknown, k: string) => isDict(o) && typeof o[k] === "string" ? [o[k].toLowerCase()] : [];
  return isDict(b) ? { projects: pick(b.project, "path_with_namespace"), groups: [...pick(b.group, "full_path"), ...pick(b.group, "group_path")] }
    : { projects: [], groups: [] };
}

function schedule(scope: string): void {
  if (PENDING.has(scope)) return;
  PENDING.set(scope, setTimeout(() => {
    PENDING.delete(scope);
    intPull("gitlab", scope).then(r => { if (r === "running") schedule(scope) })
      // A failed pull is cached in int_pulls for the plans to show, as a background poll's is.
      .catch((e: unknown) => process.stderr.write(`gitlab hook: pull failed (${(e as Error)?.message ?? "error"})\n`));
  }, DEBOUNCE));
}

/** POST /api/integrations/gitlab/hook, answered without a sign-in. [status, error message or "" for 204, body read]. */
export async function gitlabHook(req: Request): Promise<[number, string, boolean]> {
  const tok = secretToken(SECRET);
  if (!CFG.integrations || !tok) return [404, "Not found", false];
  if (!take()) return [429, "Too many webhook calls; try again shortly", false];
  if (Number(req.headers.get("content-length") ?? 0) > HOOK_MAX) return [413, "Request is too large", false];
  const plain = req.headers.get("x-gitlab-token");
  if (plain !== null && !same(plain, tok)) return [401, "Wrong webhook token", false];
  if (plain === null && !req.headers.get("webhook-signature")) return [401, "Missing webhook token", false];
  const raw = await capped(req);
  if (!raw) return [413, "Request is too large", true];
  if (plain === null && !signed(req.headers, raw, tok)) return [401, "Wrong webhook signature", true];
  let b: unknown;
  try {
    b = loads(new TextDecoder().decode(raw));
  } catch (e) {
    if (e instanceof SyntaxError || e instanceof RangeError) return [400, "Body is not valid JSON", true];
    throw e;
  }
  const { projects, groups } = paths(b);
  if (!projects.length && !groups.length) return [204, "", true];
  const scopes = tx(con => {
    const r = intRow(con, "gitlab");
    return r && r.enabled ? intLinks(con).get("gitlab") ?? [] : [];
  });
  for (const s of scopes) {
    let p: string;
    try {
      p = refScope(s, ["project", "group/project"])[0].toLowerCase();
    } catch {
      continue; // a plan's scope that doesn't parse is never pulled anyway
    }
    if (projects.includes(p) || groups.some(g => p.startsWith(g + "/"))) schedule(s);
  }
  return [204, "", true];
}
