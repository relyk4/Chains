# Architecture

## Repository layout

```
server.py              Python 3.8+ stdlib HTTP server + SQLite storage + JSON API
static/index.html      Page markup and the icon sprite; loads app.css and js/*.js
static/app.css         All styles (tokens first; see DESIGN.md)
static/js/             The app script as classic scripts, loaded in order (below)
data/                  Live data (planner.db, backups/). Gitignored. Never touch.
tests/test_server.py   API tests (unittest, stdlib)
tests/ui/              jsdom smoke test (dev-only, npm)
docs/                  This file, DECISIONS.md, BACKLOG.md, DESIGN.md, design-gallery.html
Dockerfile, docker-compose.yml, start.sh, start.bat
```

## Server (`server.py`)

- `ThreadingHTTPServer`. Each API request reads its body first, then runs
  under one global `LOCK` with its own SQLite connection (WAL) and one
  transaction, and is answered after the lock is released, so a slow client
  can't stall others.
- Tables:
  - `plans(id, name, created, updated, updated_by, rev, archived, data)`:
    `data` is the plan JSON, stored whole.
  - `versions(id, plan_id, rev, ts, user, note, nchanges, data, created)`:
    full snapshots; `created` is when the version was first written.
  - `changes(id, plan_id, rev, ts, user, item_id, item_type, item_name, field, old, new)`:
    one row per changed field.
