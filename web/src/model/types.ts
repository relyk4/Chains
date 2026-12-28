// The model's shapes, as norm() leaves them.
import type { BoardCfg } from './board';
import type { StoryCfg } from './storymap';
import type { ScoreCfg } from './score';
import type { Xref } from '../../../shared/xref';
import type { Rule } from './rules';
import type { PStatus } from './statuses';
import type { Rag } from './report';

export type ItemType = 'obj' | 'feat' | 'task' | 'ms' | 'ext';
export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';
export type View = 'map' | 'grid' | 'gantt' | 'rel' | 'board' | 'backlog' | 'metrics' | 'story';

/** A link's hand-moved route, per piece, in pixels at 100% zoom (normNudge). */
export interface Nudge { x?: number; a?: number; b?: number; y?: number; s?: number; e?: number }

/** One dependency: the item depended on (id), its type, lag in steps and state. */
export interface Link { id: string; type: LinkType; lag: number; st: 'auto' | 'blocked'; note: string; nudge?: Nudge }

/** An objective, feature, task, milestone or external; every field norm() and mk() default. */
export interface Item {
  id: string; type: ItemType; parent: string | null; name: string; owner: string;
  /** todo/doing/done/blocked; for ext pending/committed/atrisk/blocked/delivered. */
  status: string;
  /** A task's custom status (#389, model/statuses.ts) within its status category; absent: the category's first. */
  st?: string;
  deps: Link[]; blocker: string; earliest: number | null; gate: number | null; collapsed: boolean; notes: string;
  /** Release id; '-' opts a task out of its feature's release. */
  rel: string;
  target: string; due: string; startBy: string; startedOn: string; doneOn: string;
  team: string; ref: string; color: string; key: string; url: string;
  /** Import only: a group the import made up rather than read from a row. */
  auto?: boolean;
  /** Milestones and externals (#175): shown at its own row in its group, right after the row with this id ('' for
   * first); with no parent, between objectives. Absent: at the end of its objective or feature, or in its top section. */
  after?: string;
  /** The person in People & teams the owner is (#200), picked in the editor; absent: the owner is text only. */
  ownerId?: number;
  /** Story points (#157), tasks only: 0 to 999 in halves; absent when unset. */
  sp?: number;
  /** The PI and sprint (#336) of a task, feature or milestone: the name as shown, so the plan stays portable (decision
   * 110). Picked from the plan team's Calendar when it has one, else typed; absent when unset. */
  pi?: string; sprint?: string;
  /** Labels (#382): free-form tags, normLabels()'d; absent when none. */
  labels?: string[];
  /** Custom field values (#360) by the plan field's id: text, a number or a YYYY-MM-DD date; absent when none is set. */
  custom?: Record<string, CValue>;
  /** Hashes (shared/hash.ts) of what the last live sync pulled (#360): the description and mapped values by field id.
   * A local value whose hash still matches follows the tracker; one that differs is a local edit and is kept. Hashes,
   * not copies, since every version stores the whole plan. Absent: nothing pulled yet, or all blank.
   * blocked (#667), only on a Blocked task: true, a pull brought it (a tracker status of that name), so it goes when the
   * tracker's does; 'plan', it was set in the plan and a pull keeps it. Absent, on a task from before the mark: the first
   * pull settles it, the tracker's if the tracker says Blocked, else the plan's.
   * twin (#860), only on an item with no ticket key: a pull brought issues it could be, but not surely, so they were
   * added beside it. While one of that name is there, Send changes makes no issue for it or for what is under it.
   * ticket (#565): the ticket it followed when it was given another type; while it has that ticket, a pull leaves it to it. */
  synced?: { ticket?: string; notes?: string; custom?: Record<string, string>; blocked?: true | 'plan'; twin?: true };
  /** Externals only (#380): the item in another plan this one follows; its date and status come from there. */
  xref?: Xref;
  /** Tasks only (#413): how often it repeats; marked done, it gets its next copy, which takes this over. Absent: once. */
  repeat?: Repeat;
  /** Monthly repeats (#413): the day of the month the series started on, kept so a 31st that fell on the 28th goes
   * back to the 31st; absent until a month was shorter. */
  repeatDay?: number;
  /** Monthly repeats with both dates (#620): the day of the month the series' Target start fell on, kept the same way
   * so the start goes back to its own day after a shorter month. Absent: the start's current day. */
  repeatStartDay?: number;
  /** A checklist (#400): steps inside the item, never plan rows; they don't affect scheduling. Absent when empty. */
  check?: CheckItem[];
  /** Time tracking (#401), tasks only, in hours: original estimate, logged so far, and remaining when set by hand
   * (absent: the estimate less what's logged). Each absent when unset. */
  est?: number; logged?: number; left?: number;
}
export interface CheckItem { id: string; t: string; done?: true }
export type Repeat = 'week' | '2weeks' | 'month' | 'sprint';

