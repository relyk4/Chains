// Form parts of built-in sign-in (#395): Radix Form fields whose server errors land on the field they name, a password
// input with a show/hide toggle, and the 8-character setup code. Used by the sign-in page, Change password, People and
// Access tokens.
import * as RF from '@radix-ui/react-form';
import * as OTP from '@radix-ui/react-one-time-password-field';
import * as PTF from '@radix-ui/react-password-toggle-field';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Ico } from './Icon';

/** Server errors: by field name, plus `form` for one that names no field. */
export type Errs = Partial<Record<string, string>>;

/** The field a server error is about (its texts are in docs/API.md); undefined: the whole form. */
function fieldOf(msg: string): string | undefined {
  if (msg === 'Wrong setup code') return 'code';
  if (msg === 'Your current password is wrong') return 'current';
  if (/^Username|that username/.test(msg)) return 'login';
  if (/^Password (must|can)|^Pick a password/.test(msg)) return 'password';
  // Access tokens (#710).
  if (/^Token name/.test(msg)) return 'name';
  if (/^The expiry date|^expires /.test(msg)) return 'expires';
  return undefined;
}

/** A text field's value from a submitted form. */
export function val(fd: FormData, k: string) { const v = fd.get(k); return typeof v === 'string' ? v : '' }

/** Sends a form: busy while it runs, and its error on the field it names (or the form). */
export function useSend() {
  const [busy, setBusy] = useState(false), [errs, setErrs] = useState<Errs>({});
  const send = (work: () => Promise<unknown>, done: () => void) => {
    setBusy(true); setErrs({});
    work().then(() => { setBusy(false); done() }, (e: Error) => {
      setBusy(false);
      const f = fieldOf(e.message);
      setErrs({ [f ?? 'form']: e.message });
    });
  };
  /** Typing again takes the server's errors away. */
  const clear = () => { if (Object.keys(errs).length) setErrs({}) };
  return { busy, errs, setErrs, send, clear };
}

/** The form around these fields, its submit button, and a plain input for a Field that isn't Text or Password. */
export const Form = RF.Root, Submit = RF.Submit, Input = RF.Control;

/** A labelled field; empty: what to say when a required one is left blank. The server's error for it, then its own checks' messages. */
export function Field({ name, label, empty = 'Fill this in', err, hint, children }: { name: string; label: string; empty?: string; err?: string; hint?: string; children: ReactNode }) {
  return <RF.Field name={name} className="field" serverInvalid={!!err}>
    <RF.Label>{label}</RF.Label>
    {children}
    {hint ? <span className="fmsg hint">{hint}</span> : null}
    <RF.Message match="valueMissing" className="fmsg ferr">{empty}</RF.Message>
    {err ? <RF.Message forceMatch className="fmsg ferr">{err}</RF.Message> : null}
  </RF.Field>;
}

/** A text input in a Field. */
export function Text({ autoFocus, autoComplete }: { autoFocus?: boolean; autoComplete?: string }) {
  return <RF.Control type="text" required autoFocus={autoFocus} autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} />;
}

/** A password input in a Field, with an eye button that shows what was typed. */
export function Password({ autoFocus, current, minLength }: { autoFocus?: boolean; current?: boolean; minLength?: number }) {
  return <PTF.Root>
    <div className="pwf">
      <RF.Control asChild required minLength={minLength}>
        <PTF.Input autoFocus={autoFocus} autoComplete={current ? 'current-password' : 'new-password'} />
      </RF.Control>
      <PTF.Toggle className="pwf-t"><PTF.Slot visible={<Ico n="eye-off" />} hidden={<Ico n="eye" />} /></PTF.Toggle>
    </div>
  </PTF.Root>;
}

/** A new password's rules, checked before sending (the server checks them too). */
export const NEW_MIN = 8;
export function NewPasswordMessages() {
  return <RF.Message match="tooShort" className="fmsg ferr">{`Password must be at least ${NEW_MIN} characters`}</RF.Message>;
}
/** The confirm field's check: the same as the field named `password`. */
export function SameMessage() {
  return <RF.Message match={(v, fd) => v !== fd.get('password')} className="fmsg ferr">The passwords don't match</RF.Message>;
}

/** The setup code's field: 8 letters and digits in two groups of 4, pasted with or without its dash. */
export const CODE_LEN = 8;
export function SetupCode({ value, onChange, autoFocus, err, hint }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; err?: string; hint: string }) {
  const root = useRef<HTMLDivElement>(null);
  // The box a Backspace emptied, while focus stays in it: the next character goes in there. Radix moves to the box
  // before instead, where that character would overwrite one nobody touched (#693).
  const gap = useRef(-1);
  const at = (i: number) => root.current?.querySelector<HTMLInputElement>(`[data-radix-index="${i}"]`);
  const key = (i: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // A second one in the box just emptied moves back: the character shown there now came from the right.
    if (e.key === 'Backspace' && gap.current === i) { e.preventDefault(); at(i - 1)?.focus(); return }
    if (e.key === 'Backspace' && value[i]) { e.preventDefault(); gap.current = i; onChange(value.slice(0, i) + value.slice(i + 1)); return }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); at(Math.min(i + (e.key === 'ArrowLeft' ? -1 : 1), value.length))?.focus(); return }
    if (gap.current === i && /^[a-z0-9]$/i.test(e.key)) {
      e.preventDefault(); gap.current = -1;
      // Moves on before the next key, which would otherwise land in this box too and go missing.
      flushSync(() => onChange((value.slice(0, i) + e.key + value.slice(i)).toUpperCase()));
      at(Math.min(i + 1, CODE_LEN - 1))?.focus();
    }
  };
  const cell = (i: number) => <OTP.Input key={i} index={i} autoFocus={autoFocus && i === 0} onKeyDown={key(i)} onBlur={() => { gap.current = -1 }} />;
  return <RF.Field name="code" className="field" serverInvalid={!!err}>
    <span id="au-code-l">Setup code</span>
    <OTP.Root ref={root} className="otp" aria-labelledby="au-code-l" value={value} onValueChange={v => { gap.current = -1; onChange(v) }} type="text" validationType="alphanumeric"
      sanitizeValue={v => v.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, CODE_LEN)}>
      {[0, 1, 2, 3].map(cell)}<span className="otp-sep" aria-hidden="true"><Ico n="minus" /></span>{[4, 5, 6, 7].map(cell)}
      <OTP.HiddenInput name="code" />
    </OTP.Root>
    <span className="fmsg hint">{hint}</span>
    {err ? <RF.Message forceMatch className="fmsg ferr">{err}</RF.Message> : null}
  </RF.Field>;
}

/** An error that names no field. */
export function FormError({ err }: { err?: string }) {
  return err ? <p className="ferr au-err" role="alert">{err}</p> : null;
}
