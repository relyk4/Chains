import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { initNews } from "./news";

test("people from before What's new start at its first entry; those who never signed in, and anyone later, have no start yet", () => {
  const con = new Database(":memory:");
  con.run("CREATE TABLE people(id INTEGER PRIMARY KEY, last_seen REAL)");
  con.run("INSERT INTO people VALUES (1, 100), (2, NULL)");
  initNews(con);
  con.run("INSERT INTO people VALUES (3, 200)");
  initNews(con);
  expect(con.query("SELECT person_id, start, seen FROM whats_new").all()).toEqual([{ person_id: 1, start: 0, seen: "[]" }]);
});
