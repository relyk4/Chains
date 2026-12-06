// The Calendar's Time off tab (#210): a row per person with PTO in hours (days underneath: 8 h a day) and their
// Holiday bank (#208) for the year, a team total, the December payout banner, and a person's ledger with + Adjustment
// and Set balance from HR…; PTO settings… for the team's PM or an admin, and Download CSV of the table and the ledgers.
// Every number comes from /api/timeoff (shared/pto.ts); a member sees only their own row. Below zero is orange with
// Short, a warning only.
import { useState, type ReactNode } from 'react';
import { lineDays } from '../../../shared/pto';
import { calPick, showCal } from '../state/ooo';
import { people, type Person, type Team } from '../state/team';
import { addLedger, redoYear, savePerson, saveSettings, loadTimeOff, timeOff, toYear, type TimeOff as Data, type TimeOffRow } from '../state/timeoff';
import { download as saveFile } from '../state/api';
import { toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { DateField } from '../ui/DateField';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { MON, pl } from '../model/core';
import { Item } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { CalMore, InfoPop } from './Ooo';

const h1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const d1 = (n: number, hpd: number) => `${(Math.round(n / hpd * 10) / 10).toFixed(1)} d`;
const md = (d: string) => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}`;
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + h1(Math.abs(n));
const num = (s: string) => { const t = s.trim().replace('−', '-'); return t !== '' && Number.isFinite(+t) ? Math.round(+t * 100) / 100 : null };

/** An hours cell with its days underneath; below zero orange with "Short". `l` labels it where a phone stacks the row. */
function Hours({ n, hpd, sign, short, days, l }: { n: number; hpd: number; sign?: boolean; short?: boolean; days?: number; l: string }) {
  const neg = n < 0;
  return <td className={'to-n' + (neg && short ? ' neg' : '')} data-l={l}>
    <span className="to-h">{sign ? signed(n) : (neg ? '−' : '') + h1(Math.abs(n))}{short && neg ? <span className="to-short">Short</span> : null}</span>
    <span className="to-d">{days !== undefined ? `${days} d` : d1(n, hpd)}</span>
  </td>;
}

export function TimeOff() {
  const data = timeOff.use(), ps = people.use(), pick = calPick.use();
  const [sel, setSel] = useState<number | null>(null), [dlg, setDlg] = useState<null | { k: 'adjust' | 'set'; row: TimeOffRow } | { k: 'settings' }>(null);
  if (!data || !ps) return <p className="muted">Loading time off…</p>;
  const me = ps.me, teams = me.role === 'admin' ? ps.teams : [];
  const row = data.rows.find(r => r.person_id === sel) ?? (data.rows.length === 1 ? data.rows[0] : undefined);
  return <section className="to" aria-label="Time off">
    <Bar data={data} me={me} teams={teams} onSettings={() => setDlg({ k: 'settings' })} />
    {data.banner ? <div className="cal-note accent" role="status" id="to-banner"><Ico n="info" />
      <span>{`Year end in ${pl(data.banner.days_left, 'day')}: `}<b>{pl(data.banner.people, 'person', 'people')}</b>{` ${data.banner.people === 1 ? 'is' : 'are'} projected over ${data.settings.carry} h and will have `}<b>{`${h1(data.banner.payout)} h`}</b>{' paid out on Dec 31. Booking PTO before then lowers the payout.'}</span>
    </div> : null}
    <Summary data={data} />
    <Table data={data} meId={me.id} picked={row?.person_id} onPick={setSel} />
    <div className="to-panels">
      {row ? <Ledger row={row} data={data} onAdjust={k => setDlg({ k, row })} /> : <p className="cal-note" id="to-hint"><Ico n="user" /><span>Pick a name in the table to see their PTO ledger and year end.</span></p>}
      {row ? <YearEnd row={row} data={data} /> : null}
    </div>
    {dlg?.k === 'settings' ? <Settings data={data} team={pick.team === undefined ? data.team_id : pick.team} onClose={() => setDlg(null)} />
      : dlg ? <LedgerDialog kind={dlg.k} row={dlg.row} today={data.today} year={data.year} onClose={() => setDlg(null)} /> : null}
  </section>;
}

/** The toolbar: the year and ‹ ›, pay days so far, the team picker for an admin, and settings or the download. */
function Bar({ data, me, teams, onSettings }: { data: Data; me: Person; teams: Team[]; onSettings: () => void }) {
  return <div className="cal-bar" role="toolbar" aria-label="Year">
    <IconButton icon="chev-left" className="quiet" id="to-prev" label="Previous year" onClick={() => toYear.set(data.year - 1)} />
    <h3 className="cal-month" id="to-year" aria-live="polite">{data.year}</h3>
    <IconButton icon="chev-right" className="quiet" id="to-next" label="Next year" onClick={() => toYear.set(data.year + 1)} />
    <span className="to-pays" id="to-pays">{`${data.paydays.done} of ${data.paydays.total} pay days so far${data.paydays.next ? ' · next ' + md(data.paydays.next) : ''}`}</span>
    {teams.length > 1 ? <Select id="to-team" className="cal-team" aria-label="Team" value={String(data.team_id ?? '')} onChange={v => showCal({ team: v ? +v : null })}
      options={[...(me.team_id === null ? [{ v: '', l: 'Just me' }] : []), ...teams.map(t => ({ v: String(t.id), l: t.name }))]} /> : null}
    <span className="grow"></span>
    {/* A member has only the download, so it's a direct button rather than a menu of one. */}
    {data.can_edit ? <CalMore tip="More: PTO settings, download">
      <Item id="to-settings" data-m="settings" tip="Rates, starting balances, carryover" onSelect={onSettings}><Ico n="settings" />PTO settings…</Item>
      <Item id="to-csv" data-m="csv" aria-label="Download CSV" tip="The table and every ledger" onSelect={() => download(data)}><Ico n="download" />Download CSV</Item>
    </CalMore> : <IconButton icon="download" className="quiet" id="to-csv" label="Download CSV" tip="Download the table and ledger as CSV" onClick={() => download(data)} />}
  </div>;
}

/** The table: a row per person with PTO in hours and days and their Holiday bank, and the team total. */
function Table({ data, meId, picked, onPick }: { data: Data; meId: number; picked: number | undefined; onPick: (id: number) => void }) {
  const hpd = data.settings.day_hours, thisYear = +data.today.slice(0, 4);
  return <div className="to-scroll">
    <table className="to-t cal-stack" id="to-table" aria-label={`Time off ${data.year}`}>
      <thead>
        <tr className="to-grp"><th rowSpan={2} scope="col" className="to-who">Person</th><th colSpan={9} scope="colgroup">PTO (hours)<InfoPop id="to-key" label="What the columns mean">
          <dl className="cal-info-t">{([['Rate', 'Hours added each pay day: the 15th and the last day of the month.'], ['Accrued', 'Pay days so far this year × the person\'s rate.'], ['Taken', `PTO days up to today × ${hpd} h.`], ['Balance', 'Orange: below zero, a warning only.'], ['Booked', 'PTO on the calendar after today.'],
            ['Projected Dec 31', `Balance now + pay days still to come − booked.${data.year < thisYear ? ' A past year reads at Dec 31.' : ''}`], ['Paid out', `Anything over ${data.settings.carry} h on Dec 31.`], [`Carries to ${data.year + 1}`, 'The rest of the Dec 31 balance.']] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </InfoPop></th><th colSpan={2} scope="colgroup" className="to-hb">Holiday bank (days)</th></tr>
        <tr>
          {[['Start', 'Jan 1', ''], ['Rate', 'per pay day', 'Hours added each pay day: the 15th and the last day of the month'], ['Accrued', 'to date', 'Pay days so far this year × the person\'s rate'], ['Taken', '', `PTO days up to today × ${hpd} h`],
            ['Balance', 'now', 'Orange: below zero, a warning only'], ['Booked', '(future)', 'PTO on the calendar after today'], ['Projected', 'Dec 31', `Balance now + pay days still to come − booked${data.year < thisYear ? '. A past year reads at Dec 31' : ''}`],
            ['Paid out', `(over ${data.settings.carry})`, `Anything over ${data.settings.carry} h on Dec 31`], ['Carries', `to ${data.year + 1}`, 'The rest of the Dec 31 balance']]
            .map(([a, b, t]) => { const th = <th key={a} scope="col" className="to-n" tabIndex={t ? 0 : undefined}>{a}<br />{b}</th>; return t ? <Tip key={a} tip={t}>{th}</Tip> : th })}
          <th scope="col" className="to-n to-hb">Used / bank</th><th scope="col" className="to-n">Left</th>
        </tr>
      </thead>
      <tbody>{data.rows.map(r => <tr key={r.person_id} data-person={r.person_id} className={r.person_id === picked ? 'on' : undefined}>
        <th scope="row" className="to-who"><button className="to-pick" aria-pressed={r.person_id === picked} aria-label={`${r.name}: show the ledger`} onClick={() => onPick(r.person_id)}>
          {r.name}{r.person_id === meId ? <span className="ooo-you"> (you)</span> : null}</button>
          {r.joined && r.joined.slice(0, 4) === String(data.year) ? <span className="to-sub">started {md(r.joined)}</span> : null}
          {r.neg_carry ? <span className="to-sub to-flag" data-flag="neg">{`Started ${data.year} below zero`}</span> : null}</th>
        {r.tracked ? <>
        <Hours n={r.start} hpd={hpd} l="Start" />
        <td className="to-n" data-l="Rate"><span className="to-h">{r.rate.toFixed(2)}{r.custom ? <span className="to-custom">Custom</span> : null}</span></td>
        <td className="to-n" data-l="Accrued"><span className="to-h">{signed(r.accrued)}</span></td>
        <Hours n={-r.taken} hpd={hpd} days={r.taken_days} l="Taken" />
        <Hours n={r.balance} hpd={hpd} short l="Balance" />
        <Hours n={-r.booked} hpd={hpd} days={r.booked_days} l="Booked" />
        <Hours n={r.projected} hpd={hpd} short l="Dec 31" />
        <td className={'to-n' + (r.payout > 0 ? ' pay' : '')} data-l="Paid out">{r.payout > 0 ? h1(r.payout) : '—'}</td>
        <td className={'to-n' + (r.carries < 0 ? ' neg' : '')} data-l="Carries over" title={`Carries to ${data.year + 1}`}>{(r.carries < 0 ? '−' : '') + h1(Math.abs(r.carries))}{r.changed ? <span className="to-short" data-flag="changed">Changed</span> : null}</td>
        </> : <td colSpan={9} className="to-nt">{`Not tracked: PTO tracking starts in ${data.settings.start.slice(0, 4)}`}</td>}
        <td className="to-n to-hb" data-l="Hol. used" title="Holidays used of the bank">{`${r.holiday.used} / ${r.holiday.size}`}</td>
        <td className={'to-n' + (r.holiday.left <= 0 ? ' neg' : '')} data-l="Hol. left" title="Holidays left in the bank"><b>{r.holiday.left}</b></td>
      </tr>)}</tbody>
      {data.totals ? <tfoot><tr>
        <th scope="row" className="to-who">{`Team (${data.rows.length})`}</th>
        <td className="to-n" data-l="Start">{h1(data.totals.start)}</td><td></td><td className="to-n" data-l="Accrued">{signed(data.totals.accrued)}</td><td className="to-n" data-l="Taken">{signed(-data.totals.taken)}</td>
        <td className="to-n" data-l="Balance">{h1(data.totals.balance)}</td><td className="to-n" data-l="Booked">{signed(-data.totals.booked)}</td><td className="to-n" data-l="Dec 31">{h1(data.totals.projected)}</td>
        <td className="to-n pay" data-l="Paid out">{h1(data.totals.payout)}</td><td className="to-n" data-l="Carries over" title={`Carries to ${data.year + 1}`}>{h1(data.totals.carries)}</td><td className="to-hb"></td><td></td>
      </tr></tfoot> : null}
    </table>
  </div>;
}

/** The cards above the table: PTO balance now and on Dec 31, the payout coming at year end, and Holiday bank use. */
function Summary({ data }: { data: Data }) {
  const rs = data.rows.filter(r => r.tracked), one = data.rows.length === 1;
  const sum = (f: (r: TimeOffRow) => number, xs: readonly TimeOffRow[] = rs) => xs.reduce((a, r) => a + f(r), 0);
  const paid = rs.filter(r => r.payout > 0), short = rs.filter(r => r.balance < 0 || r.projected < 0).length, out = data.rows.filter(r => r.holiday.left <= 0).length;
  const used = sum(r => r.holiday.used, data.rows), size = sum(r => r.holiday.size, data.rows);
  return <div className="to-cards" id="to-cards">
    <div className="to-card" data-card="balance"><div>
      <span className="to-ck">{one ? 'PTO balance' : 'Team PTO balance'}</span>
      <b>{rs.length ? `${h1(sum(r => r.balance))} h` : '—'}</b>
      <span className="to-cs">{rs.length ? `${h1(sum(r => r.projected))} h projected Dec 31` : 'Not tracked this year'}{short ? <span className="to-short">{`${short} short`}</span> : null}</span>
    </div></div>
    <div className={'to-card' + (paid.length ? ' pay' : '')} data-card="payout"><div>
      <span className="to-ck">Year-end payout</span>
      <b>{paid.length ? `${h1(sum(r => r.payout))} h` : 'None'}</b>
      <span className="to-cs">{paid.length ? `${pl(paid.length, 'person', 'people')} over ${data.settings.carry} h · Dec 31` : `Nobody over ${data.settings.carry} h`}</span>
    </div></div>
    <div className="to-card" data-card="holiday"><div>
      <span className="to-ck">Holiday bank</span>
      <b>{`${used} / ${size}`}</b>
      <span className="to-cs">{`days used${out ? ` · ${pl(out, 'person', 'people')} with none left` : ''}`}</span>
      <span className="to-meter" aria-hidden="true"><i style={{ width: `${size ? Math.min(100, used / size * 100) : 0}%` }}></i></span>
    </div></div>
  </div>;
}

function Ledger({ row, data, onAdjust }: { row: TimeOffRow; data: Data; onAdjust: (k: 'adjust' | 'set') => void }) {
  const hb = row.holiday;
  return <section className="to-panel" id="to-ledger" aria-labelledby="to-ledger-h">
    <h4 id="to-ledger-h"><b>{`${row.name} · PTO ${data.year}`}</b></h4>
    <table className="to-l">
      <tbody>{row.lines.map(l => {
        const strong = l.kind === 'today' || l.kind === 'projected' || l.kind === 'carry';
        return <tr key={`${l.kind}${l.day}${l.to ?? ''}${l.label}`} data-kind={l.kind} className={strong ? 'strong' : undefined}>
          <td className="to-ld">{l.kind === 'today' ? 'Today' : lineDays(l)}</td>
          <td>{l.kind === 'pto' || l.kind === 'booked' ? <span className="tt-tag to-tag">{l.label.replace(' (booked)', '')}</span> : l.label}{l.note ? <span className="to-note">{` ${l.note}`}</span> : null}{l.kind === 'booked' ? <span className="muted"> (booked)</span> : null}</td>
          <td className={'to-n' + (l.hours !== null && l.hours < 0 ? (strong ? ' neg' : ' minus') : l.kind === 'accrual' || l.kind === 'to_accrue' ? ' plus' : '')}>
            {l.hours === null ? '' : `${strong || l.kind === 'start' || l.kind === 'set' ? (l.hours < 0 ? '−' : '') + Math.abs(l.hours).toFixed(2) : (l.hours > 0 ? '+' : '−') + Math.abs(l.hours).toFixed(2)} h`}
            {strong && l.hours !== null && l.hours < 0 ? <span className="to-short">Short</span> : null}</td>
        </tr>;
      })}</tbody>
    </table>
    <div className="to-hbline" id="to-hb">
      <p className="to-hbsum"><b>Holiday bank</b><span className="to-chip">{`${hb.used} of ${hb.size} used`}</span><span className={'to-chip' + (hb.left <= 0 ? ' neg' : '')}>{`${hb.left} left`}</span>
        <span className="muted">{`${hb.federal_used} federal · ${hb.other_used} on other days`}</span></p>
      {(['taken', 'worked'] as const).map(k => { const fs = hb.federal.filter(f => !!f.worked === (k === 'worked')); return <div key={k} className="to-hbrow" data-hb={k}>
        <span className="to-hbk">{k === 'taken' ? 'Federal taken' : 'Federal worked'}</span>
        {fs.length ? <ul className="to-chips">{fs.map(f => <li key={f.date} className="to-chip">{k === 'worked' ? <Ico n="check" /> : null}{`${md(f.date)} ${f.name}`}</li>)}</ul> : <span className="muted">none</span>}
      </div> })}
    </div>
    {row.can_edit ? <div className="btns">
      <button className="btn sm" id="to-adjust" onClick={() => onAdjust('adjust')}><Ico n="plus" />Adjustment</button>
      <button className="btn sm" id="to-set" onClick={() => onAdjust('set')}><Ico n="pencil" />Set balance from HR…</button>
    </div> : null}
  </section>;
}

function YearEnd({ row, data }: { row: TimeOffRow; data: Data }) {
  const y = data.year, line = (a: ReactNode, b: ReactNode, c: ReactNode, cls?: string) => <tr className={cls}><td className="to-ld">{a}</td><td>{b}</td><td className="to-n">{c}</td></tr>;
  return <section className="to-panel" id="to-yearend" aria-labelledby="to-ye-h">
    <h4 id="to-ye-h"><b>{`${row.name} · year end`}</b></h4>
    {row.changed ? <div className="to-changed" id="to-changed" role="status"><span>{`Changed since year end: the data now gives ${h1(row.projected - Math.max(0, row.projected - data.settings.carry))} h to carry over, not the ${h1(row.carries)} h recorded.`}</span>
      {row.can_redo ? <button className="btn sm" id="to-redo" onClick={() => void redoYear(row.person_id, data.year).then(() => toast(`Redid ${row.name}'s ${data.year} year end`), (e: Error) => toast(e.message))}><Ico n="reset" />Redo year end</button> : <span className="muted"> The next year&apos;s starting balance came from HR, so it stays.</span>}</div> : null}
    <table className="to-l"><tbody>
      {line(`Dec 31, ${y}`, 'Projected balance', `${row.projected.toFixed(2)} h`)}
      {row.payout > 0 ? line(`Dec 31, ${y}`, `Paid out: over the ${data.settings.carry} h carryover limit`, <span className="pay">{`−${row.payout.toFixed(2)} h`}</span>) : null}
      {line(`Jan 1, ${y + 1}`, 'Starting balance (carried over)', `${row.carries.toFixed(2)} h`, 'strong')}
    </tbody></table>
    <p className="hint">{row.carries < 0 ? `A balance below zero carries into ${y + 1} as is, flagged in January. ` : ''}The payout is recorded in the ledger on Dec 31, so the PM has the number for payroll. The new year&apos;s starting balance is set automatically and can still be corrected from HR.</p>
  </section>;
}

