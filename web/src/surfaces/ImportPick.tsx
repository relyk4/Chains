// The Import dialog's preview (#186): every row of the file as the item it will make, laid out as the plan's tree, each
// with a box that picks it for the import and the parent it goes under (#239), and the search, filters and Select
// all/none above. The tree and the tick rules are in model/importPick.ts; Import.tsx holds the ticks and the parents
// picked, since Import reads them.
import { memo, useMemo, useRef, useState, type CSSProperties, type Dispatch, type FocusEvent, type SetStateAction } from 'react';
import { GLYPH, KIND } from '../model/core';
import type { ItemType } from '../model/types';
import { setTicks, tickState, untickOnly, type PNode, type Ticks } from '../model/importPick';
import { Checkbox, Select, type Opt } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { rowKeys, useWindow } from '../ui/useWindow';

/** An item's row in the list. */
const ROW = 'tr[data-imk]';

/** What importing into the open plan does to a node's item (k '' when importing into a new plan, or for a row that
 * makes nothing); e is the item it matches and code that item's label; amb: it could be more than one in the plan; skip:
 * nothing is done with it, for that or because it goes under one that could;
 * clash: the kind of the plan's item that already has its ticket key ('' for none, #663). */
export interface Res { k: 'new' | 'upd' | 'same' | ''; code: string; e: string; amb: boolean; skip: boolean; clash: ItemType | '' }
/** Why a row of the file makes nothing: in its Name cell, and on its greyed box. */
const WHY = { name: ['No name: not imported', 'has no name'], dup: ['Repeated key: not imported', 'repeats a ticket key from a row above'] } as const;
interface Act { tick: (i: number, v: boolean) => void; fold: (k: string) => void; also: (i: number) => void; under: (row: number, v: string) => void }

/** The item's mark: the map's status glyph for a task, milestone or external, the sprite's icon for a group. */
function Mark({ n }: { n: PNode }) {
  if (n.type === 'obj' || n.type === 'feat') return <Ico n={n.type === 'obj' ? 'tree' : 'gantt'} />;
  const g = n.type && GLYPH[n.type];
  return g ? <span className={`${g} ${n.type === 'ms' && n.status === 'done' ? 'reached' : n.status}`}></span> : null;
}

/** at: the row's place in the whole list, counted as a screen reader does, the head as 1 (#859). g: where the node goes
 * (the Goes under cell): l as shown; v the parent as the cell's Select names it ('f:id' or 'o:id' an item of the plan,
 * 'r:row' an item a row of the file makes, 'a' a group the import makes up, 'pick' none yet, 'left'
 * none, so it is left out). opts: the parents a row may pick; over: one is picked. */
