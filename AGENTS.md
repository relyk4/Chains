# Relyk Chains: guide for coding agents

Read this first. It applies to every agent and model in this repo (omp, Claude
Code, anything else). `CLAUDE.md` points here.

## What this is

An offline dependency planner for one project manager now and a small team
later. Objectives → features → tasks are laid out in **steps** (sequence, not
dates) by typed links (FS, SS, FF, SF, with lag), plus milestones, other
teams' deliverables ("externals"), releases and dates. The same data has four
views: **Dependency map** (the main one), **Grid**, **Gantt** and
**Releases**. Plans, every version and a field-level change log live in one
SQLite file. *Relyk* is "Kyler" backwards, said like *relic*.

It must run on air-gapped and classified networks. That drives most rules
below.

More detail:
- `docs/ARCHITECTURE.md`: code layout, data model, how steps, states and
  dates are computed, saving and conflicts.
- `docs/DECISIONS.md`: choices already made. Don't undo one without asking.
- `docs/DESIGN.md`: tokens, components and icons. Read it before changing
  how anything looks. `docs/design-gallery.html` shows every component.
- `docs/BACKLOG.md`: planned work, one issue per item.

Personal, machine-specific notes go in `AGENTS.local.md` at the main
checkout's root (gitignored). Read it if it exists.

## Hard rules

1. **No runtime dependencies.** `server.py` is Python 3.8+ standard library
   only. The page is plain HTML, CSS and classic scripts: no frameworks,
   packages, modules, build step, CDN, web fonts or outside assets. Dev
   tooling under `tests/` is fine.
2. **Never touch real data.** `data/` holds the owner's live `planner.db`.
   Don't read, change or commit it. Use your own folder:
   `python3 server.py --port 8090 --data .data-dev`.
3. **Old plans must keep loading.** Plan JSON is stored as is, in SQLite and
   in people's backup files. New fields are optional with a default in
   `norm()`; never rename or repurpose one. Schema changes are additive
   (`CREATE … IF NOT EXISTS`, `ALTER TABLE … ADD`).
4. **Plan edits go through `mut(fn)`** so Undo, autosave, versions and the
   change log see them. View-only state (filters, zoom, scroll) doesn't.
5. **Escape everything from plan data that goes into HTML** with `esc()`,
   ids included. `norm()` also limits ids to `[\w-]{1,64}`, since imported plans can carry any string; don't loosen it.
6. **Use the design tokens.** No hard-coded colours, sizes, radii or shadows
   (the feature palette `PAL` excepted); colours use `light-dark()` so both
   themes work. Reuse `.btn`, `.seg`, `.menu`, `.panel`, `.dlg`, `.chip`,
   `.field`; icons come from the sprite via `icn(name)`, never Unicode.
7. **Keep `file://` working.** From disk the page stores plans in
   localStorage (`Store.mode === 'local'`). New features degrade gracefully
   there (history is server-only).
8. **One issue, one branch, one small PR.** No refactors inside feature PRs.

## Run it

```sh
python3 server.py --port 8090 --data .data-dev   # one port and folder per checkout
```

Open `http://localhost:8090`, then *Settings* (gear at the foot of the sidebar) > *New sample plan*. The sample
uses every feature and is the fastest way to see a change. `.data-*` folders
are gitignored.

## Check before a PR

1. `python3 -m unittest discover -s tests`: server API tests.
2. `cd tests/ui && npm install && npm test`: jsdom smoke test (Node 18+). It
   runs its own server. Add one or two `ok(...)` lines for each new feature.
3. `for f in static/js/*.js; do node --check "$f" || echo "FAILED: $f"; done`
4. In a real browser with the sample plan: all four views, light and dark,
   a window under 900px wide, a clean console. Attach a screenshot for UI
   changes.

jsdom notes: top-level `let`/`const` aren't reachable from tests, so drive
the page through the DOM. Editor fields take their undo snapshot on
`focusin`: call `.focus()` before changing a value. jsdom lacks
`CSS.escape` and `URL.revokeObjectURL`; don't rely on them.

## How the page fits together

`index.html` is markup plus the icon sprite; `app.css` is every style. The
scripts are classic `<script src>` files, loaded in this order:

| File | What's there |
|---|---|
| `core.js` | constants, `icn`, `panelHd`, date helpers, model (`mk`, `sample`, `blank`, `norm`), `mut`/`undo`/`histPush`, `compute`, `relStats`, `calc`, `recalc`, filter, `rowsVisible`, priority rows (`prioRows`, `prioPut`), `selChain`, `focusSet` |
| `scroll.js` | sideways scrolling of Map, Grid and Gantt; the page scrolls vertically |
| `board.js` | link routing, map, timeline, Gantt, Releases tab, summary, editor drawer, `render`/`soft`, actions, drag, CSV and Jira downloads (`csv`, `jiraCsv`) |
| `store.js` | `LS`, `Store`, autosave (`save`/`flush`), conflict dialog, plan list, `boot` |
| `grid.js` | Grid view |
| `history.js` | History panel |
| `import.js` | CSV, `.xlsx` and Jira CSV import; re-import updates matched items (`impMatch`/`impApply`) |
| `sync.js` | Settings > Integrations cards (`intRender`), a plan's Live sync (`syncSet`, `syncCheck`, `syncApply`, Send changes) |
| `find.js` | Quick find (Ctrl/Cmd+K, `/`) and the shortcuts panel (`?`) |
| `wiring.js` | menus (`menuSet`), filter, account menu, dialogs, rail, tabs; calls `boot()`, so it loads last |

