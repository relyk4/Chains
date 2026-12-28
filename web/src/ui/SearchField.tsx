import type { InputHTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import { Ico } from './Icon';

/** A search field with its icon (.srch). label: its accessible name; className goes on the box, the rest on the input. */
export function SearchField({ label, value, onChange, className, ref, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type'> & { id: string; label: string; value: string; onChange: (v: string) => void; ref?: Ref<HTMLInputElement> }) {
  return <span className={cx('srch', className)}><Ico n="search" /><input type="search" autoComplete="off" {...rest} ref={ref} aria-label={label} value={value} onChange={e => onChange(e.target.value)} /></span>;
}
