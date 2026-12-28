// The Import dialog (import.js, #impd): a CSV, .xlsx or plan file chosen or pasted, each plan field's column (guessed,
// then checked by the user), the file's rows as the items they make with a box each to pick which to import
// (ImportPick.tsx, #186), a summary, and Import into a new plan or this one. A plan file or full backup opens as new
// plans, never into the open one; a backup lists its plans first (ImportBackup.tsx). The model is in model/import.ts
// and model/importPick.ts.
import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { CField, Computed } from '../model/types';
import { blank, norm, pl } from '../model/core';
import { fromFile, type FileRead } from '../model/importTools';
import { repairPlan } from '../model/importOwn';
import { buildImport, decodeText, FileError, IFIELDS, impApply, impDry, impIdle, impLoose, impNotes, impResults, impSize, impSummary, IMULTI, isJira, isText, readCSV, type Enc, type FieldMap, type ImportSrc, type Rows, type Under } from '../model/import';
import { impTree, tickParents, type PNode, type Ticks } from '../model/importPick';
import { readXlsx } from '../model/xlsx';
import { useCanEdit, usePlan, useStore, useView } from '../state/hooks';
import { mutate, newPlan, setView, toast } from '../state/store';
import { useBack } from '../ui/back';
import { DialogShell } from '../ui/Dialog';
import { Select, type Opt } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { ImportPick, type Res } from './ImportPick';
import { BackupPick, readBackup, type Backup } from './ImportBackup';

/** The files Import reads, for the file picker's accept and the check of a dropped file (#514). */
const IMPORT_EXT = ['.csv', '.tsv', '.txt', '.xlsx', '.json'];
const canImport = (name: string) => IMPORT_EXT.some(x => name.toLowerCase().endsWith(x));

/** The largest file Import reads (#391): bigger ones would stall the page. */
const MAX_FILE = 20 * 1024 * 1024;
/** warn: what of the file could not be read (#652), said with the notes. enc: how a text file's bytes were read (#656). */
type File_ = FileRead & { name: string; warn?: string; enc?: Enc; sheets?: Sheets };
/** A workbook of several sheets (#662): their names, the one read, and reading another. */
interface Sheets { names: string[]; at: number; pick: (at: number) => void }
/** How the file was read, for the line above the column choices: a file that isn't UTF-8 is a guess the person can check. */
const ENC_SAY: Record<Enc, string> = {
  'UTF-8': ', read as UTF-8', 'UTF-16': ', read as UTF-16 (Unicode text)',
  'Windows-1252': ', read as Windows-1252 (Western European), since it is not UTF-8. If letters with accents look wrong in the list, save the file as "CSV UTF-8" and choose it again',
};
const close = () => setView({ importOpen: false });
const sample = (rows: Rows, i: number) => i < 0 ? '' : String(rows.find(r => String(r[i] ?? '').trim())?.[i] ?? '').slice(0, 60);

const NOT_PLAN = 'it is not a plan file from Relyk Chains';
/** A plan file's or a backup's text read; text that isn't JSON is no file of ours, and says so in plain words (#652). */
function fromJson(t: string): unknown { try { return JSON.parse(t) } catch { throw new FileError(NOT_PLAN) } }
/** Why a file or pasted text could not be read: the reader's own words, never an exception's (#652). */
const why = (e: unknown, xlsx = false) => e instanceof FileError ? e.message : xlsx ? 'it is damaged, or is not an Excel (.xlsx) file. Save it again from the spreadsheet, as .xlsx or CSV' : 'it is damaged. Export it again';
/** What of a UTF-8 file's text was not UTF-8 (decodeText's bad), for the notes (#861). */
const badSay = (n: number) => `${pl(n, 'character')} in the file could not be read and ${n === 1 ? 'shows' : 'show'} as "\ufffd": look for ${n === 1 ? 'it' : 'them'} in the list and put ${n === 1 ? 'it' : 'them'} right in the file or after importing.`;
/** What a file cut off inside a quoted cell lost (readCSV's cut), for the notes. */
const cutSay = (c: { line: number; lines: number }) => `The file ends inside a quoted cell that opens on line ${c.line}, so ${c.lines === 1 ? 'that line' : `its last ${c.lines} lines`} could not be read and ${c.lines === 1 ? 'is' : 'are'} not in the list. The export was probably cut off: export it again.`;

