// Settings shared by every module (CFG and constants) and the command line, which keeps the long-standing
// flags, PLANNER_* defaults, abbreviations and error wording.
import { join } from "node:path";
import { isTimeZone } from "../shared/dates";
import { toInt, repr, strip } from "./compat";

export const VERSION = "1.0.0";
export const MAX_BODY = 25 * 1024 * 1024;
export const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];
export const CFG = {
  data: "",
  coalesce: 120,
  allowed: new Set<string>(),
  any_host: false,
  backups: 14,
  /** Most bytes of item files (#417) across the whole server. */
  files_max: 1024 * 1024 * 1024,
  csp: "",
  integrations: false,
  admin_token: "",
  admin_from: "",
  pull_timeout: 120,
  sync_gap: 30,
  /** --trust-user-header: the sign-in proxy's header names each request's user; "" takes the page's X-User. */
  user_header: "",
  /** --sign-out-url: where the page's Sign out goes (the sign-in proxy's sign-out address); "" hides it. */
  sign_out: "",
  /** --name-header: the sign-in proxy's header with the person's display name; "" leaves names alone. */
  name_header: "",
  /** --groups-header: the sign-in proxy's header with the person's groups (#212); "" turns teams from groups off. With
   * --demo-users it is X-Demo-Groups, and a request without it gets the sample person's groups. */
  groups_header: "",
  /** --users: lower-cased sign-in name -> display name. */
  users: new Map<string, string>(),
  /** --demo-users: user_header is the page's X-Demo-User, and only the sample people's ids are accepted. */
  demo: false,
  /** --admins: lower-cased sign-in ids that are always admins of people and teams. */
  admins: new Set<string>(),
  /** --timezone: the IANA zone whose date is "today" for everyone. */
  timezone: "UTC",
  /** --modules-off: module ids (server/modules.ts) locked off; Settings can't turn them on. */
  modules_off: new Set<string>(),
  /** --local-accounts (#395): people sign in with a username and password kept by Chains. */
  local: false,
  /** --trusted-proxies: addresses whose user header is believed; empty believes any (the header-only setup). */
  proxies: new Set<string>(),
};

/** Is anyone signed in: behind a sign-in proxy, demo sign-in or built-in accounts. */
export const signinOn = () => !!CFG.user_header || CFG.local;

interface Args {
  host: string;
  port: number;
  data: string;
  coalesce: number;
  backups: number;
  files_max_mb: number;
  allowed_hosts: string;
  open: boolean;
  integrations: boolean;
  integrations_admin_token: string;
  integrations_admin_token_file: string;
  integrations_pull_timeout: number;
  integrations_sync_gap: number;
  trust_user_header: string;
  sign_out_url: string;
  name_header: string;
  groups_header: string;
  users: string;
  demo_users: boolean;
  admins: string;
  timezone: string;
  modules_off: string;
  local_accounts: boolean;
  trusted_proxies: string;
}

interface Opt { flag: string; key: keyof Args | "help"; kind: "str" | "int" | "bool" | "help"; def: string | boolean; help?: string }

const env = (k: string, d: string) => process.env[k] ?? d;

