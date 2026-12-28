// ChatTest: meeting chat (#863) with demo sign-in's sample people. A room opens to whoever may open its meeting and
// answers anyone else as the meeting does; its limits' statuses and texts; it goes with its meeting; an admin turns it off
// per module; and nothing said in it is on disk, in a backup or in the log.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ADA, demoServer, http, inOrder, MO, NIA, PAT, removeDir, request, SAM, startServer, stopServer, tempDir, type Json } from "./helpers";

const SLOW = [429, { error: "You're sending messages too fast; wait a few seconds" }];

describe("ChatTest", () => {
  const d = demoServer(), { call, as } = d;
  let sid = "", room = "", mid = 0, rev = 0;

  inOrder({
    async test_1_a_poker_session_has_a_room() {
      sid = (await as(MO, "POST", "/api/poker", { name: "Refinement" })).id;
      room = `/api/chat/poker:${sid}`;
      expect(await as(NIA, "GET", room)).toEqual({ rev: 0, messages: [] });
      const [code, r] = await call(MO, "POST", room, { text: "  Hello\r\nall 👋 <b>x</b> " });
      expect(code).toBe(201);
      expect(r).toEqual({ rev: expect.any(Number), messages: [{ id: expect.any(Number), at: expect.any(Number), by: expect.any(Number), by_name: "Mo Member", mine: true, text: "Hello\nall 👋 <b>x</b>", deleted: false, can_delete: true, reactions: [] }] });
      ({ rev } = r); mid = r.messages[0].id;
      // Someone on no team is in the session too, and so in its chat: only reading, she can't delete what isn't hers.
      expect((await as(NIA, "GET", room)).messages[0]).toMatchObject({ mine: false, can_delete: false, by_name: "Mo Member" });
      expect(await as(NIA, "GET", `${room}?rev=${rev}`)).toEqual({ rev, unchanged: true });
      // The chat's revision is its own: a message doesn't resend the session.
      const s = await as(MO, "GET", `/api/poker/${sid}`);
      await as(NIA, "POST", room, { text: "Hi Mo" });
      expect(await as(MO, "GET", `/api/poker/${sid}?rev=${s.rev}`)).toEqual({ rev: s.rev, unchanged: true });
    },

    async test_2_someone_outside_gets_the_meetings_answer() {
      const gone = await call(MO, "GET", "/api/poker/nope");
      expect(gone[0]).toBe(404);
      for (const [m, path, b] of [["GET", "/api/chat/poker:nope", undefined], ["POST", "/api/chat/poker:nope", { text: "x" }], ["DELETE", "/api/chat/poker:nope/1", {}]] as const) expect(await call(MO, m, path, b)).toEqual(gone);
      await as(ADA, "PATCH", "/api/modules/poker", { access: "pm" });
      expect(await call(MO, "GET", room)).toEqual(await call(MO, "GET", `/api/poker/${sid}`));
      expect(await call(MO, "POST", room, { text: "x" })).toEqual([403, { error: "Only PMs and admins can use Scrum poker" }]);
      await as(ADA, "PATCH", "/api/modules/poker", { access: "all" });
      const signedOut = await request(d.port, "GET", `/api/poker/${sid}`);
      expect(signedOut[0]).toBe(401);
      expect(await request(d.port, "GET", room)).toEqual(signedOut);
      expect(await request(d.port, "POST", room, { text: "x" })).toEqual(signedOut);
      for (const p of ["/api/chat", "/api/chat/poker", "/api/chat/health:1", "/api/chat/constructor:1"]) expect(await call(ADA, "GET", p)).toEqual([404, { error: "Unknown endpoint" }]);
    },

    async test_3_reactions() {
      const put = (who: string, b: Json) => call(who, "POST", `${room}/${mid}/reactions`, b);
      expect((await put(MO, { emoji: "👍", on: true }))[0]).toBe(200);
      expect((await put(NIA, { emoji: "👍", on: true }))[1].messages[0].reactions).toEqual([{ emoji: "👍", names: ["Mo Member", "Nia Newcomer"], mine: true }]);
      expect((await as(ADA, "GET", room)).messages[0].reactions).toEqual([{ emoji: "👍", names: ["Mo Member", "Nia Newcomer"], mine: false }]);
      expect((await put(MO, { emoji: "👍", on: false }))[1].messages[0].reactions).toEqual([{ emoji: "👍", names: ["Nia Newcomer"], mine: false }]);
      for (const emoji of ["ok", "👍👍", "", undefined]) expect(await put(MO, { emoji, on: true })).toEqual([400, { error: "A reaction is one emoji" }]);
      expect(await put(MO, { emoji: "👍", on: 1 })).toEqual([400, { error: "on must be true or false" }]);
      expect(await call(MO, "POST", `${room}/1/reactions`, { emoji: "👍", on: true })).toEqual([404, { error: "Message not found" }]);
      expect(await call(MO, "POST", "/api/chat/poker:nope/1/reactions", { emoji: "👍", on: true })).toEqual(await call(MO, "GET", "/api/poker/nope"));
      const all = [..."🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🐤"];
      for (const emoji of all) expect((await put(MO, { emoji, on: true }))[0]).toBe(200);
      expect(await put(MO, { emoji: "🦆", on: true })).toEqual([409, { error: "A message holds up to 20 different reactions" }]);
      // Mo has changed 21 so far; 30 in ten seconds is the most.
      const got: [number, Json][] = [];
      for (let i = 0; i < 10; i++) got.push(await put(MO, { emoji: "🐶", on: i % 2 === 1 }));
      expect([got.filter(r => r[0] === 200).length, got.at(-1)]).toEqual([9, [429, { error: "You're reacting too fast; wait a few seconds" }]]);
      expect((await put(NIA, { emoji: "🐶", on: true }))[0]).toBe(200);
    },

    async test_4_deleting() {
      const nias = (await as(NIA, "GET", room)).messages[1].id;
      expect(await call(NIA, "DELETE", `${room}/${mid}`, {})).toEqual([403, { error: "Only its writer, whoever started the session or an admin can delete a message" }]);
      expect(await call(PAT, "DELETE", `${room}/${mid}`, {})).toEqual([403, { error: "Only its writer, whoever started the session or an admin can delete a message" }]);
      // Mo started the session: he may delete Nia's; an admin anyone's; both leave the message's place.
      const r = await as(MO, "DELETE", `${room}/${nias}`, {});
      expect(r.messages[1]).toMatchObject({ id: nias, text: "", deleted: true, can_delete: false, by_name: "Nia Newcomer" });
      expect((await as(ADA, "DELETE", `${room}/${mid}`, {})).messages.map((m: Json) => [m.deleted, m.reactions])).toEqual([[true, []], [true, []]]);
      expect(await call(MO, "POST", `${room}/${mid}/reactions`, { emoji: "👍", on: true })).toEqual([409, { error: "This message was deleted" }]);
      expect(await call(MO, "DELETE", `${room}/1`, {})).toEqual([404, { error: "Message not found" }]);
    },

    async test_5_limits() {
      for (const text of ["", " \n ", 5, undefined]) expect(await call(ADA, "POST", room, { text })).toEqual([400, { error: "Type a message first" }]);
      expect(await call(ADA, "POST", room, { text: "x".repeat(501) })).toEqual([400, { error: "A message holds up to 500 characters" }]);
      expect((await call(ADA, "POST", room, { text: "👋".repeat(500) }))[0]).toBe(201);
      const all = await Promise.all(Array.from({ length: 5 }, () => call(ADA, "POST", room, { text: "again" })));
      expect(all.filter(r => r[0] === 201).length).toBe(4);
      expect(all.find(r => r[0] !== 201)).toEqual(SLOW as [number, Json]);
    },

    async test_6_a_change_sends_only_itself() {
      const id = (await as(SAM, "POST", "/api/poker", { name: "Big room" })).id, r = `/api/chat/poker:${id}`, long = "👋".repeat(500);
      for (let i = 0; i < 4; i++) await as(PAT, "POST", r, { text: long });
      const at = (await as(NIA, "GET", r)).rev, { id: pats } = (await as(PAT, "POST", `${r}?rev=${at}`, { text: "hi" })).messages[0];
      const reply = await as(NIA, "GET", `${r}?rev=${at}`);
      expect(reply).toMatchObject({ since: at, gone: [], messages: [{ id: pats, text: "hi" }] });
      expect(reply.messages.length).toBe(1);
      await as(SAM, "POST", `/api/poker/${id}/end`, {});
    },

    async test_7_an_admin_turns_it_off_per_module() {
      await as(NIA, "POST", room, { text: "Before it was off" });
      await as(ADA, "PATCH", "/api/modules/poker", { options: { chat: false } });
      for (const m of ["GET", "POST"]) expect(await call(MO, m, room, m === "GET" ? undefined : { text: "x" })).toEqual([404, { error: "Unknown endpoint" }]);
      expect((await call(MO, "GET", `/api/poker/${sid}`))[0]).toBe(200);
      await as(ADA, "PATCH", "/api/modules/poker", { options: { chat: true } });
      // Turned off, what was said went with it.
      expect(await as(MO, "GET", room)).toEqual({ rev: 0, messages: [] });
      await as(NIA, "POST", room, { text: "Again" });
      await as(ADA, "PATCH", "/api/modules/poker", { on: false });
      expect(await call(MO, "GET", room)).toEqual([404, { error: "Unknown endpoint" }]);
      await as(ADA, "PATCH", "/api/modules/poker", { on: true });
      expect(await as(MO, "GET", room)).toEqual({ rev: 0, messages: [] });
    },

    async test_8_ending_the_session_removes_it() {
      await as(MO, "POST", `/api/poker/${sid}/end`, {});
      expect(await call(MO, "GET", room)).toEqual([404, { error: "Session not found" }]);
      expect(await call(MO, "POST", room, { text: "anyone?" })).toEqual([404, { error: "Session not found" }]);
    },

    async test_9_a_retro_while_its_board_is_open() {
      const id = (await as(MO, "POST", "/api/retros", { name: "Sprint 15" })).id, r = `/api/chat/retro:${id}`;
      const [code, said] = await call(SAM, "POST", r, { text: "Cards are hidden, this isn't" });
      expect([code, said.messages[0].by_name]).toEqual([201, "Sam Member"]);
      // Nia is on no team: the board and its chat are the same wrong link to her.
      const out = await call(NIA, "GET", `/api/retros/${id}`);
      expect(out[0]).toBe(404);
      expect(await call(NIA, "GET", r)).toEqual(out);
      expect(await call(NIA, "POST", r, { text: "x" })).toEqual(out);
      expect(await call(NIA, "POST", `${r}/${said.messages[0].id}/reactions`, { emoji: "👍", on: true })).toEqual(out);
      // The team's PM isn't in charge of a retro; its facilitator is.
      expect(await call(PAT, "DELETE", `${r}/${said.messages[0].id}`, {})).toEqual([403, { error: "Only its writer, the facilitator or an admin can delete a message" }]);
      expect((await as(MO, "DELETE", `${r}/${said.messages[0].id}`, {})).messages[0].deleted).toBe(true);
      const { rev } = await as(MO, "GET", `/api/retros/${id}`);
      await as(SAM, "POST", r, { text: "Done?" });
      expect((await as(MO, "GET", `/api/retros/${id}`)).rev).toBe(rev);
      const done = await as(MO, "POST", `/api/retros/${id}/finish`, {});
      expect(JSON.stringify(done)).not.toContain("Done?");
      for (const m of ["GET", "POST"]) expect(await call(MO, m, r, m === "GET" ? undefined : { text: "x" })).toEqual([404, { error: "This retro is finished, and its chat with it" }]);
    },

    async test_a_a_teams_standup_today_and_its_objectives_for_a_period() {
      const team = (await as(MO, "GET", "/api/standups")).team_id as number, pi = (await as(MO, "GET", `/api/sprints?team=${team}`)).pis[0].id as number;
      for (const [chat, meeting] of [[`standup:${team}`, `/api/standups?team=${team}`], [`objectives:${team}:pi:${pi}`, `/api/objectives?team=${team}&period=pi:${pi}`]] as const) {
        const r = `/api/chat/${chat}`;
        // Members read objectives without changing them, and still chat.
        const mine = (await as(SAM, "POST", r, { text: "Morning" })).messages[0].id;
        const [m] = (await as(MO, "GET", r)).messages;
        expect(m).toMatchObject({ id: mine, text: "Morning", can_delete: false });
        const out = await call(NIA, "GET", meeting);
        expect(out).toEqual([404, { error: "Team not found" }]);
        expect(await call(NIA, "GET", r)).toEqual(out);
        expect(await call(NIA, "POST", r, { text: "x" })).toEqual(out);
        expect(await call(NIA, "DELETE", `${r}/${mine}`, {})).toEqual(out);
        expect(await call(MO, "DELETE", `${r}/${mine}`, {})).toEqual([403, { error: "Only its writer, the team's PM or an admin can delete a message" }]);
        expect((await as(PAT, "DELETE", `${r}/${mine}`, {})).messages[0].deleted).toBe(true);
      }
      // People on no team have a standup, and a chat, of their own.
      expect((await call(NIA, "POST", "/api/chat/standup:none", { text: "Just me" }))[0]).toBe(201);
      expect(await call(MO, "GET", "/api/chat/standup:none")).toEqual(await call(MO, "GET", "/api/standups?team=none"));
      // Only the periods the page shows have a chat: this team's level is PIs, so no quarter or year does.
      const none = [404, { error: "The Objectives page has no such period" }] as [number, Json], y = new Date().getFullYear();
      for (const p of [`quarter:${y}-Q1`, `year:${y}`, "year:2100"]) expect(await call(MO, "POST", `/api/chat/objectives:${team}:${p}`, { text: "x" })).toEqual(none);
      await as(PAT, "PUT", "/api/objectives/level", { team_id: team, level: "year" });
      expect((await call(MO, "GET", `/api/chat/objectives:${team}:year:${y}`))[0]).toBe(200);
      for (const p of ["year:2100", `quarter:${y}-Q1`, `pi:${pi}`]) expect(await call(MO, "POST", `/api/chat/objectives:${team}:${p}`, { text: "x" })).toEqual(none);
      // One sprint is one room, however its id is written.
      await as(PAT, "PUT", "/api/objectives/level", { team_id: team, level: "sprint" });
      const sprint = (await as(MO, "GET", `/api/sprints?team=${team}`)).sprints[0].id as number;
      await as(MO, "POST", `/api/chat/objectives:${team}:sprint:${sprint}`, { text: "One room" });
      expect((await as(MO, "GET", `/api/chat/objectives:${team}:sprint:00${sprint}`)).messages[0].text).toBe("One room");
      // The room is the sprint's by its id: a new name keeps it, and deleting the sprint ends it.
      const room = `/api/chat/objectives:${team}:sprint`, made = await as(PAT, "POST", "/api/sprints", { name: "Chatty", start: "2039-01-03", end: "2039-01-14" });
      await as(MO, "POST", `${room}:${made.id}`, { text: "Hello" });
      await as(PAT, "PATCH", `/api/sprints/${made.id}`, { name: "Quiet" });
      expect((await as(MO, "GET", `${room}:${made.id}`)).messages[0].text).toBe("Hello");
      await as(PAT, "DELETE", `/api/sprints/${made.id}`, {});
      expect((await call(MO, "GET", `${room}:${made.id}`))[0]).toBe(400);
      await as(PAT, "PUT", "/api/objectives/level", { team_id: team, level: "pi" });
      // One that isn't the team's is refused as the page's own question is.
      for (const period of ["pi:99999", "someday"]) expect(await call(MO, "GET", `/api/chat/objectives:${team}:${period}`)).toEqual(await call(MO, "GET", `/api/objectives?team=${team}&period=${period}`));
      for (const [id, r] of [["retros", "retro:x"], ["standup", `standup:${team}`], ["objectives", `objectives:${team}:pi:${pi}`]] as const) {
        await as(ADA, "PATCH", `/api/modules/${id}`, { options: { chat: false } });
        expect(await call(MO, "GET", `/api/chat/${r}`)).toEqual([404, { error: "Unknown endpoint" }]);
        await as(ADA, "PATCH", `/api/modules/${id}`, { options: { chat: true } });
      }
      // Objectives go with the Calendar, and so does their chat.
      await as(ADA, "PATCH", "/api/modules/calendar", { on: false });
      expect(await call(MO, "GET", `/api/chat/objectives:${team}:pi:${pi}`)).toEqual([404, { error: "Unknown endpoint" }]);
      await as(ADA, "PATCH", "/api/modules/calendar", { on: true });
    },
  }, test);
});

