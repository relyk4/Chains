// GitLab's webhook (#541) in the GitLab card: the address GitLab calls and the secret token it sends. Save sends
// hook_token with the card's other fields; ticking Remove sends "" to turn the webhook off.
import { useState, type ReactNode } from 'react';
import { Ico } from '../ui/Icon';

const HOOK_PATH = '/api/integrations/gitlab/hook';

/** What the card's Save sends for the webhook: a new token, "" to remove it, or nothing to keep it. */
export function readHook(b: Record<string, unknown>): void {
  if (b.clear_hook) b.hook_token = '';
  else if (!b.hook_token) delete b.hook_token;
  delete b.clear_hook;
}

export function GitlabHook({ has, locked, ck, bad }: { has: boolean; locked: boolean; bad: { attrs: object; err: ReactNode }; ck: (k: string, l: ReactNode, sayT: ReactNode) => ReactNode }) {
  const [say, setSay] = useState('');
  const url = location.origin + HOOK_PATH;
  const copy = () => {
    // navigator.clipboard is missing on plain-http pages reached by IP, so a missing API fails like a refusal.
    Promise.resolve().then(() => navigator.clipboard.writeText(url)).then(() => setSay('Copied.'), () => setSay('Copy didn\'t work here: select the address and copy it yourself.'));
  };
  return <>
    <h5>Webhook</h5>
    <p className="hint">Optional: GitLab tells Chains when issues change, so plans update sooner. Checking for changes on the schedule above stays the default.</p>
    <div className="icard-f">
      <div><label className="field">Webhook URL<input data-ihook-url readOnly value={url} onFocus={e => e.currentTarget.select()} /></label>
        <p className="hint"><button type="button" className="btn" data-ia="hook-copy" onClick={copy}><Ico n="copy" />Copy</button> {say}</p></div>
      <div><label className="field">Secret token<input data-ik="hook_token" type="password" defaultValue="" placeholder={has ? 'Saved. Type a new token to replace it' : 'At least 16 characters; paste the same in GitLab'} autoComplete="new-password" disabled={locked} {...bad.attrs} /></label>{bad.err}
        <p className="hint">{has ? <><Ico n="check" /> A webhook token is saved on the server. </> : null}In GitLab: Settings &gt; Webhooks, this URL, the same secret token, and Issues, Merge request and Milestone events.</p></div>
      {has ? ck('clear_hook', 'Remove the webhook token', 'GitLab\'s calls are then refused, and plans update on the schedule only.') : null}
    </div>
  </>;
}
