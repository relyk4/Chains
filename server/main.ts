// Relyk Chains: an offline dependency planner. One server, one SQLite file, no internet needed.
//
//     relyk-chains                      # http://127.0.0.1:8080
//     relyk-chains --port 9000 --data /srv/planner-data
//     relyk-chains --host 0.0.0.0       # let other machines on the network in
//     relyk-chains --open               # also open it in the default browser
//     relyk-chains --integrations --integrations-admin-token-file <file>
//                                       # allow live links to Jira, GitHub or GitLab (the only outside calls it makes)
//
// From source: bun run server/main.ts. --help lists every flag; each but --open has a PLANNER_* environment variable
// (config.ts). They and the planner.db file name keep the app's old name on purpose, so existing installs carry on
// working.
import { createHash } from "node:crypto";
import { lookup, lookupService } from "node:dns/promises";
import { readFileSync, statSync } from "node:fs";
import { isIP } from "node:net";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { today } from "../shared/dates";
import { backupLoop, backupSafely } from "./backups";
import { CFG, parseArgs, VERSION } from "./config";
import { db, initDb, SECRETS, secretsSave } from "./db";
import { DEMO_GROUPS_HEADER, DEMO_HEADER, DEMO_PEOPLE, seedDemo } from "./demo";
import { makeHandler, utf8Error } from "./http";
import { MODULES } from "./modules";
import { pollLoop } from "./integrations/sync";
import { calLoop } from "./integrations/calendar";
import { isDict, loads, lower, repr, strip } from "./compat";
import { setupCode } from "./accounts";
import { inlineScriptCsp } from "./security";
import { diskFiles, embeddedFiles } from "./static";

const embedded = globalThis.__RELYK_EMBED;
// ROOT: the folder of the program, so the default data folder sits beside it.
const ROOT = embedded ? dirname(process.execPath) : resolve(import.meta.dir, "..");

/** sys.exit(msg): the message on stderr, status 1. */
function exit(msg: string): never {
  process.stderr.write(msg + "\n");
  process.exit(1);
}

const ERRNO: Record<string, [number, string]> = {
  ENOENT: [2, "No such file or directory"], EACCES: [13, "Permission denied"], EISDIR: [21, "Is a directory"],
  EPERM: [1, "Operation not permitted"], ENOTDIR: [20, "Not a directory"],
};

/** socket.getfqdn(): the name the resolver gives this machine's address, else the plain host name. */
async function getfqdn(name: string): Promise<string> {
  const ask = (async () => {
    try {
      const { address } = await lookup(name);
      return (await lookupService(address, 0)).hostname || name;
    } catch {
      return name;
    }
  })();
  return Promise.race([ask, Bun.sleep(3000).then(() => name)]);
}

