// Chat in a live meeting (#863), one component for every meeting: ChatButton goes in the meeting's bar, with the unread
// count, and ChatPanel in its page: docked on the right, a sheet over the meeting on a narrow page. Everything typed
// reaches the page as text through React; web addresses become links as in notes. state/chat.ts keeps it live.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CHAT_TEXT_MAX } from '../../../shared/chat';
import { bareLinks } from '../model/markdown';
import { chat, chatDraft, chatOn, chatOpen, deleteMessage, enterChat, inRoom, markRead, sendMessage, setChatOpen, unread, type ChatMessage } from '../state/chat';
import { toast } from '../state/store';
import { people } from '../state/team';
import { Count, IconButton, PanelHeader } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Empty, Skeleton } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { closeEditor } from './Editor';

const pl = (n: number, one: string) => `${n} ${n === 1 ? one : one + 's'}`;
const clock = (sec: number) => new Date(sec * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

/** The meeting's Chat button. module: whose option turns it off; room: "poker:<session>", or null while the page shows
 * no meeting. */
export function ChatButton({ module, room }: { module: string; room: string | null }) {
  const p = people.use(), on = chatOn(p, module), open = chatOpen.use(), n = unread(chat.use());
  useEffect(() => (on && room ? enterChat(room) : undefined), [on, room]);
  if (!on || !room) return null;
  const toggle = () => { if (!open) { closeEditor(); focus('chat-in') } setChatOpen(!open) };
  return <Tip tip={open ? 'Close the chat' : 'Chat with everyone here'}>
    <button className="btn chat-b" id="chat-btn" aria-label={n && !open ? `Chat, ${n} unread` : 'Chat'} aria-expanded={open} aria-controls="chat" onClick={toggle}>
      <Ico n="chat" /><span className="bl">Chat</span>{n && !open ? <Count n={n} /> : null}</button>
  </Tip>;
}

/** The panel, while it's open. note: said above the box ("Chat shows your name"). */
export function ChatPanel({ note }: { note?: string }) {
  const c = chat.use(), open = chatOpen.use(), ref = useRef<HTMLElement>(null);
  // It hangs under the meeting's bar, whose height changes with the page's width.
  useLayoutEffect(() => {
    const main = ref.current?.closest<HTMLElement>('.main'), bar = main?.querySelector<HTMLElement>('.appbar');
    if (!main || !bar) return;
    const set = () => main.style.setProperty('--ab', bar.offsetHeight + 'px'), ro = new ResizeObserver(set);
    set(); ro.observe(bar);
    return () => { ro.disconnect(); main.style.removeProperty('--ab') };
  }, [open, c?.room]);
  if (!c || !open) return null;
  // A letter pressed on a message or a button here isn't one of the page's single-key shortcuts.
  const keys = (e: KeyboardEvent) => { if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) e.stopPropagation() };
  return <aside className="panel open chat" id="chat" ref={ref} aria-label="Chat" onKeyDown={keys}>
    <PanelHeader title="Chat" close={{ label: 'Close the chat', onClick: () => { setChatOpen(false); focus('chat-btn') } }} />
    {c.messages ? <Log key={c.room} messages={c.messages} n={unread(c)} />
      : c.err ? <div className="chat-log"><Empty icon="alert">{`Couldn't load the chat: ${c.err}`}</Empty></div> : <div className="chat-log"><Skeleton label="Loading the chat" /></div>}
    <Box note={note} />
  </aside>;
}

/** How far from the end still counts as at the newest message, in pixels. */
const NEAR = 24;

