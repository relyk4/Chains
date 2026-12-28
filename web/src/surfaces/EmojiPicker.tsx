// The emoji picker (#863): shared/emoji.ts's list in its groups under a search, with a row of the ones you picked last.
// Focus stays in the search: the arrows move over the grid, Enter picks, Escape closes. `keep` leaves it open after a
// pick (the chat box); a reaction's closes.
import { useId, useMemo, useState, type KeyboardEvent, type ReactElement } from 'react';
import { EMOJI, emojiName, searchEmoji } from '../../../shared/emoji';
import { recentEmoji, usedEmoji } from '../state/chat';
import { Pop } from '../ui/menus';

const COLS = 8;
interface Cell { e: string; name: string }
interface Section { name: string; from: number; cells: readonly Cell[] }

/** open: only when who shows it needs to know it's open. back: takes the focus when it closes, unless something else was clicked. */
export function EmojiPicker({ id, trigger, onPick, keep, open, onOpenChange, back }: { id: string; trigger: ReactElement; onPick: (e: string) => void; keep?: boolean; open?: boolean; onOpenChange?: (o: boolean) => void; back?: () => void }) {
  const [own, setOwn] = useState(false), on = open ?? own;
  const set = (o: boolean) => { setOwn(o); onOpenChange?.(o) };
  return <Pop id={id} label="Pick an emoji" className="menu emo" trigger={trigger} open={on} onOpenChange={set} back={back}>
    <Grid id={id} onPick={e => { usedEmoji(e); onPick(e); if (!keep) set(false) }} />
  </Pop>;
}

function Grid({ id, onPick }: { id: string; onPick: (e: string) => void }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), hid = useId();
  // Read as it opens, so the row doesn't move under the pointer while you pick several.
  const [recent] = useState(recentEmoji);
  const sections = useMemo(() => {
    const out: Section[] = [];
    let from = 0;
    const add = (name: string, cells: readonly Cell[]) => { if (cells.length) out.push({ name, from, cells }); from += cells.length };
    if (q.trim()) add('Found', searchEmoji(q));
    else { add('Recent', recent.map(e => ({ e, name: emojiName(e) }))); for (const g of EMOJI) add(g.name, g.list) }
    return out;
  }, [q, recent]);
  const n = sections.reduce((t, s) => t + s.cells.length, 0), cur = sections.find(s => at < s.from + s.cells.length), on = cur?.cells[at - cur.from];
  const go = (i: number) => { setAt(i); document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: 'nearest' }) };
  /** The cell above or below, in the same column, or the row's last when it is shorter. */
  const row = (d: 1 | -1) => {
    if (!cur) return at;
    const i = at - cur.from, col = i % COLS, next = i - col + d * COLS;
    if (next >= 0 && next < cur.cells.length) return cur.from + Math.min(next + col, cur.cells.length - 1);
    const s = sections[sections.indexOf(cur) + d];
    if (!s) return at;
    const start = d > 0 ? 0 : Math.floor((s.cells.length - 1) / COLS) * COLS;
    return s.from + Math.min(start + col, s.cells.length - 1);
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    // Left and Right belong to the text while there is some.
    const to = e.key === 'ArrowDown' ? row(1) : e.key === 'ArrowUp' ? row(-1) : q ? null : e.key === 'ArrowRight' ? Math.min(at + 1, n - 1) : e.key === 'ArrowLeft' ? Math.max(at - 1, 0) : null;
    if (to !== null) { e.preventDefault(); go(to) }
    else if (e.key === 'Enter') { e.preventDefault(); if (on) onPick(on.e) }
  };
  return <>
    <input type="search" id={`${id}-q`} className="emo-q" autoFocus autoComplete="off" placeholder="Search emoji" aria-label="Search emoji" role="combobox" aria-expanded aria-controls={`${id}-l`} aria-activedescendant={on ? `${id}-${at}` : undefined}
      value={q} onChange={e => { setQ(e.target.value); setAt(0) }} onKeyDown={key} />
    <div className="emo-l" id={`${id}-l`} role="listbox" aria-label="Emoji">
      {sections.map(s => <div key={s.name} role="group" aria-labelledby={`${hid}-${s.name}`}>
        <p className="emo-h" id={`${hid}-${s.name}`}>{s.name}</p>
        <div className="emo-g" role="presentation">
          {s.cells.map((c, i) => <button key={c.e} type="button" role="option" id={`${id}-${s.from + i}`} data-emoji={c.e} aria-label={c.name} aria-selected={s.from + i === at} tabIndex={-1}
            onPointerDown={e => e.preventDefault()} onPointerEnter={() => setAt(s.from + i)} onClick={() => onPick(c.e)}>{c.e}</button>)}
        </div>
      </div>)}
      {n ? null : <p className="muted emo-none">No emoji matches.</p>}
    </div>
    <p className="emo-n" aria-hidden="true">{on ? <><span className="emo-c">{on.e}</span>{on.name}</> : null}</p>
  </>;
}
