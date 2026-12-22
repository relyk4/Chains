// Access tokens (#707, decision 188): a secret someone makes in Settings so a program, such as an AI assistant, acts as
// them. The program sends `Authorization: Bearer <token>` to /ext/api/…, which runs the same routes as /api/… with the
// owner's role, team, plan access and module access as they are at that moment; the proxy's header, X-User,
// X-Demo-User and the session cookie don't count there, and a token never counts on /api/. A module, off until an
// admin turns it on. As for the calendar feed (decision 85), only the secret's SHA-256 is kept.
import type { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { today } from "../shared/dates";
import type { Person } from "./access";
import { audit } from "./audit";
import { head, now, strip, type Dict } from "./compat";
import { CFG, signinOn } from "./config";
import { mayView, moduleOn } from "./modules";
import { display, personById } from "./people";
import { dateOrNull, err, type Reply } from "./routes";
import { limited, noteFail } from "./security";

export const TOKENS_SCHEMA = `
CREATE TABLE IF NOT EXISTS access_tokens(
  id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, created REAL NOT NULL, expires TEXT, last_used REAL, revoked REAL);
CREATE INDEX IF NOT EXISTS access_tokens_person ON access_tokens(person_id);
`;

/** The fixed prefix, so secret scanners can spot a token, then 24 random bytes in base64url. */
const PREFIX = "rct_";
const SHAPE = /^rct_[A-Za-z0-9_-]{32}$/;
/** A token stops working when its owner hasn't signed in to the page for this long (seconds). */
export const IDLE = 30 * 86400;
/** last_used moves forward at most once an hour, so reads don't each write. */
const USED_EVERY = 3600;
/** Live tokens one person may hold. */
const MAX_TOKENS = 50;
/** Unknown tokens one address may send per 15 minutes before it is locked out. */
const PER_IP = 30;

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

interface Row { id: number; person_id: number; name: string; hash: string; created: number; expires: string | null; last_used: number | null; revoked: number | null }

/** A token as its owner (and admins) see it; never the secret. */
const tokenJson = (r: Row): Dict => ({ id: r.id, name: r.name, created: r.created, expires: r.expires, last_used: r.last_used,
  expired: r.expires !== null && r.expires < today(CFG.timezone) });

/** What the audit log says about a token: its name and expiry. */
const describe = (r: Pick<Row, "name" | "expires">) => `"${r.name}", ${r.expires === null ? "never expires" : `expires ${r.expires}`}`;

export const REFUSED = "A token can't do that; sign in to the page";

/** The paths a token may never use (epic #706, decision 5): tokens themselves, sign-in and passwords, and switching the
 * Access tokens module. Adding a person with a password is refused where the body is read (accounts.ts); without one,
 * a token may add them. p is the path after /api. */
export function tokenRefused(method: string, p: string[]): boolean {
  if (p[0] === "tokens" || p[0] === "auth") return true;
  if (p[0] === "people" && p[2] === "password") return true;
  return p[0] === "modules" && p[1] === "tokens" && method !== "GET";
}

export interface TokenUse { person: Person; id: number; name: string }
/** Why a token didn't sign a request in: [status, message, the WWW-Authenticate header to send or null]. */
export type TokenFail = [status: number, msg: string, challenge: string | null];
/** RFC 6750's challenges: no token sent, or one that doesn't work. */
const ASK = 'Bearer realm="Relyk Chains"', BAD = `${ASK}, error="invalid_token"`;

/** The token's owner for an /ext/ request, or why not. 404 while there is no sign-in or the module is off, so /ext/
 * answers as if it weren't there; 401 (with WWW-Authenticate) for a missing, unknown, expired or revoked token, or one
 * whose owner hasn't signed in to the page for 30 days or can't sign in any more; 403 when the module's access level
 * keeps the owner out; 429 after too many unknown tokens from one address. Using a token doesn't count as signing in. */
export function tokenAuth(con: Database, header: string | null, ip: string): TokenUse | TokenFail {
  if (!signinOn() || !moduleOn(con, "tokens")) return [404, "Not found", null];
  const key: [string, number][] = [[`token:${ip}`, PER_IP]];
  if (limited(key)) return [429, "Too many tries: wait 15 minutes and try again", null];
  const m = /^Bearer[ ]+(\S+)[ ]*$/i.exec(header ?? "");
  if (!m) return [401, "Send an access token: Authorization: Bearer <token>", ASK];
  const r = SHAPE.test(m[1]!) ? con.query("SELECT * FROM access_tokens WHERE hash=?").get(sha(m[1]!)) as Row | null : null;
  if (!r) {
    noteFail(key);
    return [401, "Unknown access token", BAD];
  }
  if (r.revoked !== null) return [401, "This access token was revoked", BAD];
  if (r.expires !== null && r.expires < today(CFG.timezone)) return [401, "This access token has expired", BAD];
  const p = personById(con, r.person_id)!, ts = now();
  // With built-in sign-in only, someone whose password was turned off can't sign in, so neither can their tokens.
  if (CFG.local && p.signin_via !== "proxy" && p.pw_hash === null) return [401, "This access token's owner can't sign in any more", BAD];
  if (ts - (p.last_seen ?? 0) > IDLE) return [401, "This access token's owner hasn't signed in to Relyk Chains for 30 days: sign in to the page to use it again", BAD];
  // Kept to PMs and admins (#429): a member's tokens stop too.
  if (!mayView(con, p, "tokens")) return [403, "Only PMs and admins can use Access tokens", null];
  if (r.last_used === null || ts - r.last_used > USED_EVERY) con.query("UPDATE access_tokens SET last_used=? WHERE id=?").run(ts, r.id);
  return { person: p, id: r.id, name: r.name };
}

/** The token's name from the body: text, trimmed, 1 to 80 characters. */
function nameArg(v: unknown): string | Reply {
  if (typeof v !== "string") return err(400, "Token name must be text");
  const s = head(strip(v), 80);
  return s || err(400, "Token name can't be blank");
}

/** /api/tokens: GET your tokens (an admin's ?all=1: everyone's, each with its `person`), POST {name, expires} makes one
 * and is the only reply with its `token`, DELETE /api/tokens/<id> revokes yours (an admin: anyone's). Revoked tokens
 * aren't listed. null for any other path. */
export function routeTokens(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "tokens") return null;
  if (!me) return err(404, "Unknown endpoint");
  if (p.length === 1 && method === "GET") {
    if (q.get("all") === "1") {
      if (me.role !== "admin") return err(403, "Only an admin can see everyone's tokens");
      const rows = con.query("SELECT * FROM access_tokens WHERE revoked IS NULL ORDER BY created DESC, id DESC").all() as Row[];
      const owners = new Map<number, Dict>();
      const who = (id: number) => {
        if (!owners.has(id)) { const x = personById(con, id); owners.set(id, { id, name: x ? display(x) : "", role: x?.role ?? null }) }
        return owners.get(id)!;
      };
      return [rows.map(r => ({ ...tokenJson(r), person: who(r.person_id) })), 200];
    }
    const rows = con.query("SELECT * FROM access_tokens WHERE person_id=? AND revoked IS NULL ORDER BY created DESC, id DESC").all(me.id) as Row[];
    return [rows.map(tokenJson), 200];
  }
  if (p.length === 1 && method === "POST") {
    const name = nameArg(b.name);
    if (typeof name !== "string") return name;
    if (!Object.hasOwn(b, "expires")) return err(400, "expires must be a date, YYYY-MM-DD, or null for never");
    const expires = b.expires === null ? null : dateOrNull(b.expires);
    if (expires === null && b.expires !== null) return err(400, "expires must be a date, YYYY-MM-DD, or null for never");
    if (expires !== null && expires < today(CFG.timezone)) return err(400, "The expiry date has passed");
    const n = (con.query("SELECT COUNT(*) n FROM access_tokens WHERE person_id=? AND revoked IS NULL").get(me.id) as { n: number }).n;
    if (n >= MAX_TOKENS) return err(400, `You have ${MAX_TOKENS} tokens: revoke one first`);
    const secret = PREFIX + randomBytes(24).toString("base64url");
    const id = Number(con.query("INSERT INTO access_tokens(person_id, name, hash, created, expires) VALUES (?, ?, ?, ?, ?)")
      .run(me.id, name, sha(secret), now(), expires).lastInsertRowid);
    const r = con.query("SELECT * FROM access_tokens WHERE id=?").get(id) as Row;
    audit(con, me, "token_add", display(me), "", describe(r));
    return [{ ...tokenJson(r), token: secret }, 201];
  }
  if (p.length === 2 && method === "DELETE") {
    const id = Number(p[1]);
    const r = Number.isInteger(id) ? con.query("SELECT * FROM access_tokens WHERE id=? AND revoked IS NULL").get(id) as Row | null : null;
    // Someone else's token answers as if it weren't there, unless you are an admin.
    if (!r || (r.person_id !== me.id && me.role !== "admin")) return err(404, "Token not found");
    con.query("UPDATE access_tokens SET revoked=? WHERE id=?").run(now(), r.id);
    const owner = personById(con, r.person_id);
    audit(con, me, "token_revoke", owner ? display(owner) : "", describe(r), "Revoked");
    return [{ ok: true }, 200];
  }
  return err(404, "Unknown endpoint");
}