export type RelStatus = 'planned' | 'active' | 'released';
export interface Release { id: string; name: string; target: string; status: RelStatus; notes: string;
  due?: string;
  gate?: number | null;
}

/** A section header row from rowsVisible(): milestones, externals, or the "Not prioritized" divider. */
export interface HeadRow { id: string; type: 'msh' | 'exth' | 'nph' | 'lane'; /** A collapsed section's items, for rowsVisible() with col. */ hid?: Item[]; /** A swimlane's heading (#399). */ name?: string }
export type Row = Item | HeadRow;
export type TlLanes = 'owner' | 'team';

/** The plan (S), as norm() returns it. sample() and blank() leave some optional fields out. */
export interface Plan {
  title: string; view?: View; relOpen?: boolean; sample?: boolean;
  /** A starter plan (#836, model/starter.ts): the note above it says where its lessons are, until it is dismissed. */
  starter?: true;
  msCollapsed: boolean; extCollapsed?: boolean; relCollapsed?: boolean;
  itemIds?: 'outline' | 'key'; ticketUrl?: string;
  stepW?: Record<string, number>;
  taskW?: number | null; taskLabel?: 'full' | 'key';
  cal: { asof: string };
  tl: { open: boolean; zoom: string; only: boolean;
    /** Gantt swimlanes (#399): tasks grouped by owner or by their Team field; absent: the plan's breakdown. */
    lanes?: TlLanes };
  releases: Release[];
  prio: string[];
  /** fields (#360): each Jira mapping's plan field id, by the mapping's field name, so a renamed field stays linked. */
  sync?: { int?: string; scope?: string; fields?: Record<string, string> } | null;
  items: Item[];
  /** false: don't flag tasks whose owner is out on this plan (#200); absent: flag them. */
  ownerOut?: false;
  /** Grid views shared with everyone who opens the plan (#187); absent: none. */
  gridViews?: GridView[];
  /** The Decision log (#330); absent: none. */
  decisions?: Decision[];
  /** Risks & issues (#328); absent: none. */
  raid?: Raid[];
  /** The plan's custom fields (#360), in the order the editor and Grid show them; absent: none. */
  fields?: CField[];
  /** The Board view's swimlanes and WIP limits (#374), a view field (VIEW_KEYS); absent: no lanes, no limits. */
  board?: BoardCfg;
  /** The Story map's slices and density (#484), a view field (VIEW_KEYS). */
  story?: StoryCfg;
  /** Automation rules (#414), run in the page after each edit; absent: none. */
  rules?: Rule[];
  /** The task statuses (#389), each in a fixed category; absent: the four defaults (statuses.ts DEF_ST). */
  statuses?: PStatus[];
  /** Saved filters shared with everyone who opens the plan (#387); absent: none. Private ones are in the browser. */
  filters?: SFilter[];
  /** The prioritisation scoring model (#388): RICE, WSJF or weighted fields, and its sources; absent: no score. */
  score?: ScoreCfg;
  /** The High-level roadmap (#397): one per plan for now; absent: none drawn yet. */
  roadmap?: Roadmap;
  /** How the roadmap is viewed (#397), a view field (VIEW_KEYS): its scale, range and folded lanes; absent: months, fit. */
  rmView?: RmView;
}

