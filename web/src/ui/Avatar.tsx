import type { CSSProperties } from 'react';
import { initials, whoColor } from '../model/compute';
import { cx } from './cx';
import { Ico } from './Icon';

/** Someone's initials in a circle, or a person icon while there is no name. who: their id, for their Calendar colour;
 * null: a name that is no person here, on the accent; left out: the sidebar's plain grey. It is decoration: the name
 * itself goes beside it or in the label of what holds it. */
export function Avatar({ name, who, size, className, id }: { name: string; who?: number | null; size?: 'sm' | 'lg'; className?: string; id?: string }) {
  return <span className={cx('av', size, who !== undefined && 'who', className)} id={id} aria-hidden="true" style={who == null ? undefined : { '--who': whoColor(who) } as CSSProperties}>{initials(name) || <Ico n="user" />}</span>;
}