Every top-level name in every file is one shared global scope. Relative paths
only. A new file needs its own `<script src>` line.

Render pipeline: `mut(fn)` → `render()` → `recalc()` (`compute`, `relStats`,
`calc`, `fltSet` fill `C`) → `renderStats`, `renderRailRels`, `renderView`,
`renderDrawer` → `save()` (debounced). `soft()` redraws without rebuilding
the drawer, for use while typing. Every view renders from `rowsVisible()`.

Globals worth knowing: `S` the plan, `C` computed results, `map`/`kids` id
lookup and children, `sel`/`selRel` what the editor shows, `view`, `relPage`,
`flt` the status filter, `cur` the open plan's id and rev.

## Saving and the server

- Saves send `base_rev`; a stale one gets 409 and the conflict dialog. While
  `conflicted` is set, autosave stops until the user picks *Load* or *Keep*.
  `flush()` waits for a save in flight. Test any change to
  `save`/`flush`/`openPlan` with two tabs open on one plan.
- A save that changes only view state (`VIEW_KEYS` in `server.py`, plus each
  item's `collapsed`) is kept without a new rev, so browsing never causes
  conflicts. A new view-only plan field belongs in `VIEW_KEYS`.
- Writes must be `Content-Type: application/json` from an allowed Host and
  Origin (IP addresses, `localhost`, the machine's name, `--allowed-hosts`).
  Bad plan shapes get 400.
- The page's inline script is allowed by a CSP hash computed at start-up:
  restart the server after editing it.

## Gotchas

- **Short global class names collide.** Grep `app.css` and `static/js`
  before adding one (`.ms` became `.mk`; `.ghost` is the map's drag ghost).
- **Load order matters.** Code that runs at load time can only use names
  from its own file or an earlier one; `board`, `grid`, `views` and `dr` are
  declared early in `core.js` for this. A `const` reused in a later file is a
  SyntaxError that stops that file; two same-named `function`s silently
  override.
- **Handlers on `#views` ignore `#gridv` and detached targets**
  (`if(!e.target.isConnected||e.target.closest('#gridv'))return;`):
  re-renders replace `innerHTML`.
- **Re-rendering destroys focus.** Restore it as `renderDrawer()` and
  `renderFlt()` do, and never call `render()` from a field's `input`/`change`
  while the user is still in it. Chrome fires `change` on each date segment;
  use `soft()`.
- **Each grid cell editor keeps its own local `G`.** A shared one committed
  the wrong cell.
- **Steps are computed, never stored.** Don't give steps dates.
- **Leave link routing shapes alone** unless an issue asks (decision 9).
- **`board.js` is shared by many features.** Keep PRs small and rebase often.
- **Stored names keep "planner" on purpose**: `planner.*` and `depmap.v*`
  storage keys, `planner.db`, `data/`, the `planner-data` volume, `PLANNER_*`
  variables. Renaming them loses people's data. New keys use `planner.`;
  everything people see says **Relyk Chains**.
- **Worktrees live in `.wt/<branch>`** inside the main checkout (gitignored),
  for example `wt switch -c <branch>` with worktrunk's `worktree-path =
  "{{ repo_path }}/.wt/{{ branch | sanitize }}"`, or
  `git worktree add .wt/<name> -b <branch>`. Give each its own server port
  and `--data` folder.
- **Parallel agents:** use absolute paths (a tool's cwd may be another
  checkout), and stop only servers you started, never by pattern.

## Working style

- The owner is a project manager, not a developer. Write PR descriptions in
  plain language: what changed, how to try it, what behaves differently.
- Visual choices are iterated with the owner. When one is open, pick what's
  most consistent with what's there and say so in the PR.
- No telemetry, analytics or logins. No calls to outside hosts, with one
  exception: integrations (decision 37), made only by `server.py`, only when
  it is started with `--integrations`, only to the base URL an admin typed
  (or GitHub.com's and GitLab.com's fixed API addresses, when an admin picks
  that tab).
  The page itself never calls anything but its own server.

## Git

- Start every issue with `scripts/start-issue.sh <n>` (or `<n> fix`,
  `<n> docs`). It makes `feat/<n>-<title>` from the latest `main`, links it to
  the issue and moves the card to *In progress*. Never commit to `main`.
- One issue per branch; note other findings in the PR instead of fixing them.
- Commits: short imperative subject. PRs use the template and say
  `Closes #<n>`.
- Never commit `data/`, `.data-*/`, `backups/`, `*.db*`, `node_modules/`,
  `.wt/` or `AGENTS.local.md`.
