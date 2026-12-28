import { useState, type ReactNode } from 'react';
import { copyText } from '../state/clipboard';
import { Ico } from '../ui/Icon';

/** A value shown once, with Copy beside it and its hint (children) under it. Key it by the value, so a new one isn't "Copied". */
export function CopyField({ id, btnId, label, what, value, children }: { id: string; btnId: string; label: string; what: string; value: string; children: ReactNode }) {
  const [copied, setCopied] = useState<boolean>();
  return <>
    <label className="field">{label}<span className="feed-row"><input id={id} readOnly value={value} onFocus={e => e.currentTarget.select()} />
      <button type="button" className="btn" id={btnId} onClick={() => void copyText(value).then(setCopied)}><Ico n={copied ? 'check' : 'copy'} />{copied ? 'Copied' : 'Copy'}</button></span></label>
    {children}
    {copied === false ? <p className="ferr" role="alert">{`Copy didn't work here: select the ${what} and copy it yourself.`}</p> : null}
  </>;
}
