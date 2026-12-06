# Relyk Chains

Relyk Chains is an offline dependency planner: objectives, features and tasks
laid out by typed dependencies (FS, SS, FF, SF), with milestones, external team
dependencies, releases, dates, a Grid view and a Gantt view. Plans, every saved
version and a change log live in one SQLite file on disk.

Nothing is downloaded at install or run time. The server is one program file
with the page built in, and the page uses system fonts and no outside scripts.

## Run it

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
| `--data` | `PLANNER_DATA` | `./data` | Folder that holds `planner.db` |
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
see *Run it*.

For a team server, publish the port on every interface and tell the server the
name people will type. Inside the container it can't see the host machine's
name, so without this it answers only to IP addresses and `localhost`, and
refuses everything else with "403 Forbidden":

```sh
PLANNER_ALLOWED_HOSTS=planner.corp docker compose up -d   # after changing ports to "8080:8080"
docker run -d ... -p 8080:8080 -e PLANNER_ALLOWED_HOSTS=planner.corp ...   # same with docker run
```

## What it keeps

- **Plans**: listed in the left sidebar. New, duplicate, archive and restore.
- **Versions**: every save. One person's autosaves within two minutes merge into
  one version; *Save version* at the top of the History panel makes a named
  one. Any version can be restored (the state before is kept too) or downloaded.
- **Change log**: one line per changed field, with who and when. Each item's
  editor has its own *Change history*.
- **Names**: set *Your name* in the account menu (the round button at the foot
  of the sidebar) or in *Settings*. It is sent with each save and shown in history.

## Import and export

- *Import* takes `.csv` or `.xlsx` (Jira and Smartsheet exports work), and maps
  columns to fields: name, ticket key, type, epic/feature, owner, status, dates,
  dependencies and notes. Epics become features; stories and tasks go under
  their epic. Dependencies can be ticket keys (Jira "Inward issue link (Blocks)")
  or row numbers (Smartsheet "Predecessors").
- It also takes a plan `.json` or a full backup `.json` from this app, including
  ones saved before it was renamed from Planner.
- *Settings* (gear at the foot of the sidebar) > *Plans and storage* > *Back up every plan* saves everything to one JSON file,
  `relyk-chains-backup-YYYY-MM-DD.json`. Plan exports (*Download plan (JSON)*,
  *Download CSV*, a version from History) are named `relyk-chains-<plan name>…`.
- *Settings* (Plan settings, shared by everyone) > *Item IDs* switches features and tasks from outline
  numbers (`1.2.3`) to their ticket keys (`UDM-123`) everywhere, CSV export
  included. Items without a key keep their number.
- *Settings* > *Ticket link address* (for example
  `https://jira.example/browse/`) makes every ticket key a link to that
  address plus the key, opening in a new tab. An item's *Custom ticket link* takes
  a full URL instead. Only `http://` and `https://` links are made; leave the
  address blank and keys stay plain text.
- *Settings* > *Task box width* fixes the width of the map's
  task bars (they fill their step by default), and *Task box shows* >
  *Ticket key only* shows just each task's ticket key on them. Drag a step's
  right edge on the map to resize just that step (Shift+drag resizes them
  all); step widths are saved with the plan, so a wide step leaves room for
  dependency lines after fixed-width bars.
- The account menu's *Theme* picks System (follow your computer), Light or
  Dark. It is saved in your browser, not in the plan.

## Moving plans to and from Jira

This route goes through files, so it works on a network with no Jira access.
For a live link that the server keeps in step, see *Integrations*.

**From Jira.** In Jira (Cloud or Data Center), search for the issues you want and
choose *Export* > *Export CSV (all fields)*. In Relyk Chains, choose *Import* and
pick the file. The app recognises a Jira export and fills in the column choices:

