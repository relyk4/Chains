// planner.db (schema, upgrades, one connection) and the owner-only secrets file that holds tracker tokens.
import { Database } from "bun:sqlite";
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { join } from "node:path";
import { CFG } from "./config";
import { CHANGES_SCHEMA } from "./changes";
import { HOLIDAYS_SCHEMA } from "./holidays";
import { FEED_SCHEMA, hashOldTokens } from "./feed";
import { OOO_SCHEMA } from "./ooo";
import { TIMEOFF_SCHEMA } from "./timeoff";
import { PEOPLE_SCHEMA } from "./people";
import { PRIVS_SCHEMA } from "./privs";
import { SETTINGS_SCHEMA } from "./bank";
import { SPRINTS_SCHEMA } from "./sprints";
import { OBJECTIVES_SCHEMA } from "./objectives";
import { PIS_SCHEMA } from "./pis";
import { loadPokerArchive, POKER_SCHEMA } from "./poker";
import { RETRO_SCHEMA } from "./retro";
import { REPORTS_SCHEMA } from "./reports";
import { STANDUP_SCHEMA } from "./standup";
import { PULSE_SCHEMA } from "./pulse";
import { IDEAS_SCHEMA } from "./ideas";
import { DASHBOARD_SCHEMA } from "./dashboard";
import { CAL_SCHEMA } from "./calimport";
import { COMMENTS_SCHEMA } from "./comments";
import { SESSIONS_SCHEMA } from "./accounts";
import { INBOX_SCHEMA } from "./inbox";
import { initNews } from "./news";
import { FILES_SCHEMA } from "./attachments";
import { TOKENS_SCHEMA } from "./tokens";
import { dumps, truthy, type Dict } from "./compat";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS plans(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, created REAL, updated REAL,
  updated_by TEXT, rev INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS versions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  rev INTEGER, ts REAL, user TEXT, note TEXT, nchanges INTEGER DEFAULT 0,
  data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_versions_plan ON versions(plan_id, id);
CREATE TABLE IF NOT EXISTS changes(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  rev INTEGER, ts REAL, user TEXT, item_id TEXT, item_type TEXT,
  item_name TEXT, field TEXT, old TEXT, new TEXT);
CREATE INDEX IF NOT EXISTS ix_changes_plan ON changes(plan_id, id);
CREATE INDEX IF NOT EXISTS ix_changes_item ON changes(plan_id, item_id, id);
-- The admin audit log (#420): server-wide settings, integrations, roles, teams and plan access; capped (audit.ts).
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, person_id INTEGER, who TEXT NOT NULL, action TEXT NOT NULL,
  target TEXT NOT NULL, plan_id TEXT, before TEXT NOT NULL DEFAULT '', after TEXT NOT NULL DEFAULT '');
`;

const INT_SCHEMA = `
CREATE TABLE IF NOT EXISTS integrations(
  id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, can_write INTEGER NOT NULL DEFAULT 0,
  can_create INTEGER NOT NULL DEFAULT 0, interval INTEGER NOT NULL DEFAULT 0, cfg TEXT NOT NULL DEFAULT '{}',
  token TEXT NOT NULL DEFAULT '', updated REAL, updated_by TEXT, tested TEXT);
-- The Jira board each team's sprints come from (#201) and its last sync: the result as JSON, or the error.
CREATE TABLE IF NOT EXISTS jira_boards(
  team_id INTEGER PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE, board_id TEXT NOT NULL, ts REAL, result TEXT,
  error TEXT, error_ts REAL);
-- The GitLab group (optionally " cadence:N") each team's sprints come from as iterations (#539), and its last sync.
CREATE TABLE IF NOT EXISTS gitlab_iterations(
  team_id INTEGER PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE, scope TEXT NOT NULL, ts REAL, result TEXT,
  error TEXT, error_ts REAL);
CREATE TABLE IF NOT EXISTS int_pulls(
  int_id TEXT NOT NULL, scope TEXT NOT NULL, ts REAL, records TEXT, error TEXT, error_ts REAL,
  PRIMARY KEY(int_id, scope));
CREATE TABLE IF NOT EXISTS int_follow(
  int_id TEXT NOT NULL, scope TEXT NOT NULL, first_ts REAL NOT NULL, PRIMARY KEY(int_id, scope));
`;

// Integration tokens live here, not in planner.db, so copies of the database (backups, a file sent for support)
// never carry them. {"tokens": {kind: token}, "admin": sha256 of a grandfathered short admin token,
// "calendars": {person id: their secret calendar address (#358)}}.
const SECRETS_FILE = "secrets.json";
export let SECRETS: { tokens: Record<string, string>; admin?: string; calendars?: Record<string, string> } = { tokens: {} };

// One connection for the process. bun:sqlite calls are synchronous on the one JS thread, so each request's
// statements run without interleaving, so a request never sees another's half-written state.
let con: Database | null = null;

export function db(): Database {
  if (!con) {
    con = new Database(join(CFG.data, "planner.db"), { create: true });
    con.run("PRAGMA busy_timeout=30000");
    con.run("PRAGMA foreign_keys=ON");
  }
  return con;
}

/** Close the connection, so the next db() opens CFG.data's database afresh. For tests: each test file has its own data
 * folder and deletes it afterwards, but they share this module, and macOS's SQLite refuses a database whose folder was
 * deleted while it was open ("disk I/O error", #575). */
export function closeDb(): void {
  con?.close();
  con = null;
}

/** Run fn in one transaction: committed when it returns, rolled back when it throws. BEGIN
 * IMMEDIATE takes the database's write lock before the first read, so a rev read inside is still current when the
 * update lands, even with another server process on the same data folder. */
export function tx<T>(fn: (c: Database) => T): T {
  const c = db();
  return c.transaction(() => fn(c)).immediate();
}

/** Owner-only. The umask covers new files; this fixes ones made before it was set, and by older versions. */
export function privateFile(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

/** Write the secrets file atomically, mode 600, then make it current. */
export function secretsSave(next: typeof SECRETS): void {
  const path = join(CFG.data, SECRETS_FILE);
  const tmp = path + ".part";
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeSync(fd, dumps(next));
  } finally {
    closeSync(fd);
  }
  privateFile(tmp); // the mode above only applies when the file is new
  renameSync(tmp, path);
  SECRETS = next;
}

export const secretToken = (kind: string) => SECRETS.tokens[kind] ?? "";

export function setSecretToken(kind: string, tok: string): void {
  if (tok !== secretToken(kind)) {
    const toks: Record<string, string> = {};
    for (const [k, v] of Object.entries(SECRETS.tokens)) if (k !== kind) toks[k] = v;
    if (tok) toks[kind] = tok;
    secretsSave({ ...SECRETS, tokens: toks });
  }
}

/** Someone's secret calendar address (#358), "" for none. */
export const secretCalendar = (person: number) => SECRETS.calendars?.[String(person)] ?? "";

export function setSecretCalendar(person: number, url: string): void {
  if (url === secretCalendar(person)) return;
  const cals = { ...SECRETS.calendars };
  if (url) cals[String(person)] = url;
  else delete cals[String(person)];
  secretsSave({ ...SECRETS, calendars: cals });
}

/** Create or upgrade planner.db and load the secrets file. Returns true for an install that used integrations
 * before tokens moved out of the database (its admin token may predate the 16-character minimum). */
export function initDb(): boolean {
  mkdirSync(CFG.data, { recursive: true });
  const path = join(CFG.data, SECRETS_FILE);
  let fresh: boolean;
  let raw: string | null = null;
  try {
    raw = readFileSync(path, "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  if (raw !== null) {
    const s = JSON.parse(raw) as Dict;
    const toks: Record<string, string> = {};
    const t = s.tokens;
    if (t && typeof t === "object") {
      for (const [k, v] of Object.entries(t)) if (typeof v === "string" && v) toks[k] = v;
    }
    const cals: Record<string, string> = {};
    if (s.calendars && typeof s.calendars === "object") {
      for (const [k, v] of Object.entries(s.calendars)) if (typeof v === "string" && v) cals[k] = v;
    }
    SECRETS = { tokens: toks, admin: truthy(s.admin) ? (s.admin as string) : "", calendars: cals };
    fresh = false;
  } else {
    SECRETS = { tokens: {} };
    fresh = true;
  }
  const c = db();
  let old: Record<string, string> = {};
  let used = false;
  c.run("PRAGMA journal_mode=WAL");
  // Columns are only ever added (AGENTS.md rule 3), so a data folder from any earlier version opens.
  const addColumn = (con: Database, table: string, col: string, type: string) => {
    const cols = con.query(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some(x => x.name === col)) con.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  c.transaction(() => {
    c.run(SCHEMA);
    c.run(INT_SCHEMA);
    c.run(PEOPLE_SCHEMA);
    c.run(PRIVS_SCHEMA);
    c.run(CHANGES_SCHEMA);
    c.run(OOO_SCHEMA);
    c.run(HOLIDAYS_SCHEMA);
    c.run(TIMEOFF_SCHEMA);
    c.run(SPRINTS_SCHEMA);
    c.run(PIS_SCHEMA);
    c.run(OBJECTIVES_SCHEMA);
    c.run(SETTINGS_SCHEMA);
    c.run(FEED_SCHEMA);
    c.run(POKER_SCHEMA);
    c.run(RETRO_SCHEMA);
    c.run(REPORTS_SCHEMA);
    c.run(STANDUP_SCHEMA);
    c.run(PULSE_SCHEMA);
    c.run(IDEAS_SCHEMA);
    c.run(DASHBOARD_SCHEMA);
    c.run(CAL_SCHEMA);
    c.run(COMMENTS_SCHEMA);
    c.run(SESSIONS_SCHEMA);
    c.run(INBOX_SCHEMA);
    c.run(FILES_SCHEMA);
    c.run(TOKENS_SCHEMA);
    hashOldTokens(c);
    // When a version row was first made, so autosave merging can't slide forever.
    addColumn(c, "versions", "created", "REAL");
    addColumn(c, "int_pulls", "warnings", "TEXT"); // what a pull skipped (#360)
    // A plan's optional team (#102): a column, not a plan field, so restoring an old version keeps the plan's team.
    addColumn(c, "plans", "team_id", "INTEGER REFERENCES teams(id) ON DELETE SET NULL");
    // Per-plan access (#375): NULL is open, as every plan was before; else the grant list. Who made the plan, when known.
    addColumn(c, "plans", "access", "TEXT");
    // Field locks (#421): the item field groups only a plan's managers may change; NULL is none.
    addColumn(c, "plans", "locks", "TEXT");
    addColumn(c, "plans", "creator_id", "INTEGER REFERENCES people(id) ON DELETE SET NULL");
    // A scenario (#409) is a plan of its own forked from another: which, and that plan's rev when it was forked.
    addColumn(c, "plans", "scenario_of", "TEXT REFERENCES plans(id) ON DELETE CASCADE");
    addColumn(c, "plans", "scenario_rev", "INTEGER");
    // Each shared record's revision (#135): a stale update gets 409.
    addColumn(c, "people", "rev", "INTEGER NOT NULL DEFAULT 1");
    addColumn(c, "teams", "rev", "INTEGER NOT NULL DEFAULT 1");
    // The name the sign-in proxy last sent (#153), kept apart from `name`, which only People & teams sets.
    addColumn(c, "people", "proxy_name", "TEXT NOT NULL DEFAULT ''");
    // The full SP an accepted or edited flag was counted from (#106).
    addColumn(c, "capacity", "base_sp", "REAL");
    // The cadence slot a repeating sprint was made for (#203); null on a sprint added by hand or edited since.
    addColumn(c, "sprints", "cadence_start", "TEXT");
    addColumn(c, "teams", "obj_level", "TEXT"); // the team's objectives level (#370); NULL is a PI
    // An objective's key results (#407), JSON [{name, target, current}].
    for (const t of ["pi_objectives", "period_objectives"]) addColumn(c, t, "key_results", "TEXT NOT NULL DEFAULT '[]'");
    // The PI a sprint belongs to (#227); null: none.
    addColumn(c, "sprints", "pi_id", "INTEGER REFERENCES pis(id) ON DELETE SET NULL");
    // A sprint's optional label (#359), shown after its name: "Sprint 4 · Payments". A cadence change keeps it.
    addColumn(c, "sprints", "label", "TEXT");
    // A sprint's optional goal (#381), one sentence shown with it; kept like the label.
    addColumn(c, "sprints", "goal", "TEXT");
    // Starting and closing sprints by hand (#745): when and by whom, and the end a sprint closed early was planned to
    // have. closed_by is null when nobody pressed Close (a tracker, or its dates before the team switched). A team's
    // sprint_mode: 'hand', or null for by dates.
    for (const [k, t] of [["started", "REAL"], ["started_by", "INTEGER"], ["closed", "REAL"], ["closed_by", "INTEGER"], ["planned_end", "TEXT"]] as const) addColumn(c, "sprints", k, t);
    addColumn(c, "teams", "sprint_mode", "TEXT");
    // When a finished retro was archived (#359); null: listed under Finished.
    addColumn(c, "retros", "archived", "REAL");
    // A person's default capacity in percent (#204); null is 100.
    addColumn(c, "people", "capacity_pct", "INTEGER");
    // Floating holidays (#149): an OOO entry's type, and a person's own allowance (null: everyone's).
    addColumn(c, "ooo", "kind", "TEXT NOT NULL DEFAULT 'ooo'");
    addColumn(c, "people", "floating_allowance", "INTEGER");
    // Time off types per day (#207): each working day's type and OOO times, as JSON; null on an entry saved before.
    addColumn(c, "ooo", "days", "TEXT");
    // Half days an entry has had (#255), as JSON ["2026-12-14:am", …], so Undo can put one back after half days are off.
    addColumn(c, "ooo", "halves", "TEXT");
    // Teams from sign-in groups (#212): a team's group, its PM group and whether it follows them; each person's last
    // sign-in and the groups it sent.
    addColumn(c, "teams", "grp", "TEXT");
    addColumn(c, "teams", "pm_grp", "TEXT");
    addColumn(c, "teams", "source", "TEXT NOT NULL DEFAULT 'chains'");
    addColumn(c, "people", "last_seen", "REAL");
    addColumn(c, "people", "groups", "TEXT");
    // Jira sprint sync (#201): the values Jira last sent, so a sync only replaces what nobody changed by hand since.
    addColumn(c, "capacity", "synced_sp", "REAL");
    addColumn(c, "sprints", "synced", "TEXT");
    // Archived status reports (#356): kept, but listed apart from the current ones.
    addColumn(c, "reports", "archived", "INTEGER NOT NULL DEFAULT 0");
    // Calendar sync (#358): where an OOO entry came from ("calendar"; null: typed in) and the event it came from.
    addColumn(c, "ooo", "source", "TEXT");
    addColumn(c, "ooo", "uid", "TEXT");
    // Built-in accounts (#395): a person's password hash and whether it is a temporary one.
    addColumn(c, "people", "pw_hash", "TEXT");
    addColumn(c, "people", "pw_temp", "INTEGER NOT NULL DEFAULT 0");
    // How they first signed in: "proxy" or "local" (null: before this was kept). A proxy person's password is an admin's to set.
    addColumn(c, "people", "signin_via", "TEXT");
    // Who counts toward team capacity (#556): a person's default (1: counted), and a sprint's own say for one person
    // (null: their default). An ended sprint's row keeps the value it had when the default later changes.
    addColumn(c, "people", "cap_counted", "INTEGER NOT NULL DEFAULT 1");
    addColumn(c, "capacity", "counted", "INTEGER");
    // The access token a shared record's change came in with (#708); null: made in the page, or before tokens.
    addColumn(c, "team_changes", "via_token", "TEXT");
    // A kept flag's available SP when it was kept (#587), so a team holiday that lowers it re-raises the flag; null:
    // kept before this, which holds on the OOO day count alone.
    addColumn(c, "capacity_ack", "ack_available_sp", "REAL");
    initNews(c); // reads people.last_seen, added above
    old = {};
    for (const r of c.query("SELECT id,token FROM integrations WHERE token!=''").all() as { id: string; token: string }[]) {
      old[r.id] = r.token;
    }
    used = fresh && c.query("SELECT 1 FROM integrations LIMIT 1").get() != null;
  })();
  loadPokerArchive(c);
  if (Object.keys(old).length) {
    // Move tokens to the secrets file first, so a crash in between loses nothing; a token already there is newer.
    secretsSave({ ...SECRETS, tokens: { ...old, ...SECRETS.tokens } });
    c.transaction(() => c.run("UPDATE integrations SET token=''"))();
    // Rewrite the file so the old token bytes don't linger in free pages or the WAL.
    c.run("VACUUM");
    c.run("PRAGMA wal_checkpoint(TRUNCATE)");
  } else if (fresh) {
    secretsSave(SECRETS);
  }
  for (const suffix of ["", "-wal", "-shm"]) privateFile(join(CFG.data, "planner.db" + suffix));
  privateFile(path);
  return used;
}
