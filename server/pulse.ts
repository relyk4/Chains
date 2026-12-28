// Team health check (#405, decision 138): a recurring pulse survey per team. A round asks the team's questions (a few,
// each scored 1 to 5); each person answers once and may change it until the round is closed; results are only the
// averages and how many answered, and only once closed, so nobody's scores are shown. Closed rounds make the trend,
// one per sprint when started for a Calendar sprint. Off until an admin turns it on (the owner's choice). Live like
// Retrospectives (decision 92): GET /api/pulse?rev=N answers {rev, unchanged: true} until something changed.
import type { Database } from "bun:sqlite";
import { DUP_QUESTION, dupQuestion, MAX_QUESTIONS, MIN_ANSWERS, QUESTION_LEN, uniqueQuestions } from "../shared/pulse";
import { can, canSee, type Person } from "./access";
import { latest } from "./changes";
import { head, isDict, loads, now, strip, type Dict } from "./compat";
import { moduleOn } from "./modules";
import { display } from "./people";
import { err, type Reply } from "./routes";
import { sprintById, sprintTitle } from "./sprints";

export const PULSE_SCHEMA = `
CREATE TABLE IF NOT EXISTS pulse_questions(team_id INTEGER PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pulse_rounds(
  id TEXT PRIMARY KEY, team_id INTEGER NOT NULL, sprint_id INTEGER, name TEXT NOT NULL, created REAL NOT NULL,
  created_by INTEGER NOT NULL, closed REAL, questions TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_pulse_rounds_team ON pulse_rounds(team_id, closed);
CREATE TABLE IF NOT EXISTS pulse_answers(round_id TEXT NOT NULL, person_id INTEGER NOT NULL, scores TEXT NOT NULL, at REAL NOT NULL,
  PRIMARY KEY(round_id, person_id));
`;

/** A team's questions until its PM changes them. */
export const DEFAULT_QUESTIONS = ["We deliver work we're proud of", "Our pace is sustainable", "We're learning and getting better",
  "We help each other", "We enjoy working together"];
export const ROUNDS_MAX = 50;
const ID = /^[\w-]{1,64}$/;

interface Round { id: string; team_id: number; sprint_id: number | null; name: string; created: number; created_by: number; closed: number | null; questions: string }

const START = Math.floor(now() * 1000);
let bumps = 0;
const rev = (con: Database) => START + bumps + latest(con);

const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");
const teamName = (con: Database, id: number) => (con.query("SELECT name FROM teams WHERE id=?").get(id) as { name: string } | null)?.name ?? null;
const sprintName = (con: Database, id: number | null) => { const s = id === null ? null : sprintById(con, id); return s ? sprintTitle(s) : null };
/** Questions as stored: well-formed, at most MAX_QUESTIONS; null when there are none. */
const questionList = (v: unknown): string[] | null => {
  const qs = (Array.isArray(v) ? v : []).map(q => txt(q, QUESTION_LEN)).filter(Boolean).slice(0, MAX_QUESTIONS);
  return qs.length ? qs : null;
};
export function questionsOf(con: Database, team: number): string[] {
  const r = con.query("SELECT data FROM pulse_questions WHERE team_id=?").get(team) as { data: string } | null;
  // A list saved before repeats were refused (#681) is asked, and offered for editing, without them.
  return uniqueQuestions((r && questionList(loads(r.data))) ?? DEFAULT_QUESTIONS);
}
/** Scores sent for n questions: whole numbers 1–5, one per question. */
const scoresArg = (v: unknown, n: number) => (Array.isArray(v) && v.length === n && v.every(s => Number.isInteger(s) && (s as number) >= 1 && (s as number) <= 5) ? v as number[] : null);

