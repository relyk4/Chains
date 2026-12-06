# Backlog

Each item is written so it can be pasted into a GitHub issue as is. Suggested
order is top to bottom. Finished items move to "Done" at the end.

Items that touch the map and toolbar (`web/src/surfaces/Map.tsx`,
`mapLayout.tsx`, `mapDrag.ts`, `Main.tsx`) collide; run them one at a time or
rebase often.

---

No item is scheduled right now.

---

## Ideas not yet scheduled

- Owner and team filters, plus a "My work" view (building on the status
  filter).
- PI and iteration fields, with filtering and grouping.
- Export the map as PNG or PDF for briefings.

---

## Done

- **Status filter on all three views** (Nov 2026): presets, "Showing X of Y",
  closed-up empty steps, open item kept visible.
- **Split `index.html`** (Nov 2026) into a stylesheet and classic scripts;
  since replaced by the React page (rewrite, #114 to #116).
- **One toolbar row, one Add menu, a Releases tab** (Nov 2026), with a page
  per release linked from the sidebar.
- **Done work is translucent green on the map** (Nov 2026).
- **Milestones and externals drag to any gate** (Nov 2026), snapping to the
  earliest valid one; *Reset to auto* clears the pin.
- **Full screen and 50–200% zoom for the map** (Nov 2026), zoom remembered
  per viewer.
- **Draw links on the map by dragging edge handles** (Nov 2026); the edges
  give the link type.
- **Drag empty map space to pan** (Nov 2026); hold Space to pan from anywhere.
- **Milestones and externals can show under an objective or feature**
  (Nov 2026), display only.
- **Resizable Work breakdown column** (Nov 2026), per viewer.
- **Legend opens from the toolbar** (Nov 2026), showing only the current
  view's marks.
- **Drag rows to reorder the Work breakdown** (Nov 2026); one drop is one Undo.
- **Ticket keys become links** (Nov 2026) via *Ticket link address* or a
  per-item *Link override*.
- **Click outside the editor to close it** (Dec 2026, #42).
- **The views scroll with the page** (Dec 2026, #51); only sideways scrolling
  is the view's own.
- **Timeline above the Releases row, resizable** (Dec 2026, #52).
- **Per-step widths; fixed-size, key-only task boxes** (Dec 2026, #53).
- **Progress bar plus only the problems that need attention** (Dec 2026,
  #47); *As of* moved to the header.
- **Quick find** (Dec 2026): Ctrl+K (⌘ on Mac) or `/` jumps to any item or release;
  `?` lists shortcuts.
- **Automatic daily backup** (Dec 2026) of `planner.db` into
  `data/backups/`, keeping 14 (`--backups`).
- **Re-import from Jira by key** (Dec 2026): *Import into* > *This plan*
  matches rows by ticket key (or the app's own id), updates them and adds the
  rest, as one Undo step; items not in the file are left alone.
- **Live sync with Jira, GitHub and GitLab** (Dec 2026, decision 37): the
  server pulls and caches issues only when started with `--integrations`;
  *Send changes* writes back once an admin allows it.
- **One binary and a React page** (Dec 2026, decisions 46 to 50): the Bun
  server in `server/` with the React page from `web/` embedded; the first
  server and the classic page are gone.