| Jira column | Becomes |
|---|---|
| Issue Type *Epic* | a feature |
| an issue that is the parent of an epic (an Initiative, for example) | an objective |
| Story, Task, Bug and other issues | tasks, under their epic |
| Sub-task | a task in the same feature as its parent (plans have three levels) |
| Parent / Parent id / Epic Link / Parent summary | where the item goes |
| Outward and Inward issue link (Blocks) | finish-to-start dependencies |
| Assignee | owner |
| Status Category (To Do, In Progress, Done) | status; a status named like "Blocked" stays Blocked |
| Start date, Due date | Start by, Due |
| Fix Version/s | releases (the first one, if an issue has several) |
| Issue key | ticket key |
| Description | notes |

Into a new plan, issues with no epic go in a new feature (*Ungrouped* unless
you name it) and epics with no parent in a new objective (named after the
file unless you name it). Before you import, the dialog lists what it will
create and what it will leave out and why, such as Sprint, Priority, estimates
and other link types, which have no place in a plan.

**Choosing rows.** Under the column choices, the dialog lists every row of the
file as the item it will become (objective, feature or task), grouped as in the
plan, with a box to tick. Every row starts ticked; untick the ones to leave
out. Ticking or unticking a feature does the same to its tasks, and a feature
with only some tasks ticked shows a dash. Unticking the last task of a feature
unticks the feature too, unless you ticked the feature yourself. *Find by key or
name*, the file's types (Epic, Story, Bug…) and *Hide done* narrow the list;
while they do, *Select shown* and *Unselect shown* act on the rows shown. *Hide
done* also unticks done rows. A ticked row that depends on an unticked one says so, with
*Also select it*; links to unticked rows are skipped and the summary counts
them. Each row's *Goes under* is a list: pick another feature (for a task) or
objective (for a feature), from the plan or from the file.

**Importing again.** Choose *Import into* > *This plan* to bring a newer export
into a plan you already have. Items are matched by ticket key (or, for files
the app wrote, by its own id), so they are updated rather than copied. Matched
items take the file's names, owners, dates, status and release, and gain any
new links. They are not moved to another feature or objective, and items that
are not in the file are left alone.
Into this plan, each row says *New*, *Updates 1.2.3* or *No change*, and *Only
new* unticks and hides the rows already in the plan, so nothing there changes.
A new row whose feature is already in the plan still goes under it.

**Adding to a plan.** Into this plan, a feature or objective the file names
goes into the plan's one with the same ticket key, or the same name when only
one has it, wherever it sits; nothing new is made for it. When the file has tasks with
no feature, *Tasks with no feature go in* offers the plan's features first
(the feature selected in the plan, if any, is picked) or a new feature you
name; *Features with no objective go in* does the same for objectives. They
show only when the file has such rows. A name that two of the plan's features
share can't be placed on its own: its rows say *Pick a feature* and stay
unticked until you pick one. The summary says where things go, for example
*Will add 12 tasks to 1.2 Source connectors. No objectives or features
created.* One Undo takes the whole import back.

**To Jira.** *More* > *Download for Jira (CSV)* saves
`relyk-chains-<plan name>-jira.csv` for Jira's CSV importer. Rows come parents
first. *Issue Id* numbers each row and *Parent* holds the parent's Issue Id:
objectives are written as *Initiative*, features as *Epic*, tasks as *Task*.
Each finish-to-start dependency is an *Outward issue link (Blocks)* on the
item that must finish first. Owners go in *Assignee*. Dates go in *Start date*
and *Due date* as `yyyy-MM-dd`, so set that date format in the importer.
Releases go in *Fix Version/s*. In the importer, map *Parent* to Parent and
the Blocks columns to the *Blocks* link. Leave *Issue key* and *Relyk Chains id*
unmapped; they let the app match the file if you import it back.

Jira can't hold some of the plan. Those parts are written as follows:

- Steps, lag, start-to-start, finish-to-finish and start-to-finish links,
  link notes and blocked links: listed as text at the end of the description,
  under `-- Relyk Chains --`. They are not Jira links.
