// Links in text (#353, decision 114; model/textLinks.ts). LinkText draws text with its `[[item:…]]` links as chips that
// open what they point at, or a muted "gone" chip. LinkTextArea is a textarea where `#` or `[[` at the start of a word
// opens a picker at the caret, and in a comment `@` one of people (a combobox: ↑/↓ move, Enter or Tab insert, Esc closes); away
// from the field, text holding links shows as LinkText, whose chips are the next Tab stops, and a click on its text (not
// a chip) goes back to typing.
// Inside a <label>, name the field with aria-label, or its name takes in the text of the view.
import * as PO from '@radix-ui/react-popover';
import { flushSync } from 'react-dom';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { hasMd, parseMd, type Inline } from '../model/markdown';
import { GONE } from '../../../shared/links';
import { chipText, hasLinks, linkPool, linkToken, linkTrigger, mentionTrigger, parseLinks, rankLinks, splitMentions, whoFits, type LinkHit, type LinkKind } from '../model/textLinks';
import { showDecisions, useDecOn } from '../state/decisions';
import { useStore } from '../state/hooks';
import { showRaid, useRaidOn } from '../state/raid';
import { inFlow, POP_PAD, usePopClass } from '../ui/menus';
import { Ico } from '../ui/Icon';
import { useOpenItem } from './itemLink';

const TITLE: Record<LinkKind, string> = { item: 'f-name', dec: 'dec-title', raid: 'raid-title' };
/** Opens what a chip points at. Opened by key (a click with no detail), its title takes focus, since the chip goes with
 * the text it was in (#648). */
function openLink(kind: LinkKind, id: string, byKey: boolean, open: (id: string) => void) {
  if (kind === 'item') open(id); else if (kind === 'dec') showDecisions(id); else showRaid(id);
  if (byKey) requestAnimationFrame(() => document.getElementById(TITLE[kind])?.focus());
}

/** What a click on a frozen chip of a kind does (LinkText's `open`); none, and it is drawn as plain text. */
type OpenLink = (kind: LinkKind) => ((id: string) => void) | undefined;
/** fixed: the chip text frozen when it was saved ('' if gone then), drawn as it was and opening only through `open`, since
 * the record keeps what was true then and its plan may not be the one open. */
function Chip({ kind, id, fixed, open }: { kind: LinkKind; id: string; fixed?: string; open?: OpenLink | undefined }) {
  const openItem = useOpenItem(), live = useStore(s => (fixed === undefined ? chipText(s.plan.S, s.plan.C, kind, id) : '')), l = fixed ?? live, to = open?.(kind);
  if (!l) return <span className="chip lt-chip gone" data-link={id} data-tip="What this linked to was deleted"><Ico n="unlink" />{GONE[kind]}</span>;
  if (fixed !== undefined && !to) return <span className="lt-was" data-link={id} data-kind={kind}>{l}</span>;
  return <button type="button" className="chip lt-chip" data-link={id} data-kind={kind} onClick={e => (to ? to(id) : openLink(kind, id, e.detail === 0, openItem))}>{l}</button>;
}

/** text with its links as chips; text without links comes out as it is. frozen: chip texts kept with a saved report
 * (freezeLinks()), so a later rename or delete doesn't change it. open: what a click on one does then.
 * mentions: the people a comment reached, marked. */
export function LinkText({ text, frozen, open, mentions }: { text: string; frozen?: Record<string, string>; open?: OpenLink | undefined; mentions?: readonly string[] }) {
  return <>{parseLinks(text).map(x => x.t === 'text' ? <span key={x.at}>{mentions?.length ? splitMentions(x.s, mentions).map(y => y.hit ? <b key={y.at} className="lt-who">{y.s}</b> : <Fragment key={y.at}>{y.s}</Fragment>) : x.s}</span> : <Chip key={x.at} kind={x.kind} id={x.id} open={open} fixed={frozen ? frozen[`${x.kind}:${x.id}`] ?? '' : undefined} />)}</>;
}

/** Notes with markdown (#416): parseMd()'s tree as elements; links open in a new tab, `[[…]]` links as chips. */
export function MdText({ text }: { text: string }) {
  const bs = useMemo(() => parseMd(text), [text]);
  const inl = (xs: Inline[]): ReactNode[] => xs.map(x => x.t === 'text' ? <Fragment key={x.at}>{x.s}</Fragment> : x.t === 'ref' ? <Chip key={x.at} kind={x.kind} id={x.id} />
    : x.t === 'code' ? <code key={x.at}>{x.s}</code> : x.t === 'a' ? <a key={x.at} href={x.href} target="_blank" rel="noopener noreferrer">{inl(x.c)}</a>
      : x.t === 'b' ? <strong key={x.at}>{inl(x.c)}</strong> : <em key={x.at}>{inl(x.c)}</em>);
  return <span className="md">{bs.map(b => b.t === 'p' ? <span key={b.at} className="md-p">{inl(b.c)}</span> : b.t === 'pre' ? <code key={b.at} className="md-pre">{b.s}</code>
    : b.t === 'ul' ? <ul key={b.at}>{b.items.map(li => <li key={li.at}>{inl(li.c)}</li>)}</ul> : <ol key={b.at} start={b.start}>{b.items.map(li => <li key={li.at}>{inl(li.c)}</li>)}</ol>)}</span>;
}

