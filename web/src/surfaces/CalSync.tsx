// Calendar sync (#358): your own calendar's secret iCal address and which of its events count as time off. The
// server fetches it (only with --integrations, only from hosts the admin allowed) and keeps the address to itself:
// this dialog only ever sees it masked. Synced entries are read only in the Calendar.
import { useEffect, useRef, useState } from 'react';
import { dayPair, monDay } from '../../../shared/dates';
import { getCalSync, putCalSync, syncCal, type CalSync, type OooEntry } from '../state/ooo';
import { daysLabel } from './oooTypes';
import { ago } from '../state/store';
import { CheckRow } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { pl } from '../model/core';

export function CalSyncDialog({ onClose }: { onClose: () => void }) {
  const [st, setSt] = useState<CalSync | null>(null), [err, setErr] = useState(''), [say, setSay] = useState(''), [busy, setBusy] = useState(false);
  const [kw, setKw] = useState(''), [allDay, setAllDay] = useState(false), [free, setFree] = useState(true), [dirty, setDirty] = useState(false);
  const url = useRef<HTMLInputElement>(null);
  const show = (s: CalSync) => { setSt(s); setKw(s.filters.keywords); setAllDay(s.filters.all_day_only); setFree(s.filters.include_free); setDirty(false) };
  useEffect(() => {
    let live = true;
    getCalSync().then(s => { if (live) show(s) }).catch((e: Error) => { if (live) setErr(e.message) });
    return () => { live = false };
  }, []);
  const run = async (f: () => Promise<void>) => {
    setBusy(true); setErr(''); setSay('');
    try { await f() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const sync = async () => {
    const r = await syncCal();
    show(r.state);
    if (r.error) setErr(r.error); else setSay('Synced.');
  };
  const save = () => void run(async () => {
    const typed = url.current?.value.trim() ?? '';
    show(await putCalSync({ ...(typed ? { url: typed } : {}), filters: { keywords: kw, all_day_only: allDay, include_free: free } }));
    if (url.current) url.current.value = '';
    // A new address syncs at once, so you see what it brings.
    if (typed) await sync(); else setSay('Saved.');
  });
  const remove = () => void run(async () => { show(await putCalSync({ clear_url: true })); setSay('Removed. What it brought in is gone too.') });
  const off = st && (!st.enabled || !st.hosts.length);
  return <DialogShell open onClose={onClose} className="feed-dlg" id="cs-dlg" labelledBy="cs-h" dismiss="form" dirty={dirty}>
    <h2 id="cs-h">Sync your calendar</h2>
    <p>Bring time off from your own calendar into this one. Paste its <b>secret address in iCal format</b>: in Google Calendar, <b>Settings</b> &gt; your calendar &gt; <b>Integrate calendar</b>; in Outlook, <b>Settings</b> &gt; <b>Shared calendars</b> &gt; <b>Publish a calendar</b>, the ICS link.</p>
    {off ? <p className="hint" id="cs-off">{st.hosts.length
      ? `The server's admin has turned calendar sync off, so nothing is fetched.${st.has_url ? ' Your address and filters are kept for when it is back on.' : ''}`
      : "The server's admin hasn't allowed any calendar hosts yet, so calendar sync is off. They can add them in Settings > Modules & Integrations."}</p> : null}
    {st && !off ? <>
      <label className="field">Secret address<input id="cs-url" ref={url} type="url" autoComplete="off" spellCheck={false} onInput={() => setDirty(true)}
        placeholder={st.has_url ? `Saved: ${st.url}` : 'https://calendar.google.com/calendar/ical/…/basic.ics'} /></label>
      <p className="hint">{`${st.has_url ? 'Paste a new address to replace the saved one. ' : ''}Allowed: ${st.hosts.join(', ')}. The server keeps the address and never shows it again; anyone with it can read your calendar.`}</p>
      <label className="field">Titles with any of these words<input id="cs-kw" value={kw} autoComplete="off" onChange={e => { setKw(e.target.value); setDirty(true) }} placeholder="Leave empty for every event" /></label>
      <p className="hint">{`Separate them with commas; case doesn't matter. Google's Out of office events are titled "Out of office" unless renamed. Default: ${st.defaults.keywords}.`}</p>
      <CheckRow cls="ckf" id="cs-allday" checked={allDay} onChange={v => { setAllDay(v); setDirty(true) }} inner={<span>All-day events only</span>} />
      <CheckRow cls="ckf" id="cs-free" checked={free} onChange={v => { setFree(v); setDirty(true) }} inner={<span>Include events shown as free<span className="hint">All-day events often are.</span></span>} />
      <p className="hint" id="cs-state" role="status">{st.ts ? <><Ico n="check" />{`Last synced ${ago(st.ts)}: ${pl(st.imported, 'entry', 'entries')} in your time off. It syncs again every ${st.every / 60} hours.`}</> : st.has_url ? 'Not synced yet.' : 'No address yet.'}</p>
      {st.error && !err ? <p className="ferr" id="cs-last-err">{`Last try ${st.error_ts ? ago(st.error_ts) : ''} failed: ${st.error}`}</p> : null}
      {st.warnings.length ? <details className="more" id="cs-warn"><summary><Ico n="alert" />{`${pl(st.warnings.length, 'warning')} from the last sync`}</summary>
        <ul className="hint">{st.warnings.map(w => <li key={w}>{w}</li>)}</ul></details> : null}
    </> : null}
    {err ? <p className="ferr" id="cs-err" role="alert">{err}</p> : say ? <p className="hint" role="status">{say}</p> : null}
    <div className="btns">
      {st?.has_url ? <button type="button" className="btn danger" id="cs-remove" disabled={busy} onClick={remove}><Ico n="x" />Remove address</button> : null}
      <span className="grow"></span>
      {st && !off ? <>
        <button type="button" className="btn" id="cs-sync" disabled={busy || !st.has_url} onClick={() => void run(sync)}><Ico n="download" />Sync now</button>
        <button type="button" className="btn pri" id="cs-save" disabled={busy} onClick={save}>Save</button>
      </> : null}
      <button type="button" className="btn" id="cs-close" onClick={onClose}>Close</button>
    </div>
  </DialogShell>;
}

/** A synced entry, opened from the Calendar: what it is and where to change it. */
export function SyncedEntry({ entry: o, onClose, onSettings }: { entry: OooEntry; onClose: () => void; onSettings?: () => void }) {
  return <DialogShell open onClose={onClose} className="feed-dlg" id="cs-entry" labelledBy="cs-eh" dismiss="form" dirty={false}>
    <h2 id="cs-eh">{o.note || 'Time off'}</h2>
    <p>{`${o.start === o.end ? monDay(o.start) : dayPair(o.start, o.end).join(' to ')}. ${daysLabel(o.days)}.`}</p>
    <p className="hint"><Ico n="calendar" />This came from a synced calendar, so it is read only here. Change it in that calendar; it updates at the next sync. Days typed in here always win over synced ones.</p>
    <div className="btns"><span className="grow"></span>{onSettings ? <button type="button" className="btn" id="cs-entry-set" onClick={onSettings}>Calendar sync…</button> : null}<button type="button" className="btn pri" id="cs-entry-ok" onClick={onClose}>Close</button></div>
  </DialogShell>;
}
