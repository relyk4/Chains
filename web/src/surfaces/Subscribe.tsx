// Subscribe (#205): your own address for the Calendar feed, an .ics file of your team's time off and holidays that
// Outlook or another calendar app adds as an internet calendar. The address carries a secret token, so it works
// without a sign-in. The server keeps only the token's hash, so the address shows once, when it is made; Regenerate
// makes a new one and turns the old one off, and Turn off stops the feed.
import { useEffect, useState } from 'react';
import { dropFeed, getFeed, newFeed, type Feed } from '../state/ooo';
import { toast } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';

export function SubscribeDialog({ onClose }: { onClose: () => void }) {
  const [feed, setFeed] = useState<Feed | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    getFeed().then(f => { if (live) setFeed(f) }).catch((e: Error) => { if (live) setErr(e.message) });
    return () => { live = false };
  }, []);
  const run = async (f: () => Promise<Feed>) => {
    setBusy(true); setErr(''); setCopied(false);
    try { setFeed(await f()) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const url = feed?.path ? location.origin + feed.path : '';
  const copy = () => {
    // navigator.clipboard is missing on plain-http pages reached by IP, so a missing API fails like a refusal.
    Promise.resolve().then(() => navigator.clipboard.writeText(url)).then(() => { setCopied(true); toast('Feed address copied') }, () => {
      const msg = 'Copy didn\'t work here: select the address and copy it yourself.';
      setErr(msg); toast(msg);
    });
  };
  return <DialogShell open onClose={onClose} className="feed-dlg" id="feed-dlg" labelledBy="feed-h" dismiss="form" dirty={false}>
    <h2 id="feed-h">Subscribe to the calendar</h2>
    <p>Add your team's time off and holidays to Outlook or another calendar app. In Outlook: <b>Add calendar</b> &gt; <b>Subscribe from web</b>, then paste the address. It updates on its own, read only.</p>
    {!feed && !err ? <p className="hint">Loading…</p> : null}
    {feed && url ? <>
      <label className="field">Your feed address<span className="feed-row">
        <input id="feed-url" readOnly value={url} onFocus={e => e.currentTarget.select()} />
        <button type="button" className="btn" id="feed-copy" onClick={copy}><Ico n={copied ? 'check' : 'copy'} />{copied ? 'Copied' : 'Copy'}</button>
      </span></label>
      <p className="hint" id="feed-once">Copy it now; for safety it won't be shown again. Regenerate to get a new one. Anyone with this address can see your team's time off.</p>
    </> : null}
    {feed && !url && feed.on ? <p className="hint" id="feed-on">{`You have a feed address, made ${feed.created ? new Date(feed.created * 1000).toLocaleDateString() : 'earlier'}. For safety it isn't shown again: Regenerate makes a new one and turns the old one off.`}</p> : null}
    {feed && !feed.on ? <p className="hint" id="feed-none">You have no feed address yet.</p> : null}
    {err ? <p className="ferr" id="feed-err" role="alert">{err}</p> : null}
    <div className="btns">
      {feed?.on ? <button type="button" className="btn danger" id="feed-off" disabled={busy} onClick={() => void run(dropFeed)}><Ico n="x" />Turn off</button> : null}
      <span className="grow"></span>
      {feed ? <button type="button" className={feed.on ? 'btn' : 'btn pri'} id="feed-new" disabled={busy} onClick={() => void run(newFeed)}><Ico n="link" />{feed.on ? 'Regenerate' : 'Make my address'}</button> : null}
      <button type="button" className="btn" id="feed-close" onClick={onClose}>Close</button>
    </div>
  </DialogShell>;
}
