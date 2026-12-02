# Relyk Chains

Relyk Chains is an offline dependency planner: objectives, features and tasks
laid out by typed dependencies (FS, SS, FF, SF), with milestones, external team
dependencies, releases, dates, a Grid view and a Gantt view. Plans, every saved
version and a change log live in one SQLite file on disk.

Nothing is downloaded at install or run time. The server uses only the Python 3
standard library (3.8 or newer), and the page uses system fonts and no outside
scripts.

## Air-gapped / offline install

The only thing the machine needs is Python 3.8 or newer (Windows: the offline
installer from python.org). Nothing else is downloaded, ever.

1. **Copy**: on a connected machine, run `python3 scripts/make-bundle.py` (or
   take the zip from a release). Carry `relyk-chains-<version>.zip` across on a
   USB stick and unzip it anywhere.
2. **Run**: double-click `start.bat` on Windows, or run `./start.sh` on macOS
   and Linux.
3. **Open**: your browser opens http://localhost:8080 by itself. Plans are saved
   in `data/planner.db` in that folder.

No Python at all? Open `static/index.html` in a browser. It works for one person,
but plans stay in that browser and there is no version history.

To keep it running in the background, starting by itself:

- **Linux**: `deploy/relyk-chains.service` (systemd, system or user; steps inside).
- **Windows**: double-click `deploy/install-windows-task.bat` (Task Scheduler, no admin).
- **macOS**: `deploy/com.relyk.chains.plist` (launchd; steps inside).

## Options

`python3 server.py` takes these; `start.sh` and `start.bat` pass them along.

| Flag | Variable | Default | What it does |
|---|---|---|---|
| `--port` | `PLANNER_PORT` | `8080` | Port to listen on |
| `--host` | `PLANNER_HOST` | `127.0.0.1` | `0.0.0.0` lets other machines connect |
| `--data` | `PLANNER_DATA` | `./data` | Folder that holds `planner.db` |
| `--coalesce` | `PLANNER_COALESCE_SECONDS` | `120` | Autosaves from one person within this many seconds of the version's first save are grouped into one version |
| `--backups` | `PLANNER_BACKUPS` | `14` | Daily copies of `planner.db` to keep in `<data>/backups/` (`planner-YYYY-MM-DD.db`); `0` turns them off |
| `--allowed-hosts` | `PLANNER_ALLOWED_HOSTS` | *(none)* | Comma list of extra host names the server answers to, such as the name a reverse proxy serves it under. IP addresses, `localhost` and this machine's own name always work; `*` turns the host check off |
| `--open` | | off | Open the app in the default browser (the start scripts turn it on when there is a desktop) |
| `--integrations` | `PLANNER_INTEGRATIONS=1` | off | Allow live links to Jira (see *Integrations*). Without it the server never calls another system |
| `--integrations-admin-token` | `PLANNER_INTEGRATIONS_ADMIN_TOKEN` | *(none)* | Required with `--integrations` (8+ characters; the server won't start without it). Changing integration settings, including turning writing on, needs this token |
| `--integrations-pull-timeout` | `PLANNER_INTEGRATIONS_PULL_TIMEOUT` | `120` | Seconds one sync may take in total before the server gives up on it |
| `--integrations-sync-gap` | `PLANNER_INTEGRATIONS_SYNC_GAP` | `30` | Seconds between two *Sync now* presses for the same issues |

Opening `static/index.html` straight from disk also works, but then plans are
kept only in that browser and there is no version history.

## Run it in Docker

```sh
docker compose up -d --build     # http://localhost:8080
```

The image is `python:3.12-alpine` plus `server.py` and `static/`, running as a
non-root user. Data lives in the `planner-data` volume (the name is from before
the rename, so existing data carries over). On an air-gapped network:

1. On a connected machine: `docker build -t relyk-chains:1.0.0 .` then `docker save relyk-chains:1.0.0 -o relyk-chains.tar`.
2. Carry `relyk-chains.tar` across and run `docker load -i relyk-chains.tar`.
3. `docker run -d --restart unless-stopped -p 127.0.0.1:8080:8080 -v planner-data:/data --name relyk-chains relyk-chains:1.0.0`

If your registry already has an approved Python image, build against it instead:
`docker build --build-arg BASE_IMAGE=<your-python-image> -t relyk-chains:1.0.0 .`

## What it keeps

- **Plans**: listed in the left sidebar. New, duplicate, archive and restore.
- **Versions**: every save. One person's autosaves within two minutes merge into
  one version; *Save version* at the top of the History panel makes a named
  one. Any version can be restored (the state before is kept too) or downloaded.
- **Change log**: one line per changed field, with who and when. Each item's
  editor has its own *Change history*.
- **Names**: set *Your name* in the account menu (the round button at the top
  right). It is sent with each save and shown in history.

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
  address plus the key, opening in a new tab. An item's *Link override* takes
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

Everything goes through files; the app never talks to Jira itself, so it still
works on a network with no Jira access.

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

Issues with no epic go under *Ungrouped*. Before you import, the dialog lists
what it will create and what it will leave out and why, such as Sprint,
Priority, estimates and other link types, which have no place in a plan.

**Importing again.** Choose *Import into* > *This plan* to bring a newer export
into a plan you already have. Items are matched by ticket key (or, for files
the app wrote, by its own id), so they are updated rather than copied. Matched
items take the file's names, owners, dates, status and release, and gain any
new links. They are not moved to another feature or objective, and items that
are not in the file are left alone.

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
python3 server.py --integrations --integrations-admin-token 'pick-a-long-secret'
```

- **The server makes every call, never the browser.** Without `--integrations`
  it makes none; *Settings* > *Integrations* says how to turn them on (and,
  opened from disk, that they need the server).
- **Set it up in *Settings* > *Integrations* > *Jira*** (unlock first, see
  below). Pick the deployment with the tabs, **Cloud** or **Data Center/Server**;
  only that one's fields show and are used. Cloud: your site's
  `https://<site>.atlassian.net` address (typed, there is no default), the
  account's email and an Atlassian API token; it always uses checked https.
  Data Center/Server: your Jira's `https://` base URL and a personal access
  token, plus, for an in-house certificate authority, a CA bundle path on the
  server; *Allow self-signed certificates* and *Allow plain http://* are for
  test setups only. The other tab's values stay saved for switching back. The
  token is kept in `planner.db` on the server and never sent back to a browser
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
token: `--integrations` without `--integrations-admin-token` (or
`PLANNER_INTEGRATIONS_ADMIN_TOKEN`) won't start. Settings that send data out
of the network (address, token, allowed projects, certificates, writing) can
only be changed by whoever runs the server: *Settings* > *Integrations* shows
**Locked** until that token is typed in *Unlock to change settings*, then
**Unlocked** with a *Lock* button; it is kept for that browser tab only. The
token is case-sensitive, and a wrong one says whether the server took it from
its start command or its environment. Everyone who can open
the app can sync (read) the allowed projects, and, once an admin allowed
writing, send changes to issues their plan synced; every send is in History
under the name they gave, which nothing checks. Anyone with the admin token, or
with access to the server's disk (`planner.db` and its backups hold the
tracker tokens), controls the integration.