- Milestones and external dependencies: plain *Task* rows labelled
  `relyk-milestone` or `relyk-external`, with their team and ticket in the
  description. Importing the file back turns them into milestones and
  externals again.
- Feature and objective status: worked out from their tasks.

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

## Backups

The server copies `planner.db` to `<data>/backups/planner-YYYY-MM-DD.db` at
startup and then hourly if today's copy is missing, keeping the newest 14
(`--backups`). To make one by hand, copy `planner.db` while the server is
stopped, or use *Settings* > *Plans and storage* > *Back up every plan* while it runs. In Docker:
`docker cp relyk-chains:/data/planner.db ./relyk-chains-backup.db`.
Integration tokens are not in `planner.db` or its backups but in
`<data>/secrets.json`; copy that too when moving the data folder.

## Moving to a team server later

**With Keycloak?** [docs/HOSTING.md](docs/HOSTING.md) walks through one shared
server with Keycloak sign-in, step by step, with systemd units, backups and
upgrades. To try it on a laptop first, see
[deploy/keycloak-demo](deploy/keycloak-demo/README.md).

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
  See [docs/HOSTING.md](docs/HOSTING.md) for making it end the Keycloak session
  too.

Sign-in names are shown as the proxy sends them. To show `alex@agency.mil` as
"Alex Kim", pass `--users users.json` (or `PLANNER_USERS`) with one entry per
person; capitals in the sign-in name don't matter, and anyone not listed keeps
their sign-in name. Restart the server after changing the file.

Or let the proxy send names: with `--name-header X-Forwarded-Name` (or
`PLANNER_NAME_HEADER`), each person's display name comes from that header when
they sign in, and follows changes there. A name set in *People & teams* (or in
`--users`) wins over it. [docs/HOSTING.md](docs/HOSTING.md) shows the
oauth2-proxy settings for Keycloak.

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

## Development

Start with [AGENTS.md](AGENTS.md); it's the guide for people and coding
agents alike. Then read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
[docs/DECISIONS.md](docs/DECISIONS.md) and [docs/BACKLOG.md](docs/BACKLOG.md).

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
Chains. The screenshot comparison is in [web/README.md](web/README.md).

## API

