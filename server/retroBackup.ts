// Retrospectives in the admin's team-data backup (#329): each board by its id, its team by name, its sprint by team and
// dates, and people (who started it, who wrote each card and comment, who put each dot and hole) by sign-in id, so a restore on another
// server finds them. A restore only adds boards whose id isn't there; it never changes one.
import type { Database } from "bun:sqlite";
import { ID } from "../shared/dashboard";
import { PROMPT_LEN } from "../shared/retro";
import { isDict, loads, txt, type Dict } from "./compat";
import { COLS, COMMENT_LEN, DOTS, DOWNS, MAX_CARDS, MAX_COLS, MAX_COMMENTS, TONES, type Card, type Carried, type ColId, type Data, type TaskRef } from "./retroCards";

/** Every board for the export. */
export function exportRetros(con: Database): Dict[] {
  const login = new Map((con.query("SELECT id, login FROM people").all() as { id: number; login: string }[]).map(p => [p.id, p.login]));
  const rows = con.query(`SELECT r.*, t.name team, s.start s_start, s."end" s_end FROM retros r LEFT JOIN teams t ON t.id=r.team_id
    LEFT JOIN sprints s ON s.id=r.sprint_id ORDER BY r.created`).all() as Dict[];
  return rows.map(r => {
    const d = loads(r.data as string) as Data;
    return { id: r.id, name: r.name, team: r.team ?? null, sprint: r.s_start ? { start: r.s_start, end: r.s_end } : null, created: r.created,
      created_by: login.get(r.created_by as number) ?? null, finished: r.finished, archived: r.archived ?? null, by_name: d.by_name, cols: d.cols, hidden: d.hidden, revealed: d.revealed,
      cards: d.cards.map(({ by, votes, downs, comments, ...c }) => ({ ...c, by: login.get(by) ?? null, votes: votes.map(v => login.get(v)).filter(v => v !== undefined),
        downs: (downs ?? []).map(v => login.get(v)).filter(v => v !== undefined),
        comments: (comments ?? []).map(({ by: cb, ...m }) => ({ ...m, by: login.get(cb) ?? null })) })),
      carried: d.carried };
  });
}

const MADE = ["parent", "name", "owner", "status", "notes"] as const;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const task = (v: unknown): TaskRef | null => {
  if (!isDict(v)) return null;
  const t = { plan: txt(v.plan, 64), plan_name: txt(v.plan_name, 200), item: txt(v.item, 64), feature: txt(v.feature, 200) };
  if (!ID.test(t.plan) || !ID.test(t.item)) return null;
  // Only the fields the retro writes, as short strings: Undo compares them with the task.
  const m = v.made;
  return isDict(m) ? { ...t, made: Object.fromEntries(MADE.map(k => [k, txt(m[k], 200)])) } : t;
};
const isCol = (v: unknown): v is ColId => typeof v === "string" && ID.test(v);
const list = (v: unknown) => (Array.isArray(v) ? v.filter(isDict) : []);

/** What a restore needs from teamdata.ts: lookups by what stays the same across servers. */
interface Lookups { teamId(name: unknown): number | null; personId(login: unknown): number | null; sprintId(team: number | null, start: string | null, end: string | null): number | null; skip(): void }

/** Add the file's boards that aren't here; returns how many it added. A board whose team, sprint or starter isn't here
 * (or that doesn't look like a board) is skipped. */
export function restoreRetros(con: Database, items: unknown, ctx: Lookups): number {
  let added = 0;
  for (const x of list(items)) {
    if (typeof x.id !== "string" || !ID.test(x.id)) { ctx.skip(); continue }
    if (con.query("SELECT 1 FROM retros WHERE id=?").get(x.id)) continue;
    const team = x.team === null ? null : ctx.teamId(x.team), by = ctx.personId(x.created_by), name = txt(x.name, 120), created = num(x.created);
    const sp = isDict(x.sprint) ? ctx.sprintId(team, typeof x.sprint.start === "string" ? x.sprint.start : null, typeof x.sprint.end === "string" ? x.sprint.end : null) : null;
    // Columns since #359 are any the facilitator made, Actions always among them; older files have the three fixed ones.
    // A column id twice keeps the first.
    const cols = list(x.cols).filter((c, i, all) => isCol(c.id) && all.findIndex(k => k.id === c.id) === i)
      .map(c => ({ id: c.id as ColId, name: txt(c.name, 60) || COLS.find(k => k[0] === c.id)?.[1] || "", ...(Number.isInteger(c.tone) && (c.tone as number) >= 1 && (c.tone as number) <= TONES ? { tone: c.tone as number } : {}),
        ...(typeof c.prompt === "string" && txt(c.prompt, PROMPT_LEN) ? { prompt: txt(c.prompt, PROMPT_LEN) } : {}) })).filter(c => c.name).slice(0, MAX_COLS);
    if ((x.team !== null && team === null) || (isDict(x.sprint) && sp === null) || by === null || !name || created === null || !cols.some(c => c.id === "actions")) { ctx.skip(); continue }
    // Dots past each person's DOTS (holes past DOWNS) are dropped, counted across the board in card order.
    const tally = (max: number) => {
      const used = new Map<number, number>();
      return (v: unknown) => (Array.isArray(v) ? v : []).map(l => ctx.personId(l)).filter((p): p is number => {
        if (p === null || (used.get(p) ?? 0) >= max) return false;
        used.set(p, (used.get(p) ?? 0) + 1);
        return true;
      });
    };
    const dots = tally(DOTS), downs = tally(DOWNS);
    const cards: Card[] = list(x.cards).filter(c => cols.some(k => k.id === c.col) && typeof c.id === "string" && ID.test(c.id) && txt(c.text, 500)).slice(0, MAX_CARDS).map(c => ({
      id: c.id as string, col: c.col as ColId, text: txt(c.text, 500), by: ctx.personId(c.by) ?? 0, by_name: txt(c.by_name, 200),
      votes: dots(c.votes), downs: downs(c.downs),
      comments: list(c.comments).filter(m => typeof m.id === "string" && ID.test(m.id) && txt(m.text, COMMENT_LEN)).slice(0, MAX_COMMENTS)
        .map(m => ({ id: m.id as string, by: ctx.personId(m.by) ?? 0, by_name: txt(m.by_name, 200), text: txt(m.text, COMMENT_LEN), at: num(m.at) ?? created })),
      group: typeof c.group === "string" && ID.test(c.group) ? c.group : null, task: task(c.task), owner: txt(c.owner, 80) }));
    const carried: Carried[] = list(x.carried).filter(c => typeof c.id === "string" && txt(c.text, 500)).slice(0, 50)
      .map(c => ({ id: c.id as string, text: txt(c.text, 500), from: txt(c.from, 120), owner: txt(c.owner, 80), task: task(c.task) }));
    const data: Data = { by_name: txt(x.by_name, 200), cols, hidden: x.hidden === true, revealed: x.revealed !== false, ends: null, cards, carried };
    const finished = num(x.finished);
    con.query("INSERT INTO retros(id, name, team_id, sprint_id, created, created_by, finished, archived, rev, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)")
      .run(x.id, name, team, sp, created, by, finished, finished === null ? null : num(x.archived), JSON.stringify(data));
    added++;
  }
  return added;
}
