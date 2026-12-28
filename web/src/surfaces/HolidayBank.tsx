// The Holiday bank on the Team grid (#208): each person's pips (federal dates booked, Holiday on other days, left) and
// the federal holidays on their row, booked as Holiday automatically. A click (or Enter) on one opens a small pop-up
// that says what it uses and offers *Worked this day*, which makes it a working day for that person and puts it back in
// their bank, or, once worked, *Took this day off after all*. The person, their PM or an admin may; the server checks.
import * as PO from '@radix-ui/react-popover';
import { useState } from 'react';
import { type Bank, type CalPerson, calendar, markWorked } from '../state/ooo';
import { Ico } from '../ui/Icon';
import { inFlow, POP_PAD, usePopClass } from '../ui/menus';
import { dayRange } from './Ooo';

/** The bank as pips: federal dates booked, then Holiday on other days, then what's left; and "N left". */
export function Pips({ b }: { b: Bank }) {
  const fed = Math.min(b.federal_used, b.size), other = Math.min(b.other_used, b.size - fed);
  // Each pip is a slot of the bank: "fed 3" is the third federal date booked.
  const run = (k: string, n: number) => Array.from({ length: n }, (_, j) => `${k} ${j}`);
  const pips = [...run('fed', fed), ...run('other', other), ...run('left', Math.max(0, b.size - fed - other))];
  const lbl = `Holiday bank ${b.year}: ${b.used} of ${b.size} used (${b.federal_used} federal, ${b.other_used} on other days), ${b.left} left`;
  return <span className="hb" data-left={b.left} role="img" aria-label={lbl} data-tip={lbl}>
    <span className="hb-pips" aria-hidden="true">{pips.map(k => <i key={k} className={'hb-p ' + k.split(' ')[0]}></i>)}</span>
    <span className={'hb-n' + (b.left ? '' : ' none')}>{`${b.left} left`}</span>
  </span>;
}

/** A federal holiday's cell on a person's row: "HOL" while booked, "Worked" once worked, and the pop-up. */
export function FedCell({ p, day, name, worked, bank, cls }: { p: CalPerson; day: string; name: string; worked: boolean; bank: Bank | undefined; cls: string | undefined }) {
  const c = (worked ? (cls ?? '').replace(/\bhol\b/, '').trim() : cls) || undefined, stale = worked && calendar.use()?.bank.banking === 'off';
  return <td className={'fed ' + (c ?? '')} data-date={day} data-tip={stale ? `${name} · Banking is off` : name} data-fed={worked ? 'worked' : 'booked'}><FedChip p={p} day={day} name={name} worked={worked} bank={bank} /></td>;
}

/** The day's chip and its pop-up; also over a time-off block that covers the day (`inside`, #589), where the server
 * refuses *Worked this day* until the time off changes, so the pop-up says that instead. */
export function FedChip({ p, day, name, worked, bank, inside = false }: { p: CalPerson; day: string; name: string; worked: boolean; bank: Bank | undefined; inside?: boolean }) {
  const [open, setOpen] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const popCls = usePopClass('menu hb-pop'), first = p.name.split(' ')[0];
  const fd = bank?.federal.find(h => h.date === day);
  const run = async (on: boolean) => {
    setBusy(true); setErr('');
    try { await markWorked(p.id, day, on); setOpen(false) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  // The banking rule (#222): off hides *Worked this day*; "after" holds it until the day has passed.
  const cal = calendar.use(), mode = cal?.bank.banking ?? 'any', early = !worked && mode === 'after' && day >= (cal?.today ?? '');
  const offer = p.can_edit && !inside && (worked || mode !== 'off');
  const why = worked || !p.can_edit ? '' : mode === 'off' ? "Federal holidays can't be banked here, so this day stays booked as Holiday."
    : inside ? `${first} has time off covering ${name}. To mark it worked, change the time off first.`
    : early ? `It can be marked worked once ${name} has passed, if ${first} had no time off that day.` : '';
  // Banking off (#222): a worked mark stays but the day isn't back in the bank, so it shows greyed.
  const stale = worked && mode === 'off';
  const lbl = `${name}, ${p.name}: ${stale ? 'worked, banking is off' : worked ? 'worked, a working day' : 'booked as Holiday'}`;
  return <PO.Root open={open} onOpenChange={o => { setOpen(o); setErr('') }}>
      <PO.Trigger asChild><button className={'hb-c' + (worked ? ' worked' : '') + (stale ? ' off' : '')} data-tip={lbl} aria-label={lbl + '. Details'}>{worked ? <Ico n="check" /> : 'HOL'}</button></PO.Trigger>
      <PO.Portal><PO.Content className={popCls} role="dialog" aria-label={`${name} · ${p.name}`} side="bottom" align="center" sideOffset={4} collisionPadding={POP_PAD} style={inFlow('popover')}>
        <p className="hb-h">{`${name} · ${p.name}`}</p>
        {worked
          ? <p className="hb-t">{stale ? `${first} worked this day${fd?.worked?.by ? ` (marked by ${fd.worked.by})` : ''}. Banking is off, so it isn't back in ${first}'s Holiday bank.`
            : `${first} worked this day${fd?.worked?.by ? ` (marked by ${fd.worked.by})` : ''}, so it's a working day and back in ${first}'s Holiday bank.`}</p>
          : <p className="hb-t">{`Booked as Holiday automatically (federal).${bank ? ` Uses 1 of ${first}'s ${bank.size} Holiday days.` : ''}`}</p>}
        {err ? <p className="ferr" role="alert">{err}</p> : null}
        <div className="btns">
          {offer ? <button className="btn pri sm" id="hb-act" disabled={busy || early} onClick={() => void run(!worked)}><Ico n={worked ? 'undo' : 'check'} />{worked ? 'Took this day off after all' : 'Worked this day'}</button> : null}
          <PO.Close asChild><button className="btn sm">Close</button></PO.Close>
        </div>
        {why ? <p className="hint hb-t" id="hb-why">{why}</p>
          : !worked && p.can_edit ? <p className="hint hb-t">{`Worked it? The day goes back into ${first}'s bank to book as Holiday on any other day (${dayRange(day, day)} becomes a working day).`}</p> : null}
      </PO.Content></PO.Portal>
  </PO.Root>;
}
