# Using Relyk Chains

More about versions, importing and exporting, and moving plans to and from
Jira. The [README](../README.md) has the short tour.

## What it keeps

- **Plans**: listed in the left sidebar. New, duplicate, archive and restore.
  *Search* above them finds any plan by name, archived ones too.
  The button beside *Plans* lists the archived ones, each with *Restore* and
  a bin that deletes the plan for good, after asking. Behind a sign-in, only
  the plan's owner, its team's PM and admins see the bin. An archived plan can
  still be opened and edited; it is marked *Archived* at the top.
  The name at the top of the page is trimmed of spaces when you leave it and
  takes up to 200 characters; typing past that is refused with a message.
  The first time you open the app with no plans, you get a small *starter
  plan*: each task is a short lesson (*Mark me done*, *Give me an end date*,
  *Make me wait for a task*) with what to try in its Notes, which you reach
  from a task's panel button. Behind a sign-in it is yours alone until you
  share it under *More > Access…*, and you get it once. After that, while you
  have no plan, the page says *You have no plans yet*, with *New plan* and
  *Import*; a plan that someone shares with you opens by itself within a few
  seconds. *Settings > Plans and storage* makes another starter plan, or the
  bigger sample plan that uses every feature, whenever you want one.
- **Every page has an address**: the address bar names the plan and the tab you are on, with the release, decision,
  risk or saved report that is open, and Portfolio, What's new and each Team page have an address too. So the
  browser's Back and Forward go through the pages you looked at instead of leaving the app, a reload shows the page
  you were on, and you can bookmark a page or paste its address to a colleague. Whoever opens it needs access to
  the plan. Back and Forward save what you are typing, as clicking elsewhere does; a form you have changed stays
  open until you save or cancel it. An address for a plan that was deleted or isn't shared with you, or for a page that is turned off, says
  so and shows the nearest page. A poker session and a retro board keep their invite links as their address.
