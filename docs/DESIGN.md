# Design system

How Relyk Chains looks and how to keep it consistent. The styles live in
`web/src/styles/`, one file per part, joined in order by `web/scripts/build.ts`
into `dist/app.css`. To see every component in light and dark, open
`docs/design-gallery.html` straight from disk.

| File | Holds |
|---|---|
| `index.css` | the list of parts, in order |
| `radix.css` | the Radix Colors scales; generated, never edited |
| `tokens.css` | every semantic token below |
| `base.css` | the page, focus, icons |
| `components.css` | buttons, segmented control, menus, panels, dialogs, chips, fields, callouts, glyphs |
| `motion.css` | how menus, dialogs, tooltips, messages and folded sections open |
| `shell.css` | rail, app bar, Settings, toolbar, summary line |
| `map.css`, `editor.css`, `legend.css`, `lists.css` | the map, timeline and Gantt; the editor; the legend; releases, Grid, History, import, Quick find |
| `item.css` | an item's own page |
| `calendar.css` | the Calendar: its sidebar button, header and tabs, the month grid, Month and Year views, time off, the PI plan |
| `chat.css` | the chat panel beside a meeting |
| `poker.css` | Scrum poker: the lobby, story list, round, cards and vote chart; Retrospectives' board, which reuses poker's lobby and bar |
| `news.css` | What's new: the corner card, the page's list, the sidebar button's dot |
| `responsive.css` | breakpoints, last so they win |
| `palette.ts` | the feature palette `PAL` (stored on items) |

The parts are joined in that order, so the cascade is that of one file: put a
rule in the part it belongs to, and a later part wins at equal specificity.
There are no cascade layers; jsdom, which runs the smoke test, can't parse
them.

## Rules

1. **Never hard-code a colour, size, radius, shadow, layer or duration.** Use a
   token. If none fits, add one to `tokens.css` and to the table below. Colour
   literals live only in `radix.css` (generated), `tokens.css` and
   `palette.ts`; the favicon in `index.html` repeats `--logo`, since it can't
   read CSS. Size exceptions: hairline borders (1-2px), status glyphs and map
   geometry that `surfaces/mapLayout.tsx` computes in pixels, and small
   optical nudges.
2. **Rules use semantic tokens, never a scale step.** `--slate-3` and friends
   appear only in `tokens.css`. Every scale step is `light-dark()`, so a token
   takes the theme of the element that uses it; check both themes (account
   menu > Theme) after any change.
