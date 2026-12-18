// How a roadmap entry looks (#554), in its editor (RoadmapEntry.tsx): colour and name colour (the palette, or any
// colour), size, shape, fill, where its name goes and its dates, a line's style and arrowheads, its layer and place;
// then the arrows from it to other entries. Changes save as they're made, through state/roadmap.ts.
import type { ReactNode } from 'react';
import { isoDay } from '../../../shared/dates';
import { dn } from '../model/core';
import { isKey, isMark, RM_BAR_SHAPES, RM_DASHES, RM_ENDS, RM_FILLS, RM_LABEL_AT, RM_ROUTES, RM_SYM_SHAPES, sizeOf, symDefault } from '../model/roadmap';
import type { RmArrow, RmEntry, RmLabelAt, Roadmap } from '../model/types';
import { PAL, palCss } from '../styles/palette';
import { addArrow, deleteArrow, layer, resetPlace, setArrow, setEntry, softEntry } from '../state/roadmap';
import { beginEdit } from '../state/store';
import { CheckRow, IconButton, Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Item, Menu } from '../ui/menus';

/** A colour, picked from the palette or any colour; auto: the name of having none (absent: one is always set). */
export function ColorField({ id, label, value, auto, set, setSoft }: {
  id: string; label: string; value?: string; auto?: string; set: (c: string | null) => void; setSoft: (c: string) => void;
}) {
  const own = value && !PAL.includes(value) ? value : '';
  return <div className="field" id={id + '-l'}>{label}
    <div className="sws" role="radiogroup" aria-labelledby={id + '-l'} id={id}>
      {auto ? <button type="button" role="radio" className={'sw2 rm-auto' + (value ? '' : ' on')} data-rm-c="auto" aria-checked={!value} aria-label={auto} data-tip={auto} onClick={() => set(null)}><Ico n="x" /></button> : null}
      {PAL.map((c, i) => <button key={c} type="button" role="radio" className={'sw2' + (value === c ? ' on' : '')} data-rm-c={c}
        aria-checked={value === c} aria-label={`Colour ${i + 1}`} style={{ background: palCss(c) }} onClick={() => set(c)} />)}
      {/* The browser's own colour picker, for a colour outside the palette. */}
      <label className={'sw2 rm-cust' + (own ? ' on' : '')} data-tip="Any colour" style={own ? { background: own } : undefined}>
        {own ? null : <Ico n="pencil" />}
        <input type="color" data-rm-c="custom" aria-label={`${label}: any colour`} value={own || '#808080'} onFocus={beginEdit} onChange={x => setSoft(x.target.value)} />
      </label>
    </div></div>;
}

/** A small colour menu (an arrow's, a lane's background): the palette, and auto for none. */
export function SwatchMenu({ id, label, value, auto, set, ...data }: { id: string; label: string; value?: string; auto: string; set: (c: string | null) => void } & Record<`data-${string}`, string>) {
  return <Menu id={id} label={label} className="menu swp" trigger={<button className="btn swp-t" aria-label={label} {...data}>
    <span className={'sw2' + (value ? '' : ' rm-auto')} style={value ? { background: palCss(value) } : undefined}>{value ? null : <Ico n="x" />}</span><Ico n="chev-down" /></button>}>
    <div className="sws">
      <Item className={'sw2 rm-auto' + (value ? '' : ' on')} data-col="auto" aria-label={auto} onSelect={() => set(null)}><Ico n="x" /></Item>
      {PAL.map((c, k) => <Item key={c} className={'sw2' + (c === value ? ' on' : '')} data-col={c} aria-label={`Colour ${k + 1}`} onSelect={() => set(c)}><span className="rm-swi" style={{ background: palCss(c) }} /></Item>)}
    </div>
  </Menu>;
}

/** Sizes to pick from, in pixels, by what the size is of. */
const PRESETS = { bar: [16, 24, 36, 52], mk: [14, 20, 30, 44], text: [11, 13, 18, 28], line: [1, 2, 4, 6] } as const;
const SIZE_NAMES = ['S', 'M', 'L', 'XL'] as const;
type SizeName = typeof SIZE_NAMES[number];