- **Filter and View**: on every tab of a plan, *Filter* and *View* sit at the same place at the top right. *Filter*
  narrows what shows; on the Grid it is the Grid view's own filter, saved with the view. *View* holds the options of
  the tab you are on: lines and rows on the map, the scale and swimlanes on the Gantt, swimlanes and columns on the
  Board, the sections on the Backlog, the slices on the Story map, the range and team on Metrics. Where there is
  nothing to filter (Releases, Metrics and the plan's Decision log, Risks & issues, Status report and roadmap),
  *Filter* is greyed out and its tooltip says why.
- **When the server can't be reached**: plans live on the server, so a page that can't reach it when it opens shows
  *Cannot reach the server* with *Try again* instead of a plan, tries again every few seconds by itself, and opens
  your plan once the server answers. While saving fails the app bar shows *Not saved* and the account menu says
  *Cannot reach the server*; the page keeps your edits and saves them once the server is back.
  A team page that can't load (Standup, Health check, Objectives and the others) says why, with *Try again*.
- **Access** (behind a sign-in): *More > Access…* restricts a plan to the
  people and teams you list, each able to view, edit or manage it. Someone who
  can only view it sees a *View only* badge: nothing can be added, edited or
  dragged, and nothing they do is saved. The buttons, handles and search
  actions for that aren't shown; *Download* and *Compare* in History are. Plans you can't open don't show in
  your list or in search. A copy (*More > Duplicate plan*) of a restricted plan
  is restricted to the same people, with the same field locks; whoever copies
  it owns the copy, and the original's owner can manage it too. Without a
  sign-in, every plan is open to everyone.
- **Owner** (behind a sign-in): whoever made a plan owns it and can always
  manage it. The same dialog shows the owner; the owner or an admin can
  *Transfer…* it to someone else. The old owner keeps only what their role or a
  grant gives them, so on a restricted plan they may lose access. Someone who
  loses access to the plan they have open (or whose open plan is deleted) is
  moved to another plan at the page's next check, with a message saying why
  (to *You have no plans yet* when it was their last);
  with unsaved changes the plan stays on screen so they can export them.
- **Who else is here** (behind a sign-in): the initials of anyone else who
  has the plan open show at the top, next to Search; hover for their names.
  They update with the page's regular check, every 10 seconds or so, and someone
  drops off about half a minute after closing it.
- **Field locks** (a restricted plan): under *Only managers can change* in
  *Access…*, a manager ticks field groups (planned dates, status, owner,
  release, estimates, PI and sprint, dependencies, or adding, removing and
  moving items). People who can edit still change everything else; an edit to
  a locked field is refused with a message, in the page and by the server. A page
  already open picks up a new lock at its regular check; a change made just
  before that is put back when it can't be saved, with any later change that
  builds on it, and the rest is kept.
  The locks are on items: a release's own name, date and status stay open to
  everyone who can edit.
- **Versions**: every save. One person's autosaves within two minutes merge into
  one version; *Save version* at the top of the History panel makes a named
  one. Any version can be restored (the state before is kept too) or downloaded.
- **This plan changed somewhere else**: when someone saved the plan after you opened it, your next save asks. The
  dialog lists what they changed and what you changed (item, field, before and after), marking anything you both
  changed. *Load saved copy* shows theirs and drops your unsaved edits (*Download my copy* first keeps them as a plan
  file); *Keep mine and save* saves over theirs, which puts back what they changed, and their copy stays in Versions
  to restore.
- **Baseline compare**: in History > *Versions*, *Compare* on an earlier
  version makes it the baseline. The map shows a dashed ghost where each moved
  item was and a step badge (+2 later, −1 earlier), marks new items *New* and,
  with a !, a milestone that waits on nothing any more and so lost its step;
  the Gantt shows date changes only: a thin bar under each row whose dates
  changed, at its baseline dates; the Grid
  gets a *Change* column (step, dates, owner, status, links). A bar under the
  toolbar counts what moved later or earlier, what was added and removed (the
  *Removed* button lists them), and *Stop comparing* turns it off. The choice
  is kept for that plan in this browser only.
- **Scenarios**: *More* (⋯) > *Scenarios…* makes a draft copy of the plan
  under a name to try a what-if (move dates, change owners, add work) without
  touching the live plan. A scenario saves and keeps versions like any plan;
  who may see and edit it is always the live plan's access. It stays out of
  the plan list and never syncs with a tracker; open it
  again from the same dialog. A bar at the top says whose draft it is.
  *Compare with live plan* shows the differences as a baseline compare;
  *Apply to live plan* then puts the scenario's items, links and releases on
  the live plan as one version (restorable from its History) and deletes the
  scenario. If someone edited the live plan since you compared, you are asked
  to look at the comparison again first. *Discard*, open to anyone who can edit the plan, deletes the scenario.
  A scenario is never archived on its own (More has no *Archive plan* in one); it is put away with its live plan.
- **Change log**: one line per changed field, with who and when, custom field
  values included. Custom fields, automation rules and scoring settings added,
  changed or removed get a plan line too (a removed field's line says how many
  values went with it). Each item's editor has its own *Change history*.
- **Files**: each item's editor has a *Files* section. *Attach files* uploads
  files of up to 5 MB each, 50 MB per plan; click a name to download it. Files
  live on the server, in its database and so in its daily backups, but not in
  plan downloads, copies or imports. Anyone who can view the plan can download
  them; adding or deleting needs edit access. Files on an item that was
  deleted still count toward the plan's 50 MB: *Plan settings* lists them under
  *Files on removed items*, to download or delete.
- **An item's own page**: any task, feature, objective, milestone or external
  item opens as a full page: *Open as page* at the top of its side panel (next to
  Close) and in quick edit, or *Open page* in the right-click menu. It holds
  the panel's fields, edited in place, plus the item's linked tickets, its tasks
  or features, files, decisions and risks, and an *Activity* section with
  comments and changes by date. The right side has the people, the dates and
  the release, sprint and milestones it is part of. A section's title opens and
  closes it, and the page remembers which you closed. The page has its own
  address: *Copy link* copies it to send or bookmark; whoever opens it needs
  access to the plan. Back, or the button at the top left, returns to where you
  were; *Open in side panel* does too, with the panel open on the item, and *Show on
  map* finds it there. Clicking an item still opens what it did before.
- **The item's own map**: the page's *Dependency map* section draws the item
  with what it is linked to, as the map does, and only the steps those rows
  reach. *Direct links* shows what it waits on and what waits on it; *Whole
  chain* everything before and after it (more than 12 rows start out cut short,
  with a button for the rest, 50 at a time). Point at a line to read the link in
  words, or click it to open that link under *Linked tickets*, on the page of
  the item that waits; pointing at a row there lights its line. Click a bar to
  open that item's page. Lines and bars also take Tab and Enter. Zoom with − and + or by holding
  Ctrl or Cmd and scrolling; drag the empty chart sideways to move it. A
  feature or objective stands for its tasks. Drag a bar or marker to another
  step, or from the end of one bar onto another to link them, as on the map:
  one dropped too early goes back to the earliest step its links allow, and a
  link that would make a loop is refused. The *Step* field and *Add link* do the
  same without dragging. Filters and collapsed rows on the
  plan's map change nothing here.
- **Checklists**: each item's editor has a *Checklist* section of small steps
  with a done box each. Its progress (such as 2/5) shows on the Board card,
  in the Grid's *Checklist* column and in the map's tip. Steps are not plan
  rows: they never change steps or dates.
- **Dates** are written "Mar 7" in the current year and "Mar 7, 2028" in any
  other. A range over New Year shows both years.
- **Task dates**: a task has two pairs of dates. *Target start* and *Target
  end* are the plan; *Actual start* and *Actual end* are what happened. The
  editor shows them in one *Dates* box, Target and Actual side by side by
  Start and End. Under each actual date a chip says how far it is off its
  target ("+2 days" late, "1 day early", "on time"), and a line under the box
  sums it up ("Started 2 days late. 3 days left to the target end."); the
  task's step has its own *Step* box. The actual dates fill in when the status
  moves to In progress and Done, and you can correct them. An end can't come
  before its start, an actual date can't be after today, an actual start needs
  the task started and an actual end needs it done (an external item's *Delivered*
  date needs it delivered); a date that breaks one of these is refused and the
  field says why. Quick edit shows all
  four, and the selection bar's *Dates* sets or clears the actual dates of
  several tasks at once. The Grid's columns and the CSV download
  use the same four names, and *Import* reads them as well as the older
  *Start by*, *Due*, *Started* and *Done*. On the Gantt a task's outline
  is its target dates and the fill its actual ones; a fill that runs past the
  outline's end is an overrun (finished, or still going, after its target end).
  Milestones have one date, *Due*, and external items *Due* and *Delivered*.
- **Milestone and external item lines**: the Gantt and the map's timeline always
  draw what each milestone and external item is connected to. Lines run
  from the end of every task a milestone requires up into its diamond, and
  from an external item down to the tasks it holds up: into a task's start when it
  can't start until the external item is delivered, into its end when it can't
  finish until then. A line in the late colour is a conflict: a task planned
  to start (or finish) before its external item is expected, or to finish after its
  milestone is due. Point at a line and it says so in words. When the other
  end has no dates, or a filter or collapsed row hides it, a short line ends in
  its ID ("1.2.3 (hidden)"); click that to open it. Links between tasks aren't
  drawn here; the map shows them.
- **Choosing the tasks on the timeline**: click a milestone's diamond there for
  a list of the plan's tasks, by feature, and tick the ones it is achieved by.
  Click an external item for the tasks it holds up; each ticked one says whether it
  can't *Start* or can't *Finish* until the external item is delivered. Or drag:
  point at a task's bar and drag the round handle at its end onto a milestone,
  or drag the handle under an external item onto a bar (its first half for *Start*,
  its second for *Finish*); Esc cancels. These are the same links under
  *Depends on* in the editor, one Undo step each, and a task that would
  make a loop can't be picked. A link set on a feature is changed on the
  feature. An external item that follows another plan's item shows its tasks but
  can't be changed here. The diamond's or square's own fields are one click
  away: *Open in the side panel* in the list, Ctrl+click (⌘ on a Mac), or its
  row's name.
- **Dates on objectives and features**: an objective or feature has its own
  *Target start* and *Target end*, set in its editor, the Grid, the Gantt (drag
  its bar, or its ends; before it has its own, the bar shows its tasks' span and
  dragging it sets them; with the bar focused, ← → move it a day, with Shift a
  week, and with Alt only its end; tasks, milestones and external items too), the
  roadmap (dragging a linked bar asks first) or for
  several at once from the selection bar or right-click. Its *Actual* dates are
  worked out from its tasks and can't be typed: it started when its first task
  started, and ended when its last task finished (until then it reads *In
  progress*). They sit beside the dates its tasks give it ("Target end Mar 31
  · tasks run to Apr 14"), which still show when it has no target dates.
  Target end can't be before target start. It is flagged *late* when it's past
  its target end with work left or its tasks run past it, and *at risk* when
  an open task is due within a week before it. Plans without these dates look
  as before. PI objectives (Calendar > *Objectives*) are a different thing and
  have none.
- **Recurring tasks**: in a task's *Details*, *Repeats* can be every week,
  every 2 weeks, every month or every sprint. When the task is marked done
  (anywhere: editor, Grid, Board, right-click or several at once), a copy is
  added right after it, not started, with its target start and end moved on
  one period and, for *every sprint*, the next sprint on the team's Calendar
  (or the same name with its number one up). Dates move on from the task's own
  dates, not from the day it was done, so a task finished late can give a copy
  that is already due; a monthly one keeps its days (a 31st goes to the 28th in
  February and back to the 31st in March; a task from the 29th to the 31st is
  on the 28th in February and back to the 29th to the 31st in March). Moving one
  monthly copy to other days by hand doesn't move the series: the copy after it
  is back on the series' days. The copy
  depends on the same items as the original; items that depended on the
  original still do. Only marking
  it done in this page makes a copy: one already done in a loaded, imported or
  restored plan, or done by another tab or a sync, doesn't. The copy carries
  the repeat on; Undo takes both back. Set it to *Doesn't repeat* to stop.
- **Automation rules**: *Plan settings* > *Automation* > *Add a rule*. A rule
  reads "When a task's status becomes *Done*, then remove the label *review*".
  Triggers: a status becoming one of the four, or a label being added. Actions:
  set the status, add or remove a label, set the owner, or take the task out of
  its sprint. A rule acts right after the edit that triggered it, as part of
  it, so one Undo takes both back. A rule's own change never sets off another
  rule, so rules can't loop. Untick a rule to keep it without running it. Rules
  run in the page, on edits made there (imports and live sync included); not
  on time passing (a task turning late) or on features and milestones.
  On a restricted plan only its managers change the rules. For someone who
  can only edit, a rule action on a locked field is skipped, with a message.
  With live sync, a rule's change to a field the tracker owns is replaced by
  the next sync, and *Send changes* offers it back to the tracker.
- **Time tracking**: a task's editor has a *Time* section for its original
  estimate, the hours logged and the hours remaining. Left blank, remaining is
  the estimate less what's logged; a done task has none left. The Grid has
  *Estimate*, *Logged* and *Remaining* columns (typed into for tasks; features
  and objectives show their tasks' totals), and a feature's and a release's
  editor sum their tasks' time.
- **Formatting in notes**: an item's notes and a release's notes show
  `**bold**`, `*italic*`, `` `code` ``, lists (lines starting with `- ` or
  `1. `), code blocks between ` ``` ` lines and links (`[text](https://…)` or a
  bare `https://` address) once you leave the field. Links must start with
  http:// or https://; anything else stays text. The Grid and downloads keep the
  text as typed.
- **Comments** (signed in only): each item's editor has a *Comments* section,
  a thread with the newest at the end. Anyone who can view the plan can
  comment and watch, without being able to change it. Type `#` to link an item, as in Notes, or
  `@` to mention someone: a list offers the people who can open the plan, by name.
  Edit or delete your own comments; the PM of the plan's team or an admin can delete anyone's. An imported or
  copied plan starts with no comments. A
  comment holds up to 2000 characters, an item up to 500 comments. The Grid
  shows a count by the name of an item that has any. Comments aren't part of
  the plan: they make no version, aren't in the change log, Undo or a plan
  download, and never cause a conflict. The server's daily backups keep them.
  Comments on a deleted item stay hidden, and come back if you undo the delete.
- **Names**: set *Your name* in the account menu (the round button at the foot
  of the sidebar) or in *Settings*. It is sent with each save and shown in history
  (up to 80 characters).
- **Decision log**: a tab of the plan, after *Metrics* (or G then D; under
  *More* in the tab row when the row is too narrow), each plan's decisions:
  title, date, who decided, the decision, why, the options considered and a
  status (Proposed, Decided, Superseded, with the decision that replaced it;
  *Replaced by* never offers a decision this one already replaces, directly or
  through others, so replacements can't go round in a loop; a plan saved with
  one loses the link that closes it when it opens).
  Search the list, pick one to edit it, and link it to plan items; each item's
  editor lists its decisions under *Decisions*. Decisions are part of the plan,
  so Undo, versions, the change log, plan downloads and Search include them.
  Behind a sign-in an admin can turn the Decision log off in *Settings*; the
  decisions stay in the plan and come back when it is turned on.
- **Risks & issues**: the plan's tab after the Decision log (or G then A), each plan's risks,
  assumptions, issues and dependencies: title, owner, due date, impact, status
  (Open or Closed) and notes; risks also have a likelihood and a ROAM answer
  (Resolved, Owned, Accepted or Mitigated). Filter the list by type, status,
  owner or *Overdue only*, and pick an entry to edit it. *New risk or issue* is on
  an item's right-click menu, and *New entry* in its editor's *Risks & issues*.
  Linked items show a small *RAID* flag on the map, the Grid and the Gantt; it
  turns red when an open entry is past its due date. Behind a sign-in an admin
  can turn the module off in *Settings*; the entries stay in the plan.
- **High-level roadmap**: the plan's last tab (or G then H), a simple,
  time-based picture of the plan for stakeholders. Name, colour, background,
  order and fold *Lanes* (stakeholder categories, separate from objectives),
  then *Add* phase bars and markers: a release, a milestone, an external
  item or a decision (★) with who it's needed from. Each one either links
  to the plan, and follows it (a bar can span several features; its status
  turns red when the work is late or blocked, amber when at risk, unless you
  set it), or is *roadmap only*: typed in, and shown nowhere else in the plan.
  *Add to plan* turns a roadmap-only entry into a real item with its dates (a
  bar becomes an objective with a target start and end). *Add* also draws
  on the roadmap only: a *Symbol* (diamond, circle, square, triangle, star,
  arrow up or down), *Text* for a note, and a *Line*.
  - **Start from the plan.** An empty roadmap offers *Build from the plan*:
    a *Key dates* lane on top (every dated release and milestone, and each
    decision still open), a lane per objective with a bar per feature (or one
    lane with a bar per objective), and an *External dependencies* lane at the
    foot. Everything it draws is linked, so it follows the plan from then on.
    Later, *Add > From the plan* adds only what the roadmap doesn't have yet,
    never anything twice. An item with no dates is left out (the message says
    how many); an open decision with no date in the log is placed two weeks
    out, for you to set its *Needed by*.
  - **Key dates.** A release, milestone, external item or decision shows
    only its name on the chart, beside its symbol on one line (on its left
    where the right has no room: at the chart's end, or across the *Status date*
    line), so a row of them stays readable. A long name is cut at a word with
    "…"; give it a *Short name* in its editor to choose what the chart says
    instead ("Retention policy" for "Approve the data retention policy").
    The whole name stays in the list under the chart and in the tooltip.
    Hover for its date and details, or tick *Show its date and details under
    the name* in its *Look*, where *Name position* also puts it above, below or
    in the symbol (when the symbol is big enough to hold it). Under the chart, a legend names the symbols in use, and the
    key dates not yet met are listed: *Decisions needed*, *Releases*, and
    *Milestones and external items*, each with its date, who it's needed from
    or what the plan says of it, and how far off it is. An open decision past
    its *Needed by* date turns red and is listed as overdue, even when the
    time frame no longer shows it. A linked decision that is still open keeps
    its own *Needed by* on the roadmap (the Decision log's date is when a
    decision was made); mark a roadmap-only release *Released* or a milestone
    *Reached* in its editor.
  - **Progress.** A bar linked to the plan carries a thin strip along its
    foot: how much of the work under it is done.
  - **Add where you are.** Double-click an empty spot in a lane for a bar from
    that day; the **+** on a lane adds anything else to that lane. *Duplicate*
    in an entry's editor copies it; Delete removes a focused entry (the
    message has *Undo*).
  - **Place anything anywhere.** Left to right is time; up and down is yours.
    Drag an entry up or down to put it where you like, on top of a bar or into
    another lane, and it stays there, in front of what you drop it on (*Back in
    line* in its editor stacks it with the others again). Dragging a roadmap-only entry across changes its
    dates; drag a bar's ends for its dates and its bottom edge to make it
    taller. A release, milestone or external item linked to the plan
    moves too: dragging it across (or the arrow keys, or the *Date* in its
    editor) changes its due date in the plan itself, so the map, Grid, Gantt
    and Releases follow. A drag or the arrow keys ask first, saying the old
    and new date; dragged more down than across, it is only placed, and its
    date stays. Drag the dot at an entry's right onto another entry for an arrow
    between them, which follows both; a line's ends drag too. Arrows run
    behind everything, as a Gantt draws a dependency: down from where one
    entry ends and across into the next. Drag an arrow sideways to move its
    upright part (the arrows in an entry's editor move it a week at a time;
    the reset button puts it back); a click on an arrow opens its entry.
  - **Undo and Redo.** Every roadmap change is a plan change, so *Undo* at
    the chart's top left corner (Ctrl+Z, ⌘Z on a Mac) takes back the last
    one, a date changed in the plan included, and *Redo* beside it
    (Ctrl+Shift+Z or Ctrl+Y) puts it back until you change something else.
    Both keys work in an entry's editor too, and on every other view of the
    plan. In a text field you have typed in, they undo and redo the typing.
  - **Lane heights.** A lane grows by itself to hold its entries. Drag the
    bottom edge of its name, as you would a spreadsheet row, to make it
    taller (or use the up and down arrow keys there); it still grows past that
    when its entries need more. Double-click the edge, press Delete on it, or
    pick *Automatic height* in the lane's menu to let it follow its entries
    again.
  - **Make it look the way you want.** Click an entry for its *Look*: its
    colour (the palette or any colour), its name's colour, its size (S to XL,
    or any number of pixels), shape (a bar's arrow, box or rounded end; any
    symbol for a marker), fill (solid, hatched, outline or fade), where its
    name goes (in the bar when it fits, else above it; beside a marker or
    symbol; or in, above, below, beside or hidden), its dates under its name,
    *Bring to front* and *Send to back*, and the arrows from it (their route,
    style and colour). A line has a
    style (solid, dashed or dotted) and arrowheads.
  - **Keyboard:** the arrow keys move a focused entry (left and right a week,
    Shift a day; up and down a few pixels, Shift one), Alt with them a bar's
    end or its size (down makes it taller); Enter opens it and Delete removes
    it; the entry's editor has its dates. *More tips* under the chart lists all
    of this.
  - **Time:** pick days, weeks, months, quarters or years; set the *Time
    frame* with a quick pick (this month, quarter or year, the next 3, 6 or 12
    months) or two dates. A roadmap wider than the window opens at *Status date*.
    *Export* a PNG or SVG, or print, on white (the SVG
    is made of plain shapes and text, so slides and drawing programs can place,
    scale and edit it): the picture carries the plan's name, the day and the overall status, then the
    chart, the legend and the key dates. *Present* (beside *Export*) hides the
    sidebar, the header and everything for editing, for sharing your screen;
    *Exit* or Esc brings them back. To share it read only, tick *High-level
    roadmap* in a Status report, which lists the key dates too. An entry whose
    linked item is deleted stays, saying so, until you unlink or delete it.
    Behind a sign-in an admin can turn it off in *Settings*; the roadmap stays
    in the plan.
- **Both logs** look and work the same: a list with search and filters on the
  left, the picked entry's form beside it (two columns on a wide screen), and a
  centered *New decision* or *New risk or issue* button while the log is
  empty. *Archive* puts an entry away: it leaves the list (tick *Show
  archived* to see it again), search, the item flags and the Status report,
  and *Unarchive* brings it back. *Delete* asks for a second click, and the
  message after it has *Undo*.
- **Links in text**: in an item's notes, the logs' longer text (a decision,
  why, the options, a risk's notes) and the Status report summary, type `#` or
  `[[` to link an item (or, while those logs are on, a decision or a risk or
  issue). A list opens at the cursor; keep typing to narrow it by ticket key,
  outline number or name, use ↑/↓ and Enter or Tab to insert, Esc to close.
  The text keeps the link as `[[item:…]]`; away from the field it shows as a
  chip with the item's key or name that opens it (Tab from the field reaches it, Enter opens it), still right after a rename,
  or as *item gone* once the item is deleted. A saved report keeps its links as they read when it was saved. A link typed in a decision or a risk
  also adds the item to its *Linked items*; deleting the text doesn't unlink it.
  Where a chip can't show (the Grid's Notes column, CSV and Jira CSV exports),
  a link reads as the item's key and name; a plan download keeps the link itself.
- **Status report**: the plan's tab after Risks & issues (or G then O), a one-page report of
  the plan to send to leadership. *Compare with* picks the version to compare with: by
  default the version saved with the last report (History lists it as
  *Status report*), else the newest version a
  week old or more. The report shows overall progress, what finished, what
  slipped (a later step, target start or target end), what was added or removed,
  milestones and external items that are late, at risk (the map's Late and At
  risk flags) or held up by late work, and, while those modules are on, open risks and issues (new and
  overdue ones marked) and the decisions made since. Pick Red, Amber or Green,
  write a summary and *Save report*; the preview on the right follows as you
  type. A report not saved yet stays as you left it while the browser tab is open, so you can leave the page (to
  check an item, say) and come back to it. Saved reports are listed under the form and open read-only, exactly as
  they were saved, however the plan changes later. An open saved report can be
  *Archive*d, which moves it into the folded *Archived* group (*Restore* brings
  it back), or deleted with *Delete*, clicked twice to confirm.
  *Print or save as PDF* uses the browser's print and prints only the report.
  Saved reports are kept on the server with the plan (they are in the daily
  backups, not in plan downloads). Behind a sign-in an admin can turn the module
  off in *Settings*; saved reports stay and come back when it is turned on.

## Following another plan

An external item can stand for an item in another plan. In its editor,
under *Another plan*, pick the plan and then the task or milestone
to follow. From then on its status and dates come from that item,
read each time the plan opens, and you can't change them here; *Stop
following* makes it an ordinary external item again. If the item is deleted, or
you can't view its plan, the external item shows a broken link instead of its
name or dates. Its status and dates can't be changed in the Grid, quick
edit or the timeline while it follows.

## Chat in meetings

A live Scrum poker session, an open retro, your team's standup today and your
team's objectives for a period each have a **Chat** button in the bar (signed
in, unless an admin turned it off). It opens a panel beside the meeting; on a phone it
covers the meeting until you close it.