3. **One loud thing at a time.** Solid indigo (`--solid`) is for the one main
   action and a ticked box. Selection is soft: `--accent-soft` ground and
   `--accent` text. A selected row is marked with `--sel-bar`. Bold
   (`--w-bold`) is for numbers and state words; `--w-medium` for headings, the
   names of groups (an objective, a feature, a section), the main button and
   late or blocked chips. Everything else is regular: other buttons, tabs,
   chips, table heads, and field labels, which are also `--mute` so the value
   leads (#1094).
4. **Reuse a component before writing a new rule.** See Components below.
5. **Class names are global and short names collide.** Before adding a class,
   search `web/src/styles` and `web/src` for it (`.ghost`, for example, is the
   map's drag ghost). Modifiers are short words on the same element
   (`.btn.pri`), not BEM (`btn--primary`).
6. **Map text scales with the map zoom**: write
   `calc(var(--t-sm)*var(--z,1))`. Outside the map `--z` is unset, so the same
   rule works everywhere.
7. **Keep the visual meaning of states**: green dotted satisfied links, red
   blocked, orange late and held up by overdue work, yellow ready and critical
   path (decisions 5, 7, 26).
8. **Everything that can be pressed takes a press over at least 24 by 24px**
   (`--ctl-xs`, WCAG 2.5.8), alone or through a label or row of that size. A
   control drawn smaller (a checkbox, a switch, a Gantt marker, a link tag, a
   text link) gets a clear box over it instead of growing: add it to the hit
   area rule in `components.css`, or put a `.hit` inside it, and keep two such
   controls 24px apart. Where they can't be (Gantt markers sharing a closed
   section's row, a link tag on a map zoomed out), each stops halfway to the
   next, or shrinks with the drawing (#676).

## Tokens

| Group | Tokens | Use |
|---|---|---|
| Ground | `--bg` page, `--chrome` toolbar and table heads, `--pane` light band, `--raised` ground of menus, the legend, dialogs and side panels (a step above the page in dark), `--raised2` a band inside them, `--conc` concrete fill | surfaces |
| Lines | `--line` row rules and menu dividers, `--hair` borders of buttons and cards, `--chip-line` a plain chip's outline, `--rim` the border of menus, the legend, dialogs and side panels (3:1 against the dark page), `--edge` field and checkbox borders (3:1) | borders |
| Text | `--ink`; `--mute` secondary text; `--ph` a field's placeholder; `--quiet-ink` the words of the map's context marks (an FS tag, an Upstream chip); `--mute-mark` the muted grey as a shape (connection lines, a switch that is off); `--mark` ink as a shape (glyph fills and outlines, the plain link line), Slate 12 in both themes | body and secondary text |
| Accent | `--accent` text, `--accent-soft` ground, `--accent-line` border of a selected or pressed control; `--solid`, `--solid-hover`, `--on-solid`, and `--press-solid` the tint while pressed, dark in both themes; `--pick` and `--pick-line` the ground and border of a picked segment or pressed toggle (the soft accent in light, a neutral band in dark) | the accent (step 11) for selection, focus and links; the soft ground (step 3) and its border (step 6) for anything selected; the solid fill (step 9, white text) only for the main action and a ticked box |
| States | `--yel` ready/critical, `--todo` waiting on a link, `--doing` in progress, `--red` blocked, `--ok` done/satisfied, `--late` overdue/late, for words; `--red-mark`, `--late-mark`, `--ok-mark`, `--doing-mark` the same states as marks (dots, bars, box borders, lines), never text; `--yel-soft`, `--red-soft`, `--ok-soft`, `--late-soft`, `--doing-soft` their tinted grounds; `--onyel`, `--onfill` text on a state fill; `--rk-style`, `--rk-bg` an at-risk chip's border style and ground | status colours; a task box is its state's mark mixed into the ground (`--doing-mark` 24%, `--todo` 16%) under a border in the full colour |
| Links | `--FS` ink, `--SS` teal, `--FF` violet, `--SF` plum | link type colours; none is blue, so a line never reads as in-progress work |
| Roles | `--plan`/`--planb` timeline bars, `--hover` hover tint, `--scrim` dialog backdrop, `--shade` shadow colour, `--logo` the mark's ground, `--note` the sample-plan note's band, `--demo-ink` the demo banner's text | |
| Feature colours | `--pal-1`, `--pal-2`, `--pal-3`, `--pal-4`, `--pal-5`, `--pal-6`, `--pal-7`, `--pal-8`, `--pal-9`, `--pal-10` | `PAL` as CSS, for the legend and the custom-colour wheel |
| Person colours | `--who-1`, `--who-2`, `--who-3`, `--who-4`, `--who-5`, `--who-6`, `--who-7`, `--who-8`, `--who-9` | A person's dot in the Calendar, by person id (`whoColor`); feature palette hues without Slate, the same in both themes |
| Time off types | `--tt-pto`, `--tt-hol`, `--tt-ooo`, `--on-tt`; `--tt-pto-soft`, `--tt-hol-soft`, `--tt-ooo-soft` and `--tt-pto-ink`, `--tt-hol-ink`, `--tt-ooo-ink` | PTO (blue) and Holiday (pink) day blocks with white labels, part-day OOO a dashed violet tag; the soft ground and ink for chips; the same in every calendar view |
| Holiday bank | `--hb-fed`, `--hb-left`; `--pay` | The bank's pips (#208): a federal date booked (amber) and a day left; Holiday on another day uses `--tt-hol`. `--pay` is a PTO payout figure (Amber 12) |
| Calendar | `--cal-wk` weekends, `--cal-hol` / `--cal-holink` team holidays and their date, `--cal-hatch` the holiday hatching (stronger in dark), `--cal-tdy` the lines round today, `--cal-who` / `--cal-who-sm` the names column (wide, phone), `--cal-day` a day column's least width, `--fl-num` the floating-holiday balance's numbers; `--om-head` / `--om-bar` / `--om-side` the Month view's day-number line, bar lane and side column; `--oy-mid` / `--oy-mid-ink` and `--oy-max` / `--oy-max-ink` the Year view's middle and top tint steps and their ink | the Calendar's grounds and sizes |
| PI plan | `--plan-tally` / `--plan-tally-sm` the pinned tally column (phone narrower), `--plan-list` the PI dialog's sprint list height, `--plan-head` / `--plan-head-ink` the PI's title row (dark in both themes), `--plan-band` a sprint's header band (calmer in dark); `--cap-num` a capacity number column, `--cap-num-sm` the same between 600 and 900px, `--cap-min` the capacity table's least width | the Team tab's PI plan (#227) |
| Objectives | `--obj-bv` a BV column, `--obj-st` the status column, `--obj-it` the items column, `--obj-in` the inline actual BV field, `--obj-min` the table's least width before it scrolls | the Objectives table (#370) |
| Velocity | `--vel-w` the most width of a chart's summary line and empty state (the chart fills its panel), `--vel-planned`, `--vel-avail`, `--vel-done` its bars | chart marks, 3:1 on the page |
| Health check | `--hc-round` the most width of a round's name in the trend's table before it wraps, so the pinned Round column keeps the round's ⋯ in view | #815 |
| Roadmap | `--rm-kc` the least width of a key dates column before the columns stack, `--rm-kday` its date column, `--rm-tips` the most width of the *More tips* popover, `--rm-halo` the halo that keeps a name legible over arrows and lines | the High-level roadmap's sheet (#571) |
| Settings | `--set-col` the column, `--set-wide` the People & teams page, `--set-lbl` the label column, `--set-field` the most a text field grows, `--set-idx` the section index's width | the Settings page (#250) |
| Import | `--imp-w` the dialog's width once rows are listed, `--imp-h` the preview's most height, `--imp-ind` a tree level's indent, `--imp-paste-h` the paste box's height | Import's preview (#186) |
| Grid notes | `--note-w` the notes box and long-note tooltip, `--note-wrap-w` / `--note-wrap-min` the Notes column wrapped | #184 |
| Find on map | `--hit-ring` / `--hit-ring-at` the ring round each match and round the one stepped to, `--hit-bg` / `--hit-bg-at` their grounds, `--hit-dim` how far the rest fades, `--hit-clear` the scroll margin that keeps a match clear of the find bar | #242 |
| Scrum poker | `--pk-card-w` / `--pk-card-h` a card of a phone's deck, `--pk-pick-w` / `--pk-pick-h` / `--pk-pick-t` a card of the deck to pick from on a wider page and its figure, `--pk-seat-w` / `--pk-seat-h` the card in a person's row (#795), `--pk-list` the story list, `--pk-lobby` the round column, `--pk-tile` / `--pk-tile-h` a picker's least width and a loading block's height, `--pk-start` the start buttons' row, `--pk-hero-t` the hero heading, `--pk-opts-w` the options panel, `--pk-avl-h` / `--pk-tasks-h` / `--pk-text-h` most heights of the session list, task list and text boxes, `--pk-stripe` a face-down card's stripes, `--pk-chart-sm` the vote chart's zoom on a phone, `--pk-chart-base` the chart's baseline, `--pk-count` / `--pk-count-t` the 3, 2, 1 countdown's disc and its figure (#819), `--pk-bar` / `--pk-bar-line` / `--pk-hi` its bars, their border and the highest vote | #157 |
| Retrospectives | `--rt-col-w` / `--rt-col-max` a column's least and most width (columns share the board's width between them, then scroll; #368), `--rt-hole` / `--rt-hole-w` a hole's ring and its line, `--rt-stripe` a column's and card's accent edge, `--rt-timer-t` the timer's size, `--rt-tone-1` … `--rt-tone-6` the column accents (Went well, To improve, Actions, then added columns by id), from the feature palette so both themes have 3:1; picked per column in its menu (#368). A column's count is `Count` with `tone="inv"`: the accent pulled toward `--ink` as the ground, the column's ground as the text | #359, #368 |
| Meeting chat | `--chat-w` the panel's width, `--chat-in-h` the most its box grows before it scrolls | #863 |
| Emoji | `--font-emoji` the device's emoji font, `--emoji-lg` a message of only emoji, `--emo-w` the picker's width, `--emo-h` its list's height | what people type (decision 244), never an icon |
| What's new | `--news-w` the corner card's width | #988 |
| Rail | `--rail --railedge --railhi --railon --railline --railmute --railink --railstrong --railfield --railacc --brand --brandhi` | the dark sidebar: Indigo grounds under Slate borders and text, taken from the dark steps because `.rail` is `color-scheme:dark` in both themes; on a dark page it turns Slate with a `--railedge` hairline (transparent in light) |
| Glyphs | `--chk` check mask, `--dash` the same for a partly ticked box, `--chev` select chevron (`--chev-l` light, `--chev-d` dark) | CSS-drawn sprite glyphs |
| Spacing | `--s1` 2px, `--s2` 4px, `--s3` 8px, `--s4` 12px, `--s5` 16px, `--s6` 24px, `--s7` 32px | padding, margin, gap |
| Radius | `--r-hair` 1px tiny bars, `--r-1` 4px small marks and tags, `--r-2` 6px controls, fields, callouts, `--r-3` 8px menus, dialogs, frames, `--r-full` dots, avatars, switches and swatches, never a label: a chip, count or badge is a rounded square (`--r-1`), a control `--r-2` (#432) | corners |
| Type | `--t-xs` 12 (map boxes, chips, badges, axis and table heads), `--t-sm` 13 (the least for text people read: second lines, hints, field labels, history), `--t-md` 14 (body), `--t-lg` 16 (inputs, headings), `--t-xl` 20 (title, dialog heading), `--t-badge` 11 (the save badge's glyph); `--font`, `--mono` name each system's own faces, never the `system-ui` keyword, which some Linux browsers answer with the code font | font sizes |
| Weights | `--w-regular` 400 text, labels and controls, `--w-medium` 600 headings, group names, the main button, late and blocked chips, `--w-bold` 700 numbers and state words | font weights; no others |
| Controls | `--ctl` 36px, `--ctl-sm` 30px, `--ctl-xs` 24px | button heights; table rows in the Grid and on a release page; summary problems |
| Widths | `--w-pop` 260px least popover/card width, `--w-pop-max` 340px most a menu grows, `--w-grow` 220px growing toolbar field, `--w-field-sm` 180px short field, `--grab` 12px resize hit strip, `--g-kind-w` 160px the Grid's Type column at most (`--g-kind-sm` 120px under 900px), `--chip-h` 20px a chip's outer height (a release row's first line) | repeated widths |
| Elevation | `--e1` lifted while dragged, `--e2` menus/popovers/toast, `--e3` dialogs and panels | box-shadow |
| Rings | `--ring-on` a pressed part of the summary bar, `--crit-halo` the yellow critical-path halo, `--sel-bar` the selected-row bar (`--sel-bar-late` in `--late`) | box-shadow drawn as a ring or bar |
| Layers | see below | z-index |
| Focus | `--focus` | `outline` on `:focus-visible` |
| Motion | `--dur` (0s with reduced motion), `--dur-flash` the 1.2s flash on a link just reached (0s too) | transitions, animations |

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
| `--z-menu-dlg` | 52 | a menu, select list or date picker opened from inside a dialog (`.menu.indlg`), over the dialog and its backdrop |
| `--z-tip` | 55 | tooltips, over dialogs |
| `--z-toast` | 60 | toasts and the skip link |

Inside a view (`.board`, `.ganttv` and `.gridv` each isolate their own
stack) and inside one component (a panel's sticky header, the rail footer),
plain `1`-`8` order the layers locally; they never meet the page scale.

### Motion

Quick and quiet: a thing that opens fades in over `--dur` and slides a few pixels from where it came (`motion.css`,
decision 284). It is CSS on the `data-state` Radix sets; a new pop-up on `.menu`, `.sel-m`, `.tip` or `DialogShell` has it.

- **Nothing waits for it.** What opens has the focus and takes typing from its first frame.
- **What takes the focus closes at once.** Radix keeps a closing menu, pop-up or dialog until its animation ends, and
  gives the focus back only then, so keys pressed meanwhile would be lost. A message fades out, since it hands the
  focus back first. A tooltip closes at once too, or it would swallow an Esc.
- **No motion for what repeats:** quick edit and a Grid note (new for each item or cell), a tooltip that follows
  another, the drawn views' tooltip, a message in place of another.
- **None with reduced motion:** use `--dur`, `--dur-hover` or `--dur-flash`, which are 0s then, never a time of your own.

## Colour

Every colour is a step of a [Radix Colors](https://www.radix-ui.com/colors)
scale (decisions 39 and 52). `web/scripts/radix.ts` writes `radix.css` from
the `@radix-ui/colors` devDependency (MIT; nothing is loaded at runtime): one
var per step holding both themes, `--slate-3:light-dark(#f0f0f3,#212225)`.
A test fails when the file is stale. Radix gives each step a job, and the
tokens follow it: 1-2 grounds, 3-5 component grounds and hover, 6-8 borders,
9-10 solid fills, 11-12 text.

| Token | Scale | Light step | Dark step |
|---|---|---|---|
| `--bg` | Slate | 1 | 2 |
| `--chrome` | Slate | 2 | 3 |
| `--pane` | Slate | 3 | 4 |
| `--raised` (menus, dialogs, panels) | Slate | 1 | 3 |
| `--raised2` (a band inside them) | Slate | 3 | 4 |
| `--plan` / `--planb` | Slate | 4 / 9 | 5 / 9 |
| `--hover` | Slate alpha | a4 | a4 |
| `--line` / `--hair` / `--chip-line` / `--conc` | Slate | 6 / 7 / 8 / 7 | same |
| `--rim` (menu, dialog, panel border) | Slate | 7 | 8 |
| `--edge` (field borders, 3:1) | Slate | 9 | 9 |
| `--mute` / `--ink` | Slate | 11 / 12 | 11 mixed 55% toward 12 / 12 |
| `--ph` / `--mute-mark` | Slate | 11 / 11 | 11 mixed 15% toward 12 / 11 |
| `--accent` / `--accent-soft` / `--accent-line` | Indigo | 11 / 3 / 6 | 11 mixed 30% toward 12 / 3 / 6 |
| `--solid` / `--solid-hover` (= `--brand` / `--brandhi`) | Indigo | 9 / 10 | 9 / halfway to 10 (4.5:1 under white) |
| `--red` / `--red-mark` / `--red-soft` blocked | Red | 11 / 11 / 3 | 11 mixed 30% toward 12 / 9 / 3 |
| `--late` / `--late-mark` overdue, late | Brown / Orange | Brown 11 | Orange 11 mixed 30% toward 12 / 11 |
| `--yel` / `--yel-soft` ready, critical | Yellow | 9 / 3 | 9 / 3 |
| `--todo` waiting on a link | Slate | 9 | 10 |
| `--doing` / `--doing-mark` in progress | Blue | 11 mixed 16% toward 12 | 11 mixed 30% toward 12 / 11 |
| `--ok` / `--ok-mark` / `--ok-soft` done | Grass | 11 mixed 16% toward 12, soft 3 | 11 mixed 30% toward 12 / 11 / 3 |
| `--SS` | Teal | 11 mixed with 20% of 12 (4.5:1 on any ground) | 11 |
| `--FF` | Violet | 11 | 11 mixed 30% toward 12 |
| `--SF` | Plum | 11 | 11 mixed 30% toward 12 |
| `--rail` / `--railhi` / `--railon` | Indigo | dark 2 / 3 / 4 | same |
| `--railline` / `--railmute` / `--railink` | Slate | dark 9 / dark `--mute` / 12 | same |

Departures from the step roles, each for contrast: `--edge` is step 9
because step 8 is under 3:1 against the ground; light `--late` is Brown 11
because Amber 11 and Orange 11 fall under 4.5:1 on `--chrome` and `--pane`,
and dark `--late` is Orange 11 because dark Amber 11 is yellow and would read
as ready. Blue 9 fails 4.5:1 under white text, so the accent is Indigo, whose
step 9 passes in both themes. `--onyel` is light Slate 12 in both themes,
since safety yellow doesn't change.

Dark mode is tuned to read as calmly as light: the page sits on Slate 2 rather
than near-black, the chrome on step 3 and panes (bands, cards, table heads) on
step 4 so surfaces read as layers, marks use `--mark` (Slate 12, as in light),
lines take the same steps as in light so that they stay behind the words,
secondary text is lifted toward ink and state words 30% toward their step 12
(step 11 passes 4.5:1 there but reads far weaker than it does on white),
state marks are the plain step 11, and red's step 9, a true red that stands
clear of late's orange and, for someone who can't tell red from green, of done
and waiting,
`--late-soft` is Orange 4 pulled more than halfway to the page (a calm tint, not
a brown flood), an at-risk chip is solid on that tint instead of dashed
(`--rk-style`, `--rk-bg`), a picked segment or pressed toggle is a neutral
`--pick` ground with accent text, the demo banner's text is yellow
(`--demo-ink`), the sample note is a plain band (`--note`), and the rail turns
neutral Slate 1 with a hairline edge instead of navy. Solid fills stay on step 9
for the main action only. In the Calendar, time off types keep their colours in both themes (white
labels reach 4.5:1 on each), the OOO tag's ground and holidays take a stronger
step; weekends are Slate 5, and the balance's numbers are `--fl-num` ink.

Menus, the legend, dialogs and side panels redefine `--bg`, `--pane` and
`--chrome` to `--raised` and `--raised2`, so in dark mode they sit a step
above the page (shadows barely show on a dark ground) and everything inside
them follows. States keep wide hue gaps and a second cue: blocked is a thick
red outline or a dot with a white bar, waiting is a dashed grey outline,
ready has a yellow square, late is a side tick or dashed chip; in the summary
bar blocked has the dot's bar and waiting is striped, and in Metrics blocked is
striped. Status never
sets `opacity`; that is kept for focus dimming (`.dim`, `.rdn`). 
**Contrast.** Text passes WCAG AA 4.5:1 on the surface it sits on, raised
surfaces included, and also APCA, which says how strong text looks: Lc 75 for
text people read (`--ink`, `--mute`), Lc 60 for the rest (state words, tags,
chips, placeholders). WCAG's ratio alone let dark mode's grey through at Lc 60
(#1093). Two exceptions: light `--mute` on a grey band is Lc 71, and a control
that is off is faded on purpose. Marks, field borders and focus rings pass 3:1.
Lines and outlines stay under 3:1.
Words on a coloured fill reach Lc 60 in dark mode too: a roadmap bar's name is
white on every feature colour, and on a colour of someone's own it is white or
near-black, whichever reads, on a slightly deeper fill if neither does
(`onFill()`, `styles/palette.ts`). The stored colour and light mode, exports
included, stay as they are. `web/test/styles.test.ts` works these out
from the tokens in both themes; add a pair there with any new text token.

Feature colours (`PAL` in `styles/palette.ts`) are ten light Radix steps:
Blue 10, Teal 10, Violet 10, Ruby 10, Amber 11, Grass 10, Lime 11, Plum 10,
Cyan 10, Slate 11 (Amber and Lime take 11 because their 10 is too pale on
white). Plans store the hex, and a colour from an earlier palette (`PAL_OLD`)
is shown as the colour in its slot today; any other hex shows as stored. Rows
and bars paint a `PAL` colour through its `--pal-N` token (`palCss`), so dark
mode can retune it: Violet, Plum and Slate take their dark step 10 there,
since the light ones fall under 3:1 on the dark page; the rest keep the light
value.

## Components

Shared React pieces live in `web/src/ui/`: `controls.tsx` (`IconButton`,
`PanelHeader`, `Segmented`, `CheckRow`, `SetRow` a Settings row, `OwnerOut` the
"Owner out" chip, `LateFlag`), `fields.tsx` (`Select`,
`Checkbox`, `NumberField`, `SwatchPicker`), `DateField.tsx` (`DateField`, and
`readDate` its parser), `Tip.tsx` (`Tip`, `TipProvider`, `TipLayer`),
`Dialog.tsx` (`DialogShell`), `Confirm.tsx` (`Confirm`), `form.tsx` (`useBusy`, `FormFoot`), `back.ts` (`useBack`, focus back to a dialog's opener),
`menus.tsx` (`Menu`, `Item`, `Check`, `Sep`, `Pop`, `DayPop`, `PopAt`, `PopClose`; `CtxMenu`, `CtxItem`,
`CtxSep`, `CtxSub`, `CtxWhere` for right-click menus; `PopBody`, `InDialog`, `usePopClass` and `inFlow` for
new pop-ups in `ui/`), `authForm.tsx` (`Form`, `Field`, `Text`, `Password`, `SetupCode`, `Submit`) and `Icon.tsx` (`Ico`). Row and editor bits shared
by several surfaces live in `web/src/surfaces/rowbits.tsx` (`KindGlyph`, `Fcs`,
`Tk`, `rowLbl`, `fcol`, `featDone`/`featLate`/`featRisk`) and `edparts.tsx` (`J`,
`ItemChip`, `FeatDot`, `DateSay`, `RelSay`, `CommitInput`, `DateIn`, `Arm`,
`act`, `nameOf`, `lateTxt`, `heldBy`, `heldTxt`). `Count` (`ui/controls.tsx`) and
`Info` (`ui/Info.tsx`) are below.
The page has no native select, checkbox, number, colour or date input: use these. Each renders the classes below and passes ids, `data-*`
and `aria-*` through, so the styles and tests see the same markup. Use them
rather than writing the markup again.

### Parts (`ui/parts.tsx`, `styles/parts.css`, #505)
The pieces every module page draws the same way. A module adds only what is its
own; never hand-roll one of these again. Each takes `id`, `className`, `data-*`
and `aria-*` and puts them on its outer element (`RowMenu`: on its trigger button).

| Part | Renders | Use for |
|---|---|---|
| `ToolPage` / `PageHeader` (`surfaces/ToolPage.tsx`) | `main.main` + `.appbar` (rail toggle, `.pg-ttl` icon and title, `bar`, `.grow`, `end`, Search) + `.content` | A page that fills the main area in place of the plan. Two page widths, no others: `narrow` centres the content in the `--pg-w` reading column (`.pg-narrow`: Standup, Ideas, Health check, the Scrum poker and Retrospectives lobbies); `wide` in the `--pg-w-wide` column (`.pg-wide`: Objectives, Calendar), for tables and grids. A live session (the poker table, a retro board) and the Dashboard's grid are workspaces and fill the area. The `<main>` has its id and `tabIndex=-1`: it is the skip link's target. `PageHeader` alone for a page that lays out its own body. |
| `Toolbar` | `.tbar` | The controls over a list: segmented views, filters, sort, then the page's actions after a `.grow`. A `Select` in it keeps `--pick-w`. `label` makes it a named group. |
| `SectionHead` | `.sec-hd` > `h3.sec-h` (+ `Count`) | A section's quiet heading (muted, small: it labels, it doesn't shout), its count badge, actions at the right. `level` keeps headings in order. `id` is the row's; `headingId` the heading's, to label something by it. |
| `Section` | `section.sec` | `SectionHead` over its content, the section labelled by its heading. |
| `Card`, `CardHead`, `CardText`, `CardList` | `.card(.compact)`, `.card-hd`, `p.card-p`, `ul.cards` | A thing in a list: hairline box on `--bg`. The head is one line, the name `.card-t` (a `<button>` when it opens something) growing, chips and pickers at their size. `CardText` keeps line breaks and takes a quiet `label`. `compact` for boards and narrow columns. |
| `Meta` | `.meta` | A small muted line: who and when, a count, a hint after an icon. |
| `Empty` | `p.empty-state`, or `div.empty-state.empty-block` | Nothing to show. Inline: one muted line with an icon, left-aligned with the content it stands in for, with less air directly in a chart (`.vel`) or `Section`. With a `title`: a centred heading, the reason, the way out (`action`); `framed` gives the dashed box that stands in for a list. Children sit in a `<p>`: inline content only. |
| `ErrorRetry` | `.empty-state.empty-block.err` | A load that failed: the message (role `alert`, words in ink, icon in `--late`; inline content) and *Try again* (`retryId`). `busy` while it is asked again: the button stays, off, and keeps the focus; once it goes, its section's heading has it. |
| `Skeleton` | `.skel.skel-block` / `.skel-fill` | While something loads, in place of a "Loading…" line: a quiet `--hover` pulse, still under reduced motion. Role `status` with `label` as hidden text. `size="fill"` grows to its container. |
| `LoadState` | `ErrorRetry` or `Skeleton` | For what `useLoad` reads (`state/useLoad.ts`): the skeleton until it is in, the reason and *Try again* when it fails, else nothing. Put it over the content: a refresh that fails says so and what was there stays, unless you may no longer see it (401, 403, 404). |
| `FieldGroup` | `.field.fgroup` | A field of several controls (a segmented choice, a list of rows) under one label; a function child gets the label's id for `aria-labelledby`. |
| `Meter` | `.meter` > `.meter-f` | A thin progress or usage track (role `meter`): accent, `ok` when done, `late` when over. The value read out is clamped to the track; over the top is said in its text ("12 of 10, over"). |
| `RowMenu` | `Menu` + quiet small `IconButton` (*more*) | A row's or card's ⋯ menu. `label` names button and menu: say whose ("Actions for Mo"). `className`, `triggerId`, `data-*` and `disabled` go on the trigger (`size="md"` beside full-size buttons); `menuClass` on the pop-up. |
| `Avatar` (`ui/Avatar.tsx`) | `.av(.sm/.lg)(.who)` | A person's initials in a circle, a person icon without a name. `who` puts it on their Calendar colour (null: the accent, for a name that is no person here); without it, the sidebar's grey. 28px, `sm` 22, `lg` 30. Decoration: say the name beside it. |
| `SearchBox` (`surfaces/Search.tsx`) | `.srch-box` (app bar), `.rail-srch` (sidebar) | The button that looks like a field and opens search, with its key. The same words in both places; below 900px the app bar's is an icon, and hidden while the drawer with the other is open. |
| `SearchField` (`ui/SearchField.tsx`) | `.srch` > icon + `input[type=search]` | A search box over a list or a picker. `label` is its accessible name; `className` goes on the box, the rest on the input. |

Class names are joined with `cx` (`ui/cx.ts`).

Tokens: `--pg-w`, `--pg-w-wide` and `--pg-gap` (the two page widths and their gaps), `--pick-w` (a
picker's least width in a toolbar or card head), `--skel-h`, `--meter-h`.
Badges are `Count`; status pills are `.chip` tones.

### Button `.btn`
Modifiers: `.pri` the one main action, `.quiet` borderless (app bar, toolbar,
"All releases"), `.danger` delete, `.icon` square icon-only button (close,
remove, Undo, zoom, Legend, Full screen), `.sm` compact. An icon goes before the
label (`icn('plus')+'Add'`); a button that opens a menu ends with
`<Ico n="chev-down" c="cv" />`. An icon-only button is `<IconButton icon label>`: its label is the accessible name and its tooltip (`tip` when the tooltip says more). `aria-pressed="true"` shows a toggle as on, in the soft accent;
`data-armed` is the "click again to confirm" state set by `arm()`.

```html
<button class="btn pri">Save version</button>
<button class="btn quiet">History</button>
<button class="btn danger" data-act="del">Delete task</button>
<IconButton icon="x" label="Close" onClick={close} />
```

A **link button** `.lnk` reads as text (item names in lists); `.lnk.inl` sits
inside a sentence, `.lnk.bare` inside a line with no padding or size of its own
(the Grid's sort head and lane links), `.accent` colours it in the accent,
`.bad`/`.late` in a state.

### Segmented control `.seg`
One choice of a few: Rows, Gantt scale, theme, History's
Change log / Versions, an integration's deployment. Build one with
`<Segmented attr="data-<key>" choices value onPick>`: a `role="group"` of
buttons, the chosen one `aria-pressed="true"`, drawn in the soft accent
(`--accent-soft` ground, `--accent` text, `--accent-line` edge), never solid.
One exception: Scrum poker's *Final estimate* is `className="solid"`
(`--solid` ground, `--on-solid` text), as the owner's mockup draws it (#261).
Its buttons never shrink below their content (`min-width:max-content`). The
group is one Tab stop (Radix ToggleGroup, decision 282): Left, Right, Home and
End move inside it, Space or Enter picks. A choice may carry an `id`, a `tip`
and `say`, its accessible name where the label says too little (*3* is read "3,
Some"). The view tabs share the look but are a real tab list (see *Tabs*
below and `Main.tsx`). The zoom of the map and of an item's own map is
`ZoomButtons`: the `.seg` frame around three plain buttons, none ever pressed.

```tsx
<Segmented aria-label="Show" attr="data-ht" value={t} onPick={setT} choices={[{ v: 'changes', label: 'Change log' }, { v: 'versions', label: 'Versions' }]} />
```

### Tabs `.seg.tabs`
A few panels in one place, one shown: the Calendar, *People & teams*. Build a
row with `<Tabs id label tabs value onPick>` (`ui/Tabs.tsx`, Radix Tabs) around
the chosen tab's content. Left, Right, Home and End show the tab they reach.
Its ids are `<id>-tab-<value>` and `<id>-p-<value>`. A choice that changes how
one thing is shown (Chart or Table) is a segmented control, not tabs.

### Plan summary `#tal`
One quiet line under the app bar: the status bar (each part a button that
highlights its tasks), "6 of 22 done · 27%", then at most three problems as
compact chips, blocked, late and at risk (`.chip.alert`: a dot and a bold count
in the problem's colour, plain words), or one all-clear. Everything else is on
demand behind **Details** (`#smd-btn`, a `Pop` `#smd`): every problem at full
count (held up, overdue, link conflicts, blocked links, externals) and the
milestones and externals progress. Every item toggles the same highlight
(`data-focus`, `aria-pressed`), wherever it sits.

### Save state `#save`
A single dot left of History, coloured by state: saved `--ok`, saving
`--doing`, unsaved `--todo`, not saved `--red`, changed elsewhere `--late`.
Its words ("Saved Dec 2 3:07 PM", by whom when loaded) are its tooltip and
`aria-label`; it is focusable and `role="status"`, with the words in a
visually hidden `.vh` span so screen readers hear each change. A click opens
`#savep` (a `Pop`): the state, when and by whom it was saved, the last change in
the change log (fetched as the popover opens) and *Open History*.

The plan title (`.ttl`) is as wide as its text (`field-sizing:content`, up to
half the bar), so *As of* sits right after the name.

### Toolbar `.toolbar`
The plan tools above the view (decision 173, which replaces 16 and 44): one row, never scrolled sideways and never clipped. The view tabs
(`.tabw`) take the room the tools leave; tabs that don't fit move, from the end, into a **More** menu
(`#tab-more-btn`) after the tab list, and the chosen view always stays a tab. The tools (`.tools`) are pinned right
in one order on every view: the map's Rows switch, Filter, View, map zoom (`#zm-grp`), then Add, Undo, Legend and
Full screen (`.zm`), so Undo and the controls after it sit at the same place on every view. A tool that does nothing
on the current view is off with a tooltip saying why (Filter on Releases and Metrics), not
hidden; only the map's own controls (Rows, zoom) leave other views. View is on for every view and holds that view's
options (`ViewMenu.tsx`, decision 296): a view adds no gear, ⋯ or line of buttons of its own for them. It is a menu
of items and checks; where an option picks from a list (Metrics' range and team) the same button opens a small panel
of labelled `Select`s (`.vw-form`). On the Grid, the Grid view's own Filter (`#gvf-btn`, decision 101) takes the
toolbar Filter's place, so Filter is at one spot on every view. A toolbar under
1000px wide (a container query) shows the tools icon-only, their words kept in a `.tbl` span for screen readers and in
each tooltip; on phones only the chosen view tab keeps its name, and the map's zoom moves into the View menu. The tab
row always keeps the chosen tab and More; when that leaves the tools no room, they take a second row, still at the
right.

### Context menu `#cm`
`surfaces/ContextMenus.tsx` (decision 55): the `.menu` shell at the pointer (or
under the focused element). A muted `.cm-hd` line names the target, then its
actions, each led by an icon (the toolbar's or editor's where they have one;
status choices and the Add kinds show their status glyph in `.cm-mk`);
`CtxSub` opens a submenu (`chev-right` on the right), and the current status or
link type carries a check. Delete is a red `trash` submenu holding one red item
that says what goes.

### Menu `.menu`
A popover under its button. The button names it with `aria-haspopup` and
`aria-controls`; `Menu`/`Pop` in `web/src/ui/menus.tsx` (Radix) open, place, focus and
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
Leading icons sit in one fixed column, muted until the item is highlighted;
once any item in a menu has one, the others keep the column empty so labels line up.
The Legend `.lgd` is a `Pop` too. **A new menu is a `Menu` (a list of
actions) or a `Pop` (fields), with its trigger button.**

```tsx
<Menu id="more" label="More" trigger={<IconButton icon="more" className="quiet" id="more-btn" label="More" />}>
  <Item onSelect={duplicate}>Duplicate plan<span className="msub">Opens the copy</span></Item><Sep />
</Menu>
```

### Panel `.panel`
A side panel sliding in from the right: `#dr` (item editor, Plan settings,
Release) and `.panel.aux` (History). Open with the `open`
class. The header is `<PanelHeader title close>` from `ui/controls.tsx`
and stays in view while the panel scrolls. Section headings are `h3` (a count
in a `span`), the footer actions an `.acts` row. Esc or a click outside closes
it, and focus goes back to the row it was opened from. Width is dragged on its
left edge (`.drh`, a Resize edge).

### Settings page `#apd`
App scope (decisions 40, 94): a page at `#settings` in place of the plan, so it
can be linked to; Back, Escape or the header's back button (`#ap-x`) leave it,
and `#settings/<section>` opens it at one section. The sidebar's gear goes to
it and is marked as the page shown. One column of sections (`.setp-col`, up to `--set-wide`) centred together with the section
index (`.setp-idx`, from 1200px), which marks the section in view and the last one at the foot of the page. On/off
settings are switches (`.ck.tgl`) everywhere; a turned-off module's access picker is off too. The column holds sections (`section.apsec[data-apsec]`), ruled off from each
other, each heading (`h3`) with its scope on the right (`.apsec-sc`: This
browser, Everyone on this plan, This server). Inside a section, `.aprow` (from
`<SetRow>` in `ui/controls.tsx`) is a short label column (`--set-lbl`) and its
control; a switch or button sits at the right of its label on phones, a field or
segmented control under it. Longer help sits behind an `Info` button beside the
label (and beside a section's heading), so opening it never moves the rows. A new
preference is one `SetRow` in the section it belongs to, with a label of a few
words; a module's settings show only while the module is on.

### Item editor `#dr`
`surfaces/Editor.tsx` (decision 40). In view: the name, then status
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

### Quick edit `#qe`
`surfaces/QuickEdit.tsx` (decision 53). A plain click on a task, milestone or
external opens a `.menu.qe` popover beside it (map bar or row, Gantt bar, Grid
name), on the side covering least of the highlighted chain (`qePlace.ts`), on
the drawer's own fields: name, then status and owner, start by and due, and
release for a task; reached, owner and due for a milestone; status, expected
date and contact for an external. Its `.panel-hd` carries the kind and ID,
collapse (`i-chev-up`, `i-chev-down` to expand; `.qe.min` is the header
alone), *Open in panel* (`i-panel`) and close, and drags the popover (`grab`
cursor). No links, notes or actions: those stay in the drawer, one click away.

### Timeline task picker `#tlpk`
`surfaces/TimelinePick.tsx` (decision 240). A click on a milestone or external
on the Gantt or the map's timeline opens a `.menu.qe.tlpk` popover under it: the
question as its heading, the item and its count, a search box past 12 tasks,
then `.pick` rows (`CheckRow`) under a `.fh` per feature. A ticked task of an
external has a `Segmented` *Start* / *Finish*. A row that can't change is off and
says why; when none can, a `.hint` under the count says so once. The handle that
starts a drag (`.tlgrip`) is a small accent circle, shown on hover.

### Bulk bar `#bulk`
`surfaces/Bulk.tsx` (decision 54). Floats at the foot of the window while items
are picked: "N selected", then Status, Owner, Release and Dates (menus and
popovers in the shared `.menu` shell), *Link in order*, Delete (asks once more)
and clear. Picked items wear the accent (`.msel`: an outline on bars and
markers, `--accent-soft` behind rows), apart from the open item's `--mark`.

### Resize edge `.sep`
A 12px strip on an edge that drags to resize (panel widths, the Work breakdown
column, the Grid's Name column, steps, the timeline height); one that drags
sideways takes a press 24px wide. `<Resizer>` (`ui/Resizer.tsx`) is a focusable
`role="separator"` with its values; the map draws its own with `sepHandle()`
(`mapLayout.tsx`). A class of its own places it; `.sep` draws the
4px accent line on hover, focus and drag. Arrow keys resize it (Shift for
bigger steps), double-click or Delete resets it.

### Dialog `.ov` + `.dlg`
`.ov` is the backdrop (`.top` puts the box high, as Quick find does), `.dlg`
the box (`.wide`, `.flush` for no padding). Heading `h2`, text `p`, buttons in
a `.btns` row. Build it with `<DialogShell open onClose ovId labelledBy>`
from `ui/Dialog.tsx` (Radix Dialog; `web/ARCHITECTURE.md`), with `useBack()`
for focus return; Tab stays inside the open dialog. Every dialog sets
`dismiss`, what closes it besides Esc and its own buttons:
- `backdrop`: a click or tap on the backdrop. Settings (all sections, People &
  teams among them; like Done, it holds once for unsaved integration edits or
  a New team name not yet added), Send changes. Once a text field in the
  dialog was changed, a backdrop click is refused: Save and Cancel get the
  focus ring and a short shake, and `.dlg-nudge` says "You have unsaved
  changes: Save or Cancel". The dialog finds that out by itself.
- `form` with `dirty`: the same, but `dirty` says whether something changed,
  for a form with more to lose than typed text or one that stays open after
  it saves.
  Add/Change OOO, Add/Change sprint, Save a named version, Holidays (while Add
  day off has a date or a name), Import (while a file is read or the paste box
  has text).
- `any`: any click outside. Quick find and Keyboard shortcuts.
- `none`: only its buttons, not even Esc. The save conflict, which needs an
  answer.

The browser's Back and Forward do what a backdrop click does.

A dialog that opens by itself, over what someone is typing (the save conflict),
takes the focus on its box (`onOpenAutoFocus={focusBox}`), so the next key
presses no button. Undo and Redo change nothing under an open dialog, unless it
is `live` (its edits save as they are made).

Every dialog but `none` and Quick find has a close button (`.dlg-x`) in its top right corner,
drawn by `DialogShell`: it does what Esc does, and comes last in Tab order so
the dialog's own first control takes the focus. A `.flush` dialog lays out its
own header. A dialog's title is `--t-xl`, bold, in `--ink`, the shortcuts list's
and the legend's too.

Only the backdrop itself counts: a click in a menu or date picker opened from a
dialog, or in a dialog stacked over it, never closes the dialog under it; while
such a pop-up is open, a backdrop click closes only the pop-up.

A question before something is deleted or ended is a `<Confirm>` (`ui/Confirm.tsx`):
it opens on Cancel, so Enter changes nothing, sends once, and stays open with
the reason when it fails.

A form that saves takes `useBusy()` and ends in a `<FormFoot>` (`ui/form.tsx`): the
reason it failed, then Cancel and the button that sends it, off while it saves.

### Button rows `.btns` and `.acts`
`.btns`: buttons (and a short `.muted` note) in a wrapping row. `.acts`: the
same, ruled off as a panel's footer.

### Chip `.chip`
A small rounded label. Modifiers: `.rel` a release or team on a map row, `.dir`
Upstream/Downstream/Needed on the selected chain (`.fdn` filled, `.rpre`
dashed), `.lab` a label in its own colour.

A status chip is one anatomy, a 1px border in the state's colour on its soft
ground, with one tone per state:

| Tone | Class | Used for |
|---|---|---|
| Neutral | none | planned, open, off |
| In progress | `.doing` (`--doing`) | a release in progress, an open PI |
| Done | `.ok` (`--ok`) | released, met, on, current |
| Late | `.late` (`--late`) | overdue, late start, partly met |
| At risk | `.late.rk` | at risk, owner out: dashed in light, solid on `--late-soft` in dark |
| Blocked | `.bad` (`--red`) | blocked, missed, an overdue log entry |

Only at risk and forecast states are dashed: `.late.rk`, the map's Needed
chip (`.dir.rpre`, work a release will wait on) and projections in charts. A release status is `.st` plus its status
(`.planned`, `.active`, `.released`) and tone. A RAG chip (`.rag`) is `.bad`,
amber on `--yel-soft`, or `.ok`. The date flag of an item or release is
`<LateFlag od ls rk tips>`, one copy for the map and Releases. `.alert` is a
summary problem: plain text with a small dot and the bold count in the
problem's colour (`--k`; `.a-late`, `.a-risk` with a hollow dot), problems
spaced apart by the `.att` gap; pressed shows a soft tint and underline.

```html
<i class="chip late">Overdue 2d</i> <span class="chip st released ok">Released</span>
```

### Field `.field`
One control system for every text, number, date, URL and search input, select
and textarea, styled by element with zero specificity so JS-built markup needs
no class. `--ctl` tall with `--edge` border, `--r-2` radius and the ground
fill; compact `--ctl-sm` inside a `.panel` and the Grid. Hover darkens the
border, focus draws `--focus`, disabled sits on `--pane`, a `readonly` value
(a fixed address) sits on `--pane` with no border, `:user-invalid` or
`aria-invalid="true"` turns it red. A `Select` draws the sprite's chevron
(`--chev`), checkboxes (`.ck`) and radios are drawn
(accent fill, `--chk` check), a file input's button is a `.btn`.
`.srch` wraps a search input with the search icon. Opt out only with a class of
your own look (`.ttl`, `.qf-q`).

`.field` is the label above its control; a `p.hint` follows, with
`span.ferr` for a problem. `.ckf` is a checkbox field (box, label, hint under
it). `.two` puts two fields side by side.

A value a field can't hold is refused, never changed or cut to fit: what was
stored stays, the control gets `aria-invalid="true"`, and `<FieldErr id msg>`
(`ui/fields.tsx`, `.fmsg.ferr` under the field, `role="alert"`, pointed at by
the control's `aria-describedby`) says what the field takes. A Grid cell has
no room under it, so it keeps its editor open on the marked text and says why
in a toast.

```html
<label class="field">Owner<input placeholder="Unassigned"></label><p class="hint">Who does the work.</p>
```

Text helpers: `.muted` secondary text, `.hint` a field's help line, `.empty`
an empty state ("No tasks yet. …"), `.dsay` a sentence in a panel. A plain
stacked list is `ul.stack`, or `ul.cards` with more room between its rows.

### Select `.sel`
`<Select value options onChange>` from `ui/fields.tsx`, on
`@radix-ui/react-select`: a button drawn as a field (its `value` attribute is
the choice, its id and `data-*` are the ones a native select had) that opens a
listbox in a `.menu.sel-m`, portalled into `<body>`, at least the button's
width. The chosen option carries the `--chk` tick; the highlighted one the
menu's `--hover`. Keyboard: Space, Enter or arrows open it, arrows move,
typing jumps to a match, Enter picks, Esc closes. Wrap it in a `.field` label
(or point a `<label htmlFor>` at its id) to name it. Options are `{ v, l }`;
`''` is a valid value (*No release*). On touch screens options are `--ctl`
tall. `defaultValue` makes it uncontrolled (integration cards read it back by
`data-ik`).

```tsx
<label className="field">Release<Select id="f-rel" value={it.rel} onChange={setRel} options={[{ v: '', l: 'No release' }, ...relOpts(S)]} /></label>
```

### Checkbox `.ck`
`<Checkbox checked onChange>` on `@radix-ui/react-checkbox`: a `button` with
`role="checkbox"` and `aria-checked`, drawn as the field checkbox (`--edge`
border, `--solid` fill and `--on-solid` check when on). `role="switch"` with
class `.tgl` makes a switch, the one on/off control in Settings and integrations; off, its track and knob are `--mute` for 3:1 contrast. `checked="indeterminate"` draws a
partly ticked group (`--dash` on the `--solid` fill, `aria-checked="mixed"`);
a click on it ticks. Use it through `CheckRow` unless it stands alone.

### Number field `.numf`
`<NumberField value min max step onInput onCommit>`: a text input with
`inputMode="numeric"` between − and + buttons as tall as the field
(`--ctl-sm` in a panel, `--ctl` on touch screens). ArrowUp and ArrowDown step
it; a value outside min..max is clamped when it commits (blur or Enter) or
loses focus, and a button is off at its limit. With `check` (the field's rule,
from `numIn` in `model/numText.ts`) nothing is clamped: a value the rule
refuses stays as typed and is refused as above, under the field or, with
`onRefuse`, in a toast (a table cell). `err` shows a message the caller found
on Save the same way. `onInput` gets each keystroke
(for `soft()` edits), `onCommit` the settled value; `onFocus` also runs when a
button takes focus, so a stepped edit has its Undo snapshot.

### Date field `.datef`
`<DateField value onChange onCommit>` from `ui/DateField.tsx`: a text input
showing the date with its year (`Nov 21, 2026`), or *No date*, with a clear button (when it has a date) and a calendar
button inside its right edge (`--ctl-xs`, `--ctl-sm` on touch screens). It
takes a date typed the ways Import reads one (`2026-12-24`, `12/24/2026`,
`24 Dec 2026`, `Dec 24, 2026`), and its value stays `YYYY-MM-DD`; while typing
only a whole date typed to its end counts (an ISO one with a two-digit day). Text that isn't a date, a day that doesn't exist
(Feb 31, month 13) or one outside `min`/`max` is refused as above when the
field commits: the typed text stays, marked, with a `FieldErr` ("Not a date.
Type one such as …", "There's no February 31, 2027: February 2027 has 28
days.", or `outside` for an order rule). A `required` field has no clear button
and refuses being left empty. While marked it is invalid to its `<form>`, so
the form doesn't submit and focus goes to the field: put it in a `<form>` with
the button that uses its value, as a submit button. Without a year (`Dec 24`, `12/24`) it's the next
time that day comes. Pass `label` so the field's own `<label for>` names the
input alone, not its buttons.
The calendar (`.menu.dcal`, on `@radix-ui/react-popover`) follows the WAI-ARIA
date picker dialog: a `role="grid"` month with weeks starting Monday (as the
Gantt's weeks), one focusable day moved by the arrows, PageUp/PageDown (Shift
for a year) and Home/End, Enter or a click to pick, Esc to close. Today has
the `--accent-line` ring and `aria-current="date"`, the date the `--solid`
fill, days outside `min`/`max` are off. Day cells are `--ctl-sm`, `--ctl` on
touch screens.

### Count badge `.cnt`
`<Count n tone? label? id?>` from `ui/controls.tsx`: a small tag after the words
it counts, in place of a count in brackets ("Filter (2)", "Removed (3)", "Team (4)").
Used on toolbar buttons (Filter, Removed), segmented choices (People's This team,
No team, All), menu items (Remove estimated stories), headings (the Status report's
sections, Linked items, Team totals) and the plan's tabs (Decision log, Risks & issues).
`--accent-soft` with `--accent` text at `--t-xs` bold, `--cnt-h` tall, tabular
figures; in the sidebar `--brand` with `--railstrong`. `tone="late"` fills it in
`--late` for a count of problems (the Calendar's capacity flags). It sits
`--s2` after its words; a flex parent with its own gap can zero that. `label`
gives screen readers what the number counts when the words beside it don't
("3 open"). Show it only when the count matters: a toolbar or sidebar count
only above zero, a heading's count always. Never write a count as `(n)`.

```tsx
<button className="btn quiet"><Ico n="filter" /><span className="tbl">Filter</span>{n ? <Count n={n} /> : null}</button>
```

### Info button `.infob` + `.infop`
`<Info label id? className? side?>{explanation}</Info>` from `ui/Info.tsx`: a
small quiet (i) button whose explanation opens in a popover anchored to it
(Radix Popover, `.menu.infop`), never as text that opens into the layout. It
opens on hover after the tooltips' 400ms and closes when the pointer leaves
both; a click, tap, Enter or Space opens it and pins it until another click,
Esc or a click outside. Focus stays on the button. `label` is its accessible name
and the popover's ("About sizes and zoom"); `id` names the popover (the button
gets `${id}-btn`). Wrap plain text in `p.infot` (`--t-sm`, `--ink`); a key of
terms can be a `dl.cal-info-t`. Use it for help a reader wants now and then:
Settings rows and sections (`SetRow`'s `help`), a table's column key. A short
hint on a control is a `Tip`; text everyone must see stays on the page.

```tsx
<Info id="plan-key" label="What the capacity numbers mean"><p className="infot">Planned: SP the PM plans…</p></Info>
```

### Tooltip `.tip`
`<Tip tip>` from `ui/Tip.tsx`, on `@radix-ui/react-tooltip`, wraps one element
and shows its hint on hover (after 400ms; moving to a neighbour shows the next
at once) and when Tab moves focus to it (not when focus returns to a menu's button or a script moves it), above it, in `--ink` on `--bg` at `--t-xs`,
over dialogs (`--z-tip`). The tip describes; an icon-only control keeps its
name in `aria-label` (`IconButton`'s `label`, which is also its tip unless
`tip` says more), and map bars, markers and progress bars carry the same text
as `aria-label`. A tip that explains why a button is off uses `wrap`, since a
disabled button gets no hover. Menu items (`Item`, `Check`) and `Segmented`
choices take `tip`. A name cut off with … shows in full: `data-tip` with
`data-tipcut` shows the hint only while the text is cut, and a focused button or
link shows that of the cut part inside it. `data-tipcut="child"` measures the first child instead; a `Select` does this by itself. The drawn views (map bars, markers and handles, Gantt
bars, Grid and release rows) have hundreds of hinted elements, so they carry
`data-tip` instead and share the one tooltip of `<TipLayer>` (mounted once in
`App`), which follows the pointer or keyboard focus to them with the same
look and timing, and shows nothing while a drag is under way. Esc hides an open tip and still reaches the dialog, menu or
shortcut it was meant for. A screen reader gets every text tip, `Tip` or `data-tip`, as the element's
description (`aria-description`, kept by `TipLayer`; with `wrap`, on the button inside),
less what its name already says. Touch screens show no tooltips: anything a tip says must
be optional or also said elsewhere. The page uses no `title` attribute, with
two exceptions where a tooltip can't attach: the `<title>` inside the map's SVG
dependency lines and their drag handles, and the link handles and line tags the
map's drag layer builds outside React (`mapDrag.ts`, `mapLayout.tsx`). Lint
stops a `title` on any HTML element in JSX, and an SVG `<title>` outside
`mapLayout.tsx`. A chart's shapes carry `data-tip` too; a long line adds
`data-tipat`, which shows the tip where the pointer met it. The roadmap's
downloaded SVG writes its tips as `<title>`s (`state/plainSvg.ts`), as no
tooltip of ours goes with the file.

### Colour picker `.swp`
`<SwatchPicker value onPick onHex onFocus>` in the feature editor: a `.btn`
showing the colour opens a popover (`Pop`) of `PAL` swatches (`.sw2`, the
current one ringed), *No color*, and a hex field for any other colour.
Swatches save at once; a full `#rrggbb` typed is taken as it's typed.

### Callout `.info`
A state summary box, one shape (`--r-2`, no stripe) on a tinted ground:
neutral on `--pane`, `.blocked` and `.warn` on `--red-soft`, `.ready` on
`--yel-soft`. Safety yellow at full strength stays on the map's ready glyphs
and the critical path.

### Item list `.ilist` / `.irow`
Rows naming linked items, from `ItemChip` in `surfaces/edparts.tsx`: a status
glyph (milestones and externals always, every kind with
`all`), a `.lnk` name that opens the item, then a link tag for link `l` or a
count in `meta`.

### Log layout `.log` (`logs.css`, #355)
The Decision log and Risks & issues share one layout, built from
`surfaces/logparts.tsx` so they can't drift apart; a new log uses it too.
`LogPage`: the app bar with the title (`.log-h`), a `Count`, Quick find and the
primary *New …*; the list column (`.log-list`, `--log-list` wide, on
`--chrome`) with search, the log's own `Select` filters and *Show archived*;
the panel (`.log-pane`) beside it. Under 900px the panel replaces the list,
with Back: an entry opens with its top in sight, and Back returns to the list where it was left, on that row. In a
wide window under 700px tall the panel stays beside the list as the page scrolls. `LogList` rows are `.log-row` cards with the tone on the left edge
(`data-tone`: a status or RAID type) and chips under the title.
`LogDetails`: Back, the archived note, *Archive* and an `Arm` Delete (its toast
has Undo), then `LogSection`s (a bold heading over a hairline) in two columns
when the panel is 720px or wider (a container query), else one. Fields carry a
`p.hint`; status and type are `.seg.log-seg`, the pressed choice in its colour.
`LogEmpty`, while the log has no entry: an icon in an accent disc, one sentence
and the primary *New …*, centered both ways like Scrum poker's empty lobby.
Colour: Decided `--ok`, Superseded and Closed `--mute`, RAID types
`--raid-risk` amber, `--raid-issue` plum, `--raid-asm` teal, `--raid-dep`
blue (each with `-ink` for text, step 12 in light where step 11 is under 4.5:1, and
`-soft`), overdue `.chip.late.bad`. A status chip is `.chip.log-st`.

### Board `.kanv` (`lists.css`, #374)
The Board view: a bar (`.kn-bar`: the sprint `Select` and the task count; swimlanes
and columns are in the toolbar's View), then one grid of four equal columns, at least
`--kn-col-w` wide, that scrolls sideways past what fits, snapping to a column.
Column heads (`.kn-ch`, on `--chrome`) carry the status glyph, the name, a
`Count` (`late` past the WIP limit, with `/ n` beside it) and a quiet ⋯
`IconButton` whose popover holds the WIP `NumberField`. Each swimlane is a muted
bold heading with its `Count`, over a row of cells (`.kn-cell`, `--kn-cell`, a
step off the page in both themes). A card (`.kn-card`) is a button on
`--raised` with `--e1`, its feature's colour as a `--kn-stripe` left edge:
the ID or key and an SP chip, the name, then the owner and flags (late chips as
`LateFlag` draws them; a link mark, `--mute` for waiting and `--red` for held
up; a red alert for a blocked reason). Card hints use `data-tip`, not `Tip`,
since a board may hold thousands. Dragging lifts the card (`.lift`,
`--z-lift`, `--e2`) and the cell it would land in takes `--accent-soft` with an
`--accent-line` border, as a retro column does. Under 900px each cell names its
column above its cards.

### Item page `.itp` (`item.css`, #754)
An item as a full page, up to `.content`'s width: a breadcrumb (`.itp-crumb`),
the name as the page's heading (`.itp-h`, a field that looks like text until
hovered or focused), one row of buttons (`.itp-btns`: what changes the item on
the left, where to see it, `.quiet`, on the right) and the panel's `.info` box.
Its map (`.board.itm`) is the map's drawing in a box that scrolls sideways; a
marker has its name beside it (`.xd.named`), and the link pointed at is `.lit` on
its line and its row.
Below, two columns: sections (`.itp-sec`, an `h3` whose button folds it, a
summary in `--mute` beside it, a `--line` rule between two) and three cards
(`.itp-card`: People, Dates, Planning). Fields sit two to a row. Under 900px it is
one column, with the cards after Details; under 600px one field to a row.

### Backlog `.bkv` (`lists.css`, #377, #742)
The Backlog view: a toolbar (the quick-add field, the task and SP count, More),
then a framed section per sprint (`.bk-sec`). Its header (`.bk-sh`, on `--pane`)
has two lines on the left: the fold button and name, a *Current* chip and the
count; then the dates, goal and owner avatars (`.bk-avs`). On the right are three
pills (`.bk-pill`, to do, in progress and done SP, in the status colours), the SP
against the team's available SP (`.bk-cap`, `--late` and bold when over) and the ⋯
menu. Rows (`.bk-row`) are two lines with hairlines between: the grip, checkbox
and status shape on the first line, the ID and name as a button, then the release
and feature chips, the owner's avatar and the points pill; under them the Status
and Sprint pickers (`.bk-pk`, quiet until hovered) and the target end. A done
row's name is struck through. The foot (`.bk-ft`) has *Create task* and the sums.
Quick filters (`.bk-qf`, #744) are `button.chip.bk-qc` with `aria-pressed`; a
pressed one takes the accent, as the toolbar's pressed buttons do.
In a list narrower than 720px (a container query) the row wraps: the whole name
first, then the pickers, then the chips. The item editor docks beside the list
(`.bk-split`: `.bk-col` and `.bk-dock`, #743): the drawer's own `.panel` with
`.docked`, framed like a section and kept under the toolbar while the list
scrolls. Its width is `--bkw` (`planner.bkw`), from 400px to half the window.

### Text with links `LinkTextArea` / `.lt` (#353)
`LinkTextArea` and `LinkText` in `surfaces/LinkText.tsx`. Typing `#` or `[[` at
the start of a word opens the picker (`.menu.lt-pop`, a Radix popover) just
under the caret, found with a hidden mirror of the textarea: a `listbox` of
`.lt-o` options, the key or outline number (`.lt-cd`), or the type for a
decision or RAID entry (`.lt-ty`), in `--mute` before the name; the active one
takes `--accent-soft` and `--sel-bar` like Quick find's. The textarea is the
`combobox`, with `aria-activedescendant` on the active option. ↑/↓ move, Enter
or Tab insert `[[item:<id>]]`, Esc, a space or backspacing past the trigger
close it; Enter after a bare `#` stays a new line unless the list was moved through, and keys inside an IME composition are left alone. Away from the field, text with links shows as `.lt-view` (its chips are the Tab stops after the field; inside a `<label>` the textarea takes an `aria-label`), drawn as
the textarea is, each link a `.chip.lt-chip` button that opens what it names,
or a muted chip on `--pane` naming what is gone (*item gone*); a click on its text goes back to typing.

### Check row `.fo` / `.pk`
A checkbox whose whole row is its label, from `<CheckRow cls inner>` in
`ui/controls.tsx`: the Filter menu (`.fo`), Settings and integration options
(`.ckf`), the editor's link picker behind *Add link* and *Hide the rest*
(`.pk`). A selected list row (Releases, Quick find, the rail's plans) is marked
the same way everywhere: `--accent-soft` ground (the rail keeps its own) and
the `--sel-bar` accent bar.

### Disclosure `.more`
A collapsed section (`details.more > summary`): the editor's sections
(`edBox`) and *Change history*; `.impp` is the import dialog's paste box. The summary
starts with `icn('chev-right','cv')`, turned down while open; the browser's
marker is hidden. In the editor's sections the title is a `.edl` span that never
wraps; only the muted summary after it is cut short.

### Import preview `.imtb` / `.imv` (#186)
`surfaces/ImportPick.tsx`: a toolbar (`.imtb`: `.srch`, the file's types as a
`Select`, *Hide done* and *Only new* as `.btn` toggles with `aria-pressed`,
*Select all*/*none*), then the file's rows as a `.gt` table in its own scroll
box (`.imv`, at most `--imp-h` tall, head sticky), one row per item in plan
order. A row is a standalone `Checkbox` (dash when partly ticked), a `.gcar`
button to fold a group, the name indented `--imp-ind` per level, and the type
as the Quick find marks (status glyph or sprite icon). A ticked row waiting on
an unticked one gets an `.imw` line under it in `--late` with *Also select it*.
A task or feature row's *Goes under* cell (`.imun`) is a `Select` of the
parents it may have; a row that can't be placed shows *Pick a feature* there
and a disabled box. While the rows are listed the dialog is `--imp-w` wide, so
its columns fit; past that (long cells, a narrower window) the table scrolls and
*Result* stays at its right edge (not under 900px).

### Integration card `.icard` / lock bar `.ilock`
*Settings* > *Integrations* (`surfaces/Integrations.tsx`, decision 41). The admin lock is one
`.ilock` bar: a state chip, one muted line, then the token field and Unlock
(one `.ilock-f` group that wraps as a unit), or
Lock. Each tracker is an `.icard`, ruled off above rather than boxed, whose head row is its name, state chip (Off,
Not saved yet, No token yet, Nothing allowed yet, Read only, Can write) and a switch (`input.tgl` with
`role="switch"`). Off, the card is only that row. On, its fields sit two to a
row in `.icard-f`, each cell a field and at most one short hint; `.ifw` spans
both columns, and phones get one column. The section is
`section[data-apsec="int"]`. Modules (#181, `surfaces/Modules.tsx`) are their
own section above it, behind a sign-in: one `.aprow` per module, ruled off from
the next (name, info toggle, then who can use it as a `--w-field-sm` `Select`
in one column, then the switch), then its options as indented rows under it
while it is on; a module locked off by the server keeps its switch disabled
and says so on a line under it.

### KPI tiles `.kpis` / `.kpi`
A number and what it counts (`.bad` turns it red). On the release page
(`.relp-k`) phones lay them out two to a row, the number above its label; the
page's actions (`.relp-a`) get their own row there, Edit release first.

### Scrum poker round `.pk-round` (`poker.css`, #157, #795)
One column, top to bottom: the story (`.pk-cur`); your deck (`.pk-deck` of `.pk-card`, large and centred) or, after the
reveal, the results (`.pk-tiles`: most picked and spread, the bar chart, the final estimate); then the people (`.pk-ppl`):
the round's bar (`.pk-status`: how many voted, the clock, Reveal cards or who reveals, Skip, and Vote again once
revealed) over a table (`.pk-table`) of one row a person, the name left and the card (`.pk-face`) at the row's end under
*Story points*. A card is dashed while thinking, striped face down once voted, and face up after the reveal, when the
rows go by card from the lowest. The owner chose this list over cards laid out round a table (#795); keep it.

The story's description (`.pk-desc`) is drawn like an item's Notes (`MdText`). A story from a plan has *Task details*
(`#pk-task`) beside its title, before and after the reveal: it opens the task's editor panel (`#dr`) on the poker page,
and the panel follows the round from story to story. On a wide screen `.pk-body` ends at the panel's edge, as the map's
board does, so cards can still be picked; up to 1440px the story list (`.pk-stories`) steps aside for it; under 900px
the panel covers the round. A click on the poker page doesn't close the panel (#809).

The last three seconds before a timed reveal, a 3 · 2 · 1 countdown's (`#pk-count`, on the bar for everyone, or the T key, #843) or a vote
timer's, are drawn large for everyone: `.pk-count`, a solid disc (`--pk-count`) with the figure (`--pk-count-t`) over
the middle of the page, clicked through so a card can still be picked. The bar's clock (`.pk-elapsed`) shows only with
the session's *Show how long the round has run* option on; the owner has no use for a clock (#819).

Under the people sits the legend of poker's keys (`.pk-keys`, #837): the *Poker* group of the shortcut sheet drawn with
the sheet's own key caps (`KeyCaps`), so the two can't disagree, as one quiet row that wraps. R shows only for someone
who may reveal; the legend is not drawn with single-key shortcuts off, nor on a touch screen.

### Meeting chat `.chat` (`chat.css`, #863)
`<ChatButton module room>` goes in the meeting's bar and `<ChatPanel>` last in its page. The panel is a `.panel.open`
under the bar on the right (`--chat-w`), flat against the page, which ends at its edge; under 900px it is a sheet over
the meeting. Up to 1280px a poker round's story list steps aside for it. One panel on the right at a time: a task's
panel (`#dr`) closes it, and the other way round. In the log (`.chat-log`, role `log`) several messages in a row from
one person share one name line (`.chat-by`); a message's buttons (`.chat-acts`) show on its corner while it is pointed
at or focused, and the arrow keys move between messages. They are the six quick reactions, the whole picker and Delete.
Reactions sit under the message as `.chat-r` chips, yours marked as a pressed button is. A message of one to three
emoji is `.chat-t.big`.

**Emoji picker** (`EmojiPicker.tsx`, `.menu.emo`): a search over eight columns of emoji in groups (`.emo-h`, `.emo-g`),
the ones picked last first, and the name of the one you are on below (`.emo-n`). Focus stays in the search; the arrows
move, Enter picks, Escape closes. The `:name` suggestions are a `.menu.chat-sug` over the box. Emoji are text people
type, in `--font-emoji`; the app's own buttons keep to the sprite's icons.

### Calendar month `.om` (`calendar.css`, #191)

Weeks as rows, Sunday first (Monday with the Calendar's week-start option, decision 174), in `.om-cal`; each `.om-week` is a 7-column grid whose day boxes (`.om-day`, `.out` for
the months either side, `.wk`, `.hol` hatched with the name, `.tdy` with a filled day number) fill every row, and
whose bars (`.om-bar`, `--who` from `whoColor`) sit in lanes of `--om-bar` on top: `.cl`/`.cr` square the ends that
continue on another week, `.fl` stripes a floating holiday. A day with more than three lanes gets `.om-more`. The
people panel `.om-side` sits right, and under 900px becomes a row of chips above the grid, hidden until the toolbar's filter button (`#cal-filt`) opens it; under 600px bars show the
first name only.

### Calendar toolbar `.cal-bar` (`calendar.css`, #249)

Every Calendar tab has one toolbar: previous, the period, next and Today, the view pickers (`.seg`), then the one
main action (`.btn.pri`: Add time off, Add sprint) and the More menu (`#cal-more`, a `Menu` behind a quiet icon
button). Everything used less often lives in More: Edit sprints, Holidays, Subscribe and Show weekends; PTO settings
and Download CSV; Edit sprint and Repeat sprints with the cadence as a second line (`.mi-sub`). Explanations are
in an `Info` button (the capacity key, the Time off columns) or dialog
text; the type legend is one short line; what has to stay on the page (the November
Holiday reminder, December's payout, a capacity change, empty states) is a `.cal-note`: one muted line with an icon,
no box (December's payout keeps an accent left edge, `.cal-note.accent`). A member's Time off has only Download CSV, so it is a direct icon button, not a menu of one. Summaries (`.plan-sum`, `.to-cards`) are plain figures with a small label, not cards. Under 600px the main
action drops its label to an icon, the pickers and the period's details wrap to their own rows.

### Calendar grid `.ooo-g` (`calendar.css`)
A month as a table: names down the left (`.ooo-who`, sticky, `--cal-who`
wide), one column per day (`--cal-day` at least) that scrolls sideways under
the names when the window is narrow. Weekends are `--cal-wk`, holidays
`--cal-hol`, hatched so they differ from weekends by more than hue, with the
date in `--cal-holink`; both take a step more in dark. Today's date is a solid
accent tag and a column ruled in `--cal-tdy`. An OOO block (`.ooo-b`) is the soft accent box spanning its
days (`.ro` when you can't change it); a drag in progress tints its days
`--accent-soft`. A holiday's cells carry `data-tip`, so its name shows on hover
in every row. The sidebar's Calendar button is a `.rli` (`.rail-cal`) on its
own line above the account button. The Holidays dialog (`.hol-dlg`) lists the
year in `.pt-list` rows with a switch each for admins; a holiday turned off is
struck through (`.hol-row.off`). The Capacity tab (`.cap`) picks one sprint
with a Select between previous and next buttons; its table (`.cap-t`) keeps
the names sticky like the OOO grid, numbers right-aligned in `--cap-num`
columns, SP as `NumberField`s (step 0.5) for PMs and plain numbers for
everyone else, and the team total in the foot. A flagged row (`.cap-open`)
is tinted `--late-soft` with a `--late` rule and says "10 SP planned, 7
available (3 days OOO)" with Accept, Edit and Keep anyway; a kept one
(`.cap-ack`) is untinted with muted text. The sprint line under the title
gives planned, available and the flagged count in `--late`. A PM's Calendar
button carries a `Count` badge (`tone="late"`) with the count, and the OOO tab shows the
change to capacity in a `.cal-note` line with a `--late` icon. Velocity
(`.vel`) sits under the table, as wide as its panel: a plain SVG bar chart,
three bars a sprint in `--vel-planned`, `--vel-avail` and `--vel-done` (step 9,
Grass 10 in light, so each bar is 3:1 on the page), grid
lines in `--line` and labels in `--mute` at `--t-xs`, a key below, and a Chart/Table
switch (`.seg`, `aria-pressed`). The chart is drawn at its box's width, so on a
phone its text stays the same size and only every second (or third) sprint is
named. Below 600px the Capacity and velocity tables, like Time off's, stack each
row into labelled figures (`.cal-stack`). The per-person table marks completed
below planned in `--late`.

### Icons `.ico`
One inline SVG sprite at the top of `<body>`: `web/src/sprite.svg`, put in place of `index.html`'s `<!--sprite-->` by `web/scripts/build.ts` (`<symbol id="i-NAME">`,
paths adapted from Lucide, ISC). One style: 24-unit grid, `currentColor` stroke,
no fill, round caps; `.ico` sets 1em square and `stroke-width:var(--ico-w,1.75)`.
Draw one with `<Ico n="name" c="extraClass" />` from `web/src/ui/Icon.tsx`; it is `aria-hidden`, so the
control carries the label. Sizes: `--ico-sm` 14px (carets, inline), `--ico-md`
16px (buttons, menu items), `--ico-lg` 20px (`.btn.icon`). Names: plus, minus,
upload, download, log-in, log-out, search, archive, history, settings, more, user, users, filter, undo,
view, zoom-in, zoom-out, info, maximize, minimize, x, check, chev-down, chev-up, chev-left, chev-right,
grip, map, grid, gantt, signpost, flag, calendar, link, copy, sun, moon, monitor, server,
alert, menu, panel, tree, rank, lock, unlock, trash, pencil, rename, folder-open, status, unfold,
fold, clock, unlink, reset, swap, arrow-up, arrow-down, cards, list-checks, coffee, help, eye,
skip, external, scale, message, chat, send, smile. Add a new one as a
`<symbol>` in the same style. Icons replace text stand-ins (×, ▾, ✓, ←); status
glyphs below are data marks, not icons.

### Status glyphs
One family, the same state classes everywhere: `.dot` task, `.dia` milestone,
`.xq` external item (inline); on the map `.b` bars, `.mk` diamonds, `.xk`
squares, `.rmk` release triangles. State modifiers: `ready doing done waiting
blocked chain lchain`, `reached`, `committed atrisk delivered`. The link tag
`.tp` (`.FS .SS .FF .SF`, `.bk`) letters a link in its colour.

### Toast `.toast`
A short message at the bottom (`toast(text)`, or `toast(text, { label, run })` with one button), on Radix Toast
(`ui/Toasts.tsx`, decision 283). It leaves after 4.2 seconds, 8 with a button. Time stands still for all of them
while the pointer or the focus is on one. Each has a close button; a swipe to the right closes it too.

- **At most three show.** A plain message takes the place of the plain one before it. One with a button stays until
  its time is up or someone closes it: when three are up, the next message waits for a place.
- **An error (`toast.err(text)`) gives way only to another error**, and never before it has shown.
- **A message closed by a click keeps its place, empty, until the pointer leaves it** (half a second on a touch screen or
  when it is the only one), so a second click never lands on the next Undo.
- **They sit above whatever bar is at the foot of the window** (the bulk bar, *Find on map*, the side panel's buttons,
  the chat's box). A new bar there takes `ref={footBar}` (`ui/foot.ts`).
- **Those with a button sit lowest, the oldest at the very bottom**, so a new message never moves the button someone
  is reaching for.
- **An Undo takes back its own change only.** By the time it is pressed others may have followed, so `run` puts back
  what it changed, not the whole as it was, and says so when that can't be done any more.
  When it refuses, it names what stays (`undoThis(what)` for a plan edit, which adds that Ctrl+Z still works).
  Deletions in one list go through `trail()` (`model/trail.ts`): undone in any order, each goes back beside its
  neighbours, and a link between two of them comes back with the last.
- **Keyboard:** F8 goes to the newest message, from inside a dialog too, and closing it goes back. Esc closes a message
  only while it has the focus; otherwise Esc is the page's.

While saving fails, a lasting one (`.savealert`, role `alert`) sits at
the top instead, over the side panels that cover the save dot, until a save gets through (#618).

### What's new `#news`, `.news-card` (`news.css`, #988)
The page is a narrow `ToolPage` of `Card`s, newest first; an unread one carries a `.chip.news-new` in the soft accent.
The corner card is a compact `Card` on `--raised` with one filled button and *Later*. It sits under every panel, menu
and dialog, never comes back between one cell typed in and the next (`newsQuiet.ts`), and the page's end scrolls clear
of it (`--news-h`). An entry's pictures (`.news-pic`) are stills in the page's theme; one that moves has a *Play* button
in its corner and plays once. A still shows the thing being done, from whole rows to whole rows, with no word cut at
its top or left. The sidebar's button has a dot, not a number, while an update is unread. An entry's title says what
you can now do, its sentence how; a change that explains itself gets none.

### Tour `#tour`, `.tour-ring` (`news.css`, #990)
A popover beside a 2px accent ring round the real control, at most `--news-w` wide: a title, a sentence or two, *Back*
and *Next*. The page isn't dimmed or locked. Never point at something that isn't a control the reader uses next.

## Writing

Write for a project manager: plain, friendly and short.

- One idea per hint, in full sentences. No telegraphic fragments joined by
  colons or semicolons ("Not here: drop it…" becomes "Can't drop here. Drop
  it…").
- Say what happens and where, not who owns it. No cute or possessive phrasing
  ("Yours, in this browser").
- Use the words the page uses. Name a control or place exactly as it reads
  (More > Plan settings), and call one action one thing everywhere (Duplicate,
  not copy; map, not board; external item, not external).
- Spell out jargon a PM wouldn't use: "finish to start", not "FS"; "moved by
  hand", not "adjusted"; "check", not "tick".
- Ids, classes and `data-*` attributes never change for wording.

| Before | After |
|---|---|
| Yours, in this browser. Plan settings are in More. | These settings are saved in this browser only. For settings that apply to the whole plan, use More > Plan settings. |
| Tick to link, untick to remove. New links start as FS. | Check an item to link it; uncheck it to remove the link. New links start as finish to start. |
| Click again: tasks keep their place | Click again to delete. Its tasks stay where they are |
| Line position: adjusted | Line moved by hand |
| Off: Sync now only | Off (only when you click Sync now) |

- Sentence case for buttons and headings ("Save version", not "Save Version").
- Empty states say what is missing and how to fill it: "No tasks yet. Assign a
  feature or task to this release from its editor."
- A button that opens a menu ends with `<Ico n="chev-down" c="cv" />`; buttons that
  open a dialog or panel (Settings, History) don't.