All JSON. Send `X-User: <name>` (URL-encoded) to attribute changes; with
`--trust-user-header` the server uses that header instead, answers 401 to any
request but `/api/health` without it, and ignores `X-User`. The server
answers only to a `Host` that is an IP address, `localhost`, this machine's
name or one in `--allowed-hosts` (403 otherwise). Writes (POST, PUT, PATCH,
DELETE) must send `Content-Type: application/json` (415 otherwise), and one
whose `Origin` is `null` or matches neither its `Host` nor those names gets
403. Malformed plan data (for example `items` that isn't a list) or a
non-integer `base_rev` gets 400.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Server check: `{ok, version, timezone, today}` (`today` is `YYYY-MM-DD` in the server's `--timezone`), plus `signin: true` and `user` (the signed-in name, or `null`) with `--trust-user-header` or `--demo-users`; with `--demo-users` also `demo: {team, people, seeded}` |
| GET | `/api/plans?archived=1` | List plans (archived ones with the flag) |
| POST | `/api/plans` | Create `{name, data}` or copy `{copy_from}` |
| GET | `/api/plans/{id}` | Plan with data and `rev` |
| PUT | `/api/plans/{id}` | Save `{data, base_rev}`; 409 `{rev, updated, updated_by}` if someone saved first. If only view state changed (tab, collapsed rows, timeline), it is kept without a new rev or version and the reply is `{rev, updated, unchanged: true}`, where `rev` is your `base_rev` |
| PATCH | `/api/plans/{id}` | `{name}`, `{archived: true/false}` or, behind a sign-in, `{team: id or null}` |
| DELETE | `/api/plans/{id}` | Delete an archived plan for good |
| GET | `/api/plans/{id}/versions` | Version list |
| POST | `/api/plans/{id}/versions` | Named version `{note, base_rev}`; 409 if `base_rev` is given and stale |
| GET | `/api/plans/{id}/versions/{vid}` | One version's data |
| POST | `/api/plans/{id}/restore` | Restore `{version_id}` |
| GET | `/api/plans/{id}/changes?item=&limit=&before=` | Change log |
| GET | `/api/export` | Every plan, for backup `{exported, version, plans}`; for an admin behind a sign-in also `team_data` (people with their own floating holiday allowance, teams, OOO with its type and `days`, holiday changes, everyone's floating holiday allowance, sprints and capacity, named by team name, sign-in id and sprint dates) when there is any |
| GET | `/api/me` | Behind a sign-in: `{signin: true, person, team, can_create_team, modules}`; without one `{signin: false, person: null, team: null}` |
| GET / PATCH | `/api/modules`, `/api/modules/{id}` | Behind a sign-in: each module `{id, name, description, on, locked}`, the Calendar with `options: {half_day_pto}`. Admins: `{on}` turns a module on or off; `{half_day_pto}` on `calendar` allows half-day PTO (#202, off until set) |
| GET | `/api/search?q=&limit=&exclude=` | Search: `{plans, items, items_total, people}`; plans by name, items in every live plan (up to `limit`, default 50, at most 500; `exclude` skips one plan id) each `{plan, plan_name, id, type, name, …, snippet}`, and behind a sign-in the people you may see `{id, name, team_id}`; 400 when the query is too long |
| GET | `/api/people?limit=&offset=&filter=&team=&q=` | Behind a sign-in: everyone listed (the admin's list settings may hide inactive or unmapped people), `{id, login, name, team_id, role, ext_id, created, rev, last_seen, can}`, plus `capacity_pct` for those who may change it; `can` lists what you may change (`name`, `team`, `role`, `capacity`). With `limit` (at most 200), one page `{people, total, offset, limit, team, counts}`, `filter` `team`, `none` or `all` and `q` matching name or sign-in id. 404 without a sign-in |
| PATCH | `/api/people/{id}` | `{name, team_id, role, capacity_pct, rev}` (any of them; `capacity_pct` 1 to 100, or null for 100); 403 when your role doesn't allow it, or to move someone in or out of a team that follows its group; 409 `{error: "conflict", rev, updated_by, current}` when `rev` is not the stored one |
| GET / POST | `/api/teams` | Behind a sign-in: teams `{id, name, size, ext_id, created, rev, group, pm_group, source, follows, can}` (`can`: `rename`, `delete`, `map`; `follows`: its members come from its group) / add one `{name}` (admins, 201) |
| GET / PATCH | `/api/teams/settings` | Behind a sign-in: who *People & teams* lists `{inactive_days, mapped_only, groups}` (`groups`: the server reads `--groups-header`). Admins change `{inactive_days}` (0, off, to 3650) and `{mapped_only}` |
| PATCH / DELETE | `/api/teams/{id}` | Change `{name, group, pm_group, source, rev}` (any of them; the name for its PM or an admin, the groups and `source` `chains` or `group` for admins only, `source: "group"` needing `--groups-header`) / delete `{rev}` (admins); its people and plans are left with no team; 409 as for people |
| POST | `/api/team/restore` | Admins: restore an export's `{team_data}`, matching teams by name, people by sign-in id, OOO by person and days, sprints by team and dates, and updating them instead of adding copies; OOO or a sprint overlapping a different one is skipped. Returns counts per kind and `summary` ("5 people, 1 team, 8 OOO entries, …"); *Import* calls it for a backup that has `team_data` |
| GET | `/api/team/changes?since=` | Behind a sign-in: the change counter `{seq, changes}`; with `since`, the changes you may see after it (`{seq, at, kind, record_id, team_id}`) |
| GET | `/api/team/history?team=&limit=&before=` | A team's changes, newest first, for its PM or an admin (every team's without `team`): `{seq, at, by, kind, record_id, team_id, before, after, summary}`; 403 for anyone else |
| GET | `/api/ooo?from=&to=&team=&year=` | Behind a sign-in: your team's calendar (an admin may name any `team`) from `from` to `to` (at most 366 days; default today): `{team_id, today, from, to, out_soon, out_today, people, ooo, floating, half_days}`, `people` with `can_edit`, `ooo` entries `{id, person_id, start, end, note, days, rev, workdays}` (`days`: each working day `{day, type, from, to, half}`, `type` `ooo` (part of the day, `from` and `to` as `HH:MM`), `pto` (`half` `am` or `pm` for a half day, #202) or `holiday`; `workdays`: its working days, weekends and the team's holidays left out); `half_days`: whether an admin allows half-day PTO; `out_soon` (#206): who in your own team is out in the next ten working days `{from, to, people, holidays}`, each person `{person_id, name, spans}` with their PTO and Holiday days as stretches `{start, end, days}` (a weekend or holiday between days off doesn't split one), today's absentees first, and the team's holidays `{date, name}` in the window; `worked` `[{person_id, day}]`, the federal holidays in the range each person worked (#208); `bank` `{year, default, banking, can_set_default, people, reminder}` (`banking`: the Holiday banking rule, #222): the Holiday banks you may see for `year` (default `from`'s year), each `{person_id, name, year, federal, floating, own, size, federal_used, other_used, used, left, can_set}` (`federal`: that year's federal holidays less any an admin turned off, each `{date, name, worked}` with `worked` `{by, at}` or null; `size` = federal + `floating`; `used` = federal not worked + Holiday days on other days; yours, or as a PM or admin the team's), and from 1 November `reminder` `{year, by, people}`, who still has Holiday days left this year |
| GET | `/api/ooo/out` | Behind a sign-in, with the Calendar on: what the page needs to flag tasks whose owner is out (#200): `{on, today, sprint, people, out}`. `on` is the Calendar's *Flag tasks whose owner is out* option (when off, the lists are empty); `people` `[{id, name, login}]` are those you may see, for matching owners; `out` `[{person_id, start, end}]` are runs of PTO or Holiday days from today for a year (part-day OOO doesn't count); `sprint` `{name, start, end}` is your team's current sprint, or null |
| POST | `/api/ooo` | Add time off `{person_id, start, end, note, days, type}` (`person_id` defaults to you; `days` as above for any working days, quarter hours with `from` before `to` for OOO and no times for PTO and Holiday, and `half` `am` or `pm` for a half PTO day when an admin allows half days (#202; 4 h, 0.5 SP); working days it leaves out take `type`, `pto` or `holiday`, default `pto`); yourself, your team's PM or an admin; 400 when it overlaps that person's time off, when a day is bad, when it adds a half day while half days are off, or when Holiday days would use more than the person's Holiday bank has left that year (#208). This and the changes below return `capacity`: each sprint whose available SP it moved `{sprint_id, sprint, planned_sp, from, to}` |
| POST / DELETE | `/api/ooo/worked` | `{person_id, day}` (`person_id` defaults to you): mark a federal holiday worked (#208), a working day for that person and back in their bank / take that back, booking it as Holiday again (400 when their bank is full); yourself, your team's PM or an admin; returns their bank, `worked` and `capacity`. Marking is refused (400) when Holiday banking (#222) is off, or is "after" and the day hasn't passed or had time off |
| PATCH / DELETE | `/api/ooo/{id}` | Change `{start, end, note, days, type, rev}` (any of them; new dates without `days` keep each day's type, a move shifting them and new days taking the nearest day's; `type` alone sets every working day; new Holiday days are checked as for adding) / delete `{rev}`; 403 as for adding; 409 as for people |
| GET / POST / DELETE | `/api/feed` | Behind a sign-in: whether you have a calendar feed `{on, created, path: null}` (only the token's hash is kept) / make a new address, the only reply with its `path`, which turns the old one off / turn it off (#205) |
| GET | `/feed/{token}.ics` | The calendar feed (#205): an iCalendar file of the token owner's team's time off from 90 days back to a year ahead (PTO and Holiday days as all-day events, part-day OOO as timed events in UTC) and the team's holidays. Needs no sign-in header: the token is the key. 404 for an unknown token, without a sign-in proxy, or while the Calendar module is off |
| GET / POST | `/api/poker` | Behind a sign-in, with Scrum poker on (#157): the live sessions `{live, sessions, archived}`, each `{id, name, here, stories, done}`; `archived` is the last 50 ended sessions, newest first, each `{id, name, created, ended, stories, done, points}` (Unix seconds; `points` sums the agreed estimates) / start one `{name}` (201, you join it). Sessions are kept in memory only, never stored |
| GET | `/api/poker/{id}?rev=` | The session as you see it `{id, name, rev, here, revealed, current, started_ago, ends_in, options, deck, auto, stories, people}` (and you're in it for 20 seconds); `ends_in` is the vote timer's seconds left by the server's clock, and a timer that ran out reveals on this request; before the reveal others' votes are only `voted: true`. With the current `rev`: `{rev, unchanged: true}`. 404 *Session not found* once it ended |
| POST | `/api/poker/{id}/join` · `/leave` · `/watch {on}` · `/vote {card}` · `/reveal` · `/revote` · `/skip` · `/save {sp}` · `/next` · `/undo` · `/options {timer, auto_reveal, deck, auto_point}` · `/end` · `/current {story}` | Anyone signed in, any team. `card`: one of the session's `deck` or `null` (409 after the reveal); `options` (decision 96): `timer` 0 or 10–3600 seconds, `deck` `fib`, `modfib` or `pow2` (restarts the round), `auto_point` `off`, `same` or `near`; a consensus reveal saves its value as `auto {sp}` (decision 97), `undo` puts back what the story and task had; `save` (409 before the reveal) sets `sp` (0 to 999 in halves) on the story and, for a plan task, its Story points through a normal save, then moves to the next story. Each returns the session |
| GET | `/api/poker/archive/{id}` | An ended session, read-only (decision 98): `{id, name, created, ended, stories}`. 404 *Session not found* once it fell off the last 50 or the server restarted |
| POST / PUT / DELETE | `/api/poker/{id}/stories` · `/stories/{story}` | Add `{stories: [...]}`, each `{title, desc}`, `{key}` or `{plan, item, code, step}` (a plan story must be a task) / reorder `{order}` (every story id once) / remove one; `POST /stories/remove {ids}` removes several |
| GET | `/api/holidays?year=` | Behind a sign-in: the year's team holidays `{year, holidays, federal, overrides, can_edit}`: `holidays` the days off (`{date, name}`), `federal` the 11 US federal holidays on their observed dates with `off` (the id of the change that turned it off, or null), `overrides` the admins' changes `{id, date, name, kind, rev}` |
| POST | `/api/holidays` | Admins: `{kind: "off", date}` turns that year's observed federal holiday off; `{kind: "add", date, name}` adds a day off for everyone |
| DELETE | `/api/holidays/{id}` | Admins: undo a change `{rev}` (turn the holiday back on, or remove the added day); 409 as for people |
| PUT | `/api/floating/default` | Admins: `{allowance}`, the floating holidays in everyone's Holiday bank per calendar year (0 to 50; 1 until set) |
| PUT | `/api/floating/banking` | Admins: `{mode}`, Holiday banking (#222): `off`, `any` (until set) or `after` (full days once the date has passed); the calendar's `bank.banking` |
| PUT | `/api/floating/people/{id}` | The person's PM or an admin: `{allowance}` for that person alone, or `null` for everyone's; returns their Holiday bank this year |
| GET | `/api/timeoff?team=&year=` | Behind a sign-in (#210): the Time off tab for `year` (default this year): `{year, today, team_id, can_edit, settings: {rate, rates, carry, start, day_hours}, paydays: {done, total, next}, rows, totals, banner}`. A row per person `{person_id, name, joined, can_edit, start, rate, custom, accrued, taken, taken_days, adjusted, balance, booked, booked_days, projected, payout, carries, neg_carry, paydays_done, paydays_left, lines, holiday}` (PTO in hours; `lines`: the ledger; `holiday`: their Holiday bank). A PM gets their team, an admin any `team`, a member only their own row (`totals` and `banner` null). The first read after Dec 31 records each person's payout over the carryover limit and carryover, once |
| POST | `/api/timeoff/check` | `{person_id, days, half, id}`: what booking PTO on `days` does (`half`: those that are half days, 4 h each): `{check: {on, hours, before, after, short}, name}` (the balance on the first day, accrual by then included; `id`: the entry being changed). Anyone who may book for the person |
| POST | `/api/timeoff/ledger` | The person's PM or an admin: `{person_id, kind, day, hours, note}`, `kind` `adjust` (hours added, negative to take; a note is required) or `set` (the balance as of `day`, from HR); returns their row |
| POST | `/api/timeoff/redo` | The person's PM or an admin: `{person_id, year}`: record that year's end (payout and carryover) again; 400 when it isn't recorded yet or the next year's starting balance came from HR; returns their row |
| PUT | `/api/timeoff/settings` | The team's PM or an admin: `{team, rate, carry, start}`: the default rate in hours per pay day (from the next pay day), the carryover limit, the day starting balances apply from |
| PUT | `/api/timeoff/people/{id}` | The person's PM or an admin: `{rate, joined, start_balance, year}`: their own rate (`null`: the team's; from the next pay day), start date (`null`: none), starting balance for `year`; returns their row |
| GET | `/api/sprints?team=` | Behind a sign-in: your team's sprints in date order (an admin may name any `team`) `{team_id, can_edit, sprints}`, each `{id, team_id, name, start, end, ext_id, board_id, rev, workdays}` (`workdays`: Mon–Fri minus the team's holidays); 403 for another team |
| POST | `/api/sprints` | The team's PM or an admin: add `{team_id, name, start, end, ext_id, board_id}` (`team_id` defaults to yours; the ids are optional tracker ids); 400 when it overlaps another of the team's sprints |
| PUT / DELETE | `/api/sprints/cadence` | The team's PM or an admin: repeat sprints `{team_id, weeks, first, pattern, first_n, ahead, rev}` (`weeks` 1 to 4, `first` the first start date, `pattern` a name with `{n}`, `first_n` default 1, `ahead` default 3) / stop repeating `{team_id, rev}`; changing it removes repeating sprints that haven't started. Returns the `/api/sprints` list |
| GET / PATCH / DELETE | `/api/sprints/{id}` | Read one / change `{name, start, end, ext_id, board_id, rev}` (any of them) / delete `{rev}` with its SP; 403 as for adding; 409 as for people |
| GET | `/api/capacity?sprint=` | Behind a sign-in, for the sprint's team: `{sprint, ended, can_edit, rows, totals}`, a row per person `{person_id, name, in_team, planned_sp, base_sp, completed_sp, ext_id, rev, ooo_days, worked_days, available_sp, flag}` (`ooo_days`: their days off in the sprint, PTO and Holiday working days; part-day OOO doesn't count; `worked_days`: federal holidays in it they worked, each a working day more than the team's (#208); for a member, others' `completed_sp` is null; `available_sp`: full SP (`base_sp`, else `planned_sp`) less `ooo_days` plus `worked_days`, never below 0; `flag`: `open` when planned is above available, `ack` while kept anyway, `""` otherwise, and always `""` once the sprint has ended) and `totals` `{planned_sp, available_sp, completed_sp, flagged}`. `/api/sprints` gives each sprint its `totals` too |
| PATCH | `/api/capacity/{sprint}/{person}` | The team's PM or an admin: set `{planned_sp, completed_sp, ext_id, rev}` (any of them; SP 0 to 999 in halves, or null); with `resolve: true` (Accept or Edit on a flag) a new planned SP keeps the full SP that available is counted from, as does any later planned SP at or below it; 409 as for people |
| POST / DELETE | `/api/capacity/{sprint}/{person}/ack` | The team's PM or an admin: keep a flagged plan anyway at today's OOO days (400 when nothing is flagged) / take that back. A change to the OOO days re-raises it |
| GET | `/api/velocity?team=` | The team's PM or an admin (403 for anyone else): each person's planned and completed SP over the team's last 8 ended sprints, oldest first: `{sprints, people}`, `sprints` `{id, name, start, end}`, `people` `{person_id, name, in_team, sprints: [{planned_sp, completed_sp}]}`. The team's totals per sprint come with `/api/sprints` |
| POST | `/api/capacity/{sprint}/copy` | The team's PM or an admin: copy each team member's planned SP from the sprint before; returns the table with `copied_from` |
| GET | `/api/pis?team=` | Behind a sign-in: the team's PIs (#227) `{team_id, can_edit, pis}`, each `{id, team_id, name, ext_id, rev, sprint_ids, ip_sprint_id, start, end, workdays}` in date order (`start`, `end` null with no sprints); also in `/api/sprints` as `pis`, with each sprint's `pi_id`; 403 for another team |
| POST | `/api/pis` | The team's PM or an admin: add `{team_id, name, ext_id, sprint_ids, ip_sprint_id}` (all but `name` optional); the sprints must be the team's and follow each other (one in another PI moves); `ip_sprint_id` one of them |
| GET / PATCH / DELETE | `/api/pis/{id}` | Read / change `{name, ext_id, sprint_ids, ip_sprint_id, rev}` (any of them) / delete `{rev}`, keeping its sprints; 403 as for adding; 409 as for people |
| GET | `/api/pis/{id}/capacity` | Behind a sign-in, for the PI's team: `{pi, can_edit, tables}`, each of its sprints' `/api/capacity` table in date order |
| GET | `/api/integrations` | `{enabled, admin, admin_ok, admin_locked, admin_from, items}`: `admin_from` is `flag`, `file` or `env`, where the admin token was set; `admin_locked` is true while this computer is locked out after too many wrong tokens (a settings PUT then gets 429); each tracker's settings (with `deployment`, `deployments`) and `has_token`, never the token |
| PUT | `/api/integrations/{kind}` | Save settings (`enabled`, `deployment` `cloud`/`server`, `base_url`, `email`, `token`, `can_write`, `can_create`, `interval`, …); needs `X-Admin-Token`. Jira also takes `sp_field` (the story points field) and `boards` `{team_id: board id or ""}`, and returns every team's board in `boards`. Cloud refuses `insecure`, `allow_http` and `ca_file` |
| POST | `/api/integrations/{kind}/test` | Try the saved settings; 409 while the integration is off |
| GET | `/api/integrations/jira/sprints?team=` | Behind a sign-in, for someone who can see the team: its Jira sprint sync (#201) `{team_id, enabled, board_id, can_sync, ts, error, error_ts, created, updated, filled, unmatched, skipped, pending}`; `pending` lists, for the PM, each Jira value that differs from Chains now `{sprint_id, sprint, field, person_id?, name?, have, jira}`; `unmatched` the Jira assignees no team member matches `{sprint, who, sp}` |
| POST | `/api/integrations/jira/sprints` | The team's PM or an admin, `{team_id}`: sync the team's sprints and completed SP from its board now; 409 without a board, 502 with Jira's error, 429 right after another |
| POST | `/api/integrations/jira/sprints/accept` | The team's PM or an admin, `{team_id, sprint_id, field, person_id?}`: take Jira's value for one pending difference (`name`, `start`, `end` or `completed_sp`) |
| GET / POST | `/api/plans/{id}/sync` | Last cached pull for the plan's link / pull now |
| POST | `/api/plans/{id}/push` | `{changes, create}`; 403 unless writing is allowed |