/** A plan file, chosen as a file or pasted, opens as a new plan and the dialog closes. One that had to be repaired
 * (#652) opens too, and the dialog stays to say what was done. Returns that message, '' when there was none. */
async function impPlan(j: unknown): Promise<string> {
  const d = norm(j); if (!d) throw new FileError(NOT_PLAN);
  delete d.sample; const fix = repairPlan(d);
  if (!await newPlan(d, d.title)) return '';
  if (fix) return `Imported as a new plan, but the file needed repairs: ${fix}.`;
  close(); toast('Plan file imported as a new plan.'); return '';
}

function Mapping({ f, m, setM, dest, setDest }: { f: File_; m: FieldMap; setM: (m: FieldMap) => void; dest: string; setDest: (s: string) => void }) {
  const title = usePlan().S.title, cur = useStore(s => s.cur), edit = useCanEdit();
  // A heading on several columns says so (#662): Jira writes one column per label, and a field that takes several reads all.
  const cols = useMemo(() => {
    const at = new Map<string, number[]>(); f.head.forEach((h, i) => { const l = at.get(h); if (l) l.push(i); else at.set(h, [i]) });
    return (all: boolean) => f.head.map((h, i) => { const same = at.get(h)!, n = same.length; return { v: String(i), l: !h ? 'Column ' + (i + 1) : n < 2 ? h : all ? `${h} (all ${n} are read)` : `${h} (${same.indexOf(i) + 1} of ${n})` } });
  }, [f.head]);
  return <>
    <p className="hint">{`${pl(f.rows.length, 'row')} in ${f.sheets ? `sheet "${f.sheets.names[f.sheets.at]}" of ` : ''}${f.name}${f.enc ? ENC_SAY[f.enc] : ''}.${f.tool ? ` This looks like an export from ${f.tool.name}: ${f.tool.say}` : isJira(f.head) ? ' This looks like a Jira export: epics become features, the issues above them objectives, and other issues tasks.' : ''} Check that each plan field reads from the right column; the one marked * is needed.`}</p>
    <div className="imt">{IFIELDS.map(([k, l, req]) => <Fragment key={k}>
      <label htmlFor={'im-' + k}>{l + (req ? ' *' : '')}</label>
      {/* Columns are positional: their headings may repeat or be blank, so a choice's value is its index. */}
      <Select id={'im-' + k} data-imf={k} value={String(m[k])} onChange={v => setM({ ...m, [k]: +v })}
        options={[{ v: '-1', l: 'Not in file' }, ...cols(IMULTI.has(k))]} />
      {/* Type's sample is the file's own word, as the row list shows it (#660). */}
      {req && m[k]! < 0 ? <span className="ferr" id={'ix-' + k}>Choose a column</span> : <span className="muted imex" id={'ix-' + k}>{sample(f.rows, k === 'type' ? f.from?.get(m.type!)?.[0] ?? m[k]! : m[k]!)}</span>}
    </Fragment>)}</div>
    <div className="two" style={{ marginTop: 'var(--s4)' }}>
      <label className="field">Import into<Select id="im-dest" value={dest} onChange={setDest} options={[{ v: 'new', l: 'A new plan' }, ...(cur && edit ? [{ v: 'cur', l: `This plan (${title})` }] : [])]} /></label>
    </div>
  </>;
}

/** Where rows that name no parent go (#239), as the dialog keeps it: an item of the plan ('f:id', 'o:id') or '' for a
 * new one, named by fname or oname. */
interface Spots { fid: string; fname: string; oid: string; oname: string }

/** One "go in" choice: an item already in the plan (opts, listed first, into this plan) or a new one, named in the
 * field beside it. Into a new plan there is only the name. */
