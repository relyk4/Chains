# Architecture

How Relyk Chains is built: the server, the page, how data flows between them,
and how steps, states and dates are computed. `web/ARCHITECTURE.md` holds the
page's coding conventions (reading and changing state, Radix patterns, markup,
adding checks); `docs/DESIGN.md` the look.

## Repository layout

```
server/                The server in TypeScript on Bun (below)
shared/                Pure modules imported by server/ and web/ (each with a *.test.ts):
  dates.ts             Plain days and working days (holidays, OOO, today in a zone, pay days)
  timeoff.ts           Time off types per day (OOO times, PTO, Holiday): an entry's days, checks, tallies (#207)
  plan.ts              Plan constants: VIEW_KEYS, MAX_SP
  search.ts            Search's query language and matching rule (#242)
  pto.ts               PTO as an hours balance: the year, the booking check (#210)
  cadence.ts           Repeating sprints: a cadence's slots (#203)
  capacity.ts          Suggested planned SP (#204)
  ownerout.ts          Tasks whose owner is out (#200)
  whosout.ts           Who's out in the next ten working days (#206)
web/                   The page: React 19 + TypeScript, Radix primitives (web/ARCHITECTURE.md)
  src/model/           Pure TypeScript: the plan model, compute, link routing, import, export, live sync; the server
                       reads plans with it too (server/planmodel.ts, decision 190)
  src/state/           The store, hooks, actions, sizes, sideways scrolling, the HTTP API, preferences
  src/surfaces/        One component per surface (map, Grid, Gantt, editor, History…)
  src/ui/              Shared pieces: dialog shell, menus, icon, small controls
  src/styles/          All styles: Radix scales, tokens, then one file per part (docs/DESIGN.md)
  scripts/build.ts     Bun.build → web/dist; scripts/radix.ts generates src/styles/radix.css
  dist/                The build the server serves and embeds (gitignored)
scripts/build.ts       Builds web/dist, then the five binaries and SHA256SUMS into dist/ (gitignored)
scripts/start-issue.sh Branch for an issue (AGENTS.md)
data/                  Live data (planner.db, backups/). Gitignored. Never touch.
server/**/*.test.ts    Unit tests for the server's internals (bun test)
shared/**/*.test.ts    Unit tests for the shared modules (bun test)
web/test/              Golden tests (the TS model against the classic model frozen in web/test/classic/), style tests
tests/api/             The API contract suite: black-box HTTP tests against the server as a subprocess, with fake trackers (bun test; dev-only)
tests/ui/smoke.mjs     jsdom smoke test of the page against a real server (dev-only, npm): summary, filters, the map, menus
tests/ui/smoke-more.mjs  Its second half, run alongside: Grid, Gantt, Board, plan list, settings, imports, logs
tests/ui/smoke-team.mjs  The same with demo sign-in, as several people: People & teams, the Calendar
tests/ui/smoke-item.mjs  An item's own page: ways in and out, its address, its sections
tests/ui/smoke-news.mjs  What's new: the corner card, the list, what is read, every step of every tour
tests/ui/smoke-lists.mjs  How many rows the Grid, Backlog and Gantt draw on 1,000 items (big-plan.mjs), against limits
tests/ui/smoke-page.mjs  The page smoke.mjs, smoke-more.mjs, smoke-item.mjs and smoke-news.mjs load, and their pass/fail report
tests/ui/lib.mjs       Their shared server start, field helpers and condition waits (settle, saved, until)
tests/tls/             A test CA and key, so the API suite's fake trackers can serve HTTPS
tests/visual/pictures.ts  Takes What's new's pictures into web/pictures (dev-only; webp.ts writes the moving ones)
tests/visual/shoot.ts  Screenshot comparison between two servers (dev-only)
deploy/                systemd unit, launchd plist, Windows logon task
deploy/keycloak-demo/  Keycloak and oauth2-proxy on one machine, to try sign-in (docs/KEYCLOAK.md)
docs/                  This file, DECISIONS.md, BACKLOG.md, DESIGN.md, design-gallery.html, HOSTING.md (running,
                       options, sign-in, integrations), KEYCLOAK.md (a team server with Keycloak), API.md (the HTTP API), GUIDE.md (user features),
                       screenshots/ (a folder of screenshots per feature PR)
Dockerfile, docker-compose.yml
```

## How data flows

1. The browser loads `index.html`, `app.js` and `app.css` from the server
   (`server/static.ts`). `web/src/main.tsx` mounts `<App />` and calls
   `boot()` (`state/store.ts`), which reads `/api/health` and the plan list
   (creating the starter plan, `model/starter.ts`, when there is none) and
   opens the last plan. Behind a sign-in the starter plan is the person's
   alone and made once (decision 195); after that an empty list stays empty
   (decision 194): nothing is created, `noPlans` is set and the page shows
   *You have no plans yet*.
2. The plan is held in the store as `S` (the plan JSON, edited in place) and
   `C` (everything computed from it: `planCalc()` for what depends on the
   plan alone, then `viewCalc()` for what also depends on the view, both in
   `model/compute.ts`), with the view state `v` beside them. A view-only
   change (`setView()`) reruns only `viewCalc()` on the cached plan part.
   Components subscribe through the hooks in `state/hooks.ts`
   (`useSyncExternalStore`) and re-render when the piece they selected
   changes.
3. An edit calls `mutate()` (or `beginEdit()` + `soft()` while typing): it
   takes an Undo snapshot, edits `S`, recomputes `C`, publishes, and schedules
   a save.
4. `save()` sends `PUT /api/plans/{id}` with `{data, base_rev}`. The server
   (`server/routes.ts`, `plans.ts`) checks the shape and the rev, stores the
   plan, coalesces versions and writes the field-level change log
   (`diff.ts`). A 409 opens the conflict dialog.
5. `poll()` fetches the plan list every 10 s and loads another person's newer
   save into the store (`pullIn()`).

## Build, binary and tests

- `web/scripts/build.ts` builds the page with `Bun.build` into `web/dist`:
  `app.js` (one classic script, `format: 'iife'`, React and Radix bundled),
  `app.css` (the parts in `src/styles/index.css` joined in order) and
  `index.html` (the icon sprite from `src/sprite.svg` inlined). `--watch
  --dev` rebuilds on change in development mode under `<StrictMode>`
  (`bun run dev`). Why not Bun's HTML imports: `web/README.md`.
- `scripts/build.ts` runs that build, then `bun build --compile` for each
  target (Linux x64/arm64, Windows x64, macOS arm64/x64; x64 on Bun's
  baseline runtime) with every `web/dist` file embedded, and writes
  `dist/SHA256SUMS`. `bun scripts/build.ts linux-x64` builds one target. The
  binary sets `__RELYK_EMBED`, so `static.ts` serves the embedded copies;
  from source it reads `web/dist` from disk.
- Tests, from fastest: `bun run test` (server unit tests, the page's golden
  and style tests), `bun run test:api` (the API contract suite against
  the server from source, or a binary with `PLANNER_SERVER_CMD`),
  `bun run test:ui` (jsdom smoke test; builds the page and starts its own
  server), and `tests/visual/shoot.ts` (screenshots; `web/README.md`).
  AGENTS.md lists the commands to run before a PR.

## Server (`server/`)

TypeScript on Bun, using only Bun's built-ins (decision 46). It was ported
from the original server it replaced, and keeps its API, files and flags byte
for byte: the contract suite in `tests/api/` pins them (`PLANNER_SERVER_CMD`
runs it against a built binary). Where a reply must match what the original
server produced (JSON formatting, key order, error texts), `compat.ts` supplies
those semantics.

