# web/: the page

The Relyk Chains page in React 19 and TypeScript, with Radix primitives for menus, popovers, dialogs and tabs, styled by
`src/styles/`. The server (`server/`) serves its build at `/` and embeds it in the binary. Conventions and where each
surface lives: [ARCHITECTURE.md](ARCHITECTURE.md).

Everything here is dev-time tooling except what ends up in `dist/`: three plain files (`index.html`, `app.js`,
`app.css`) with React, react-dom and the Radix packages bundled in. No CDN, no network calls but the page's own server.

## Set up

Bun 1.4 or later. `bun install` at the repo root installs this folder too.

## Develop

From the repo root:

```sh
bun run dev        # builds web/dist and rebuilds on change, and runs the server on :8090 with .data-dev
```

Reload the page after a change: the server reads `web/dist` from disk when run from source.

## Build

```sh
bun run build          # in web/: web/dist (index.html, app.js + map, app.css)
```

The repo root's `bun run build` runs this first, then compiles the server binaries with `dist/` embedded.

`app.js` is one classic script (`format: 'iife'`), production React, minified. The theme script inline in
`index.html` runs before the first paint; the server allows it by its hash in the CSP, computed at start-up.

Why `Bun.build` and not Bun's HTML-import fullstack server: the fullstack bundler emits ES module scripts and serves
them from its own dev server. jsdom (the smoke test) can't run modules, and the planner server has to serve the page
with its Host, Origin and CSP checks. An explicit build gives three plain files the server embeds.

## Check

```sh
bun test                                  # golden tests: the TS model against the classic page's model (test/classic/)
bun run typecheck                         # tsc over web/ and tests/visual
cd ../tests/ui && npm ci --ignore-scripts && node smoke.mjs    # jsdom smoke test against a real server
```

### What's new's pictures

`tests/visual/pictures.ts` takes the pictures on the *What's new* page into `web/pictures/`, light and dark, from a small
made-up plan on a server of its own. Retake one when the place it shows has changed:

```sh
cd web && bun run pictures     # or: bun run pictures -- --only grid-paste
```

It needs `/usr/bin/chromium` (or `$CHROMIUM`) and the Noto Color Emoji font (OFL) installed, for the emoji in the chat's
picture; without the font they come out as empty boxes.

### How fast the long lists are

`tests/visual/lists.ts` times the Grid, the Backlog and the Gantt in two versions of the app, in turn in one headless
Chromium, and prints old against new. Run it from the repo root before and after a change to how they draw:

```sh
bun run bench:lists                          # where this branch left origin/main, against the files as they are now
bun run bench:lists -- v1.2 --only grid --runs 9 --items 200,1000,3000    # against any git tag, branch or commit
```

It builds the old version in `web/node_modules/.cache/lists` and starts both servers itself. The numbers are processor
milliseconds, the middle run with the lowest and highest: compare only those of one run, and trust a difference only
when the ranges don't overlap. It checks nothing. `tests/ui/smoke-lists.mjs`, part of `bun run test:ui`, is what fails
when a list draws more rows than it should.

### Visual check

`tests/visual/shoot.ts` screenshots the same states from two servers (a reference, such as the previous release, and
this build) in headless Chromium and writes a pixel diff per state to `web/.shots/` with `summary.md`:

```sh
<reference server> --port 8730 --data "$(mktemp -d)" --integrations --integrations-admin-token <16+ chars> &
bun run server/main.ts --port 8731 --data "$(mktemp -d)" --integrations --integrations-admin-token <same> &
<reference server> --port 8732 --data "$(mktemp -d)" --demo-users &         # the team states: Calendar and Scrum poker
bun run server/main.ts --port 8733 --data "$(mktemp -d)" --demo-users &
cd web && PLANNER_INTEGRATIONS_ADMIN_TOKEN=<same> bun run shoot     # or: bun run shoot -- --only shell,settings-gen
```

It uses `playwright-core` (no browser download) with `/usr/bin/chromium`, or `$CHROMIUM`. The clock is pinned, the
viewer's preferences are set, and the save time is hidden on both sides. Each state is shot at 1440 and 390 wide, light
and dark. A pixel counts as different when it doesn't match within one pixel or after 3×3 averaging (the sub-pixel
shifts Radix's whole-pixel positioning makes, shown yellow); a state fails above 0.1% of pixels.
Each plan state starts on a fresh copy of the sample plan, so states never see each other's changes. The team states
(`cal-*`, `poker-voting`, `poker-revealed`) run signed in as Mo against `--old-team`/`--new-team` (8732, 8733); pass
`--old-team ''` to leave them out.