const Row = memo(function Row({ n, i, at, st, open, res, warn, wn, act, g, opts, over }: {
  n: PNode; i: number; at: number; st: number; open: boolean | null; res: Res | null; warn: string; wn: number; act: Act; g: Opt; opts: readonly Opt[] | null; over: boolean;
}) {
  const what = [n.key, n.name].filter(Boolean).join(' ');
  // The list of parents is made when the row's is first opened (#655): a Select holds every choice, and every feature
  // of the file as a choice on every row was most of what a long file took to show. Until then, its button's look.
  const [live, setLive] = useState(false);
  return <>
    <tr className={n.type ?? 'none'} data-imk={n.k} aria-rowindex={at}>
      <td className="imck">{!n.type ? <Checkbox checked={false} disabled aria-label={`Row ${+n.k.slice(1) + 2} of the file ${WHY[n.why || 'name'][1]} and makes nothing`} />
        : g.v === 'pick' ? <Checkbox checked={false} disabled aria-label={`${g.l} for ${what} to import it`} />
          : <Checkbox checked={st === 2 ? true : st === 1 ? 'indeterminate' : false} onChange={v => act.tick(i, v)} aria-label={open === null ? `Import ${what}` : `Import ${what} and everything under it`} />}</td>
      <td className="imkey">{n.key}</td>
      <td className="imnm" style={{ '--d': n.depth } as CSSProperties}>
        {open === null ? <span className="gcar"></span>
          : <button type="button" className="gcar imcar" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${n.name}`} data-tip={open ? 'Collapse' : 'Expand'} onClick={() => act.fold(n.k)}><Ico n={open ? 'chev-down' : 'chev-right'} /></button>}
        {n.type ? n.name : <span className="muted">{WHY[n.why || 'name'][0]}</span>}</td>
      <td className="imty"><Mark n={n} />{n.type ? KIND[n.type] : ''}{n.ftype ? <span className="muted">{n.type ? ` · ${n.ftype}` : n.ftype}</span> : null}</td>
      <td className="imun">{!(opts && g.v) ? g.l : live
        ? <Select aria-label={`${what} goes under`} value={g.v} defaultOpen onChange={v => { if (v !== g.v) act.under(n.rows[0]!, v) }}
          options={[...over ? [{ v: '', l: 'Back to default' }] : [], ...opts.some(o => o.v === g.v) ? [] : [g], ...opts]} />
        : <button type="button" className="sel" role="combobox" aria-haspopup="listbox" aria-expanded={false} aria-label={`${what} goes under`} value={g.v}
          onClick={() => setLive(true)} onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setLive(true) } }}><span>{opts.find(o => o.v === g.v)?.l ?? g.l}</span></button>}</td>
      <td>{n.fstatus}</td><td>{n.owner}</td><td>{n.due}</td>
      {res ? <td className="imres">{res.amb ? <span className="muted">Several match</span> : res.skip ? <span className="muted">Skipped</span> : res.k === 'new' && res.clash ? <span className="chip late">{`New: key in use (${KIND[res.clash].toLowerCase()})`}</span> : res.k === 'new' ? <span className="chip ok">New</span> : res.k === 'upd' ? `Updates ${res.code}` : res.k === 'same' ? <span className="muted">No change</span> : null}</td> : null}
    </tr>
    {warn ? <tr className="imw" data-imw={n.k}><td></td><td colSpan={res ? 8 : 7}><Ico n="alert" />{`Depends on ${warn} (not selected)`}<button type="button" className="lnk inl" onClick={() => act.also(i)}>{wn === 1 ? 'Also select it' : 'Also select them'}</button></td></tr> : null}
  </>;
});

/** The rows (by node index) that ticked rows of node i wait on and that aren't ticked. A row whose item the plan
 * already has (has) isn't one: the link is made to the plan's item (#663). */
function waits(n: PNode, on: ReadonlySet<number>, rowDeps: readonly number[][], has: ReadonlyMap<number, string> | null) {
  return [...new Set(n.rows.filter(r => on.has(r)).flatMap(r => rowDeps[r]!).filter(d => !on.has(d) && !has?.has(d)))];
}

export function ImportPick({ nodes, T, setT, res, rowDeps, has, need, goes, opts, under, pickUnder }: {
  nodes: readonly PNode[]; T: Ticks; setT: Dispatch<SetStateAction<Ticks>>; res: readonly Res[] | null; rowDeps: readonly number[][]; has: ReadonlyMap<number, string> | null; need: (j: number) => boolean;
  goes: readonly Opt[]; opts: { feat: readonly Opt[]; obj: readonly Opt[] }; under: ReadonlyMap<number, string>; pickUnder: (row: number, v: string) => void;
}) {
  const [q, setQ] = useState(''), [ty, setTy] = useState(''), [hideDone, setHideDone] = useState(false), [onlyNew, setOnlyNew] = useState(false);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  // Only new means something only while importing into this plan.
  if (onlyNew && !res) setOnlyNew(false);
  const rowNode = useMemo(() => { const a: number[] = []; nodes.forEach((n, i) => { for (const r of n.rows) a[r] = i }); return a }, [nodes]);
  const types = useMemo(() => [...new Set(nodes.map(n => n.ftype).filter(Boolean))], [nodes]);
  const st = useMemo(() => tickState(nodes, T.on), [nodes, T.on]);
  // hits: the rows the search and filters find (Select all and none act on them); shown: those and the groups above
  // them, less what's under a collapsed group.
  const { shown, hits, filt } = useMemo(() => {
    const ql = q.trim().toLowerCase(), filt = !!(ql || ty || hideDone || onlyNew), vis = nodes.map(() => false), hits: number[] = [];
    const match = (n: PNode, i: number) => n.type && !n.rows.length ? !filt
      : (!ql || n.key.toLowerCase().includes(ql) || n.name.toLowerCase().includes(ql)) && (!ty || n.ftype === ty) && !(hideDone && n.done) && !(onlyNew && res?.[i]?.k !== 'new');
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]!; if (match(n, i)) { vis[i] = true; if (n.rows.length) hits.push(i) }
      if (vis[i] && n.par >= 0) vis[n.par] = true;
    }
    const shown: number[] = [];
    for (let i = 0; i < nodes.length; i++) if (vis[i]) { shown.push(i); if (shut.has(nodes[i]!.k)) i = nodes[i]!.end - 1 }
    return { shown, hits: hits.reverse(), filt };
  }, [nodes, q, ty, hideDone, onlyNew, res, shut]);
  const act = useMemo<Act>(() => ({
    tick: (i, v) => setT(T => setTicks(nodes, T, [i], v, need, true)),
    fold: k => setShut(s => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n }),
    also: i => setT(T => setTicks(nodes, T, waits(nodes[i]!, T.on, rowDeps, has).map(d => rowNode[d]!), true, need)),
    under: pickUnder,
  }), [nodes, need, setT, rowDeps, has, rowNode, pickUnder]);
  const all = (v: boolean) => setT(T => setTicks(nodes, T, hits, v, need));
  const doneOnly = (i: number) => nodes.slice(i, nodes[i]!.end).every(x => !x.rows.length || x.done);
  const pickDone = (v: boolean) => { setHideDone(v); if (v) setT(T => setTicks(nodes, T, nodes.flatMap((n, i) => n.done && doneOnly(i) ? [i] : []), false, need)) };
  const pickNew = (v: boolean) => { setOnlyNew(v); if (v && res) setT(T => untickOnly(nodes, T, nodes.flatMap((n, i) => n.rows.length && res[i]!.k !== 'new' ? [i] : []))) };
  const tot = nodes.reduce((s, n) => s + n.rows.length, 0), sel = nodes.reduce((s, n) => s + n.rows.filter(r => T.on.has(r)).length, 0);
  // The rows of the file that make nothing (no name, a repeated key) are counted too, so the total is the file's (#662).
  const dead = nodes.reduce((s, n) => s + (n.type ? 0 : 1), 0);
  const label = (d: number) => { const x = nodes[rowNode[d]!]!; return x.key || x.name };
  // Of a long file only the rows the box shows are drawn (#655), between spacer rows as tall as the rest, and the row that
  // has the focus (kept by its k), so scrolling never takes the focus away from the list (#859).
  const [held, setHeld] = useState(''), pin = useMemo(() => held ? shown.findIndex(i => nodes[i]!.k === held) : -1, [held, shown, nodes]);
  const box = useRef<HTMLDivElement>(null), win = useWindow(shown.length, box, ROW, pin);
  const focused = (e: FocusEvent<HTMLElement>) => { const tr = e.currentTarget.contains(e.target) ? e.target.closest('tr') : null; if (tr) setHeld(tr.dataset.imk ?? tr.dataset.imw ?? '') };
  const left = (e: FocusEvent<HTMLElement>) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setHeld('') };
  return <>
    <div className="imtb" role="group" aria-label="Rows to import">
      <span className="srch"><Ico n="search" /><input id="imq" type="search" placeholder="Find by key or name" aria-label="Find rows by key or name" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} /></span>
      {types.length > 1 ? <Select id="imtype" aria-label="Type in the file" value={ty} onChange={setTy} options={[{ v: '', l: 'All types' }, ...types.map(t => ({ v: t, l: t }))]} /> : null}
      {nodes.some(n => n.done) ? <button type="button" className="btn" id="imdone" aria-pressed={hideDone} onClick={() => pickDone(!hideDone)}>Hide done</button> : null}
      {res ? <button type="button" className="btn" id="imnew" aria-pressed={onlyNew} onClick={() => pickNew(!onlyNew)}>Only new</button> : null}
      <button type="button" className="btn" id="imall" onClick={() => all(true)}><Ico n="check" />{filt ? 'Select shown' : 'Select all'}</button>
      <button type="button" className="btn" id="imnone" onClick={() => all(false)}><Ico n="x" />{filt ? 'Unselect shown' : 'Select none'}</button>
    </div>
    <p className="hint" id="imcount" role="status">{`${sel} of ${tot + dead} rows selected${dead ? `, ${dead} can't be imported` : ''}${filt ? `, ${hits.length} match` : ''}.`}</p>
    <div className="imv" ref={box} role="group" aria-label="Rows of the file" tabIndex={-1} onFocus={focused} onBlur={left} onKeyDown={e => { if (win.on) rowKeys(e, e.currentTarget, ROW) }}>
      <table className="gt imgt" id="imprev" aria-rowcount={shown.length + 1}>
        <thead><tr aria-rowindex={1}><th className="imck"><span className="vh">Import</span></th><th>Key</th><th>Name</th><th>Type</th><th>Goes under</th><th>Status</th><th>Owner</th><th>Due</th>{res ? <th className="imres">Result</th> : null}</tr></thead>
        <tbody>{win.parts.map(p => {
          if ('gap' in p) return <tr key={p.k} className="imsp" aria-hidden="true"><td colSpan={res ? 9 : 8} style={{ '--h': `${p.gap * win.rh}px` } as CSSProperties}></td></tr>;
          const i = shown[p.row]!, n = nodes[i]!, w = st[i] ? waits(n, T.on, rowDeps, has) : [], r = n.rows[0];
          return <Row key={n.k} n={n} i={i} at={p.row + 2} st={st[i]!} open={n.end > i + 1 ? !shut.has(n.k) : null} res={res ? res[i]! : null} act={act} wn={w.length}
            warn={w.length ? w.slice(0, 3).map(label).join(', ') + (w.length > 3 ? ` and ${w.length - 3} more` : '') : ''}
            g={goes[i]!} opts={r === undefined ? null : n.type === 'task' ? opts.feat : n.type === 'feat' ? opts.obj : null} over={r !== undefined && under.has(r)} />;
        })}</tbody>
      </table>
      {shown.length ? null : <p className="empty">No rows match.</p>}
    </div>
  </>;
}
