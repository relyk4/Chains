// The chat's box (#863): Enter sends, Shift+Enter starts a new line. The smiley opens the emoji picker, which puts what
// you pick at the caret; a colon and two letters suggest emoji by name (a combobox: ↑/↓ move, Enter or Tab insert,
// Escape leaves the text), as `#` does for links in notes.
import { footBar } from '../ui/foot';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CHAT_TEXT_MAX } from '../../../shared/chat';
import { emojiTrigger, searchEmoji } from '../../../shared/emoji';
import { chat, chatDraft, inRoom, sendMessage, usedEmoji } from '../state/chat';
import { IconButton } from '../ui/controls';
import { EmojiPicker } from './EmojiPicker';

const SUGGEST = 6;

/** note: said above the box ("Chat shows your name"). */
export function ChatBox({ note }: { note?: string }) {
  const text = chatDraft.use(), [err, setErr] = useState(''), ta = useRef<HTMLTextAreaElement>(null), caret = useRef(-1);
  // The `:name` being typed; shut: where one was closed with Escape, so it stays closed until the caret leaves it.
  const [trig, setTrig] = useState<{ start: number; q: string } | null>(null), [at, setAt] = useState(0), shut = useRef(-1);
  const hits = trig ? searchEmoji(trig.q, SUGGEST) : [], sel = Math.min(at, hits.length - 1);
  // Counted as the server does, an emoji's code points, not its bytes.
  const size = [...text.trim()].length, long = size > CHAT_TEXT_MAX;
  const look = (el: HTMLTextAreaElement) => {
    const t = el.selectionStart === el.selectionEnd ? emojiTrigger(el.value, el.selectionStart) : null;
    if (!t) shut.current = -1;
    if (t?.q !== trig?.q) setAt(0);
    setTrig(t && t.start !== shut.current ? t : null);
  };
  const type = (v: string) => { chatDraft.set(v); setErr('') };
  /** Put s in place of the text from `from` to `to`, with the caret after it. */
  const insert = (s: string, from: number, to: number) => { caret.current = from + s.length; type(text.slice(0, from) + s + text.slice(to)); setTrig(null) };
  useLayoutEffect(() => {
    if (caret.current < 0) return;
    ta.current?.setSelectionRange(caret.current, caret.current); caret.current = -1;
  }, [text]);
  const send = () => {
    const t = text.trim(), room = chat.get()?.room;
    if (!t || long) return;
    // The box is free for the next message at once; one that wasn't sent comes back, unless something new
    // is there or the page has gone to another meeting.
    type(''); setTrig(null);
    sendMessage(t).catch((e: Error) => { if (!inRoom(room)) return; setErr(`Not sent: ${e.message}`); if (!chatDraft.get()) chatDraft.set(text) });
  };
  const take = (e: string) => { if (trig) { usedEmoji(e); insert(e + ' ', trig.start, trig.start + 1 + trig.q.length) } };
  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (hits.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((sel + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length); return }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); take(hits[sel]!.e); return }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut.current = trig!.start; setTrig(null); return }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  };
  const why = long ? `A message holds up to ${CHAT_TEXT_MAX} characters; this one has ${size}` : err;
  return <form className="chat-box" ref={footBar} onSubmit={e => { e.preventDefault(); send(); ta.current?.focus() }}>
    {hits.length ? <div className="menu chat-sug" id="chat-sug" role="listbox" aria-label="Emoji">
      {hits.map((x, i) => <button key={x.e} type="button" role="option" id={`chat-sug-${i}`} data-emoji={x.e} aria-selected={i === sel} tabIndex={-1} onPointerDown={e => e.preventDefault()} onPointerEnter={() => setAt(i)} onClick={() => take(x.e)}>
        <span className="emo-c" aria-hidden="true">{x.e}</span>{x.name}</button>)}
    </div> : null}
    {note ? <p className="hint chat-note" id="chat-note">{note}</p> : null}
    {why ? <p className="ferr" id="chat-err" role="alert">{why}</p> : null}
    <div className="chat-row">
      <textarea id="chat-in" ref={ta} rows={1} role="combobox" aria-label="Message" aria-autocomplete="list" aria-expanded={hits.length > 0} aria-controls="chat-sug" aria-activedescendant={hits.length ? `chat-sug-${sel}` : undefined} placeholder="Send a message"
        value={text} onChange={e => { type(e.target.value); look(e.target) }} onSelect={e => look(e.currentTarget)} onKeyDown={key} onBlur={() => setTrig(null)} />
      <EmojiPicker id="chat-emoji" keep trigger={<IconButton icon="smile" className="quiet" id="chat-emoji-b" label="Emoji" tip="Emoji (or type : and a name)" />} back={() => ta.current?.focus()}
        onPick={e => insert(e, ta.current?.selectionStart ?? text.length, ta.current?.selectionEnd ?? text.length)} />
      <IconButton icon="send" type="submit" className="pri" id="chat-send" label="Send" tip="Send (Enter)" disabled={!text.trim() || long} />
    </div>
  </form>;
}
