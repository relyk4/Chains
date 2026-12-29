# Relyk Chains

Relyk Chains helps you plan work that depends on other work. You lay out
objectives, features and tasks, link what must finish before what, and see the
order, the dates and the risks in one place.

It runs entirely on your own computer or your own server. It never needs the
internet, so it works on closed and classified networks.

## Start it

1. **Get the file** for your computer from whoever runs Relyk Chains for
   you. It is one file with nothing else to install. On a closed network,
   carry it across on a USB stick.

   | Computer | File |
   |---|---|
   | Windows | `relyk-chains-windows-x64.exe` |
   | Mac with Apple chip (M1 and later) | `relyk-chains-darwin-arm64` |
   | Mac with Intel chip | `relyk-chains-darwin-x64` |
   | Linux | `relyk-chains-linux-x64` (or `-linux-arm64` on ARM) |

2. **Let it run** (once):
   - **Mac or Linux**: open a terminal in the folder and type
     `chmod +x ` followed by the file name, then Enter.
   - **Mac**: the first time, right-click the file and choose *Open*, then
     *Open* again. Or, in the terminal:
     `xattr -d com.apple.quarantine <file name>`.
   - **Windows**: if a blue "Windows protected your PC" box appears, choose
     *More info* > *Run anyway*.
3. **Run it.** On Windows, double-click the file. On a Mac or Linux, type `./`
   followed by the file name in the terminal, then Enter.
4. **Open** http://localhost:8080 in your browser. Leave the program running
   while you work.

The first time, the page opens a small *starter plan*: each of its tasks is a
short lesson, with what to try in its notes. For a bigger example that shows
every feature, open *Settings* (the gear at the foot of the left sidebar),
then *Plans and storage* > *New sample plan*.

IT can also run it in Docker: see [Run it in Docker](docs/HOSTING.md#run-it-in-docker).

## A quick tour

A plan has seven views of the same data. Switch between them at the top.

- **Dependency map**: the main view. Work is laid out in *steps* (what can
  happen first, second, third) with arrows for what waits on what.
- **Grid**: every item as a row, like a spreadsheet, to edit many at once.
- **Gantt**: items as bars on a calendar, for the dates. A task's outline is
  its target dates and the fill its actual ones, so work that runs past its
  target end shows at a glance. *View* > *By owner* or *By team*
  puts the tasks in a swimlane per owner or team. Lines join each milestone
  and external dependency to its tasks, orange where the dates conflict.
  *View* > *Suggest dates…* proposes dates for open tasks from their estimates, owners
  and dependencies.
- **Releases**: what ships in each release, and whether it is on track. A
  release's page forecasts when it finishes at its recent pace.
- **Board**: tasks as cards in a column per status, for a sprint or the whole
  plan; drag a card to change its status.
- **Backlog**: the unfinished tasks as one ranked list, a section per upcoming
  sprint plus *Unplanned*; drag to rank and plan, edit points, owner and sprint in
  the row.
- **Metrics**: cumulative flow, cycle and lead time, and throughput per week,
  worked out from the plan's history.

*Scenarios* are draft copies of a plan for what-ifs: compare one with the live
plan, then apply it or discard it.

When your team signs in (see [Signing in and teams](#signing-in-and-teams)),
these appear too:

- **People & teams**: who is on which team, and who is its project manager
  (PM).
- **Calendar**: the team's time out of office, holidays and sprints, on one
  calendar.
- **Time off**: each person's paid time off (PTO) balance, what they have
  booked, and what is left, and their days off month by month in hours. When
  the hours drift from HR's, *Reconcile with Unanet…* (the tab's *More* menu)
  takes Unanet's People Accrual Summary as CSV, shows each person's hours
  against the balance here, and sets the ones that differ.
- **Capacity**: how many story points each person can take on in a sprint,
  once their time off is counted. *Story points* are the team's estimate of
  how big a task is.
- **Workload**: each person's story points assigned in the team's plans, sprint by
  sprint, against what they have available.
- **Scrum poker**: the team estimates stories together, live; agreed points go
  straight onto the plan's tasks.
- **Retrospectives**: a live board per team and sprint; actions become plan
  tasks, and finished retros are kept.
- **Standup**: a daily check-in per person (yesterday, today, blockers, mood)
  seen by the team; blockers can become issues on a plan.
- **Health check** (off until an admin turns it on): a recurring pulse survey
  per team, scored 1 to 5, with the trend per sprint.
- **Ideas**: a team's ideas with votes and a status; promote one into a plan
  as a task or feature.

Every change is saved on its own. *History* lists every version and who
changed what; any version can be brought back. *Import* reads Excel, CSV and
Jira, Smartsheet, Azure DevOps, Trello, Asana, Monday or Shortcut exports. More in [Using Relyk Chains](docs/GUIDE.md).

## Where your data lives

Everything is in one file, `planner.db`, in a folder called `data` next to the
program. Plans, every version and the change log are all in it.

- The program copies that file into `data/backups/` once a day and keeps the
  last 14 daily copies.
- To make a copy you can keep anywhere: *Settings* > *Plans and storage* >
  *Back up every plan*. It saves one file you can *Import* later.
- To move to another computer, copy the whole `data` folder while the program
  is stopped.

## Signing in and teams

On your own computer there is no sign-in: set *Your name* in the menu at the
foot of the sidebar, and History shows it with each change.

On a shared team server, IT puts a sign-in page in front of Relyk Chains (for
example your company's single sign-on). Then everyone appears under their own
name. An admin creates teams, and each team's PM adds people, keeps the
calendar and plans sprints. A plan can belong to a team, but anyone signed in
can open it.

## Getting help

- Press **?** in the app for the keyboard shortcuts, and **Ctrl+K** (**⌘K** on
  a Mac) to search for any command, or for an item and what you can do with it.
- Found a problem or want something new? Open an issue on
  [GitHub](https://github.com/relyk4/Chains/issues/new/choose), or ask whoever
  runs your server.

## For IT and developers

- [Running and hosting](docs/HOSTING.md): checking the download, running it
  as a service, Docker, every command-line option and environment variable
  ([reference](docs/HOSTING.md#options)), backups, sharing with a team,
  sign-in through a proxy, integrations with Jira, GitHub and GitLab,
  and building from source.
- [Team server with Keycloak sign-in](docs/KEYCLOAK.md): a shared server,
  step by step.
- [HTTP API](docs/API.md): every endpoint the page and scripts use.
- [Using Relyk Chains](docs/GUIDE.md): versions, import and export, and
  moving plans to and from Jira by file.
- [AGENTS.md](AGENTS.md): the guide for contributors, people and coding
  agents alike. Then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
  [docs/DECISIONS.md](docs/DECISIONS.md) and [docs/BACKLOG.md](docs/BACKLOG.md).