function options(root: string): Opt[] {
  return [
    { flag: "--help", key: "help", kind: "help", def: false },
    { flag: "--host", key: "host", kind: "str", def: env("PLANNER_HOST", "127.0.0.1"),
      help: "Address to listen on. 127.0.0.1 keeps it to this machine; 0.0.0.0 opens it to the network." },
    { flag: "--port", key: "port", kind: "int", def: env("PLANNER_PORT", "8080") },
    { flag: "--data", key: "data", kind: "str", def: env("PLANNER_DATA", join(root, "data")), help: "Folder for planner.db" },
    { flag: "--coalesce", key: "coalesce", kind: "int", def: env("PLANNER_COALESCE_SECONDS", "120"),
      help: "Seconds within which one person's autosaves merge into one version" },
    { flag: "--backups", key: "backups", kind: "int", def: env("PLANNER_BACKUPS", "14"),
      help: "Daily copies of planner.db to keep in <data>/backups (0 turns backups off)" },
    { flag: "--files-max-mb", key: "files_max_mb", kind: "int", def: env("PLANNER_FILES_MAX_MB", "1024"),
      help: "Most megabytes of item attachments the whole server keeps (0 turns uploads off)" },
    { flag: "--allowed-hosts", key: "allowed_hosts", kind: "str", def: env("PLANNER_ALLOWED_HOSTS", ""),
      help: "Comma list of extra host names the server answers to (e.g. behind a proxy); * allows any" },
    { flag: "--open", key: "open", kind: "bool", def: false, help: "Open the app in the default browser once it is running" },
    { flag: "--integrations", key: "integrations", kind: "bool", def: process.env.PLANNER_INTEGRATIONS === "1",
      help: "Allow live links to Jira and other trackers. Off by default: without it the server makes no outside calls" },
    { flag: "--integrations-admin-token", key: "integrations_admin_token", kind: "str", def: env("PLANNER_INTEGRATIONS_ADMIN_TOKEN", ""),
      help: "Required with --integrations: changing integration settings (and turning on writing) needs this token. "
        + "Prefer PLANNER_INTEGRATIONS_ADMIN_TOKEN or --integrations-admin-token-file: a flag shows in the process list" },
    { flag: "--integrations-admin-token-file", key: "integrations_admin_token_file", kind: "str",
      def: env("PLANNER_INTEGRATIONS_ADMIN_TOKEN_FILE", ""),
      help: "Read the admin token from this file (keep it readable only by the account running the server)" },
    { flag: "--integrations-pull-timeout", key: "integrations_pull_timeout", kind: "int",
      def: env("PLANNER_INTEGRATIONS_PULL_TIMEOUT", "120"), help: "Seconds one sync may take in total before the server gives up on it" },
    { flag: "--integrations-sync-gap", key: "integrations_sync_gap", kind: "int", def: env("PLANNER_INTEGRATIONS_SYNC_GAP", "30"),
      help: "Seconds between two manual syncs of the same issues" },
    { flag: "--timezone", key: "timezone", kind: "str", def: env("PLANNER_TZ", ""),
      help: "Time zone that decides what today is for everyone, an IANA name such as America/New_York "
        + "(default: this machine's)" },
    { flag: "--trust-user-header", key: "trust_user_header", kind: "str", def: env("PLANNER_USER_HEADER", ""),
      help: "Take each person's name from this header, set by a sign-in proxy (e.g. Remote-User), instead of the "
        + "name typed in the page; requests without it get 401. Only safe when nothing but that proxy can reach "
        + "the server, and the proxy replaces any copy of the header a browser sends" },
    { flag: "--sign-out-url", key: "sign_out_url", kind: "str", def: env("PLANNER_SIGN_OUT_URL", ""),
      help: "With --trust-user-header: the sign-in proxy's sign-out address, e.g. /oauth2/sign_out. The menu under "
        + "your name then has Sign out, which goes there" },
    { flag: "--groups-header", key: "groups_header", kind: "str", def: env("PLANNER_GROUPS_HEADER", ""),
      help: "With --trust-user-header: take each person's groups from this header, set by the same proxy "
        + "(e.g. X-Forwarded-Groups), so an admin can map a group to a team in People & teams. The proxy must "
        + "replace any copy a browser sends" },
    { flag: "--name-header", key: "name_header", kind: "str", def: env("PLANNER_NAME_HEADER", ""),
      help: "With --trust-user-header: take each person's display name from this header, set by the same proxy "
        + "(e.g. X-Forwarded-Name), on every sign-in, unless someone set their name in People & teams" },
    { flag: "--users", key: "users", kind: "str", def: env("PLANNER_USERS", ""),
      help: "With --trust-user-header: a JSON file of sign-in names to display names, "
        + "{\"alex@agency.mil\": \"Alex Kim\"}; anyone not in it is shown by their sign-in name" },
    { flag: "--admins", key: "admins", kind: "str", def: env("PLANNER_ADMINS", ""),
      help: "With --trust-user-header: comma list of sign-in ids that are admins of people and teams, "
        + "e.g. alice@agency.mil,bob@agency.mil, so a new server can be set up" },
    { flag: "--demo-users", key: "demo_users", kind: "bool", def: process.env.PLANNER_DEMO_USERS === "1",
      help: "For review and tests only: act as if a sign-in proxy were in front, and let the page switch between "
        + "sample people. Anyone can act as anyone, so never use it with real data or with --trust-user-header" },
    { flag: "--modules-off", key: "modules_off", kind: "str", def: env("PLANNER_MODULES_OFF", ""),
      help: "Comma list of modules to lock off, e.g. calendar: they are hidden for everyone and an admin can't turn "
        + "them on in Settings. Their data is kept" },
    { flag: "--local-accounts", key: "local_accounts", kind: "bool", def: process.env.PLANNER_LOCAL_ACCOUNTS === "1",
      help: "Let people sign in with a username and password kept by Chains. Works alone or beside --trust-user-header "
        + "(then --trusted-proxies is needed too). On a new server, the first admin is made with a setup code it prints" },
    { flag: "--trusted-proxies", key: "trusted_proxies", kind: "str", def: env("PLANNER_TRUSTED_PROXIES", ""),
      help: "Comma list of addresses of the sign-in proxy, e.g. 127.0.0.1: its user header is believed only from them. "
        + "Required with both --local-accounts and --trust-user-header" },
  ];
}

