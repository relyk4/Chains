import { beforeEach, expect, test } from "bun:test";
import { clock, deleteMessage, endOtherDays, endRoom, endRooms, MESSAGES_MAX, postMessage, react, REACT_MAX, REACT_S, REACTIONS_MAX, readRoom, ROOM_TEXT_MAX, rooms, ROOMS_EACH, ROOMS_MAX, sweep } from "./chat";
import type { Dict } from "./compat";

type Msg = { id: number; text: string; deleted: boolean; mine: boolean; can_delete: boolean; reactions: { emoji: string; names: string[]; mine: boolean }[] };
const mo = { id: 1, name: "Mo", lead: false }, nia = { id: 2, name: "Nia", lead: false }, pat = { id: 3, name: "Pat", lead: true };
let t = 1_000_000;
clock.now = () => t;
beforeEach(() => { rooms.clear(); t += 1000 });
const post = (text: string, who = mo, key = "poker:a") => { t += 2; const [b, code] = postMessage(key, text, who); expect([code, (b as Dict).error]).toEqual([201, undefined]); return b as { rev: number; messages: Msg[] } };

test("a room's revision moves with each message and delete, and never comes back for a room made again", () => {
  expect(readRoom("poker:a", undefined, mo)).toEqual([{ rev: 0, messages: [] }, 200]);
  expect(rooms.size).toBe(0);
  const a = post("one"), b = post("two", nia);
  expect(b.rev).toBeGreaterThan(a.rev);
  expect(readRoom("poker:a", String(b.rev), mo)).toEqual([{ rev: b.rev, unchanged: true }, 200]);
  expect(b.messages.map(m => [m.text, m.mine])).toEqual([["one", false], ["two", true]]);
  const [d] = deleteMessage("poker:a", String(a.messages[0]!.id), mo, "x") as [{ rev: number; messages: Msg[] }, number];
  expect(d.rev).toBeGreaterThan(b.rev);
  expect(d.messages[0]).toMatchObject({ text: "", deleted: true, can_delete: false });
  endRoom("poker:a");
  expect(readRoom("poker:a", String(d.rev), mo)[0]).toEqual({ rev: 0, messages: [] });
  expect(post("again").rev).toBeGreaterThan(d.rev);
});

test("a room keeps its newest messages, and one person can't flood it", () => {
  for (let i = 0; i < MESSAGES_MAX + 3; i++) post(`m${i}`);
  const { messages } = readRoom("poker:a", undefined, nia)[0] as { messages: Msg[] };
  expect([messages.length, messages[0]!.text, messages.at(-1)!.text]).toEqual([MESSAGES_MAX, "m3", `m${MESSAGES_MAX + 2}`]);
  t += 10;
  // Five at once are fine, in whichever rooms; the sixth waits until the first is five seconds old. Others aren't held up.
  for (let i = 0; i < 5; i++) expect(postMessage(i % 2 ? "poker:a" : "poker:b", "hi", mo)[1]).toBe(201);
  expect(postMessage("poker:a", "hi", mo)).toEqual([{ error: "You're sending messages too fast; wait a few seconds" }, 429]);
  expect(postMessage("poker:a", "hi", nia)[1]).toBe(201);
  t += 5;
  expect(postMessage("poker:a", "hi", mo)[1]).toBe(201);
});

test("a page that has a revision gets only what changed after it, what was dropped included", () => {
  const read = (rev: number) => readRoom("poker:a", String(rev), nia)[0] as { rev: number; since?: number; gone?: number[]; messages: Msg[] };
  const a = post("one"), b = post("two"), c = post("three", nia), id = b.messages[1]!.id;
  expect(read(a.rev)).toMatchObject({ rev: c.rev, since: a.rev, gone: [], messages: [{ text: "two" }, { text: "three" }] });
  deleteMessage("poker:a", String(id), mo, "x");
  expect(read(c.rev).messages.map(m => [m.id, m.deleted])).toEqual([[id, true]]);
  // A writer's own reply is as short.
  t += 2;
  const [d] = postMessage("poker:a", "four", mo, String(read(0).rev)) as [{ rev: number; messages: Msg[] }, number];
  expect(d.messages.map(m => m.text)).toEqual(["four"]);
  // Not a revision of this room: all of it.
  for (const rev of [1, d.rev + 1000]) expect(read(rev).since).toBeUndefined();
  expect(read(1).messages.length).toBe(4);
  for (let i = 0; i < MESSAGES_MAX; i++) post("x");
  // Mo has the most, so the drops are his; Nia's one message stays.
  const r = read(d.rev);
  expect([r.since, r.gone!.length, r.messages.length]).toEqual([d.rev, 4, MESSAGES_MAX - 1]);
  expect(read(1).messages.map(m => m.text)).toContain("three");
  // Too far behind to say what went: all of it again.
  for (let i = 0; i < MESSAGES_MAX; i++) post("y");
  expect(read(d.rev).since).toBeUndefined();
});

test("a room holds so many characters, dropping the oldest of whoever wrote the most", () => {
  const long = "👋".repeat(500);
  post("short", nia);
  for (let i = 0; i < ROOM_TEXT_MAX / 500 + 5; i++) post(long);
  const { messages } = readRoom("poker:a", undefined, nia)[0] as { messages: Msg[] };
  expect(messages[0]!.text).toBe("short");
  expect(messages.reduce((n, m) => n + [...m.text].length, 0)).toBeLessThanOrEqual(ROOM_TEXT_MAX);
  // The newest stays even from someone with nothing older to drop.
  expect(post(long, pat).messages.at(-1)!.text).toBe(long);
}, 60_000);