function GoIn({ id, label, kind, opts, v, setV, name, setName }: {
  id: string; label: string; kind: string; opts: readonly Opt[] | null; v: string; setV: (v: string) => void; name: string; setName: (s: string) => void;
}) {
  return <div className="two">
    {opts ? <label className="field">{label}<Select id={id} value={v} onChange={setV} options={[...opts, { v: '', l: `A new ${kind}` }]} /></label> : null}
    {!opts || !v ? <label className="field">{opts ? `New ${kind}'s name` : `${label} a new ${kind} named`}<input id={id + 'name'} value={name} onChange={e => setName(e.target.value)} /></label> : null}
  </div>;
}

/** The Spots a file starts with: the feature selected in the plan, if any, takes tasks with no feature, and its
 * objective (or the objective selected) features with no objective. */
function initSpots(C: Computed, sel: string | null, base: string): Spots {
  const it = sel ? C.map[sel] : undefined, o = it?.type === 'obj' ? it.id : it?.type === 'feat' ? it.parent : null;
  return { fid: it?.type === 'feat' ? 'f:' + it.id : '', fname: 'Ungrouped', oid: o ? 'o:' + o : '', oname: base };
}

/** The import's source: the mapping, the Spots and the parents picked per row, less any plan item that's gone (or
 * every one, into a new plan). */
function useSrc(f: File_, m: FieldMap, sp: Spots, under: ReadonlyMap<number, string>, cur: boolean, C: Computed, fields: readonly CField[] | undefined) {
  const isA = (v: string, t: 'feat' | 'obj') => cur && v[0] === t[0] && C.map[v.slice(2)]?.type === t;
  const fOk = isA(sp.fid, 'feat'), oOk = isA(sp.oid, 'obj');
  return useMemo<ImportSrc>(() => {
    const und = new Map<number, Under>();
    for (const [ri, v] of under) {
      const t = v[0] === 'f' ? 'feat' : 'obj';
      if (v[0] === 'r') und.set(ri, { row: +v.slice(2) }); else if (cur && C.map[v.slice(2)]?.type === t) und.set(ri, { id: v.slice(2), type: t });
    }
    return {
      head: f.head, rows: f.rows, m, under: und, ...(cur && fields ? { fields } : {}), ...(f.from ? { from: f.from } : {}),
      // The app's own CSV download: its links, the fields no column maps to, and its releases (#661).
      ...(f.links ? { links: f.links } : {}), ...(f.more ? { more: f.more } : {}), ...(f.rels ? { rels: f.rels } : {}),
      place: { feat: fOk ? { id: sp.fid.slice(2) } : { name: sp.fname.trim() || 'Ungrouped' }, obj: oOk ? { id: sp.oid.slice(2) } : { name: sp.oname.trim() || 'Imported work' } },
    };
  }, [f, m, under, cur, C, fOk, oOk, sp, fields]);
}

/** Per node: where it goes (the Goes under cell) and the rows that can't be placed until a parent is picked for them:
 * under an objective or feature the import makes up whose name is on more than one in the plan. Under one a row of the
 * file makes, they stay ticked and are left out with it, unless a parent is picked for them. An item already in
 * the plan stays where it is, so it gets no pick (unless one put it there: under, the picks, can undo it). */
function useGoes(nodes: readonly PNode[], res: readonly Res[] | null, C: Computed, under: ReadonlyMap<number, string>) {
  return useMemo(() => {
    const blocked = new Set<number>(), lbl = (id: string) => `${C.lbl[id] || ''} ${C.map[id]?.name ?? ''}`.trim();
    const goes = nodes.map((n, i): Opt => {
      const own = res?.[i]!.e;
      if (own && !under.has(n.rows[0] ?? -1)) { const p = C.map[own]?.parent; return { v: '', l: p ? lbl(p) : '' } }
      if (res && n.rows.length && (n.type === 'task' || n.type === 'feat')) {
        for (let j = n.par; j >= 0 && !res[j]!.e; j = nodes[j]!.par) if (res[j]!.amb) {
          const row = nodes[j]!.rows.length > 0; if (!row) for (const r of n.rows) blocked.add(r);
          return { v: row ? 'left' : 'pick', l: n.type === 'task' ? 'Pick a feature' : 'Pick an objective' };
        }
      }
      const pn = nodes[n.par], e = pn ? res?.[n.par]!.e : n.pid;
      if (e) return { v: (C.map[e]?.type === 'feat' ? 'f:' : 'o:') + e, l: lbl(e) };
      if (!pn) return { v: '', l: '' };
      return { v: pn.rows.length ? 'r:' + pn.rows[0] : 'a', l: pn.name + (res ? ' (new)' : '') };
    });
    return { goes, blocked };
  }, [nodes, res, C, under]);
}