/** A person the picker offers; mention: what goes after the @. */
export interface WhoHit { id: number; name: string; mention: string }
type Hit = { key: string; label: ReactNode; name: string; token: string };
const linkHit = (h: LinkHit): Hit => ({ key: h.id, name: h.name, token: linkToken(h.kind, h.id), label: h.type ? <span className="lt-ty">{h.type}</span> : <span className="lt-cd">{h.key || h.code}</span> });
const whoHit = (p: WhoHit): Hit => ({ key: String(p.id), name: p.name, token: '@' + p.mention, label: <Ico n="user" /> });
type Area = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & Record<`data-${string}`, string | undefined>;
/** A textarea that links: value and onType as a controlled field's; the rest go to the textarea. id names the picker
 * (`${id}-lt`) and its options (`${id}-lt-<n>`). */
/** md: draws markdown (#416) away from the field, as notes do. who: looks people up by name, so `@` offers them (#693). */
export function LinkTextArea({ value, onType, id, className, onFocus, onBlur, md, who, ...rest }: Area & { value: string; onType: (v: string) => void; id: string; md?: boolean; who?: (q: string) => Promise<WhoHit[]> }) {
  const ta = useRef<HTMLTextAreaElement>(null), shut = useRef(-1), caret = useRef(-1), cls = usePopClass('menu lt-pop');
  const [trig, setTrig] = useState<{ start: number; q: string; who?: boolean } | null>(null), [at, setAt] = useState(0), [moved, setMoved] = useState(false), [pos, setPos] = useState({ x: 0, y: 0 }), [editing, setEditing] = useState(false);
  const S = useStore(s => s.plan.S), C = useStore(s => s.plan.C), decOn = useDecOn(), raidOn = useRaidOn(), on = !!trig, askWho = trig?.who ? trig.q : null;
  // The people found and the search they answer. Until the next answer, those of them whose name has what is typed now
  // stay: a name that no longer fits must not be one Enter away from being told.
  const [found, setFound] = useState<{ q: string; people: WhoHit[] } | null>(null), asking = askWho !== null && found?.q !== askWho;
  useEffect(() => {
    if (askWho === null || !who) return;
    let live = true;
    who(askWho).then(people => { if (live) setFound({ q: askWho, people }) }, () => { if (live) setFound({ q: askWho, people: [] }) });
    return () => { live = false };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- who is the caller's function, new each render
  }, [askWho]);
  const pool = useMemo(() => (on && askWho === null ? linkPool(S, C, decOn, raidOn) : []), [on, askWho, S, C, decOn, raidOn]);
  const hits = useMemo(() => (!trig ? [] : trig.who ? whoFits(found?.people ?? [], trig.q).map(whoHit) : rankLinks(pool, trig.q).map(linkHit)), [pool, trig, found]), sel = Math.min(at, hits.length - 1), lid = id + '-lt';

  const look = (el: HTMLTextAreaElement) => {
    const c = el.selectionStart === el.selectionEnd ? el.selectionStart : -1, m = who && c >= 0 ? mentionTrigger(el.value, c) : null;
    const t: typeof trig = m ? { ...m, who: true } : c >= 0 ? linkTrigger(el.value, c) : null;
    if (!t) shut.current = -1;
    const next = t && t.start !== shut.current ? t : null;
    setTrig(p => (p?.start === next?.start && p?.q === next?.q ? p : next));
    if (next?.who !== trig?.who) setFound(null);
    if (next?.q !== trig?.q) { setAt(0); setMoved(false) }
  };
  const close = () => { shut.current = trig?.start ?? -1; setTrig(null) };
  const insert = (h: Hit) => {
    const el = ta.current; if (!el || !trig) return;
    const end = el.selectionStart, after = value.slice(end), tok = h.token + (/^\s/.test(after) ? '' : ' ');
    setTrig(null);
    el.setSelectionRange(trig.start, end);
    // insertText edits through the browser, so its own Undo (Ctrl+Z) takes the link back; its input event reaches onChange.
    // Where there's no execCommand (jsdom), the text is set directly.
    if (document.execCommand && document.execCommand('insertText', false, tok)) return;
    caret.current = trig.start + tok.length;
    onType(value.slice(0, trig.start) + tok + after);
  };
  // After an insert, the caret goes after the link once the new text is in, before the next key lands.
  useLayoutEffect(() => {
    if (caret.current < 0 || !ta.current) return;
    ta.current.setSelectionRange(caret.current, caret.current); caret.current = -1;
  }, [value]);
  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // The view and its links are drawn before Tab looks for the next stop, so leaving the field by Tab reaches them (#648).
    if (e.key === 'Tab' && !trig) flushSync(() => setEditing(false));
    // An IME's keys (229) belong to the composition, not the picker.
    if (!trig || e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) { setMoved(true); setAt((sel + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length) } }
    // Enter right after a bare # is still a new line, unless the list was moved through.
    else if ((e.key === 'Tab' || (e.key === 'Enter' && (trig.q || moved))) && hits[sel] && !e.shiftKey) { e.preventDefault(); insert(hits[sel]) }
    // Typed faster than the answer comes: Enter and Tab wait for it, rather than break the line or leave the field.
    else if (asking && trig.q && (e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey) e.preventDefault();
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
  };

  // The caret's place: a mirror of the textarea with its text up to the trigger, measured after layout.
  useLayoutEffect(() => {
    const el = ta.current; if (!trig || !el) return;
    const cs = getComputedStyle(el), m = document.createElement('div'), mk = document.createElement('span');
    for (const p of ['font', 'letterSpacing', 'lineHeight', 'padding', 'border', 'boxSizing', 'textTransform', 'wordSpacing', 'tabSize'] as const) m.style[p] = cs[p];
    Object.assign(m.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', width: el.clientWidth + 'px', top: '0', left: '0' });
    m.textContent = el.value.slice(0, trig.start); mk.textContent = '\u200b'; m.append(mk); document.body.append(m);
    const x = el.offsetLeft + mk.offsetLeft - el.scrollLeft, y = el.offsetTop + mk.offsetTop + mk.offsetHeight - el.scrollTop;
    m.remove();
    setPos(p => (p.x === x && p.y === y ? p : { x, y }));
  }, [trig, value]);

  const view = !editing && (hasLinks(value) || (!!md && hasMd(value)));
  return <PO.Root open={on} onOpenChange={o => { if (!o) close() }}>
    <span className="lt">
      <PO.Anchor asChild><span className="lt-at" style={{ left: pos.x, top: pos.y }} /></PO.Anchor>
      <textarea {...rest} ref={ta} id={id} className={(className ? className + ' ' : '') + (view ? 'vh' : '')} value={value} role="combobox" aria-multiline="true" aria-autocomplete="list"
        aria-expanded={on} aria-controls={on ? lid : undefined} aria-activedescendant={on && hits.length ? `${lid}-${sel}` : undefined}
        onChange={e => { onType(e.target.value); if (!(e.nativeEvent as InputEvent).isComposing) look(e.target) }} onCompositionEnd={e => look(e.currentTarget)}
        onKeyDown={key} onKeyUp={e => { if (e.key.startsWith('Arrow') && !(trig && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) look(e.currentTarget) }}
        onClick={e => look(e.currentTarget)} onFocus={e => { setEditing(true); onFocus?.(e) }} onBlur={e => { setEditing(false); setTrig(null); onBlur?.(e) }} />
      {view ? <span className="lt-view" data-ltview={id} onMouseDown={e => { if (!(e.target as Element).closest('button,a')) { e.preventDefault(); ta.current?.focus() } }}>{md ? <MdText text={value} /> : <LinkText text={value} />}</span> : null}
    </span>
    <PO.Portal>
      <PO.Content className={cls} side="bottom" align="start" sideOffset={4} collisionPadding={POP_PAD} style={inFlow('popover')}
        onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()} onEscapeKeyDown={e => e.preventDefault()}
        onInteractOutside={e => { if (e.target === ta.current) e.preventDefault() }}>
        <div id={lid} role="listbox" aria-label={trig?.who ? 'Mention' : 'Link to'} onMouseDown={e => e.preventDefault()}>
          {hits.length ? hits.map((h, i) => <div key={h.token} id={`${lid}-${i}`} role="option" aria-selected={i === sel} className={'lt-o' + (i === sel ? ' on' : '')}
            data-lto={h.key} onMouseEnter={() => setAt(i)} onClick={() => insert(h)}>
            {h.label}<span className="lt-nm">{h.name}</span>
          </div>) : <p className="lt-none">{!trig?.who ? 'Nothing matches.' : !asking ? 'Nobody who can open this plan matches.' : 'Looking…'}</p>}
        </div>
      </PO.Content>
    </PO.Portal>
  </PO.Root>;
}