## Backups

The server copies `planner.db` to `<data>/backups/planner-YYYY-MM-DD.db` at
startup and then hourly if today's copy is missing, keeping the newest 14
(`--backups`). To make one by hand, copy `planner.db` while the server is
stopped, or use *Settings* > *Plans and storage* > *Back up every plan* while it runs. In Docker:
`docker cp relyk-chains:/data/planner.db ./relyk-chains-backup.db`.

## Moving to a team server later

The data already records who made each change, and saves check for conflicts:
if someone else saved first, you choose to load their copy or keep yours (both
stay in history). To share it:

1. Run with `--host 0.0.0.0` (or change the compose port to `"8080:8080"`).
2. Put it behind your usual reverse proxy for TLS and sign-in. Relyk Chains has
   no login of its own yet; it trusts the name each person enters. Start the
   server with `--allowed-hosts <the name people type>` (for example
   `--allowed-hosts planner.corp`), or it will refuse requests that arrive
   under that name.

## Development

Start with [AGENTS.md](AGENTS.md); it's the guide for people and coding
agents alike. Then read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
[docs/DECISIONS.md](docs/DECISIONS.md) and [docs/BACKLOG.md](docs/BACKLOG.md).

```sh
python3 server.py --port 8090 --data .data-dev   # a dev copy that never touches data/
python3 -m unittest discover -s tests -v         # API tests, no installs
cd tests/ui && npm install && npm test           # optional UI smoke test (Node 18+)
```

## API

All JSON. Send `X-User: <name>` (URL-encoded) to attribute changes. The server
answers only to a `Host` that is an IP address, `localhost`, this machine's
name or one in `--allowed-hosts` (403 otherwise). Writes (POST, PUT, PATCH,
DELETE) must send `Content-Type: application/json` (415 otherwise), and one
whose `Origin` is `null` or matches neither its `Host` nor those names gets
403. Malformed plan data (for example `items` that isn't a list) or a
non-integer `base_rev` gets 400.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Server check |
| GET | `/api/plans?archived=1` | List plans (archived ones with the flag) |
| POST | `/api/plans` | Create `{name, data}` or copy `{copy_from}` |
| GET | `/api/plans/{id}` | Plan with data and `rev` |
| PUT | `/api/plans/{id}` | Save `{data, base_rev}`; 409 `{rev, updated, updated_by}` if someone saved first. If only view state changed (tab, collapsed rows, timeline), it is kept without a new rev or version and the reply is `{rev, updated, unchanged: true}`, where `rev` is your `base_rev` |
| PATCH | `/api/plans/{id}` | `{name}` or `{archived: true/false}` |
| DELETE | `/api/plans/{id}` | Delete an archived plan for good |
| GET | `/api/plans/{id}/versions` | Version list |
| POST | `/api/plans/{id}/versions` | Named version `{note, base_rev}`; 409 if `base_rev` is given and stale |
| GET | `/api/plans/{id}/versions/{vid}` | One version's data |
| POST | `/api/plans/{id}/restore` | Restore `{version_id}` |
| GET | `/api/plans/{id}/changes?item=&limit=&before=` | Change log |
| GET | `/api/export` | Every plan, for backup |
| GET | `/api/integrations` | `{enabled, admin, admin_ok, admin_from, items}`: `admin_from` is `flag` or `env`, where the admin token was set; each tracker's settings (with `deployment`, `deployments`) and `has_token`, never the token |
| PUT | `/api/integrations/{kind}` | Save settings (`enabled`, `deployment` `cloud`/`server`, `base_url`, `email`, `token`, `can_write`, `can_create`, `interval`, …); needs `X-Admin-Token`. Cloud refuses `insecure`, `allow_http` and `ca_file` |
| POST | `/api/integrations/{kind}/test` | Try the saved settings; 409 while the integration is off |
| GET / POST | `/api/plans/{id}/sync` | Last cached pull for the plan's link / pull now |
| POST | `/api/plans/{id}/push` | `{changes, create}`; 403 unless writing is allowed |
