# Design system

How Relyk Chains looks and how to keep it consistent. Everything lives in one
stylesheet, `static/app.css`: tokens at the top, then the components below,
then the app shell and the views. To see every component in light and dark,
open `docs/design-gallery.html` straight from disk.

## Rules

1. **Never hard-code a colour, size, radius, shadow, layer or duration.** Use a
   token. If none fits, add one to `:root` at the top of `app.css` and to the
   table below. The only exceptions: the feature colour palette `PAL` (also
   the legend's feature swatch and the custom-colour wheel), the fixed rail
   colours (also tokens), hairline borders (1-2px), the fixed sizes of status
   glyphs and map geometry that `board.js` computes in pixels, and small
   optical nudges that line a glyph up with its text.
2. **Light and dark come from the tokens.** Colours use `light-dark()`; check
   both themes (account menu > Theme) after any change.
3. **Reuse a component before writing a new rule.** A new button is `.btn` plus
   a modifier, a new menu is a `.menu` opened with `menuSet()`, a new side
   panel uses `panelHd()`, a new dialog is `.ov` + `.dlg`, a sidebar list row
   is `railRow()`, an item's status shape is `kindGlyph()`.
4. **Class names are global and short names collide.** Before adding a class,
   search `app.css` and `static/js/*.js` for it (`.ghost`, for example, is the
   map's drag ghost). Modifiers are short words on the same element
   (`.btn.pri`), not BEM (`btn--primary`). Before adding a top-level JS name,
   search `static/js` too.
5. **Map text scales with the map zoom**: write
   `calc(var(--t-sm)*var(--z,1))`. Outside the map `--z` is unset, so the same
   rule works everywhere.
6. **Keep the visual meaning of states**: green dotted satisfied links, red
   blocked, orange late and held up by overdue work, yellow ready and critical
   path (decisions 5, 7, 26).

## Tokens

| Group | Tokens | Use |
|---|---|---|
| Ground | `--bg` page, `--pane` light band, `--chrome` toolbar and table heads, `--conc` concrete fill | surfaces |
| Lines | `--line` row rules and menu dividers, `--hair` borders of buttons, cards and popovers, `--edge` field and checkbox borders (3:1) | borders |
| Text | `--ink`, `--mute` | body and secondary text |
| Accent | `--accent`, `--accentbg` | selection, primary buttons, focus, links |
| States | `--ok` done/satisfied, `--late` overdue/late, `--red` and `--redbg` blocked, `--yel` ready/critical, `--onyel`, `--onfill` text on a solid fill | status colours |
| Links | `--FS` ink, `--SS` the accent blue, `--FF` teal, `--SF` violet | link type colours, all cool so none reads as a state |
| Roles | `--plan`/`--planb` timeline bars, `--hover` hover tint, `--scrim` dialog backdrop, `--shade` shadow colour | |
| Rail | `--rail --railhi --railon --railline --railmute --railink --railstrong --railfield --railacc --brand --brandhi` | the dark sidebar (same in both themes): the neutrals' slate hue, dark; `--railstrong` white for hover and pressed text, `--brand` is the accent, `--railacc` its dark value |
| Glyphs | `--chk` check mask, `--chev` select chevron (per theme) | CSS-drawn sprite glyphs |
| Spacing | `--s1` 2px, `--s2` 4px, `--s3` 8px, `--s4` 12px, `--s5` 16px, `--s6` 24px | padding, margin, gap |
| Radius | `--r-sm` 3px, `--r-md` 6px, `--r-lg` 8px, `--r-pill`; `50%` only for round glyphs | corners |
| Type | `--t-xs` 12, `--t-sm` 13, `--t-md` 14 (body), `--t-lg` 16 (inputs, headings), `--t-xl` 20 (title, dialog heading), `--t-2xl` 24 (close glyph); `--font`, `--mono` | font sizes |
| Controls | `--ctl` 36px, `--ctl-sm` 30px | button heights, and table rows in the Grid and on a release page |
| Elevation | `--e1` lifted while dragged, `--e2` menus/popovers/toast, `--e3` dialogs and panels | box-shadow |
| Rings | `--ring-on` a pressed part of the summary bar, `--crit-halo` the yellow critical-path halo | box-shadow drawn as a ring |
| Layers | see below | z-index |
| Focus | `--focus` | `outline` on `:focus-visible` |
| Motion | `--dur` (0s with reduced motion) | transitions |

### Layers

One z-index scale for the page, lowest first. Use the token; never a bare
number for anything that floats over the page.

| Token | Value | What |
|---|---|---|
| `--z-toolbar` | 15 | the sticky toolbar |
| `--z-appbar` | 16 | the sticky app bar |
| `--z-panel` | 22 | side panels (`#dr`) and their resize edge |
| `--z-panel-aux` | 23 | History and other `.panel.aux`, over the editor |
| `--z-rail` | 30 | the rail |
| `--z-scrim` | 44 | the phone drawer's backdrop |
| `--z-drawer` | 45 | the rail as the phone drawer |
| `--z-menu` | 47 | menus and the legend, over panels and the drawer |
| `--z-dlg` | 50 | dialogs |
| `--z-toast` | 60 | toasts and the skip link |

Inside a view (`.board`, `.ganttv` and `.gridv` each isolate their own
stack) and inside one component (a panel's sticky header, the rail footer),
plain `1`-`8` order the layers locally; they never meet the page scale.

## Colour

One palette, picked in OKLCH (decision 35). Every neutral and the rail share
one cool slate hue (255-258) at low chroma. One blue does action, selection,
focus, the brand and the SS link. Text-strength colours sit in one lightness
band per theme (L .52-.56 light, .71-.81 dark), so none shouts over another.

| Role | Light | Dark | Hue |
|---|---|---|---|
| `--accent` (= `--SS`, `--brand`) | `#1864cb` | `#7daff9` | 258 |
| `--red` blocked | `#c32327` | `#f77269` | 26 |
| `--late` overdue, late | `#a75600` | `#faaf58` | 58 |
| `--yel` ready, critical | `#f7e339` | `#edd643` | 102 |
| `--ok` done | `#237c40` | `#72cf8e` | 150 |
| `--FF` | `#007979` | `#5ecbcb` | 195 |
| `--SF` | `#7444b4` | `#c0a2f5` | 300 |
| `--rail` | `#171e2a` | same | 258 |

States keep wide hue gaps and a second cue: blocked is a thick red outline or a
dot with a white bar, waiting is dashed, ready has a yellow square, late is a
side tick or dashed chip. Washes (`--accentbg`, `--redbg`) are their colour
mixed 9% into the light ground, 20% into the dark one. Text passes AA on the
ground and its washes; field borders and glyphs pass 3:1.

Feature colours (`PAL` in `board.js`) keep ten slots and hue families (blue,
teal, violet, raspberry, ochre, green, olive, purple, cyan, slate) at one
lightness and chroma. Plans store the hex, so a colour from the old palette
(`PAL0`) is shown as the new colour in its slot; any other hex shows as stored.

## Components

### Button `.btn`
Modifiers: `.pri` the one main action, `.quiet` borderless (app bar, toolbar,
"All releases"), `.danger` delete, `.icon` square icon-only button (close,
remove, Undo, zoom, Legend, Full screen), `.sm` compact. An icon goes before the
label (`icn('plus')+'Add'`); a button that opens a menu ends with
`icn('chev-down','cv')`. Icon-only buttons always carry `aria-label` and `title`. `aria-pressed="true"` shows a toggle as on;
`data-armed` is the "click again to confirm" state set by `arm()`.

```html
<button class="btn pri">Save version</button>
<button class="btn quiet">History</button>
<button class="btn danger" data-act="del">Delete task</button>
<button class="btn icon" aria-label="Close" title="Close">${icn('x')}</button>
```

A **link button** `.lnk` reads as text (item names in lists); `.lnk.inl` sits
inside a sentence, `.bad`/`.late` colour it.

### Segmented control `.seg`
One choice of a few: map zoom, Rows, Gantt scale, theme, History's
Change log / Versions. The chosen button has `aria-pressed="true"`. Build one
with `segHtml(label, key, [[value, text]…], current)` in `core.js` (each button
gets `data-<key>`); a control written once in `index.html` keeps its pressed
state with `syncSeg(root, key, value)`. The view tabs share the look but are a
real tab list (`role="tablist"`, `aria-selected`, arrow keys; see wiring.js).

```html
<div class="seg" role="group" aria-label="Theme"><button aria-pressed="true">System</button><button>Light</button><button>Dark</button></div>
```

### Menu `.menu`
A popover under its button. The button names it with `aria-haspopup` and
`aria-controls`; `menuSet(id, open)` in `wiring.js` opens, places, focuses and
closes it, and handles arrow keys, Home/End, Tab, Esc (focus returns to the
button) and clicks outside. Boot moves every popover to `<body>` so it stacks
over an open side panel; Tab out of one closes it and returns to its button.
One menu is open at a time (`menuOn`). Items are
buttons with `role="menuitem"` (or `menuitemcheckbox` with class `.vck` for a
check mark, drawn by CSS with `--chk`, the checkboxes' check). Items are
`--ctl-sm` rows at the fields' radius; hover and keyboard focus share the
`--hover` tint (focus adds the ring inside), `hr` dividers run full width in
`--line` and `p.fh` heads a group, so menus read as one family with fields.
Group with a `p.fh` head (*Download*, *Rows*, *Lines*, *Work*, *Checkpoints*)
rather than dividers between every few items; keep `hr` for the one item set
apart (Archive, Find) and `.msub` for a fact that changes (where Add puts a
task), not for a description. Items are optionally led by a 16px icon where it
aids scanning (Duplicate copy, Archive archive, Download download), `kbd.vkb` a key hint.
The Legend `.lgd` is the same kind of popover. **Any new menu: add the button
and the list to `index.html`; no new JS is needed to open or close it.**

```html
<button class="btn quiet" id="more-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="more" aria-label="More" title="More">${icn('more')}</button>
<div class="menu" id="more" hidden role="menu" aria-label="More">
  <button role="menuitem" tabindex="-1">Duplicate plan<span class="msub">Opens the copy</span></button><hr>
</div>
```

### Panel `.panel`
A side panel sliding in from the right: `#dr` (item editor, Plan settings,
Release) and `.panel.aux` (History). Open with the `open`
class. The header comes from `panelHd(title, closeAttr, label)` in `core.js`
and stays in view while the panel scrolls. Section headings are `h3` (a count
in a `span`), the footer actions an `.acts` row. Esc or a click outside closes
it, and focus goes back to the row it was opened from. Width is dragged on its
left edge (`.drh`, a Resize edge).

### Settings dialog `#apd`
The app-scope dialog (decision 40): a header (title, one muted line, close), a
section list on the left (`.aps-nav`, a vertical `role="tablist"`; a scrolling
row on phones), one section (`.aps-pn`, `role="tabpanel"`) at a time, and Done
at the foot. It keeps one height, so switching sections doesn't jump, and opens
on the last section shown (`planner.apsec`). Arrow keys, Home and End move along
the list. Inside a section, `.aprow` is a muted label column and its control
(stacked on phones), and `.apacts` the section's actions at its foot with at
most one hint under them. A new preference is one `.aprow` in the section it
belongs to; a hint only where it prevents a mistake, one short line.

Integrations (`sync.js`): the admin lock is one `.ilock` bar (state chip, one
line, the token field and Unlock, or Lock); each tracker is an `.icard` whose
head row is its name, state chip and a switch (`input.tgl` with
`role="switch"`). Off, the card is only that row. On, its fields sit two to a
row in `.icard-f` (`.ifw` spans both, one column on phones).

### Item editor `#dr`
`renderDrawer()` in `board.js` (decision 40). In view: the name, then status
and owner (or the item's equivalents), the state callout, its dates, and its
links. A link is one `.dep` row (status glyph, name, type tag, state, Edit,
Remove); Edit (`data-lko`) opens its type, lag, status and note under it
(`.dbody`), and a note shows as one muted line while closed. *Add link* opens the
search picker (`#pickw`); ticking adds a link, unticking removes one. Everything
else goes in `.edsecs`, a ruled list of collapsed sections built with
`edBox(key, title, body, summary)`: *Details*, *Step and dates* (tasks) or
*Gate* (milestones and externals), *Waits on and feeds* (features), *Notes*,
*More options* and *Change history*. Each remembers its open state per viewer
(`planner.edsec`; *More options* uses `planner.edmore`), and its summary names
what is set inside, so a value is never out of sight. The footer `.acts` row has
Move up and Move down on the left and Delete on the right.

### Resize edge `.sep`
A 12px strip on an edge that drags to resize (panel widths, the Work breakdown
column, steps, the timeline height). `sepHandle(cls, 'v'|'h', title, {label,
min, max, now})` in `core.js` writes it as a focusable `role="separator"` with
its values; without the object it's a pointer-only twin (`aria-hidden`). Its
own class places it; `.sep` draws the 4px accent line on hover, focus and drag.
Arrow keys resize it (Shift for bigger steps), double-click resets it.

### Dialog `.ov` + `.dlg`
`.ov` is the backdrop (`.top` puts the box high, as Quick find does), `.dlg`
the box (`.wide`, `.flush` for no padding). Heading `h2`, text `p`, buttons in
a `.btns` row. Open and close it only with `dlgOpen(ov, focusEl)` and
`dlgClose(ov)` in `core.js`: they remember and restore focus, and Tab stays
inside the open dialog. Esc closes the top dialog, except the conflict dialog,
which needs an answer.

### Button rows `.btns` and `.acts`
`.btns`: buttons (and a short `.muted` note) in a wrapping row. `.acts`: the
same, ruled off as a panel's footer.

### Chip `.chip`
A small rounded label. Modifiers: `.rel` a release or team on a map row, `.dir`
Upstream/Downstream/Needed on the selected chain (`.fdn` filled, `.rpre`
dashed), `.late` overdue or late start (`.rk` dashed at risk, `.bad` red),
`.st` a release status (`.active`, `.released`), `.ok`. `.alert` is a summary
problem: no border or fill, coloured text (`--k`; `.a-late`, `.a-risk` with a
hollow dot) after a small dot, problems spaced apart by the `.att` gap; pressed
shows a soft tint and underline.

```html
<i class="chip late">Overdue 2d</i> <span class="chip st released">Released</span>
```

### Field `.field`
One control system for every text, number, date, URL and search input, select
and textarea, styled by element with zero specificity so JS-built markup needs
no class. `--ctl` tall with `--edge` border, `--r-md` radius and the ground
fill; compact `--ctl-sm` inside a `.panel` and the Grid. Hover darkens the
border, focus draws `--focus`, disabled sits on `--pane`, `:user-invalid` or
`aria-invalid="true"` turns it red. Selects draw the sprite's chevron
(`--chev`), date pickers and spinners are themed, checkboxes and radios are
drawn (accent fill, `--chk` check), a file input's button is a `.btn`.
`.srch` wraps a search input with the search icon. Opt out only with a class of
your own look (`.ttl`, `.rq`, `.qf-q`).

`.field` is the label above its control; a `p.hint` follows, with
`span.ferr` for a problem. `.ckf` is a checkbox field (box, label, hint under
it). `.two` puts two fields side by side; `.w2` pairs its children when the
panel is wide.

```html
<label class="field">Owner<input placeholder="Unassigned"></label><p class="hint">Who does the work.</p>
```

Text helpers: `.muted` secondary text, `.hint` a field's help line, `.empty`
an empty state ("No tasks yet. …"), `.dsay` a sentence in a panel.

### Callout `.info`
A state summary box: `.blocked` red, `.ready` yellow, `.warn` a red-ruled
warning.

### Item list `.ilist` / `.irow`
Rows naming linked items, from `itemChip(id, {all, l, pre, meta})` in
`board.js`: a status glyph (milestones and externals always, every kind with
`all`), a `.lnk` name that opens the item, then a link tag for link `l` or a
count in `meta`.

### Check row `.fo` / `.pk`
A checkbox whose whole row is its label, from `checkRow(cls, inputAttrs,
innerHtml)` in `core.js`: the Filter menu (`.fo`), the editor's link picker
behind *Add link* and *Hide the rest* (`.pk`).

### Disclosure `.more`
A collapsed section (`details.more > summary`): the editor's sections
(`edBox`) and an integration card's *Fields and new issues*; `.impp` is the import dialog's paste box. The summary
starts with `icn('chev-right','cv')`, turned down while open; the browser's
marker is hidden.

### KPI tiles `.kpis` / `.kpi`
A number and what it counts (`.bad` turns it red).

### Icons `.ico`
One inline SVG sprite at the top of `<body>` in `index.html` (`<symbol id="i-NAME">`,
paths adapted from Lucide, ISC). One style: 24-unit grid, `currentColor` stroke,
no fill, round caps; `.ico` sets 1em square and `stroke-width:var(--ico-w,1.75)`.
Draw one with `icn(name, extraClass)` from `core.js`; it is `aria-hidden`, so the
control carries the label. Sizes: `--ico-sm` 14px (carets, inline), `--ico-md`
16px (buttons, menu items), `--ico-lg` 20px (`.btn.icon`). Names: plus, minus,
upload, download, search, archive, history, settings, more, user, filter, undo,
view, zoom-in, zoom-out, info, maximize, minimize, x, check, chev-down/-up/-left/-right,
grip, map, grid, gantt, flag, calendar, link, copy, sun, moon, monitor, server,
alert, menu, tree, rank. Add a new one as a
`<symbol>` in the same style. Icons replace text stand-ins (×, ▾, ✓, ←); status
glyphs below are data marks, not icons.

### Status glyphs
One family, the same state classes everywhere: `.dot` task, `.dia` milestone,
`.xq` external item (inline); on the map `.b` bars, `.mk` diamonds, `.xk`
squares, `.rmk` release triangles. State modifiers: `ready doing done waiting
blocked chain lchain`, `reached`, `committed atrisk delivered`. The link tag
`.tp` (`.FS .SS .FF .SF`, `.bk`) letters a link in its colour.

### Toast `.toast`
A short message at the bottom (`toast(text)`).

## Writing

- Sentence case for buttons and headings ("Save version", not "Save Version").
- Empty states say what is missing and how to fill it: "No tasks yet. Assign a
  feature or task to this release from its editor."
- A button that opens a menu ends with `icn('chev-down','cv')`; buttons that
  open a dialog or panel (Settings, History) don't.