test("a room's text is capped, and what goes is from whoever wrote the most, not whoever wrote first", async () => {
  const dir = tempDir(), srv = await startServer(dir, ["--trust-user-header", "Remote-User"]);
  const as = (who: string, m: string, path: string, b?: Json) => request(srv.port, m, path, b, { "Remote-User": who });
  const id = (await as("ada", "POST", "/api/poker", { name: "S" }))[1].id as string, room = `/api/chat/poker:${id}`;
  const first = ["ada", "bo", "cy"];
  for (const who of first) expect((await as(who, "POST", room, { text: "from " + who }))[0]).toBe(201);
  // 17 people at the allowed five each: 42,500 characters.
  for (let p = 0; p < 17; p++) for (let i = 0; i < 5; i++) expect((await as("p" + p, "POST", room, { text: "x".repeat(500) }))[0]).toBe(201);
  const { messages } = (await as("ada", "GET", room))[1] as { messages: { text: string }[] };
  expect(messages.slice(0, 3).map(m => m.text)).toEqual(first.map(w => "from " + w));
  expect(messages.reduce((n, m) => n + m.text.length, 0)).toBeLessThanOrEqual(40_000);
  await stopServer(srv);
  removeDir(dir);
});

test("one person starts at most 12 chats, and nobody else is held up", async () => {
  const dir = tempDir(), srv = await startServer(dir, ["--trust-user-header", "Remote-User"]);
  const as = (who: string, m: string, path: string, b?: Json) => request(srv.port, m, path, b, { "Remote-User": who });
  const ids = await Promise.all(Array.from({ length: 13 }, async (_, i) => (await as("ada", "POST", "/api/poker", { name: "S" + i }))[1].id as string));
  let last: [number, Json] = [0, {}];
  for (const id of ids) while ((last = await as("ada", "POST", `/api/chat/poker:${id}`, { text: "x" }))[0] === 429) await Bun.sleep(300);
  expect(last).toEqual([409, { error: "You've started 12 chats already; let someone else write first here" }]);
  expect((await as("bo", "POST", `/api/chat/poker:${ids[12]}`, { text: "x" }))[0]).toBe(201);
  expect((await as("ada", "POST", `/api/chat/poker:${ids[12]}`, { text: "x" }))[0]).toBe(201);
  await stopServer(srv);
  removeDir(dir);
}, 40_000);