/** Each question's average to one decimal (null when nobody answered) and how many answered. */
function results(con: Database, r: Round): { answers: number; scores: (number | null)[] } {
  const qs = loads(r.questions) as string[], rows = con.query("SELECT scores FROM pulse_answers WHERE round_id=?").all(r.id) as { scores: string }[];
  const sums = qs.map(() => 0);
  for (const a of rows) (loads(a.scores) as number[]).forEach((s, i) => { if (i < sums.length) sums[i]! += s });
  return { answers: rows.length, scores: sums.map(s => (rows.length ? Math.round(s / rows.length * 10) / 10 : null)) };
}

function roundJson(con: Database, r: Round, me: Person): Dict {
  const mine = con.query("SELECT scores FROM pulse_answers WHERE round_id=? AND person_id=?").get(r.id, me.id) as { scores: string } | null;
  const res = results(con, r), by = con.query("SELECT login, name, proxy_name FROM people WHERE id=?").get(r.created_by) as { login: string; name: string | null; proxy_name: string | null } | null;
  return { id: r.id, name: r.name, sprint_id: r.sprint_id, sprint: sprintName(con, r.sprint_id), created: r.created, closed: r.closed, by_name: by ? display(by) : "",
    questions: loads(r.questions), answers: res.answers, mine: mine ? loads(mine.scores) : null,
    // Averages only once closed and with at least MIN_ANSWERS answers: fewer would give people away.
    scores: r.closed === null || res.answers < MIN_ANSWERS ? null : res.scores, can_close: r.created_by === me.id || can(me, "team", { team_id: r.team_id }) };
}

/** ?team=<id>, else your own; someone who can't see the team gets 404. */
function teamArg(con: Database, me: Person, v: unknown): number | Reply {
  const id = v === undefined || v === "" || v === null ? me.team_id : Number(v);
  if (id === null) return err(400, "Health checks are per team; you're not on one");
  if (!Number.isInteger(id) || !teamName(con, id) || !canSee(me, { team_id: id })) return err(404, "Team not found");
  return id;
}

function listJson(con: Database, me: Person, team: number): Dict {
  const rows = con.query("SELECT * FROM pulse_rounds WHERE team_id=? ORDER BY created DESC LIMIT ?").all(team, ROUNDS_MAX + 1) as Round[];
  const open = rows.find(r => r.closed === null);
  // team_size: who can answer, so a round's count reads "2 of 4 answered" (#680).
  const size = (con.query("SELECT COUNT(*) n FROM people WHERE team_id=?").get(team) as { n: number }).n;
  return { rev: rev(con), team_id: team, team: teamName(con, team), team_size: size, questions: questionsOf(con, team), can_manage: can(me, "team", { team_id: team }),
    open: open ? roundJson(con, open, me) : null, rounds: rows.filter(r => r.closed !== null).slice(0, ROUNDS_MAX).map(r => roundJson(con, r, me)) };
}

function start(con: Database, me: Person, b: Dict, t: number): Reply {
  let team: number, sprint: number | null = null, name = txt(b.name, 120);
  if (b.sprint_id !== undefined && b.sprint_id !== null) {
    if (!moduleOn(con, "calendar")) return err(400, "Sprints come from the Calendar, which is off; name the round instead");
    const s = typeof b.sprint_id === "number" ? sprintById(con, b.sprint_id) : null;
    if (!s || !canSee(me, { team_id: s.team_id })) return err(404, "Sprint not found");
    team = s.team_id; sprint = s.id; name ||= sprintTitle(s);
  } else {
    const tm = teamArg(con, me, b.team_id);
    if (Array.isArray(tm)) return tm;
    team = tm;
  }
  if (!name) return err(400, "Name the round");
  if (con.query("SELECT 1 FROM pulse_rounds WHERE team_id=? AND closed IS NULL").get(team)) return err(409, "The team has a round open; close it first");
  const id = newId();
  con.query("INSERT INTO pulse_rounds(id, team_id, sprint_id, name, created, created_by, closed, questions) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)")
    .run(id, team, sprint, name, t, me.id, JSON.stringify(questionsOf(con, team)));
  bumps++;
  return [listJson(con, me, team), 201];
}