/** A file read: its mapping, the preview with its ticks, the summary and Import. Keyed by the file, so each file starts
 * with the guessed mapping and every row ticked. */
function Loaded({ f }: { f: File_ }) {
  const { S, C } = usePlan(), sel = useView().sel, base = f.name.replace(/\.[^.]+$/, ''), [m, setM] = useState<FieldMap>(() => f.m);
  const [sp, setSp] = useState<Spots>(() => initSpots(C, sel, base)), [under, setUnder] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [dest, setDest] = useState('new'), [T, setT] = useState<Ticks>(() => ({ on: new Set(f.rows.map((_, i) => i)), own: new Set() })), cur = dest === 'cur';
  // The names typed for a new feature or objective reach the preview a moment behind the field, so a long file doesn't
  // rebuild on every letter (#655).
  const src = useSrc(f, m, useDeferredValue(sp), under, cur, C, S.fields);
  const full = useMemo(() => buildImport(src), [src]);
  // Into this plan: one trial run of the whole file on a copy of the plan, which the Result column, the "go in"
  // choices and, while every row is ticked, the summary all read (#655).
  const dry = useMemo(() => cur ? impDry(S, full) : null, [cur, S, full]);
  // What the import does with each item of the file. A group it made up and then has no use for (what goes in it is in
  // the plan already) is not listed, and when no row needs a "go in" choice it isn't offered (#663).
  const done = useMemo(() => dry && impResults(S, full, dry), [dry, S, full]);
  const nodes = useMemo(() => impTree(full, src, done ? new Set(full.items.filter(i => { const x = done.get(i.id); return !!x && !x.e && !x.add && !x.skip }).map(i => i.id)) : undefined), [full, src, done]);
  const res = useMemo<Res[] | null>(() => done && nodes.map(n => {
    const x = n.type ? done.get(n.id) : undefined;
    return !x ? { k: '', code: '', e: '', amb: false, skip: false, clash: '' } : { k: x.skip ? '' : !x.e ? 'new' : x.same ? 'same' : 'upd', code: C.lbl[x.e] || '', e: x.e, amb: x.amb, skip: x.skip, clash: x.clash };
  }), [done, C, nodes]);
  const loose = useMemo(() => done ? impLoose(full, done) : full.loose, [done, full]);
  // The rows whose item the plan has, with that item: a ticked row's link to one that isn't ticked is still made.
  const has = useMemo(() => done && new Map(full.rowItem.flatMap((id, ri) => { const e = done.get(id)?.e; return e ? [[ri, e] as const] : [] })), [done, full]);
  const { goes, blocked } = useGoes(nodes, res, C, under);
  // A row that can't be placed stays unticked until a parent is picked for it; then it's ticked as before.
  const TT = useMemo<Ticks>(() => blocked.size ? { on: new Set([...T.on].filter(r => !blocked.has(r))), own: T.own } : T, [T, blocked]);
  const opts = useMemo(() => {
    const plan = cur ? { feat: C.feats.map(x => ({ v: 'f:' + x.id, l: `${C.lbl[x.id]} ${x.name}` })), obj: (C.kids.root || []).filter(x => x.type === 'obj').map(x => ({ v: 'o:' + x.id, l: `${C.lbl[x.id]} ${x.name}` })) } : null;
    const file = (t: string) => nodes.flatMap((n, i) => n.type === t && n.rows.length && !res?.[i]!.e && !res?.[i]!.skip ? [{ v: 'r:' + n.rows[0], l: `${n.key ? n.key + ' ' : ''}${n.name}${res ? ' (new)' : ''}` }] : []);
    return { plan, pick: { feat: [...plan?.feat ?? [], ...file('feat')], obj: [...plan?.obj ?? [], ...file('obj')] } };
  }, [cur, C, nodes, res]);
  const pickUnder = useCallback((ri: number, v: string) => setUnder(u => { const n = new Map(u); if (v) n.set(ri, v); else n.delete(ri); return n }), []);
  // Ticking a row ticks the groups above it that the import makes anyway: all of them into a new plan, the new ones
  // into this plan (one already in it just places the row).
  const need = useCallback((j: number) => !res || res[j]!.k === 'new', [res]);
  // The summary follows the ticks a moment behind, so a box answers at once on a long file.
  const dT = useDeferredValue(TT);
  const prev = useMemo(() => {
    // With every row ticked this is the whole file's build and trial run again: they are not made twice (#655).
    const left = nodes.reduce((s, n) => s + n.rows.filter(r => !dT.on.has(r)).length, 0), b = left ? buildImport({ ...src, pick: dT.on, ...(has ? { has } : {}) }) : full;
    const x = !cur ? null : left ? impDry(S, b) : dry;
    // A plan too large to open is not made, and one large enough to be slow is said first (#655).
    const big = impSize(x ? S.items.length + x.add.length : b.items.length);
    // One of the app's own downloads into a new plan: what the file doesn't hold is said with the notes (#661).
    return { b, stop: !!big?.stop || !!x && impIdle(x), sum: impSummary(b, cur ? S : null, left, C.lbl, x), notes: [...(big ? [big.say] : []), ...(f.warn ? [f.warn] : []), ...impNotes(b, x), ...(f.lost && !cur ? [f.lost] : [])], none: left === nodes.reduce((s, n) => s + n.rows.length, 0) };
  }, [src, full, dry, nodes, dT, cur, S, C, has, f.lost, f.warn]);
  const pickDest = (v: string) => { setDest(v); if (v === 'new') setT(T => tickParents(nodes, T)) };
  // One click, one plan (#662): the button is off while the new plan is made, which a long file makes a wait.
  // The ref holds off a second click that comes before the button is drawn as off.
  const [busy, setBusy] = useState(false), making = useRef(false);
  const go = async () => {
    if (making.current) return;
    const left = nodes.some(n => n.rows.some(r => !TT.on.has(r))), b = buildImport(left ? { ...src, pick: TT.on, ...(has ? { has } : {}) } : src);
    if (cur) { const x = mutate(S => impApply(S, b)); if (!x) return; close(); toast(`Imported into this plan: ${x.add.length} added, ${x.ch.size} updated.`) }
    else { const d = blank(); d.items = []; impApply(d, b); d.title = base || 'Imported plan'; making.current = true; setBusy(true);
      try { if (await newPlan(d, d.title)) { close(); toast(`Imported ${pl(b.counts.task, 'task')} into a new plan.`) } } finally { making.current = false; setBusy(false) }
    }
  };
  const c = prev.b.counts, set = (p: Partial<Spots>) => setSp(s => ({ ...s, ...p }));
  return <>
    <div id="impmap">
      <Mapping f={f} m={m} setM={setM} dest={dest} setDest={pickDest} />
      {loose.feat ? <GoIn id="im-feat" label="Tasks with no feature go in" kind="feature" opts={opts.plan?.feat ?? null} v={'id' in src.place.feat ? sp.fid : ''} setV={v => set({ fid: v })} name={sp.fname} setName={v => set({ fname: v })} /> : null}
      {loose.obj ? <GoIn id="im-obj" label="Features with no objective go in" kind="objective" opts={opts.plan?.obj ?? null} v={'id' in src.place.obj ? sp.oid : ''} setV={v => set({ oid: v })} name={sp.oname} setName={v => set({ oname: v })} /> : null}
      <ImportPick nodes={nodes} T={TT} setT={setT} res={res} rowDeps={full.rowDeps} has={has} need={need} goes={goes} opts={opts.pick} under={under} pickUnder={pickUnder} />
      <p id="impsum" className="dsay">{m.name! < 0 ? 'Choose the column that holds each item\'s name: without one there is nothing to import.' : prev.sum}</p><ul id="impnote" className="hint">{prev.notes.map(t => <li key={t}>{t}</li>)}</ul>
    </div>
    <Foot off={busy || prev.none || prev.stop || (!cur && !(c.task || c.feat))} go={go} />
  </>;
}

