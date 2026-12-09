// Change password (#395), from the account menu while signed in with a password: current, new and confirm. Closes
// only once the server took it; the person's other sessions end, this one stays.
import * as Form from '@radix-ui/react-form';
import type { FormEvent } from 'react';
import { auth } from '../state/api';
import { toast } from '../state/store';
import { FormError, useSend, val } from '../ui/authForm';
import { DialogShell } from '../ui/Dialog';
import { ChangeFields } from './SignIn';

export function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { busy, errs, setErrs, send, clear } = useSend();
  const close = () => { setErrs({}); onClose() };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    send(() => auth.password(val(fd, 'current'), val(fd, 'password')), () => { close(); toast('Password changed. Your other sign-ins were signed out.') });
  };
  return <DialogShell open={open} onClose={close} ovId="pwd-ov" id="pwd-dlg" labelledBy="pwd-h" dismiss="backdrop" className="au-dlg">
    <h2 id="pwd-h">Change password</h2>
    <Form.Root id="pwd-form" onSubmit={submit} onChange={clear}>
      <ChangeFields current autoFocus errs={errs} />
      <FormError err={errs.form} />
      <div className="btns"><Form.Submit className="btn pri" id="pwd-save" disabled={busy}>Change password</Form.Submit><button type="button" className="btn" onClick={close}>Cancel</button></div>
    </Form.Root>
  </DialogShell>;
}
