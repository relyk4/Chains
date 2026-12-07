# HTTP API

The page talks to the server only through this API, and scripts can use it
too. Paths, status codes, JSON shapes and error texts are a contract: the
suite in `tests/api/` pins them. How to run the server is in
[HOSTING.md](HOSTING.md).

## Rules for every request

All JSON. Send `X-User: <name>` (URL-encoded) to attribute changes; with
`--trust-user-header` the server uses that header instead, answers 401 to any
request but `/api/health` without it, and ignores `X-User`. The server
answers only to a `Host` that is an IP address, `localhost`, this machine's
name or one in `--allowed-hosts` (403 otherwise). Writes (POST, PUT, PATCH,
DELETE) must send `Content-Type: application/json` (415 otherwise), and one
whose `Origin` is `null` or matches neither its `Host` nor those names gets
403. Malformed plan data (for example `items` that isn't a list) or a
non-integer `base_rev` gets 400.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Server check: `{ok, version, timezone, today}` (`today` is `YYYY-MM-DD` in the server's `--timezone`), plus `signin: true` and `user` (the signed-in name, or `null`) with `--trust-user-header` or `--demo-users`; with `--demo-users` also `demo: {team, people, seeded}` |
| GET | `/api/plans?archived=1` | List plans (archived ones with the flag) |
| POST | `/api/plans` | Create `{name, data}` or copy `{copy_from}` |
| GET | `/api/plans/{id}` | Plan with data and `rev` |
| PUT | `/api/plans/{id}` | Save `{data, base_rev}`; 409 `{rev, updated, updated_by}` if someone saved first. If only view state changed (tab, collapsed rows, timeline), it is kept without a new rev or version and the reply is `{rev, updated, unchanged: true}`, where `rev` is your `base_rev`. 400 for a bad plan shape, such as `decisions` that isn't a list of objects with an `id` |
| PATCH | `/api/plans/{id}` | `{name}`, `{archived: true/false}` or, behind a sign-in, `{team: id or null}` |
| DELETE | `/api/plans/{id}` | Delete an archived plan for good |
| GET | `/api/plans/{id}/versions` | Version list |
| POST | `/api/plans/{id}/versions` | Named version `{note, base_rev}`; 409 if `base_rev` is given and stale |
| GET | `/api/plans/{id}/versions/{vid}` | One version's data |
| POST | `/api/plans/{id}/restore` | Restore `{version_id}` |
| GET | `/api/plans/{id}/changes?item=&limit=&before=` | Change log |
| GET | `/api/export` | Every plan, for backup `{exported, version, plans}`; for an admin behind a sign-in also `team_data` (people with their own floating holiday allowance, teams, OOO with its type and `days`, holiday changes, everyone's floating holiday allowance, sprints and capacity, and retrospectives (by id; a restore only adds missing boards), named by team name, sign-in id and sprint dates) when there is any |
| GET | `/api/me` | Behind a sign-in: `{signin: true, person, team, can_create_team, modules}`; without one `{signin: false, person: null, team: null, locked}`, `locked` the module ids `--modules-off` turns off (#330) |
| GET / PATCH | `/api/modules`, `/api/modules/{id}` | Behind a sign-in: each module `{id, name, description, on, locked}` (`calendar`, `poker`, `decisions`), the Calendar with `options: {half_day_pto}`. Admins: `{on}` turns a module on or off; `{half_day_pto}` on `calendar` allows half-day PTO (#202, off until set). `decisions` (#330) owns no paths: off, the page hides the Decision log and Search leaves decisions out |
| GET | `/api/search?q=&limit=&exclude=` | Search: `{plans, items, items_total, people}`; plans by name, items, releases and decisions (`type` `dec`, while the Decision log is on) in every live plan (up to `limit`, default 50, at most 500; `exclude` skips one plan id) each `{plan, plan_name, id, type, name, …, snippet}`, and behind a sign-in the people you may see `{id, name, team_id}`; 400 when the query is too long |
| GET | `/api/people?limit=&offset=&filter=&team=&q=` | Behind a sign-in: everyone listed (the admin's list settings may hide inactive or unmapped people), `{id, login, name, team_id, role, ext_id, created, rev, last_seen, can}`, plus `capacity_pct` for those who may change it; `can` lists what you may change (`name`, `team`, `role`, `capacity`). With `limit` (at most 200), one page `{people, total, offset, limit, team, counts}`, `filter` `team`, `none` or `all` and `q` matching name or sign-in id. 404 without a sign-in |
| PATCH | `/api/people/{id}` | `{name, team_id, role, capacity_pct, rev}` (any of them; `capacity_pct` 1 to 100, or null for 100); 403 when your role doesn't allow it, or to move someone in or out of a team that follows its group; 409 `{error: "conflict", rev, updated_by, current}` when `rev` is not the stored one |
| GET / POST | `/api/teams` | Behind a sign-in: teams `{id, name, size, ext_id, created, rev, group, pm_group, source, follows, can}` (`can`: `rename`, `delete`, `map`; `follows`: its members come from its group) / add one `{name}` (admins, 201) |
| GET / PATCH | `/api/teams/settings` | Behind a sign-in: who *People & teams* lists `{inactive_days, mapped_only, groups}` (`groups`: the server reads `--groups-header`). Admins change `{inactive_days}` (0, off, to 3650) and `{mapped_only}` |
| PATCH / DELETE | `/api/teams/{id}` | Change `{name, group, pm_group, source, rev}` (any of them; the name for its PM or an admin, the groups and `source` `chains` or `group` for admins only, `source: "group"` needing `--groups-header`) / delete `{rev}` (admins); its people and plans are left with no team; 409 as for people |
| POST | `/api/team/restore` | Admins: restore an export's `{team_data}`, matching teams by name, people by sign-in id, OOO by person and days, sprints by team and dates, and retrospectives (by id; a restore only adds missing boards), and updating them instead of adding copies; OOO or a sprint overlapping a different one is skipped. Returns counts per kind and `summary` ("5 people, 1 team, 8 OOO entries, …"); *Import* calls it for a backup that has `team_data` |
| GET | `/api/team/changes?since=` | Behind a sign-in: the change counter `{seq, changes}`; with `since`, the changes you may see after it (`{seq, at, kind, record_id, team_id}`) |
| GET | `/api/team/history?team=&limit=&before=` | A team's changes, newest first, for its PM or an admin (every team's without `team`): `{seq, at, by, kind, record_id, team_id, before, after, summary}`; 403 for anyone else |
| GET | `/api/ooo?from=&to=&team=&year=` | Your team's calendar for a date range; see [details](#your-teams-calendar-for-a-date-range) |
| GET | `/api/ooo/out` | Behind a sign-in, with the Calendar on: what the page needs to flag tasks whose owner is out (#200): `{on, today, sprint, people, out}`. `on` is the Calendar's *Flag tasks whose owner is out* option (when off, the lists are empty); `people` `[{id, name, login}]` are those you may see, for matching owners; `out` `[{person_id, start, end}]` are runs of PTO or Holiday days from today for a year (part-day OOO doesn't count); `sprint` `{name, start, end}` is your team's current sprint, or null |
| POST | `/api/ooo` | Add time off; see [details](#add-time-off) |
| POST / DELETE | `/api/ooo/worked` | `{person_id, day}` (`person_id` defaults to you): mark a federal holiday worked (#208), a working day for that person and back in their bank / take that back, booking it as Holiday again (400 when their bank is full); yourself, your team's PM or an admin; returns their bank, `worked` and `capacity`. Marking is refused (400) when Holiday banking (#222) is off, or is "after" and the day hasn't passed or had time off |
| PATCH / DELETE | `/api/ooo/{id}` | Change `{start, end, note, days, type, rev}` (any of them; new dates without `days` keep each day's type, a move shifting them and new days taking the nearest day's; `type` alone sets every working day; new Holiday days are checked as for adding) / delete `{rev}`; 403 as for adding; 409 as for people |
| GET / POST / DELETE | `/api/feed` | Behind a sign-in: whether you have a calendar feed `{on, created, path: null}` (only the token's hash is kept) / make a new address, the only reply with its `path`, which turns the old one off / turn it off (#205) |
| GET | `/feed/{token}.ics` | The calendar feed (#205): an iCalendar file of the token owner's team's time off from 90 days back to a year ahead (PTO and Holiday days as all-day events, part-day OOO as timed events in UTC) and the team's holidays. Needs no sign-in header: the token is the key. 404 for an unknown token, without a sign-in proxy, or while the Calendar module is off |
| GET / POST | `/api/poker` | Behind a sign-in, with Scrum poker on (#157): the live sessions `{live, sessions, archived}`, each `{id, name, here, stories, done}`; `archived` is the last 50 ended sessions, newest first, each `{id, name, created, ended, stories, done, points}` (Unix seconds; `points` sums the agreed estimates) / start one `{name}` (201, you join it). Sessions are kept in memory only, never stored |
| GET | `/api/poker/{id}?rev=` | The session as you see it `{id, name, rev, here, revealed, current, started_ago, ends_in, options, deck, auto, stories, people}` (and you're in it for 20 seconds); `ends_in` is the vote timer's seconds left by the server's clock, and a timer that ran out reveals on this request; before the reveal others' votes are only `voted: true`. With the current `rev`: `{rev, unchanged: true}`. 404 *Session not found* once it ended |
| POST | `/api/poker/{id}/join` · `/leave` · `/watch {on}` · `/vote {card}` · `/reveal` · `/revote` · `/skip` · `/save {sp}` · `/next` · `/undo` · `/options {timer, auto_reveal, deck, auto_point}` · `/end` · `/current {story}` | Scrum poker session actions; see [details](#scrum-poker-session-actions) |
| GET | `/api/poker/archive/{id}` | An ended session, read-only (decision 98): `{id, name, created, ended, stories}`. 404 *Session not found* once it fell off the last 50 or the server restarted |
| GET / POST | `/api/retros?team=` | Behind a sign-in, with Retrospectives on (#329): `{live, boards, finished}`; `boards` are the open ones, each `{id, name, team_id, team, sprint_id, sprint, created, finished, cards, actions, here}`, `finished` the finished ones, newest first, the same without `here`; `team` a team id or `none` narrows both / start one `{name}`, `{sprint_id}` (a Calendar sprint: the board takes its name and team; 400 while the Calendar is off) or `{name, team_id}` (201, you join it; the team defaults to yours; 403 for a team you can't see; 409 once you have 20 open). Only boards of teams you can see (admins: all) and boards with no team are listed or opened; others are 404 *Retro not found*, invite links included. A new board carries the open actions (up to 50) of its team's last finished retro. Boards are in the admin's team-data export (`retros`) and a restore adds only boards whose id is missing. Boards are stored, so they survive a restart |
| GET | `/api/retros/{id}?rev=` | The board as you see it `{id, name, rev, team_id, team, sprint_id, sprint, created, finished, facilitator, can_facilitate, columns, hidden, revealed, ends_in, dots, dots_left, here, people, cards, carried}`; each card `{id, col, text, by_name, mine, votes, voted, group, owner, task}`, where `text` and `by_name` are null, `owner` empty and `group` and `task` null for someone else's card while `hidden` and not `revealed`, and `task` is `{plan, plan_name, item, feature, gone, status}` or null. `carried`: last retro's actions not done yet. With the current `rev`: `{rev, unchanged: true}`. 404 *Retro not found* |
| POST / PATCH / PUT / DELETE | `/api/retros/{id}/join` · `/leave` · `/cards` · `/cards/{card}` · `/cards/{card}/vote` · `/group` · `/task` · `/columns/{col}` · `/reveal` · `/options` · `/finish` | Retro board actions; see [details](#retrospective-board-actions) |
| POST / PUT / DELETE | `/api/poker/{id}/stories` · `/stories/{story}` | Add `{stories: [...]}`, each `{title, desc}`, `{key}` or `{plan, item, code, step}` (a plan story must be a task) / reorder `{order}` (every story id once) / remove one; `POST /stories/remove {ids}` removes several |
| GET | `/api/holidays?year=` | Behind a sign-in: the year's team holidays `{year, holidays, federal, overrides, can_edit}`: `holidays` the days off (`{date, name}`), `federal` the 11 US federal holidays on their observed dates with `off` (the id of the change that turned it off, or null), `overrides` the admins' changes `{id, date, name, kind, rev}` |
| POST | `/api/holidays` | Admins: `{kind: "off", date}` turns that year's observed federal holiday off; `{kind: "add", date, name}` adds a day off for everyone |
| DELETE | `/api/holidays/{id}` | Admins: undo a change `{rev}` (turn the holiday back on, or remove the added day); 409 as for people |
| PUT | `/api/floating/default` | Admins: `{allowance}`, the floating holidays in everyone's Holiday bank per calendar year (0 to 50; 1 until set) |
| PUT | `/api/floating/banking` | Admins: `{mode}`, Holiday banking (#222): `off`, `any` (until set) or `after` (full days once the date has passed); the calendar's `bank.banking` |
| PUT | `/api/floating/people/{id}` | The person's PM or an admin: `{allowance}` for that person alone, or `null` for everyone's; returns their Holiday bank this year |
| GET | `/api/timeoff?team=&year=` | The Time off tab for a year; see [details](#the-time-off-tab-for-a-year) |
| POST | `/api/timeoff/check` | `{person_id, days, half, id}`: what booking PTO on `days` does (`half`: those that are half days, 4 h each): `{check: {on, hours, before, after, short}, name}` (the balance on the first day, accrual by then included; `id`: the entry being changed). Anyone who may book for the person |
| POST | `/api/timeoff/ledger` | The person's PM or an admin: `{person_id, kind, day, hours, note}`, `kind` `adjust` (hours added, negative to take; a note is required) or `set` (the balance as of `day`, from HR); returns their row |
| POST | `/api/timeoff/redo` | The person's PM or an admin: `{person_id, year}`: record that year's end (payout and carryover) again; 400 when it isn't recorded yet or the next year's starting balance came from HR; returns their row |
| PUT | `/api/timeoff/settings` | The team's PM or an admin: `{team, rate, carry, start}`: the default rate in hours per pay day (from the next pay day), the carryover limit, the day starting balances apply from |
| PUT | `/api/timeoff/people/{id}` | The person's PM or an admin: `{rate, joined, start_balance, year}`: their own rate (`null`: the team's; from the next pay day), start date (`null`: none), starting balance for `year`; returns their row |
| GET | `/api/sprints?team=` | Behind a sign-in: your team's sprints in date order (an admin may name any `team`) `{team_id, can_edit, sprints}`, each `{id, team_id, name, start, end, ext_id, board_id, rev, workdays}` (`workdays`: Mon–Fri minus the team's holidays); 403 for another team |
| POST | `/api/sprints` | The team's PM or an admin: add `{team_id, name, start, end, ext_id, board_id}` (`team_id` defaults to yours; the ids are optional tracker ids); 400 when it overlaps another of the team's sprints |
| PUT / DELETE | `/api/sprints/cadence` | The team's PM or an admin: repeat sprints `{team_id, weeks, first, pattern, first_n, ahead, rev}` (`weeks` 1 to 4, `first` the first start date, `pattern` a name with `{n}`, `first_n` default 1, `ahead` default 3) / stop repeating `{team_id, rev}`; changing it removes repeating sprints that haven't started. Returns the `/api/sprints` list |
| GET / PATCH / DELETE | `/api/sprints/{id}` | Read one / change `{name, start, end, ext_id, board_id, rev}` (any of them) / delete `{rev}` with its SP; 403 as for adding; 409 as for people |
| GET | `/api/capacity?sprint=` | A sprint's capacity table; see [details](#a-sprints-capacity-table) |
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

## Details

### Your team's calendar for a date range

GET `/api/ooo?from=&to=&team=&year=`

Behind a sign-in: your team's calendar (an admin may name any `team`) from `from` to `to` (at most 366 days; default today): `{team_id, today, from, to, out_soon, out_today, people, ooo, floating, half_days}`, `people` with `can_edit`, `ooo` entries `{id, person_id, start, end, note, days, rev, workdays}` (`days`: each working day `{day, type, from, to, half}`, `type` `ooo` (part of the day, `from` and `to` as `HH:MM`), `pto` (`half` `am` or `pm` for a half day, #202) or `holiday`; `workdays`: its working days, weekends and the team's holidays left out); `half_days`: whether an admin allows half-day PTO; `out_soon` (#206): who in your own team is out in the next ten working days `{from, to, people, holidays}`, each person `{person_id, name, spans}` with their PTO and Holiday days as stretches `{start, end, days}` (a weekend or holiday between days off doesn't split one), today's absentees first, and the team's holidays `{date, name}` in the window; `worked` `[{person_id, day}]`, the federal holidays in the range each person worked (#208); `bank` `{year, default, banking, can_set_default, people, reminder}` (`banking`: the Holiday banking rule, #222): the Holiday banks you may see for `year` (default `from`'s year), each `{person_id, name, year, federal, floating, own, size, federal_used, other_used, used, left, can_set}` (`federal`: that year's federal holidays less any an admin turned off, each `{date, name, worked}` with `worked` `{by, at}` or null; `size` = federal + `floating`; `used` = federal not worked + Holiday days on other days; yours, or as a PM or admin the team's), and from 1 November `reminder` `{year, by, people}`, who still has Holiday days left this year

### Add time off

POST `/api/ooo`

Add time off `{person_id, start, end, note, days, type}` (`person_id` defaults to you; `days` as above for any working days, quarter hours with `from` before `to` for OOO and no times for PTO and Holiday, and `half` `am` or `pm` for a half PTO day when an admin allows half days (#202; 4 h, 0.5 SP); working days it leaves out take `type`, `pto` or `holiday`, default `pto`); yourself, your team's PM or an admin; 400 when it overlaps that person's time off, when a day is bad, when it adds a half day while half days are off, or when Holiday days would use more than the person's Holiday bank has left that year (#208). This and the changes below return `capacity`: each sprint whose available SP it moved `{sprint_id, sprint, planned_sp, from, to}`

### Scrum poker session actions

POST `/api/poker/{id}/join` · `/leave` · `/watch {on}` · `/vote {card}` · `/reveal` · `/revote` · `/skip` · `/save {sp}` · `/next` · `/undo` · `/options {timer, auto_reveal, deck, auto_point}` · `/end` · `/current {story}`

Anyone signed in, any team. `card`: one of the session's `deck` or `null` (409 after the reveal); `options` (decision 96): `timer` 0 or 10–3600 seconds, `deck` `fib`, `modfib` or `pow2` (restarts the round), `auto_point` `off`, `same` or `near`; a consensus reveal saves its value as `auto {sp}` (decision 97), `undo` puts back what the story and task had; `save` (409 before the reveal) sets `sp` (0 to 999 in halves) on the story and, for a plan task, its Story points through a normal save, then moves to the next story. Each returns the session

### Retrospective board actions

POST `/api/retros/{id}/join` · `/leave` · `/cards {col, text}` · `/cards/{card}/vote {on}` · `/cards/{card}/group {into}` · `/cards/{card}/task {plan, feature, owner}` · `/reveal` · `/options {hidden, timer}` · `/finish`; PATCH `/cards/{card} {text, owner, col}`; DELETE `/cards/{card}` · `/cards/{card}/task`; PUT `/columns/{col} {name}`

Anyone signed in, any team. `col`: `well`, `improve` or `actions`; a card's text is up to 500 characters and only its writer changes it; its writer or the facilitator removes it. `vote`: add (`on: true`) or take back a dot; everyone has 5 per board (409 *You've used all 5 dots*). `group`: `into` a card puts this one (and its group) in that card's group and column, `null` takes it out. `task`: an action card becomes a task under the feature `feature` of plan `plan` through a normal save (History shows *… via Retrospectives*); DELETE takes the task back out of its plan (Undo): only the action's writer or the facilitator (403), and 409 *That task has changed since; remove it in the plan* when its fields or links changed. While cards are hidden, `task`, `vote`, `group` and PATCH `owner`/`col` on someone else's card are 409 *Reveal the cards first* (`task` on any card). The facilitator (who started the board) or an admin: `reveal`, `options` (`hidden` cards until the reveal, on by default; `timer` 0 or 10–3600 seconds, an end time on the server) and `finish`; others get 403. After `finish` the board is read-only: every change is 409 *This retro is finished; it's read-only*. Each returns the board, `leave` `{left}`

### The Time off tab for a year

GET `/api/timeoff?team=&year=`

Behind a sign-in (#210): the Time off tab for `year` (default this year): `{year, today, team_id, can_edit, settings: {rate, rates, carry, start, day_hours}, paydays: {done, total, next}, rows, totals, banner}`. A row per person `{person_id, name, joined, can_edit, start, rate, custom, accrued, taken, taken_days, adjusted, balance, booked, booked_days, projected, payout, carries, neg_carry, paydays_done, paydays_left, lines, holiday}` (PTO in hours; `lines`: the ledger; `holiday`: their Holiday bank). A PM gets their team, an admin any `team`, a member only their own row (`totals` and `banner` null). The first read after Dec 31 records each person's payout over the carryover limit and carryover, once

### A sprint's capacity table

GET `/api/capacity?sprint=`

Behind a sign-in, for the sprint's team: `{sprint, ended, can_edit, rows, totals}`, a row per person `{person_id, name, in_team, planned_sp, base_sp, completed_sp, ext_id, rev, ooo_days, worked_days, available_sp, flag}` (`ooo_days`: their days off in the sprint, PTO and Holiday working days; part-day OOO doesn't count; `worked_days`: federal holidays in it they worked, each a working day more than the team's (#208); for a member, others' `completed_sp` is null; `available_sp`: full SP (`base_sp`, else `planned_sp`) less `ooo_days` plus `worked_days`, never below 0; `flag`: `open` when planned is above available, `ack` while kept anyway, `""` otherwise, and always `""` once the sprint has ended) and `totals` `{planned_sp, available_sp, completed_sp, flagged}`. `/api/sprints` gives each sprint its `totals` too