- **Who sees it**: whoever can open the meeting, and nobody else. Each message
  carries its writer's name, also in a retro whose cards are still hidden.
- **Write** in the box at the foot: *Enter* sends, *Shift+Enter* starts a new
  line, up to 500 characters. Web addresses become links. A message shows for
  everyone within about a second.
- **Emoji**: the smiley opens a picker with a search; it stays open while you
  pick several. Or type a colon and the start of a name: `:thu` offers 👍, and
  *Enter* or *Tab* takes it. A message of one to three emoji is drawn large.
- **React** by pointing at a message and picking an emoji. Under the message,
  press a reaction to add yours or take it back; its tip says who reacted.
- **Closed**, the button counts the messages you haven't read. Scrolled up to
  read, the panel stays where you are and offers the new ones.
- **Delete** your own message by pointing at it. Whoever started the
  poker session or the retro, the team's PM in a standup or objectives, and
  admins can delete anyone's. *Message deleted* stays in its place.
- **It isn't kept.** The chat lasts as long as the meeting: it goes when the
  session ends, the retro is finished, the standup's day is over or an admin turns it off, after 12 hours with nobody in it, and when the server restarts.
  It is never saved, and isn't in backups, exports, Search or History.

An admin turns it off per module in *Settings > Modules*, under *Chat in the
meeting*.

## Inbox and watching

Behind a sign-in, the **Inbox** in the sidebar (the bell) shows what happened
to work you follow, with a count of what you haven't read:

- **Watch** a whole plan with *More > Watch this plan*, or one item with
  *Watch* above its comments. When someone saves a change to it, you get an
  entry; a run of saves by one person is one entry until you read it.
- **Comments** on what you watch, and any comment that **@mentions** you by
  name or sign-in id, wherever it is. A mention added when a comment is edited
  counts too. In the comment, people it reached are highlighted; if an `@name`
  reached nobody, the page says so when you post.
- **Assignments**: a task whose owner is set to you (your name picked from the
  people list or typed, in the item's Owner box or the Grid's Owner cell).

Click an entry to open its plan and item; it's marked read. *Mark all read*
clears the count. Nothing is sent by email or anywhere else: the page checks
for new entries every half minute. You only ever see entries for plans you can
open, and the server keeps your newest 200 for 90 days.

## What's new

The megaphone at the foot of the sidebar opens **What's new**: everything
recent that you can do in the app, newest first, with what you haven't read
marked *New*. Search finds it too (*Go to What's new*). *Show me* is a short
tour: it goes to the real place and points at the real control, a step at a
time, and you can use the app meanwhile. Esc closes it, and so does going
somewhere else; *Carry on* then starts where you left off. Where it helps to see the movement, the picture has
a *Play* button. You only see entries for things you can do: without
a team, on a plan you can only view, with a module off or on a touch screen,
the ones that don't apply are left out.

When something is new, a small card says so in the corner. *Later* puts it
away until tomorrow. It stays out of the way of dialogs, open panels, a form
you are filling in, Settings, Scrum poker and Retrospectives. Someone new is
offered a tour of the basics instead: *Show me round* in the note over the
starter plan, or the card once that note is closed.

Behind a sign-in, what you have read follows you to any computer; without one
it stays in the browser.

## PI and sprint

Tasks, features and milestones have optional **PI** and **Sprint** fields, in
the editor (a task's and a feature's under *Details*) and as Grid columns you
can type in.

- When the *Calendar* module is on and the plan has a team (*Settings* > *Plan
  settings*), you pick from that team's PIs and sprints. Otherwise you type
  them, for example `PI 26.1` or `Sprint 4`.
- The plan keeps the name, not a link to the Calendar, so it reads the same
  in a download or on another server. Renaming a sprint, on the Calendar or in
  the Backlog, renames it on every item in every plan of the team, and in saved
  filters and Grid views; older versions keep the old name. Renaming a PI
  doesn't: the picker shows the old name as *not on the Calendar* until you pick
  again. On the Calendar two PIs, or two sprints, of a team can't share a name
  (Add sprint, Edit sprints and Repeat sprints say so),
  a sprint needs at least one working day, and ticking a sprint another PI has
  says which PI it leaves before Save moves it.
- In the Grid's *Filter*, *PI* and *Sprint* narrow the rows (*No PI* and
  *No sprint* find the items without one), and *Group* > *PI* or *Sprint*
  puts a heading over each one. Both work in saved Grid views.
- The toolbar's *Filter* has *Sprint* too, for the map, Gantt,
  Board and Backlog: tick one or more sprints (*No sprint* finds the tasks
  without one). With the plan's team on the Calendar, *Current sprint* and
  *Current + next* pick for you. A task counts by its own Sprint, not its
  feature's. On the map, a link to work the filter hides ends in a small
  ghost naming it and why it's hidden, its sprint or its status, say (click it to open that item), and shown work
  that waits on other shown work only through hidden tasks gets a dashed
  *via* line; its tip lists what's in between.