/** What a roadmap entry is: a phase bar; a release, milestone, external dependency or decision (★) marker; or, drawn
 * on the roadmap only (#554), a free symbol, a text note or a line. */
export type RmKind = 'bar' | 'rel' | 'ms' | 'ext' | 'dec' | 'sym' | 'text' | 'line';
export type RmZoom = 'day' | 'week' | 'month' | 'quarter' | 'year';
/** A bar's outline (#554). */
export type RmBarShape = 'arrow' | 'rect' | 'round';
/** A marker's or symbol's shape (#554). */
export type RmSymShape = 'diamond' | 'circle' | 'square' | 'tri' | 'tri-down' | 'star' | 'arrow-up' | 'arrow-down';
/** How a bar or symbol is filled (#554): its colour, diagonal stripes, only its outline, or fading out to the right. */
export type RmFill = 'solid' | 'hatch' | 'outline' | 'fade';
/** Where an entry's name goes (#554); absent: in a bar when it fits, else above it; under a marker. */
export type RmLabelAt = 'in' | 'above' | 'below' | 'right' | 'none';
export type RmDash = 'solid' | 'dashed' | 'dotted';
/** A line's arrowheads (#554): none, at its end, or at both ends. */
export type RmEnds = 'none' | 'end' | 'both';
/** A stakeholder category (#397): its own grouping, separate from objectives. color: a PAL hex; fill: its band's
 * background (#554), a hex; absent: the plain stripes. h: its height in pixels set by hand (#554), the least it is:
 * it still grows to hold its entries; absent: as tall as they need. */
export interface RmLane { id: string; name: string; color: string; fill?: string; h?: number }
/**
 * One roadmap entry. links: the plan ids it follows (a bar: objectives and features; a marker: one milestone,
 * external, release or decision); absent: roadmap-only, stored here and nowhere else (symbols, text and lines always
 * are). label: the name (a text note's text), or for a linked entry an override ('' follows the plan). start/end: its
 * own dates (a bar's or line's span; a marker, symbol or note uses start); a linked entry keeps the last ones it had,
 * drawn if its item goes. rag: set by hand (a linked one's override). was: the linked name when it was linked, shown
 * once the item is deleted. team, ref, xs: a roadmap-only external's; dec, from: a decision's state (roadmap-only) and
 * who it's needed from; a decision's `start` is when it's needed by, its own even when linked while it stays open
 * (#571: the Decision log's date is when it was made). done: a roadmap-only release is out or a milestone reached (#571).
 * short: a release's, milestone's, external's or decision's name as the chart draws it (#571), where room is tight;
 * its whole name stays in the key dates list, its tooltip and for screen readers (absent: the name, cut when long).
 * How it looks (#554), every field optional: y, its top in CSS pixels from its lane's top, placed by hand (absent:
 * stacked automatically; a line's start, y2 its end); h, its size in pixels (a bar's height, a symbol's, a note's
 * text, a line's width); color (a bar's always set), ink (its name's colour), shape, fill, lp (where its name goes;
 * absent: in a bar that has the room, else above it; beside a marker or symbol, #571),
 * dates (its dates under its name; for a release, milestone, external or decision the whole second line, #571: its
 * day and what the plan says of it, left off the chart unless asked for), z (its layer: higher draws on top), dash
 * and ends (a line's).
 */
export interface RmEntry {
  id: string; lane: string; kind: RmKind; label: string; start: string; end: string;
  links?: string[]; color?: string; rag?: Rag; was?: string;
  team?: string; ref?: string; xs?: string; dec?: 'open' | 'decided'; from?: string; done?: true; short?: string;
  y?: number; y2?: number; h?: number; ink?: string; shape?: RmBarShape | RmSymShape; fill?: RmFill; lp?: RmLabelAt;
  dates?: true; z?: number; dash?: RmDash; ends?: RmEnds;
}
/** An arrow from one roadmap entry to another (#554), following both when they move. route: a right angle (elbow,
 * the default), straight, or down from the start of `from` and across to `to` (a tree). leg: the day its upright leg
 * stands on, moved by hand (absent: where `from` ends, or starts for a tree). */
