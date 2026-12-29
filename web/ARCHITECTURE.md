# web/ architecture

How the React app is put together and the rules every surface follows. What each part does (data flow, the store,
the map's drag layer, the server): `docs/ARCHITECTURE.md`. The look: `docs/DESIGN.md`.

## Layout

```
web/
  index.html            page template: theme script, app.css, <!--sprite--> (filled from src/sprite.svg), #root, app.js
  scripts/build.ts      Bun.build → dist/ (iife app.js, app.css joined from src/styles/); --watch rebuilds on change
  pictures/             What's new's pictures (tests/visual/pictures.ts takes them), copied into dist/ as they are
  scripts/radix.ts      generates src/styles/radix.css from @radix-ui/colors
  src/
    styles/             every style: radix.css (generated), tokens.css, then one file per part; palette.ts PAL (docs/DESIGN.md)
    main.tsx            createRoot + boot(); StrictMode in the development build
    App.tsx             the page's body: #app (rail, scrim, main), #dr, #hp, dialogs, the toasts
    model/              pure TypeScript, no React, no DOM, no browser globals (golden-tested); the server imports it too
                        (server/planmodel.ts: norm() and compute() on stored plans, decision 190), so it stays runnable in Bun
      types.ts          Plan, Item, Link, Computed, ViewCtx…
      core.ts           constants, dates, mk, sample, blank, norm, tkUrl…
      starter.ts        starter(): the starter plan a person with no plans gets, its tasks short lessons (#836)
      compute.ts        planCalc (compute, calc, relStats: the plan alone), viewCalc (fltSet, selection fixes: plan + view),
                        recalc (both), rowsVisible, selChain, focusSet, helpers
      links.ts          poly, route, fanOut, laneOut, xings, tagAt (shapes frozen: decision 9)
      ptgrid.ts         PtGrid: points in a uniform grid, for tagAt's nearby checks
      export.ts         exportText, csv, jiraCsv, csvQ, csvText
      addr.ts           each page's address read and written (#649): #plan/<id>/<tab>[/<open>], #portfolio, #news, #team/<page>
      items.ts          item actions as plan edits: move, gates, delete, place (actions.js)
      import.ts         CSV/xlsx/Jira parsing, column mapping, re-import matching (import.js), picked rows (#186)
      importTools.ts    other tools' CSV exports (Azure DevOps, Trello, Asana, Monday, Shortcut) as column presets (#391)
      importOwn.ts      the app's own CSV download read back as the plan it was, and what its downloads don't hold (#661)
      importPick.ts     Import's preview: the file's rows as a tree of the items they make, and the tick rules
      sync.ts           Live sync's pull apply and gone list (sync.js syncApply)
      velocity.ts       the velocity section's numbers from sprint totals: last-3 average, the chart's scale
      addAt.ts          right-click Add › Above or Below: where a new item lands next to a row (#219)
      gridCols.ts, gridView.ts  Grid views (#187): the column list; columns, widths, sort, filters, grouping
      keys.ts           shortcut labels per platform (#277): keyLabel, macLike; state/platform.ts's kl() applies them
      ownerout.ts       which tasks to flag when their owner is out (#200)
      news.ts           What's new (#988): the append-only list of entries, who each is for, which are unread
      plan.ts           the Team tab's PI and sprint planning (#227)
      poker.ts          scrum poker's decks and what a reveal shows (#157)
      search.ts         the open plan's side of search and its ranking (#242)
      board.ts          the Board's cards: which tasks, their columns and swimlanes, its stored settings (#374)
      backlog.ts        the Backlog's ranked list: which tasks, its sprint sections, where a move puts a task (#377)
      labels.ts         labels on items (#382): stored shape, colour by name, matching
      statuses.ts       a plan's own task statuses (#389), each in a fixed category; a task's status within its category
      query.ts          the query language on the open plan (#387): an item's searchable fields, a query as a filter, saved filters
      rules.ts          automation rules (#414): stored shape, triggers on what an edit changed, their actions
      score.ts          prioritisation scores: the plan's model (RICE, WSJF, weighted), a task's score, Rank by score (#388)
      dateText.ts       a typed date: readDate, and dateWhy, the message for a date a field refuses (#578)
      numText.ts        a typed number: numIn, the range-and-step check number fields refuse by (#584)
    state/
      store.ts          the store: S, C, view state, plans, saving, conflicts, Undo, the list of toasts (toast, toastClear)
      hooks.ts          useStore, usePlan, useView
      useLoad.ts        what a page reads for itself: one key's data, late replies dropped, retry
      actions.ts        plan actions shared by surfaces (add, expand, zoom…)
      items.ts          go, reveal and the item actions through mutate()
      releases.ts       relShow, relLeft, relLeftShort
      sizes.ts          panel, column, step and timeline sizes; hscroll.ts sideways scrolling; cell.ts small shared cells
      api.ts            the HTTP API (unchanged paths and shapes), download()
      prefs.ts          every planner.* localStorage key, theme
      team.ts           shared team data behind a sign-in: who you are, people, teams
      ooo.ts, sprints.ts, holidays.ts  the Calendar's OOO, sprints and capacity, and team holidays (also team data)
      timeoff.ts, plan.ts  the Calendar's Time off tab (#210) and Team tab's PI and sprint planning (#227)
      ownerOut.ts       who is out, for the owner-out flags (#200)
      poker.ts          scrum poker's sessions (#157)
      chat.ts           the chat of the meeting you're in (#863), asked for on the meeting's own poll
      retro.ts          retrospective boards (#329)
      objectives.ts     Objectives and the confidence vote, live; the page's team and period (#331, #357, #370)
      gridViews.ts      which Grid view shows and its unsaved changes (#187)
      savedFilters.ts   saved filters (#387): this browser's per plan, the plan's shared ones
      search.ts         search's state outside the plan: Find on map, recent picks, the server's answer (#242)
      shortcuts.ts      the keyboard shortcut scheme (#256); platform.ts the platform and its shortcut labels
      dialogs.ts        the dialogs on screen, so the browser's Back closes them, or stays when a changed form holds
      steps.ts          the history's entries, numbered, so a step a changed form holds is undone by stepping back to it
      addrRoute.ts      every other page's address (#649): keeps the address bar and the view state in step, both ways
      route.ts          Settings as a page at #settings (#250)
      itemRoute.ts      an item's page at #item/<plan>/<item> (#754); itemPage.ts which of its sections are closed
      news.ts           What's new (#988): how far you have read, on the server or in this browser
      tour.ts           the tour that is showing (#990), and the step each was left at
      rules.ts          runs the plan's automation rules after each edit, in the same Undo step (#414)
    ui/                 Dialog (the modal shell), Avatar, SearchField, cx (joins class names), Confirm (the question before a delete), form (a saving form's busy state and last row), menus (Radix patterns), controls (icon button, panel header, segmented
                        control, check row, date flag), fields (Select, Checkbox, NumberField), DateField (the date
                        picker), Tip (tooltips), Icon (the sprite), back (focus return), dnd (drag and drop to reorder)
    surfaces/           one file per surface: Rail, Main (app bar, summary, toolbar, tabs; + ViewMenu, the toolbar's View, which holds
                        each tab's options), Map (+ mapLayout, mapDrag,
                        qePlace), Timeline (+ TimelineLines, TimelinePick, tlConnect), Grid (+ gridNav, GridViews), Gantt, Releases, Board, Backlog (+ bkSection, bkRow, bkMove,
                        bkAdd, bkPickers), Editor (+ ItemEditor,
                        ReleaseEditor, PlanSettings, edparts), ItemPage (+ itemSections, ItemDetails, ItemActivity, ItemMap, itemLink), PanelEdge, History, Import (+ ImportPick), Find, Search
                        (+ searchGroups), Keys (+ commands), Sync, Settings, Integrations, Modules, People, Subscribe,
                        QuickEdit, Bulk (multi-select bar), ContextMenus, Calendar (+ Ooo, OooMonth, OooWeek,
                        OooWeekParts, OooYear, oooDrag, oooWeekDrag, oooPanel, oooTypes, Capacity, Velocity, Plan, TimeOff (+ TimeOffMonths),
                        Holidays, HolidayBank, WhosOut), Poker (+ PokerLobby, PokerRound, PokerAdd), Retro (+ RetroBoard,
                        RetroTask), Chat (+ ChatLog, ChatBox, EmojiPicker; in the meetings), ObjectivesPage (+ PiObjectives), News (+ NewsPicture, Tour, newsGo, newsMine, newsQuiet; the page, the corner card, the sidebar's button); rowbits and shared
                        hold pieces the views share, legend.html the map legend
  test/                 golden.test.ts (model, links, items, exports) and import.test.ts (import, sync) against the
                        classic page's model files, frozen in test/classic/ and run in node:vm; styles.test.ts
                        (radix.css is generated, the palette); placement.test.ts (milestone and external rows, #175);
                        addAt.test.ts, backlog.test.ts, board.test.ts, export.test.ts, gridView.test.ts, keys.test.ts, ownerout.test.ts, plan.test.ts, score.test.ts,
                        poker.test.ts, search.test.ts, velocity.test.ts (the model modules they name)
```

## Where a surface goes

One file in `src/surfaces/`, named after the surface (`Map.tsx`, `Editor.tsx`, `Grid.tsx`, `Gantt.tsx`, `Releases.tsx`,
`History.tsx`, `Import.tsx`, `Find.tsx`). It renders into the container the shell already has, keeping the ids the
classic page had:

| Surface | Container (in) | Shown when |
|---|---|---|
| Map | `#board > #grid` (Main.tsx) | `v.view === 'map'` |
| Grid | `#gridv` | `v.view === 'grid'` |
| Gantt | `#ganttv` | `v.view === 'gantt'` |
| Releases | `#relv` | `v.view === 'rel'` (`v.relPage`: a release's page, null the list) |
| Board | `#kanv` | `v.view === 'board'` (`v.bdSprint`: the sprint picked, null the current one) |
| Backlog | `#bkv` | `v.view === 'backlog'` |
| Decision log, Risks & issues, Status report, High-level roadmap | `#decs`, `#raids`, `#rpt`, `#rm`, alone in `#views` in place of the view panels (Main.tsx) | `v.decisions`, `v.raid`, `v.report`, `v.roadmap` (a flag each, so the plan's stored `view` keeps its values), a plan open, the page's module on: `usePage()` in `state/page.ts` |
| Editor drawer, Plan settings | `aside#dr` (App.tsx) | `v.sel`, `v.selRel` or `v.calOpen` |
| Item editor docked in the Backlog | the same `aside#dr`, in `.bk-dock` (Backlog.tsx) | `v.sel` on the Backlog from 900px wide, unless `v.drFull` (`state/dock.ts`) |
| History | `aside#hp` | `v.histOpen` |
| Import dialog | new `Dialog` in App.tsx, overlay `#impd` | `v.importOpen` |
| Quick find, shortcuts sheet | new `Dialog`s | `v.findOpen`; the sheet: `keysOpen` (a cell in `commands.ts`) |
| Calendar (OOO, Capacity, Time off…) | in place of `<Main />` (App.tsx) | `v.calendar`, signed in, Calendar module on |
| Scrum poker | in place of `<Main />` (App.tsx) | `v.poker`, signed in, Poker module on |
| Retrospectives | in place of `<Main />` (App.tsx) | `v.retro`, signed in, Retrospectives module on |
| Objectives | in place of `<Main />` (App.tsx) | `v.pio`, signed in, Objectives and Calendar modules on |
| What's new | in place of `<Main />` (App.tsx) | `v.tool === 'news'`; its corner card `#news-card` over any page |
| Settings page | in place of `<Main />` (App.tsx) | the `#settings/<tab>` route (`state/route.ts`) |
| An item's page | in place of `<Main />` (App.tsx) | the `#item/<plan>/<item>` route (`state/itemRoute.ts`) |

Replace the empty container with your component (`<div id="gridv" …>` → `<Grid />` rendering that same element), so
the ids, classes, roles and `hidden` stay exactly as the classic markup had them. Model code (anything that doesn't
touch the DOM) goes in `src/model/` with a golden test, never in a component. The server runs that code too (decision
190), so a model file never reaches for `window`, `document`, `localStorage` or `fetch` (lint refuses them there).

### Module pages are built from parts

The plan's own pages (Decision log, Risks & issues, Status report, High-level roadmap) are tabs of the plan, not module
pages: `Main` keeps its app bar, summary and toolbar and draws the page in `#views` (`.main.pgm`, one screen tall).
Each starts with `PlanPageHead` (`surfaces/ToolPage.tsx`): its title, a count or status, its own buttons pushed right.

A page in place of `<Main />` (Standup, Ideas, the lobbies, Dashboard…) is a `ToolPage` (`surfaces/ToolPage.tsx`:
app bar, title, Search, content) filled with the parts in `src/ui/parts.tsx`: `Toolbar`, `Section`/`SectionHead`,
`Card` and its pieces, `Meta`, `Empty`, `ErrorRetry`, `Skeleton`, `FieldGroup`, `Meter`, `RowMenu`
(`docs/DESIGN.md`, *Parts*). Use them rather than new `xx-card`/`xx-none`/`xx-wait` classes; a module's stylesheet
keeps only what is its own. Ids stay on the module's elements (pass `id`/`data-*`), so tests keep their selectors.

### Adding a section to the item page

An item's page (#754) draws the sections in `SECTIONS` (`surfaces/itemSections.tsx`), in that order. A new one is one
entry there; `ItemPage.tsx` doesn't change:

- `id` (kept in the viewer's list of closed sections, so don't rename it) and `title`.
- `kinds`: the item kinds it applies to; leave it out for all five. `when(p)`: a further condition, such as a module being on.
- `say(p)`: a few words beside the title for what is inside, so a closed section still tells. A section that only knows once
  it has loaded calls the `say` prop instead (Files).
- `Body`: the component, given the plan, what's computed from it, the item and its changes (`PageItem`). It is drawn only while
  the section is open, and its fields and buttons are off for someone who may only view. Set `free` when some of it
  should still work for them (Activity's tabs), and wrap the rest in `EditOnly` yourself.

Use the panel's own components for fields, never a copy (`ItemEditor.tsx` exports them), headings from `h4` down, and
`ItemLink` for another item: a real link, so it works for a viewer and in a new tab.

## Reading state

- `usePlan()` gives `{S, C}`; a new object after every edit or recompute. `C.map` and `C.kids` replace the classic
  globals `map` and `kids`.
- View state (`sel`, `selRel`, `view`, `flt`, `focus`, `mapZ`, open panels…): select the fields you read,
  `useStore(s => s.v.sel)`. `useView()` returns all of it and re-renders on any change; keep it for components that
  render rarely.
- `useStore(s => s.x)` for anything else (`plans`, `cur`, `save`, `server`, `me`, `theme`…). Return something already in
  the state or a primitive; a selector that builds a new object re-renders forever.
- `useSizes()` (`state/sizes.ts`): panel, column, step and timeline sizes.
- Outside the store: `state/cell.ts` cells (the History tab, the open Quick find, the integrations list, the shortcuts
  sheet), `state/search.ts`'s Find on map hits, and the map's drag layer in `mapDrag.ts`, which moves drawn elements
  directly and writes the store once on drop (`docs/ARCHITECTURE.md`, *Page*).
- Never copy store state into `useState`. Local `useState` is for what the classic page kept in the DOM only (an open
  `<details>`, a search box, a card's unsaved fields).
- Rows for any view come from `rowsVisible(S, C, {prio})`, the highlight from `focusSet(C, v)`, the chain from
  `selChain(C, v.sel)`, the filter from `C.fs` and `stepsShown(C, v.flt)`.
- `setView()` reruns only `viewCalc()` on the cached `planCalc()` result (`model/compute.ts`, `computeAll` in
  `store.ts`); a plan edit reruns both. Keep work that depends on the plan alone in `planCalc`.
- Shortcut labels go through `kl('Mod K')` (`state/platform.ts`, built on `keyLabel()` in `model/keys.ts`): ⌘ ⇧ ⌥ on
  Apple platforms, Ctrl, Shift, Alt elsewhere. Never hard-code "Ctrl"; the key scheme is `state/shortcuts.ts`.

## Changing state

`undo()` pops the last snapshot and `redo()` (#571) puts back what it took, until the next edit: `mutate()`, the first
`soft()` of a field visit and History's restore each end what can be redone. Both are plan-wide; `canUndo()` and
`canRedo()` are read while rendering by components that already follow the plan (`usePlan()`).

| Change | Call | Undo | Saved |
|---|---|---|---|
| A plan edit (AGENTS.md rule 5) | `mutate((S, C) => { … })` | one step | yes, debounced |
| Typing in a plan field | `beginEdit()` on focus, `soft(S => { … })` on input | one step per field visit | yes |
| View fields kept in the plan (`collapsed`, `msCollapsed`…, VIEW_KEYS in shared/plan.ts) | `editView((S, C) => { … })` | no | yes, no new rev |
| View state | `setView({ … })` | no | no (except `S.view`) |
| A per-browser preference | a setter in `store.ts` (`setLines`, `setTheme`, `setFlt`…) writing `prefs.ts` keys | no | localStorage |

- `mutate()` edits `S` in place, then recomputes `C`, publishes and schedules a save. Return values pass through.
- `soft()` publishes `S` at once (the field shows what was typed) with the last `C`, and recomputes 180 ms later. Only
  for value changes, never structure (adding, deleting, moving items).
- Saving, conflicts and other people's saves: `docs/ARCHITECTURE.md`, *Saving*. Call `flush()` before anything that
  reads the saved plan on the server (Save version, Live sync).
- New preferences: add the key to `K` in `prefs.ts` under `planner.` (AGENTS.md: stored names keep "planner").
- New view-only plan fields need `VIEW_KEYS` in `shared/plan.ts`, which the server and `state/store.ts` both import.
- **Addresses (#649, decision 292).** What is on screen is the view state; `state/addrRoute.ts` derives the address
  from it (`model/addr.ts`) after every change and adds a history entry, and shows an address's page when the address
  changes (Back, Forward, a bookmark, a pasted link, a reload). So a surface never touches `location` or `history`:
  it calls `setView()`, `openPlan()` or a `show…()` as before and the address follows. A new page or tab needs a
  word in `model/addr.ts` (never rename one: people bookmark them), its case in `want()` and `show()`, and, when
  something on it can be open, that id in the view state rather than in `useState`. Settings (`route.ts`) and an
  item's page (`itemRoute.ts`) keep their own entries on top and count their own steps back.
- Messages: `toast(text)`; with an Undo, `toast(text, { label: 'Undo', run })`, whose `run` may come after other edits (`docs/DESIGN.md`, *Toast*).

## Radix usage

Radix parts are unstyled; the classic classes style them. Only `src/ui/` imports Radix (a lint rule, decision 270): a page
uses the part there, and a Radix part without one gets one there first. The pop-ups, in `src/ui/menus.tsx`:

- `Menu` (role=menu lists: More, View, Add) with `Item`, `Check` (menuitemcheckbox) and `Sep`. Items are
  `<button role=menuitem>` via `asChild`, with the classic ids and `data-*`. `onSelect` runs after the menu closes.
- `Pop` (popovers holding fields under their button: account, Filter, Legend) focuses itself as it opens. `DayPop` is the
  small one on a calendar day (the Holiday bank, *+2 more*), which focuses its first control.
- `PopAt` has no button: it opens under an element it draws in place (a Grid cell, the text caret) or a box it measures
  (quick edit, the timeline's task picker). Its focus, placement and what closes it are Radix's own props, since each
  of these differs on purpose.
- All of them, `Info` and the date field's calendar draw `PopBody`: portalled, in flow, over the dialog they came from.
- `Menu` and `Pop`: your own `<button>` is the trigger (with its classic id and classes) and toggles on click, as `menuSet()` did;
  content is portalled into `<body>` with the classic id, class and `aria-label`; placed 6 px under the trigger and
  slid inside the window (8 px), flipping up when there's more room above. `.menu` is `position:fixed` in components.css, so
  Radix content always carries `inFlow(…)`, or Radix measures it as 0×0.
- Dialogs: `Dialog.Overlay className="ov" id="…"` wrapping `Dialog.Content className="dlg …"` with `aria-modal`,
  `aria-labelledby` set to the classic heading id, and `onPointerDownOutside`/`onInteractOutside` prevented: classic
  dialogs close from their buttons and Esc only. Focus the classic first field in `onOpenAutoFocus` (prevent the
  default). See Settings.tsx and `Conflict` in App.tsx.
- Tabs: `Tabs` in `ui/Tabs.tsx` (Radix Tabs), which draws only the chosen panel and sets its own ids (`<id>-tab-<value>`,
  `<id>-p-<value>`). The plan's view tabs in `Main.tsx` are hand-built, since they fold into *More*.
- Segmented controls: `Segmented` in `ui/controls.tsx`, on Radix ToggleGroup with `type="multiple"`, which keeps
  `aria-pressed`. A Radix part around a `Tip` goes outside it (`<Part asChild><Tip><button>`), or the tip keeps its focus event from Radix.
- Mounted only while open: a closed menu or dialog's id is absent. Tests check `!$('#more')`, not `.hidden`.
- Context menus: one Radix `ContextMenu` for the page (`surfaces/ContextMenus.tsx`, `#cm`), built from `CtxMenu`, `CtxItem`,
  `CtxSub`, `CtxWhere` and `CtxSep` in `ui/menus.tsx` on the `.menu` shell. A capture-phase `contextmenu` listener resolves the target
  (`resolve()`) and opens the menu through a zero-size anchor; an unresolved target or a text field keeps the browser's
  menu. A new right-click target is a case in `resolve()` and a body that calls actions the page already has.

## Long lists

A list that scrolls with the page and can run to thousands of rows (the Grid, the Backlog's sections, the Gantt) draws the rows near the window with
`useRows` (`src/ui/useRows.ts`, on TanStack Virtual, decision 286); up to `WHOLE` (200) rows it draws them all. A list in a
scroll box of its own uses `useWindow.ts`.

- **Never read the rows from the page.** `shownRows[view]` (`state/shownRows.ts`) has every row's id in order, `draw(id)`,
  which draws a row at once wherever the page is, and `place(id)`, where it is in the window. Only then look its element up.
- **Pin what is in use** (the selected cell, an open editor, a popover's anchor): a pinned row stays drawn wherever the page
  scrolls. The row with the focus and the rows Tab goes to next are pinned by the hook.
- Several lists on one page (the Backlog's sections) pass `all`, the rows of all of them, so they draw whole or not together. `place` is
  the same for all of them, `part` names each, `heads` finds the sections, and `still` is on during a drag.
  A list whose rows are dragged pins `useDraggedId()`.
- Rows drawn in two places (the Gantt's labels and bars) pass `root`, around both, and one `stops` for each, as Tab goes
  through one and then the other. The map's timeline scrolls in a box of its own and draws every row.
- **`src/ui/hold.ts` keeps where each tab of each plan was left on this visit** (`openTab()`, called by `TabPlace` in
  `Main.tsx`, which says how the tab scrolls sideways, or the box in it that scrolls: `BOX`). Opening a tab any other way, Back included, needs nothing more.
- **It keeps the reader's place in long lists too, and nothing else scrolls the page for a list**: not the library, and not the browser
  (`overflow-anchor: none` on the whole page while such a view shows). Its rules are at its top and tested as one table (`test/useRows.test.ts`): change them there, never
  with a scroll of your own. Give `useRows` `place`, a name with the plan in it, and `under`, where the rows come out from under what is
  stuck above them; call `jump()` before taking the person to a row.
- Rows left out are one empty row of their height. `kind(i)` says which rows are alike in height until they are measured.
- The Grid also pins the row with the widest cell of each column (`widest()`, `model/gridText.ts`), so its columns have the
  widths they have with every row drawn. A new column whose cells draw more than their text needs a case there.
- `tests/ui/smoke-lists.mjs` limits how many rows each view draws on opening, for an arrow key, an edit and so on: a row nothing changed on
  must get the same props, so that its `memo()` holds it back. `bun run bench:lists` times two versions side by side (README.md).

## Searchable lists

A box with a list the arrow keys walk goes through `src/ui/cmd.tsx` on cmdk (decision 276), inside `DialogShell` or a
popover, never cmdk's own dialog.

- `Cmd` takes `groups` (each group's row keys, in the order drawn) and `reset` (what is typed: a change marks the first
  row again). Inside go a `CmdInput`, a `CmdList` of `CmdGroup`s and `CmdItem`s (`k`, one of those keys), and a `CmdAside`
  around any other control, so its Enter and arrows stay its own.
- cmdk's filter is off: rank and cap the rows yourself (`model/search.ts`) and build only those you draw.
- Ids: cmdk owns the box's and the list's, so find the box by its class; row ids come from `Cmd`.

`src/ui/pick.tsx` has the two ready-made ones (decision 277): `SuggestInput`, a text box that suggests values and still
takes anything typed (never a `<datalist>`), and `PickList`, a search box and list for inside a `Pop`.

## Drag and drop

Every drag to reorder or move goes through `src/ui/dnd.tsx` on @dnd-kit (decision 166). Shapes and edges (time off in
the Calendar, bars on the map, Gantt and roadmap, a panel's width) aren't list items: their drags go through `press()` in `src/ui/press.ts` (decision 288).

- Call `press(e, { start, move, end })` from a `pointerdown`. It owns the start distance, the pointer, one `move` a frame,
  Esc, a cancelled pointer, a window that loses focus, a second finger, and swallowing the click that follows. `end(ok)`
  runs once per drag that began: save when `ok`, else put everything back. Leaving the view calls the drag off too, as Undo and Redo do; `letGo()` does it from anywhere.
- To scroll by an edge, call `edgeScroll()` in `move` and return what it says, so it goes on while the pointer rests there.
- A resize edge is `<Resizer>` (`src/ui/Resizer.tsx`): dragging, arrow keys, a double press to reset, and its size for a
  screen reader. It takes the size now and what to do with a new one.

- `SortableList` (ids, `axis`, `onMove(id, toIndex)`) orders one list; `SortableGroups` (`groups` as container id to
  item ids, `onMove(id, toContainer, toIndex)`, `groupName`) moves items within and between containers, each one a
  `<SortableGroup id>` whose render function gets the live ids, a drop-zone ref (so an empty one takes a drop) and
  `isOver`. Both take `name(id)` for the screen reader and `overlay(id)` for the lifted copy (`.drag-card` is a plain
  one: grip and name).
- An item destructures `const { setNode, style, dragging, handle } = useSortableItem(id, label)` (reading them off the
  object trips the React Compiler's refs rule): `setNode` as its `ref`, `style`, `dragging` (add `.drag-gap`), and
  `handle` for `<DragHandle {...handle} />`, the shared `.drag-handle` grip. Only the grip starts a drag, so fields and
  buttons in the row work as usual.
- The layer brings the sensors (pointer after 4 px, touch after a 200 ms press, keyboard: Space or Enter picks up and
  drops, arrows move one place or one container (`dndKeys.ts`), Esc cancels), auto-scroll, plain-words announcements and the drop animation, timed by `--dur`
  and so off under reduced motion.
- While an item is carried, `carrying()` holds other people's changes (`pollBusyWhen` in App.tsx, `dragBusy()` for lists
  polled outside the plan). `ordered={false}` on `SortableGroups` is for containers with no order of their own (Ideas).
- `onMove` fires once, on drop: make one `mutate()` there (or, in a dialog that saves on *Save*, update its draft), so
  Undo sees one step. First user: the Statuses dialog.
- Dragging needs a one-click alternative (WCAG 2.5.7): keep Move up and Move down buttons, or a menu, beside the grip.

## Markup parity

- Keep ids, classes, roles, `aria-*`, `data-*` and element types stable: the styles, the smoke test and the visual
  check select on them, and they are what the classic page had. Changing one means changing those selectors too; say so
  in the PR.
- Icons: `<Ico n="name" c="cls" />` (the sprite, inlined in index.html from `src/sprite.svg`). Never Unicode.
- Text: build a run of text as one string (`` {`${n} of ${m} done`} ``), not `{n} of {m} done`. React makes one text
  node per expression, and Chrome lays out each node on its own, so split text renders a fraction of a pixel off the
  classic page (dotted underlines restart too). The visual diff catches it.
- Escaping is React's: never `dangerouslySetInnerHTML` with plan data. Static classic markup with no plan data (the
  Legend body) may be imported as text and inserted.
- Colours and sizes come from styles/tokens.css; the feature palette `PAL` (styles/palette.ts) is the only literal colour list in TS.
- Geometry that both the stylesheet and the scripts need (the timeline header's height `TLA_H`, a side panel's least width `DRMIN`, the Grid's default Name column) is a constant in `state/sizes.ts`, which writes it onto `<html>` at load as `--tla-h`, `--dr-min` and `--gn-def`; CSS uses those variables, never the number. Indents and column widths only scripts use (`gridPad`, `ganttLW`) live there too. Add new shared geometry the same way rather than copying a px value into both.

## Adding checks

- Model: a case in `test/golden.test.ts`. Load the classic function into the vm context (`classic()`, or slice it from
  its file as `slice()` in `test/import.test.ts` does) and compare canonical output with `toEqual`.
- Deliberate divergences from the classic code, each with its own test instead of a golden comparison:
  - Import and Live sync key lookups by names from the file or tracker (objectives, features, releases, rows) in `Map`s.
    Classic `import.js` uses plain `{}`, so a row named `__proto__` writes onto `Object.prototype`
    (`test/import.test.ts`, "never touch Object.prototype"). Keep any lookup keyed by outside data a `Map`.
- Behaviour: add the check to `tests/ui/smoke.mjs` or `smoke-more.mjs` (by area), or `smoke-team.mjs` for team features (it runs with
  `--demo-users`). Use `typeTo()`/`commit()` for controlled fields, `press()` for page keys, `!$('#id')` for closed
  popovers, and `await settle()` after each action (`saved()` before reading what the autosave wrote; never a fixed
  sleep). No globals: drive the DOM, read results through the DOM or `/api`.
- Visual: add a `State` to `STATES` in `tests/visual/shoot.ts`. Run `bun run shoot -- --old <reference> --new <this build> --only <state>`; a state passes at
  ≤0.1% differing pixels. Look at `<state>-<theme>-<width>-diff.png` (red: different, yellow: sub-pixel shift).

## Where the classic code went

The classic page (plain scripts, no build step) was ported surface by surface, then removed. Each file's opening
comment names the classic functions it replaces; the frozen copies in `test/classic/` are only for the golden tests.
`tests/ui/smoke.mjs` carries every check the classic page's smoke test had, and `tests/visual/shoot.ts` covers each
surface's states.