const PROG = "relyk-chains";

function usage(opts: Opt[]): string {
  const parts = ["[-h]", ...opts.filter(o => o.kind !== "help").map(o => (o.kind === "bool" ? `[${o.flag}]` : `[${o.flag} ${o.key.toUpperCase()}]`))];
  return `usage: ${PROG} ${parts.join(" ")}`;
}

/** Exit like argparse's error(): usage and the message on stderr, status 2. */
function fail(opts: Opt[], msg: string): never {
  process.stderr.write(`${usage(opts)}\n${PROG}: error: ${msg}\n`);
  process.exit(2);
}

function intArg(opts: Opt[], o: Opt, v: string): number {
  try {
    return toInt(v);
  } catch {
    fail(opts, `argument ${o.flag}: invalid int value: ${repr(v)}`);
  }
}

/** argparse over argv: --flag value, --flag=value, unique prefixes, the last value of a repeated flag. */
export function parseArgs(argv: string[], root: string): Args {
  const opts = options(root);
  const args: Partial<Args> = {}, out: Partial<Record<keyof Args | "help", string | number | boolean>> = args;
  for (const o of opts) {
    if (o.kind === "help") continue;
    // argparse converts a string default with the option's type when the option isn't given; a bad env value
    // fails then, just as int(os.environ[...]) failed while the parser was built.
    if (o.kind === "int") {
      try {
        out[o.key] = toInt(o.def);
      } catch {
        process.stderr.write(`ValueError: invalid literal for int() with base 10: ${repr(o.def)}\n`);
        process.exit(1);
      }
    } else out[o.key] = o.def;
  }
  const extra: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-h") { printHelp(opts); process.exit(0); }
    if (!a.startsWith("--") || a === "--") { extra.push(a); continue; }
    const eqAt = a.indexOf("=");
    const name = eqAt >= 0 ? a.slice(0, eqAt) : a;
    const exact = opts.find(o => o.flag === name);
    const hits = exact ? [exact] : opts.filter(o => o.flag.startsWith(name));
    if (hits.length > 1) {
      fail(opts, `ambiguous option: ${name} could match ${hits.map(o => o.flag).join(", ")}`);
    }
    const o = hits[0];
    if (!o) { extra.push(a); continue; }
    if (o.kind === "help") { printHelp(opts); process.exit(0); }
    const key = o.key as keyof Args;
    if (o.kind === "bool") {
      if (eqAt >= 0) fail(opts, `argument ${o.flag}: ignored explicit argument ${repr(a.slice(eqAt + 1))}`);
      out[key] = true;
      continue;
    }
    let v: string;
    if (eqAt >= 0) v = a.slice(eqAt + 1);
    else {
      const next = argv[i + 1];
      if (next === undefined || (next.startsWith("-") && !/^-\d+$|^-\d*\.\d+$/.test(next))) {
        fail(opts, `argument ${o.flag}: expected one argument`);
      }
      v = next;
      i++;
    }
    out[key] = o.kind === "int" ? intArg(opts, o, v) : v;
  }
  if (extra.length) fail(opts, `unrecognized arguments: ${extra.join(" ")}`);
  const tz = strip(String(out.timezone));
  if (tz && !isTimeZone(tz)) {
    fail(opts, `argument --timezone: unknown time zone ${repr(tz)} (use an IANA name such as America/New_York, or UTC)`);
  }
  // The canonical name (utc → UTC, US/Eastern stays itself); with none, this machine's zone.
  out.timezone = new Intl.DateTimeFormat("en-US", { timeZone: tz || undefined }).resolvedOptions().timeZone;
  return args as Args;
}

function printHelp(opts: Opt[]): void {
  const lines = [usage(opts), "", "Relyk Chains: offline dependency planner", "", "options:", "  -h, --help            show this help message and exit"];
  for (const o of opts.filter(o => o.kind !== "help")) {
    const left = o.kind === "bool" ? `  ${o.flag}` : `  ${o.flag} ${o.key.toUpperCase()}`;
    lines.push(o.help ? (left.length < 24 ? left.padEnd(24) + o.help : left + "\n" + " ".repeat(24) + o.help) : left);
  }
  process.stdout.write(lines.join("\n") + "\n");
}