test("ending a kind of meeting ends its rooms and no other's", () => {
  for (const k of ["poker:a", "poker:b", "retro:a"]) post("x", mo, k);
  endRooms("poker");
  expect([...rooms.keys()]).toEqual(["retro:a"]);
});

test("a room nobody asked for in 12 hours goes; one still read stays", () => {
  post("a"); post("b", mo, "poker:b");
  t += 11 * 3600;
  readRoom("poker:a", undefined, nia);
  t += 2 * 3600;
  sweep();
  expect([...rooms.keys()]).toEqual(["poker:a"]);
});

test("one person starts so many rooms, and a full server lets the longest silent one go", () => {
  for (let i = 0; i < ROOMS_EACH; i++) post("x", mo, `retro:m${i}`);
  t += 10;
  expect(postMessage("retro:more", "x", mo)).toEqual([{ error: `You've started ${ROOMS_EACH} chats already; let someone else write first here` }, 409]);
  // Someone else starts it, and then he writes there too.
  post("x", nia, "retro:more"); post("x", mo, "retro:more");
  for (let i = rooms.size; i < ROOMS_MAX; i++) post("x", { id: 100 + i, name: "P", lead: false }, `poker:r${i}`);
  post("still going", mo, "retro:m0");
  // Being read doesn't keep a room: only messages do.
  readRoom("retro:m1", undefined, mo);
  post("x", nia, "poker:new");
  expect([rooms.size, rooms.has("retro:m0"), rooms.has("retro:m1"), rooms.has("poker:new")]).toEqual([ROOMS_MAX, true, false, true]);
});

test("a standup's room is for its day: a new day ends every team's rooms from the days before", () => {
  for (const k of ["standup:1:2026-03-02", "standup:none:2026-03-02", "standup:1:2026-03-03", "retro:a"]) post("x", mo, k);
  endOtherDays("standup", "2026-03-03");
  expect([...rooms.keys()]).toEqual(["standup:1:2026-03-03", "retro:a"]);
});

test("only the writer, whoever is in charge or an admin deletes a message", () => {
  const id = String(post("mine").messages[0]!.id);
  expect(deleteMessage("poker:a", id, nia, "the facilitator")).toEqual([{ error: "Only its writer, the facilitator or an admin can delete a message" }, 403]);
  expect(deleteMessage("poker:a", "nope", mo, "x")).toEqual([{ error: "Message not found" }, 404]);
  expect(deleteMessage("poker:a", id, pat, "x")[1]).toBe(200);
});

test("a reaction goes on once per person and comes off; a message holds 20 different ones and loses them with its words", () => {
  const id = String(post("lunch?").messages[0]!.id);
  const put = (emoji: unknown, on: unknown, who = mo) => react("poker:a", id, { emoji, on }, who) as [{ rev: number; messages: Msg[]; error?: string }, number];
  const [a] = put("❤", true), [again] = put("❤️", true);
  expect(again.rev).toBe(a.rev);
  expect(put("❤️", true, nia)[0].messages[0]!.reactions).toEqual([{ emoji: "❤️", names: ["Mo", "Nia"], mine: true }]);
  expect(put("❤️", false)[0].messages[0]!.reactions).toEqual([{ emoji: "❤️", names: ["Nia"], mine: false }]);
  expect(put("❤️", false, nia)[0].messages[0]!.reactions).toEqual([]);
  for (let i = 0; i < REACTIONS_MAX; i++) expect(put(String.fromCodePoint(0x1F600 + i), true)[1]).toBe(200);
  expect(put("👍", true)).toEqual([{ error: "A message holds up to 20 different reactions" } as never, 409]);
  // One that is there already still takes more people.
  expect(put("😀", true, nia)[1]).toBe(200);
  expect([put("ok", true)[1], put("👍👍", true)[1], put("👍", "yes")[1]]).toEqual([400, 400, 400]);
  expect((deleteMessage("poker:a", id, mo, "x")[0] as { messages: Msg[] }).messages[0]!.reactions).toEqual([]);
  expect(put("👍", true)).toEqual([{ error: "This message was deleted" } as never, 409]);
});

test("one person can't flood a room with reactions, and a page gets only the message they changed", () => {
  const a = post("one"), b = post("two"), id = String(a.messages[0]!.id);
  const flip = (i: number, who = mo) => react("poker:a", id, { emoji: "👍", on: i % 2 === 0 }, who);
  for (let i = 0; i < REACT_MAX; i++) expect(flip(i)[1]).toBe(200);
  expect(flip(REACT_MAX)).toEqual([{ error: "You're reacting too fast; wait a few seconds" }, 429]);
  // Saying again what is already so changes nothing, and isn't counted. Others aren't held up.
  expect(flip(1)[1]).toBe(200);
  expect(flip(0, nia)[1]).toBe(200);
  const r = readRoom("poker:a", String(b.rev), nia)[0] as { messages: Msg[] };
  expect(r.messages.map(m => [m.text, m.reactions.length])).toEqual([["one", 1]]);
  t += REACT_S;
  expect(flip(REACT_MAX)[1]).toBe(200);
});
