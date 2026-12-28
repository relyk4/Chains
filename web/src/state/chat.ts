// Meeting chat (#863): the room of the meeting you're in, its unread count, and whether the panel is open. Live on the
// meeting's own once-a-second poll (decision 92): each meeting's poll calls pollChat(), which asks
// GET /api/chat/<room>?rev=N, so nothing here has a timer and nothing is asked while the meeting's page or the tab isn't
// shown. The room has its own revision, so a message doesn't resend the board. Messages are only ever in memory.
import { emojiOf } from '../../../shared/emoji';
import { api } from './api';
import { cell } from './cell';
import { K, LS, SS } from './prefs';
import { store } from './store';
import { people, type People } from './team';

/** An emoji on a message, and who put it there. */
export interface Reaction { emoji: string; names: string[]; mine: boolean }
/** A message. at: Unix seconds; text is empty once deleted. */
export interface ChatMessage { id: number; at: number; by: number; by_name: string; mine: boolean; text: string; deleted: boolean; can_delete: boolean; reactions: Reaction[] }
/** since: only what changed after that revision, and the ids of messages dropped to make room; else the whole room. */
interface Room { rev: number; messages: ChatMessage[]; since?: number; gone?: number[] }
/** The room you're in: its messages, null until the first answer; err: why they couldn't load. read: the newest message
 * you've seen, so the unread count is the others' messages after it. */
interface Chat { room: string; messages: ChatMessage[] | null; rev: number | null; err: string; read: number }

export const chat = cell<Chat | null>(null);
export const chatOpen = cell(false);
/** What is typed in the box, kept while the panel is closed. */
export const chatDraft = cell('');

/** Is the module's "Chat in the meeting" option on? */
export const chatOn = (p: People | null, module: string) => !!p?.modules.find(m => m.id === module)?.options.find(o => o.id === 'chat')?.on;

const me = () => people.get()?.me.id ?? 0;
const readKey = (room: string) => K.chatRead(me(), room);
const url = (room: string, rest = '') => '/api/chat/' + room + rest;

let asked = 0, asking = '';
/** A room's answer, whole or what changed, put into the messages here. A change older than what's here says nothing new,
 * and one to messages this page no longer has can't be placed; the next poll asks for the room. */
function land(r: Room) {
  const c = chat.get(); if (!c) return;
  let messages = r.messages;
  if (r.since !== undefined) {
    if (!c.messages || c.rev === null || c.rev < r.since || c.rev > r.rev) return;
    const gone = new Set(r.gone), now = new Map(r.messages.map(m => [m.id, m])), had = new Set(c.messages.map(m => m.id));
    messages = [...c.messages.filter(m => !gone.has(m.id)).map(m => now.get(m.id) ?? m), ...r.messages.filter(m => !had.has(m.id))];
  }
  asked++;
  chat.set({ ...c, messages, rev: r.rev, err: '' });
}

/** Ask for what's new. A meeting's poll calls it each time it runs; with no chat on the page it does nothing. */
export async function pollChat(): Promise<void> {
  const c = chat.get();
  // A slow answer isn't asked for twice; another room's doesn't hold this one up.
  if (!c || asking === c.room) return;
  const n = ++asked;
  asking = c.room;
  try {
    const r = await api<Room | { rev: number; unchanged: true }>('GET', url(c.room, c.rev === null ? '' : '?rev=' + c.rev));
    // Your own message or delete answered meanwhile is newer than this.
    if (n === asked && chat.get()?.room === c.room) { if ('unchanged' in r) { if (c.err) chat.set({ ...chat.get()!, err: '' }) } else land(r) }
  } catch (e) {
    // Said in the panel only while there is nothing to show; the plans' poll shows the connection state.
    const now = chat.get();
    if (n === asked && now?.room === c.room && !now.messages) chat.set({ ...now, err: (e as Error).message });
  } finally { if (asking === c.room) asking = '' }
}

const NARROW = 900;
/** The meeting's page shows its chat; the returned function leaves it. On a narrow page, where the panel covers the
 * meeting, it starts closed. */
export function enterChat(room: string): () => void {
  chat.set({ room, messages: null, rev: null, err: '', read: Number(SS.get(readKey(room))) || 0 });
  chatDraft.set('');
  chatOpen.set(LS.get(K.chatOpen(me())) === '1' && innerWidth > NARROW);
  void pollChat();
  return () => { if (chat.get()?.room === room) { chat.set(null); chatOpen.set(false) } };
}

/** Open or close the panel, remembered per person. */
export function setChatOpen(on: boolean) { LS.set(K.chatOpen(me()), on ? '1' : '0'); chatOpen.set(on) }

/** Everything so far has been seen. */
export function markRead() {
  const c = chat.get(), last = c?.messages?.at(-1)?.id ?? 0;
  if (!c || last <= c.read) return;
  SS.set(readKey(c.room), String(last));
  chat.set({ ...c, read: last });
}
/** Is the page still in this room? */
export const inRoom = (room: string | undefined) => chat.get()?.room === room;
export const unread = (c: Chat | null) => c?.messages?.filter(m => m.id > c.read && !m.mine && !m.deleted).length ?? 0;

/** A change to the room: the reply is what changed since the revision here. */
async function act(method: string, rest: string, body: unknown = {}) {
  const c = chat.get();
  if (!c) return;
  const r = await api<Room>(method, url(c.room, rest) + (c.rev ? '?rev=' + c.rev : ''), body);
  if (chat.get()?.room === c.room) land(r);
}
export const sendMessage = (text: string) => act('POST', '', { text });
export const deleteMessage = (id: number) => act('DELETE', '/' + id);
export const react = (id: number, emoji: string, on: boolean) => act('POST', `/${id}/reactions`, { emoji, on });

/** How many of the emoji you picked last are kept: one row of the picker. */
const RECENT = 8;
export function recentEmoji(): string[] {
  try {
    const v = JSON.parse(LS.get(K.emoji(me())) ?? '[]') as unknown;
    return Array.isArray(v) ? [...new Set(v.map(emojiOf).filter(Boolean))].slice(0, RECENT) : [];
  } catch { return [] }
}
export const usedEmoji = (e: string) => { LS.set(K.emoji(me()), JSON.stringify([e, ...recentEmoji().filter(x => x !== e)].slice(0, RECENT))) };

// One panel on the right at a time: a task's panel opening beside a poker round (#809) closes the chat to its button,
// without changing what is remembered.
let drawer = false;
store.subscribe(() => {
  const v = store.get().v, was = drawer;
  drawer = !!v.sel && v.qe !== v.sel && v.drShut !== v.sel || !!v.selRel || v.calOpen;
  if (drawer && !was) chatOpen.set(false);
});
// Whose messages are yours, and which you may delete, are the person's: a demo switch or a new role asks again.
let viewer = '';
people.subscribe(() => {
  const p = people.get()?.me, k = p ? `${p.id}:${p.role}:${p.team_id ?? ''}` : '';
  if (k === viewer) return;
  viewer = k;
  const c = chat.get();
  if (c) { asked++; asking = ''; chat.set({ ...c, messages: null, rev: null, err: '', read: Number(SS.get(readKey(c.room))) || 0 }); void pollChat() }
});
