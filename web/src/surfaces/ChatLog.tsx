// The chat's messages (#863): several in a row from one person under one name, each with its reactions, and its buttons
// (react, delete) while it is pointed at or focused. The arrow keys move between messages.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { emojiName, emojiOnly, QUICK } from '../../../shared/emoji';
import { bareLinks } from '../model/markdown';
import { chatDraft, deleteMessage, markRead, react, type ChatMessage, type Reaction } from '../state/chat';
import { toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Empty } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { EmojiPicker } from './EmojiPicker';

const pl = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const clock = (sec: number) => new Date(sec * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
/** How far from the end still counts as at the newest message, in pixels. */
const NEAR = 24;

/** n: how many of them you haven't read. */
export function ChatLog({ messages, n }: { messages: ChatMessage[]; n: number }) {
  const box = useRef<HTMLDivElement>(null), end = useRef(true), typing = chatDraft.use() !== '';
  // The message with its buttons shown: the one pointed at or focused; picking: the one whose emoji picker is open.
  const [on, setOn] = useState<number | null>(null), [picking, setPicking] = useState<number | null>(null);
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
  // A finger leaves the page as it lifts; the message it tapped keeps its buttons, and so does the focused one.
  const leave = (e: PointerEvent) => { if (e.pointerType !== 'touch') setOn(Number(document.activeElement?.closest<HTMLElement>('[data-msg]')?.dataset.msg) || null) };
  const back = (id: number) => box.current?.querySelector<HTMLElement>(`[data-msg="${id}"]`)?.focus({ preventScroll: true });
  const remove = (m: ChatMessage) => { deleteMessage(m.id).then(() => back(m.id), (e: Error) => toast.err('Couldn\'t delete the message: ' + e.message)) };
  const put = (m: ChatMessage, emoji: string, yes = !m.reactions.some(r => r.emoji === emoji && r.mine)) => { react(m.id, emoji, yes).catch((e: Error) => toast.err('Couldn\'t react: ' + e.message)) };
  return <>
    {/* Not announced while you type (the box says what you wrote). */}
    <div className="chat-log" id="chat-log" ref={box} role="log" aria-label="Messages" aria-live={typing ? 'off' : 'polite'} onScroll={scroll} onKeyDown={move} onPointerLeave={leave}>
      {messages.length ? messages.map((m, i) => {
        const prev = messages[i - 1], first = prev?.by !== m.by, t = clock(m.at);
        return <div key={m.id} className={'chat-m' + (first ? ' first' : '')} data-msg={m.id} role="article" aria-label={`${m.by_name}${m.mine ? ' (you)' : ''}, ${t}`} tabIndex={m.id === stop ? 0 : -1}
          onPointerEnter={() => setOn(m.id)} onFocus={() => setOn(m.id)}>
          {first ? <p className="chat-by"><b>{m.by_name}{m.mine ? <span className="muted"> (you)</span> : null}</b><time>{t}</time></p> : null}
          <p className={'chat-t' + (m.deleted ? ' gone' : emojiOnly(m.text) ? ' big' : '')} dir="auto">{m.deleted ? 'Message deleted' : <Words text={m.text} />}</p>
          {!first && prev && clock(prev.at) !== t ? <time className="chat-at">{t}</time> : null}
          {m.reactions.length ? <div className="chat-rs" role="group" aria-label="Reactions">{m.reactions.map(r => <Chip key={r.emoji} r={r} onClick={() => put(m, r.emoji, !r.mine)} />)}</div> : null}
          {(on === m.id || picking === m.id) && !m.deleted ? <div className="chat-acts" role="group" aria-label="Message actions">
            {QUICK.map(e => <button key={e} type="button" className="btn icon sm quiet chat-e" data-react={e} aria-label={`React with ${emojiName(e)}`} onClick={() => put(m, e)}>{e}</button>)}
            <EmojiPicker id="chat-remoji" open={picking === m.id} onOpenChange={o => setPicking(o ? m.id : null)} onPick={e => put(m, e, true)} back={() => back(m.id)}
              trigger={<IconButton icon="smile" className="sm quiet" data-pickreact={String(m.id)} label="React with another emoji" />} />
            {m.can_delete ? <IconButton icon="trash" className="sm quiet" data-rmmsg={String(m.id)} label={m.mine ? 'Delete your message' : `Delete ${m.by_name}'s message`} tip="Delete" onClick={() => remove(m)} /> : null}
          </div> : null}
        </div>;
      }) : <Empty icon="chat" id="chat-none">No messages yet. Say hello.</Empty>}
    </div>
    {n ? <button className="btn sm chat-new" id="chat-new" onClick={() => { end.current = true; toEnd() }}><Ico n="arrow-down" />{pl(n, 'new message')}</button> : null}
  </>;
}

/** A reaction with its count: press it to add yours or take it back. */
function Chip({ r, onClick }: { r: Reaction; onClick: () => void }) {
  return <Tip tip={r.names.join(', ')}>
    <button type="button" className="chat-r" data-reaction={r.emoji} aria-pressed={r.mine} aria-label={`${emojiName(r.emoji)}, ${pl(r.names.length, 'person', 'people')}${r.mine ? ', including you' : ''}`} onClick={onClick}>
      <span className="emo-c">{r.emoji}</span>{r.names.length}</button>
  </Tip>;
}

/** A message's text, web addresses as links. */
const Words = ({ text }: { text: string }): ReactNode => bareLinks(text).map(x => x.t === 'a' ? <a key={x.at} href={x.href} target="_blank" rel="noopener noreferrer">{x.href}</a> : x.t === 'text' ? <span key={x.at}>{x.s}</span> : null);