/** The entry's size: S to XL, or any number of pixels in its range (set when the field is left or Enter pressed). */
function SizeField({ e }: { e: RmEntry }) {
  const k = e.kind, [lo, hi, def] = sizeOf(k), h = e.h ?? def, ps = PRESETS[k === 'bar' || k === 'text' || k === 'line' ? k : 'mk'];
  const name = k === 'bar' ? 'Height' : k === 'text' ? 'Text size' : k === 'line' ? 'Width' : 'Size';
  const at = (ps as readonly number[]).indexOf(h), put = (v: string) => { const n = Math.round(Number(v)); if (Number.isFinite(n) && n !== h) setEntry(e.id, x => { x.h = Math.max(lo, Math.min(hi, n)) }) };
  return <div className="field" id="rm-size-l">{name}
    <div className="rm-size">
      <Segmented<SizeName | ''> aria-labelledby="rm-size-l" id="rm-size" attr="data-rm-size" value={at < 0 ? '' : SIZE_NAMES[at]!}
        choices={SIZE_NAMES.map((s, i) => ({ v: s, label: s, tip: `${ps[i]} pixels` }))} onPick={s => { if (s) setEntry(e.id, x => { x.h = ps[SIZE_NAMES.indexOf(s)]! }) }} />
      {/* Keyed by the size, so a drag or a preset shows here too. */}
      <input key={h} type="number" className="rm-px" id="rm-h" aria-label={`${name} in pixels, ${lo} to ${hi}`} min={lo} max={hi} defaultValue={h}
        onBlur={x => put(x.target.value)} onKeyDown={x => { if (x.key === 'Enter') put(x.currentTarget.value) }} />
      <span className="muted">px</span>
    </div></div>;
}

/** Everything about how the entry looks. */
export function EntryLook({ e }: { e: RmEntry }) {
  const k = e.kind, mark = isMark(k), set = (f: (x: RmEntry) => void) => setEntry(e.id, f);
  const lps: { v: RmLabelAt | 'auto'; label: string }[] = [...(k === 'bar' ? [{ v: 'auto' as const, label: 'Auto' }] : []), ...(Object.keys(RM_LABEL_AT) as RmLabelAt[]).map(v => ({ v, label: RM_LABEL_AT[v] }))];
  const shapes: Record<string, string> = k === 'bar' ? RM_BAR_SHAPES : RM_SYM_SHAPES;
  return <>
    <ColorField id="rm-col" label={k === 'text' ? 'Text colour' : 'Colour'} value={e.color} auto={k === 'bar' ? undefined : mark ? 'By its status' : 'Default'}
      set={c => set(x => { if (c) x.color = c; else delete x.color })} setSoft={c => softEntry(e.id, x => { x.color = c })} />
    {k === 'bar' || mark ? <ColorField id="rm-ink" label="Name colour" value={e.ink} auto="Default" set={c => set(x => { if (c) x.ink = c; else delete x.ink })} setSoft={c => softEntry(e.id, x => { x.ink = c })} /> : null}
    <SizeField e={e} />
    {k === 'bar' || mark ? <>
      <label className="field" id="rm-shape-l">Shape<Select id="rm-shape" aria-labelledby="rm-shape-l" value={e.shape ?? (k === 'bar' ? 'arrow' : symDefault(k))}
        options={Object.entries(shapes).map(([v, l]) => ({ v, l }))} onChange={v => set(x => { x.shape = v as NonNullable<RmEntry['shape']> })} /></label>
      <div className="field" id="rm-fill-l">Fill<Segmented aria-labelledby="rm-fill-l" id="rm-fill" attr="data-rm-fill" value={e.fill ?? 'solid'}
        choices={Object.entries(RM_FILLS).map(([v, label]) => ({ v: v as keyof typeof RM_FILLS, label }))} onPick={f => set(x => { if (f === 'solid') delete x.fill; else x.fill = f })} /></div>
      <div className="field" id="rm-lp-l">Name<Segmented aria-labelledby="rm-lp-l" id="rm-lp" attr="data-rm-lp" value={e.lp ?? (k === 'bar' ? 'auto' : 'below')} choices={lps}
        onPick={v => set(x => { if (v === 'auto' || (v === 'below' && mark)) delete x.lp; else x.lp = v })} />
        {k === 'bar' ? <span className="hint">Auto: in the bar when it fits, else above it.</span> : null}</div>
      {/* A key date says its day unless told not to (#571); a bar or a symbol only when asked. */}
      {isKey(k) ? <CheckRow cls="ckf" id="rm-dates" checked={e.dates !== false} onChange={v => set(x => { if (v) delete x.dates; else x.dates = false })} inner={<span>Show its date under the name</span>} />
        : <CheckRow cls="ckf" id="rm-dates" checked={!!e.dates} onChange={v => set(x => { if (v) x.dates = true; else delete x.dates })} inner={<span>Show its dates under the name</span>} />}
    </> : null}
    {k === 'line' ? <>
      <div className="field" id="rm-dash-l">Style<Segmented aria-labelledby="rm-dash-l" id="rm-dash" attr="data-rm-dash" value={e.dash ?? 'solid'}
        choices={Object.entries(RM_DASHES).map(([v, label]) => ({ v: v as keyof typeof RM_DASHES, label }))} onPick={d => set(x => { if (d === 'solid') delete x.dash; else x.dash = d })} /></div>
      <div className="field" id="rm-ends-l">Arrowheads<Segmented aria-labelledby="rm-ends-l" id="rm-ends" attr="data-rm-ends" value={e.ends ?? 'none'}
        choices={Object.entries(RM_ENDS).map(([v, label]) => ({ v: v as keyof typeof RM_ENDS, label }))} onPick={n => set(x => { if (n === 'none') delete x.ends; else x.ends = n })} /></div>
    </> : null}
    <div className="field" id="rm-place-l">Layer and place<div className="btns rm-place">
      <button type="button" className="btn sm" id="rm-front" onClick={() => layer(e.id, true)}><Ico n="arrow-up" />Bring to front</button>
      <button type="button" className="btn sm" id="rm-back" onClick={() => layer(e.id, false)}><Ico n="arrow-down" />Send to back</button>
      {e.y !== undefined && k !== 'line' ? <button type="button" className="btn sm" id="rm-unpin" onClick={() => resetPlace(e.id)}><Ico n="reset" />Back in line</button> : null}
    </div><span className="hint">{k === 'line' ? 'Drag the line, or either end, to move it.' : 'Drag it up or down to place it anywhere, in another lane or on a bar. Back in line stacks it with the others again.'}</span></div>
  </>;
}

