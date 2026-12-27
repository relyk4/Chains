// Meeting chat's rooms (#863, decision 242): one per meeting, only in this process's memory. Nothing about a room, its
// messages or who wrote them is written to the database, a backup or the log. A room is made by its first message and
// goes when its meeting ends (endRoom), after 12 hours with nobody asking for it, or with a restart. Who may open one is
// the meeting's own check (chatRoutes.ts); this file only keeps the messages and their limits.
// Every room has its own revision, so a message doesn't resend the board and a change to the board doesn't resend the chat.
import { len, now, strip, type Dict } from "./compat";
import { err, type Reply } from "./routes";
import { CHAT_TEXT_MAX } from "../shared/chat";
import { emojiOf } from "../shared/emoji";

/** Most messages a room keeps (the newest), most rooms, most messages from one person in RATE_S seconds, and most
 * different emoji on one message. */
export const MESSAGES_MAX = 200, ROOMS_MAX = 300, RATE_MAX = 5, RATE_S = 5, REACTIONS_MAX = 20;
/** Nobody asked for the room for 12 hours: it goes. */
const IDLE_S = 12 * 3600;

/** reactions: who (person id and name) put each emoji, both in the order they came. */
interface Message { id: number; at: number; by: number; by_name: string; text: string; deleted: boolean; reactions: Map<string, Map<number, string>> }
interface Room { rev: number; seen: number; messages: Message[] }
/** Who is asking. lead: in charge of the meeting, or an admin, so they may delete anyone's message. */
export interface Asker { id: number; name: string; lead: boolean }

/** Exported for the unit test. */
export const rooms = new Map<string, Room>();
/** When each person last sent, at most RATE_MAX times each. */
const sent = new Map<number, number[]>();
/** The clock chat reads; the unit test swaps it. */
export const clock = { now };
/** Revisions and message ids, from one counter started at the boot time: a value is never used twice, not by a room made
 * again under the same name nor after a restart, so a page's old revision can't pass for the current one. */
let seq = Math.floor(now() * 1000);

export const endRoom = (key: string) => { rooms.delete(key) };
/** End a kind's rooms for other days than `day`: a standup's chat is for its day, the last part of its key. */
export const endOtherDays = (kind: string, day: string) => { for (const k of rooms.keys()) if (k.startsWith(kind + ":") && !k.endsWith(":" + day)) rooms.delete(k) };

/** Drop the rooms nobody has asked for in IDLE_S, and people who haven't sent lately. Runs on every chat request. */
export function sweep(t = clock.now()) {
  for (const [k, r] of rooms) if (t - r.seen > IDLE_S) rooms.delete(k);
  for (const [id, at] of sent) if (t - at[at.length - 1]! >= RATE_S) sent.delete(id);
}

/** The room as `me` sees it. One nobody has written in is revision 0, and reading it makes nothing. */
function view(room: Room | undefined, me: Asker): Dict {
  return {
    rev: room?.rev ?? 0,
    messages: (room?.messages ?? []).map(m => ({ id: m.id, at: m.at, by: m.by, by_name: m.by_name, mine: m.by === me.id, text: m.text, deleted: m.deleted,
      can_delete: !m.deleted && (m.by === me.id || me.lead),
      reactions: [...m.reactions].map(([emoji, by]) => ({ emoji, names: [...by.values()], mine: by.has(me.id) })) })),
  };
}

export function readRoom(key: string, rev: string | undefined, me: Asker): Reply {
  const room = rooms.get(key), at = room?.rev ?? 0;
  if (room) room.seen = clock.now();
  return [rev === String(at) ? { rev: at, unchanged: true } : view(room, me), 200];
}

export function postMessage(key: string, v: unknown, me: Asker): Reply {
  const text = typeof v === "string" ? strip(v.replace(/\r\n?/g, "\n")) : "", t = clock.now();
  if (!text) return err(400, "Type a message first");
  if (len(text) > CHAT_TEXT_MAX) return err(400, `A message holds up to ${CHAT_TEXT_MAX} characters`);
  const lately = (sent.get(me.id) ?? []).filter(x => t - x < RATE_S);
  if (lately.length >= RATE_MAX) return err(429, "You're sending messages too fast; wait a few seconds");
  let room = rooms.get(key);
  if (!room) {
    if (rooms.size >= ROOMS_MAX) return err(409, "Too many meetings have a chat right now; try again later");
    rooms.set(key, room = { rev: 0, seen: t, messages: [] });
  }
  sent.set(me.id, [...lately, t]);
  room.seen = t;
  room.rev = ++seq;
  room.messages.push({ id: seq, at: t, by: me.id, by_name: me.name, text, deleted: false, reactions: new Map() });
  if (room.messages.length > MESSAGES_MAX) room.messages.shift();
  return [view(room, me), 201];
}

/** Deleting keeps the message's place, without its words. boss: who else may, as the refusal says it. */
export function deleteMessage(key: string, id: string, me: Asker, boss: string): Reply {
  const room = rooms.get(key), m = room?.messages.find(x => String(x.id) === id);
  if (!room || !m) return err(404, "Message not found");
  if (m.by !== me.id && !me.lead) return err(403, `Only its writer, ${boss} or an admin can delete a message`);
  room.seen = clock.now();
  if (!m.deleted) { m.text = ""; m.deleted = true; m.reactions.clear(); room.rev = ++seq }
  return [view(room, me), 200];
}

/** Put your reaction on a message, or take it back; saying it twice changes nothing. */
export function react(key: string, id: string, v: Dict, me: Asker): Reply {
  const room = rooms.get(key), m = room?.messages.find(x => String(x.id) === id);
  if (!room || !m) return err(404, "Message not found");
  const emoji = emojiOf(v.emoji);
  if (!emoji) return err(400, "A reaction is one emoji");
  if (typeof v.on !== "boolean") return err(400, "on must be true or false");
  if (m.deleted) return err(409, "This message was deleted");
  room.seen = clock.now();
  const by = m.reactions.get(emoji);
  if (v.on === !!by?.has(me.id)) return [view(room, me), 200];
  if (v.on) {
    if (!by && m.reactions.size >= REACTIONS_MAX) return err(409, `A message holds up to ${REACTIONS_MAX} different reactions`);
    if (by) by.set(me.id, me.name); else m.reactions.set(emoji, new Map([[me.id, me.name]]));
  } else {
    by!.delete(me.id);
    if (!by!.size) m.reactions.delete(emoji);
  }
  room.rev = ++seq;
  return [view(room, me), 200];
}