export interface RmArrow { id: string; from: string; to: string; color?: string; dash?: RmDash; route?: 'elbow' | 'straight' | 'down'; leg?: string }
/** The plan's roadmap: lanes in order, entries and the arrows between them; rag: the header's overall status set by
 * hand (absent: the worst of the entries shown). How it's viewed is RmView. */
export interface Roadmap { lanes: RmLane[]; entries: RmEntry[]; arrows?: RmArrow[]; rag?: Rag }
/** The roadmap's view (#397): the time scale, the visible range (null: fit the entries, at most ten years) and the
 * folded lanes' ids. Browsing it never makes a new revision. */
export interface RmView { zoom: RmZoom; range: { from: string; to: string } | null; folded?: string[] }

/** A saved filter (#387): a name and a query in the shared language (shared/search.ts). */
export interface SFilter { id: string; name: string; q: string }

export type CFieldType = 'text' | 'number' | 'date' | 'select';
/** A custom field on plan items (#360): its name, kind of value and, for select, the choices. */
export interface CField { id: string; name: string; type: CFieldType; options?: string[] }
export type CValue = string | number;

export type RaidType = 'risk' | 'assumption' | 'issue' | 'dependency';
export type RaidStatus = 'open' | 'closed';
/** A risk's ROAM answer (#328); none yet: still open. */
export type Roam = 'resolved' | 'owned' | 'accepted' | 'mitigated';
export type Level = 'low' | 'medium' | 'high';
/** One entry of the Risks & issues log (#328). likelihood and roam apply to risks; items: the plan items it concerns;
 * archived (#355): put away, out of the log's default list, the flags, search and the Status report. */
export interface Raid {
  id: string; type: RaidType; title: string; owner: string; due: string; impact: Level | ''; likelihood: Level | '';
  status: RaidStatus; roam?: Roam; notes: string; items: string[]; archived?: true;
}

export type DecStatus = 'proposed' | 'decided' | 'superseded';
/** One entry of the Decision log (#330). items: the plan items it concerns; supersededBy: the decision that replaced it;
 * archived (#355) as on a RAID entry. */
export interface Decision {
  id: string; title: string; date: string; by: string; decision: string; why: string; options: string;
  status: DecStatus; items: string[]; supersededBy?: string; archived?: true;
}

export type GVGroup = 'tree' | 'none' | 'owner' | 'status' | 'rel' | 'step' | 'pi' | 'sprint' | 'label';
/** A Grid view's filters (#187); each one set narrows the rows, and they combine. */
export interface GVFilt {
  status?: string[]; type?: ItemType[]; owner?: string[]; rel?: string[]; under?: string[]; pi?: string[]; sprint?: string[]; label?: string[];
  /** The plan's own statuses (#389) by id: tasks in one of them; other items don't match. */
  st?: string[];
  /** A query (#387, shared/search.ts) rows must match. */
  q?: string;
  due?: 'overdue' | 'week' | '2w' | 'range' | 'none'; from?: string; to?: string; flags?: string[]; text?: string;
}
/** A saved Grid view (model/gridView.ts): the columns shown in order (Name first) with any width, up to three sort keys. */
export interface GridView {
  id: string; name: string; cols: { k: string; w?: number }[]; sort: { k: string; dir: 'asc' | 'desc' }[];
  /** wrap: the Notes column's Wrap (#184) for this view; absent, the per-browser setting applies. */
  filt: GVFilt; group: GVGroup; wrap?: boolean; dense?: boolean;
}

/** One task's, milestone's or external's dates and lateness (calc()). */
export interface DateFlags {
  due?: number | null; sb?: number | null; ls?: number; od?: number; fl?: number; sl?: number; rk?: number; their?: boolean;
  rkBy?: { id: string; pd: number; d: number; kind: 'start' | 'due' }[];
}

