import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import type { Person, Role } from "./access";
import { scopeSql, sees } from "./teamscope";

test("a list holds exactly the records sees() lets each person open", () => {
  const con = new Database(":memory:"), teams = [null, 1, 2];
  con.run("CREATE TABLE t(team_id INTEGER)");
  for (const t of teams) con.query("INSERT INTO t VALUES (?)").run(t);
  const list = (me: Person, team?: string) => {
    const [where, args] = scopeSql(me, team);
    return (con.query(`SELECT team_id FROM t WHERE ${where} ORDER BY team_id`).all(...args) as { team_id: number | null }[]).map(r => r.team_id);
  };
  for (const role of ["admin", "pm", "member"] as Role[]) for (const team_id of teams) {
    const me = { id: 7, role, team_id } as Person, seen = teams.filter(t => sees(me, t));
    expect(seen).toEqual(role === "admin" ? [null, 1, 2] : team_id === null ? [null] : [null, team_id]);
    expect(list(me)).toEqual(seen);
    expect(list(me, "none")).toEqual([null]);
    expect(list(me, "2")).toEqual(seen.filter(t => t === 2));
    expect(list(me, "x")).toEqual([]);
  }
});