function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
  try {
    Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore" });
  } catch {
    // no browser to open: the address is printed above
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const a = parseArgs(argv, ROOT);
  // Everything the server writes (planner.db, its WAL, backups, the secrets file) is for its own account only.
  process.umask(0o077);
  CFG.data = resolve(a.data);
  CFG.coalesce = a.coalesce;
  CFG.timezone = a.timezone;
  const extra = new Set(a.allowed_hosts.split(",").map(h => strip(h).toLowerCase()).filter(h => h));
  CFG.any_host = extra.has("*");
  extra.delete("*");
  const host = hostname();
  CFG.allowed = new Set([...extra, host.toLowerCase(), (await getfqdn(host)).toLowerCase()]);
  CFG.backups = a.backups;
  CFG.files_max = Math.max(0, a.files_max_mb) * 1024 * 1024;
  const files = embedded ? embeddedFiles(embedded) : diskFiles(join(ROOT, "web", "dist"));
  CFG.csp = inlineScriptCsp(files.read("index.html"));
  CFG.integrations = a.integrations;
  CFG.admin_token = strip(a.integrations_admin_token);
  const flag = argv.some(x => x === "--integrations-admin-token" || x.startsWith("--integrations-admin-token="));
  if (a.integrations_admin_token_file) {
    if (CFG.admin_token) exit("Give the admin token one way: --integrations-admin-token-file, or the token itself, not both.");
    const f = a.integrations_admin_token_file;
    let loose = false;
    try {
      const raw = readFileSync(f);
      const bad = utf8Error(raw);
      if (bad) exit(`Can't read the admin token file ${f}: ${bad}`);
      CFG.admin_token = strip(new TextDecoder().decode(raw));
      loose = process.platform !== "win32" && (statSync(f).mode & 0o077) !== 0;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      const [n, why] = ERRNO[code] ?? [0, String(e)];
      exit(`Can't read the admin token file ${f}: [Errno ${n}] ${why}: '${f}'`);
    }
    if (loose) process.stderr.write(`warning: ${f} can be read by other users; chmod 600 it.\n`);
  } else if (flag) {
    process.stderr.write("warning: --integrations-admin-token shows the token to every user of this machine in the process "
      + "list. Use PLANNER_INTEGRATIONS_ADMIN_TOKEN or --integrations-admin-token-file instead.\n");
  }
  CFG.admin_from = a.integrations_admin_token_file ? "file" : flag ? "flag" : CFG.admin_token ? "env" : "";
  CFG.pull_timeout = Math.max(5, a.integrations_pull_timeout);
  CFG.sync_gap = Math.max(0, a.integrations_sync_gap);
  const hdr = strip(a.trust_user_header);
  if (hdr && !/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(hdr)) exit(`--trust-user-header needs a header name, such as Remote-User, not ${repr(hdr)}.`);
  if (lower(hdr) === "x-user") {
    exit("--trust-user-header can't be X-User: the page sends that header itself with whatever name is typed. "
      + "Use the header your sign-in proxy sets, such as Remote-User.");
  }
  if (a.demo_users && hdr) {
    exit("--demo-users can't be used with --trust-user-header: demo sign-in lets anyone act as anyone, "
      + "so it must never sit behind a real sign-in proxy. Turn one of them off.");
  }
  if (a.demo_users && a.users) exit("--users needs --trust-user-header; --demo-users brings its own sample people.");
  CFG.user_header = hdr;
  if (a.demo_users) {
    CFG.demo = true;
    CFG.user_header = DEMO_HEADER;
    CFG.groups_header = DEMO_GROUPS_HEADER;
    for (const p of DEMO_PEOPLE) CFG.users.set(lower(p.id), p.name);
  }
  // Built-in accounts (#395), alone or beside a sign-in proxy whose header is then believed only from its addresses.
  CFG.local = a.local_accounts;
  if (CFG.local && a.demo_users) exit("--local-accounts can't be used with --demo-users: demo sign-in lets anyone act as anyone.");
  const proxies = a.trusted_proxies.split(",").map(x => lower(strip(x))).filter(x => x);
  const notIp = proxies.find(x => !isIP(x));
  if (notIp !== undefined) exit(`--trusted-proxies needs IP addresses, such as 127.0.0.1, not ${repr(notIp)}.`);
  if (proxies.length && !hdr) exit("--trusted-proxies says where the sign-in proxy's header may come from, so it needs --trust-user-header too.");
  if (CFG.local && hdr && !proxies.length) {
    exit("With both --local-accounts and --trust-user-header, give --trusted-proxies (the sign-in proxy's addresses, "
      + "e.g. 127.0.0.1): otherwise anyone who reaches the server directly could send the header and be anyone.");
  }
  CFG.proxies = new Set(proxies);
  const admins = a.admins.split(",").map(x => lower(strip(x))).filter(x => x);
  if (admins.length && !CFG.user_header && !CFG.local) exit("--admins names people by their sign-in id, so it needs --trust-user-header (or --local-accounts, or --demo-users).");
  CFG.admins = new Set(admins);
  const off = a.modules_off.split(",").map(x => lower(strip(x))).filter(x => x);
  const unknown = off.filter(x => !MODULES.some(m => m.id === x));
  if (unknown.length) exit(`--modules-off: no module called ${unknown.join(", ")} (there are: ${MODULES.map(m => m.id).join(", ")}).`);
  CFG.modules_off = new Set(off);
  const out = strip(a.sign_out_url);
  if (out && !hdr) exit("--sign-out-url signs people out of the sign-in proxy, so it needs --trust-user-header too.");
  // A path on this site or an http(s) address: the page puts it in a link, so nothing like javascript: gets through.
  if (out && !/^(\/(?!\/)|https?:\/\/)/i.test(out)) exit(`--sign-out-url needs a path such as /oauth2/sign_out or an http(s) address, not ${repr(out)}.`);
  CFG.sign_out = out;
  const nameHdr = strip(a.name_header);
  if (nameHdr && !hdr) exit("--name-header is set by the sign-in proxy, so it needs --trust-user-header too.");
  if (nameHdr && !/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(nameHdr)) exit(`--name-header needs a header name, such as X-Forwarded-Name, not ${repr(nameHdr)}.`);
  if (nameHdr && lower(nameHdr) === lower(hdr)) exit("--name-header must be another header than --trust-user-header.");
  CFG.name_header = nameHdr;
  const groupsHdr = strip(a.groups_header);
  if (groupsHdr && !hdr) exit("--groups-header is set by the sign-in proxy, so it needs --trust-user-header too.");
  if (groupsHdr && !/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(groupsHdr)) exit(`--groups-header needs a header name, such as X-Forwarded-Groups, not ${repr(groupsHdr)}.`);
  if (groupsHdr && [lower(hdr), lower(nameHdr)].includes(lower(groupsHdr))) exit("--groups-header must be another header than --trust-user-header and --name-header.");
  if (groupsHdr) CFG.groups_header = groupsHdr;
  if (a.users) {
    if (!hdr) exit("--users maps sign-in names to display names, so it needs --trust-user-header too.");
    let names: unknown;
    try {
      names = loads(readFileSync(a.users, "utf8"));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      const why = code && ERRNO[code] ? `[Errno ${ERRNO[code][0]}] ${ERRNO[code][1]}: '${a.users}'` : (e as Error).message;
      exit(`Can't read the users file ${a.users}: ${why}`);
    }
    if (!isDict(names) || !Object.values(names).every(v => typeof v === "string")) {
      exit(`The users file ${a.users} must be one JSON object of sign-in name to display name, `
        + `like {"alex@agency.mil": "Alex Kim"}.`);
    }
    // Sign-in names match whatever their case: proxies differ in how they spell an email address.
    for (const [k, v] of Object.entries(names as Record<string, string>)) if (strip(v)) CFG.users.set(lower(strip(k)), strip(v));
  }
  const short = "--integrations needs an admin token of at least 16 characters, from PLANNER_INTEGRATIONS_ADMIN_TOKEN or "
    + "--integrations-admin-token-file (--integrations-admin-token also works, but shows it in the process list). "
    + "Without it anyone who can open the app could point the server at another address or turn writing on. "
    + "Make one with: openssl rand -base64 24";
  if (a.integrations && Array.from(CFG.admin_token).length < 8) exit(short);
  const used = initDb();
  if (CFG.demo) seedDemo(db());
  if (CFG.local) setupCode(db());
  if (a.integrations && Array.from(CFG.admin_token).length < 16) {
    // Tokens of 8 to 15 characters were allowed before; an install that already used integrations keeps the
    // one it had (remembered by hash), but a new or changed token must be 16 or more.
    const h = createHash("sha256").update(CFG.admin_token, "utf8").digest("hex");
    if (used) secretsSave({ ...SECRETS, admin: h });
    if (SECRETS.admin !== h) exit(short);
    process.stderr.write("warning: the integrations admin token is shorter than 16 characters. Replace it with a longer one.\n");
  }
  if (a.backups > 0) {
    backupSafely();
    backupLoop();
  }
  if (a.integrations) { void pollLoop(); void calLoop() }
  // System CAs as well as Bun's bundled ones, so admins' system-installed CAs keep working. SSL_CERT_FILE, when set,
  // is honoured by Bun itself, as it was by OpenSSL.
  process.env.NODE_USE_SYSTEM_CA ??= "1";
  const handle = makeHandler(files);
  Bun.serve({
    hostname: a.host,
    port: a.port,
    // A stalled client must not hold a connection forever.
    idleTimeout: 30,
    // The handler refuses bodies over MAX_BODY itself with a 400: by Content-Length before reading, or while reading a chunked one.
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
    development: false,
    fetch: handle,
  });
  const shown = a.host === "127.0.0.1" || a.host === "0.0.0.0" ? "localhost" : a.host;
  process.stdout.write(`Relyk Chains ${VERSION} running at http://${shown}:${a.port}  (data: ${CFG.data})\n`);
  process.stdout.write(`Today is ${today(CFG.timezone)} in ${CFG.timezone} (--timezone).\n`);
  if (CFG.demo) {
    process.stdout.write("Demo sign-in is on: anyone can act as any sample person. Don't use it with real data.\n");
  } else if (hdr) {
    const from = [a.users && `from ${a.users}`, nameHdr && `from its ${nameHdr} header`].filter(x => x).join(", then ");
    process.stdout.write(`Names in History come from the sign-in proxy's ${hdr} header${from ? ` (display names ${from})` : ""}.\n`);
  }
  if (CFG.local) process.stdout.write("Built-in sign-in is on: people sign in with a username and password (--local-accounts).\n");
  process.stdout.write("Press Ctrl+C to stop.\n");
  if (a.open) openBrowser(`http://${shown}:${a.port}/`);
}

await main();
