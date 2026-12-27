import { beforeEach, expect, test } from "bun:test";
import { clock, deleteMessage, endOtherDays, endRoom, MESSAGES_MAX, postMessage, react, REACTIONS_MAX, readRoom, rooms, ROOMS_MAX, sweep } from "./chat";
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

test("a room nobody asked for in 12 hours goes; one still read stays; a full server refuses only new rooms", () => {
  post("a"); post("b", mo, "poker:b");
  t += 11 * 3600;
  readRoom("poker:a", undefined, nia);
  t += 2 * 3600;
  sweep();
  expect([...rooms.keys()]).toEqual(["poker:a"]);
  for (let i = 1; i < ROOMS_MAX; i++) post("x", mo, `poker:r${i}`);
  t += 10;
  expect(postMessage("poker:new", "x", mo)).toEqual([{ error: "Too many meetings have a chat right now; try again later" }, 409]);
  expect(postMessage("poker:a", "x", mo)[1]).toBe(201);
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

test("a standup's room is for its day: a new day ends every team's rooms from the days before", () => {
  for (const k of ["standup:1:2026-03-02", "standup:none:2026-03-02", "standup:1:2026-03-03", "retro:a"]) post("x", mo, k);
  endOtherDays("standup", "2026-03-03");
  expect([...rooms.keys()]).toEqual(["standup:1:2026-03-03", "retro:a"]);
});