/** The arrows from the entry to others: each one's route, style and colour, where its upright leg stands (the keyboard
 * way to drag it sideways), and a way to add one. ends: the entry's first and last day as drawn. */
export function EntryArrows({ e, rm, nameOf, ends }: { e: RmEntry; rm: Roadmap; nameOf: (x: RmEntry) => string; ends: [number | null, number | null] }) {
  const mine = (rm.arrows ?? []).filter(a => a.from === e.id), byId = new Map(rm.entries.map(x => [x.id, x]));
  const targets = rm.entries.filter(x => x.id !== e.id && x.kind !== 'line' && !mine.some(a => a.to === x.id));
  const row = (a: RmArrow): ReactNode => {
    const to = byId.get(a.to), nm = to ? nameOf(to) : 'Deleted entry';
    // By default the leg stands where the entry ends (starts, for a tree).
    const at = a.leg ? dn(a.leg) : a.route === 'down' ? ends[0] : ends[1] ?? ends[0];
    const bend = (n: number) => { if (at !== null) setArrow(a.id, x => { x.leg = isoDay(at + n) }) };
    return <li key={a.id} className="rm-ar" data-rm-arw={a.id}>
      <Ico n="chev-right" /><span className="rm-arn">{nm}</span>
      <Select aria-label={`Route of the arrow to ${nm}`} value={a.route ?? 'elbow'} options={Object.entries(RM_ROUTES).map(([v, l]) => ({ v, l }))}
        onChange={v => setArrow(a.id, x => { if (v === 'elbow') delete x.route; else x.route = v as NonNullable<RmArrow['route']> })} />
      <Select aria-label={`Style of the arrow to ${nm}`} value={a.dash ?? 'solid'} options={Object.entries(RM_DASHES).map(([v, l]) => ({ v, l }))}
        onChange={v => setArrow(a.id, x => { if (v === 'solid') delete x.dash; else x.dash = v as NonNullable<RmArrow['dash']> })} />
      <SwatchMenu id={'rm-arc-' + a.id} label={`Colour of the arrow to ${nm}`} value={a.color} auto="Default" data-rm-arc={a.id} set={c => setArrow(a.id, x => { if (c) x.color = c; else delete x.color })} />
      {a.route !== 'straight' ? <span className="rm-bend">
        <IconButton icon="chev-left" className="sm" data-rm-arl={a.id} label={`Move the arrow to ${nm} a week earlier`} disabled={at === null} onClick={() => bend(-7)} />
        <IconButton icon="chev-right" className="sm" data-rm-arr={a.id} label={`Move the arrow to ${nm} a week later`} disabled={at === null} onClick={() => bend(7)} />
        {a.leg ? <IconButton icon="reset" className="sm" data-rm-ar0={a.id} label={`Put the arrow to ${nm} back where it was`} onClick={() => setArrow(a.id, x => { delete x.leg })} /> : null}
      </span> : null}
      <IconButton icon="trash" className="sm danger" data-rm-arx={a.id} label={`Delete the arrow to ${nm}`} onClick={() => deleteArrow(a.id)} />
    </li>;
  };
  return <div className="field" id="rm-arw-l">Arrows to other entries
    {mine.length ? <ul className="rm-ars">{mine.map(row)}</ul> : null}
    {targets.length ? <Select id="rm-arw-add" aria-labelledby="rm-arw-l" value="" options={[{ v: '', l: 'Add an arrow to…' }, ...targets.map(x => ({ v: x.id, l: nameOf(x) }))]}
      onChange={v => { if (v) addArrow(e.id, v) }} /> : null}
    <span className="hint">Or drag the dot at its right onto another entry. Drag an arrow sideways on the chart to move it.</span>
  </div>;
}
