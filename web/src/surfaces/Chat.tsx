// Chat in a live meeting (#863), one component for every meeting: ChatButton goes in the meeting's bar, with the unread
// count, and ChatPanel in its page: docked on the right, a sheet over the meeting on a narrow page. Everything typed
// reaches the page as text through React. ChatLog.tsx draws the messages, ChatBox.tsx the box; state/chat.ts keeps it live.
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { chat, chatOn, chatOpen, enterChat, setChatOpen, unread } from '../state/chat';
import { people } from '../state/team';
import { Count, PanelHeader } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Empty, Skeleton } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { ChatBox } from './ChatBox';
import { ChatLog } from './ChatLog';
import { closeEditor } from './Editor';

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
    {c.messages ? <ChatLog key={c.room} messages={c.messages} n={unread(c)} />
      : c.err ? <div className="chat-log"><Empty icon="alert">{`Couldn't load the chat: ${c.err}`}</Empty></div> : <div className="chat-log"><Skeleton label="Loading the chat" /></div>}
    <ChatBox note={note} />
  </aside>;
}
