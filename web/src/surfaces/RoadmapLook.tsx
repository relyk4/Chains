// How a roadmap entry looks (#554), in its editor (RoadmapEntry.tsx): colour and name colour (the palette, or any
// colour), size, shape, fill, where its name goes and its dates, a line's style and arrowheads, its layer and place;
// then the arrows from it to other entries. Changes save as they're made, through state/roadmap.ts.
import { useState, type ReactNode } from 'react';
import { isoDay } from '../../../shared/dates';
import { dn } from '../model/core';
import { isKey, isMark, RM_BAR_SHAPES, RM_DASHES, RM_ENDS, RM_FILLS, RM_LABEL_AT, RM_ROUTES, RM_SYM_SHAPES, sizeOf, symDefault } from '../model/roadmap';
import type { RmArrow, RmEntry, RmLabelAt, Roadmap } from '../model/types';
import { PAL, PAL_NAMES, palCss } from '../styles/palette';
import { addArrow, deleteArrow, layer, resetPlace, setArrow, setEntry, softArrow, softEntry } from '../state/roadmap';
import { beginEdit } from '../state/store';
import { CheckRow, IconButton, Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';

interface Colours { label: string; value?: string; auto?: string; set: (c: string | null) => void; setSoft: (c: string) => void }
/** The palette, any colour, and auto for none (absent: one is always set). */
function Swatches({ label, value, auto, set, setSoft, ...at }: Colours & { id?: string; 'aria-labelledby'?: string; 'aria-label'?: string }) {
  const own = value && !PAL.includes(value) ? value : '';
  return <div className="sws" role="radiogroup" {...at}>
    {auto ? <button type="button" role="radio" className={'sw2 rm-auto' + (value ? '' : ' on')} data-rm-c="auto" aria-checked={!value} aria-label={auto} data-tip={auto} onClick={() => set(null)}><Ico n="x" /></button> : null}
    {PAL.map((c, i) => <button key={c} type="button" role="radio" className={'sw2' + (value === c ? ' on' : '')} data-rm-c={c}
      aria-checked={value === c} aria-label={PAL_NAMES[i]} data-tip={PAL_NAMES[i]} style={{ background: palCss(c) }} onClick={() => set(c)} />)}
    {/* The browser's own colour picker, for a colour outside the palette. */}
    <label className={'sw2 rm-cust' + (own ? ' on' : '')} data-tip="Any colour" style={own ? { background: own } : undefined}>
      {own ? null : <Ico n="pencil" />}
      <input type="color" data-rm-c="custom" aria-label={`${label}: any colour`} value={own || '#808080'} onFocus={beginEdit} onChange={x => setSoft(x.target.value)} />
    </label>
  </div>;
}

/** A colour, picked from the palette or any colour; auto: the name of having none. */
export function ColorField({ id, ...c }: Colours & { id: string }) {
  return <div className="field" id={id + '-l'}>{c.label}<Swatches {...c} id={id} aria-labelledby={id + '-l'} /></div>;
}

/** The same in a small popover (a lane's colour and background, an arrow's); a pick from the palette closes it. */
export function SwatchMenu({ id, label, value, auto, set, setSoft, ...data }: Colours & { id: string } & Record<`data-${string}`, string>) {
  const [open, setOpen] = useState(false);
  return <Pop id={id} label={label} className="menu swp" open={open} onOpenChange={setOpen} trigger={<button className="btn swp-t" aria-label={label} {...data}>
    <span className={'sw2' + (value ? '' : ' rm-auto')} style={value ? { background: palCss(value) } : undefined}>{value ? null : <Ico n="x" />}</span><Ico n="chev-down" /></button>}>
    <Swatches label={label} value={value} auto={auto} set={c => { set(c); setOpen(false) }} setSoft={setSoft} aria-label={label} />
  </Pop>;
}

/** Sizes to pick from, in pixels, by what the size is of. */
const PRESETS = { bar: [16, 24, 36, 52], mk: [14, 20, 30, 44], text: [11, 13, 18, 28], line: [1, 2, 4, 6] } as const;
const SIZE_NAMES = ['S', 'M', 'L', 'XL'] as const;
type SizeName = typeof SIZE_NAMES[number];

/** The entry's size: S to XL, or any number of pixels in its range (set when the field is left or Enter pressed). */
function SizeField({ e }: { e: RmEntry }) {
  const k = e.kind, [lo, hi, def] = sizeOf(k), h = e.h ?? def, ps = PRESETS[k === 'bar' || k === 'text' || k === 'line' ? k : 'mk'];
  const name = k === 'bar' ? 'Height' : k === 'text' ? 'Text size' : k === 'line' ? 'Width' : 'Size';
  // The box shows the size used: a number out of range goes to its limit, and anything else leaves the size as it was.
  const at = (ps as readonly number[]).indexOf(h), put = (el: HTMLInputElement) => {
    const v = el.value.trim(), n = v && Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : h;
    el.value = String(n);
    if (n !== h) setEntry(e.id, x => { x.h = n });
  };
  return <div className="field" id="rm-size-l">{name}
    <div className="rm-size">
      <Segmented<SizeName | ''> aria-labelledby="rm-size-l" id="rm-size" attr="data-rm-size" value={at < 0 ? '' : SIZE_NAMES[at]!}
        choices={SIZE_NAMES.map((s, i) => ({ v: s, label: s, tip: `${ps[i]} pixels` }))} onPick={s => { if (s) setEntry(e.id, x => { x.h = ps[SIZE_NAMES.indexOf(s)]! }) }} />
      {/* Keyed by the size, so a drag or a preset shows here too. */}
      <input key={h} type="number" className="rm-px" id="rm-px" aria-label={`${name} in pixels, ${lo} to ${hi}`} min={lo} max={hi} defaultValue={h}
        onBlur={x => put(x.target)} onKeyDown={x => { if (x.key === 'Enter') put(x.currentTarget) }} />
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
      <div className="field" id="rm-lp-l">Name position<Segmented aria-labelledby="rm-lp-l" id="rm-lp" attr="data-rm-lp" value={e.lp ?? (k === 'bar' ? 'auto' : 'right')} choices={lps}
        onPick={v => set(x => { if (v === 'auto' || (v === 'right' && mark)) delete x.lp; else x.lp = v })} />
        <span className="hint">{k === 'bar' ? 'Auto: in the bar when it fits, else above it.' : 'In: when the symbol is big enough to hold it, else beside it.'}</span></div>
      {/* A key date shows only its name on the chart (#571): its day and details are in the list under it, unless asked for here. */}
      <CheckRow cls="ckf" id="rm-dates" checked={!!e.dates} onChange={v => set(x => { if (v) x.dates = true; else delete x.dates })}
        inner={<span>{isKey(k) ? 'Show its date and details under the name' : 'Show its dates under the name'}</span>} />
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
      <SwatchMenu id={'rm-arc-' + a.id} label={`Colour of the arrow to ${nm}`} value={a.color} auto="Default" data-rm-arc={a.id} set={c => setArrow(a.id, x => { if (c) x.color = c; else delete x.color })} setSoft={c => softArrow(a.id, x => { x.color = c })} />
      {a.route !== 'straight' ? <span className="rm-bend">
        <IconButton icon="chev-left" className="sm" data-rm-arl={a.id} label={`Move the arrow to ${nm} a week earlier`} disabled={at === null} onClick={() => bend(-7)} />
        <IconButton icon="chev-right" className="sm" data-rm-arr={a.id} label={`Move the arrow to ${nm} a week later`} disabled={at === null} onClick={() => bend(7)} />
        {a.leg ? <IconButton icon="reset" className="sm" data-rm-ar0={a.id} label={`Put the arrow to ${nm} back where it was`} onClick={() => setArrow(a.id, x => { delete x.leg })} /> : null}
      </span> : null}
      <IconButton icon="trash" className="sm danger" data-rm-arx={a.id} label={`Delete the arrow to ${nm}`} onClick={() => deleteArrow(a.id)} />
    </li>;
  };
  return <div className="field" id="rm-arw-l">Arrows to other entries
    {mine.length ? <ul className="stack rm-ars">{mine.map(row)}</ul> : null}
    {targets.length ? <Select id="rm-arw-add" aria-labelledby="rm-arw-l" value="" options={[{ v: '', l: 'Add an arrow to…' }, ...targets.map(x => ({ v: x.id, l: nameOf(x) }))]}
      onChange={v => { if (v) addArrow(e.id, v) }} /> : null}
    <span className="hint">Or drag the dot at its right onto another entry. Drag an arrow sideways on the chart to move it.</span>
  </div>;
}