const Foot = ({ off, go }: { off: boolean; go?: () => Promise<void> }) =>
  <div className="btns"><button className="btn pri" id="impgo" disabled={off} onClick={go}>Import</button><button className="btn" id="impclose" onClick={close}>Cancel</button></div>;

/** Where a file comes in: dropped on the zone, or chosen with Browse, which is the real file input (#impf) under a
 *  button's look, so Tab, Space and Enter reach it. Shows the file's name once one is chosen. */
function DropZone({ name, onFile }: { name: string; onFile: (f: File) => void }) {
  const [over, setOver] = useState(false);
  const has = (e: DragEvent) => [...e.dataTransfer.types].includes('Files');
  return <div className={'dropz' + (over ? ' over' : '')} onDragEnter={e => { if (has(e)) { e.preventDefault(); setOver(true) } }}
    onDragOver={e => { if (has(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
    onDrop={e => { e.preventDefault(); setOver(false); const fl = e.dataTransfer.files[0]; if (fl) onFile(fl) }}>
    <Ico n="upload" c="dropz-i" />
    <p className="dropz-t">{name ? <><b id="impfn">{name}</b><span className="muted">Drop another file or browse to change it</span></> : <><b>Drop a file here</b><span className="muted">CSV, Excel (.xlsx) or a plan file (.json), up to 20 MB</span></>}</p>
    <label className="btn dropz-b"><input type="file" id="impf" className="vh" accept={IMPORT_EXT.join(',')} aria-label="Choose a CSV, Excel or plan file" onChange={e => { const fl = e.target.files?.[0]; if (fl) onFile(fl) }} /><Ico n="folder-open" />{name ? 'Choose another' : 'Browse files'}</label>
  </div>;
}

function Body({ setDirty }: { setDirty: (d: boolean) => void }) {
  const [msg, setMsg] = useState(''), [f, setF] = useState<File_ | null>(null), [fn, setFn] = useState(0), px = useRef<HTMLTextAreaElement>(null);
  const [typed, setTyped] = useState(false), [name, setName] = useState(''), [bk, setBk] = useState<Backup | null>(null);
  // job: counts the files and sheets asked for, so one read slowly doesn't replace a later one. reading: pasted text is
  // being read, which for a plan file makes the plan.
  const job = useRef(0), [reading, setReading] = useState(false);
  useEffect(() => { setDirty(!!f || !!bk || typed) }, [f, bk, typed, setDirty]);
  // A backup waits on its list of plans (#651); one with none says so and the dialog stays open.
  const json = async (j: unknown) => {
    const b = readBackup(j);
    if (!b) { setMsg(await impPlan(j)); return }
    if (!b.plans.length) { setMsg('This backup holds no plans.'); return }
    setMsg(''); setBk(b); setFn(n => n + 1);
  };
  /** Shows a file's rows; empty: what to say when it has a header at most. */
  const show = (rows: Rows, o: Pick<File_, 'name' | 'enc' | 'sheets'> & { warn?: string }, empty = 'That file has no data rows.') => {
    if (rows.length < 2) { setMsg(o.warn ? `${empty.slice(0, -1)} that can be read. ${o.warn}` : empty); return }
    const { warn, ...rest } = o; setMsg(''); setF({ ...fromFile(rows), ...rest, ...(warn ? { warn } : {}) }); setFn(n => n + 1);
  };
  /** A workbook: its first sheet that holds rows, or the one picked (#662). A sheet with none leaves the one on show. */
  const book = async (buf: ArrayBuffer, name: string, at?: number) => {
    const my = job.current, s = await readXlsx(buf, at); if (my !== job.current) return;
    const pick = (i: number) => { job.current++; book(buf, name, i).catch((e: unknown) => setMsg(`Could not read that sheet: ${why(e, true)}.`)) };
    show(s.rows, { name, ...(s.names.length > 1 ? { sheets: { names: s.names, at: s.at, pick } } : {}) }, at === undefined ? undefined : `Sheet "${s.names[at]}" has no data rows.`);
  };
  /** A .csv, .tsv or .txt file's rows, or pasted text's. A file that isn't text (an image under a .csv name) is
   * refused (#652). enc: how a file's bytes were read (#656), bad: how many characters weren't (#861). */
  const sheet = (t: string, name: string, enc?: Enc, bad = 0) => {
    if (!isText(t)) throw new FileError('it is not a text file. Choose a CSV, an Excel (.xlsx) file or a plan file (.json)');
    const { rows, cut } = readCSV(t); show(rows, { name, warn: [cut ? cutSay(cut) : '', bad ? badSay(bad) : ''].filter(Boolean).join(' '), ...(enc ? { enc } : {}) }, enc ? undefined : 'The pasted text has a header line but no rows.');
  };
  // A new file or text replaces what was loaded at once (#654): if it can't be read, nothing is left to import by mistake.
  const file = async (fl: File) => {
    const can = canImport(fl.name);
    job.current++; setF(null); setBk(null); setName(can ? fl.name : '');
    if (!can) { setMsg(`Can't import ${fl.name}: choose a CSV, Excel (.xlsx) or plan file (.json).`); return }
    if (fl.size > MAX_FILE) { setMsg(`${fl.name} is larger than 20 MB, too large to import.`); return }
    setMsg('Reading ' + fl.name + '…');
    try {
      if (/\.json$/i.test(fl.name)) await json(fromJson(await fl.text()));
      else if (/\.xlsx$/i.test(fl.name)) await book(await fl.arrayBuffer(), fl.name);
      else { const { text, enc, bad } = decodeText(new Uint8Array(await fl.arrayBuffer())); sheet(text, fl.name, enc, bad) }
    } catch (e) { setMsg(`Could not read that file: ${why(e, /\.xlsx$/i.test(fl.name))}.`) }
  };
  const paste = async () => {
    const t = px.current!.value.trim(); if (!t) { setMsg('Paste CSV text or a plan file first.'); return }
    job.current++; setF(null); setBk(null); setName(''); setReading(true);
    try { if (t[0] === '{') await json(fromJson(t)); else sheet(t, 'pasted text') } catch (e) { setMsg(`Could not read that text: ${why(e)}.`) } finally { setReading(false) }
  };
  return <>
    <h2 id="impt">Import from CSV or Excel</h2>
    <p>Works with Jira, Smartsheet, Azure DevOps, Trello, Asana, Monday and Shortcut exports (.csv or .xlsx). A plan file or full backup (.json) from Relyk Chains also works. Choose a file, check which column feeds each field and which rows to bring in, then import.</p>
    <DropZone name={name} onFile={fl => void file(fl)} />
    <p id="impmsg" className="muted imp-msg" role="status">{msg}</p>
    <details className="impp"><summary><Ico n="chev-right" c="cv" />Or paste CSV text or a plan file</summary><textarea id="impx" ref={px} onChange={e => setTyped(!!e.target.value.trim())} spellCheck={false} aria-label="CSV text or plan file"></textarea><div className="btns"><button className="btn" id="impparse" disabled={reading} onClick={paste}><Ico n="upload" />Read pasted text</button></div></details>
    {f?.sheets ? <div className="two"><label className="field">Sheet<Select id="im-sheet" value={String(f.sheets.at)} onChange={v => f.sheets!.pick(+v)} options={f.sheets.names.map((n, i) => ({ v: String(i), l: n }))} /></label></div> : null}
    {f ? <Loaded key={fn} f={f} /> : bk ? <BackupPick key={fn} bk={bk} say={setMsg} /> : <><div id="impmap"></div><Foot off /></>}
  </>;
}

/** Mounted only while open, so every opening starts empty, as openImport() reset it. */
export function Import() {
  const open = useView().importOpen, back = useBack(() => document.getElementById('impf')), [dirty, setDirty] = useState(false);
  if (!open && dirty) setDirty(false);
  // A click on the backdrop closes Import until a file is read or text pasted; the conflict dialog over it never does.
  return <DialogShell open={open} onClose={close} ovId="impd" className="wide" labelledBy="impt" dismiss="form" dirty={dirty}
    onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}><Body setDirty={setDirty} /></DialogShell>;
}