function Log({ messages, n }: { messages: ChatMessage[]; n: number }) {
  const box = useRef<HTMLDivElement>(null), end = useRef(true), typing = chatDraft.use() !== '';
  // The message with its buttons shown: the one pointed at or focused.
  const [on, setOn] = useState<number | null>(null);
  const last = messages.at(-1)?.id, stop = messages.some(m => m.id === on) ? on : last;
  const toEnd = () => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; markRead() };
  // At the newest message it stays there as more arrive; scrolled up to read, it stays put. Your own message goes to the end.
  const seen = useRef(last);
  useLayoutEffect(() => {
    if (last !== seen.current && messages.at(-1)?.mine) end.current = true;
    seen.current = last;
    if (end.current) toEnd();
  }, [messages, last]);
  // It stays there too as the panel or the box takes some of its height.
  useLayoutEffect(() => {
    const el = box.current!, ro = new ResizeObserver(() => { if (end.current) el.scrollTop = el.scrollHeight });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scroll = () => { const el = box.current!; end.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR; if (end.current) markRead() };
  const move = (e: KeyboardEvent<HTMLElement>) => {
    if (!(e.target as Element).matches('[data-msg]') || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const all = [...box.current!.querySelectorAll<HTMLElement>('[data-msg]')], next = all[all.indexOf(e.target as HTMLElement) + (e.key === 'ArrowUp' ? -1 : 1)];
    if (next) { e.preventDefault(); next.focus() }
  };
  const remove = (m: ChatMessage) => { deleteMessage(m.id).then(() => box.current?.querySelector<HTMLElement>(`[data-msg="${m.id}"]`)?.focus(), (e: Error) => toast('Couldn\'t delete the message: ' + e.message)) };
  return <>
    {/* Not announced while you type (the box says what you wrote). */}
    <div className="chat-log" id="chat-log" ref={box} role="log" aria-label="Messages" aria-live={typing ? 'off' : 'polite'} onScroll={scroll} onKeyDown={move} onPointerLeave={() => setOn(null)}>
      {messages.length ? messages.map((m, i) => {
        const prev = messages[i - 1], first = prev?.by !== m.by, t = clock(m.at);
        return <div key={m.id} className={'chat-m' + (first ? ' first' : '')} data-msg={m.id} role="article" aria-label={`${m.by_name}${m.mine ? ' (you)' : ''}, ${t}`} tabIndex={m.id === stop ? 0 : -1}
          onPointerEnter={() => setOn(m.id)} onFocus={() => setOn(m.id)}>
          {first ? <p className="chat-by"><b>{m.by_name}{m.mine ? <span className="muted"> (you)</span> : null}</b><time>{t}</time></p> : null}
          <p className={'chat-t' + (m.deleted ? ' gone' : '')} dir="auto">{m.deleted ? 'Message deleted' : <Words text={m.text} />}</p>
          {!first && prev && clock(prev.at) !== t ? <time className="chat-at">{t}</time> : null}
          {on === m.id && m.can_delete ? <div className="chat-acts"><IconButton icon="trash" className="sm quiet" data-rmmsg={String(m.id)} label={m.mine ? 'Delete your message' : `Delete ${m.by_name}'s message`} tip="Delete" onClick={() => remove(m)} /></div> : null}
        </div>;
      }) : <Empty icon="chat" id="chat-none">No messages yet. Say hello.</Empty>}
    </div>
    {n ? <button className="btn sm chat-new" id="chat-new" onClick={() => { end.current = true; toEnd() }}><Ico n="arrow-down" />{pl(n, 'new message')}</button> : null}
  </>;
}

/** A message's text, web addresses as links. */
const Words = ({ text }: { text: string }): ReactNode => bareLinks(text).map(x => x.t === 'a' ? <a key={x.at} href={x.href} target="_blank" rel="noopener noreferrer">{x.href}</a> : x.t === 'text' ? <span key={x.at}>{x.s}</span> : null);

/** The box: Enter sends, Shift+Enter starts a new line. */
function Box({ note }: { note?: string }) {
  const text = chatDraft.use(), [err, setErr] = useState('');
  const send = () => {
    const t = text.trim(), room = chat.get()?.room;
    if (!t) return;
    // The box is free for the next message at once; one that wasn't sent comes back, unless something new
    // is there or the page has gone to another meeting.
    chatDraft.set(''); setErr('');
    sendMessage(t).catch((e: Error) => { if (!inRoom(room)) return; setErr(`Not sent: ${e.message}`); if (!chatDraft.get()) chatDraft.set(text) });
  };
  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault(); send();
  };
  return <form className="chat-box" onSubmit={e => { e.preventDefault(); send(); document.getElementById('chat-in')?.focus() }}>
    {note ? <p className="hint chat-note" id="chat-note">{note}</p> : null}
    {err ? <p className="ferr" id="chat-err" role="alert">{err}</p> : null}
    <div className="chat-row">
      <textarea id="chat-in" rows={1} aria-label="Message" placeholder="Send a message" maxLength={CHAT_TEXT_MAX} value={text} onChange={e => { chatDraft.set(e.target.value); setErr('') }} onKeyDown={key} />
      <IconButton icon="send" type="submit" className="pri" id="chat-send" label="Send" tip="Send (Enter)" disabled={!text.trim()} />
    </div>
  </form>;
}
