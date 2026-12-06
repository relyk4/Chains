# Running and hosting Relyk Chains

This is the reference for whoever installs and runs Relyk Chains: every
command-line option, Docker, backups, sharing it with a team, sign-in,
integrations and building it from source. The HTTP API is in
[API.md](API.md).

Nothing is downloaded at install or run time. The server is one program file
with the page built in, and the page uses system fonts and no outside scripts.
Plans, every saved version and a field-level change log live in one SQLite
file, `planner.db`.

## Run it on one computer

1. **Download** the file for your machine from a release (or build them with
   `bun run build`; they land in `dist/` with `SHA256SUMS`). On an air-gapped
   network, carry the one file across on a USB stick. Nothing else is needed:
   no runtime, no packages.

   | Machine | File |
   |---|---|
   | Linux (Intel/AMD, ARM) | `relyk-chains-linux-x64`, `relyk-chains-linux-arm64` |
   | Windows | `relyk-chains-windows-x64.exe` |
   | macOS (Apple silicon, Intel) | `relyk-chains-darwin-arm64`, `relyk-chains-darwin-x64` |

2. **Check** it, if you like: `sha256sum -c SHA256SUMS --ignore-missing`
   (Windows: `certutil -hashfile relyk-chains-windows-x64.exe SHA256`).
3. **Run** it:

   ```sh
   ./relyk-chains-linux-x64 --open            # Linux; macOS: ./relyk-chains-darwin-arm64 --open
   relyk-chains-windows-x64.exe --open        # Windows (or double-click it, then open http://localhost:8080)
   ```

   It prints the address and, with `--open`, opens it in your browser:
   http://localhost:8080.

Plans are saved in `planner.db` in the `--data` folder (by default a `data`
folder next to the program). Data folders from every earlier version,
including the first one (`planner.db`, `secrets.json`, `backups/`), open as
they are. On macOS, a file copied from another machine may need
`xattr -d com.apple.quarantine <file>` before it will start. Relyk Chains
always runs as a server you open in a browser; opening a file from disk is no
longer supported.

To keep it running in the background, starting by itself:

- **Linux**: `deploy/relyk-chains.service` (systemd, system or user; steps inside).
- **Windows**: `deploy/install-windows-task.bat`, next to the `.exe` (Task Scheduler, no admin).
- **macOS**: `deploy/com.relyk.chains.plist` (launchd; steps inside).

## Options

Flags go after the program's name; each but `--open` has an environment
variable too. `--help` lists them.

