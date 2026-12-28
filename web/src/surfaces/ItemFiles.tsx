// Files attached to an item (#417, decision 148): listed, uploaded, downloaded and deleted on the server, not in the
// plan, so nothing here goes through mutate(). Keyed by item id by its caller, so another item starts a new list.
import { useEffect, useRef, useState } from 'react';
import { api, apiBlob, download } from '../state/api';
import { useCanEdit } from '../state/hooks';
import { store, toast } from '../state/store';
import { Ico } from '../ui/Icon';
import { Arm } from './edparts';

interface ItemFile { id: number; name: string; size: number; by_name: string; created: number }
interface Listing { files: ItemFile[]; used: number; cap: number; max: number }
const size = (n: number) => n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
/** A file's bytes as base64, as the upload takes them. */
async function b64(f: File) {
  const b = new Uint8Array(await f.arrayBuffer()); let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export function ItemFiles({ pid, id, onCount }: { pid: string; id: string; onCount: (n: number) => void }) {
  const [l, setL] = useState<Listing | null>(null), [failed, setFailed] = useState(''), [busy, setBusy] = useState(false), pick = useRef<HTMLInputElement>(null);
  const can = useCanEdit(), base = `/api/plans/${encodeURIComponent(pid)}`, live = () => store.get().cur?.id === pid;
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false }, []);
  // Fetched for the plan and item, and again after each change (n); state is set only after the reply.
  const [n, setN] = useState(0), load = () => setN(x => x + 1);
  useEffect(() => {
    let gone = false;
    void (async () => {
      try { const r = await api<Listing>('GET', `${base}/items/${encodeURIComponent(id)}/files`); if (!gone && live()) { setL(r); setFailed(''); onCount(r.files.length) } }
      catch (e) { if (!gone && live()) setFailed((e as Error).message) }
    })();
    return () => { gone = true };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- live() reads the store; base and id are what the list is for
  }, [base, id, n, onCount]);
  const upload = async (fs: FileList | null) => {
    if (!fs?.length || !l) return;
    setBusy(true);
    // Each file on its own: one refused (too big, plan full) doesn't stop the rest, and the toast names it.
    const no: string[] = [];
    for (const f of fs) {
      if (f.size > l.max) { no.push(`${f.name} is over ${size(l.max)}, the most one file can be.`); continue }
      try { await api('POST', `${base}/items/${encodeURIComponent(id)}/files`, { name: f.name, data: await b64(f) }) }
      catch (e) { no.push(`Couldn't upload ${f.name}: ${(e as Error).message}`) }
    }
    if (no.length) toast(no.join(' '));
    if (mounted.current) setBusy(false);
    if (pick.current) pick.current.value = '';
    load();
  };
  const get = async (f: ItemFile) => {
    try { download(f.name, await apiBlob(`${base}/files/${f.id}`)) } catch (e) { toast.err('Couldn\'t download the file: ' + (e as Error).message) }
  };
  const remove = async (f: ItemFile) => {
    try { await api('DELETE', `${base}/files/${f.id}`); load() } catch (e) { toast.err('Couldn\'t delete the file: ' + (e as Error).message) }
  };
  if (!l) return <p className="muted" data-ifl-state={id}>{failed || 'Loading…'}</p>;
  return <div className="ifl">
    {l.files.length ? <ul>{l.files.map(f => <li key={f.id}>
      <button type="button" className="lnk ifl-n" data-file={f.id} onClick={() => void get(f)}><Ico n="download" />{f.name}</button>
      <span className="muted">{`${size(f.size)} · ${f.by_name}`}</span>
      {can ? <Arm className="btn sm" icon="trash" label="Delete" armed="Click again to delete" tip={`Delete ${f.name}`} onFire={() => void remove(f)} /> : null}
    </li>)}</ul> : <p className="muted">No files yet.</p>}
    {can ? <div className="btns"><input ref={pick} id={'ifl-in-' + id} type="file" multiple hidden onChange={e => void upload(e.target.files)} />
      <button type="button" className="btn sm" data-act="file-add" disabled={busy} onClick={() => pick.current?.click()}><Ico n="upload" />{busy ? 'Uploading…' : 'Attach files'}</button></div> : null}
    <p className="hint">{`Up to ${size(l.max)} a file; this plan uses ${size(l.used)} of ${size(l.cap)}. Files are kept on the server and in its backups, not in plan downloads.`}</p>
  </div>;
}

/** Plan settings' list of files on items no longer in the plan (#417): they still count toward its cap. Download or
 * delete; the section hides when there are none. */
export function RemovedFiles({ pid, ids }: { pid: string; ids: ReadonlySet<string> }) {
  const [all, setAll] = useState<(ItemFile & { item: string })[] | null>(null), [failed, setFailed] = useState(''), base = `/api/plans/${encodeURIComponent(pid)}`;
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false }, []);
  // Fetched for the plan, and again after a delete (n); state is set only after the reply.
  const [n, setN] = useState(0), load = () => setN(x => x + 1);
  useEffect(() => {
    let gone = false;
    void (async () => {
      try { const r = await api<{ files: (ItemFile & { item: string })[] }>('GET', `${base}/files`); if (!gone && store.get().cur?.id === pid) { setAll(r.files); setFailed('') } }
      catch (e) { if (!gone) setFailed((e as Error).message) }
    })();
    return () => { gone = true };
  }, [base, pid, n]);
  const remove = async (f: ItemFile) => {
    try { await api('DELETE', `${base}/files/${f.id}`); load() } catch (e) { toast.err(`Couldn't delete ${f.name}: ${(e as Error).message}`) }
  };
  const fs = all?.filter(f => !ids.has(f.item));
  if (failed) return <p className="muted">{'Couldn\'t list the plan\'s files: ' + failed}</p>;
  if (!fs?.length) return null;
  return <><h3>Files on removed items</h3><div className="ifl" id="c-rmfiles"><ul>{fs.map(f => <li key={f.id}>
    <button type="button" className="lnk ifl-n" data-file={f.id} onClick={() => { apiBlob(`${base}/files/${f.id}`).then(b => download(f.name, b), (e: Error) => toast.err(`Couldn't download ${f.name}: ${e.message}`)) }}><Ico n="download" />{f.name}</button>
    <span className="muted">{size(f.size)}</span>
    <Arm className="btn sm" icon="trash" label="Delete" armed="Click again to delete" tip={`Delete ${f.name}`} onFire={() => void remove(f)} />
  </li>)}</ul>
    <p className="hint">These were attached to items since deleted. They still count toward the plan's file limit; Undo of the delete would bring them back to their item.</p></div></>;
}