/** + Adjustment (hours with a note) or Set balance from HR… (the balance as of a day). */
function LedgerDialog({ kind, row, today, year, onClose }: { kind: 'adjust' | 'set'; row: TimeOffRow; today: string; year: number; onClose: () => void }) {
  const first = String(year) === today.slice(0, 4) ? today : `${year}-12-31`;
  const [day, setDay] = useState(first), [hours, setHours] = useState(''), [note, setNote] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const dirty = day !== first || hours !== '' || note !== '';
  const save = async () => {
    const h = num(hours);
    if (h === null || (kind === 'adjust' && h === 0)) { setErr(kind === 'adjust' ? 'Enter the hours to add, or a negative number to take some away.' : 'Enter the balance in hours.'); return }
    if (kind === 'adjust' && !note.trim()) { setErr('Say what the adjustment is for.'); return }
    setBusy(true); setErr('');
    try { await addLedger(row.person_id, kind, day, h, note.trim()); toast(kind === 'adjust' ? `Adjusted ${row.name}'s PTO` : `Set ${row.name}'s PTO balance`); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  return <DialogShell open onClose={onClose} className="ooo-dlg" id="to-dlg" labelledBy="to-dlg-h" dismiss="form" dirty={dirty}>
    <h2 id="to-dlg-h">{kind === 'adjust' ? `PTO adjustment for ${row.name}` : `Set ${row.name}'s balance from HR`}</h2>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      <div className="ooo-dates">
        <DateField id="to-day" label={kind === 'adjust' ? 'Day' : 'Balance as of'} value={day} clearable={false} onChange={setDay} />
        <label className="field">{kind === 'adjust' ? 'Hours (negative to take away)' : 'Balance in hours'}<input id="to-hours" inputMode="decimal" value={hours} onChange={e => setHours(e.target.value)} /></label>
      </div>
      <label className="field">{kind === 'adjust' ? 'What for' : 'Note (optional)'}<input id="to-note" maxLength={120} value={note} onChange={e => setNote(e.target.value)} /></label>
      <p className="hint">{kind === 'adjust' ? 'Added to the balance on that day; it shows in the ledger and History.' : 'The balance at the end of that day; accrual and PTO after it count on from there.'}</p>
      {err ? <p className="ferr" id="to-err" role="alert">{err}</p> : null}
      <div className="btns"><span className="grow"></span>
        <button type="button" className="btn" id="to-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="to-save" disabled={busy}>Save</button>
      </div>
    </form>
  </DialogShell>;
}

/** PTO settings: the team's default rate, the day starting balances apply from and the carryover limit; per person a
 * starting balance for the year shown, their own rate (or the team's) and a start date. Changing a rate applies from
 * the next pay day. */
function Settings({ data, team, onClose }: { data: Data; team: number | null; onClose: () => void }) {
  const s = data.settings, init = () => Object.fromEntries(data.rows.map(r => [r.person_id, { start: r.start.toFixed(2), rate: r.custom ? r.rate.toFixed(2) : '', joined: r.joined ?? '' }]));
  const [rate, setRate] = useState(s.rate.toFixed(2)), [carry, setCarry] = useState(String(s.carry)), [start, setStart] = useState(s.start);
  const [per, setPer] = useState(init), [err, setErr] = useState(''), [busy, setBusy] = useState(false), was = init();
  const dirty = rate !== s.rate.toFixed(2) || carry !== String(s.carry) || start !== s.start || JSON.stringify(per) !== JSON.stringify(was);
  const set = (id: number, k: 'start' | 'rate' | 'joined', v: string) => setPer({ ...per, [id]: { ...per[id]!, [k]: v } });
  const save = async () => {
    const r = num(rate), c = num(carry);
    if (r === null || r < 0) { setErr('The default rate must be hours per pay day.'); return }
    if (c === null || c < 0) { setErr('The carryover limit must be hours, 0 or more.'); return }
    setBusy(true); setErr('');
    try {
      if (r !== s.rate || c !== s.carry || start !== s.start) await saveSettings(team, { ...(r !== s.rate ? { rate: r } : {}), ...(c !== s.carry ? { carry: c } : {}), ...(start !== s.start ? { start } : {}) });
      for (const row of data.rows) {
        const a = per[row.person_id]!, b = was[row.person_id]!, ch: { rate?: number | null; joined?: string | null; start_balance?: number } = {};
        if (a.start !== b.start) { const v = num(a.start); if (v === null) throw new Error(`${row.name}: the starting balance must be hours`); ch.start_balance = v }
        if (a.rate !== b.rate) { const v = a.rate.trim() ? num(a.rate) : null; if (a.rate.trim() && v === null) throw new Error(`${row.name}: the rate must be hours per pay day`); ch.rate = v }
        if (a.joined !== b.joined) ch.joined = a.joined || null;
        if (Object.keys(ch).length) await savePerson(row.person_id, data.year, ch);
      }
      await loadTimeOff();
      onClose();
    } catch (e) { setErr((e as Error).message); await loadTimeOff() } finally { setBusy(false) }
  };
  return <DialogShell open onClose={onClose} className="ooo-dlg to-set-dlg" id="to-set-dlg" labelledBy="to-set-h" dismiss="form" dirty={dirty}>
    <h2 id="to-set-h">{`PTO settings · ${data.year}`}</h2>
    <p className="hint">{`Pay days: the 15th and the last day of the month (24 a year). 1 PTO day = ${s.day_hours} h.`}</p>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      <div className="to-set3">
        <label className="field">Default rate (h per pay day)<input id="to-rate" inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} /></label>
        <DateField id="to-start" label="Starting balances on" value={start} clearable={false} onChange={setStart} />
        <label className="field">Carryover limit (h; the rest paid out Dec 31)<input id="to-carry" inputMode="decimal" value={carry} onChange={e => setCarry(e.target.value)} /></label>
      </div>
      <div className="to-scroll">
        <table className="to-l to-people" id="to-people">
          <thead><tr><th scope="col">Person</th><th scope="col">{`Start ${data.year} (h)`}</th><th scope="col">Own rate (h)</th><th scope="col">Started</th></tr></thead>
          <tbody>{data.rows.map(r => { const v = per[r.person_id]!; return <tr key={r.person_id} data-person={r.person_id}>
            <th scope="row">{r.name}</th>
            <td><input className="to-in" inputMode="decimal" aria-label={`${r.name}: starting balance`} disabled={!r.can_edit} value={v.start} onChange={e => set(r.person_id, 'start', e.target.value)} /></td>
            <td><input className="to-in" inputMode="decimal" aria-label={`${r.name}: own rate, blank for the default`} placeholder={s.rate.toFixed(2)} disabled={!r.can_edit} value={v.rate} onChange={e => set(r.person_id, 'rate', e.target.value)} />
              {v.rate ? <span className="to-custom">Custom</span> : null}</td>
            <td><DateField id={`to-joined-${r.person_id}`} aria-label={`${r.name}: start date`} value={v.joined} disabled={!r.can_edit} onChange={x => set(r.person_id, 'joined', x)} /></td>
          </tr> })}</tbody>
        </table>
      </div>
      <p className="hint">A person who starts mid-year accrues from their start date. Changing a rate applies from the next pay day; past accrual is kept.</p>
      {err ? <p className="ferr" id="to-set-err" role="alert">{err}</p> : null}
      <div className="btns"><span className="grow"></span>
        <button type="button" className="btn" id="to-set-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="to-set-save" disabled={busy}>Save</button>
      </div>
    </form>
  </DialogShell>;
}

/** The table and every ledger as one CSV, from the numbers the server gave. */
function download(d: Data) {
  const q = (v: string | number | null | undefined) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s };
  const rows = [
    ['Person', 'Start Jan 1 (h)', 'Rate per pay day (h)', 'Custom rate', 'Accrued (h)', 'Taken (h)', 'Taken (days)', 'Balance now (h)', 'Booked (h)', 'Booked (days)', 'Projected Dec 31 (h)', `Paid out over ${d.settings.carry} (h)`, `Carries to ${d.year + 1} (h)`, 'Holiday used', 'Holiday bank', 'Holiday left'],
    ...d.rows.map(r => [r.name, r.start, r.rate, r.custom ? 'yes' : '', r.accrued, r.taken, r.taken_days, r.balance, r.booked, r.booked_days, r.projected, r.payout, r.carries, r.holiday.used, r.holiday.size, r.holiday.left]),
    [],
    ['Ledger', 'From', 'To', 'Entry', 'Note', 'Hours'],
    ...d.rows.flatMap(r => r.lines.map(l => [r.name, l.day, l.to ?? '', l.kind === 'today' ? 'Balance today' : l.label, l.note ?? '', l.hours ?? ''])),
  ];
  saveFile(`time-off-${d.year}.csv`, rows.map(r => r.map(q).join(',')).join('\n') + '\n', 'text/csv');
}
