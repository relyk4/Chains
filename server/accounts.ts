// Built-in sign-in (#395, --local-accounts): passwords kept by Chains, sessions in an HttpOnly cookie, and the first
// admin made with a one-time setup code. Beside a sign-in proxy, the proxy's header still wins when it comes from
// --trusted-proxies; anyone else signs in here. Passwords are hashed with Bun's argon2id outside the transaction, so
// a sign-in never holds the database while it hashes.
import type { Database } from "bun:sqlite";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Person } from "./access";
import { CFG } from "./config";
import { tx } from "./db";
import { audit } from "./audit";
import { addDenied, addPerson, display, passwordDenied, personById, setPassword, signIn } from "./people";
import { err, type Reply } from "./routes";
import { lower, now, strftime, strip, type Dict } from "./compat";
import { clearFails, forgive, limited, noteFail } from "./security";
import { REFUSED } from "./tokens";

export const SESSIONS_SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions(
  hash TEXT PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, created REAL NOT NULL,
  seen REAL NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_person ON sessions(person_id);
`;

const COOKIE = "planner_session";
/** A session lasts 30 days from its last use, and never past 90 days from sign-in; its cookie and its row move forward
 * at most once an hour. */
const MAX_AGE = 30 * 86400, MAX_LIFE = 90 * 86400, RENEW = 3600;
/** Wrong passwords allowed per 15 minutes: per account, and per address (several people may share one). */
const PER_LOGIN = 10, PER_IP = 30;
const TOO_MANY = "Too many tries: wait 15 minutes and try again";

/** Hashing is slow on purpose: at most two at once, so a flood of sign-ins can't take every core. */
let hashing = 0;
const waiting: (() => void)[] = [];
async function slot<T>(f: () => Promise<T>): Promise<T> {
  if (hashing >= 2) await new Promise<void>(r => waiting.push(r));
  hashing++;
  try { return await f() } finally { hashing--; waiting.shift()?.() }
}
const hashPw = (pw: string) => slot(() => Bun.password.hash(pw));
const verifyPw = (pw: string, hash: string) => slot(() => Bun.password.verify(pw, hash));

/** Who signed in to which account from where, lately: the per-account limit lets them through, so someone guessing an
 * account's password can lock out only other addresses, never its owner's usual one. */
const RECENT = 7 * 86400;
const okFrom = new Map<string, number>();
const recentOk = (login: string, ip: string) => { const t = okFrom.get(lower(login) + "\n" + ip); return t !== undefined && now() - t < RECENT };

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

function log(line: string): void {
  if (!process.env.PLANNER_QUIET) process.stderr.write(`${strftime("%H:%M:%S")} ${line}\n`);
}

// ------------------------------------------------------------------ setup code

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I, so it reads back without mistakes
let code: string | null = null;

export const setupOpen = (con: Database) => !con.query("SELECT 1 FROM people WHERE pw_hash IS NOT NULL LIMIT 1").get();

/** While no account has a password: make a setup code if there is none, print it and keep it in setup-code.txt in the
 * data folder (readable only by the server's account), for servers whose console nobody watches. A restart keeps the
 * code in that file, so one already handed out still works. */
export function setupCode(con: Database): void {
  if (!setupOpen(con) || code !== null) return;
  const file = join(CFG.data, "setup-code.txt");
  const kept = existsSync(file) ? readFileSync(file, "utf8").trim().replace("-", "") : "";
  code = kept.length === 8 && [...kept].every(ch => ALPHABET.includes(ch)) ? kept
    : Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  const shown = `${code.slice(0, 4)}-${code.slice(4)}`;
  writeFileSync(file, shown + "\n", { mode: 0o600 });
  process.stdout.write(`No one can sign in yet: open the page and make the first admin with setup code ${shown} (also in ${file}).\n`);
}

function closeSetup(): void {
  code = null;
  rmSync(join(CFG.data, "setup-code.txt"), { force: true });
}

// ------------------------------------------------------------------ sessions

/** The session token in the request's cookie, or null. */
export function tokenOf(h: Headers): string | null {
  for (const part of (h.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim() || null;
  }
  return null;
}

/** Set-Cookie for a session token, or one that clears it (null). Secure when the page came over https. */
export const cookie = (token: string | null, secure: boolean) =>
  `${COOKIE}=${token ?? ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token === null ? 0 : MAX_AGE}${secure ? "; Secure" : ""}`;

/** The person a session token belongs to, or null when it is unknown, expired or their password was turned off.
 * renew: the session moved forward, so the cookie should be sent again. */
export function sessionOf(con: Database, token: string | null): { person: Person; renew: boolean } | null {
  if (!token) return null;
  const h = sha(token), ts = now();
  const s = con.query("SELECT person_id, seen, created FROM sessions WHERE hash=?").get(h) as { person_id: number; seen: number; created: number } | null;
  if (!s) return null;
  const p = personById(con, s.person_id);
  if (ts - s.seen > MAX_AGE || ts - s.created > MAX_LIFE || !p?.pw_hash) {
    con.query("DELETE FROM sessions WHERE hash=?").run(h);
    return null;
  }
  const renew = ts - s.seen > RENEW;
  if (renew) {
    con.query("UPDATE sessions SET seen=? WHERE hash=?").run(ts, h);
    con.query("UPDATE people SET last_seen=? WHERE id=?").run(ts, p.id);
  }
  return { person: p, renew };
}

/** Start a session for someone (and drop everyone's expired ones). signIn() applies --admins as a proxy sign-in would. */
function newSession(con: Database, p: Person): string {
  const token = randomBytes(32).toString("base64url"), ts = now();
  signIn(con, p.login, "", null, "local");
  con.query("DELETE FROM sessions WHERE seen < ? OR created < ?").run(ts - MAX_AGE, ts - MAX_LIFE);
  con.query("INSERT INTO sessions(hash, person_id, created, seen) VALUES (?, ?, ?, ?)").run(sha(token), p.id, ts, ts);
  return token;
}

// ------------------------------------------------------------------ arguments

/** A new password: 8 to 200 characters. */
function passwordArg(v: unknown): string | Reply {
  const n = typeof v === "string" ? Array.from(v).length : 0;
  if (n < 8) return err(400, "Password must be at least 8 characters");
  if (n > 200) return err(400, "Password can be at most 200 characters");
  return v as string;
}

/** A username: trimmed, 1 to 80 characters, no comma (the server refuses one in a proxy's header too) or control
 * characters. */
function loginArg(v: unknown): string | Reply {
  if (typeof v !== "string") return err(400, "Username must be text");
  const s = strip(v);
  if (!s) return err(400, "Username can't be blank");
  if (Array.from(s).length > 80) return err(400, "Username can be at most 80 characters");
  if (s.includes(",")) return err(400, "Username can't have a comma");
  if (/\p{Cc}/u.test(s)) return err(400, "Username can't have control characters");
  return s;
}

/** A stand-in hash to check an unknown name against, so it takes as long as a wrong password. */
let dummy: Promise<string> | null = null;

// ------------------------------------------------------------------ endpoints

/** via: how the request signed in; "token" is an access token on /ext/ (#707). */
export interface AuthCtx { ip: string; token: string | null; me: Person | null; via: "local" | "proxy" | "token" | null; secure: boolean }
export interface AuthOut { reply: Reply; cookie?: string }

/** /api/auth/* and the people endpoints that hash a password (POST /api/people, /api/people/<id>/password); null for
 * any other path. p is the path after /api. */
export async function routeAuth(method: string, p: string[], b: Dict, c: AuthCtx): Promise<AuthOut | null> {
  const is = (...want: string[]) => p.length === want.length && want.every((w, i) => want[i] === "*" || p[i] === w);
  const ipKey: [string, number] = [`ip:${c.ip}`, PER_IP];
  if (p[0] === "auth") {
    if (method !== "POST") return { reply: err(405, "Method not allowed") };
    if (is("auth", "login")) return login(b, c, ipKey);
    if (is("auth", "logout")) {
      if (c.token) tx(con => con.query("DELETE FROM sessions WHERE hash=?").run(sha(c.token!)));
      return { reply: [{ ok: true }, 200], cookie: cookie(null, c.secure) };
    }
    if (is("auth", "setup")) return setup(b, c, ipKey);
    if (is("auth", "password")) return { reply: await changePassword(b, c, ipKey) };
    return { reply: err(404, "Unknown endpoint") };
  }
  if (!c.me) return null;
  const me = c.me;
  if (is("people") && method === "POST") {
    const login = loginArg(b.login);
    if (typeof login !== "string") return { reply: login };
    // Permission before hashing, so nobody can make the server hash for them.
    const denied = tx(con => addDenied(con, me, login));
    if (denied) return { reply: denied };
    // Without a password the account can't sign in until a temporary one is set (PUT …/password, #721); a token may
    // add people only so, never choosing a password (epic #706, decision 5).
    if (b.password === undefined || b.password === null) return { reply: tx(con => addPerson(con, me, b, login, null)) };
    if (c.via === "token") return { reply: err(403, REFUSED) };
    const pw = passwordArg(b.password);
    if (typeof pw !== "string") return { reply: pw };
    const hash = await hashPw(pw);
    return { reply: tx(con => addPerson(con, me, b, login, hash)) };
  }
  if (is("people", "*", "password") && (method === "PUT" || method === "DELETE")) {
    const id = Number(p[1]);
    if (method === "DELETE") return { reply: tx(con => setPassword(con, me, id, null)) };
    // Permission before hashing, so nobody can make the server hash for them.
    const denied = tx(con => passwordDenied(con, me, id));
    if (denied) return { reply: denied };
    const pw = passwordArg(b.password);
    if (typeof pw !== "string") return { reply: pw };
    const hash = await hashPw(pw);
    const [reply, login] = tx(con => [setPassword(con, me, id, hash), personById(con, id)?.login] as const);
    if (reply[1] === 200) {
      // Whoever set it vouched for them: the wait after too many wrong passwords for their name ends (#688). The
      // address's count stays: several people may share it.
      if (login) clearFails(`login:${lower(login)}`);
      log(`${me.login} set a temporary password for person ${id}`);
    }
    return { reply };
  }
  return null;
}

async function login(b: Dict, c: AuthCtx, ipKey: [string, number]): Promise<AuthOut> {
  const name = typeof b.login === "string" ? strip(b.login) : "", pw = typeof b.password === "string" ? b.password : "";
  if (!name || !pw) return { reply: err(400, "Enter your username and password") };
  const keys: [string, number][] = [ipKey, ...(recentOk(name, c.ip) ? [] : [[`login:${lower(name)}`, PER_LOGIN] as [string, number]])];
  if (limited(keys)) return { reply: err(429, TOO_MANY) };
  // Counted before the check, so many tries at once can't all slip in under the limit; taken back on success.
  noteFail(keys);
  const p = tx(con => con.query("SELECT * FROM people WHERE login=?").get(name) as Person | null);
  dummy ??= hashPw(randomBytes(16).toString("hex"));
  const ok = await verifyPw(pw, p?.pw_hash ?? await dummy);
  if (!p?.pw_hash || !ok) {
    // The typed name stays out of the log: people type their password into it.
    log(`wrong sign-in from ${c.ip}`);
    return { reply: err(401, "Wrong username or password") };
  }
  forgive([ipKey]);
  if (keys[1]) clearFails(keys[1][0]);
  okFrom.set(lower(name) + "\n" + c.ip, now());
  if (okFrom.size > 10000) for (const [k, t] of okFrom) if (now() - t >= RECENT) okFrom.delete(k);
  const token = tx(con => newSession(con, p));
  return { reply: [{ user: display(p), must_change: p.pw_temp === 1 }, 200], cookie: cookie(token, c.secure) };
}

async function setup(b: Dict, c: AuthCtx, ipKey: [string, number]): Promise<AuthOut> {
  if (limited([ipKey])) return { reply: err(429, TOO_MANY) };
  if (!tx(setupOpen)) return { reply: err(409, "Setup is done: sign in instead") };
  const got = (typeof b.code === "string" ? b.code : "").replace(/[\s-]/g, "").toUpperCase();
  if (code === null || got.length !== code.length || !timingSafeEqual(Buffer.from(got), Buffer.from(code))) {
    noteFail([ipKey]);
    log(`wrong setup code from ${c.ip}`);
    return { reply: err(403, "Wrong setup code") };
  }
  const login = loginArg(b.login);
  if (typeof login !== "string") return { reply: login };
  const name = typeof b.name === "string" ? strip(b.name).slice(0, 80) : "";
  const pw = passwordArg(b.password);
  if (typeof pw !== "string") return { reply: pw };
  const hash = await hashPw(pw);
  const made = tx(con => {
    // Another tab may have finished setup while this one hashed.
    if (!setupOpen(con)) return null;
    const p = signIn(con, login);
    con.query("UPDATE people SET role='admin', name=CASE WHEN ?='' THEN name ELSE ? END, pw_hash=?, pw_temp=0, rev=rev+1 WHERE id=?")
      .run(name, name, hash, p.id);
    const admin = personById(con, p.id)!;
    audit(con, admin, "setup", display(admin), "", "First admin, by the setup code");
    return { token: newSession(con, admin), user: display(admin) };
  });
  if (!made) return { reply: err(409, "Setup is done: sign in instead") };
  closeSetup();
  log(`first admin ${login} made with the setup code`);
  return { reply: [{ user: made.user }, 201], cookie: cookie(made.token, c.secure) };
}

async function changePassword(b: Dict, c: AuthCtx, ipKey: [string, number]): Promise<Reply> {
  const me = c.me;
  if (c.via !== "local" || !me?.pw_hash || !c.token) return err(400, "Sign in with a password to change it");
  const keys: [string, number][] = [ipKey, [`login:${lower(me.login)}`, PER_LOGIN]];
  if (limited(keys)) return err(429, TOO_MANY);
  const pw = passwordArg(b.password);
  if (typeof pw !== "string") return pw;
  // A temporary password was typed to sign in moments ago; asking for it again adds nothing.
  if (me.pw_temp !== 1) {
    const cur = typeof b.current === "string" ? b.current : "";
    noteFail(keys);
    if (!await verifyPw(cur, me.pw_hash)) return err(401, "Your current password is wrong");
    forgive(keys);
  }
  if (await verifyPw(pw, me.pw_hash)) return err(400, "Pick a password other than your current one");
  const hash = await hashPw(pw);
  // Other sessions end, in case the old password was known to someone else; this one stays.
  tx(con => {
    con.query("UPDATE people SET pw_hash=?, pw_temp=0 WHERE id=?").run(hash, me.id);
    con.query("DELETE FROM sessions WHERE person_id=? AND hash!=?").run(me.id, sha(c.token!));
  });
  return [{ ok: true }, 200];
}

