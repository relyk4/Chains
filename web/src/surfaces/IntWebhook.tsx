// Settings, Integrations: the Chat and webhooks card (#415). Like the calendar card, only its head row while off; its
// switch turns posts on or off without dropping the address. The address is a secret, so the server only ever says
// its host; typing a new one replaces it.
import { useState } from 'react';
import type { ApiError } from '../state/api';
import { CheckRow } from '../ui/controls';
import { Checkbox } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { fieldBad, intApi, refused, sayText, type IntApi } from './Integrations';

export interface HookAdmin { enabled: boolean; allow_http: boolean; host: string }

export function HookCard({ c, locked, a }: { c: HookAdmin; locked: boolean; a: IntApi }) {
  const [url, setUrl] = useState(''), [http, setHttp] = useState(c.allow_http);
  const on = c.enabled || !!a.on.webhook, s = a.say.webhook, edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); a.markDirty('webhook') };
  const put = async (b: Record<string, unknown>) => {
    const n = await intApi<HookAdmin>('PUT', '/api/integrations/webhook', b);
    a.setIntg(g => g && { ...g, webhook: n }); a.setOn(o => { const x = { ...o }; delete x.webhook; return x });
  };
  const badUrl = fieldBad('webhook', 'url', s), [testing, setTesting] = useState(false);
  const failed = async (err: unknown, bad: boolean) => {
    const e = err as ApiError;
    if (e.body?.admin) { await a.load(); a.setSay(x => ({ ...x, webhook: { text: e.message } })) }
    else if (bad) refused(a, 'webhook', e);
    else a.setSay(x => ({ ...x, webhook: { text: e.message } }));
  };
  const toggle = async (want: boolean) => {
    if (want && !c.host) { a.setOn(o => ({ ...o, webhook: true })); a.redraw('webhook'); return }
    try { await put({ enabled: want }); a.redraw('webhook') }
    catch (err) { await failed(err, false) }
  };
  const save = async () => {
    try { await put({ enabled: on, url, allow_http: http }); a.redraw('webhook', { text: 'Saved.' }) }
    catch (err) { await failed(err, true) }
  };
  const test = async () => {
    if (testing) return;
    setTesting(true); a.setSay(x => ({ ...x, webhook: { text: 'Sending…' } }));
    try { const r = await intApi<{ ok: boolean; message: string }>('POST', '/api/integrations/webhook/test'); a.setSay(x => ({ ...x, webhook: { text: r.message, bad: !r.ok } })) }
    catch (err) { await failed(err, true) }
    setTesting(false);
  };
  const chip = c.enabled ? <span className="chip ok"><Ico n="check" />On</span> : <span className="chip">{a.on.webhook ? 'Not saved yet' : 'Off'}</span>;
  const hd = <div className="icard-hd"><h4>Chat and webhooks</h4>{chip}<span className="grow"></span><Checkbox role="switch" className="tgl" data-ion="" aria-label="Post plan changes" checked={on} disabled={locked} onChange={v => void toggle(v)} /></div>;
  if (!on) return <div className="icard off" data-int="webhook">{hd}{s ? <p className="hint ferr" role="status">{s.text}</p> : null}</div>;
  return <div className="icard" data-int="webhook" data-dirty={a.dirty.webhook ? '' : undefined}>
    {hd}
    {c.enabled ? null : <p className="hint">Paste the webhook address below, then Save to turn posts on.</p>}
    <p className="hint">Posts each change to a plan open to everyone, at most once a minute per plan, to a Slack or Microsoft Teams incoming webhook or any address that takes JSON. Restricted plans are never posted.</p>
    <div className="icard-f">
      <div><label className="field">Webhook address<input id="hook-url" type="password" value={url} onChange={e => edit(setUrl)(e.target.value)} placeholder={c.host ? `Saved, on ${c.host}. Paste a new one to replace it.` : 'https://hooks.slack.com/services/…'} autoComplete="off" disabled={locked} {...badUrl.attrs} /></label>{badUrl.err}
        <p className="hint">The address is a secret: anyone holding it can post to the channel. It is kept with the server's tokens, not in backups.</p></div>
      <div className="ifw"><CheckRow cls="ckf" id="hook-http" checked={http} onChange={edit(setHttp)} disabled={locked} inner={<span>Allow plain http:// addresses<span className="hint">Sends plan changes unencrypted. Test setups only.</span></span>} /></div>
    </div>
    <div className="btns"><button className="btn pri" id="hook-save" data-ia="save" disabled={locked} onClick={() => void save()}>Save</button>
      <button className="btn" id="hook-test" disabled={locked || !c.enabled} aria-disabled={testing} aria-busy={testing} onClick={() => void test()}>{testing ? 'Sending…' : 'Send a test message'}</button>
      <p className={'hint' + (s?.bad ? ' ferr' : '')} role="status">{sayText(s)}</p></div>
  </div>;
}
