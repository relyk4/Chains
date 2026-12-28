// An item's comment thread in its editor (#376, decision 121): newest last, scrolled to the end; your own comments can be
// edited or deleted, and a PM or admin can delete anyone's. Comments live on the server, not in the plan, so nothing
// here goes through mutate(). Keyed by item id by its caller, so a new item starts a new thread.
import { setWatch, watching } from '../state/inbox';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { COMMENT_MAX, COMMENTS_PER_ITEM, deleteComment, editComment, loadThread, mentionable, postComment, refreshCounts, useCommentCount, type ItemComment } from '../state/comments';
import { ago, dtFmt, POLL_MS, store, toast } from '../state/store';
import { Count, IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Arm } from './edparts';
import { missedMentions } from '../model/textLinks';
import { LinkText, LinkTextArea } from './LinkText';

/** Comments being written, by plan and item: opening another item, one click in the Backlog (#743), loses none. */
const drafts = new Map<string, string>();

/** Something else shown in the thread, at its time: a recorded change, on an item's page (#754). */
export interface Mixed { at: number; key: string; el: ReactNode }
/** mixed: shown among the comments by time. watch: off where Watch has its own place. */
export function ItemComments({ pid, id, mixed, watch = true }: { pid: string; id: string; mixed?: readonly Mixed[]; watch?: boolean }) {
  const [list, setList] = useState<ItemComment[] | null>(null), [failed, setFailed] = useState(''), [text, setText0] = useState(drafts.get(`${pid}:${id}`) ?? ''), [busy, setBusy] = useState(false);
  const [ed, setEd] = useState<{ id: number; text: string } | null>(null), rev = useRef(''), box = useRef<HTMLUListElement>(null);
  const setText = (t: string) => { setText0(t); if (t) drafts.set(`${pid}:${id}`, t); else drafts.delete(`${pid}:${id}`) };
  // Still the plan and item this thread was asked for.
  const live = () => store.get().cur?.id === pid;

  // Loaded on open, then polled lightly with the thread's rev, so an unchanged thread costs one short reply.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined, gone = false;
    const tick = async () => {
      try {
        const r = await loadThread(pid, id, rev.current || undefined);
        if (gone || !live()) return;
        if (!('unchanged' in r)) { rev.current = r.rev; setList(r.comments) }
        setFailed('');
      } catch (e) { if (!gone && live()) setFailed((e as Error).message) }
      if (!gone) t = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => { gone = true; clearTimeout(t) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- live() reads the store; pid and id are what the thread is for
  }, [pid, id]);

  // Newest last: keep the end in view as comments arrive.
  const n = (list?.length ?? 0) + (mixed?.length ?? 0);
  useLayoutEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight }, [n]);

  // A poll can land while a request is out: each change applies to the list as it is then, and only while mounted.
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false }, []);
  const after = (f: (l: ItemComment[]) => ItemComment[]) => { rev.current = ''; setList(l => f(l ?? [])); void refreshCounts() };
  const who = (q: string) => mentionable(pid, q);
  /** A mention that reached nobody is said, once the comment is in (#693). */
  const tell = (c: ItemComment) => {
    const miss = missedMentions(c.body, c.mentions);
    if (miss.length) toast(`${miss.join(', ')} reached nobody: no one who can open this plan has that name. Type @ and pick from the list.`);
  };
  const send = async (e: FormEvent) => {
    e.preventDefault(); const t = text.trim(); if (!t || busy) return;
    setBusy(true);
    try { const c = await postComment(pid, id, t); drafts.delete(`${pid}:${id}`); tell(c); if (mounted.current && live()) { after(l => [...l, c]); setText('') } }
    catch (err) { toast.err('Couldn\'t post the comment: ' + (err as Error).message) }
    finally { if (mounted.current) setBusy(false) }
  };
  const save = async () => {
    if (!ed) return; const t = ed.text.trim(); if (!t) return;
    try { const c = await editComment(pid, ed.id, t); tell(c); if (mounted.current && live()) { after(l => l.map(x => x.id === c.id ? c : x)); setEd(null) } }
    catch (err) { toast.err('Couldn\'t save the comment: ' + (err as Error).message) }
  };
  const remove = async (c: ItemComment) => {
    try { await deleteComment(pid, c.id); if (mounted.current && live()) after(l => l.filter(x => x.id !== c.id)) }
    catch (err) { toast.err('Couldn\'t delete the comment: ' + (err as Error).message) }
  };

  const comment = (c: ItemComment) => <li key={c.id} className="icm-c" data-comment={c.id}>
      <div className="icm-h"><span className="icm-w"><span className="icm-a">{c.by_name}</span><span className="muted" data-tip={dtFmt(c.created)}>{ago(c.created)}</span>
        {c.edited ? <span className="muted" data-tip={'Edited ' + dtFmt(c.edited)}>edited</span> : null}</span>
        {c.mine && ed?.id !== c.id ? <IconButton icon="pencil" className="sm quiet" data-editcomment={c.id} label="Edit your comment" onClick={() => setEd({ id: c.id, text: c.body })} /> : null}
        {c.can_delete ? <Arm className="btn sm quiet" data-rmcomment={String(c.id)} icon="trash" label="" aria-label={`Delete ${c.mine ? 'your' : `${c.by_name}'s`} comment`} tip="Delete" armed="Delete?" onFire={() => void remove(c)} /> : null}</div>
      {ed?.id === c.id ? <div className="icm-ed">
        <LinkTextArea id={`icm-ed-${c.id}`} who={who} aria-label="Edit comment" maxLength={COMMENT_MAX} value={ed.text} onType={v => setEd({ id: c.id, text: v })} />
        <div className="icm-acts"><button type="button" className="btn sm" onClick={() => setEd(null)}>Cancel</button><button type="button" className="btn sm pri" data-savecomment={c.id} disabled={!ed.text.trim()} onClick={() => void save()}>Save</button></div>
      </div> : <p className="icm-b"><LinkText text={c.body} mentions={c.mentions} /></p>}
    </li>;
  if (!list) return <p className="muted" data-icm-state={id}>{failed || 'Loading…'}</p>;
  const rows: Mixed[] = list.map(c => ({ at: c.created, key: 'c' + c.id, el: comment(c) }));
  if (mixed) rows.push(...mixed.map(m => ({ ...m, el: <li key={m.key}>{m.el}</li> })));
  rows.sort((a, b) => a.at - b.at);
  return <div className="icm" data-icm={id}>
    {watch ? <WatchItem id={id} /> : null}
    {failed ? <p className="ferr">{failed}</p> : null}
    {rows.length ? <ul className="icm-list" ref={box}>{rows.map(r => r.el)}</ul> : <p className="muted">No comments yet.</p>}
    {list.length >= COMMENTS_PER_ITEM ? <p className="hint">{`This item has the most comments it can hold (${COMMENTS_PER_ITEM}).`}</p>
      : <form className="icm-add" onSubmit={e => void send(e)}>
        <LinkTextArea id={`icm-add-${id}`} who={who} data-comment-add={id} aria-label="Add a comment" maxLength={COMMENT_MAX} placeholder="Add a comment. Type @ to mention someone, # to link an item" value={text} onType={setText} />
        <div className="icm-acts"><button type="submit" className="btn sm pri" data-act="comment" disabled={!text.trim() || busy}>Comment</button></div>
      </form>}
  </div>;
}

/** An item's comment count in the Grid, before its name so a cut-off name keeps it in view (nothing when it has none, or without a sign-in). */
/** Watch this item (#384): its changes and comments, and mentions of you, come to your inbox. */
export function WatchItem({ id, label = 'Watch' }: { id: string; label?: string }) {
  const w = watching.use(), on = !!w?.items.includes(id);
  if (!w) return null;
  return <div className="icm-watch">{w.whole ? <span className="muted"><Ico n="eye" />You watch this whole plan</span>
    : <button type="button" className="btn sm quiet" id="watch-item" aria-pressed={on} onClick={() => void setWatch(!on, id)}><Ico n="eye" />{on ? 'Watching' : label}</button>}</div>;
}

export function CommentBadge({ id }: { id: string }) {
  const n = useCommentCount(id);
  return n ? <span className="icm-n" data-cmts={id} data-tip={`${n} ${n === 1 ? 'comment' : 'comments'}`}><Ico n="message" /><Count n={n} label={`${n} ${n === 1 ? 'comment' : 'comments'}`} /></span> : null;
}