| Module | What's there |
|---|---|
| `main.ts` | the command line, start-up checks (admin token, umask 077), starting `Bun.serve`, backups and the poll |
| `config.ts` | `CFG`, constants (`MAX_BODY`; `VIEW_KEYS` and `MAX_SP` are in `shared/plan.ts`), argparse-compatible flags and `PLANNER_*` defaults |
| `compat.ts` | semantics the API and storage contract fix: JSON formatting and key order, value printing, whitespace stripping, URL and integer parsing; text from a body (`txt()`) and new ids (`newId()`) |
| `db.ts` | one `bun:sqlite` connection, schema and upgrades, `tx()`, the `secrets.json` file and its migration |
| `backups.ts` | daily copy (`VACUUM INTO`) and pruning |
| `plans.ts`, `diff.ts` | validation, saving, version coalescing, view-only saves; the change log |
| `routes.ts` | the plan endpoints |
| `http.ts`, `security.ts`, `static.ts` | the request handler, Host/Origin/CSP/limits and the admin lockout, the page's files (web/dist from disk, or embedded in the binary) |
| `integrations/` | `http.ts` (every outside call), `common.ts`, `jira.ts`, `github.ts`, `gitlab.ts`, `jirasprints.ts` (team sprints from a Jira board), `registry.ts` (settings), `sync.ts` (pulls, scopes, polling), `routes.ts` |
| `people.ts`, `access.ts`, `teamscope.ts`, `groups.ts` | people and teams, who may see and change what (`can()`), a record's team and who sees it, teams from sign-in groups (#212) |
| `changes.ts`, `teamdata.ts`, `demo.ts` | the team change log and counter, team data in export and restore, demo sign-in and its seed |
| `ooo.ts`, `holidays.ts`, `bank.ts`, `timeoff.ts`, `feed.ts` | OOO entries, team holidays, the Holiday bank, PTO balances, the calendar feed |
| `sprints.ts`, `sprintstate.ts`, `sprintstart.ts`, `pis.ts` | sprints, capacity, cadence and flags; whether a sprint is planned, active or closed (the one answer, #745), and starting and closing one by hand; PIs |
| `objectives.ts` | Objectives at a team's time level and the confidence vote (#331, #370) |
| `comments.ts` | comments on plan items (#376): the `item_comments` table and `/api/plans/<id>/comments`, `/api/plans/<id>/items/<item>/comments` |
| `reports.ts` | saved status reports (#332): the `reports` table and `/api/plans/<id>/reports` (list, save; read, PATCH `{archived}`, DELETE one, #356) |
| `chat.ts`, `chatRoutes.ts` | meeting chat (#863): the rooms in memory, `/api/chat/<room>` |
| `modules.ts`, `poker.ts`, `retro.ts`, `retroCards.ts`, `retroBackup.ts`, `search.ts` | modules on or off, scrum poker, retrospectives (#329: routes, cards and tasks, team-data backup), `GET /api/search` (#242) |

### How the server works

- Bun runs requests on one thread and `bun:sqlite` is synchronous: each API
  request reads its body first, then runs its statements in one transaction
  (`tx()`) on the one connection (WAL), without interleaving. Tracker calls
  are awaited between transactions, so a slow tracker or client stalls no one.
- Transactions start with `BEGIN IMMEDIATE`, which takes SQLite's write lock
  before the first read, so the `rev` a save checks is still current when it
  writes, even with a second server on the same data folder.
- Tables (every one, all made with `CREATE TABLE IF NOT EXISTS`; columns added
  later by `initDb()` in `db.ts` are listed with them):
  - `plans(id, name, created, updated, updated_by, rev, archived, data, team_id)`:
    `data` is the plan JSON, stored whole.
  - `versions(id, plan_id, rev, ts, user, note, nchanges, data, created)`:
    full snapshots; `created` is when the version was first written.
  - `changes(id, plan_id, rev, ts, user, item_id, item_type, item_name, field, old, new)`:
    one row per changed field.
  - `integrations`, `int_pulls`, `int_follow` and `jira_boards`: below.
  - Team data, each below: `teams(id, name, created, ext_id, rev, grp,
    pm_grp, source)`, `people(id, login, name, team_id, role, created, ext_id,
    rev, proxy_name, capacity_pct, floating_allowance, last_seen, groups)`,
    `team_changes`, `team_settings(key, value, rev)`, `ooo`,
    `holiday_overrides`, `holiday_worked`, `feed_tokens(person_id, token,
    created)`, `pto_ledger(id, person_id, day, kind, hours, note, by, ts)`,
    `pto_rates(person_id, from_day, rate, by, ts)`, `pto_people(person_id,
    joined)`, `sprints`, `capacity`, `capacity_ack`, `sprint_cadence(team_id,
    weeks, first, pattern, first_n, ahead, updated_by, updated, rev)`,
    `sprint_cadence_skip(team_id, start)`, `sprint_cadence_skip_slot(team_id,
    start, end)`, `pis`, `poker_archive(id, name, created, ended, stories)`,
    `retros(id, name, team_id, sprint_id, created, created_by, finished, rev,
    data)`, `item_comments(id, plan_id, item_id, by, by_name, body, created,
    edited, deleted)`
    and, with `--demo-users`, `demo_seed(step, ts)`.
- **Request checks** (`blocked()`, before anything is read): the `Host` must
  be an IP address, `localhost`, this machine's name or in `--allowed-hosts`
  (`*` turns the check off), else 403; this stops DNS-rebinding pages. Writes
  (`WRITE_METHODS`) with an `Origin` that is `null` or matches neither the
  `Host` nor an allowed name get 403, and writes must be
  `Content-Type: application/json` (415). Every response carries
  `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and a CSP
  (`inlineScriptCsp()` hashes the inline theme script in `index.html`).
- **Validation**: `checkPlan()` rejects plan data of the wrong shape (items,
  links, releases not lists or objects, non-scalar ids, non-number lag) with
  400, as does a `base_rev` that isn't an integer.
- **Saving** (`PUT /api/plans/{id}` with `{data, base_rev}`):
  - If only view state changed (`VIEW_KEYS`: tab, collapsed sections, timeline,
    `sample`, plus each item's `collapsed`), it is merged in without a new rev,
    version or change rows, and the reply echoes the client's `base_rev` with
    `unchanged: true`, so a stale client still conflicts on its next real save.
  - Otherwise a stale `base_rev` gets 409 `{rev, updated, updated_by}`.
  - Else `diff(old, new)` writes a `changes` row per difference: items
    (`ITEM_FIELDS`), links (added, changed, removed), releases (`REL_FIELDS`),
    and plan-level fields under item id `plan`: title, `ticketUrl`,
    `itemIds`, `cal.asof`, `stepW`, `taskW`, `taskLabel`.
    A milestone's or external's row place (#175) is a "Position" row ("Top
    section", "Last", "First", "After <name>", "Between objectives, …").
    A changed priority order (`prio`, #73) is one row per save: a "Priority"
    row on the task when one task's move explains it (old and new rank, or
    "Not prioritized"), else a "Priority order" row on `plan` with the old and
    new order. Tasks deleted in the same save are left out.
  - Versions coalesce: a save with no note from the same user within
    `--coalesce` seconds (default 120) of the latest version's `created`
    updates that version instead of adding one.
  - `POST …/versions` (Save version) takes `{note, base_rev}` and answers 409
    when `base_rev` is stale.
  - `POST …/edits` (#717, `server/planedits.ts`) applies a list of small edits
    to the stored plan with the page's model (`stampStatus`, `placeItem`,
    `delPlan`, the link loop check, then rules and repeats) and saves the
    result through `savePlan()` like a PUT, keeping view state as stored;
    `server/planeffects.ts` compares `compute()` before and after to say what
    the change caused.
- **Backups**: `backupNow()` copies the database with `VACUUM INTO` to
  `<data>/backups/planner-YYYY-MM-DD.db` at startup and then hourly if today's
  copy is missing, keeping the newest `--backups` (default 14; 0 = off).
- **Attribution**: `userOf()` (`http.ts`) reads the `X-User` header
  (URL-encoded) the page fills from *Your name*. With `--trust-user-header`
  (`CFG.user_header`, decision 45) it is that header's value instead, set by a
  sign-in proxy and renamed through the `--users` file (`CFG.users`, keys
  lower-case); `handleAny()` answers 401 to every `/api` request but `health`
  that lacks exactly one copy. Bun joins repeated request headers with ", ",
  so a value holding ", " is refused like two copies are. `/api/health` adds
  `signin` and `user`, which `boot()` reads so *Your name* shows that name
  read only.
- **Demo sign-in** (`--demo-users`, decision 61; `server/demo.ts`): `main.ts`
  refuses it with `--trust-user-header`, then sets `CFG.demo`,
  `CFG.user_header = "X-Demo-User"` and fills `CFG.users` from `DEMO_PEOPLE`,
  so `userOf()` and everything after it treat the page's chosen sample person
  exactly like a proxy's header; the only difference is that an id not in
  `DEMO_PEOPLE` gets null (401). `/api/health` adds `demo` (team, people, seed
  steps run); the page's `boot()` picks the person this browser chose last
  (`planner.demo`) or the first, sends their id on every request
  (`setDemoId`), and shows *Signed in as* in the account menu at the rail's foot and a banner atop
  `Main`. `switchDemo()` changes the person from the next request on.
  - **Seeding, for later tickets:** `seedDemo()` runs at start-up (demo only)
    over `STEPS`, an ordered list of `{key, run(con)}`. Each step runs once
    per database in one transaction and is remembered in `demo_seed(step,
    ts)`, so a restart adds nothing and an older database gets only the steps
    added since. Extend it by appending a step with a new key; never edit,
    rename or reorder a shipped one. `DEMO_PEOPLE` (id, name, intended role
    and team) and `DEMO_TEAM` are the sample people; the `people` step writes
    them as people and team rows with their roles (#102); `ooo` adds sample
    OOO around the day it ran (Sam out that day, Mo the next week, Pat the
    week after) (#103); `sprints` adds ten two-week sprints, the current
    one ninth, with planned SP for everyone and completed SP for those that
    have ended (#105); `velocity` adds OOO in past sprints, so their
    available SP differ from planned (#107).
- **People and teams** (#102, decisions 62 and 63; `server/people.ts`,
  `server/access.ts`): with a sign-in, `handleAny()` runs `signIn()` in its
  own short transaction before routing: it finds the person by sign-in id or
  adds them (no team, Member; Admin when `--admins` lists them, which also
  promotes an existing row), and the request's user becomes `display(p)`.
  `route()` gets the person as `me` and hands `/api/me`, `/api/people` and
  `/api/teams` to `routePeople()`. Every permission check is
  `can(me, need, scope)`: `need` is `self` (the person, their team's PM, an
  admin), `team` (the team's PM, an admin) or `admin`, and `scope` the
  record's `team_id` and `person_id`. Replies carry each record's answers in
  `can`, and the page enables only those controls. A plan's team is
  `plans.team_id` (added by `initDb()`), set through `PATCH /api/plans/{id}`
  and sent as `team` only behind a sign-in. On the page, `state/team.ts`
  loads the three lists whenever `signin` changes (boot, a demo switch);
  `surfaces/People.tsx` is *Settings > People & teams*, the rail puts *My
  team's plans* first and shows the no-team note, and *Plan settings* has
  *Team*.
- **What's new** (#988, decision 279; `shared/news.ts`, `server/news.ts`):
  table `whats_new(person_id, start, seen)`, one row a person, merged with what
  a page sends and never replaced. Made once by `initNews()`, which gives
  everyone who had signed in by then a start of 0.
- **Shared team data** (#135, decision 64; `server/changes.ts`): the way
  people, teams and every later Calendar record are saved, checked, logged and
  kept live. Each record has a `rev` (columns added by `initDb()`); an update
  whose body's `rev` is stale gets 409 `{error: "conflict", rev, updated_by,
  current}` (`stale()` in `people.ts`). Each change calls `logTeamChange()`
  with the same `con`, inside the request's transaction, writing
  `team_changes(seq, team_id, at, person_id, kind, record_id, before, after)`.
  `seq` is the counter: `GET /api/team/changes?since=N` returns `{seq,
  changes}` with only the changes this person may see (`KINDS[kind].directory`
  or `canSee()`); without `since` just `{seq}`. `GET /api/team/history?team=`
  is a team's log for its PM or an admin (all teams without `team`), each row
  with a `summary` from `KINDS[kind].describe()`. A new kind (OOO, a sprint)
  adds a `KINDS` entry, checks `can()` and `stale()`, and calls
  `logTeamChange()`. On the page, `state/team.ts` polls the counter on the
  plans' `POLL_MS` while the tab is visible and reloads the lists when it
  moves (and bumps `teamSeq`, which reloads *Recent changes*); edits send each
  record's `rev`, and a 409 becomes a toast naming who saved first.
- **OOO** (#103, decision 65; `server/ooo.ts`, `web/src/state/ooo.ts`,
  `surfaces/Calendar.tsx`, `surfaces/Ooo.tsx`): `ooo(id, person_id, start,
  "end", note, kind, days, halves, created_by, created, updated, rev)`, both ends
  included, `YYYY-MM-DD` in the server's time zone. `days` (#207, decision
  76) is JSON, each working day's type (`ooo` with `from`/`to`, `pto`,
  `holiday`); `daysOf()` reads it through `entryDays()` in
  `shared/timeoff.ts`, which maps a row without it from `kind` (`ooo` → PTO,
  `floating` → Holiday) and fills a day it lacks from the nearest one. `GET /api/ooo?from=&to=[&team=]`
  returns `{team_id, today, from, to, out_today, people, ooo}`: the rows of
  the asker's team (an admin may name any; someone with no team gets only
  themselves), each person with `can_edit` (`can(me, "self", …)`), and the
  entries overlapping the range. `POST /api/ooo {person_id, start, end,
  note, days, type}`, `PATCH`/`DELETE /api/ooo/{id}` with `rev`; an entry may not overlap
  another of the same person's. Each is a `KINDS.ooo` change in the team's
  log. On the page, the rail's *Calendar* button (under *Team*, behind a
  sign-in) sets view state `calendar`, and `App` shows `Calendar` instead of
  `Main`; opening a plan or a release clears it. `state/ooo.ts` loads the
  month picked whenever `people` loads, so it is live the same way.
  Moving and resizing a block by dragging (#189) is `surfaces/oooDrag.ts`:
  `pressBlock()` follows the pointer (`ui/press.ts`), maps it to a day
  with the view's `dayAt` (`dayAtCells()` over cells carrying `data-date`),
  keeps the preview in the `oooDrag` cell that views draw, and saves through
  `editOoo()`; the toast's Undo calls it again with the entry's new rev.
  The Month view (#191) is `surfaces/OooMonth.tsx`, fed by the same `calendar`
  cell: `calPick.view` picks it (per person in `LS`, `K.oooView`), and
  `loadOoo()` then asks for `monthWeeks()` (the week start before the 1st, Sunday unless `weekMonday()`, to the
  week end after the last) with `&year=`; it uses `pressBlock()` with its own
  `dayAt` over the day boxes. Its people panel (`oooPanel.tsx`) is the
  Week and Year views' too: one saved choice of who and what to show.
  Since #209 (decision 78) `calPick.view` is the Calendar tab (`team`,
  `week`, `month`, `year`, `timeoff`, `cap`; any other stored value reads as `team`). The Week view is
  `surfaces/OooWeek.tsx`: `useWeekDays()` gives the days shown (7, the work
  week, or 3 or 1 on narrow windows) from `calPick.week`; `loadOoo()` asks
  for two weeks from that Sunday. Its blocks move and resize with their own
  pointer handlers (15-minute steps, a one-day entry may change day) and
  save through `editOoo()`.
- **Holidays** (#104, decision 66; `server/holidays.ts`, `web/src/state/holidays.ts`,
  `surfaces/Holidays.tsx`): the federal holidays are never stored. Both
  sides compute them with `shared/dates.ts` (`observed()`, `holidays()`),
  and only the admins' changes are in `holiday_overrides(id, date, name,
  kind 'off'|'add', created_by, created, rev)`, one per date and kind.
  `GET /api/holidays?year=` returns the year with the changes applied;
  `POST` and `DELETE` are `can(me, "admin", …)` and log a `KINDS.holiday`
  change (a directory kind: everyone's page reloads). `teamHolidays(con,
  from, to)` is the server's holiday set for working days (`/api/ooo`'s
  `workdays`; #105 and #106 take it too). On the page, `state/holidays.ts`
  loads the shown year and the years either side whenever `people` or the
  month changes, and `overridesOf()` feeds the same `holidays()` and
  `holidayDates()` calls the server makes, so the grid and the form's
  working-day count agree with the server.
- **Calendar feed** (#205, decision 85; `server/feed.ts`, `surfaces/Subscribe.tsx`):
  `feed_tokens` holds the SHA-256 of one random token per person (`hashOldTokens()` hashes any stored plain). `http.ts` answers
  `GET /feed/<token>.ics` before the sign-in check; `feedFor()` finds the
  owner and `ics()` writes their team's entries (runs of same-type whole days
  as all-day events, each part-day OOO as a timed event converted from the
  server's zone to UTC by `wallToUtc()`) and the team's holidays, folded at 75
  octets. `/api/feed` is part of the Calendar module.
- **Access tokens** (#707, #708, #710, decision 188; `server/tokens.ts`, `surfaces/Tokens.tsx`, `state/tokens.ts`):
  `access_tokens` holds each token's SHA-256, name, expiry day and `last_used`; revoking sets `revoked` and keeps the
  row. `makeHandler` in `http.ts` strips a leading `/ext` and, for those requests only, resolves `me` with
  `tokenAuth()` from `Authorization: Bearer` instead of the proxy's header or the cookie, sets `via` to `"token"` and
  `me.via_token` to the token's name, then runs the same routes; `tokenRefused()` is the one place that keeps a
  token off tokens, sign-in, passwords and the module's switch. `byline()` in `access.ts` words what a token records
  (`Name (via token "x")`): the request's `user` string for plans, `team_changes.via_token` for shared records,
  `audit()`'s `who`. The module is `tokens` in `MODULES` (off until turned on).
- **AI tools** (#711, decision 189; `server/mcp/`): `index.ts` answers `POST /ext/mcp` (after the token check in
  `http.ts`) for the 2026-07-28 revision and the 2025 handshake; `tools.ts` holds the registry `TOOLS` and
  `toolsFor()`, which filters it by role and modules; each area's tools live in their own file (`whoami.ts`,
  `calendar.ts`) built from the types in `kit.ts`. A tool's `ctx.api()` runs `route()` as the token's owner in its
  own transaction, the same path `/ext/api/` takes. `coverage.ts` marks the rest of `docs/API.md`; `mcp.test.ts`
  checks every row is marked.
- **Time off** (#210, decision 79; `shared/pto.ts`, `server/timeoff.ts`,
  `surfaces/TimeOff.tsx`, `state/timeoff.ts`): `ptoYear()` runs a person's
  year in day order (pay days from `payDays()` in `shared/dates.ts` add the
  rate on that day, PTO days take 8 h, ledger entries add or set the balance)
  and gives the row and the ledger lines; `ptoCheck()` the booking check.
  The server feeds both from `inputFor()` (settings in `team_settings`
  `pto.<team id>`, `pto_rates`, `pto_people`, `pto_ledger`, and the person's
  PTO days from `daysOf()`), and `closeYears()` records each finished year's
  payout and carryover once (a unique index guards it). Days off by month
  (#567, `surfaces/TimeOffMonths.tsx`): `monthsOff()` in `shared/timeoff.ts`
  counts each month from the person's `daysOf()` and their unworked federal
  holidays; the page multiplies by `day_hours`. The page's CSV is built from
  the same reply.
- **Holiday bank** (#149, #208, decisions 73 and 77; `server/bank.ts`,
  `surfaces/HolidayBank.tsx`): `bank(con, person, year)` is the federal
  holidays that year (`federal()` in `holidays.ts`: observed, less admin
  `off` overrides) plus the floating count (`team_settings` key
  `floating_default`, 1 until set, or `people.floating_allowance`); used =
  federal dates not in `holiday_worked(person_id, day, by, ts)` + Holiday
  days (`daysOf()`) that year. `overBank()` refuses POSTs and PATCHes that
  add Holiday days past it. `personHolidays()` (team holidays less the
  person's worked days) gives each person's working days to `daysOf()`,
  `fields()` and capacity (`worked_days`). `POST`/`DELETE /api/ooo/worked`
  logs a `KINDS.holiday_worked` change. `/api/ooo` returns `bank` (built by
  `bankView()`) and `worked`; the grid's pips and federal cells, the form
  and the Holidays dialog read them.
- **Modules** (#181, decision 74; `server/modules.ts`, `surfaces/Modules.tsx`):
  `MODULES` lists each team tool with the `/api` paths and change kinds it
  owns. `route()` answers an off module's paths with 404 before any handler,
  and `/api/team/changes` drops its kinds. On or off is a `module.<id>` row
  in `team_settings` (none: on), unless `--modules-off` locks it off.
  `/api/me` carries `modules`; the page's loaders, the Calendar button and
  the Calendar view check `moduleOn()` from `state/team.ts`, and
  `loadPeople()` leaves an open Calendar once it is off. `PATCH
  /api/modules/<id>` (admins) logs a `KINDS.module` change. A module's
  `options` (on unless switched off, `module.<id>.<option>` in
  `team_settings`) are switched with `PATCH /api/modules/<id> {"options":
  {...}}`, logged as `KINDS.module_option`.
- **Scrum poker** (#157, decisions 91 and 92; `server/poker.ts`,
  `state/poker.ts`, `surfaces/Poker.tsx`, `PokerLobby.tsx`, `PokerRound.tsx`, `PokerAdd.tsx`,
  `model/poker.ts`): sessions are a `Map` in the server's memory with a
  12-hour idle sweep, never stored. `view()` builds each session per viewer,
  hiding others' votes until the reveal. Each change bumps the session's
  `rev`; the page polls `GET /api/poker/<id>?rev=N` every second and gets
  `{unchanged: true}` until it moves. View state `poker` shows it instead of
  the plan, like `calendar`; an invite link is `#poker=<id>`. Saving an
  estimate for a plan task sets its optional `sp` with `savePlan()`.
  Options (decisions 96 and 97): the vote timer is an end time checked by
  `tick()` on every session request; `doReveal()` runs auto-point, keeping
  what the story and task had for `/undo`. Tests swap `clock.now`. Ending a
  session moves it to `archive`, the last 50, also written to the
  `poker_archive` table and read back at start (decision 98).
- **Meeting chat** (#863, decisions 242 and 243; `server/chat.ts` the rooms and
  their limits, `server/chatRoutes.ts` the routes and who may open a room,
  `shared/emoji.ts` the emoji list and what one emoji is, `state/chat.ts`,
  `surfaces/Chat.tsx`, `ChatLog.tsx`, `ChatBox.tsx`, `EmojiPicker.tsx`): rooms are a `Map` in the server's
  memory, each with its own `rev`; a page sends the one it has and gets only what
  changed since. A room's kind (`KINDS`) calls the meeting's
  own check (`openSession()` for poker, `openRetro()`, Standup's `teamArg()`, Objectives'
  `setArg()` and `onPage()`), and the meeting calls `endRoom()` when
  it ends. The page has no timer for it: the meeting's poll calls `pollChat()`.
  A new meeting needs one entry in `KINDS`, the `chat` option on its module,
  `pollChat()` in its poll and `ChatButton` and `ChatPanel` on its page.
- **Decision log** (#330, decision 102; `state/decisions.ts`,
  `surfaces/Decisions.tsx`, `normDecisions()` in `model/core.ts`): plan data,
  not a team tool. Decisions are the plan's optional `decisions`, edited with
  `mutate()` (`soft()` while typing), so Undo, autosave, versions and
  `diff()` (one change-log line per decision field, `item_type` `decision`)
  see them; deleting an item unlinks it in `delApply()`. Its `MODULES` entry
  owns no paths or kinds: on or off only decides whether the page shows it
  (`useDecOn()`: `moduleOn()` behind a sign-in, else off only when `/api/me`'s `locked` names it) and whether
  `/api/search` and the page's `planPool()` return decisions (type `dec`).
  Off, the plan keeps its decisions and saves them unchanged. View state
  `decisions` shows the log instead of the plan, like `poker`, with
  `selDec` in its details panel; `go()` leaves it.
- **Risks & issues** (#328, decision 104; `state/raid.ts`, `surfaces/Raid.tsx`,
  `surfaces/raidparts.tsx`, `normRaid()` in `model/core.ts`): plan data like the
  Decision log, in the plan's optional `raid`, edited with `mutate()` (`soft()`
  while typing); `diff()` writes one line per field (`item_type` `raid`) and
  `delApply()` unlinks deleted items. Both plan-data modules ask
  `usePlanModOn()` (`state/planModules.ts`) whether they are on. View state
  `raid` shows the log, with `selRaid` in its details panel. `useRaidFlags()`
  (Map, Gantt) and `useRaidFlag()` (a Grid cell) give each linked item its flag.
- **High-level roadmap** (#397, decision 170; `model/roadmap.ts` `normRoadmap()`,
  `model/roadmapView.ts`, `state/roadmap.ts`, `surfaces/Roadmap*.tsx`,
  `styles/roadmap.css`): plan data like the Decision log, in the plan's optional
  `roadmap`, edited with `mutate()` (`soft()` while typing); `diff()` writes one
  line per lane, entry field and arrow (`item_type` `roadmap lane`, `roadmap`,
  `roadmap arrow`). View state `roadmap` shows the page. `showRoadmap()`
  resolves each entry against the plan (`rollup()` dates a linked bar from
  `tlDates()` of the work under it, `itemRag()` its status) and `rmLayout()`
  places lanes, bars, markers, symbols, notes and lines: stacked clear of each
  other unless placed by hand (an entry's `y` from its lane's top, decision
  184), and the arrows between entries (`roadmap.arrows`). The chart is one SVG
  beside a sticky lane column, `RoadmapChart.tsx` placing and dragging what
  `RoadmapShapes.tsx` draws, each entry in its layer (`zOf()`); an entry's look
  is edited in `RoadmapLook.tsx`. The PNG reuses the map's `snapSvg()`
  (`state/mapExport.ts`) on the white `--paper`; the SVG is written by
  `plainSvg()` (`state/plainSvg.ts`, `model/svgOut.ts`, decision 223) with plain
  attributes, for programs that aren't browsers; the Status report can freeze
  the resolved roadmap into a saved report, whose look fields are all optional.
  Roadmap-only entries are never read outside these files, and deleting an
  item leaves the links in place so the entry can say it's gone. What
  stakeholders read is worked out from the resolved roadmap (#571, decision
  186): `model/roadmapKeys.ts` gives the key dates not yet met and the legend,
  drawn under the chart by `RoadmapFoot.tsx` inside the exported sheet
  (`#rm-in`), so the page, a saved report, print and the picture agree.
  `model/roadmapPlan.ts` `rmFromPlan()` builds lanes and linked entries from
  the plan, adding nothing the roadmap already links to. Present is the map's
  full screen (`setFull()`, view state `full`) with editing off.
- **The logs' shared layout** (#355, decision 113; `surfaces/logparts.tsx`,
  `styles/logs.css`): both logs are a `LogPage` (header, filters, the list
  beside the panel, or `LogEmpty` while the log is empty), `LogList` rows and a
  `LogDetails` panel of `LogSection`s, text through `LogText` (its long fields
  are `LinkTextArea`s, below). An entry's optional
  `archived: true` hides it from the default list; `live()` in `model/core.ts`
  drops archived entries from `raidFlags()`, `planPool()`, `buildReport()` and
  the item editor's lists, and `/api/search` skips them. Delete's toast Undo
  puts the entry back through `mutate()`.
- **Links in text** (#353, decision 114; `model/textLinks.ts`,
  `surfaces/LinkText.tsx`): text holds links as `[[item:<id>]]`,
  `[[dec:<id>]]` or `[[raid:<id>]]`. `parseLinks()` splits text into runs and
  links, `linkTrigger()` finds `#` or `[[` before the caret, `linkPool()` and
  `rankLinks()` give the picker's hits (a fuzzy match on key, outline number
  and name). `LinkTextArea` is the field (item notes, `LogText`'s long fields,
  the Status report summary), `LinkText` the read-only view (also the saved
  report's summary). `typeDecision()` and `typeRaid()` add linked items to the
  entry's `items` through `withTextLinks()`. Wherever text is shown without
  chips (the Grid's notes cell and tooltip, the folded Notes preview, CSV and
  Jira CSV, report rows, `planPool()`), `linksText()` writes links out as
  readable text; the JSON download keeps the tokens.
- **Status report** (#332, decision 106; `model/report.ts`, `state/report.ts`,
  `surfaces/Report.tsx`, `server/reports.ts`, `styles/report.css`): view state
  `report` shows it instead of the plan. `buildReport(base, now, {raid, dec})`
  is pure: `comparePlans()` for slipped, added and removed items, `C.done()`
  for finished, the map's Late and At risk rules (`C.df` `od`/`ls`/`rk`,
  `lateHeld()`) for milestones and externals, `raidLate()` for overdue RAID
  entries; every row is plain text, ready to show. `defaultSince()` picks the
  version. Saving `flush()`es, then posts the rendered `ReportData` with the
  RAG and summary; the server stores it in its own `reports` table (keyed by
  plan id, deleted with the plan) with `at_vid`, a named *Status report*
  version it writes at the plan's rev (no new rev, so no conflicts; named, so
  autosave never folds later edits into it), the next report's default
  *Since*. Data over 1 MB is refused; a plan keeps its newest 200 reports. The module owns no top-level path, so
  `routeReports()` checks it itself (404 *Unknown endpoint* while off); the
  page asks `usePlanModOn('reports')`. Print rules in `report.css` apply only
  while `#rpt-doc` is on the page (`:has()`), so they can't meet other print
  styles.
- **Retrospectives** (#329, decision 100; `server/retro.ts`, `retroCards.ts`, `retroBackup.ts`,
  `state/retro.ts`, `surfaces/Retro.tsx`, `RetroBoard.tsx`, `RetroTask.tsx`):
  each board is a row in `retros`, its cards, columns and options a JSON
  `data` column rewritten on every change with `rev` + 1; who is here lives in
  memory. The revision pollers see is the stored `rev` plus a count of
  comings and goings, so `GET /api/retros/<id>?rev=N` answers `{unchanged:
  true}` like poker's. `view()` hides others' card text until the reveal. An
  action card becomes a task with `savePlan()`; `DELETE …/task` takes it back
  out (the page's Undo). A new board copies its team's last finished retro's
  actions into `carried`; those whose task is done drop out. View state
  `retro`, invite link `#retro=<id>`. A finished board is read-only. Boards
  are scoped like the Calendar (`canSee()`; no team: anyone), and the pollers'
  revision adds a per-process start offset so it keeps growing across a
  restart; the page takes only a newer one.
- **Item comments** (#376, decision 121; `server/comments.ts`,
  `state/comments.ts`, `surfaces/ItemComments.tsx`): rows in `item_comments`
  keyed by plan and item id, outside the plan JSON, so they make no rev and
  never conflict, and Undo, versions, the change log and plan exports don't see
  them; the daily backups (a copy of `planner.db`) do. A delete only stamps
  `deleted`, so the pollers' revision (newest id, edit and delete times) moves.
  Behind a sign-in only. The page polls the open plan's counts every
  `POLL_MS` (the Grid's badge, `CommentBadge`, and the editor section's
  `Count`), and the editor's thread polls its own `?rev=` while it is open.
  An item deleted from the plan keeps its rows; the page only asks for items it
  has, so Undo brings the thread back.
- **Owner out** (#200, decision 87; `shared/ownerout.ts`, `GET
  /api/ooo/out` in `server/ooo.ts`, `model/ownerout.ts`,
  `state/ownerOut.ts`): the page loads who is out with the people lists;
  `computeAll()` in the store turns it into `plan.oo` (task id → tip) with
  `ownerOutTips()`, and the status filter's `flt.owner` reads it through
  `ViewCtx.oo`. A task's owner is its `ownerId` (picked in the editor) or a
  person whose name or sign-in id is the owner text exactly; the plan's
  `ownerOut: false` turns the flags off.
- **Owner, team and My work filters** (#333, decision 107;
  `state/who.ts`, `surfaces/WhoFilter.tsx`): `flt.owners`, `flt.teams` and
  `flt.mine` sit in the status filter. With a sign-in the page loads
  everyone People & teams lists into the store's `who`, which
  `computeAll()` passes as `ViewCtx.who`; `fltSet()` finds a task's team
  through its owner (`ownerOf()`) and My work's set with `mineSet()`.
- **Renaming a sprint** (#746, decision 236): `renameSprint()`
  (`server/sprintrename.ts`) saves every plan of the team that names it, through
  the pure `renameInPlan()` (`web/src/model/sprintNames.ts`); `statesAt()` and
  the sprint report follow the `Sprint renamed` lines back, and
  `state/sprintNames.ts` renames what only the browser keeps.
- **A sprint's state** (#745, decision 235): the server's `sprintState()`
  (`server/sprintstate.ts`) says planned, active or closed: the tracker's word
  for a synced sprint, `started`/`closed` for a team by hand
  (`teams.sprint_mode`), else its dates. It goes out as `state` on every sprint,
  and the page asks only `shared/sprintstate.ts` (`activeSprint()`,
  `currentSprint()`, `hasEnded()`, `pastEnd()`), never the dates.
- **Sprints and capacity** (#105, decision 67; `server/sprints.ts`,
  `web/src/state/sprints.ts`, `surfaces/Capacity.tsx`): `sprints(id,
  team_id, name, start, end, ext_id, board_id, created, updated, rev,
  cadence_start, pi_id, synced)` and
  `capacity(sprint_id, person_id, planned_sp, completed_sp, ext_id,
  updated_by, updated, rev, base_sp, synced_sp)`, keyed on the pair. A team's sprints never
  share a day. `sprintTable(con, sprint)` builds the Capacity tab's table:
  the team's members (and anyone else with SP in the sprint), each with
  `oooDays()` of their days off (PTO and Holiday days, `daysOff()`) over
  the sprint and `teamHolidays()`, and the
  totals; the sprint's `workdays` come from `workdays()` the same way.
  Changes need `can(me, "team", …)` and log `KINDS.sprint` and
  `KINDS.capacity` (record id `sprint:person`). On the page,
  `state/sprints.ts` loads the list and the picked sprint's table whenever
  `people` loads, so it is live like OOO; `calPick.view` picks the Calendar tab.
- **Repeating sprints** (#203, decision 83; `shared/cadence.ts`): one
  `sprint_cadence` row per team; `slotsFor()` gives the running slot and the
  next `ahead`. `fillCadence()` runs on `GET /api/sprints` and on
  `PUT /api/sprints/cadence`, inserting missing slots (`cadence_start`) unless
  `sprint_cadence_skip_slot` (or, from before #255, `sprint_cadence_skip`) holds them or another sprint shares a day, and calls
  `copyPlanned()`. `PATCH`/`DELETE` on a made sprint, or an SP change in it
  (`ownSprint()`), skip its slot; a changed cadence deletes unstarted made
  sprints first and keeps every skip. Logged as `KINDS.cadence`.
- **Suggested planned SP** (#204, decision 84; `shared/capacity.ts`):
  `people.capacity_pct` (null = 100). `sprintTable()` rows add `days` and
  `capacity_pct`; `GET /api/capacity` adds `sp_per_day` from `spPerDay()`
  for editors (members get neither `capacity_pct` nor the rate). The page
  computes `suggestSp()`/`suggestWhy()` per row and sends accepted ones
  through `setSp()`.
- **Capacity and flags** (#106, #493, decision 68): `capacityFlag()` in
  `server/sprints.ts` is the one rule: available = the person's working
  days in the sprint − days off (PTO and Holiday working days), never below
  0. With no stored `planned_sp`, a team member's row in a sprint that
  hasn't ended is auto (`planned_auto`, planned = available); a stored value
  is pinned, and PATCH with `planned_sp: null` resets it. Only a pinned row
  is flagged: `open` when planned is above available, `ack` while
  `capacity_ack(sprint_id, person_id, ack_ooo_days, ack_available_sp)`
  matches today's OOO days and available SP (#587; a null
  `ack_available_sp`, kept before it was stored, checks the days alone);
  never on an ended sprint, which is never auto either. `base_sp` is
  no longer read. `sprintTable()` puts it on every row and totals;
  `/api/sprints` adds each sprint's totals (the PM's Calendar-button badge
  sums `flagged`; Velocity, Workload and the Backlog's `planCal` read the
  same totals). OOO changes call `availableIn()` before and after and return
  `capacity`, which `oooCapNote` shows on the OOO tab.
- **Velocity** (#107, decision 69; `web/src/model/velocity.ts`,
  `surfaces/Velocity.tsx`): the team's numbers are the sprint list's
  `totals`; `velocity()` picks the last 8 ended sprints for the chart, the
  average completed SP of the last 3 with any completed SP entered
  (`totals.completed_n`), completed ÷ available over them, and the next
  sprint not started (else the one in progress) to plan against. The chart is inline SVG
  (`niceStep()` for the scale) with a Chart/Table switch. Per person comes
  from `GET /api/velocity` (`can(me, "team", …)`), loaded with the sprints
  only when `can_edit`. Completed SP is `capacity.completed_sp`, so it
  shares that row's `ext_id` for a tracker.
- **Sprint burndown** (#378, decision 128; `web/src/model/history.ts`,
  `model/burndown.ts`, `state/burndown.ts`, `surfaces/Burndown.tsx`):
  `historySince()` pages `GET /api/plans/{id}/changes` back to the sprint's
  first morning, keeps the log per plan and later fetches only newer rows;
  `versionBefore()` asks `versions?before_ts=&limit=1` once per moment; `statesAt()`
  undoes Status, Story points, Sprint, Created and Deleted rows from the plan
  now to each end of a working day (the first day's end is the baseline); `burndown()` sums the tasks whose sprint
  names the sprint. Shown under the Capacity table, and in a Status report
  when *Sprint burndown* is ticked (frozen in its `burn`).
- **Sprint report and Complete sprint** (#381, decision 129;
  `model/sprintReport.ts`, `surfaces/SprintReport.tsx`): `versionBefore()`
  loads the versions at the sprint's start and end; `sprintReport()` compares
  them with `comparePlans()`; `completeSprint()` runs inside `mutate()`, from the one dialog the
  Backlog shares (`surfaces/CompleteDlg.tsx`, decision 237). The
  sprint's optional `goal` is a column on `sprints`, like `label`.
- **Flow metrics** (#383, decision 130; `web/src/model/flow.ts`,
  `surfaces/Metrics.tsx`): the Metrics view loads the whole change log with
  `historySince(plan, 0)`; `cumulativeFlow()` replays it per day through
  `statesAt()`, `flowTasks()` reads each done task's Created, first In
  progress and last Done rows, and `throughput()` buckets finishes by week.
  The charts share `useChartWidth()` (`ui/chartWidth.ts`) with the burndown.
- **PIs and the Team tab's plan** (#227, decision 90; `server/pis.ts`,
  `model/plan.ts`, `state/plan.ts`, `surfaces/Plan.tsx`): `pis(id, team_id,
  name, ext_id, ip_sprint_id, created, updated, rev)` and a nullable `sprints.pi_id`. A PI's
  sprints must follow each other; one taken from another PI moves (both are
  logged as `KINDS.pi`); deleting a PI keeps its sprints. `/api/sprints`
  adds `pis` and each sprint's `pi_id`. `GET /api/pis/{id}/capacity` returns
  `sprintTable()` for each of its sprints, filtered for members as
  `/api/capacity` is, so the Team tab and the Capacity tab show the same
  numbers. `planOf()` picks the PI (the current or next one) or the sprint;
  `state/plan.ts` sets `calPick.span` so `/api/ooo` loads that range, and
  reloads the tables whenever the sprints do. The plan is one table: the
  bands and the Team grid's `Row`s (columns may skip weekends, so a block
  spans the columns its days cover), then a `tbody` of capacity cells whose
  `colSpan` is the sprint's column count.
- **Objectives** (#331, decision 105; time levels #370, decision 117; `server/objectives.ts`,
  `shared/objectives.ts`, `state/objectives.ts`, `surfaces/PiObjectives.tsx`):
  a module that `needs` the Calendar (`moduleOn()` is off while the one it
  needs is). `pi_objectives(id, team_id, pi_id, title, stretch, planned_bv,
  actual_bv, items, created, updated, rev)`, `items` a JSON list of `{plan,
  item}`; `pi_votes(pi_id, closed, rev)` and `pi_ballots(pi_id, person_id,
  value, reason, ts)`, all deleted with their PI. `pi_votes.rev` is the PI
  section's revision, moved by any objective or vote change, so the page's
  one-second poll (`?rev=`) gets `unchanged` until something moves.
  `predictability()` and `voteSummary()` are pure, in `shared/`. Objective
  changes log as `KINDS.objective`, closing and reopening the vote as
  `KINDS.objective_vote`; votes aren't logged. `server/objrestore.ts`
  restores them add-only. The page (#357, decision 115;
  `surfaces/ObjectivesPage.tsx`) is `v.pio`, its team and PI the `objPick`
  cell, opened by `showObjectives()`; it reuses `PiObjectives`' table, vote
  card and dialog. `PlanView` shows `PiSummary`, one line with a link to the
  page, under the plan table whenever a PI is shown and the team is at the PI
  level. Time levels (#370): `teams.obj_level` (NULL is `pi`) picks which sets
  the page shows; sets at sprint, quarter and year level live in the parallel
  `period_objectives`, `period_votes` and `period_ballots`, keyed by team and
  period key (`sprint:<id>`, `quarter:YYYY-Qn`, `year:YYYY`). `ObjSet` and its
  store adapter in `server/objectives.ts` hide which tables a set uses, so the
  routes and `objrestore.ts` have one path; `?team=&period=` serves every level
  (the page asks only that way, `pi:<id>` for a PI) and `?pi=` keeps its
  original reply. Objective ids are unique across both tables. The page's
  period lists come from `model/periods.ts`.
- **Team data in export and restore** (#136, decision 70;
  `server/teamdata.ts`): `exportTeamData()` writes `team_data` (`format`
  1) into an admin's `/api/export`, every record naming the others by what
  survives a move (team name, sign-in id, sprint team and dates), never row
  ids. `POST /api/team/restore` (admins) upserts on those keys in one
  transaction and logs one `KINDS.restore` change, which bumps the counter
  so every page reloads. The page's *Import* sends a backup's `team_data`
  after its plans; a file without it restores as before.
- **Integrations** (decision 37; docs/HOSTING.md *Integrations*): off unless started
  with `--integrations` (`CFG.integrations`; `http()` in
  `integrations/http.ts` checks it on every call). `INT_KINDS`
  (`registry.ts`) maps a kind (`jira`, `github`, `gitlab`) to a `Provider`
  with `deployments` (its cloud and on-premises tabs), `cloud_base` (a fixed
  cloud API address, or null when typed), `cloud_hosts` (to guess the tab for
  older settings), `fields`/`hints` (what its Settings card shows),
  `test(cfg)`, `pull(cfg, scope)` returning normalized records `{key, url,
  title, type, status, status_category, assignee, due, start, done,
  parent_key, blocks, labels, release}`, `owns(cfg)` (plan fields the tracker
  decides), and `push(cfg, change)` / `create(cfg, item)`. Tables
  `integrations(id = kind, enabled, can_write, can_create, interval, cfg, …)`
  (its `token` column is always empty: tokens live in `<data>/secrets.json`,
  mode 600, read through `secretToken()`; `initDb()` moves old ones there) and
  `int_pulls(int_id, scope, ts, records, error, error_ts)`, the cached pull.
  `routeInt()` handles `/api/integrations…` and `/api/plans/{id}/sync|push`,
  calling trackers between transactions; `intPublic()` never returns the
  token. The stored `cfg` keeps both tabs' values; `intEffective()` (via
  `intCfg()`) gives calls only the chosen deployment's, so a cloud never gets
  a CA bundle, self-signed or http option. Nothing calls out for a disabled
  row. `pollLoop()` pulls each scope an open plan links to every `interval`
  minutes, and on Jira's interval syncs each team's sprints too.
  `integrations/jirasprints.ts` (#201): `jira_boards(team_id, board_id, ts,
  result, error, error_ts)` holds each team's board and last sync; a sync
  reads the agile API (board, its sprints, each sprint's issues), then writes
  sprints and completed SP in one transaction, following Jira only where a
  value still equals what Jira sent last (`sprints.synced`,
  `capacity.synced_sp`). Redirects to another host are refused so the token can't leak; an
  admin token (16+ characters, from the environment,
  `--integrations-admin-token-file` or the flag) is required with
  `--integrations` and guards the settings PUT (`X-Admin-Token`, compared with
  `timingSafeEqual`; `adminCheck()` locks a client out after 10 distinct wrong
  tokens in 15 minutes). Each successful push writes a `changes` row ("Sent
  to Jira: Status", "Created in Jira").
- **Integration limits**: `intSettings()` requires `https` (unless
  `allow_http`), rejects control characters in token and email, and the PUT
  drops a stored token when the base URL's scheme or host changes. The
  admin's allow-list (`cfg.allow`, `allow()` in `common.ts`) bounds every
  pull (Jira: `jql()` wraps the plan's JQL as `project in (…) AND (…)` and
  refuses unbalanced brackets, then filters keys). `intPull()` runs one pull
  per (kind, scope) at a time (`INT_RUNNING`), spaces manual syncs by
  `CFG.sync_gap`, gives the whole pull `CFG.pull_timeout` seconds
  (`cfg._deadline`, checked by `http()` between chunks), caps pages
  (`INT_PAGES`), issues (`INT_MAX`) and reply bytes, and caches any provider
  failure as an error. `intLinks()` follows at most `INT_SCOPES` scopes per
  kind, first come first served (`int_follow` keeps when each was first
  followed; a slot frees only when no open plan links it); `intPrune()` drops
  cached pulls no open plan follows. Push takes each key from the plan item
  and re-checks it against the current allow-list, and refuses keys or Blocks
  targets the plan's last pull didn't return, checking everything before the
  first call.
- **Static files** are the page build (`web/dist`, or the copies embedded
  in the binary) with a path-traversal guard; `.js` and `.css` types are
  pinned; extensionless unknown paths fall back to `index.html`. The CSP
  allows scripts from the server only, plus `index.html`'s inline theme
  script by its hash, recomputed whenever the page served changes
  (`refreshCsp`). Routes are listed in docs/API.md, options in docs/HOSTING.md.

## Page (`web/`)

React 19 in TypeScript. `web/ARCHITECTURE.md` has the file layout and the
rules for reading and changing state (`mutate`, `soft`, `editView`,
`setView`); this section is what each part does.

- **Model** (`src/model/`, pure, no React or DOM; files listed in
  `web/ARCHITECTURE.md`). It was ported from the classic page's scripts and
  kept their function names, which the sections below use;
  `web/test/golden.test.ts` runs the frozen classic code
  (`web/test/classic/`) beside it and asserts both give the same results.
- **Store** (`src/state/store.ts`): one module-level store holding the plan
  `S`, the computed `C`, the view state `v` (selection, view, filter, zoom,
  open panels), the open plan `cur`, the plan list, the save status and the
  toast. `commit()` recomputes through `computeAll()` (which also clears a
  selection that no longer exists) and publishes a new state object. A plan
  edit reruns `planCalc()` and `viewCalc()`; `setView()` keeps the plan part
  and, when the filter's sets come out the same, the same `plan` object, so
  views memoized on the plan don't redraw. Undo keeps 80 snapshots; `soft()`
  recomputes 180 ms after the last keystroke.
- **Surfaces** (`src/surfaces/`): `App.tsx` lays out the rail (`Rail.tsx`: New plan, Import and Export (`ExportMenu.tsx`: the open plan's downloads), then Portfolio, Plans and Team in one scroll area over a footer of you and Settings; the screen shown and the one rail row marked both come from `usePage()` in `state/page.ts`),
  the main column (`Main.tsx`: app bar, summary, toolbar, the six views),
  the editor drawer (`Editor.tsx` choosing `ItemEditor`, `ReleaseEditor` or
  `PlanSettings`), History, Settings, Import, Quick find, the page keys
  (`Keys.tsx`), the live-sync runner and the conflict dialog. Views:
  `Map.tsx`, `Grid.tsx`, `Gantt.tsx` (with `Timeline.tsx`, also the map's
  timeline) and `Releases.tsx`. Each renders the ids and classes the styles
  and tests select on.
- **Every page's address** (decision 292; `model/addr.ts`, `state/addrRoute.ts`):
  `#plan/<plan>/<tab>` with what is open after it, `#portfolio`, `#news`,
  `#team/<page>`. The address is derived from the view state and a history
  entry added when it changes; an address that changes (Back, a bookmark, a
  reload) is shown through `openPlan()` and the pages' own `show…()`. Start-up
  opens the address's plan before the last one opened (`bootRun()`).
- **An item's own page** (decisions 260 and 261; `ItemPage.tsx`, `state/itemRoute.ts`):
  `#item/<plan>/<item>` (`model/itemAddr.ts`) shows it in place of `<Main />`.
  `openItemPage()` puts away the view's selection, open panels and shown page,
  and `leaveItemPage()` or Back puts them back with the scroll and the focus.
  Setting any of them while the page is up (Find, the sidebar, a notification)
  leaves it. Its fields are `ItemEditor.tsx`'s own, by name (`taskFields()` and
  the like), laid out by `ItemDetails.tsx`; its sections are the list in
  `itemSections.tsx`. Its Dependency map section (decision 262, `ItemMap.tsx`)
  runs the map's own stages, `mapPre()`, `mapRoutes()`, `mapDraw()` and
  `layoutMap()`, with `MapOnly`: the rows and steps from `itemRows()`
  (`model/itemMap.ts`), no label column, link tags or saved nudges, and a wide
  clear path over each line for the pointer and the keyboard.
  `installItemMap()` (`mapDrag.ts`) gives it the map's bar drags and link
  drawing, on its own scroll and zoom. Without
  `MapOnly` nothing in the layout differs.
- **The map's imperative layer**: `Map.tsx` calls `mapStage()` and
  `layoutMap()` (`mapLayout.tsx`), each memoized: `mapStage()` routes the
  links and places their tags, so turning on the critical path or changing a
  multi-select doesn't redo it; `layoutMap()` returns the `#grid` content and the
  geometry `geo` (step edges, bar positions `pt`, every drawn link's `draw`
  function). `installMap()` (`mapDrag.ts`) wires every pointer interaction to
  `#board` once and reads `geo` through a ref. While a drag runs, previews
  move the drawn elements straight in the DOM, at most once an animation
  frame; nothing in the store changes until the drop, which makes one
  `mutate()` (one Undo step, one save). What a drag is, and what calls it off,
  is `press()`'s (`ui/press.ts`); `App.tsx` has `dragging()` hold another
  person's save back and `pressed()` hold sideways swipes.
- **Sideways scrolling** (`state/hscroll.ts`) and sizes are also set
  straight on a few elements, outside React's render, for the same reason.
- **Talking to the server**: `state/api.ts` (unchanged paths and shapes,
  `X-User` on every request). Behind a sign-in each request also carries
  `X-Chains-Person`, who the page was loaded as; a reply naming someone else
  makes the page load again as them (`startOver()`, `store.ts`, decision 220),
  so no state needs clearing per person. What is stored in the browser per
  person is keyed by `person` (`prefs.ts`).

### Data model (plan JSON, `S`)

```js
{
  title, view: 'map'|'grid'|'gantt'|'rel', relOpen, sample, msCollapsed, extCollapsed, relCollapsed,
  itemIds: 'outline'|'key',      // Item IDs; default 'outline'
  ticketUrl: '',                 // Ticket link address; '' = keys stay plain text
  stepW: { '3': 420 },           // steps' own widths, px at 100% zoom, by step number (#53)
  taskW: null | 140,             // Task box width: null = fill the step, else px at 100% zoom (60–400)
  taskLabel: 'full'|'key',       // 'key' = map task bars show only the ticket key (or ID)
  cal: { asof: 'YYYY-MM-DD' | '' },   // status date; blank = today
  tl:  { open, zoom: 'days'|'weeks'|'months'|'quarters', only },
  releases: [{ id, name, target, status: 'planned'|'active'|'released', notes, due,
               gate }],          // gate: triangle pinned to a later gate (null = auto)
  prio: [taskId, …],                         // priority order (#73), first = 1; tasks not listed are not prioritized. Separate from the
                                             // outline order (S.items); norm() keeps only existing task ids, once each; [] by default
  sync: null | { int, scope },              // live sync: integration kind and scope; optional
  ownerOut: false,                           // optional (#200): don't flag tasks whose owner is out; absent = flag
  gridViews: [GridView],                     // optional (#187): Grid views shared with everyone (model/gridView.ts)
  raid: [{ id, type: 'risk'|'assumption'|'issue'|'dependency', title, owner, due, impact, likelihood,  // optional (#328); levels '' | 'low'|'medium'|'high'
          status: 'open'|'closed', roam, notes, items: [itemId], archived }],  // roam (risks only, optional): 'resolved'|'owned'|'accepted'|'mitigated'; archived (#355): optional true
  roadmap: { lanes: [{ id, name, color }], rag,  // optional (#397)
             entries: [{ id, lane, kind: 'bar'|'rel'|'ms'|'ext'|'dec', label, start, end, links: [id], color, rag, was,
                         team, ref, xs, dec: 'open'|'decided', from, done }] },  // links absent: roadmap-only; team/ref/xs: roadmap-only externals; done (#571): a roadmap-only release out or milestone reached
  rmView: { zoom: 'month'|'quarter'|'year', range: null | { from, to }, folded: [laneId] },  // optional, a view field (VIEW_KEYS)
  decisions: [{ id, title, date, by, decision, why, options,  // optional (#330): the Decision log; norm() drops it when empty
                status: 'proposed'|'decided'|'superseded', items: [itemId], supersededBy, archived }],  // supersededBy: another decision's id, optional; archived (#355): optional true
  items: [{
    id, type: 'obj'|'feat'|'task'|'ms'|'ext', parent,   // ms/ext: null or an obj/feat id ("Show under", display only)
    after,                       // ms/ext only, optional (#175): on its own row, after this row id ('' = first); no parent: between objectives
    ownerId,                     // optional (#200): the People & teams person the owner is
    sp,                          // tasks only, optional (#157): story points, 0 to 999 in halves
    pi, sprint,                  // task/feat/ms only, optional (#336): PI and sprint names, trimmed, ≤120 chars (decision 110)
    auto,                        // import only, optional: a group the import made up
    name, key, owner, status, notes, collapsed,
    deps: [{ id, type: 'FS'|'SS'|'FF'|'SF', lag, st: 'auto'|'blocked', note,
             nudge }],           // nudge: hand offsets of the map line {x,a,b,y,s,e}, px at 100% zoom
    blocker,                     // free text; non-empty holds a task up
    earliest,                    // task pinned to a step (null = auto)
    gate,                        // milestone/external pinned to a gate (null = auto)
    rel,                         // release id; '' = inherit from feature; '-' = none
    target, due, startBy, startedOn, doneOn,   // ISO dates or ''; objectives and features use startBy (Start) and due (#557)
    team, ref,                   // externals: team name, their ticket
    url,                         // ticket link override: full http(s) URL or ''
    color                        // features: '#rrggbb'
  }]
}
```

Task `status`: `todo|doing|done|blocked`. Milestone: `todo|done` (done =
reached). External: `pending|committed|atrisk|delivered|blocked`. `relOpen`
is unused but kept so old plans round-trip. `norm()` is the single place that
cleans and defaults all of this and must accept every older shape; it also
replaces any id outside `[\w-]{1,64}` (ids reach HTML attributes and
selectors) and rewrites every reference to it.

### Computing layout and state (`compute()`)

- **Codes**: objectives `1`, features `1.2`, tasks `1.2.3`, milestones `M1`,
  externals `X1`, from order in `S.items`. `C.code` is always the outline
  number; `C.lbl` is what every display site shows (the ticket key for
  features and tasks when `itemIds` is `'key'`). `findRef()` (private to
  `surfaces/Grid.tsx`) looks up either through `C.refC`/`C.refK`. `idk(id)` caps very long keys at 12em.
- **Ticket links**: `tkUrl(it)` is `url`, else `ticketUrl` + the encoded key
  (`ref` for externals; a `ref` that is a URL is used as is). `okUrl()` passes
  only `http(s)`. Map row labels and the Grid's Ticket column link
  (the `Tk` component in `rowbits.tsx`, `a.tkl`); the editor shows "Open"; task bars never
  link.
- **Links**: `C.links(task)` is the task's deps plus its feature's deps.
- **Steps** (`C.step`): a task occupies `(step-1, step]`. A link's bound is
  `at(pred, type[0]) + lag` (`at` = predecessor's start `step-1` or finish
  `step`), +1 when the link type ends in `S`. A task's step is the max of its
  bounds, ≥ 1 and ≥ `earliest`. Milestones and externals sit on a gate: max of
  bounds, ≥ 0 and ≥ `gate`. `C.minOf(id)` / `C.whyMin(id)` give the link-only
  position and the link setting it. `C.N` is the deepest step.
- **Satisfied**: predecessor side `S` needs it started; `F` needs it done.
- **Effective state** (`C.eff`): tasks `done` > `blocked` (status, blocker
  text or blocked link) > `doing` > `waiting` (unsatisfied `?S` link) >
  `ready`; milestones `reached`/`open`; externals their status. What the page,
  search, downloads and AI tools show is `taskState()`: Blocked only for the
  Blocked status; a task held back by a blocked link or its blocker text stays
  in progress or waiting, and is held up (`heldUp()`, `stateSay()` for words).
- **Warnings** (`C.warn`): status contradicts a link (started before an `?S`
  link was satisfied, done before an `?F` one).
- **Chains**: `C.chain` = held up by a blocker upstream (red outline);
  `C.lateUp` = held up by overdue work (orange).
- **Critical path**: walked back from the deepest unfinished task through the
  binding link.

### Date flags (`calc()` → `C.df[id]`)

| Flag | Meaning |
|---|---|
| `ls` | Late start: not started and past `startBy` |
| `od` | Overdue: not done and past `due` |
| `rk` | At risk: an unsatisfied predecessor ends after this item's `startBy`/`due` (or an external marked at risk) |
| `sl` / `fl` | Started / finished late (info only) |

"Today" is `C.T`: the status date if set, else the real date. Releases get
`od`/`rk` from their tasks and externals.

Objectives and features (#557, `model/grpDates.ts` → `C.gd[id]`) have their own
Start and Due (`startBy`, `due`; Due never before Start, `setGrpDate()`) beside
the span their tasks roll up to: `from`, the earliest task start (`startedOn`,
else `startBy`), and `to`, the latest task end (`doneOn` when done, else `due`);
an objective's tasks are its features'. Flags: `od`, past its Due and not every
task done; `run`, its tasks run past its Due; `rk`, an open task is due within
`GRP_WARN` (7) days before it; `fl`, done after it (info only). `C.endOf()` of
an objective or feature is its own Due. `C.gd` is kept apart from `C.df`, whose
shape the golden tests pin against the classic model, which has no such dates.

### Views

- **Scrolling** (`state/hscroll.ts`, decision 23): the page scrolls vertically for
  all three views. Each view box (`#board`, `#gridv`, `#ganttv`) is
  `overflow: clip`, so its header (`.hdr`, Grid `th`, Gantt `.tla`) is
  `position: sticky` at `top: var(--stk)` under the app bar and toolbar
  (`stickTops()` measures `--ab` and `--stk`). Sideways, `hsSet(view, x)`
  clamps `x`, translates the content left and the pinned columns back; the
  offset survives re-renders, and each render ends with `hsFit()`,
  which sizes the sticky `.hsb` scrollbar. Wheel, Shift+wheel, the scrollbar
  and sideways swipes (`touch-action: pan-y`) all go through `hsSet`. Nothing
  reads a box's `scrollLeft`/`scrollTop`; code uses `hsGet`/`hsSet` and
  `scrollY`/`scrollBy`. `reveal()` uses `scrollIntoView` (with
  `scroll-margin`) plus `hsReveal()`.
- **Rows**: Map, Grid and Gantt take rows from `rowsVisible()` (collapse
  state, status filter, and on the map a release's *Hide the rest*). The
  *Milestones* / *External dependencies* sections hold only items with no
  `parent` and no `after` (`inTop()`) and vanish when empty. Each group (the
  objectives, an objective's features, a feature's tasks; `groupOf()`) lists
  its rows in `groupRows()`/`rowOrder()` order (#175): its own rows in
  `S.items` order, each followed by the milestone or external whose `after` is
  its id (chained, '' first), then those placed there without `after` (the end,
  as before #175), then any whose `after` names a row no longer there.
  Placing one (`placeMark()` in `model/items.ts`: drag, editor *Show under* and
  *Position*, *Move up/down*) sets only `parent` and `after`, never `S.items`
  order, so codes stay; in the top section it reorders `S.items` as before.
  A row moved or deleted hands its follower to the row above it (`unanchor()`
  in `placeItem()`/`delApply()`). Placement is display only:
  outline walks filter `kids[...]` by type, `norm()` resets a bad `parent`,
  a collapsed row shows markers of items placed under it (`placedIn()`), and
  `del()` moves them back to their section.
  `rowsVisible({prio:true})` (the map's Priority rows, the Grid sorted by
  priority) leaves out objective and feature rows: the top sections (every
  milestone and external), the ranked tasks by `C.rank`, a "Not prioritized"
  divider (`{id:'__np', type:'nph'}`), then the unranked tasks in `C.order`.
  Collapse state doesn't apply; the filter and *Hide the rest* do.

#### Map (`Map.tsx`, `mapLayout.tsx`, `mapDrag.ts`)

- **Summary** (`Summary` in `Main.tsx` → `#tal`): a status bar (`.pbs` per non-zero
  task status), "N of M tasks done · %", muted milestone and external counts,
  and in `.att` one `.chip.alert` per non-zero problem (coloured text with a
  dot, spaced apart; decision 33). Bar parts, problems and the externals count
  carry `data-focus` and toggle `focus`. It also fills the header's *As of*
  button (`#asof-btn`). Phones fold the problems behind `.amore`
  (`smryOpen`, view only).
- **Focus**: `focusSet()` is what a selection, release or summary part
  highlights; the rest gets `dim`. With an item selected (`sel`),
  `selChain()` gives `base`, `up` and `down` (transitive); links get `cl1`
  (touching `base`), `cl` (within `up`/`down`) or `hid`, ranked links draw
  last, `#grid` gets `sfo`, chain rows get `.chip.dir` pills. With a release
  selected (`selRel`) the set is its tasks plus all open work they wait on
  (`relStats()`: `todo`, `up`, `ms`, `xt`, `need`); outside work gets `.b.rpre`
  and a *Needed* pill, done tasks `rdn`. Selecting a release expands what
  holds its work (`relShow`) and the filter keeps it shown. *Hide the rest*
  (`relHide`, `relHideSet()` → `C.hr`) is view only and turns off when the
  release is deselected. `relLeft()` / `relLeftShort()` give what's left.
- **Link tags** are off by default (`tagsOn`, *Link tags* or **T**,
  `planner.tags`). Off, only selected-chain links show tags; others keep the
  markup in `geo.lines[i].th` and `tgShow()` adds it on hover of `.lnh` or
  `.tgh`.
- **Collapsed rows hide their lines** (#240, decision 80): `mapLinks()` skips a
  link with an end inside a collapsed objective, feature or top section (`!vis`:
  `anc()` maps that end to the collapsed row) unless it's on the selected
  item's chain (rank > 0), which draws to the collapsed row without a tag.
  Skipped links are counted per row (`HidLinks`, out and in, with the other
  ends' labels) and the row shows `.lhc`, a link icon and the count, whose
  `data-tog` expands it. Gate lines, summary bars and placed markers stay.
- **Dependency lines** are on by default (`linesOn`, *Dependency lines* or
  **L**, map only, `planner.lines`, `'0'` off). Off, `layoutMap()` skips
  (doesn't hide) every link `off()` rejects: all of them, except a selected
  item's chain links (rank > 0) or the links between a selected release's
  needed work. Skipped links take no lane, tag, critical underlay or nudge
  band. *Link tags* is disabled meanwhile, keeping `tagsOn`. Gate lines (`.g`,
  `.rgl`) and bar styling don't change.
- **Priority rows** (#73, `prioRows`, the toolbar's *Breakdown | Priority*
  `.seg#rows-sw`, map only): `layoutMap()` takes `rowsVisible({prio:true})`;
  steps, bars, links, nudges, critical path and focus are unchanged. Rows have
  no indent; a task shows its rank (`.prk`) and a feature pill (`.fpl`), the
  divider is `.lr.nph`. A feature's links draw to each of its tasks shown.
  Only task rows drag: `prSlots` gives the drop spots (before each ranked
  task, after the last, under the divider to unrank) and the drop calls
  `prioPut()`; the editor's *Move up*/*Move down* call `prioMove()`. *Expand
  all* and *Collapse features* are disabled. The Grid's *Priority* column
  edits the rank (`setCell` → `prioPut()`); its header button (`data-gsort`)
  sorts the Grid by priority, view only.
- **Geometry** (`geo`: `LW`, `CW`, `CW0`, `w0`, `ex`, `N`, `vs`, `cu`, `cx`,
  `pt`, `lines`, `HH`): `ex[ci]` is visible column `ci`'s left x (`ex[NC]` the
  right end, plus one spare gate for dragging into a new step); `bx(g)` maps a
  gate to x; `cu`/`cx` convert x ↔ step units to hold position across redraws;
  `vs` lists visible steps when the filter closes up empty ones. Task bars
  (`bL`/`bR`) fill their step minus `P` each side, or are `S.taskW × mapZ`
  wide from the step start. `gap(j)` is the free space at the gate before
  column `j` (`2P` with filling bars). With `taskLabel: 'key'` bars show
  `tkKey(it)` or `C.lbl`.
- **Header** (`.hdr`, sticky): step headers (`.hst`), the timeline (`.tl`,
  `Timeline.tsx`, #52), and the Releases row when there are releases.
  Its measured height goes to `geo.HH`, the chart `top` and `--hh`. The open
  timeline's rows sit in `.tlb`, which scrolls both ways on its own; its
  height is automatic (max `TLAUTO`) or the viewer's (`tlH` ≥ `TLMIN`), always
  within `tlMax()` (70% of the window under the toolbar). Resize by dragging
  `.tlrz` (`tzEnd`), Up/Down, or double-click reset (`setTlH`).
- **Releases row** (`.hrl`, decision 22): each release with tasks is a `.rmk`
  triangle (`planned`/`active`/`released`, `late`, `risk`) on the gate after
  its landing step (`land`) or its pinned later `gate`; same-gate triangles sit
  side by side with stacked `.rml` labels. The row label (`.lr.rlh`) toggles
  `S.relCollapsed`. Clicking sets `selRel`. `.rgl` is the gate line down the
  chart (dashed; solid when released; full strength when `on`/`hov`).
- **Drags** (`surfaces/mapDrag.ts`: `dragStart`/`dragAt`/`dragEnd`, on `press()`
  from `ui/press.ts`): a bar sideways pins the task to the step under its middle
  (`moveTo`); a marker pins to the nearest gate (`moveGate`), snapping to the
  earliest valid one; a triangle pins the release `gate`, never before `land`
  (`moveRelGate`; editor `relGateRow`). Up or down (#48) a task bar, or a
  marker on its own row, moves the row like a row reorder (below): `a.row`
  holds the `rowSlots`/`prSlots` spots, picked by `rowSlotAt` at the row's
  middle once it is more than half a row away; the `.rdl` drop line shows in
  the labels (with the hint) and across the chart. The drop passes the row
  change (`rowPut`) to `moveTo`/`moveGate` as `also`, so step and row are one
  `mutate()`. `edgeScroll()` scrolls at all four edges. Edge handles (`lkShow`) drag a new link
  (`lkEnd`, hit test `lkHit` on `geo.pt`): dragged edge = predecessor
  side, drop edge = successor side (end→start FS, start→start SS, end→end
  FF, start→end SF). Duplicates and loops (`downOf`, `lkWhy`) are refused.
- **Link layout** (decision 21), two passes. Pass 1 collects every drawn link
  as one automatic route (`rts`) with two ports (`port()`: edge `x`, row
  centre `c`, end `y`, half-height `hh`, slide room `sl`, free space `m`;
  markers are `v` ports `vd` above/below). Hidden chain links count, so
  selecting doesn't move lines. `fanOut()` spaces ends along each edge (≥ 9px,
  sorted by the other end's row so they don't cross; a lone end stays
  central). `laneOut()` gives each movable piece (`x`, `a`, `b`, `y`) a lane
  `ln`: longest first, fewest neighbours, then fewest crossings (`xings()`),
  then nearest default, within `gap()` and `route()`'s limits; wide free space
  spreads lanes further. Pass 2 routes with `route(a, b, ln, …)`; `tagAt()`
  steps tags aside, checking only the tags and line ends near a place
  (`PtGrid`, `model/ptgrid.ts`).
- **Nudging** (decision 20): `route()` returns corner points `p`, segment kinds
  `ks` (`s`/`e` stubs, `x` channel, `a`/`b` detour channels, `y` detour, `''`
  fixed) and `[auto, lo, hi]` limits `lim`. A link's `nudge` offsets pieces
  (× `mapZ`), clamped; ends stay on their bar (`c ± sl`). Hit bands `.lnh` (in
  `svg.lnhs`) drag via `lineNudge`/`lnDraw`, redrawing live from
  `geo.lines[i].draw` and saving once with `mutate()`. Identical paths draw once
  unless nudged.
- **Zoom** (`mapZ`, 0.5–2) is a redraw, not a transform: geometry is
  multiplied by `mapZ`, `--z` is set on `#grid`, map CSS sizes are
  `calc(…*var(--z,1))`, `.tl` resets `--z` to 1. `zoomTo()` batches to one
  frame and keeps the point under the cursor.
- **Label column** (`lbW`, 100%-zoom px; `null` = 170/250/330 by window):
  drag `.lbw`, Left/Right, double-click reset (`lbSet`); `lbWidth()` clamps to
  120px … 60% of the view. Under 240px `#grid` gets `lbn` (hides owners and
  release pills).
- **Step widths** (#53, decision 25): `S.stepW` per step; others use `CW0`,
  the viewer's `stDef` or automatic (room after labels, ≥ 146px, 126px under
  600px wide, ≥ `keyW()` + 68 with filling bars). Minimum `stMin()` (task box
  width + 28, else `STMIN` 60). Drag `.stw` in `.hst` (`stSizing`;
  the width being dragged is `setStLive()` in `state/sizes.ts`, read by
  `stOwn()`; saved by `stPut` in one `mutate()`); Shift+drag sets
  `stDef` (`stSet`); Left/Right and double-click as for labels; *Plan
  settings → Reset step widths* clears `S.stepW`.
- **Panning** (`panning`, view only): dragging empty map space scrolls sideways (`hsSet`) and vertically (`scrollTo`). Capture
  phase; with Space held (`spacePan`) it starts over bars too.
- **Row reorder** (`rowMvStart`/`rowMvAt`/`rowMvEnd`): dragging a `.labels`
  row up or down; `rowSlots` lists legal drops (same type before/after,
  or into a parent with none of that type). Milestones and externals use
  `markSlots` (#175): a spot in the group on each side of every row edge, so
  one height can offer several (`alt`, e.g. last in 1.1, between 1.1 and 1.2);
  `rowSlotAt` picks the one nearest a level (the pointer's x in the labels;
  for a marker drag, the item's own), then the item's own group, then the
  deeper. The drop line starts at that level's indent.
  Drops call `rowPut` (`mapDrag.ts`) → `placeItem`, `placeMark` (or `prioPut`
  with Priority rows); `placeItem` is also used by *Move up/down* and the task
  *Feature* field. Bar and marker drags (above) reuse the same spots and drop.
- Objective and feature rows end in a "+" (`.lra`, `data-addto`) that adds a
  child via `addItem()`; hover/focus only with a mouse, always shown on touch.
- **Export** (`state/mapExport.ts`, #334, decision 108): the sidebar's *Export* > *The map as a picture*
  (on the map only). `mapSvg()` copies `#grid` as drawn (collapsed rows,
  filters, lines and tags), undoes the sideways scroll (`hscroll.ts`'s inline
  transforms), drops the link handles, and puts it with the page's CSS, the
  theme's tokens (read with `data-theme=light` for the light export) and the
  sprite symbols it uses into an SVG `<foreignObject>`, with the characters
  XML forbids removed (`xmlSafe`, `model/export.ts`). That loads as a `data:`
  image (never taints the canvas; CSP `img-src` allows `data:`). The PNG is
  drawn at 2× or less within 16384px a side and 16.7M pixels; under 0.5× a
  toast points to the PDF. *PDF* cuts the light image into landscape-page
  slices (960×640 CSS px at 1×, fitted to the width down to 0.6×, or shrunk to fit one page fewer across when under a third of a
  page would spill over, `SLIVER`, never below `PMIN` 0.6×), broken at row edges (`.hdr` and `.lr` bottoms), with the labels
  column repeated on pages after the first across, each drawn
  on its own canvas, so no canvas limit applies to the whole map:
  `#print-map` holds a `.pm-page` per slice (plan name and status date, then
  the slice) on `body`, and `html.pmap` plus a temporary
  `@page{size:landscape}` show only it in print (`map.css`). `afterprint`,
  `matchMedia('print')` turning off, or the next export removes all three,
  so the app otherwise prints as before.

#### Grid, Gantt, Releases

- **Grid** (`Grid.tsx`): columns `GCOLS`, editable cells per type `GEDIT`,
  spreadsheet keys; "Depends on" takes `1.2.3 SS+1, M2` (`parseDeps`).
  Moving the selected cell and the column headers' drag and sort live in
  `gridNav.ts`; the Add rows' new item is `addRow()` in `state/items.ts`.
  Name column width (#91, `gnW`; `null` = 320px): `--gnw` on `#gridv`, set
  from `state/sizes.ts`; drag `.gnw` in `th.nmc` (a `<Resizer>`, as every column's edge is), Left/Right,
  double-click reset;
  `gnWidth()` clamps to 160px … 70% of the Grid's width. Longer names end in "…".
  PI and Sprint (#336) are columns, filters (`GVFilt.pi`/`sprint`) and
  groups; their cells and the editor's fields are a `Select` over
  `calNames` (`state/planCal.ts`: the plan team's PI and sprint names from
  `GET /api/sprints?team=`, when the Calendar module is on and the plan has a
  team; reloaded when the plan's team or the Calendar's sprints change), else
  free text.
- **Gantt** (`Gantt.tsx` → `Timeline.tsx`): dates only; drag or
  resize bars to change `startBy`/`due`. A mouse or pen draws them on a row
  without dates; a finger there scrolls. Opening it centres today.
  Timelines clamp to ±10 years around the status date.
  Milestone and external connection lines (#564): `tlLines()`
  (`model/tlLines.ts`, pure, memoized with `tlLayout` on the plan) gives paths,
  labels for ends that aren't drawn, conflicts and tooltips;
  `TimelineLines.tsx` draws them first in `.tlp`, so bars cover them. A click on
  a marker opens `TimelinePick.tsx`; `tlConnect.ts` drags from a `.tlgrip`. Both
  write through `model/tlPick.ts` (`setMark()`, `setLink()`, which the editor's
  link picker uses too, and why a task can't be connected).
- **Releases** (`Releases.tsx`): the list, or a release page when `relPage` is
  set. *Edit release* opens the drawer (`selRel`); *Show on map* switches to
  the map with it selected. The rail lists them too (`Rail.tsx`).

### Toolbar and panels

- One row above the view, sticky under the app bar (`top: var(--ab)`): view
  tabs, Rows (map only), then what you see: Filter and *View* (`#vwl`: Expand
  all, Collapse features, Critical path, Dependency lines, Link tags, Reset line positions, Find
  an item), then what you change: *Add* (objective, feature, task, milestone,
  external, release) and Undo, then zoom (map only), Legend and Full screen
  (decision 36). It never wraps;
  it scrolls sideways, so menus are `position: fixed`, placed by Radix
  (`ui/menus.tsx`).
- *Add > Feature/Task* go under the selection, else the last objective or
  feature (`addHome()`); the *Add* menu shows where, or disables with a hint.
  `addItem()` expands ancestors and toasts if the filter hides the new task.
- "Showing X of Y tasks" (`#fltsum`) sits under the toolbar only while a
  filter is on. In Releases, Filter and View are disabled; zoom shows only on
  the map.
- Every popover (More, account `#acct`, Filter, Add, View, Legend `#lgd`)
  is a Radix menu or popover (`ui/menus.tsx`), one open at a time. The Legend's
  markup is static and every swatch is a real view element; entries carry
  `data-v` and `Main.tsx` sets `#lgd[data-view]` so CSS shows only what
  applies.
- *Full screen* (`FullScreen` in `Main.tsx`) adds `.fullmap` to `#app` (hides rail,
  header, summary) and requests browser full screen; the class alone is the
  fallback; Esc exits.
- The drawer `#dr` (editor, Plan settings, Release) and History `#hp` close on
  a click outside: a capture-phase `pointerdown` notes a press outside panels,
  dialogs (`.ov`) and `.lnh`; the `click` runs its own handlers, then closes
  unless the open panel changed meanwhile (`Editor.tsx`, `History.tsx`). Drags, presses that moved > 6px and keyboard
  clicks keep it open. Every editor close goes through `closeEditor()`, which
  blurs the focused field first so its change commits.
- **Quick edit** (`surfaces/QuickEdit.tsx`, decision 53): `openItem(id, …)` is
  the one place a click or Enter on an item lands. It sets `sel` as before (so
  the chain highlight, Esc and the outside click work unchanged) and `qe` to the
  same id when quick edit applies; the drawer skips an item while `v.qe ===
  v.sel`, and `setView({ sel })` without `qe` clears it. Ctrl+click (⌘ on Mac),
  Shift+Enter, features, objectives, `planner.clickopens = 'panel'` and windows
  600px or narrower open the drawer. The popover leaves outside presses to the
  page (`onInteractOutside` prevented), so a drag on a bar never closes it and
  the views' own clicks switch or toggle it. After the commit that draws the
  chain, a layout effect measures the popover and picks its side
  (`qePlace.ts` `bestSide`: overlap with `path.e.cl` samples, `.lk.cl` tags
  and `.fup`/`.fdn` items on `#board`). A header drag moves Radix's wrapper
  directly and writes `v.qePos` on drop, after which the popover is anchored
  to that point; `v.qeMin` collapses it. `commit()` clears both when `qe`
  changes or stops matching `sel`.
- **Multi-select and the bulk bar** (`surfaces/Bulk.tsx`, decision 54): `v.msel`
  lists the picked ids in the order picked; it is view state, never saved, and
  cleared on opening a plan or an item. Shift+click toggles (map, Gantt),
  Shift+click on Grid row numbers adds the range from the last pick; Ctrl+A (⌘ on Mac)
  (`Keys.tsx`, not in a field or an open menu/dialog) picks every task,
  milestone and external drawn in the view, Esc clears. Each bulk action is one
  `mutate()`, so one Undo. Shift+drag stays the step-width gesture on step
  edges; Shift+Enter opens the drawer.
- **Context menus** (`surfaces/ContextMenus.tsx`, decision 55): right-click,
  the ContextMenu key, Shift+F10 or a 550 ms long press on touch. Targets: an
  item (map bar or row, Gantt bar or row, Grid row), the multi-selection, a
  dependency line (`.lnh` via `lineLink()` in `mapDrag.ts`, or its tag), a step
  header (`.ch[data-step]`), a plan in the sidebar, a release marker
  or list row, and empty map space. Deleting goes through a submenu, a second
  deliberate step; plan actions open the plan first. A map row's *Add ›* (#219)
  adds a task, feature, objective, milestone or external above or below the
  row: `addSpot()` in `model/addAt.ts` works out where (a group and an index
  among `groupRows()`, re-pointing the `after` of placed milestones around it)
  or why not, `addAt()` creates and places it in one `mutate()`, and the
  highlighted option draws the row-drag drop line (`addLine()` in `mapDrag.ts`)
  where `addPreview()` finds it on a copy of the plan.
- **Re-rendering panels**: React updates the drawer, menus, summary, History,
  Releases and the Integrations cards in place, so focus, the caret, a value
  being typed, scroll and open `<details>` survive a re-render. Give list
  items stable keys (the item or release id) so they keep their state. The
  map, Grid and Gantt canvases keep their own scroll handling.
- Editor: primary fields first; link override, pinned step and *Show under* in
  `details#ed-more` (open state `planner.edmore`; decision 32).
- **Search / Quick find** (`surfaces/Search.tsx`, `searchGroups.tsx`, decision 103):
  the app bar's or the sidebar's search box, Ctrl+K (⌘ on Mac) or `/` open a modal `.ov.top` dialog,
  a cmdk list (`web/src/ui/cmd.tsx`, decision 276). Actions are `commands.ts`'s
  `COMMANDS`, grouped; Ctrl+K on a marked item lists what can be done with it, then
  the values to pick (`searchItem.tsx`), by the Grid's rules for what can change.
  The open plan is matched in the page (`model/search.ts`, with computed states
  and dates), and so are the plans (`findPlans()`: the page's plan list, and the
  archived ones, read as search opens); other plans' items and people come from `GET /api/search`
  (`server/search.ts`). Both use `shared/search.ts` for the query language and
  matching. Find on map (`state/search.ts`'s `hits`, outside the plan store) rings
  every match on the Map, Grid and Gantt and fades the rest. `?` opens the
  shortcuts list (`surfaces/Find.tsx`).
- **Shortcut labels** (#277): shortcuts are written platform-neutral (`'Mod K'`)
  and shown through `state/platform.ts`'s `kl()` (`model/keys.ts`'s
  `keyLabel()`): ⌘K, ⇧, ⌥ on a Mac, iPhone or iPad (detected once from
  `navigator.userAgentData`, `platform`, then `userAgent`), Ctrl+K, Shift, Alt
  elsewhere. The handlers take Ctrl or ⌘ on every platform. The keys are written
  once, in `state/shortcuts.ts`'s `KEYS`: handlers ask `pressed(e, id)`, which
  goes through TanStack Hotkeys' matcher (`model/keys.ts`'s `keyIs()`, decision
  278), and the sheet, menus and tooltips show the same entry.

### Baseline compare (`model/compare.ts`, `state/baseline.ts`, decision 109)

- `comparePlans(base, now)` is pure: it runs `planCalc()` on both plans
  (steps are computed, never stored) and returns `items` (one `ItemDiff` per
  added, removed or changed item: `step {from, to, delta}` with `delta > 0`
  later, `unplaced` (the step a milestone or external had, now that it waits
  on nothing and has none; never also a `step`), changed `dates`, `owner`, `status`, `parent`, `itemType`,
  `linksAdded`/`linksRemoved`),
  `byId`, `spans` (the baseline span of each item whose dates moved, for the
  Gantt) and
  `totals`. Items match by id. The Status report (#332) reuses it.
- `state/baseline.ts` keeps the picked version (History > *Versions* >
  *Compare*) under `planner.base.<plan id>`, fetches it when the plan opens,
  and recomputes `compared` (a `cell`) after every plan change, so every view
  reads one comparison. It recomputes only when `planCalc()` ran (`C.step` is
  new), skips a result equal to the last, and forgets the pick only on a 404.
- Drawing: the map's `cmpLayer()` (`surfaces/mapCompare.tsx`) adds ghosts,
  step badges and *New* marks in `layoutMap()`, on top of the stage, so link
  routing's memo (`pre.key`) is untouched; the Gantt (`Timeline` with `full`)
  draws `.tbase` bars from `spans`; the Grid inserts a *Change* column (`chg`,
  outside the Grid views) second; `BaselineBar` (`surfaces/Baseline.tsx`)
  shows the totals, the removed items and *Stop comparing*.

### Live sync (`model/sync.ts`, `surfaces/Sync.tsx`)

- The plan's optional `sync: {int, scope}` (in `norm()`, logged as "Live
  sync") says which integration and scope it follows. Kept in the plan rather
  than server-side so it travels with backups and versions and is the same for
  everyone; integration settings and tokens stay server-side.
- `syncRows()` turns records into Jira-CSV rows with a fixed field map, then
  `buildImport(src)` and `impApply()` (`model/import.ts`) match and add exactly as a
  Jira CSV import does; `syncApply()` then sets the `owns` fields even when
  blank and fills a missing `url`. Jira records carry `sprint` (the active
  sprint, else the last) when the admin sets `sprint_field`. `syncRun()` applies on a copy first and
  calls `mutate()` only when something changed; `syncGone()` lists keyed items
  missing from the pull (never deleted).
- `syncCheck()` (`SyncRunner`) runs on opening a plan and every minute: a cached pull whose
  `ts` differs from `planner.syncseen.<planId>` is applied, unless a field has
  focus. Two tabs open on one plan can both apply a pull and then conflict.
- `syncPending()` compares keyed tasks with the pull for *Send changes*
  (`#syd`). Settings cards: `Integrations.tsx` in `#ap-intb`; the admin
  token lives in `sessionStorage` (`planner.intadmin`).

### Saving (`state/store.ts`)

- Plans live on the server only (no opening from disk and no localStorage
  mode; decision 49).
- `save()` debounces; `flush()` saves and returns a promise (`savingP`). A 409
  sets `conflicted` (autosave pauses) and opens the conflict dialog: *load
  theirs* or *keep mine* (forced save). A 404 marks the plan gone (`goneId`)
  and stops saving it.
- Other people's saves (#56): `poll()` runs every 10 s
  (`setTimeout`, so slow replies don't stack) while the tab is visible, and
  on `visibilitychange` back to visible. It fetches the plan list (no plan
  data; also refreshes the sidebar) and fetches the open plan only when its
  `rev` is newer than `cur.rev`. `pullIn()` loads it keeping this page's
  view state (`VIEW_KEYS` and each item's `collapsed`; selection, editor,
  filters, zoom and scroll live outside the plan), sets `cur.rev` and
  `lastSaved` so nothing is saved back, clears Undo so it can't revert their
  change, and toasts whose changes loaded. It waits (`behind`) while the page
  has unsaved edits or a save in flight (autosave then meets the 409 and the
  conflict dialog, until #55 merges), a plan field (`#dr`, `#gridv`, `#ttl`)
  has focus, or a drag is on; leaving the field checks again.
- Undo keeps the last 80 snapshots (`histPush`).
- CSV: downloads start with a BOM and prefix cells starting `= + - @` with
  `'`; import strips that quote. Import dates are M/D/Y unless the first part
  can't be a month (then D/M/Y); imported links that would loop are dropped.
- Import's preview (#186, `model/importPick.ts`, `surfaces/ImportPick.tsx`):
  `buildImport()` without `pick` builds every row and maps each row to its item
  (`rowItem`) and the rows it waits on (`rowDeps`); `impTree()` lays that out in
  plan order and `impResults()` says New / Updates / No change on a copy of the
  plan. The ticks (row indexes, dialog state only) go back in as `pick`: every
  row's item is still made so a picked row lands where it would, then only
  picked items and the items above them are kept; the ones kept only to place
  others are `ctx` and never updated, and links with one end unpicked are cut
  (`cut`), except a picked row's link to a row whose item the plan already has
  (`ImportSrc.has`, #663): that one is made to the plan's item. With every row
  ticked the dialog passes no `pick`, so the import is the same as before.
- Importing again (#663): `impApply()` returns `ch`, the plan's items it
  changed, and `impDry()` runs it on copies; the summary, the Result column
  (`impResults()`) and the toast all count from that, so they agree with what
  Import does. A row that repeats a ticket key makes nothing (`Built.dup`).
- Placing imported rows (#239): `ImportSrc.place` says where a task with no
  feature and a feature with no objective go: an item already in the plan
  (`{id}`) or a group made up by name (`{name}`, `auto`); `Built.loose` says
  whether any row needed it, so the dialog shows those choices only then (into
  this plan, `impLoose()`: only while a row the plan doesn't have needs it).
  `ImportSrc.under` holds the parents picked per row in the preview (a plan
  item `{id, type}` or another row's item `{row}`), applied only when the type
  fits. An imported item's parent may therefore be a plan id; `impTree()` puts
  such items at the top. `impMatch()` also matches an objective or feature by
  name anywhere in the plan when exactly one has it (live sync too), and
  reports an item that could be several as `amb` (decision 216). Those and what
  would be added under them are `skip`: the import does nothing with them, except
  for a live pull (`Built.live`), which adds them. With rows picked, `Built.all`
  holds the whole file's items, and those decide the matches. The dialog keeps the
  rows under such a group the import makes up unticked (`Pick a feature`) until a
  parent is picked for them.
- Per-viewer `LS` keys, never in plan data (prefix kept by decision 24):
  `planner.user`, `planner.last`, `planner.demo` (demo person picked),
  `planner.flt.<planId>`, `planner.rows.<planId>`
  (map Rows: `prio` or Breakdown), `planner.gcol.<planId>` (Gantt rows
  collapsed), `planner.gviews.<planId>` / `planner.gview.<planId>` (private
  Grid views, the last one used) and `planner.qf.<planId>` (private saved
  filters), behind a sign-in with the person's id before the plan's, `planner.mapzoom`,
  `planner.lines`, `planner.tags`, `planner.lbw`, `planner.gnw` (Grid Name
  column), `planner.gnotes` (Grid notes in full), `planner.stepw`, `planner.tlh`,
  `planner.drw` (drawer width) / `planner.hpw` (History width; dragged on
  `.drh`, applied as `--drw`/`--hpw`), `planner.theme`, `planner.edmore`,
  `planner.plansrail` / `planner.teamrail` (rail sections collapsed; `planner.pagesrail` and `planner.relrail`, of the
  *This plan* and *Releases* sections that #1066 and #1067 took out of the sidebar, are no longer read),
  `planner.edsec` (editor sections open), `planner.clickopens` (what a click
  opens), `planner.keys` (`'0'`: single-key shortcuts off), `planner.recent` (Quick find's recent picks and searches),
  `planner.namehint`, `planner.notex.<planId>` (sample note dismissed),
  `planner.syncseen.<planId>` (last live-sync pull applied), and per signed-in
  person `planner.oooview.<person>` (Calendar tab), `planner.ooohide.<person>` /
  `planner.oooshow.<person>` (people hidden, what's shown),
  `planner.weekmode.<person>` / `planner.weekhours.<person>` (Week view's days
  and hours); in `sessionStorage`, `planner.intadmin`. Every key is listed in
  `state/prefs.ts`.
- *More* > *Plan settings* (`PlanSettings.tsx`) is saved in the plan, for
  everyone; *Settings* (the gear, `Settings.tsx`) holds this browser's
  preferences, plan storage and the integrations. Your name, theme and the connection status are also in the account menu
  `#acct` at the foot of the sidebar (`Rail.tsx`). New settings go wherever they are stored.
- Theme: `setTheme()` (`store.ts`) sets `data-theme` on `<html>` (removed for System, so
  `color-scheme: light dark` follows the OS). An inline script in `<head>`
  applies it before paint. Colours are `light-dark()` tokens; the rail is
  dark in both themes.
