// Subscribe (#205): your own address for the Calendar feed, an .ics file of your team's time off and holidays that
// Outlook or another calendar app adds as an internet calendar. The address carries a secret token, so it works
// without a sign-in. The server keeps only the token's hash, so the address shows once, when it is made; Regenerate
// makes a new one and turns the old one off, and Turn off stops the feed.
import { stampDay } from '../../../shared/dates';
import { dropFeed, getFeed, newFeed, type Feed } from '../state/ooo';
import { useLoad } from '../state/useLoad';
import { CopyField } from './CopyField';
import { DialogShell } from '../ui/Dialog';
import { useBusy } from '../ui/form';
import { Ico } from '../ui/Icon';
import { LoadState } from '../ui/parts';

export function SubscribeDialog({ onClose }: { onClose: () => void }) {
  const got = useLoad('', getFeed), feed = got.data, { busy, err, run: send } = useBusy();
  const run = (f: () => Promise<Feed>) => send(async () => got.put(await f()));
  const url = feed?.path ? location.origin + feed.path : '';
  return <DialogShell open onClose={onClose} className="feed-dlg" id="feed-dlg" labelledBy="feed-h" dismiss="form" dirty={false}>
    <h2 id="feed-h">Subscribe to the calendar</h2>
    <p>Add your team's time off and holidays to Outlook or another calendar app. In Outlook: <b>Add calendar</b> &gt; <b>Subscribe from web</b>, then paste the address. It updates on its own, read only.</p>
    <LoadState of={got} what="your feed address" />
    {feed && url ? <CopyField key={url} id="feed-url" btnId="feed-copy" label="Your feed address" what="address" value={url}>
      <p className="hint" id="feed-once">Copy it now; for safety it won't be shown again. Regenerate to get a new one. Anyone with this address can see your team's time off.</p>
    </CopyField> : null}
    {feed && !url && feed.on ? <p className="hint" id="feed-on">{`You have a feed address, made ${feed.created ? stampDay(feed.created) : 'earlier'}. For safety it isn't shown again: Regenerate makes a new one and turns the old one off.`}</p> : null}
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