- Import fills them from *PI* and *Sprint* columns, a Jira CSV's Sprint
  included. Live sync with Jira fills Sprint when an admin sets *Sprint field*
  (usually `customfield_10020`) under the Jira card's *Fields and new issues*.
- Live sync fills a task's story points from GitLab's issue weight (GitLab
  Premium), and from Jira only when an admin has set its *Story points field*
  (left blank, Jira doesn't touch story points typed in Chains).
  An issue with none leaves the task's own story points; they are never sent
  back.
- The CSV download has PI and Sprint columns; the plan JSON keeps both.

## Grid

The Grid shows the plan as a spreadsheet, and every cell does one of three
things:

- **A field the item keeps** is changed in the cell: press Enter, double-click
  or start typing. Objectives, milestones and external items can have a
  *Release* of their own, a milestone a *Ticket*, and an external item a *Target
  start*; their editors show the same fields. A release on an objective is for
  the objective only: a task takes its release from itself or its feature.
- **A value worked out from other items or fields** is marked with a small
  corner. Opening it lists what it comes from, each with its own field: a
  feature's *Status*, *Actual start* and *end*, *Story points* and hours list
  its tasks, *Score* its inputs, *Checklist* its steps, and *Flags* what raised
  them. *Status* can set all open tasks at once, and a feature's *Step* moves
  its tasks together, one step earlier or later.
- **A field that kind of item doesn't have** shows a dash. Point at it to see
  why ("Milestones have one date: Target end").

Rows can be changed too:

- **Add**: *Add task*, *Add feature*, *Add objective*, *Add milestone* and *Add
  external item*, or *Insert row* above or below in a row's ⋯ menu.
- **Move**: drag a row by its number, pick another *Parent*, or press Alt+↑ or
  Alt+↓ (past the end of a group it goes into the next one). In a sorted or
  grouped view rows keep the sort's order, so only *Parent* moves them.
- **Change type**: the *Type* column or the ⋯ menu. When the new type has no
  place for something the item holds, it lists what goes and asks first. A
  feature with tasks can become an objective: its tasks go in a feature inside
  it, which takes its ticket too. An item that still holds others can't become a task, milestone or external
  dependency. A pull from a tracker leaves an item whose type you changed as it is,
  and says so.
- **Duplicate** copies the item and everything in it as new work: not started,
  without actual dates, logged hours or tickets.
- **Delete** says how many tasks go with it, and Undo brings it all back.

Several cells or rows change at once, each time as one Undo:

- **Selected rows** (Shift+click their numbers, or Shift+Space on a cell and then
  Shift+↑ ↓ for more): an edit in one of them goes to every selected row that has
  the field and is shown; collapsed or filtered ones stay as they are. Name and
  Ticket stay with their own row. The bar at the bottom also has *Move to*, *Type*
  and *Duplicate*.
- **A block of cells**: Shift+arrows, or Shift+click its far corner. Ctrl+C and
  Ctrl+V (⌘ on a Mac) copy and paste it, also to and from a spreadsheet. Ctrl+D
  fills its top row down, and Delete clears it. On a single cell Ctrl+D takes the
  cell above.
- A message says how many cells were pasted. A value that doesn't fit its cell is
  left out, and the message names the cell and why. A code such as 1.1.4 means the
  item it named before the paste.
- A pasted column of dates is read one way: day first when one of them can only be
  that (13/02/2030), else month first.
- *Type* can't be pasted: change it from its list, which says what goes.

A list of more than about 200 rows draws only the rows on screen and a few around
them, so that large plans open quickly; so do a long *Backlog* and
*Gantt*. Your browser's own *Find on page*
(Ctrl+F, ⌘F on a Mac) sees only those: use *Search* (Ctrl+K, ⌘K on a Mac), which
looks through the whole plan and scrolls to the row. Printing includes every row.

## Story map

*Story map* (a view tab; `G` then `Y`) lays the plan out as a story map:
the features across the top as user activities, grouped under their
objectives and shown in each feature's colour, and slices down the side, by
release or by sprint, with a last row for work in neither. Each cell holds
that feature's tasks in that slice; each slice's label says how many tasks
it holds, how many are done and, where tasks have story points, how many
points are done.

- **Move a card** by dragging its grip to another cell or place in a cell.
  With the keyboard, focus the grip and press Space, then use the arrow keys:
  left and right go to the cell beside it, up and down go one place in the
  cell, then on to the next slice. The card shows where it will land, and a
  screen reader says it. Space drops it there; Esc puts it back. Cards on the
  Board and tasks in the Backlog move the same way; ideas on their board go
  from column to column. While you carry a card, other people's changes wait
  until you drop it. Or
  focus the card and press Shift
  with an arrow key: left and right change its feature, up and down its slice.
  Or right-click it and pick *Move to*, a feature, then a slice.
  One Undo puts it back.
- **+ Add** in a cell (shown when you point at it) adds a task to that
  feature and slice.
- Click a card or a feature to open it.
- The toolbar's *View* picks the slices (*Releases* or *Sprints*) and
  *Compact cards*, which leave out the owner line. Everyone who opens the
  plan sees the same choice.

A task that follows its feature's release keeps doing so when it moves into
that release; moved anywhere else it names its own.

## Queries and saved filters

*Search* opens from the box at the top of the sidebar or of the page, or with
Ctrl+K (⌘K on a Mac) or `/`; on a phone, the sidebar's box is in the menu. It
looks through this plan, your other plans, people and sprints, and does things
too. Plans are found by name, with their team, and marked *Archived* or *View
only*; one typed in full comes first. With nothing typed it offers what you
picked last and the plans changed last.

The search box and every view's *Filter* share one query language.

- **Words** match names, IDs, keys, owners, teams, labels and notes, in any
  case. **Filters**: `type:task`, `status:blocked` (or a status's name),
  `owner:jo`, `label:backend`, `sprint:"Sprint 4"`, `pi:"PI 2"`,
  `release:R2`, `plan:"Data platform"` (search only), `late`, `at-risk`.
- **Comparisons** on dates (YYYY-MM-DD) and story points: `due<2027-01-15`
  (target end), `start>=2027-01-01` (target start), `started>2027-01-01`
  (actual start), `done<=2027-02-01` (actual end), `sp>=5`, and `due:none` for
  items without one. A comparison that can't be read, such as `due<banana` or
  a day that doesn't exist (`due<2027-13-45`), is named under the *Filter*'s
  query and at the top of Search, and left out. Search also says so when a
  search is longer than 200 characters or 10 words.
- **AND, OR, NOT** (in capitals) and **parentheses**: `label:backend AND
  (owner:jo OR owner:kim) AND NOT status:done`. Terms side by side are joined
  by AND.
- In the toolbar's *Filter* (and the Grid's Default view), *Query* narrows the
  map, Grid, Gantt and Board to the tasks, milestones and external
  items that match; objectives and features stay while anything under them
  shows. A saved Grid view keeps its own query in its *Filter*.
- **Saved filters:** type a name under the query and *Save*. Tick *Share* to
  keep it in the plan for everyone who opens it; otherwise it stays in this
  browser. Click a saved filter to apply it, again to clear it.

## Statuses

A plan starts with four task statuses: *Not started*, *In progress*,
*Blocked* and *Done*. You can rename them, add your own (such as *In review*
or *Ready for QA*) and change their order under *Statuses…*, in a Board
column's ⋯ menu or the Grid's *Columns* menu.

- Each status belongs to one of four categories: *To do*, *In progress*,
  *Blocked* or *Done*. The category decides what the status means for steps,
  dates, links, progress and lateness, so *In review* counts as in progress
  everywhere. Every category keeps at least one status.
- The Board has a column per status, in the list's order, and WIP limits per
  status. The editor, the Grid, the right-click menu and bulk *Status* list
  them, and the colour of a status is its category's.
- With statuses of your own, the toolbar's *Filter* and the Grid's *Filter*
  get a *Status* list of them.
- Reordering statuses moves no task. Changing a status's category moves its
  tasks with it (an *In review* made *Blocked* blocks them). Removing a status
  moves its tasks to the first status of its category. *Use the defaults* goes
  back to the four.
- Import and live sync with Jira pick the status with the same name as the
  issue's Jira status, when the plan has one in the matching category. *Send*
  moves an issue to the Jira status with the task's status name when its
  workflow allows it.
- Plans made before this keep the four defaults and store nothing new.

## Labels

Any item can carry **labels**, short free-form tags such as `backend` or
`needs-design`, under its name in the editor. Type one and press Enter or a
comma; the box suggests labels the plan already uses. Each label keeps one
colour from the palette, picked from its name, so it looks the same
everywhere.

- The Grid has a *Labels* column you can type in (labels separated by
  commas). Its *Filter* has *Label*, and *Group* > *Label* puts a heading over
  each one; an item with several labels goes under its first.
- The toolbar's *Filter* has *Label* too, so the map, Gantt and
  Board show only the tasks with the labels you tick (*No label* finds the
  tasks without one).
- Search takes `label:backend`. The Board shows labels on its cards and has
  *Label* swimlanes.
- Import reads a *Labels* column (Jira repeats it once per label). Live sync
  with Jira or GitLab keeps them in step with the issue's labels, the tracker's
  winning (GitLab's labels are only read, never sent back). The
  CSV download has a *Labels* column, and the Jira download writes them as
  Jira labels (spaces become dashes, since Jira labels can't hold one).

## Board

*Board*, the fifth view tab (or G then B), shows the plan's tasks as cards in
a column per status: *Not started*, *In progress*, *Blocked* and *Done*.
Objectives, features, milestones and external items aren't cards.

- A card shows the task's ID or key, story points, name, owner, a late or
  at-risk flag, and a mark when it waits on a link (grey) or is held up by
  blocked work (red). A blocked task's reason is in the warning mark's tip.
  Click a card to open it.
- **Move a card** by dragging it to another column of its row (on a phone,
  press and hold it first), with Shift+Left or Shift+Right when it has focus,
  or with *Move to* in its right-click menu. The task's status changes, and
  Undo puts it back. Arrow keys move between cards.
- **Sprint** picks one sprint, *All sprints* or *No sprint*. It opens on the
  sprint running today when the plan's team has sprints on the Calendar, and
  on all of them otherwise. The *Filter* (status, owner, team, My work)
  applies here too.
- **Swimlanes** (the toolbar's *View*) split the board into a row per owner, feature or objective.
  *View* also brings back a hidden column, adds a column and opens *Edit statuses…*.
- **WIP limit**: a column's ⋯ button sets how many tasks it should hold. Its
  count turns orange when there are more. Swimlanes and WIP limits are kept
  with the plan for everyone, like the open view, without a new version.
- Under 900px the columns scroll sideways, and each one names its column.

## Backlog

*Backlog*, the sixth view tab (or G then K), lists the plan's unfinished tasks
in priority order, for grooming. Ranked tasks come first, in the order of the
plan's priority list (the one *Priority* rows show on the map), then the rest.

- **Sections**: one per sprint on the plan team's Calendar that isn't over,
  then any other sprint a task names, marked *(not on the Calendar)* when the
  team's Calendar doesn't have it (deleted there), then *Backlog* for
  tasks not in a sprint.
  The current sprint shows its done tasks too, struck through, so it reads
  complete; done tasks elsewhere stay hidden.
- **A sprint's header** shows its dates, goal and the people who own its tasks,
  its story points to do, in progress (blocked included) and done, and all of
  them against what the team has available in that sprint on the Calendar's
  *Capacity* tab, orange when the sprint is over capacity. Its ⋯ folds the
  section or opens the Calendar. The section's foot counts its tasks and points
  and how many tasks aren't estimated.
- **Rank and plan**: drag a row up or down to rank it, or into another section
  to put it in that sprint (*Backlog* clears the sprint). The row's **Sprint**
  field and its ⋯ menu do the same, to the end of that section. With the task's
  name focused, Shift+Up and Shift+Down move it one place, into the section
  before or after at either end. Each move is one Undo step. Moving a done task
  out of the current sprint asks first.
- **Add** a task at the top with the field above the list, or with *Create
  task* at the foot of a section, which puts it in that sprint, ranked last. It
  goes into the feature of the item you have selected (else the plan's last
  feature).
- **Create sprint** (PMs, and anyone they let manage sprints), in the toolbar and the *Backlog* section's header,
  suggests the next name and dates after the team's last sprint. It is the same
  sprint the Calendar shows.
- **A sprint's ⋯**: *Edit sprint*, *Move all tasks to* another sprint or back to
  the backlog, *Open the sprint report*, *Open in Capacity* and *Delete sprint*,
  which puts its tasks back in the backlog. One Undo takes the tasks back.
- **Complete sprint**, on the current sprint's header and in its ⋯, lists what
  isn't done and moves it to the next sprint, another one or the backlog. When
  the team closes its sprints by hand it closes the sprint too, and offers to
  start the next. One Undo puts the tasks back; *Reopen sprint* is what reopens
  the sprint. Only the open plan's tasks move. The sprint report under
  *Calendar* > *Capacity* has the same button.
- **Start and close**: when the team starts its sprints by hand (*Calendar* >
  *Capacity* > ⋯), a PM has *Start sprint* in the header, *Close sprint* in the
  current one's ⋯ (its tasks stay in it), and *Reopen sprint* in the ⋯ of a
  closed one that still has tasks.
- **Edit in the row**: status, sprint, story points and owner. Without a team
  or the Calendar, Sprint is free text.
- **Details beside the list**: click a row (or press Enter on it) to open the
  task on the right, in the same fields as the side panel, with Status, Sprint,
  Story points, Priority, Feature, Release, Labels and Owner at the top. Up and
  Down in the list move the panel along; changing Sprint there moves the row. A
  feature chip opens its feature the same way. Drag the panel's left edge to
  resize it, press Esc or ✕ to close it, and *Open in side panel* (or Ctrl/Cmd+click
  on a row) to open the side panel over the page. Where the page
  beside the sidebar is narrower than 900px, a click opens that side panel
  instead.
- **Bulk changes**: tick rows to bring up the bulk bar (status, owner,
  release, parent, type, dates, duplicate, delete).
- **Quick filters** above the list narrow it in one click: a search box (words
  or a query, as in *Query*), a chip per person who owns a task in it and
  *Unassigned*, *Active work* (hides done tasks), and *Release*, *Feature* and
  *Label* lists. They combine, and several people can be on. They set the
  toolbar's *Filter*, so the other views follow and it survives a reload. While
  a filter is on, each section says how many of its tasks and points are shown;
  its points against capacity always count the whole sprint.
- The rest of the *Filter* (status, team, sprint, My work) applies here too.

## Capacity

The Calendar's *Capacity* tab (PMs and admins) shows each sprint's story
points (SP) per person: planned, days off, available and completed.

- **Available SP** is 1 SP per working day: the person's working days in the
  sprint (weekends and holidays left out, but a federal holiday they worked
  counts) less their PTO and Holiday days (a half-day PTO counts 0.5;
  part-day OOO doesn't count). It never goes below 0.
- **Planned SP fills itself in.** A row nobody has typed into shows the
  available SP, marked *Auto* (hover it to see how: "10 working days − 4 days
  off"). It follows time off: add two days of PTO and the plan drops by 2,
  with no flag.
- **Set it by hand** by typing a number, using −/+, *Suggest* or *Copy last
  sprint* (which copies only the numbers set by hand, says how many people's
  changed, and has an *Undo*). That number stays as
  typed when time off changes. *Reset to auto* (the arrow next to the field)
  goes back to following the days. Clearing the field does the same. A 0
  means the person isn't working on the sprint.
- **Flags**: only a number set by hand can be flagged, when it is more than
  the person has available (*Short*). *Accept* puts the row back to auto,
  *Edit* lets you type another number, and *Keep anyway* quiets the flag
  until their days off or what they have available change (a company day
  off added in the sprint counts too).
- **Who counts toward capacity**: someone the team doesn't plan with (a PM,
  a manager, someone shared with another team) can be left out of the team's
  numbers. On their row's ⋯, *Count toward capacity* switches it for every
  sprint that hasn't ended (also in *People & teams* > *Edit*), and *Count in
  this sprint* for the one sprint shown. They still show with all their
  numbers, muted and marked *Not counted*, and their own row is still
  flagged; they are just left out of the totals, the flagged count, velocity,
  *Suggest* and the Backlog's sprint limits. Ended sprints keep what they
  counted.
- **Starting and closing sprints**: ⋯ > *Sprints start and close* is **By hand**
  or **By dates**. By dates, a sprint is current from its first day to its last.
  By hand (new teams), a PM presses *Start sprint* and *Close sprint*, here or on
  the Backlog's sprint header. One sprint is active at a time, and it stays
  active past its last day, marked *Past its end date*, until someone closes it.
  Closed early, it ends that day and its available points follow; the next
  sprint's dates don't move. *Reopen sprint* in the ⋯ menu puts it back. Sprints
  that come from Jira or GitLab start and close as they do there; one changed
  here is listed as a difference to accept, and Chains never closes the
  tracker's sprint.
- **Letting someone else manage the sprints**: in *People & teams*, a PM opens
  someone's *Edit* (or the ⋯ beside them in the team's *Members*) and ticks
  *Manage sprints*. That person can then create, edit, delete, start, close and
  complete the team's sprints, here and on the Backlog, and nothing else: story
  points, PIs, repeating sprints and people stay with the PM. They get a
  *Sprints* chip. An admin can tick it for another team too. It ends when the
  person leaves the team.
- **Ended sprints** never fill themselves in or flag: they keep what was
  entered, and their available SP is still counted the old way (planned SP
  less days off), so velocity history doesn't change. On the *Team* tab they
  say *Ended* in place of free or over, and *Over capacity* leaves them out.
- **Sprints from Jira or GitLab**: with integrations on, an admin can pick,
  per team, a Jira board (Jira card, *Sprints for the Calendar*) or a GitLab
  group (GitLab card, the same heading) the team's sprints come from. For
  GitLab, type the group path, like `acme/web`, and add `cadence:12` to use
  one iteration cadence only. Each sync brings the sprints' names and dates
  and, for current and finished ones, completed SP: Jira's story points of
  done issues, or GitLab's weight of closed issues, per assignee. An
  iteration with no title is named by its dates (`2026-11-02 to
  2026-11-13`). A strip above the table says when it last synced; the PM
  has *Sync now*, and a value typed by hand stays until the PM uses the
  tracker's. A sprint you made by hand for the same dates becomes the
  tracker's sprint; a weekend at the end makes no difference, so yours to
  Friday matches the tracker's to Sunday or to the Monday after, unless
  another of the tracker's has exactly your dates. It keeps its name and last
  day until you use the tracker's. A tracker sprint that only overlaps one of
  yours, such as a one-week iteration inside your two-week sprint, is another
  sprint: it is left out and listed under *Not imported* with its dates and
  the sprint it overlaps, and yours is not touched. To take it, give your
  sprint the dates listed or delete it, then *Sync now*. GitLab iterations need Premium or Ultimate: on GitLab Free the
  strip says there are none, and nothing else happens. A team's own sprint
  cadence makes no sprints while either is set, and a team takes one or the
  other, not both. Once a team takes its sprints from GitLab, a GitLab-linked
  plan's *Sprint* follows each issue's iteration on a pull.

## Sync your own calendar

With calendar sync on (an admin sets it up, see [HOSTING](HOSTING.md#integrations)),
your time off can come from your own Google, Outlook or other calendar:

- On the Calendar, open **More** (⋯) > *Sync my calendar…* and paste your
  calendar's **secret address in iCal format**. In Google Calendar it is under
  *Settings* > your calendar > *Integrate calendar*; in Outlook, *Settings* >
  *Shared calendars* > *Publish a calendar*, the ICS link. The dialog lists the
  hosts the admin allows.
- Only events whose title has one of the words you list count (*OOO, PTO,
  vacation, out of office, leave* to start with; none means every event). You
  can also take all-day events only, or leave out events shown as free. Your
  team sees the titles of the events that count.
- It syncs when you save the address, on *Sync now*, and every 3 hours, from 30
  days back to a year ahead. Synced time off is read only here: change it in
  your calendar. Days you typed in Chains always win over synced ones.
- The address works like a password for reading your calendar, so the server
  keeps it and never shows it again. *Remove address* deletes it with everything
  it brought in.

## Merge requests on an item

On a plan that follows GitLab, open an item whose ticket key is a GitLab issue
(`acme/shop#12`): *Merge requests* in its editor lists the ones that mention or
close the issue, each with its state (*Open*, *Merged*, *Closed* or *Locked*).
Click one to open it in GitLab. The list is read from GitLab when you open the
item, and nothing is kept in the plan.

## Metrics

*Metrics*, the seventh view tab (or G then I), shows how work has flowed through
the plan's tasks. It's worked out from the plan's History, so it covers what
happened since History began.

- **Range**, in the toolbar's *View*, picks the last 4, 12 or 26 weeks, or *Sprints…* to go from one
  of the plan team's sprints to another. **Team**, beside it, narrows it to the tasks of
  one team, using the *Team* field under each task's *Details* in the editor;
  it shows once some task has a team. The plan's *Filter* (status,
  owner, My work) doesn't apply here: Metrics always counts every task.
- **Cumulative flow** shows how many tasks were in each status at the end of
  each day.
- **Cycle time** shows a dot for each task finished in the range, with how
  many days it took from first *In progress* to *Done*. **Lead time** counts
  from when the task was created instead. Dashed lines mark the 50th, 85th
  and 95th percentiles. A task that skipped *In progress*, or that existed
  before History began, has no dot. Tasks the plan was created or imported
  with have no creation time, so they have no lead time.
- **Throughput** shows how many tasks were finished each week, from the first
  Monday in the range. A week that isn't over, or that the range cuts short,
  has a dashed bar and is left out of the average.

## Custom fields

A plan can add its own fields to every item, such as *Acceptance criteria* or
*Risk level*. Each has a name and a type: text, number, date, or a choice from
a list you set.

- Add, rename, retype or remove them under the editor's *Custom fields*
  section (*Add fields…* or *Edit fields…*), or from the Grid's *Columns* menu
  (*Custom fields…*). Changing a field's type clears the values that no longer
  fit; removing a field removes its values. Undo brings either back.
- Each item's values are in the editor under *Custom fields*. In the Grid each
  field is a column you can type in, sort by and hide; Default shows them after
  the built-in columns, and saved Grid views keep the ones you pick. The
  Grid's text filter also searches them.
- The CSV and Jira CSV downloads have one column per field, under its name;
  the plan JSON keeps them. *Import* into this plan fills a field from a column
  with its name (or Jira's *Custom field (name)*).
- Live sync with Jira fills the fields an admin maps on the Jira card's
  *Custom fields* (an *Acceptance criteria* mapping is one click), making them
  in the plan if needed; see [HOSTING](HOSTING.md). A synced issue's
  description fills the item's notes. Neither ever replaces text you wrote in
  the plan, and a choice field's choices only grow.
- The first sync gives the items you made by hand their ticket keys, by name:
  a task under its own feature, a feature under its objective. Where the
  tracker or the plan has two of a name in one place, nothing is guessed: the
  issues come in as new items, the sync says which of yours it left without a
  key, and *Send changes* makes no issue for those or the tasks under them.

## Audit log

Behind a sign-in, admins see *Settings > Audit log*: who turned a module or one
of its options on or off, changed an integration, changed someone's role or
team, added, renamed, mapped or deleted a team, or changed a plan's access or
team or deleted it, and when. It names what changed but holds nothing from
inside a plan. The server keeps the newest 5000 changes.

## Access tokens

An access token lets a script or an AI assistant use Relyk Chains as you,
without your password or your browser. An admin turns it on in *Settings >
Modules* (*Access tokens*, off until then) and can keep it to PMs and admins.

- **Make one** in *Settings > Access tokens* with *New token*: a name that says
  what uses it (such as *Claude*), and when it expires, a day (90 days on to
  start with) or *Never*. The dialog says what it can do: everything you can
  do, as the PM, admin or member you are. It can never make tokens, sign in or
  set passwords.
- **Copy it** from the dialog: for safety it is shown only once. Give it to
  the program with the server address shown under it; the program sends it as
  `Authorization: Bearer <token>`.
- **Your tokens** lists each one with when it was made, when it expires and
  when it was last used; expired ones are grey. *Revoke* asks first, then the
  token stops working at once.
- **Admins** also see *Everyone's tokens*, with each owner's name and role,
  and can revoke any of them.

What a token changes shows in History as yours, with the token named:
*Kyler Smith (via token "Claude")*. A token also stops working when you
haven't opened Relyk Chains for 30 days; sign in again and it works again.

## Connect an AI assistant

An AI app that speaks MCP (Model Context Protocol), such as Open WebUI, can
look things up and make changes in Relyk Chains for you. Whoever runs your
server decides which app and model to use; [HOSTING](HOSTING.md#ai-access)
has the setup.

1. In *Settings > Access tokens*, make a token named after the app, with an
   expiry unless you have a reason for *Never*.
2. Copy the token and the **Address for an AI app (MCP)** shown under it
   (`https://<your server>/ext/mcp`).
3. In the app, add an MCP connection (in Open WebUI: *Admin settings >
   Integrations*, **+** next to *Connectors*, **MCP**): that address as the URL,
   **Bearer** auth with the token as the key.
4. In a chat, try *"What time off do I have in January?"*, then *"Move it a
   week later."* Or ask about a plan: *"What's blocked in the Q1 plan?"*,
   *"What does Sam have due next week?"*, *"Is release R2 at risk?"* The app
   reads the answer the page works out (problems, the critical path, release
   progress, History) and sees only the plans you can open. It can change them
   too: *"Mark 2.3.1 done and push 2.3.2 a week"*, *"Add a task under Ingest
   for the schema review, owner Sam"*. Each answer says what changed and what
   it set off (*2.3.2 now lands in step 5*). It also writes: *"Write this
   week's status report for the Q1 plan"*, *"Log the decision to drop the
   legacy importer"*, *"Post my standup"*, *"What's in my inbox?"* Comments,
   reports and changes it makes show your name with the token's.

The app sees only tools for what you may do, and every change is checked as if
you made it in the page. It may ask before changing something; say yes to let
it go ahead. What it changes shows in History as yours, with the token named,
and the Calendar shows it at once. Before you connect one, know that:

- **It can do anything you can.** An admin's token is as powerful as the
  admin. Make the token as the least powerful person who can do the job.
- **Where the model runs is where your data goes.** A model on your own
  computer or network keeps it there; a cloud model sends what the tools
  return (plans, names, time off, notes) to its vendor.
- **It can get things wrong.** Check History; restore a plan version if you
  need to; *Revoke* the token to stop it at once.

## Prioritisation score

*Plan settings* > *Prioritisation score* gives every task a score to rank by.
Pick a model:

- **RICE**: Reach × Impact × Confidence (in %) ÷ Effort.
- **WSJF**: (Business value + Time criticality + Risk reduction) ÷ Job size,
  the cost of delay over the size of the job.
- **Weighted fields**: each number custom field times the weight you give it,
  added up. A negative weight counts against.

Each factor reads a *number* custom field (or, for Effort and Job size, the
task's story points). Fields named like the factor are picked for you, and
*Add number fields for the rest* makes the missing ones. Fill them in the
task editor or the Grid.

The score is worked out as you go, never typed in: it shows in the Grid's
*Score* column (only while a model is on), and you can sort by it. A task
missing a factor, or with an effort of 0, has no score.

**Rank by score** puts the unfinished tasks that have a score at the top of
the priority list, highest first; the rest keep their order below. It's one
step, so Undo takes it back, and you can still reorder by hand afterwards.

## Import and export

- *Import* takes `.csv` or `.xlsx` (Jira and Smartsheet exports work), and maps
  columns to fields: name, ticket key, type, epic/feature, owner, status, dates,
  dependencies and notes. Epics become features; stories and tasks go under
  their epic. Dependencies can be ticket keys (Jira "Inward issue link (Blocks)")
  or row numbers (Smartsheet "Predecessors"); *Blocks* and *Successors* give the
  same links from the other end. A field is guessed from a column
  whose heading is the field's name or holds it as a whole word ("Planned
  start"; `StartDate`, `start_date` and `duedate` count as two words), never from letters inside another word; a date field also needs a
  column that holds dates. A field with no such column says *Not in file*; only
  *Name* must have one. A heading the file has more than once says which one is
  read ("Labels (1 of 3)") or that all are.
- An Excel workbook of several sheets opens on the first one that has rows, and *Sheet* picks another.
- What a plan can't hold is left out and the notes say so: a dependency's lag in days (`2FS +2d`; a plan counts lag in
  steps), a value that isn't one of a custom field's choices, and a number field's value that isn't a number.
- Dates are read one way round per column: if any date in a column starts with
  a number over 12 (`25/03/2027`), the whole column is day first; dates with
  dots (`05.03.2027`) are always day first. A date the import can't be sure of
  (a day that doesn't exist, a bare number, words) is left empty, and an end
  before its start leaves the start empty; the preview's notes count both.
- CSV exports from Azure DevOps, Trello, Asana, Monday and Shortcut are
  recognised by their columns and mapped for you (the preview says which):
  - Azure DevOps: Epics become objectives and Features features, placed by
    *Parent*; *Tags* are labels and the last part of *Iteration Path* the sprint.
    An item on the project alone (`Fabrikam`) is in no sprint, and a part named
    as a PI (`Fabrikam\PI 27.1\Sprint 3`) is the item's PI.
  - Trello: each card is a task, its list its status; label colours are dropped
    and archived cards are done.
  - Asana: *Section/Column* is the status, a completed task is done, *Blocked By*
    links (it names the blocking tasks, as *Parent task* names the parent), and
    a subtask joins its parent's feature.
  - Monday: *Status*, *Person*, *Tags*, and *Timeline* as target start and end.
  - Shortcut: stories under their epic (a feature), *Iteration* as the sprint.
  A status whose name matches one of the plan's own statuses keeps it. The row
  list's *Type* shows the file's own word (an Azure DevOps Epic is "Objective ·
  Epic"), and "Not imported" names only the columns the import doesn't read.
- A long file opens in about a second: 20,000 rows is fine. The list draws the rows in view and the rest as you scroll;
  the counts, *Find*, the filters and *Select all* always cover every row. *Page Down* and *Page Up* move through the
  list a screen at a time with the focus on a row in view, and a screen reader hears each row's place in the whole list. A plan itself gets slow to open from about
  10,000 items, and the notes say so before you import; one that would have more than 40,000 items can't open, so
  *Import* stays off until fewer rows are ticked (*Hide done*, a type, or *Find* and *Unselect shown*).
- A CSV is read by what its bytes are, in every browser the same: UTF-8 (with or without a byte-order mark), UTF-16
  (Excel's "Unicode Text") and, when the file is not UTF-8, Windows-1252, which is what Excel on Windows writes for
  plain "CSV (Comma delimited)". So Zoë, José and Müller keep their letters. The line above the column choices says
  how the file was read; if a Windows-1252 reading shows wrong letters, save the file as "CSV UTF-8" and choose it again.
  A UTF-8 file with a few damaged characters is still read as UTF-8: those show as � and the notes count them.
- A file that isn't what it says is refused in plain words, and nothing is imported: an image or other file that
  isn't text under a `.csv` name, an `.xlsx` that isn't a workbook, a `.json` that isn't a plan file. A CSV that ends
  inside a quoted cell (an export that was cut off) keeps the rows above it, and the notes say how many lines could
  not be read. A plan file whose items have lost their place (edited by hand, or damaged) is repaired as it comes in:
  tasks without their feature and features without their objective go under an objective *Unplaced items*, a
  repeated id is replaced, and links to items that aren't in the file and dates that don't exist are dropped. The
  dialog stays open to say what was repaired; in a backup's list the plan's row says so.
- It also takes a plan `.json` or a full backup `.json` from this app, including
  ones saved before it was renamed from Planner. *Export* (beside *Import* in the sidebar) > *Plan file (JSON)* holds the whole plan, as a
  version from History does: its items, roadmap, Decision log, Risks & issues, statuses, saved filters and shared Grid
  views. Item comments are not in it.
- *Settings* (gear at the foot of the sidebar) > *Plans and storage* > *Back up every plan* saves everything to one JSON file,
  `relyk-chains-backup-YYYY-MM-DD.json`. Importing that file lists its plans first, each with a box: plans already in
  your list start unticked (restoring one makes a second copy), and plans that can't be read are greyed out. *Restore*
  brings back the ticked ones as new plans and says how many came back and which couldn't be read. Plan exports (*Download plan (JSON)*,
  *Download CSV*, a version from History) are named `relyk-chains-<plan name>…`, with the name's letters in any alphabet.
- *Settings* (Plan settings, shared by everyone) > *Item IDs* switches features and tasks from outline
  numbers (`1.2.3`) to their ticket keys (`UDM-123`) everywhere, CSV export
  included. Items without a key keep their number.
- *Settings* > *Ticket link address* (for example
  `https://jira.example/browse/`) makes every ticket key a link to that
  address plus the key, opening in a new tab. An item's *Custom ticket link* takes
  a full URL instead. Only `http://` and `https://` links are made; leave the
  address blank and keys stay plain text.
- *Settings* > *Task box width* fixes the width of the map's
  task bars (they fill their step by default), and *Task box shows* >
  *Ticket key only* shows just each task's ticket key on them. Drag a step's
  right edge on the map to resize just that step (Shift+drag resizes every step
  without its own width; with the edge focused, the arrow keys do it, Shift for
  bigger steps, Alt for every step without its own width); step widths are saved with the plan, so a wide step leaves room for
  dependency lines after fixed-width bars.
- The account menu's *Theme* picks System (follow your computer), Light or
  Dark. It is saved in your browser, not in the plan.

## Moving plans to and from Jira

This route goes through files, so it works on a network with no Jira access.
For a live link that the server keeps in step, see *Integrations*.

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
| Start date, Due date | Target start, Target end |
| Fix Version/s | releases (the first one, if an issue has several) |
| Sprint | sprint (the last one, if an issue was carried over) |
| Issue key | ticket key |
| Description | notes |
| a column named like one of the plan's custom fields, or *Custom field (name)* | that custom field |

Into a new plan, issues with no epic go in a new feature (*Ungrouped* unless
you name it) and epics with no parent in a new objective (named after the
file unless you name it). Before you import, the dialog lists what it will
create and what it will leave out and why, such as Sprint, Priority, estimates
and other link types, which have no place in a plan.

**Choosing rows.** Under the column choices, the dialog lists every row of the
file as the item it will become (objective, feature or task), grouped as in the
plan, with a box to tick. Every row starts ticked; untick the ones to leave
out. Ticking or unticking a feature does the same to its tasks, and a feature
with only some tasks ticked shows a dash. Unticking the last task of a feature
unticks the feature too, unless you ticked the feature yourself. *Find by key or
name*, the file's types (Epic, Story, Bug…) and *Hide done* narrow the list;
while they do, *Select shown* and *Unselect shown* act on the rows shown. *Hide
done* also unticks done rows. A ticked row that depends on an unticked one says so, with
*Also select it*; links to unticked rows are skipped and the summary counts
them. Each row's *Goes under* is a list: pick another feature (for a task) or
objective (for a feature), from the plan or from the file. A ticket key is one
item: a row that repeats the key of a row above it is greyed, says *Repeated
key: not imported*, and the notes count it.

**Importing again.** Choose *Import into* > *This plan* to bring a newer export
into a plan you already have. Items are matched by ticket key (or, for files
the app wrote, by its own id), so they are updated rather than copied. Matched
items take the file's names, owners, dates, status and release, and gain any
new links. They are not moved to another feature or objective, and items that
are not in the file are left alone. A link that would make a loop with the
links already in the plan (A waits on B, B on C, C on A) is left out, and the
notes under the preview name it: "1 link would make a loop and will be skipped:
UDM-11 waits on UDM-22." So is a task that waits on itself.
Into this plan, each row says *New*, *Updates 1.2.3* or *No change*, and *Only
new* unticks and hides the rows already in the plan, so nothing there changes.
A new row whose feature is already in the plan still goes under it, and a new
task that waits on a task already in the plan keeps that link, whether that task
is another row of the file or not in the file at all: a ticket key in *Depends
on* or *Blocks* that no row has is looked up in the plan. One that is in neither
is skipped and counted. The summary and
the message after Import count the items that change, not the ones that only
match ("Nothing to add, nothing to update." when the plan already has the file
as it is; *Import* is then off). A ticket key matched in another case (`udm-11` for UDM-11) stays as
the plan writes it. A task the file moves out of Done loses its actual end, and
one moved back to not started its actual start too, as when you change the
status yourself; an empty Status cell leaves the status as it is. A row whose ticket key is on another kind of item in the plan
(an epic in the file, a task in the plan) says *New: key in use (task)*: it
comes in as a new item unless you untick it.

**Items with the same name.** Into this plan, a ticket key says which item a row
is. Without one, a name does, when the file and the plan each have it once: for a
task or feature in the same place, for a milestone, external item or objective
anywhere. When either has more of that name, a row from the plan's own CSV
download is matched by its outline number (`1.2.3`, `M2`), if the file has as many
as the plan and no row now reads the same as another of them; a row with no number
only by being the same as exactly one of them. Any other row says *Several
match*: nothing is changed or added for it or for new rows under it (*Skipped*),
and a note counts them. To import them, give the items different names, or each
the same ticket key in the plan and in the file. Rows under such an objective or
feature can also be given a place in *Goes under*.

**Adding to a plan.** Into this plan, a feature or objective the file names
goes into the plan's one with the same ticket key, or the same name when only
one has it, wherever it sits; nothing new is made for it. When the file has tasks with
no feature, *Tasks with no feature go in* offers the plan's features first
(the feature selected in the plan, if any, is picked) or a new feature you
name; *Features with no objective go in* does the same for objectives. They
show only when the file has such rows that the plan doesn't have yet, and a
feature or objective the import would only have made to hold rows already in
the plan is not listed. A name that two of the plan's features
share can't be placed on its own: its rows say *Pick a feature* and stay
unticked until you pick one. The summary says where things go, for example
*Will add 12 tasks to 1.2 Source connectors. No objectives or features
created.* One Undo takes the whole import back.

**The map as a picture.** On the Dependency map, *Export* (beside *Import* in the sidebar) has, under *The map as a picture*:
- *Image (PNG)* saves `relyk-chains-<plan name>-map.png`: the whole map, not
  just what's on screen, at twice the screen's sharpness, in the theme you're
  using. *Image, light theme (PNG)* does the same in the light theme, for
  slides and documents.
- *PDF* opens the browser's print with only the map, in the light theme, on
  landscape pages, each headed with the plan name and status date. The map
  keeps close to its screen size, never under 60%, so it stays readable: a tall map runs down as many pages as it
  needs, breaking between rows, and a very wide one across pages too, each
  repeating the row names on the left, even if the last one is part empty. Pick *Save as PDF* as the
  printer.

Both show the map as you see it: collapsed rows stay collapsed, filters,
lines and tags apply. A very large map is saved as a PNG at a lower
sharpness, and one too large for the browser to draw as one image is refused
with a message: export it as a PDF instead, or collapse rows, filter or zoom
out.

**To Jira.** *Export* > *For Jira (CSV)* saves
`relyk-chains-<plan name>-jira.csv` for Jira's CSV importer. Rows come parents
first. *Issue Id* numbers each row and *Parent* holds the parent's Issue Id:
objectives are written as *Initiative*, features as *Epic*, tasks as *Task*.
Each finish-to-start dependency is an *Outward issue link (Blocks)* on the
item that must finish first. Owners go in *Assignee*. Dates go in *Start date*
and *Due date* as `yyyy-MM-dd`, so set that date format in the importer.
Releases go in *Fix Version/s*. In the importer, map *Parent* to Parent and
the Blocks columns to the *Blocks* link. Leave *Issue key* and *Relyk Chains id*
unmapped; they let the app match the file if you import it back. *Status*
holds Jira's kind of status (To Do, In Progress, Done, Blocked); *Relyk Chains
status* beside it holds the status as the plan names it, and *Sprint*, *PI*,
*Actual start* and *Resolved* (the actual end) follow. Map the ones Jira should
take; the app reads them all when the file comes back.

Jira can't hold some of the plan. Those parts are written as follows:

- Steps, lag, start-to-start, finish-to-finish and start-to-finish links,
  link notes and blocked links: listed as text at the end of the description,
  under `-- Relyk Chains --`. They are not Jira links.
- Milestones and external items: plain *Task* rows labelled
  `relyk-milestone` or `relyk-external`, with their team and ticket in the
  description. Importing the file back turns them into milestones and
  external items again.
- Feature and objective status: worked out from their tasks.

**The file back into its own plan.** Importing the "For Jira" file into the
plan it came from (*Import into* > *This plan*) changes nothing: every row says
*No change*, a status of your own and a label with a space included (the file
writes the label `two words` as `two-words`, and the plan keeps its spelling).

**Into a new plan, the "For Jira" file is not a copy.** It brings the tree,
names, owners, statuses, dates, sprint and PI, releases by name, labels and
finish-to-start links. It does not hold, and the dialog's notes say so: an
external item's state (committed, at risk, blocked), team and ticket; a milestone's
target; where milestones and external items sit under a feature; each release's
target, status, date and notes; link types other than finish-to-start, lag,
link notes and blocked links; the External blocker text; a space in a label
(it comes back as a dash); feature colours, pins
and the priority order; and statuses of your own and custom field values when
the plan you import into doesn't have them. To copy a whole plan, use *Export* >
*Plan file (JSON)*.

**The CSV download** (*Export* > *CSV*) is a report for a
spreadsheet, and it can be imported back: the dialog recognises it and reads
its rows as what they are. Milestones, external items and releases come back as
themselves, features and tasks under the rows above them, and each link to the
item it names with its type, lag, blocked state and note. *Ticket key* is a
column of its own, whatever *Item IDs* shows in the first column. It does not
hold the whole plan either: statuses of your own and custom fields the plan you
import into doesn't have, where milestones and external items sit under a feature,
feature colours, pins, the priority order, earliest steps, the Decision log,
Risks & issues, the roadmap and the plan's settings are not in it, and the
dialog's notes say so. Imported into the plan it came from (*This plan*), it
changes only what you changed in the sheet: a milestone or external item under a
feature is found by its name and stays where it is. An import doesn't
change a release the plan has: when one differs in the sheet, a note says which.
*Target text or team* is a milestone's or release's own words for when, or an
external item's team; a CSV from before, where that column is headed *Target*, still
reads.

## Portfolio

*Portfolio*, at the top of the sidebar's list, puts several plans on one timeline:
each plan's objectives, their features and its releases, with how many of
their tasks are done and any late or at-risk flag. A plan's own row shows
the share of its tasks done. A month is never narrower than its label: a
long timeline scrolls sideways under the names, and starts at today when
today would be out of sight. Past ten years or so, the axis names fewer
months. *Plans* picks which plans to show; the pick is
kept in this browser, and *Show every plan* goes back to all of them. With
no plan ticked, or when the plans you picked have since been archived,
deleted or stopped being shared with you, the page says *No plans picked*
rather than showing plans you didn't pick. The page is read only: click a
row to open that item or release in its plan. Plans you can't view never
appear.

## Objectives

With the *Objectives* module on (Settings > Modules; it needs the Calendar),
*Objectives* in the sidebar opens the team's **objectives** for one period.
Pick the period at the top (it starts at the current one); an admin also picks
the team.

**Time level.** Not every team plans in PIs. The team's PM or an admin picks
the level the team sets objectives at, with the *Per PI* list at the top:
*Per PI* (the default), *Per sprint* (the team's sprints on the Calendar),
*Per quarter* or *Per year* (calendar quarters and years). Changing it only
changes which objectives you see: objectives set at another level are kept and
show again when you switch back.

While the team sets objectives per PI, the Calendar's Team tab shows a
one-line summary under each PI (how many objectives, predictability, the
vote's average) with *Open objectives*, which opens the page at that PI.

The team's PM or an admin adds objectives with *Add objective*: a title,
*Committed* or *Stretch*, a planned business value (BV) from 1 to 10, and plan
items linked from any plan. The table lists committed objectives first and
stretch ones under them, each group with its count and planned BV; a bar shows
each objective's planned BV. At the end of the period the PM types each
objective's actual BV straight into its row (Enter saves, Esc puts it back),
and its status shows *Met*, *Partly met* or *Missed*. Click an objective's
title to see or edit its details; click a linked item to open it in its plan.
**Key results** are optional measures under an objective: in its details,
*Add key result* takes a name, the current value and the target. The table
shows, under the objective's title, how many it has and their average
progress; hover it, or Tab to it, for each one's numbers.
**Predictability** shows the actual BV of all objectives as a share of the
planned BV of the committed ones. Stretch objectives add to the actual BV
only, so a team can score over 100%.

Beside them, in its own card (under them on a narrow window), is the team's
**confidence vote**: SAFe's fist of five, one per set of objectives, whatever
the level; the (i) beside its title says what it's for. Once the objectives
are set, everyone on the team picks 1 (no confidence) to 5 (very high) and can
change it while the vote is open; picking your vote again takes it back. The
average, how many chose each value and who voted what update live for
everyone: the vote isn't anonymous. If you vote 1 or 2 you're asked what would
raise your confidence; the whole team sees your answer beside your name and
vote, and the question says so. The PM closes the vote with *Close vote* (and
can reopen it).

## Retrospectives

*Retrospectives* in the sidebar (signed in, when an admin has the module on in
Settings) opens the retro boards.

- **Start one** for a sprint of your team (from the Calendar, when it's on) or
  under any name. *Who can see it* sets who can join: your team (and admins),
  or *Anyone signed in*. Copy the invite link to bring them in; cards show up
  for everyone within a second or two. The link doesn't open a team's retro for
  someone outside the team: start it for *Anyone signed in* to invite a guest.
- **Columns**: *Went well*, *To improve* and *Actions*. Rename one with its
  pencil. The facilitator adds columns, picks each one's colour in its menu,
  and reorders them by dragging a column's grip (or Space on the grip, the arrow
  keys and Space again; or *Move left* and *Move right* in its menu).
- **Hidden cards**: until the facilitator (who started the board) presses
  *Reveal*, you see only your own cards' words. Switch this off in the *Retro*
  menu, where the facilitator also starts a timer.
- **Votes**: everyone has 5 dots to put on the cards that matter most and 3
  holes (a ring, a vote against). *Clear my votes* in the *Retro* menu takes
  all of yours back, so you can give them again; no one else's change.
- **Groups**: drag a card onto another to group them, or onto a column to move
  it. A card's menu does the same without a mouse (*Group with…*, *Move to*).
- **Your own card's words** can be changed: double-click them, or *Edit words*
  in its menu.
- **Actions become tasks**: an action's menu has *Make a plan task…*. Pick the
  plan and the feature; the task shows up there with the retro named in its
  notes. *Undo* in the message takes it back out.
- **Finish retro** keeps the board, read-only, under *Finished*, listed by
  team. The team's next retro shows the actions that aren't done yet at the
  top.

## Standup

*Standup* in the sidebar (signed in, when an admin has the module on in
Settings) shows your team's check-ins for the day.

- **Check in**: what you did yesterday, what you'll do today, what's in your
  way, and how you feel (optional). Do it before the meeting or live in it;
  everyone's check-ins show up within a few seconds. Change it any time that
  day, or up to a week back with the day picker; earlier days only show what
  was written.
- **Whose standup**: your own team's. People on no team share one. An admin
  picks any team, or *No team*, at the top.
- **Who's missing**: the team members who haven't checked in yet are listed
  above the check-ins.
- **Blockers**: type `#` in a blocker to link an item of the plan you have
  open. *Raise as issue* on anyone's blocker adds it as an open issue to the
  Risks & issues of a plan you can edit, linked to those items. Click a linked
  item, or *Issue in …*, to open it in its plan.
- **History**: click a name to see that person's last 30 days, or *Team
  history* for the whole team's.

## Health check

*Health check* in the sidebar shows your team's pulse survey. It is off until
an admin turns it on in *Settings* > *Modules*.

- **Start a round** for one of your team's sprints (when the Calendar is on)
  or under any name. A team has one round open at a time.
- **Answer**: score each statement from 1 (not at all) to 5 (completely). You
  can change your answer until the round is closed. The page shows no one's
  scores: while a round is open the team sees only how many answered, and once
  it is closed only the averages (and only when at least 3 people answered).
  An admin's backup of the team data does contain each person's answers, and
  the page says so where you answer.
- **Close** the round when everyone has answered (whoever started it, the
  team's PM or an admin can). *Close round…* asks first, saying how many of
  the team answered ("2 of 4") and whether that's enough for averages. A
  closed round can be reopened, with its answers, from the trend's *Table*
  (the ⋯ beside the round's name > *Reopen round*, while no other round is
  open); the PM or an admin can delete it there too.
- **Trend**: closed rounds show as a chart, for all questions or one, or as a
  table of each question's average per round. A round answered by fewer than
  3 people has no averages, and the page says why.
- **Questions**: the team's PM (or an admin) changes them with *Questions*;
  the change applies from the next round. The arrows put them in another order.
  A reworded question starts a new trend; the old wording stays in the trend's
  list for the rounds that asked it.

## Ideas

*Ideas* in the sidebar (signed in, when an admin has the module on in
Settings) collects the team's ideas.

- **Add one** with a title, a description and who asked for it (you, unless
  you name someone). It's for your team, or for anyone signed in. Who added it,
  the team's PM or an admin can change those later (*Edit…* in its ⋯ menu) or
  delete it.
- **Vote** with the arrow; the list shows the most votes first. Click again to
  take your vote back.
- **Status**: who added it, the team's PM or an admin sets it to *New*,
  *Considering*, *Planned* or *Declined*. The buttons above the list filter by
  status.
- **Promote to plan** (who added it, the team's PM or an admin) adds it to a plan you can edit, as a task under a
  feature or a feature under an objective, with the idea in its notes. The
  idea turns *Planned* and its button opens the new item.
- **Score** (optional): who can change the idea gives it a RICE or WSJF score
  from its factors, the same formulas as a plan's tasks. The dialog shows the
  score before you save; Confidence is a percent from 0 to 100, Effort and Job
  size are above 0, and the other factors 0 or more. *Highest score* above the
  list puts the scored ideas first.
- **Views**: *List*, *Now · next · later* (a board with a column for ideas
  not sorted yet) and *Value · effort* (a matrix of quick wins, big bets,
  fill-ins and time sinks, with the ideas not scored yet under it). Who may
  change an idea moves it with the pickers on its card: when it's for, or its
  value and effort from 1 to 5 (3 and up counts as high). The page remembers
  the view in this browser.
- **Value and effort, or a score?** Use the matrix's 1 to 5 value and effort
  for quick triage: a fast guess to sort a pile of ideas. Use the Prioritisation
  score (RICE or WSJF) when an idea needs the detailed model; the two are kept
  apart on purpose.

## Dashboard

Behind a sign-in, *Dashboard* (in the sidebar) is a grid of widgets for your
team: the team's velocity, and for any plan you can view its sprint burndown,
cumulative flow, or progress (tasks by status, with how many are blocked or
late). The charts are the same ones Capacity, Metrics and the plan summary
draw, worked out fresh each time you open the page.

- **Add widget** opens a gallery of the widget types; pick one and its plan.
- **Move** a widget by dragging its grip (top right of the card, beside its
  ⋯, shown when you point at or tab into it). With the keyboard, focus the
  grip, press Space, move with the arrow keys (right or down: one place later,
  left or up: one earlier) and press Space again; Escape cancels.
- Each widget's **⋯ menu** sets its size (narrow, wide or full width, and
  tall), opens its **Settings** (title, plan, the flow's time window, the
  burndown's story points or task count), moves it earlier or later
  without dragging, and **removes** it (with Undo).
- Your layout is yours, kept on the server for each team, with a copy in this browser: a change made just before
  a reload or closing the tab is in that copy and is sent the next time the Dashboard opens here. While your layout can't be loaded, the page says so with *Try again*, and nothing can be changed. It starts from
  the team's default; the page's ⋯ menu has **Reset to the team's layout**,
  and the team's PM or an admin can **Make this the team's default**: the same
  widgets, order, sizes, titles and settings, for everyone who hasn't arranged
  their own (with Undo).
- Velocity and the burndown need the Calendar's sprints; the burndown shows
  the team's sprint running today.
- A widget of a plan you can't view says so, and offers to pick another plan.