/** /api/pulse…: null for other paths. The caller has checked the module is on. */
export function routePulse(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "pulse") return null;
  if (!me) return err(404, "Health checks need a sign-in proxy (--trust-user-header)");
  const t = now();
  if (p.length === 1 && method === "GET") {
    if (q.get("rev") === String(rev(con))) return [{ rev: rev(con), unchanged: true }, 200];
    const team = teamArg(con, me, q.get("team"));
    return Array.isArray(team) ? team : [listJson(con, me, team), 200];
  }
  if (p.length === 1 && method === "POST") return start(con, me, b, t);
  if (p.length === 2 && p[1] === "questions" && method === "PUT") {
    const team = teamArg(con, me, b.team_id);
    if (Array.isArray(team)) return team;
    if (!can(me, "team", { team_id: team })) return err(403, "Only the team's PM or an admin can change its questions");
    if (!Array.isArray(b.questions)) return err(400, "questions must be a list");
    const qs = questionList(b.questions);
    if (!qs) return err(400, "Ask at least one question");
    if (b.questions.length > MAX_QUESTIONS) return err(400, `Ask up to ${MAX_QUESTIONS} questions`);
    if (dupQuestion(qs) >= 0) return err(400, DUP_QUESTION);
    con.query("INSERT INTO pulse_questions(team_id, data) VALUES (?, ?) ON CONFLICT(team_id) DO UPDATE SET data=excluded.data").run(team, JSON.stringify(qs));
    bumps++;
    return [listJson(con, me, team), 200];
  }
  const r = con.query("SELECT * FROM pulse_rounds WHERE id=?").get(p[1] ?? "") as Round | null;
  if (!r || !canSee(me, { team_id: r.team_id })) return err(404, "Round not found");
  const act = p.slice(2).join("/");
  if (act === "answer" && method === "PUT") {
    if (r.closed !== null) return err(409, "This round is closed");
    if (me.team_id !== r.team_id) return err(403, "Only the team's people answer its health check");
    const scores = scoresArg(b.scores, (loads(r.questions) as string[]).length);
    if (!scores) return err(400, "scores must be one whole number from 1 to 5 per question");
    con.query("INSERT INTO pulse_answers(round_id, person_id, scores, at) VALUES (?, ?, ?, ?) ON CONFLICT(round_id, person_id) DO UPDATE SET scores=excluded.scores, at=excluded.at")
      .run(r.id, me.id, JSON.stringify(scores), t);
    bumps++;
    return [listJson(con, me, r.team_id), 200];
  }
  const manage = r.created_by === me.id || can(me, "team", { team_id: r.team_id });
  if (act === "close" && method === "POST") {
    if (!manage) return err(403, "Only who started the round, the team's PM or an admin can close it");
    if (r.closed !== null) return err(409, "This round is closed");
    con.query("UPDATE pulse_rounds SET closed=? WHERE id=?").run(t, r.id);
    bumps++;
    return [listJson(con, me, r.team_id), 200];
  }
  // Reopen a closed round (#680), by whoever may close it, while the team has no other round open; its answers stay.
  if (act === "reopen" && method === "POST") {
    if (!manage) return err(403, "Only who started the round, the team's PM or an admin can reopen it");
    if (r.closed === null) return err(409, "This round is open");
    if (con.query("SELECT 1 FROM pulse_rounds WHERE team_id=? AND closed IS NULL").get(r.team_id)) return err(409, "The team has a round open; close it first");
    con.query("UPDATE pulse_rounds SET closed=NULL WHERE id=?").run(r.id);
    bumps++;
    return [listJson(con, me, r.team_id), 200];
  }
  if (act === "" && method === "DELETE") {
    if (!can(me, "team", { team_id: r.team_id })) return err(403, "Only the team's PM or an admin can delete a round");
    con.query("DELETE FROM pulse_answers WHERE round_id=?").run(r.id);
    con.query("DELETE FROM pulse_rounds WHERE id=?").run(r.id);
    bumps++;
    return [listJson(con, me, r.team_id), 200];
  }
  return err(404, "Unknown endpoint");
}

