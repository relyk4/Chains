// The Calendar's Holidays dialog (#104): a year's federal holidays on their observed dates and the extra days off,
// for everyone to read. Admins turn a holiday off for that year, turn it back on, add a day off with a name, or
// remove one; the server checks it and logs it (#135), and the change shows for everyone. Floating holidays (#149):
// an admin sets how many everyone gets a year, and a PM or admin gives one person a different number.
import { useEffect, useLayoutEffect, useState } from 'react';
import { addDayOff, dropOverride, holidayYears, turnOff, wantYear, type YearHolidays } from '../state/holidays';
import { calendar, setBanking, setFloatDefault, setFloatOwn, type Banking } from '../state/ooo';
import { toast } from '../state/store';
import { people } from '../state/team';
import { IconButton } from '../ui/controls';
import { DateField } from '../ui/DateField';
import { DialogShell } from '../ui/Dialog';
import { Checkbox, NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Skeleton } from '../ui/parts';
import { dayRange } from './Ooo';
import { numIn } from '../model/numText';

const WD = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const when = (d: string) => `${WD.format(new Date(d + 'T00:00:00Z'))}, ${dayRange(d, d)}`;
/** Run a change; its error, if any, goes to a toast. */
const run = (p: Promise<void>) => { p.catch((e: Error) => toast.err(e.message)) };

export function HolidaysDialog({ year: start, onClose }: { year: number; onClose: () => void }) {
  const [year, setYear] = useState(start), data = holidayYears.use().get(year), [dirty, setDirty] = useState(false);
  useEffect(() => { wantYear(year) }, [year]);
  // Focus Close rather than the first control (Previous year), whose tooltip would open with the dialog.
  return <DialogShell open onClose={onClose} className="hol-dlg" id="hol-dlg" labelledBy="hol-h" dismiss="form" dirty={dirty}
    onOpenAutoFocus={e => { e.preventDefault(); document.getElementById('hol-close')?.focus() }}>
    <div className="hol-hd">
      <h2 id="hol-h">Holidays</h2>
      <IconButton icon="chev-left" className="quiet sm" id="hol-prev" label="Previous year" onClick={() => setYear(year - 1)} />
      <span className="hol-y" id="hol-y" aria-live="polite">{year}</span>
      <IconButton icon="chev-right" className="quiet sm" id="hol-next" label="Next year" onClick={() => setYear(year + 1)} />
    </div>
    <p>The US federal holidays on their observed dates (a Saturday holiday is observed the Friday before, a Sunday one the Monday after), and any extra days off. They show on everyone's calendar and don't count as working days.</p>
    {data ? <Year data={data} onDirty={setDirty} /> : <Skeleton label="Loading" />}
    <Floating />
    <div className="btns"><span className="grow"></span><button className="btn" id="hol-close" onClick={onClose}>Close</button></div>
  </DialogShell>;
}

function Year({ data, onDirty }: { data: YearHolidays; onDirty: (d: boolean) => void }) {
  const edit = data.can_edit, added = data.overrides.filter(o => o.kind === 'add');
  return <>
    <h3 className="pt-h">Federal holidays</h3>
    <ul className="pt-list" id="hol-fed">{data.federal.map(h => {
      const off = data.overrides.find(o => o.id === h.off);
      return <li key={h.date} className={'pt-row hol-row' + (off ? ' off' : '')} data-date={h.date}>
        <span className="pt-who"><span className="pt-name">{h.name}</span><span className="pt-meta">{when(h.date)}{off ? ' · off this year' : ''}</span></span>
        {edit ? <Checkbox role="switch" aria-label={`${h.name} is a day off`} checked={!off} onChange={on => run(on ? dropOverride(off!) : turnOff(h.date))} />
          : off ? <span className="pt-meta">Off</span> : null}
      </li>;
    })}</ul>
    <h3 className="pt-h">Extra days off</h3>
    {added.length ? <ul className="pt-list" id="hol-add">{added.map(o => <li key={o.id} className="pt-row hol-row" data-date={o.date}>
      <span className="pt-who"><span className="pt-name">{o.name}</span><span className="pt-meta">{when(o.date)}</span></span>
      {edit ? <IconButton icon="trash" className="sm" label={`Remove ${o.name}`} onClick={() => run(dropOverride(o))} /> : null}
    </li>)}</ul> : <p className="hint" id="hol-none">None this year.</p>}
    {edit ? <AddDay year={data.year} onDirty={onDirty} /> : <p className="hint">Only an admin can change holidays.</p>}
  </>;
}