/** An objective's or feature's dates (#557, model/grpDates.ts): its own Target start and end (sb, due), the span its
 * tasks roll up to (from: the earliest start, startedOn else startBy; to: the latest end, doneOn when done else due),
 * its Actual start and end (#562; afrom: the earliest startedOn; ato: the latest doneOn, only once every task is done)
 * and whether every task is done. Flags: od, days past its Due while not done; run, days its tasks run past its Due; fl,
 * days a done one finished after it; rk, the open tasks due within GRP_WARN days before it. */
export interface GrpDates { sb: number | null; due: number | null; from: number | null; to: number | null; afrom: number | null; ato: number | null; done: boolean; od?: number; run?: number; fl?: number; rk?: string[] }

/** A release's progress (relStats()), with calc()'s dates added. */
export interface RelStat {
  r: Release; ts: Item[]; ids: Set<string>; todo: string[]; up: string[]; ms: string[]; xt: string[]; need: Set<string>;
  done: number; blk: number; land: number; at: number; feats: string[];
  due?: number | null; after?: Item[]; xlate?: string[]; od?: number; rk?: number;
}

/** Computed results (C). */
export interface Computed {
  map: Record<string, Item>; kids: Record<string, Item[]>;
  code: Record<string, string>; lbl: Record<string, string>; order: Item[]; feats: Item[]; mss: Item[]; exts: Item[];
  step: Record<string, number>; succ: Record<string, string[]>; succL: Record<string, { n: Item; l: Link }[]>;
  eff: Record<string, string>; warn: Record<string, Link[]>; chain: Record<string, boolean>; N: number;
  crit: Set<string>; critE: Set<string>;
  isT(id: string): boolean; isM(id: string): boolean; isX(id: string): boolean; isP(id: string): boolean; isN(id: string): boolean;
  done(id: string): boolean; started(id: string): boolean; sat(l: Link): boolean;
  links(n: Item): Link[]; own(n: Item): Link[];
  relOf: Record<string, string>; rank: Record<string, number>;
  minOf(id: string): number; whyMin(id: string): string;
  refC: Map<string, Item>; refK: Map<string, Item>;
  rel: RelStat[]; fs: Set<string> | null; hr: Set<string> | null;
  T: number; df: Record<string, DateFlags>; endOf(id: string): number | null; lateUp: Record<string, string[]>;
  /** Every objective's and feature's dates and flags (#557). */
  gd: Record<string, GrpDates>;
}

/** The status filter: statuses hidden, and whether the map closes up empty steps. */
/** owner: only tasks whose owner is out (#200). owners: only tasks with these owners ('' is no owner); teams: only
 * tasks whose owner is in these teams (#333). labels (#382): only tasks with any of these labels ('' is none). sts (#389): only tasks in these of the plan's statuses. q (#387): a query (shared/search.ts) the tasks, milestones and externals shown match. mine, My work (#333): true, the signed-in person's items; text, the
 * owner picked without a sign-in. Either way their predecessors show too. sprints (#552): only tasks whose own sprint
 * is one of these ('' is none). */
/** hide: the task states hidden; stuck: tasks that are held up show all the same (the Blocked and waiting pick). */
export interface Flt { hide: string[]; compact: boolean; stuck?: true; owner?: boolean; owners?: string[]; teams?: number[]; mine?: true | string; labels?: string[]; sts?: string[]; q?: string; sprints?: string[];
  /** Releases (a task's own or its feature's, '' for none) and features, by id (#744). */
  rels?: string[]; feats?: string[] }
/** A person from People & teams, for the owner, team and My work filters (#333). */
export interface WhoP { id: number; name: string; login: string; team_id: number | null }
/** Everyone People & teams lists, and the signed-in person; null without a sign-in. */
export interface Who { people: readonly WhoP[]; me: WhoP }

/** View state the model functions read. */
export interface ViewCtx {
  sel: string | null; selRel: string | null; focus: string | null; flt: Flt; view: View;
  relHide: string | null; relPage: string | null;
  /** The tasks whose owner is out, for the filter (#200). */
  oo?: ReadonlyMap<string, string>;
  /** Owner out is on for the plan; a saved Owner out filter is off otherwise. */
  ooOn?: boolean;
  /** People & teams (#333), for the team and My work filters. */
  who?: Who | null;
}