/** Every team's questions and every round with its answers, for the admin's team-data backup: teams by name, people by
 * sign-in id, a round's sprint by its dates. */
export function exportPulse(con: Database): Dict {
  const login = new Map((con.query("SELECT id, login FROM people").all() as { id: number; login: string }[]).map(x => [x.id, x.login]));
  const answers = con.query("SELECT person_id, scores, at FROM pulse_answers WHERE round_id=?");
  return {
    questions: (con.query("SELECT t.name team, q.data FROM pulse_questions q JOIN teams t ON t.id=q.team_id ORDER BY t.name").all() as { team: string; data: string }[])
      .map(x => ({ team: x.team, questions: loads(x.data) })),
    rounds: (con.query(`SELECT r.*, t.name team, s.start s_start, s."end" s_end FROM pulse_rounds r JOIN teams t ON t.id=r.team_id
      LEFT JOIN sprints s ON s.id=r.sprint_id ORDER BY r.created`).all() as (Round & { team: string; s_start: string | null; s_end: string | null })[]).map(r => ({
      id: r.id, team: r.team, sprint: r.s_start ? { start: r.s_start, end: r.s_end } : null, name: r.name, created: r.created, created_by: login.get(r.created_by) ?? null,
      closed: r.closed, questions: loads(r.questions),
      answers: (answers.all(r.id) as { person_id: number; scores: string; at: number }[]).map(a => ({ person: login.get(a.person_id) ?? null, scores: loads(a.scores), at: a.at })) })),
  };
}

/** Add the file's questions for teams that have none here and its rounds that aren't here; returns how many rounds. */
export function restorePulse(con: Database, v: unknown, ctx: { teamId(name: unknown): number | null; personId(login: unknown): number | null;
  sprintId(team: number | null, start: string | null, end: string | null): number | null; skip(): void }): number {
  if (!isDict(v)) return 0;
  for (const x of Array.isArray(v.questions) ? v.questions.filter(isDict) : []) {
    const team = ctx.teamId(x.team), qs = questionList(x.questions);
    if (team !== null && qs) con.query("INSERT OR IGNORE INTO pulse_questions(team_id, data) VALUES (?, ?)").run(team, JSON.stringify(qs));
  }
  let added = 0;
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null);
  for (const x of Array.isArray(v.rounds) ? v.rounds.filter(isDict) : []) {
    const team = ctx.teamId(x.team), by = ctx.personId(x.created_by), qs = questionList(x.questions), created = num(x.created), name = txt(x.name, 120);
    const sp = isDict(x.sprint) ? ctx.sprintId(team, typeof x.sprint.start === "string" ? x.sprint.start : null, typeof x.sprint.end === "string" ? x.sprint.end : null) : null;
    if (typeof x.id !== "string" || !ID.test(x.id) || team === null || by === null || !qs || created === null || !name || (isDict(x.sprint) && sp === null)) { ctx.skip(); continue }
    if (con.query("SELECT 1 FROM pulse_rounds WHERE id=?").get(x.id)) continue;
    // A second open round for a team stays closed: one open round per team.
    const closed = num(x.closed) ?? (con.query("SELECT 1 FROM pulse_rounds WHERE team_id=? AND closed IS NULL").get(team) ? created : null);
    con.query("INSERT INTO pulse_rounds(id, team_id, sprint_id, name, created, created_by, closed, questions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(x.id, team, sp, name, created, by, closed, JSON.stringify(qs));
    for (const a of Array.isArray(x.answers) ? x.answers.filter(isDict) : []) {
      const pid = ctx.personId(a.person), sc = scoresArg(a.scores, qs.length);
      if (pid !== null && sc) con.query("INSERT OR IGNORE INTO pulse_answers(round_id, person_id, scores, at) VALUES (?, ?, ?, ?)").run(x.id, pid, JSON.stringify(sc), num(a.at) ?? created);
    }
    added++;
  }
  if (added) bumps++;
  return added;
}