- **Request checks** (`blocked()`, before anything is read): the `Host` must
  be an IP address, `localhost`, this machine's name or in `--allowed-hosts`
  (`*` turns the check off), else 403; this stops DNS-rebinding pages. Writes
  (`WRITE_METHODS`) with an `Origin` that is `null` or matches neither the
  `Host` nor an allowed name get 403, and writes must be
  `Content-Type: application/json` (415). Every response carries
  `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and a CSP
  (`inline_script_csp()` hashes the inline theme script in `index.html`).
- **Validation**: `check_plan()` rejects plan data of the wrong shape (items,
  links, releases not lists or objects, non-scalar ids, non-number lag) with
  400, as does a `base_rev` that isn't an integer (`_rev()`).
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
    A changed priority order (`prio`, #73) is one row per save: a "Priority"
    row on the task when one task's move explains it (old and new rank, or
    "Not prioritized"), else a "Priority order" row on `plan` with the old and
    new order. Tasks deleted in the same save are left out.
  - Versions coalesce: a save with no note from the same user within
    `--coalesce` seconds (default 120) of the latest version's `created`
    updates that version instead of adding one.
  - `POST …/versions` (Save version) takes `{note, base_rev}` and answers 409
    when `base_rev` is stale.
- **Backups**: `backup_now()` copies the database with SQLite's backup API to
  `<data>/backups/planner-YYYY-MM-DD.db` at startup and then hourly if today's
  copy is missing, keeping the newest `--backups` (default 14; 0 = off).
- **Attribution**: the `X-User` header (URL-encoded) from the account menu's
  name.
- **Integrations** (decision 37; README *Integrations*): off unless started
  with `--integrations` (`CFG["integrations"]`; `_http()` checks it on every
  call). `INT_KINDS` maps a kind (`jira`, `github`, `gitlab`) to a provider
  class with `deployments` (its cloud and on-premises tabs), `cloud_base` (a
  fixed cloud API address, or None when typed), `cloud_hosts` (to guess the tab
  for older settings), `fields`/`hints` (what its Settings card shows),
  `test(cfg)`,
  `pull(cfg, scope)` returning normalized records `{key, url, title, type,
  status, status_category, assignee, due, start, done, parent_key, blocks,
  labels, release}`, `owns(cfg)` (plan fields the tracker decides), and
  `push(cfg, change)` / `create(cfg, item)`. Tables `integrations(id = kind,
  enabled, can_write, can_create, interval, cfg, token, …)` and
  `int_pulls(int_id, scope, ts, records, error, error_ts)`, the cached pull.
  `route_int()` handles `/api/integrations…` and `/api/plans/{id}/sync|push`
  outside `LOCK`, taking it only around its own reads and writes; `int_public()`
  never returns the token. The stored `cfg` keeps both tabs' values;
  `int_effective()` (via `int_cfg()`) gives calls only the chosen deployment's,
  so a cloud never gets a CA bundle, self-signed or http option. Nothing calls
  out for a disabled row. `poll_loop()` pulls each scope an open plan links
  to every `interval` minutes. Redirects to another host are refused so the
  token can't leak; `--integrations-admin-token` is required with
  `--integrations` and guards the settings PUT (`X-Admin-Token`, compared with
  `hmac.compare_digest`). Each successful push writes a `changes` row ("Sent
  to Jira: Status", "Created in Jira").
- **Integration limits**: `int_settings()` requires `https` (unless
  `allow_http`), rejects control characters in token and email, and the PUT
  drops a stored token when the base URL's scheme or host changes. The
  admin's allow-list (`cfg["allow"]`, `_allow()`) bounds every pull (Jira:
  `Jira.jql()` wraps the plan's JQL as `project in (…) AND (…)` and refuses
  unbalanced brackets, then filters keys). `int_pull()` runs one pull per
  (kind, scope) at a time (`INT_RUNNING`), spaces manual syncs by
  `CFG["sync_gap"]`, gives the whole pull `CFG["pull_timeout"]` seconds
  (`cfg["_deadline"]`, checked by `_http()` between chunks), caps pages
  (`INT_PAGES`) and caches any provider failure as an error. `int_links()`
  follows at most `INT_SCOPES` scopes per kind, first come first served
  (`int_follow` keeps when each was first followed; a slot frees only when no
  open plan links it); `int_prune()` drops cached pulls no open plan follows.
  Push takes each key from the plan item and re-checks it against the current
  allow-list (`key_ok()`), and
  refuses keys or Blocks targets the plan's last pull didn't return, checking
  everything before the first call.
- **Static files** come from `static/` with a path-traversal guard; `.js` and
  `.css` types are pinned in `main()`; extensionless unknown paths fall back
  to `index.html`. Routes and options are listed in README.md.

## Client (`static/`)

`index.html` is markup only, plus the SVG icon sprite (`<symbol id="i-…">`,
drawn with `icn()`). The script is classic `<script src>` files (no modules,
no bundler) sharing globals as if one script. Code that runs at load time can
only use names from its own file or an earlier one.

### Files

| File | What's there |
|---|---|
| `js/core.js` | constants (`TYPES`, `LBL`, `KIND`, `XS`, `ZO`), `icn()`, `panelHd()`, date helpers (`dn`, `fd`, `iso`), `mk()`, `sample()`, `blank()`, `norm()`, `histPush`/`mut`/`undo`, `compute()` (including `C.rank`, each ranked task's priority from 1), `relStats()`, `calc()`, `recalc()`, filter (`FST`, `flt`, `fltSet`, `stepsShown`), `rowsVisible()`, the map's row mode (`prioRows`) and `prioPut()`, `selChain()`, `focusSet()`, ticket links (`tkUrl`, `okUrl`, `tkHtml`, `tkSay`) |
| `js/scroll.js` | sideways scrolling of Map, Grid and Gantt (`HSV`, `hsGet`/`hsSet`, `hsFit`, `hsReveal`, `.hsb` scrollbar), wheel/touch handling, `stickTops()` |
| `js/board.js` | link routing (`poly`, `route`, `fanOut`, `laneOut`, `xings`, `tagAt`), `renderStats`, `renderTimeline`, `renderBoard`, editor drawer (`renderDrawer`, `closeEditor`), `render`, actions (`moveTo`, `moveGate`, `addItem`, `addRel`, `del`, `move`, `placeItem`), all map drags, `renderView`, `renderGantt`, releases (`openRel`, `renderRelv`, `renderRailRels`, `relSay`), `fullScreen`, downloads (`csv`, `jiraCsv`) |
| `js/store.js` | `LS` (safe localStorage), `Store` (server or local mode), `save`/`flush`, conflict dialog, `openPlan`, `renderPlans`, `newPlan`, downloads, `boot` |
| `js/grid.js` | `GCOLS`, `GEDIT`, `cellHtml`, `renderGrid`, keyboard moves, `setCell`, `findRef`, `parseDeps` |
| `js/history.js` | History panel: change log and versions (`loadHist`, `renderHist`) |
| `js/import.js` (`// ===== import`) | CSV parser, `.xlsx` reader (zip + `DecompressionStream`), column guessing (including Jira exports), `buildImport`, `impMatch`/`impApply` (re-import updates matched items). The Jira download, `jiraCsv`, sits next to `csv` in `board.js` |
| `js/sync.js` | Integrations: Settings cards (`intLoad`, `intRender`, `intCard`) and a plan's live sync (`syncSet`, `syncCheck`, `syncRun`, `syncApply`, `syncPending`, *Send changes* `#syd`); see *Live sync* below |
| `js/find.js` | Quick find (`qfOpen`; Ctrl/Cmd+K or `/`) and the keyboard shortcuts dialog (`?`) |
| `js/wiring.js` | menus (`menuSet`, `placeMenu`, `menuOn`), filter menu (`renderFlt`), account menu (`meBtn`, `setTheme`), `addState`, Save version (`verOpen`), click-outside closing (`panelSig`), rail and tabs; ends with `boot()` |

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
  items: [{
    id, type: 'obj'|'feat'|'task'|'ms'|'ext', parent,   // ms/ext: null or an obj/feat id ("Show under", display only)
    name, key, owner, status, notes, collapsed,
    deps: [{ id, type: 'FS'|'SS'|'FF'|'SF', lag, st: 'auto'|'blocked', note,
             nudge }],           // nudge: hand offsets of the map line {x,a,b,y,s,e}, px at 100% zoom
    blocker,                     // free text; non-empty makes a task Blocked
    earliest,                    // task pinned to a step (null = auto)
    gate,                        // milestone/external pinned to a gate (null = auto)
    rel,                         // release id; '' = inherit from feature; '-' = none
    target, due, startBy, startedOn, doneOn,   // ISO dates or ''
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
  features and tasks when `itemIds` is `'key'`). `findRef()` looks up either
  through `C.refC`/`C.refK`. `idk(id)` caps very long keys at 12em.
- **Ticket links**: `tkUrl(it)` is `url`, else `ticketUrl` + the encoded key
  (`ref` for externals; a `ref` that is a URL is used as is). `okUrl()` passes
  only `http(s)`. Map row labels and the Grid's Ticket column link
  (`tkHtml()`, `a.tkl`); the editor shows "Open" (`tkSay()`); task bars never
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
  `ready`; milestones `reached`/`open`; externals their status.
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

### Views

- **Scrolling** (`scroll.js`, decision 23): the page scrolls vertically for
  all three views. Each view box (`#board`, `#gridv`, `#ganttv`) is
  `overflow: clip`, so its header (`.hdr`, Grid `th`, Gantt `.tla`) is
  `position: sticky` at `top: var(--stk)` under the app bar and toolbar
  (`stickTops()` measures `--ab` and `--stk`). Sideways, `hsSet(view, x)`
  clamps `x`, translates the content left and the pinned columns (`HSPIN`)
  back. `HSV[view].x` survives re-renders; each render ends with `hsFit()`,
  which sizes the sticky `.hsb` scrollbar. Wheel, Shift+wheel, the scrollbar
  and sideways swipes (`touch-action: pan-y`) all go through `hsSet`. Nothing
  reads a box's `scrollLeft`/`scrollTop`; code uses `hsGet`/`hsSet` and
  `scrollY`/`scrollBy`. `reveal()` uses `scrollIntoView` (with
  `scroll-margin`) plus `hsReveal()`.
- **Rows**: Map, Grid and Gantt take rows from `rowsVisible()` (collapse
  state, status filter, and on the map a release's *Hide the rest*). The
  *Milestones* / *External dependencies* sections hold only items with no
  `parent` and vanish when empty; a placed one is listed after its
  objective's or feature's rows (`lvlOf()`). Placement is display only:
  outline walks filter `kids[...]` by type, `norm()` resets a bad `parent`,
  a collapsed row shows markers of items placed under it (`placedIn()`), and
  `del()` moves them back to their section.
  `rowsVisible({prio:true})` (the map's Priority rows, the Grid sorted by
  priority) leaves out objective and feature rows: the top sections (every
  milestone and external), the ranked tasks by `C.rank`, a "Not prioritized"
  divider (`{id:'__np', type:'nph'}`), then the unranked tasks in `C.order`.
  Collapse state doesn't apply; the filter and *Hide the rest* do.

#### Map (`renderBoard`)

- **Summary** (`renderStats()` → `#tal`): a status bar (`.pbs` per non-zero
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
  `.tgh`. A link ending inside a collapsed row draws to that row without a tag.
- **Priority rows** (#73, `prioRows`, the toolbar's *Breakdown | Priority*
  `.seg#rows-sw`, map only): `renderBoard()` takes `rowsVisible({prio:true})`;
  steps, bars, links, nudges, critical path and focus are unchanged. Rows have
  no indent; a task shows its rank (`.prk`) and a feature pill (`.fpl`), the
  divider is `.lr.nph`. A feature's links draw to each of its tasks shown.
  Only task rows drag: `prSlots` gives the drop spots (before each ranked
  task, after the last, under the divider to unrank) and the drop calls
  `prioPut()`; the editor's *Move up*/*Move down* call `prioMove()`. *Expand
  all* and *Collapse features* are disabled. The Grid's *Priority* column
  edits the rank (`setCell` → `prioPut()`); its header (`.gsb`, `gsort`)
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
  `renderTimeline()`, #52), and the Releases row when there are releases.
  Its measured height goes to `geo.HH`, the chart `top` and `--hh`. The open
  timeline's rows sit in `.tlb`, which scrolls both ways on its own; its
  height is automatic (max `TLAUTO`) or the viewer's (`tlH` ≥ `TLMIN`), always
  within `tlMax()` (70% of the window under the toolbar). Resize by dragging
  `.tlrz` (`tzMove`/`tzEnd`), Up/Down, or double-click reset (`tlSet`).
- **Releases row** (`.hrl`, decision 22): each release with tasks is a `.rmk`
  triangle (`planned`/`active`/`released`, `late`, `risk`) on the gate after
  its landing step (`land`) or its pinned later `gate`; same-gate triangles sit
  side by side with stacked `.rml` labels. The row label (`.lr.rlh`) toggles
  `S.relCollapsed`. Clicking sets `selRel`. `.rgl` is the gate line down the
  chart (dashed; solid when released; full strength when `on`/`hov`).
- **Drags**: a bar sideways pins the task to the step under its middle
  (`moveTo`); a marker pins to the nearest gate (`moveGate`), snapping to the
  earliest valid one; a triangle pins the release `gate`, never before `land`
  (`moveRelGate`; editor `relGateRow`). Edge handles (`lkShow`) drag a new link
  (`lkMove`/`lkEnd`, hit test `lkHit` on `geo.pt`): dragged edge = predecessor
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
  steps tags aside.
- **Nudging** (decision 20): `route()` returns corner points `p`, segment kinds
  `ks` (`s`/`e` stubs, `x` channel, `a`/`b` detour channels, `y` detour, `''`
  fixed) and `[auto, lo, hi]` limits `lim`. A link's `nudge` offsets pieces
  (× `mapZ`), clamped; ends stay on their bar (`c ± sl`). Hit bands `.lnh` (in
  `svg.lnhs`) drag via `lnMove`/`lnEnd`, redrawing live from
  `geo.lines[i].draw` and saving once with `mut()`. Identical paths draw once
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
  width + 28, else `STMIN` 60). Drag `.stw` in `.hst` (`stMove`/`stEnd`,
  live via `stLive`/`stOwn()`, saved by `stPut` in one `mut()`); Shift+drag sets
  `stDef` (`stSet`); Left/Right and double-click as for labels; *Plan
  settings → Reset step widths* clears `S.stepW`.
- **Panning** (`panMove`/`panEnd`, view only): pressing empty map space and
  moving 6px scrolls sideways (`hsSet`) and vertically (`scrollTo`). Capture
  phase; with Space held (`spaceOn`) it starts over bars too.
- **Row reorder** (`rowMvStart`/`rowMvAt`/`rowMvEnd`): dragging a `.labels`
  row 6px vertically; `rowSlots` lists legal drops (same type before/after,
  or into a parent with none of that type; markers only among siblings).
  Drops call `placeItem`, also used by *Move up/down* and the task *Feature*
  field.
- Objective and feature rows end in a "+" (`.lra`, `data-addto`) that adds a
  child via `addItem()`; hover/focus only with a mouse, always shown on touch.

#### Grid, Gantt, Releases

- **Grid** (`renderGrid`): columns `GCOLS`, editable cells per type `GEDIT`,
  spreadsheet keys; "Depends on" takes `1.2.3 SS+1, M2` (`parseDeps`).
- **Gantt** (`renderGantt` → `renderTimeline(…, true)`): dates only; drag or
  resize bars to change `startBy`/`due`. `tlReset` centres today on open.
  Timelines clamp to ±10 years around the status date.
- **Releases** (`renderRelv`): the list, or a release page when `relPage` is
  set. *Edit release* opens the drawer (`selRel`); *Show on map* switches to
  the map with it selected. The rail lists them too (`renderRailRels`).

### Toolbar and panels

- One row above the view, sticky under the app bar (`top: var(--ab)`): view
  tabs, Rows (map only), then what you see: Filter and *View* (`#vwl`: Expand
  all, Collapse features, Critical path, Link tags, Reset line positions, Find
  an item), then what you change: *Add* (objective, feature, task, milestone,
  external, release) and Undo, then zoom (map only), Legend and Full screen
  (decision 36). It never wraps;
  it scrolls sideways, so menus are `position: fixed` via `placeMenu()`.
- *Add > Feature/Task* go under the selection, else the last objective or
  feature (`addHome()`); `addState()` shows where, or disables with a hint.
  `addItem()` expands ancestors and toasts if the filter hides the new task.
- "Showing X of Y tasks" (`#fltsum`) sits under the toolbar only while a
  filter is on. In Releases, Filter and View are disabled; zoom shows only on
  the map.
- Every popover (More, account `#acct`, Filter, Add, View, Legend `#lgd`)
  opens through `menuSet(id, open)`; one at a time (`menuOn`). The Legend's
  markup is static and every swatch is a real view element; entries carry
  `data-v` and `renderView()` sets `#lgd[data-view]` so CSS shows only what
  applies.
- *Full screen* (`fullScreen()`) adds `.fullmap` to `#app` (hides rail,
  header, summary) and requests browser full screen; the class alone is the
  fallback; Esc exits.
- The drawer `#dr` (editor, Plan settings, Release) and History `#hp` close on
  a click outside: a capture-phase `pointerdown` notes a press outside panels,
  dialogs (`.ov`) and `.lnh`; the `click` runs its own handlers, then closes
  unless `panelSig()` changed. Drags, presses that moved > 6px and keyboard
  clicks keep it open. Every editor close goes through `closeEditor()`, which
  blurs the focused field first so its change commits.
- Editor: primary fields first; link override, pinned step and *Show under* in
  `details#ed-more` (open state `planner.edmore`; decision 32).
- **Quick find** (`find.js`): a modal `.ov.top` dialog searching items and
  releases by name, ID, key or owner (first `QF_MAX` hits); `?` opens the
  shortcuts list. While open, a capture-phase keydown handler keeps keys from
  the page.

### Live sync (`sync.js`)

- The plan's optional `sync: {int, scope}` (in `norm()`, logged as "Live
  sync") says which integration and scope it follows. Kept in the plan rather
  than server-side so it travels with backups and versions and is the same for
  everyone; integration settings and tokens stay server-side.
- `syncRows()` turns records into Jira-CSV rows with a fixed field map, then
  `buildImport(src)` and `impApply()` (import.js) match and add exactly as a
  Jira CSV import does; `syncApply()` then sets the `owns` fields even when
  blank and fills a missing `url`. `syncRun()` applies on a copy first and
  calls `mut()` only when something changed; `syncGone()` lists keyed items
  missing from the pull (never deleted).
- `syncCheck()` runs on `openPlan()` and every minute: a cached pull whose
  `ts` differs from `planner.syncseen.<planId>` is applied, unless a field has
  focus. Two tabs open on one plan can both apply a pull and then conflict.
- `syncPending()` compares keyed tasks with the pull for *Send changes*
  (`#syd`). Settings cards: `intRender()`/`intCard()` in `#ap-intb`; the admin
  token lives in `sessionStorage` (`planner.intadmin`).

### Storage (`Store`)

- **`server` mode** (when `api/health` answers) saves to the API; **`local`**
  (`file://` or no server) to localStorage, without history; a full or
  private-mode store fails the save rather than reporting it saved.
- `save()` debounces; `flush()` saves and returns a promise (`savingP`). A 409
  sets `conflicted` (autosave pauses) and opens the conflict dialog: *load
  theirs* or *keep mine* (forced save). A 404 marks the plan gone (`goneId`)
  and stops saving it.
- Undo keeps the last 80 snapshots (`histPush`).
- CSV: downloads start with a BOM and prefix cells starting `= + - @` with
  `'`; import strips that quote. Import dates are M/D/Y unless the first part
  can't be a month (then D/M/Y); imported links that would loop are dropped.
- Per-viewer `LS` keys, never in plan data (prefix kept by decision 24):
  `planner.user`, `planner.last`, `planner.flt.<planId>`, `planner.rows.<planId>`
  (map Rows: `prio` or Breakdown), `planner.mapzoom`,
  `planner.tags`, `planner.lbw`, `planner.stepw`, `planner.tlh`,
  `planner.drw` (drawer width) / `planner.hpw` (History width; dragged on
  `.drh`, applied as `--drw`/`--hpw`), `planner.theme`, `planner.edmore`,
  `planner.plansrail` / `planner.relrail` (rail sections collapsed),
  `planner.namehint`, `planner.notex.<planId>` (sample note dismissed), `planner.syncseen.<planId>` (last live-sync pull applied). Local
  mode stores plans in `planner.index` and `planner.plan.<id>`.
- *Settings* (`#set-btn`) opens *Plan settings* (`calForm()`): saved in the
  plan, for everyone. Per-viewer options (name, theme) and the connection
  status live in the account menu `#acct` under the initials avatar
  (`meBtn()`). New settings go wherever they are stored.
- Theme: `setTheme()` sets `data-theme` on `<html>` (removed for System, so
  `color-scheme: light dark` follows the OS). An inline script in `<head>`
  applies it before paint. Colours are `light-dark()` tokens; the rail is
  dark in both themes.