function AddDay({ year, onDirty }: { year: number; onDirty: (d: boolean) => void }) {
  const [date, setDate] = useState(''), [name, setName] = useState(''), [err, setErr] = useState('');
  // A half-filled day off holds the dialog against a backdrop click (#211).
  useLayoutEffect(() => { onDirty(!!date || !!name.trim()) }, [date, name, onDirty]); // see PiForm in Plan.tsx
  useEffect(() => () => onDirty(false), [onDirty]);
  const add = () => {
    if (!date || !name.trim()) { setErr('Pick a day and give it a name.'); return }
    setErr('');
    addDayOff(date, name.trim()).then(() => { setDate(''); setName('') }).catch((e: Error) => setErr(e.message));
  };
  return <form className="hol-new" onSubmit={e => { e.preventDefault(); add() }}>
    <DateField id="hol-date" aria-label="Day off" value={date} min={`${year}-01-01`} max={`${year}-12-31`} onChange={setDate} />
    <input id="hol-name" aria-label="Name of the day off" placeholder="Office closure" maxLength={80} value={name} onChange={e => setName(e.target.value)} />
    <button type="submit" className="btn" id="hol-add-btn"><Ico n="plus" />Add day off</button>
    {err ? <p className="ferr" id="hol-err" role="alert">{err}</p> : null}
  </form>;
}

/** Floating holidays a year (#584): a whole number from 0 to MAX_FLOAT, refused otherwise, never changed to fit. */
const MAX_FLOAT = 50, floatWhy = (v: string) => numIn(v, 0, MAX_FLOAT) === null ? `Floating holidays are a whole number from 0 to ${MAX_FLOAT}.` : '';

/** "1 floating holiday" / "2 floating holidays". */
const floatN = (n: number) => `${n} floating ${n === 1 ? 'holiday' : 'holidays'}`;

/** The Holiday banking rule (#222), as the admin picks it and as everyone reads it. */
const BANKING_OPTS = [
  { v: 'after', l: 'Bank full days, after they pass' },
  { v: 'any', l: 'Bank any time' },
  { v: 'off', l: "Don't bank" },
] as const;
const BANKING_HINT: Record<Banking, string> = {
  after: 'A federal holiday someone worked goes back in their bank once the day has passed, if they had no time off that day.',
  any: 'A federal holiday someone worked goes back in their bank; it can be marked worked at any time.',
  off: "Federal holidays can't be marked worked: the bank is the floating holidays plus the federal days, taken on the day.",
};

/** The Holiday bank (#149, #208): the federal holidays plus floating holidays per year. Everyone's floating count (an
 * admin changes it) and, for the team the calendar shows, each person's, which their PM or an admin can set apart. */
function Floating() {
  const cal = calendar.use(), me = people.use()?.me, f = cal?.bank ?? null;
  const admin = me?.role === 'admin', def = f?.default ?? 1, set = f?.people.filter(p => p.can_set) ?? [];
  if (!admin && !set.length) return null;
  return <>
    <h3 className="pt-h" id="fl-h">Holiday bank</h3>
    <p className="hint">Each person's Holiday days per calendar year: the federal holidays above, booked automatically (someone who works one gets it back), plus floating holidays to take any day. Unused days are lost on 1 January. Closure days are off for everyone and don't use the bank.</p>
    {admin ? <div className="fl-set fl-all">Floating holidays per year
      <NumberField id="fl-default" min={0} max={MAX_FLOAT} value={String(def)} aria-label="Floating holidays per year for everyone"
        check={floatWhy} onCommit={v => { const n = numIn(v, 0, MAX_FLOAT); if (n !== null && n !== def) run(setFloatDefault(n)) }} />for everyone</div> : null}
    {admin && f ? <div className="fl-set fl-all">Worked federal holidays
      <Select id="fl-banking" aria-label="Can a worked federal holiday go back in the bank?" value={f.banking} options={BANKING_OPTS}
        onChange={v => { if (v !== f.banking) run(setBanking(v as Banking)) }} /></div> : null}
    {f ? <p className="hint" id="fl-banking-hint">{BANKING_HINT[f.banking]}</p> : null}
    {set.length ? <ul className="pt-list" id="fl-people">{set.map(p => <li key={p.person_id} className="pt-row hol-row" data-person={p.person_id}>
      <span className="pt-who"><span className="pt-name">{p.name}</span><span className="pt-meta">{`${p.own ? floatN(p.floating) + ' a year, their own' : 'Same as everyone'} · ${p.used} of ${p.size} used in ${f!.year}`}</span></span>
      <span className="fl-set">
        <NumberField min={0} max={MAX_FLOAT} value={String(p.floating)} aria-label={`${p.name}'s floating holidays per year`}
          check={floatWhy} onCommit={v => { const n = numIn(v, 0, MAX_FLOAT); if (n !== null && n !== p.floating) run(setFloatOwn(p.person_id, n)) }} />
        {p.own ? <IconButton icon="reset" className="sm" label={`Give ${p.name} the same as everyone`} onClick={() => run(setFloatOwn(p.person_id, null))} /> : null}
      </span>
    </li>)}</ul> : null}
  </>;
}