| Flag | Variable | Default | What it does |
|---|---|---|---|
| `--port` | `PLANNER_PORT` | `8080` | Port to listen on |
| `--host` | `PLANNER_HOST` | `127.0.0.1` | `0.0.0.0` lets other machines connect |
| `--data` | `PLANNER_DATA` | `data` next to the program | Folder that holds `planner.db` |
| `--coalesce` | `PLANNER_COALESCE_SECONDS` | `120` | Autosaves from one person within this many seconds of the version's first save are grouped into one version |
| `--backups` | `PLANNER_BACKUPS` | `14` | Daily copies of `planner.db` to keep in `<data>/backups/` (`planner-YYYY-MM-DD.db`); `0` turns them off |
| `--allowed-hosts` | `PLANNER_ALLOWED_HOSTS` | *(none)* | Comma list of extra host names the server answers to, such as the name a reverse proxy serves it under. IP addresses, `localhost` and this machine's own name always work; `*` turns the host check off |
| `--open` | | off | Open the app in the default browser |
| `--integrations` | `PLANNER_INTEGRATIONS=1` | off | Allow live links to Jira (see *Integrations*). Without it the server never calls another system |
| `--integrations-admin-token` | `PLANNER_INTEGRATIONS_ADMIN_TOKEN` | *(none)* | Required with `--integrations` (16+ characters; the server won't start without it). Changing integration settings, including turning writing on, needs this token. Prefer the environment variable or the file below: a flag shows in every local user's process list, and the server warns when it gets one |
| `--integrations-admin-token-file` | `PLANNER_INTEGRATIONS_ADMIN_TOKEN_FILE` | *(none)* | Read the admin token from this file instead (keep it `chmod 600`) |
| `--integrations-pull-timeout` | `PLANNER_INTEGRATIONS_PULL_TIMEOUT` | `120` | Seconds one sync may take in total before the server gives up on it |
| `--integrations-sync-gap` | `PLANNER_INTEGRATIONS_SYNC_GAP` | `30` | Seconds between two *Sync now* presses for the same issues |
| `--timezone` | `PLANNER_TZ` | *(this machine's)* | The time zone that decides what today is, for everyone, so people in other zones see the same day. An IANA name such as `America/New_York` or `UTC`; an unknown name stops the server |
| `--trust-user-header` | `PLANNER_USER_HEADER` | *(none)* | Take each person's name from this header, set by a sign-in proxy (such as `Remote-User`), instead of *Your name*. See *Sign-in through a proxy* |
| `--users` | `PLANNER_USERS` | *(none)* | With `--trust-user-header`: a JSON file that gives sign-in names a display name |
| `--sign-out-url` | `PLANNER_SIGN_OUT_URL` | *(none)* | With `--trust-user-header`: the sign-in proxy's sign-out address, such as `/oauth2/sign_out`. The menu under your name then has **Sign out** |
| `--groups-header` | `PLANNER_GROUPS_HEADER` | *(none)* | With `--trust-user-header`: a header from the same proxy with each person's groups, such as `X-Forwarded-Groups`, so an admin can map a group to a team in *People & teams*. The proxy must replace any copy a browser sends |
| `--name-header` | `PLANNER_NAME_HEADER` | *(none)* | With `--trust-user-header`: a header from the same proxy with each person's display name, such as `X-Forwarded-Name`, used unless a name is set in *People & teams* |
| `--admins` | `PLANNER_ADMINS` | *(none)* | With a sign-in: comma list of sign-in ids that are always admins of people and teams, such as `alice@agency.mil,bob@agency.mil`. See *People and teams* |
| `--demo-users` | `PLANNER_DEMO_USERS=1` | off | For review and tests only: switch between sample people without a sign-in proxy. See *Demo sign-in* |
| `--modules-off` | `PLANNER_MODULES_OFF` | *(none)* | Comma list of modules to lock off, such as `calendar`. A locked module is hidden for everyone and an admin can't turn it on in *Settings > Modules*; its data is kept. Without the flag every module is on until an admin turns it off there |

The *Variable* column is the environment variable that does the same as the
flag; a flag wins over its variable.

## Run it in Docker

```sh
docker compose up -d --build     # http://localhost:8080
```

The image is `debian:bookworm-slim` plus the Linux binary (compiled in a
first `oven/bun` stage, for amd64 or arm64), running as a non-root user. Data lives in the `planner-data` volume (the name is from before
the rename, so existing data carries over). On an air-gapped network:

1. On a connected machine: `docker build -t relyk-chains:1.0.0 .` then `docker save relyk-chains:1.0.0 -o relyk-chains.tar`.
2. Carry `relyk-chains.tar` across and run `docker load -i relyk-chains.tar`.
3. `docker run -d --restart unless-stopped -p 127.0.0.1:8080:8080 -v planner-data:/data --name relyk-chains relyk-chains:1.0.0`

No Docker build on the connected side? The binary alone does the same job;
see *Run it on one computer*.

For a team server, publish the port on every interface and tell the server the
name people will type. Inside the container it can't see the host machine's
name, so without this it answers only to IP addresses and `localhost`, and
refuses everything else with "403 Forbidden":

```sh
PLANNER_ALLOWED_HOSTS=planner.corp docker compose up -d   # after changing ports to "8080:8080"
docker run -d ... -p 8080:8080 -e PLANNER_ALLOWED_HOSTS=planner.corp ...   # same with docker run
```

## Backups

The server copies `planner.db` to `<data>/backups/planner-YYYY-MM-DD.db` at
startup and then hourly if today's copy is missing, keeping the newest 14
(`--backups`). To make one by hand, copy `planner.db` while the server is
stopped, or use *Settings* > *Plans and storage* > *Back up every plan* while it runs. In Docker:
`docker cp relyk-chains:/data/planner.db ./relyk-chains-backup.db`.
Integration tokens are not in `planner.db` or its backups but in
`<data>/secrets.json`; copy that too when moving the data folder.

## Sharing it with a team

**With Keycloak?** [Team server with Keycloak sign-in, step by step](#team-server-with-keycloak-sign-in-step-by-step)
below walks through one shared server with Keycloak sign-in, with systemd
units, backups and upgrades. To try it on a laptop first, see
[deploy/keycloak-demo](../deploy/keycloak-demo/README.md).

The data already records who made each change, and saves check for conflicts:
if someone else saved first, you choose to load their copy or keep yours (both
stay in history). To share it:

1. Run with `--host 0.0.0.0` (or change the compose port to `"8080:8080"`).
2. Put it behind your usual reverse proxy for TLS and sign-in. Relyk Chains has
   no login of its own; without the next section it trusts the name each person
   enters. Start the server with `--allowed-hosts <the name people type>` (for
   example `--allowed-hosts planner.corp`), or it will refuse requests that
   arrive under that name.

### Demo sign-in

To try sign-in and team features without a sign-in proxy (on a review server,
in tests or on your own machine), start the server with `--demo-users` (or
`PLANNER_DEMO_USERS=1`). The server then acts as if a proxy were in front of
it, with five sample people: an admin, a project manager, two members of the
sample team "Data platform", and one person not on a team yet.

- *Signed in as* at the foot of the sidebar switches between them. Your changes
  are recorded under the person you picked.
- A banner says *Demo sign-in: anyone can act as anyone. Don't use with real
  data.* That is the point: **never use it with real data**.
- The server refuses to start with both `--demo-users` and
  `--trust-user-header`.
- Tests and scripts pick a person by sending their sign-in id (such as
  `ada@demo.example`) in the `X-Demo-User` header; `/api/health` lists them.

Without the setting none of this exists, and the `X-Demo-User` header is
ignored.

### Sign-in through a proxy

So that History records who really made each change, let the proxy that signs
people in tell the server who they are. Start the server with
`--trust-user-header <header>` (or `PLANNER_USER_HEADER`), naming the header
your proxy sets after sign-in, for example `Remote-User`, `X-Forwarded-User`
or `X-Auth-Request-Email`. Then:

- Every save, version, restore, rename, archive, integration send and change-log
  line is recorded under that header's value. The name typed in the page
  (`X-User`) is ignored.
- A request without the header, or with it twice, gets 401 instead of being
  saved as anonymous; so does one whose header holds a comma followed by a
  space (that is how two copies arrive). `/api/health` still answers, for
  health checks.
- *Your name* at the foot of the sidebar shows the signed-in name and can't be
  edited.
- With `--sign-out-url /oauth2/sign_out` (or `PLANNER_SIGN_OUT_URL`), the menu
  under your name has **Sign out**, which goes to that address on the proxy.
  [Keycloak's step 4](#4-the-two-commands) below shows how to make it end the
  Keycloak session too.

Sign-in names are shown as the proxy sends them. To show `alex@agency.mil` as
"Alex Kim", pass `--users users.json` (or `PLANNER_USERS`) with one entry per
person; capitals in the sign-in name don't matter, and anyone not listed keeps
their sign-in name. Restart the server after changing the file.

Or let the proxy send names: with `--name-header X-Forwarded-Name` (or
`PLANNER_NAME_HEADER`), each person's display name comes from that header when
they sign in, and follows changes there. A name set in *People & teams* (or in
`--users`) wins over it. [Show people by their name from Keycloak](#show-people-by-their-name-from-keycloak-optional)
below shows the oauth2-proxy settings for Keycloak.

### People and teams

Behind a sign-in proxy (or with *Demo sign-in*), everyone who signs in is added
to a people list, at first with no team; until they're on one, the sidebar
says *Ask your PM to add you to a team*. *Settings > People & teams* lists the
teams, with how many people each has, and everyone's team and role.

- **Admins** add, rename and delete teams and change anyone. Start the server
  with `--admins alice@agency.mil,bob@agency.mil` (or `PLANNER_ADMINS`) so a
  new server has its first admins; listed people stay admins.
- **PMs** manage their own team: add people who have no team yet, remove them,
  set their display name and make them PM or Member, and rename the team.
- **Members** can change their own display name. The display name is shown
  everywhere, History included, instead of the sign-in id.

Changes made by others show up within about ten seconds, without reloading. If
two people change the same person or team at once, the second is told who got
there first and sees their version instead of overwriting it. Admins see every
team's recent changes on that page, PMs their own team's.

Each person is in one team. A plan can belong to a team (*Plan settings >
Team*); your team's plans come first in the sidebar. That doesn't stop anyone
from opening a plan. The server checks every change, whatever the page shows.
Without a sign-in, none of this appears.

```json
{"alex@agency.mil": "Alex Kim", "sam@agency.mil": "Sam Ortiz"}
```

**This is only safe when nobody can reach the server except through the
proxy**, because anyone who can send requests to it directly can put any name
in that header. Keep the server on `--host 127.0.0.1` with the proxy on the same
machine, or behind a firewall or Docker network that lets only the proxy in. The
proxy must also **replace** any copy of the header a browser sends, never pass it
on. Both examples below do that.

nginx with [oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/) on port
4180 (started with `--set-xauthrequest`), and the server started with
`--trust-user-header Remote-User --allowed-hosts planner.corp`:

```nginx
server {
    listen 443 ssl;
    server_name planner.corp;
    # ssl_certificate and ssl_certificate_key here

    location /oauth2/ {
        proxy_pass http://127.0.0.1:4180;
        proxy_set_header Host $host;
    }
    location = /oauth2/auth {
        internal;
        proxy_pass http://127.0.0.1:4180;
        proxy_set_header Host $host;
        proxy_pass_request_body off;
        proxy_set_header Content-Length "";
    }
    location / {
        auth_request /oauth2/auth;
        error_page 401 =403 /oauth2/sign_in;
        auth_request_set $signed_in $upstream_http_x_auth_request_email;
        # Replaces any Remote-User the browser sent; left out when empty, so the server answers 401.
        proxy_set_header Remote-User $signed_in;
        proxy_set_header Host $host;
        proxy_pass http://127.0.0.1:8080;
    }
}
```

Caddy 2.11.2 or later (earlier 2.10 and 2.11 releases let a browser's own copy
of a `copy_headers` header through), with the same oauth2-proxy and server
settings:

```caddy
planner.corp {
    handle /oauth2/* {
        reverse_proxy 127.0.0.1:4180
    }
    handle {
        forward_auth 127.0.0.1:4180 {
            uri /oauth2/auth
            copy_headers X-Auth-Request-Email>Remote-User
            @signin status 401
            handle_response @signin {
                redir * /oauth2/sign_in?rd={scheme}://{host}{uri}
            }
        }
        reverse_proxy 127.0.0.1:8080
    }
}
```

## Integrations

A plan can follow issues in Jira, GitHub or GitLab and stay in step with them. This is the one
feature that talks to another system, so it is **off until an administrator
turns it on**:

```sh
openssl rand -base64 24 > admin-token && chmod 600 admin-token
./relyk-chains-linux-x64 --integrations --integrations-admin-token-file admin-token
```

- **The server makes every call, never the browser.** Without `--integrations`
  it makes none; *Settings* > *Integrations* says how to turn them on.
- **Set it up in *Settings* > *Integrations* > *Jira*** (unlock first, see
  below). Pick the deployment with the tabs, **Cloud** or **Data Center/Server**;
  only that one's fields show and are used. Cloud: your site's
  `https://<site>.atlassian.net` address (typed, there is no default), the
  account's email and an Atlassian API token; it always uses checked https.
  Data Center/Server: your Jira's `https://` base URL and a personal access
  token, plus, for an in-house certificate authority, a CA bundle path on the
  server; *Allow self-signed certificates* and *Allow plain http://* are for
  test setups only. The other tab's values stay saved for switching back. The
  token is kept in `<data>/secrets.json` (readable only by the server's account, and not in
  `planner.db` or its backups) and never sent back to a browser
  (the field only says one is saved). Moving to another host or scheme forgets
  the saved token unless a new one is typed at the same time. *Test connection*
  checks it.
- **On and off.** The switch in each card's head saves at once. Off, the card
  is only its head; every setting and the token stay saved, the server makes no
  call for it (no sync, send, test or background check), and switching it back
  on shows them again.
- **Projects plans may follow** is the admin's allow-list (project keys for
  Jira). Plans only see and change issues in those projects: the server wraps
  each plan's JQL as `project in (…) AND (…)`, refuses unbalanced brackets, and
  drops anything else a search returns. Empty means nothing syncs.
- **Read only by default.** *Allow writing back to Jira* lets *Send changes*
  update status, assignee, due date and Blocks links of issues that have a key;
  *Also create issues for new tasks* (needs writing) makes new issues for tasks
  without a key. The card shows **Read only** or **Can write**.
- **Link a plan** in *More* > *Plan settings* > *Live sync*: pick Jira and type
  a JQL query. *Sync now* pulls at once (at most every 30 seconds per query; a
  second press while one runs waits for it); *Check for changes* (off by
  default) lets the server pull every few minutes, and open plans pick up what
  changed within a minute. What a sync changes goes through Undo and History
  like any edit, with a short summary. One sync stops after two minutes, the
  server follows at most 50 different queries per tracker, and it forgets
  cached results no open plan uses.
- **Sending** only reaches issues the plan's own last sync returned, under each
  plan item's own key, and Blocks links only between those issues.
- **Who wins:** Jira decides names, status, assignee, due date (and start
  date when a start date field is set), and adds Blocks links. The plan keeps
  what Jira can't hold: steps, link types and lag, notes, pins and where items
  sit. A sync never deletes anything: issues missing from the pull are listed
  in *Live sync* for you to deal with. Local edits to Jira's fields are
  replaced at the next pull that changes something, so send them first when
  writing is on.
- Issues map the same way as a Jira CSV import: initiatives become objectives,
  epics features, other issues tasks (sub-tasks join their parent's feature),
  Fix Version the release, *Blocks* an FS link.
- **GitHub** (tabs **GitHub.com** or **Enterprise Server**; GitHub.com always
  calls the fixed `https://api.github.com`, shown read only, while Enterprise
  Server takes its API address, such as `https://github.example.mil/api/v3`,
  and the certificate options): scope `owner/repo`, optionally
  `milestone:Title`. Keys look like `acme/shop#12`. The milestone becomes the
  release, an issue with sub-issues becomes a feature over them, closed is
  Done and an open issue with an "in progress" label is In progress. Sending
  can open or close an issue and set its assignee (a GitHub login); GitHub has
  no due dates, and Blocks links aren't sent.
- **GitLab** (tabs **GitLab.com**, always `https://gitlab.com`, or
  **Self-managed** with its own address and certificate options; token sent as
  `PRIVATE-TOKEN`):
  scope `group/project`, optionally `milestone:Title`. Keys look like
  `acme/shop#12`, epics `acme&2`. Epics (GitLab Premium) become features,
  "blocks" issue links FS links, the milestone the release, the due date the
  due date. Sending sets open or closed, assignee, due date and adds "blocks"
  links.
- For GitHub and GitLab the allow-list holds `owner/repo` (or `group/project`)
  entries, or an owner or group on its own to allow everything under it
  (`acme` allows `acme/shop` and `acme/tools/cli`, not `acme-labs/x`). Paths
  with `.` or `..` segments or `?`, `#` or `%` are refused.

**Who can change it.** There are no logins, so integrations require an admin
token of at least 16 characters: `--integrations` without one (from
`PLANNER_INTEGRATIONS_ADMIN_TOKEN`, `--integrations-admin-token-file` or
`--integrations-admin-token`) won't start. An install that already used
integrations with a shorter token keeps working with that token, with a warning;
a new or changed token must be 16 or more. Settings that send data out
of the network (address, token, allowed projects, certificates, writing) can
only be changed by whoever runs the server: *Settings* > *Integrations* shows
**Locked** until that token is typed in *Unlock to change settings*, then
**Unlocked** with a *Lock* button; it is kept for that browser tab only. The
token is case-sensitive, and a wrong one says whether the server took it from
its start command, a file or its environment. After 10 different wrong tokens
from one computer in 15 minutes, the server refuses that computer's admin
token, even the right one, until the 15 minutes are up, and logs each wrong try.
Behind a reverse proxy every browser shares the proxy's address, so one person
guessing locks everyone out for that time. Everyone who can open
the app can sync (read) the allowed projects, and, once an admin allowed
writing, send changes to issues their plan synced; every send is in History
under the name they gave, which nothing checks unless the server takes names
from a sign-in proxy (*Sign-in through a proxy*). Anyone with the admin token, or
with the server's account on its machine (`<data>/secrets.json` holds the
tracker tokens), controls the integration. The server makes everything it
writes in the data folder readable only by its own account. Backups made before
tokens moved to `secrets.json` still hold them; delete those once newer ones exist.

## Building it from source

```sh
bun install                    # dev tools and the page's packages (web/ too)
bun run dev                    # page rebuilt on change, server from source on :8090 with .data-dev
bun run test                   # server unit tests, the page's golden and style tests
bun run typecheck              # tsc over server/, scripts/ and web/
bun run lint                   # ESLint over server/, scripts/, tests/api/ and web/
bun run build                  # the page, then the five binaries and SHA256SUMS, into dist/
bun scripts/build.ts linux-x64 # one binary only (linux-arm64, windows-x64, darwin-arm64, darwin-x64)
bun run test:api               # the API contract suite (bun test, tests/api/) against the server from source
PLANNER_SERVER_CMD=dist/relyk-chains-linux-x64 bun run test:api   # the same against a binary
bun run test:ui                # UI smoke test in jsdom (Node 18+); takes PLANNER_SERVER_CMD too
```

Building needs Bun 1.4 or later; cross-compiling downloads each target's Bun
runtime once. Node is needed only for the UI smoke test, never to run Relyk
Chains. The screenshot comparison is in [web/README.md](../web/README.md); the
guide for contributors is [AGENTS.md](../AGENTS.md).

## Team server with Keycloak sign-in, step by step

This guide sets up one shared Relyk Chains server that people sign in to with
their Keycloak account. It is written for an air-gapped network: nothing is
downloaded on the server itself.

Want to see it working first? [deploy/keycloak-demo](../deploy/keycloak-demo/README.md)
runs the whole thing on a laptop in a few minutes.

### How it fits together

```text
browser --https--> oauth2-proxy (port 443) --http, this machine only--> relyk-chains (127.0.0.1:8080)
                         |
                         +--> Keycloak (sign-in)
```

- **Keycloak** knows who people are. You already have it.
- **oauth2-proxy** sends anyone not signed in to Keycloak, and passes signed-in
  people on to Chains with their email in the `X-Forwarded-Email` header.
- **relyk-chains** takes the person from that header (`--trust-user-header`). It
  has no logins of its own.

### What you need

Use Keycloak 26.4.4 or later: earlier versions can refuse the sign-in right after a sign-out with "Code not valid" ([keycloak#43853](https://github.com/keycloak/keycloak/issues/43853)); signing in again works.

- One Linux machine with systemd. 1 CPU and 1 GB of RAM are plenty for a team.
- A DNS name for it, such as `chains.corp`, and a certificate for that name from
  your internal CA (a `.crt` file with the chain, and its `.key`).
- Two binaries, copied in from a connected machine:
  - `relyk-chains-linux-x64` (or `-linux-arm64`) from a Relyk Chains release, or
    built with `bun run build`.
  - `oauth2-proxy` from
    [its releases](https://github.com/oauth2-proxy/oauth2-proxy/releases)
    (`oauth2-proxy-v7.15.6.linux-amd64.tar.gz`, or `linux-arm64`). Check it against
    the `sha256sum.txt` file next to it.
- Someone who can add a client in your Keycloak realm.

Below, the realm is `corp`, Keycloak is at `https://keycloak.corp`, and Chains
will be at `https://chains.corp`. Use your own names.

### 1. Set up the Keycloak client

In the Keycloak admin console, pick your realm, then:

1. **Clients > Create client.** Client type *OpenID Connect*, Client ID
   `chains`. Next.
2. Turn **Client authentication** on (this makes it a *confidential* client).
   Leave only *Standard flow* ticked. Next.
3. **Valid redirect URIs:** `https://chains.corp/oauth2/callback`.
   **Web origins:** `https://chains.corp`. Save.
4. **Credentials** tab: copy the **Client secret**. You'll need it in step 3.
5. **Client scopes** tab > `chains-dedicated` > **Add mapper > By configuration
   > Audience.** Name `audience-chains`, *Included Client Audience* `chains`,
   *Add to ID token* and *Add to access token* on. Save. oauth2-proxy refuses
   tokens that weren't made for this client, and this puts `chains` in them.

#### Only let some people in (recommended)

Without this, everyone in the realm can sign in.

1. **Groups > Create group** `chains-users`, and add the people who should get
   in (or use a group you already have).
2. Back in `chains-dedicated` (step 5 above): **Add mapper > By configuration >
   Group Membership.** Name `groups`, *Token Claim Name* `groups`, **Full group
   path off**, the three *Add to …* switches on. Save.
3. oauth2-proxy gets `--allowed-group=chains-users` (already in the command
   below). Anyone else sees "403 Forbidden" after signing in.

#### If your emails aren't verified

oauth2-proxy refuses anyone whose email Keycloak hasn't marked as verified, and
some people may have no email at all. Then sign people in by their Keycloak
username instead. In the oauth2-proxy command below, add:

```text
--oidc-email-claim=preferred_username
--prefer-email-to-user
--insecure-oidc-allow-unverified-email
```

and start Chains with `--trust-user-header X-Forwarded-User` instead of
`X-Forwarded-Email`. Each person is then known by their username (`jsmith`),
and `--admins` takes usernames too. Pick one way before people start using it:
switching later makes everyone a new person.

#### Show people by their name from Keycloak (optional)

Without this, Chains shows each person by their email until someone types a
name in *People & teams*. With it, Chains takes the name Keycloak has for them
(first and last name, Keycloak's `name` claim), on their first sign-in and
again whenever it changes there. A name someone sets in *People & teams* always
wins; clear it there to go back to Keycloak's.

oauth2-proxy has no command-line flag for passing the name on, so this needs
its settings file (it calls the format "alpha config"). The file takes over the
Keycloak, Chains and header parts of the oauth2-proxy command; the rest stays
on the command line. Save it as `/etc/chains/oauth2-proxy.yaml`:

```yaml
server:
  bindAddress: ""
  secureBindAddress: 0.0.0.0:443
  tls:
    cert: { fromFile: /etc/chains/tls.crt }
    key: { fromFile: /run/credentials/oauth2-proxy.service/tls.key }
upstreamConfig:
  upstreams:
    - id: chains
      path: /
      uri: http://127.0.0.1:8080/
providers:
  - id: keycloak
    provider: keycloak-oidc
    clientID: chains
    clientSecretFile: /run/credentials/oauth2-proxy.service/client-secret
    scope: openid email profile
    code_challenge_method: S256
    allowedGroups: [chains-users]
    additionalClaims: [name]
    backendLogoutURL: https://keycloak.corp/realms/corp/protocol/openid-connect/logout?id_token_hint={id_token}
    oidcConfig:
      issuerURL: https://keycloak.corp/realms/corp
      emailClaim: email
      audienceClaims: [aud]
injectRequestHeaders:
  - name: X-Forwarded-Email
    values: [{ claimSource: { claim: email } }]
  - name: X-Forwarded-Name
    values: [{ claimSource: { claim: name } }]
```

In plain words: `additionalClaims: [name]` keeps the name from Keycloak's
sign-in token, and `injectRequestHeaders` hands Chains the email and the name
as two headers. oauth2-proxy deletes any copy of those headers a browser sends
before adding its own, so nobody can type in a name for themselves.

Then:

- Put the client secret alone in `/etc/chains/client-secret` (`chmod 600`),
  and take `OAUTH2_PROXY_CLIENT_SECRET` out of `oauth2-proxy.env`.
- In the oauth2-proxy unit (step 5), add
  `LoadCredential=client-secret:/etc/chains/client-secret` and replace the
  command with:

  ```ini
  ExecStart=/usr/local/bin/oauth2-proxy --alpha-config=/etc/chains/oauth2-proxy.yaml \
    --redirect-url=https://chains.corp/oauth2/callback --email-domain=* \
    --skip-provider-button --cookie-expire=12h \
    --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$$'
  ```

- Start Chains with `--name-header X-Forwarded-Name` as well (or
  `PLANNER_NAME_HEADER=X-Forwarded-Name`).

The try-it kit in `deploy/keycloak-demo` runs exactly this, in
`oauth2-proxy.yaml`.

#### Teams from Keycloak groups (optional)

When many people sign in but only some belong to a team, let Keycloak decide
who is on which team. Each sign-in then puts a person on the team their groups
say; people in no mapped group stay with no team and never show in a team's
Calendar, Capacity or Velocity.

1. In Keycloak, make a group per team, e.g. `/teams/data-platform`, and if you
   like a group whose members are that team's PMs, e.g.
   `/teams/data-platform/pms`. In the `chains` client's **groups** mapper, turn
   **Full group path** on, so the groups arrive as paths. `allowedGroups` in
   the oauth2-proxy file then needs the path too: `[/chains-users]`.
2. In the oauth2-proxy file above, add a third header:

   ```yaml
     - name: X-Forwarded-Groups
       values: [{ claimSource: { claim: groups } }]
   ```

   As with the other two, oauth2-proxy replaces any copy a browser sends.
3. Start Chains with `--groups-header X-Forwarded-Groups` as well (or
   `PLANNER_GROUPS_HEADER=X-Forwarded-Groups`). It needs
   `--trust-user-header`.
4. As an admin, open *Settings > People & teams*. Under each team, type its
   Keycloak group and, optionally, its PM group, then pick **From Keycloak
   group**. From each person's next sign-in, they are on the team (as its PM
   if they are in the PM group), and someone who left the group leaves the
   team. A team left on **Managed in Chains** works as before: admins and its
   PM add people by hand, and groups never move anyone on it. A team that
   follows its group can't be changed by hand; change the group in Keycloak.
   If someone is in the groups of two teams, the first team made wins (a PM
   group before a plain one).

Group names can't contain a comma. Without `--groups-header`, every team is
managed in Chains, whatever was picked.

*People & teams* has a search, the filters *This team*, *No team* and *All*,
and pages, so it works with hundreds of people. An admin can also hide people
who haven't signed in for a number of days (they stay in History and come back
when they sign in), and, with groups on, list only people on a team or in a
mapped group. Everyone can still sign in and use plans either way.

The try-it kit has these groups: `ana` is in `/teams/data-platform`, `pm` also
in `/teams/data-platform/pms`, and `ben` in neither.

### 2. Install the binaries

```sh
sudo install -m 755 relyk-chains-linux-x64 /usr/local/bin/relyk-chains
sudo install -m 755 oauth2-proxy /usr/local/bin/oauth2-proxy
```

### 3. Keep the secrets in one root-only file

```sh
sudo mkdir -p /etc/chains
sudo install -m 600 /dev/null /etc/chains/oauth2-proxy.env
sudoedit /etc/chains/oauth2-proxy.env
```

Put two lines in it:

```sh
OAUTH2_PROXY_CLIENT_SECRET=the-client-secret-from-keycloak
OAUTH2_PROXY_COOKIE_SECRET=output-of-the-command-below
```

Make the cookie secret with `head -c 24 /dev/urandom | base64` (it must be 32
characters). Anyone with it can forge a sign-in, so don't paste it anywhere else.

Copy the certificate and key there too, readable only by root:

```sh
sudo install -m 644 chains.corp.crt /etc/chains/tls.crt
sudo install -m 600 chains.corp.key /etc/chains/tls.key
```

If your internal CA isn't trusted by the machine yet, add its root certificate
to the system store (on Debian/Ubuntu: copy it to
`/usr/local/share/ca-certificates/corp-ca.crt` and run
`sudo update-ca-certificates`). oauth2-proxy talks to Keycloak over https and
must trust it.

### 4. The two commands

These are what the systemd units below run. Shown on their own so you can try
them by hand first.

Chains:

```sh
relyk-chains \
  --host 127.0.0.1 --port 8080 \
  --data /var/lib/relyk-chains \
  --trust-user-header X-Forwarded-Email \
  --allowed-hosts chains.corp \
  --admins alice@corp.example,bob@corp.example \
  --sign-out-url /oauth2/sign_out
```

- `--host 127.0.0.1`: only programs on this machine can reach it. Never change
  this here: anyone who can reach Chains directly can claim to be anyone.
- `--allowed-hosts`: the name people type. Without it Chains refuses requests
  for `chains.corp`.
- `--admins`: the first admins, by the same id the header carries (their email,
  or username if you use the fallback above). They can create teams and set
  PMs. Listed people stay admins while they're on the list.
- `--sign-out-url`: adds **Sign out** to the menu under your name, going to
  oauth2-proxy's sign-out address. Leave it out and there's no Sign out.

oauth2-proxy (with the secrets from the file above in its environment):

```sh
oauth2-proxy \
  --provider=keycloak-oidc \
  --oidc-issuer-url=https://keycloak.corp/realms/corp \
  --client-id=chains \
  --scope="openid email profile" \
  --code-challenge-method=S256 \
  --redirect-url=https://chains.corp/oauth2/callback \
  --https-address=0.0.0.0:443 \
  --tls-cert-file=/etc/chains/tls.crt \
  --tls-key-file=/etc/chains/tls.key \
  --upstream=http://127.0.0.1:8080/ \
  --email-domain='*' \
  --allowed-group=chains-users \
  --skip-provider-button \
  --cookie-expire=12h \
  --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$' \
  --backend-logout-url="https://keycloak.corp/realms/corp/protocol/openid-connect/logout?id_token_hint={id_token}"
```

- `--oidc-issuer-url`: your realm's address, exactly as Keycloak reports it at
  `https://keycloak.corp/realms/corp/.well-known/openid-configuration` (the
  `issuer` line). A different spelling, even `http` for `https`, fails sign-in.
- `--scope`: keep it. Without it oauth2-proxy also asks for a `groups` scope
  that Keycloak doesn't have, and sign-in fails with `invalid_scope`.
- `--email-domain='*'`: anyone Keycloak lets in; the group does the limiting.
  Drop `--allowed-group` if you skipped the group.
- `--cookie-expire=12h`: people sign in again at least every 12 hours. Someone
  removed from the group keeps access until then.
- `--backend-logout-url`: when someone clicks **Sign out**, oauth2-proxy also
  ends their Keycloak session, by calling Keycloak's logout address with their
  sign-in token (it fills in `{id_token}` itself; type it exactly like that).
  Without it, Sign out only clears the proxy's cookie and Keycloak signs the
  person straight back in. Nothing to change in Keycloak for this.

#### The calendar feed

*Calendar > Team > Subscribe* gives each person an address for their team's
time off as an internet calendar (`https://chains.corp/feed/<token>.ics`), for
Outlook's *Add calendar > Subscribe from web*. Outlook fetches it with no
browser and no sign-in cookie, so oauth2-proxy would send it to Keycloak. The
commands in this guide let that one path through:

```sh
  --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$'
```

Only a `GET` of exactly that shape skips the sign-in; every other address still
needs it. In a systemd unit the `$` is written `$$`. Chains checks the token
itself and answers 404 for one it doesn't know, one its owner replaced or
turned off, or while the Calendar module is off. The feed shows what its
owner's Calendar shows (their team), read only. Outlook on the desktop fetches
it from the person's own computer; Outlook on the web fetches it from
Microsoft's servers, so there it works only if those can reach `chains.corp`.
Leave the flag out and everything else works; the feed just doesn't load.

### 5. Run them with systemd

`/etc/systemd/system/relyk-chains.service`:

```ini
[Unit]
Description=Relyk Chains
After=network.target

[Service]
ExecStart=/usr/local/bin/relyk-chains --host 127.0.0.1 --port 8080 --data /var/lib/relyk-chains \
  --trust-user-header X-Forwarded-Email --allowed-hosts chains.corp \
  --admins alice@corp.example,bob@corp.example --sign-out-url /oauth2/sign_out
DynamicUser=yes
StateDirectory=relyk-chains
UMask=0077
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/oauth2-proxy.service`:

```ini
[Unit]
Description=oauth2-proxy for Relyk Chains
After=network-online.target relyk-chains.service
Wants=network-online.target

[Service]
# The client and cookie secrets, root-only; never on the command line, where everyone sees them.
EnvironmentFile=/etc/chains/oauth2-proxy.env
# The key is handed over by systemd, so the service account never needs to read /etc/chains.
LoadCredential=tls.key:/etc/chains/tls.key
ExecStart=/usr/local/bin/oauth2-proxy --provider=keycloak-oidc \
  --oidc-issuer-url=https://keycloak.corp/realms/corp --client-id=chains \
  --scope="openid email profile" --code-challenge-method=S256 \
  --redirect-url=https://chains.corp/oauth2/callback \
  --https-address=0.0.0.0:443 --tls-cert-file=/etc/chains/tls.crt --tls-key-file=%d/tls.key \
  --upstream=http://127.0.0.1:8080/ --email-domain=* --allowed-group=chains-users \
  --skip-provider-button --cookie-expire=12h \
  --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$$' \
  --backend-logout-url="https://keycloak.corp/realms/corp/protocol/openid-connect/logout?id_token_hint={id_token}"
DynamicUser=yes
AmbientCapabilities=CAP_NET_BIND_SERVICE
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now relyk-chains oauth2-proxy
systemctl status relyk-chains oauth2-proxy
```

Both start at boot and restart if they stop. Logs:
`journalctl -u relyk-chains -u oauth2-proxy`. Open the firewall for port 443
only; nothing else needs to be reachable.

### 6. First sign-in

1. Open `https://chains.corp` as one of the `--admins`. Keycloak asks you to
   sign in, then Chains opens. Your email shows at the foot of the sidebar.
2. *Settings > People & teams*: create the team (or teams).
3. Ask everyone to sign in once: people appear in the list the first time they
   sign in, with no team yet.
4. Add each person to a team and make one of them **PM**. From then on PMs add
   their own people, set names, and keep the team's calendar (OOO and holidays).
   See [People and teams](#people-and-teams) for who can do what.

You can then take people off `--admins` if you like; give someone the admin
role in *People & teams* first, so the server always has one.

### 7. Backups

Everything lives in `/var/lib/relyk-chains` (with `DynamicUser=yes` systemd
keeps it in `/var/lib/private/relyk-chains`, linked from there).

- Chains copies `planner.db` into `backups/` there every day and keeps 14.
- Back that folder up with whatever you use for other servers. For a copy you
  can open anywhere: *Settings > Plans and storage > Back up every plan*. Signed
  in as an admin, that file also holds people, teams, OOO, holidays and sprints.
- To restore: stop Chains, put `planner.db` back, start it.

The secrets in `/etc/chains` aren't in those backups; keep a copy of that folder
somewhere safe as well.

### 8. Upgrades

For either program: copy the new binary over the old one, then restart it.

```sh
sudo install -m 755 relyk-chains-linux-x64 /usr/local/bin/relyk-chains
sudo systemctl restart relyk-chains
```

The restart takes a few seconds; people's pages reconnect on their own. Take a
*Back up every plan* before upgrading Chains, and read oauth2-proxy's release
notes before a new major version. Sign-ins survive a restart of either: they
live in the browser's cookie.

### Security model

- **Chains believes whatever the header says.** That's safe only because
  nothing but oauth2-proxy can reach it: it listens on 127.0.0.1, so other
  machines can't connect at all.
- **oauth2-proxy replaces the header.** If a browser sends its own
  `X-Forwarded-Email` (or `X-Forwarded-User`), oauth2-proxy drops it and sets the
  signed-in person's. A request without a valid sign-in cookie never reaches
  Chains.
- **Anyone with a shell on the server** can reach 127.0.0.1:8080 and claim to be
  anyone. Keep shell access to the people who run it.
- **Keycloak decides who gets in.** Disable someone there (or take them out of
  `chains-users`) and they can't sign in again; an open session lasts until
  `--cookie-expire`.
- **Names from Keycloak** (`--name-header`) are trusted the same way: only
  oauth2-proxy can set that header. A header that arrives twice is ignored.
- **The calendar feed** (`/feed/…`, see step 4) is the one path oauth2-proxy
  lets through without a sign-in. It carries only time off and holidays, and
  only for whoever holds its secret address; *Regenerate* or *Turn off* in
  *Subscribe* stops the old one at once. Chains keeps only a hash of each
  address and leaves it out of its log; oauth2-proxy's own request log
  (`--request-logging=false` turns it off) still shows it.
- **Sign out ends both sessions**, the proxy's and Keycloak's, so the next
  person at a shared computer has to type a password.
- Chains keeps History of who changed what, and never sees passwords.

### Optional: the same layout with Docker

If your servers run containers, keep the same shape: Chains on a private Docker
network with no published port, oauth2-proxy the only thing published.

```sh
docker network create chains
docker volume create chains-data

docker run -d --name relyk-chains --restart unless-stopped --network chains \
  -v chains-data:/data \
  -e PLANNER_USER_HEADER=X-Forwarded-Email \
  -e PLANNER_ALLOWED_HOSTS=chains.corp \
  -e PLANNER_ADMINS=alice@corp.example,bob@corp.example \
  -e PLANNER_SIGN_OUT_URL=/oauth2/sign_out \
  relyk-chains:1.0.0

docker run -d --name oauth2-proxy --restart unless-stopped --network chains \
  -p 443:443 --env-file /etc/chains/oauth2-proxy.env \
  -v /etc/chains:/etc/chains:ro \
  quay.io/oauth2-proxy/oauth2-proxy:v7.15.6 \
  --provider=keycloak-oidc --oidc-issuer-url=https://keycloak.corp/realms/corp \
  --client-id=chains --scope="openid email profile" --code-challenge-method=S256 \
  --redirect-url=https://chains.corp/oauth2/callback \
  --https-address=0.0.0.0:443 --tls-cert-file=/etc/chains/tls.crt --tls-key-file=/etc/chains/tls.key \
  --upstream=http://relyk-chains:8080/ --email-domain='*' --allowed-group=chains-users \
  --skip-provider-button --cookie-expire=12h \
  --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$' \
  --backend-logout-url="https://keycloak.corp/realms/corp/protocol/openid-connect/logout?id_token_hint={id_token}"
```

- Never add `-p 8080:8080` to the Chains container: that would let people skip
  the sign-in. Inside the `chains` network, only oauth2-proxy can reach it.
- The oauth2-proxy container runs as a non-root user, so the key file must be
  readable by it (`chmod 644`, or copy it into a folder only Docker can read).
- Air-gapped: `docker save` both images on a connected machine and
  `docker load` them on the server (see [Run it in Docker](#run-it-in-docker)).
- Backups: `docker cp relyk-chains:/data/planner.db ./chains-backup.db`, or back
  up the `chains-data` volume.

