// Meeting chat's rooms (#863, decision 242): one per meeting, only in this process's memory. Nothing about a room, its
// messages or who wrote them is written to the database, a backup or the log. A room is made by its first message and
// goes when its meeting ends (endRoom), after 12 hours with nobody asking for it, or with a restart. Who may open one is
// the meeting's own check (chatRoutes.ts); this file only keeps the messages and their limits.
// Every room has its own revision, so a message doesn't resend the board and a change to the board doesn't resend the chat.
import { len, now, strip, type Dict } from "./compat";
import { err, type Reply } from "./routes";
import { CHAT_TEXT_MAX } from "../shared/chat";

/** Most messages a room keeps, most characters in them all, most rooms, and most messages from one person in RATE_S
 * seconds. */
export const MESSAGES_MAX = 200, ROOM_TEXT_MAX = 40_000, ROOMS_MAX = 300, RATE_MAX = 5, RATE_S = 5;
/** Nobody asked for the room for 12 hours: it goes. */
const IDLE_S = 12 * 3600;

/** rev: the room's revision when it last changed. */
interface Message { id: number; at: number; by: number; by_name: string; text: string; deleted: boolean; rev: number }
/** gone: the messages dropped to make room, newest last; from: the oldest revision that and the messages' own revisions
 * say everything since. */
interface Room { rev: number; seen: number; messages: Message[]; from: number; gone: { id: number; rev: number }[] }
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
/** End every room of a kind of meeting ("poker"): its module or its chat was turned off. */
export const endRooms = (kind: string) => { for (const k of rooms.keys()) if (k.startsWith(kind + ":")) rooms.delete(k) };

/** Drop the rooms nobody has asked for in IDLE_S, and people who haven't sent lately. Runs on every chat request. */
export function sweep(t = clock.now()) {
  for (const [k, r] of rooms) if (t - r.seen > IDLE_S) rooms.delete(k);
  for (const [id, at] of sent) if (t - at[at.length - 1]! >= RATE_S) sent.delete(id);
}

/** The room as `me` sees it: with `since`, a revision of this room they have, only what changed after it (and the ids
 * dropped); otherwise all of it. One nobody has written in is revision 0, and reading it makes nothing. */
function view(room: Room | undefined, since: string | undefined, me: Asker): Dict {
  const n = Number(since), part = !!room && n >= room.from && n <= room.rev;
  return {
    rev: room?.rev ?? 0,
    ...(part ? { since: n, gone: room.gone.filter(g => g.rev > n).map(g => g.id) } : {}),
    messages: (room?.messages ?? []).filter(m => !part || m.rev > n).map(m => ({ id: m.id, at: m.at, by: m.by, by_name: m.by_name, mine: m.by === me.id, text: m.text, deleted: m.deleted,
      can_delete: !m.deleted && (m.by === me.id || me.lead) })),
  };
}

export function readRoom(key: string, rev: string | undefined, me: Asker): Reply {
  const room = rooms.get(key), at = room?.rev ?? 0;
  if (room) room.seen = clock.now();
  return [rev === String(at) ? { rev: at, unchanged: true } : view(room, rev, me), 200];
}

/** Past its limits a room drops the oldest message of whoever has the most (in messages, or in characters when those are
 * over), so one person's flood pushes out their own words and not everyone else's. The newest always stays. */
function trim(room: Room) {
  for (;;) {
    const over = room.messages.length > MESSAGES_MAX, size = (m: Message) => over ? 1 : len(m.text);
    if (!over && room.messages.reduce((n, m) => n + size(m), 0) <= ROOM_TEXT_MAX) return;
    const by = new Map<number, number>();
    for (const m of room.messages) by.set(m.by, (by.get(m.by) ?? 0) + size(m));
    // Among equals, whoever's oldest message is the oldest.
    const old = room.messages.slice(0, -1).reduce((a, m) => by.get(m.by)! > by.get(a.by)! ? m : a);
    room.messages.splice(room.messages.indexOf(old), 1);
    room.gone.push({ id: old.id, rev: room.rev });
    if (room.gone.length > MESSAGES_MAX) room.from = room.gone.shift()!.rev;
  }
}

/** rev, here and below: the revision the page has, so the reply is only what changed since. */
export function postMessage(key: string, v: unknown, me: Asker, rev?: string): Reply {
  const text = typeof v === "string" ? strip(v.replace(/\r\n?/g, "\n")) : "", t = clock.now();
  if (!text) return err(400, "Type a message first");
  if (len(text) > CHAT_TEXT_MAX) return err(400, `A message holds up to ${CHAT_TEXT_MAX} characters`);
  const lately = (sent.get(me.id) ?? []).filter(x => t - x < RATE_S);
  if (lately.length >= RATE_MAX) return err(429, "You're sending messages too fast; wait a few seconds");
  let room = rooms.get(key);
  if (!room) {
    if (rooms.size >= ROOMS_MAX) return err(409, "Too many meetings have a chat right now; try again later");
    rooms.set(key, room = { rev: 0, seen: t, messages: [], from: seq + 1, gone: [] });
  }
  sent.set(me.id, [...lately, t]);
  room.seen = t;
  room.rev = ++seq;
  room.messages.push({ id: seq, at: t, by: me.id, by_name: me.name, text, deleted: false, rev: seq });
  trim(room);
  return [view(room, rev, me), 201];
}

/** Deleting keeps the message's place, without its words. boss: who else may, as the refusal says it. */
export function deleteMessage(key: string, id: string, me: Asker, boss: string, rev?: string): Reply {
  const room = rooms.get(key), m = room?.messages.find(x => String(x.id) === id);
  if (!room || !m) return err(404, "Message not found");
  if (m.by !== me.id && !me.lead) return err(403, `Only its writer, ${boss} or an admin can delete a message`);
  room.seen = clock.now();
  if (!m.deleted) { m.text = ""; m.deleted = true; m.rev = room.rev = ++seq }
  return [view(room, rev, me), 200];
}