test("nothing said in a chat reaches the data folder, a backup, an export or the log, and a restart forgets it", async () => {
  const dir = tempDir(), who = { "X-Demo-User": MO }, admin = { "X-Demo-User": ADA }, secret = "zebra-crossing-863";
  const has = () => (readdirSync(dir, { recursive: true, withFileTypes: true })).filter(f => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(secret)).map(f => f.name);
  const srv = await startServer(dir, ["--demo-users", "--backups", "0"], { PLANNER_QUIET: "" });
  const errOut = new Response(srv.proc.stderr).text();
  const id = (await request(srv.port, "POST", "/api/poker", { name: "S" }, who))[1].id as string, room = `/api/chat/poker:${id}`;
  // A story, and a round left open for days, are what poker does write down.
  const story = (await request(srv.port, "POST", `/api/poker/${id}/stories`, { stories: [{ title: "Story in the archive" }] }, who))[1].current as string;
  expect((await request(srv.port, "POST", room, { text: secret }, who))[0]).toBe(201);
  // Refused before it reaches the room, it leaves no line either.
  expect((await http(srv.port, "POST", room, { headers: { ...who, "Content-Type": "text/plain" }, body: secret })).status).toBe(415);
  expect((await request(srv.port, "GET", room))[0]).toBe(401);
  expect((await request(srv.port, "GET", "/api/chat/nothing:" + id, undefined, who))[0]).toBe(404);
  await request(srv.port, "POST", `/api/poker/${id}/options`, { reveal_at: Math.floor(Date.now() / 1000) + 86400 }, who);
  await request(srv.port, "POST", `/api/poker/${id}/vote`, { card: "3", story }, who);
  expect((await request(srv.port, "GET", room, undefined, who))[1].messages[0].text).toBe(secret);
  const dump = await http(srv.port, "GET", "/api/export", { headers: admin });
  expect([dump.status, new TextDecoder().decode(dump.raw).includes(secret)]).toEqual([200, false]);
  expect(has()).toEqual([]);
  // A chat poll that finds an open round due reveals it, and that one is logged.
  const due = (await request(srv.port, "POST", "/api/poker", { name: "Due" }, who))[1].id as string, dueRoom = `/api/chat/poker:${due}`;
  await request(srv.port, "POST", `/api/poker/${due}/stories`, { stories: [{ title: "Soon" }] }, who);
  expect((await request(srv.port, "POST", `/api/poker/${due}/options`, { reveal_at: Date.now() / 1000 + 1 }, who))[0]).toBe(200);
  await Bun.sleep(1300);
  for (let i = 0; i < 2; i++) await request(srv.port, "GET", dueRoom, undefined, who);
  await stopServer(srv);
  const log = await errOut;
  expect(log).toContain(`"POST /api/poker/${id}/vote`);
  expect(log).not.toContain(secret);
  expect(log.split("\n").filter(l => l.includes("/api/chat/"))).toEqual([expect.stringContaining(`"GET ${dueRoom} HTTP/1.1" 200`)]);
  // This start makes the day's backup, from the database as the chat left it.
  const again = await startServer(dir, ["--demo-users"]);
  // The open round brings the session back; what was said in it is gone.
  expect((await request(again.port, "GET", `/api/poker/${id}`, undefined, who))[0]).toBe(200);
  expect((await request(again.port, "GET", room, undefined, who))[1]).toEqual({ rev: 0, messages: [] });
  await request(again.port, "POST", `/api/poker/${id}/end`, {}, who);
  await stopServer(again);
  expect(readdirSync(join(dir, "backups")).length).toBe(1);
  expect(has()).toEqual([]);
  removeDir(dir);
});
