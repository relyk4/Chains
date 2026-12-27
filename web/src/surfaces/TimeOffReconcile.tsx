// Time off > Reconcile with Unanet… (#758): the team's PM or an admin picks Unanet's People Accrual Summary (CSV) and
// sees each person's AVAILABLE hours next to the balance here on the report's last day, who couldn't be matched by name
// and who isn't in the report. Nothing changes until Apply, which sets every balance that differs in one go. Unanet's
// names rarely read as people's names here, so a row nobody matched gets a "Who is this?" picker, remembered on Apply.
import { useRef, useState } from 'react';
import { bareDay } from '../../../shared/dates';
import { pl } from '../model/core';
import { toast } from '../state/store';
import { reconcile, type Reconciled, type UnanetLinks } from '../state/timeoff';
import { DateField } from '../ui/DateField';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';

const h2 = (n: number) => n.toFixed(2);
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + h2(Math.abs(n));

export function ReconcileDialog({ team, onClose }: { team: number | null; onClose: () => void }) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null), [day, setDay] = useState(''), [res, setRes] = useState<Reconciled | null>(null);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [links, setLinks] = useState<UnanetLinks>({}), asked = useRef(0);
  const run = async (f: { name: string; text: string }, d: string, apply: boolean, l = links) => {
    const n = ++asked.current;
    setBusy(true); setErr('');
    try {
      const r = await reconcile(f.text, team, d, apply, l);
      if (n !== asked.current) return;
      if (apply) { toast(r.changes ? `Set ${pl(r.changes, 'PTO balance')} from Unanet` : 'Balances already match Unanet'); onClose(); return }
      setRes(r);
    } catch (e) { if (n === asked.current) { setErr((e as Error).message); setRes(null) } } finally { if (n === asked.current) setBusy(false) }
  };
  const pick = async (fl: File) => { const f = { name: fl.name, text: await fl.text() }; setFile(f); setRes(null); setLinks({}); await run(f, day, false, {}) };
  const link = (name: string, to: number | null | undefined) => {
    const l = { ...links };
    if (to === undefined) delete l[name]; else l[name] = to;
    setLinks(l);
    if (file) void run(file, day, false, l);
  };
  const fills = res?.rows.filter(r => r.hire).length ?? 0, said = Object.values(links).filter(v => v !== null).length, todo = res ? res.changes + fills + said : 0;
  return <DialogShell open onClose={onClose} className="ooo-dlg to-set-dlg" id="to-rec-dlg" labelledBy="to-rec-h" dismiss="form" dirty={!!file}>
    <h2 id="to-rec-h">Reconcile PTO with Unanet</h2>
    <form onSubmit={e => { e.preventDefault(); if (file && res) void run(file, day, true) }}>
      <p className="hint">Unanet is the source of truth for PTO hours. Run its People Accrual Summary for the team, save it as CSV and choose it here: each person's Available hours become their balance at the end of the report's last day. People are matched by name, or by last name when only one person has it; say who anyone else is and it is remembered. Nothing changes until you apply.</p>
      <div className="to-rec-pick">
        <label className="btn"><input type="file" id="to-rec-file" className="vh" accept=".csv,text/csv" aria-label="Choose the People Accrual Summary (CSV)"
          onChange={e => { const fl = e.target.files?.[0]; if (fl) pick(fl).catch((x: Error) => setErr(x.message)) }} /><Ico n="folder-open" />{file ? file.name : 'Choose the CSV…'}</label>
        <DateField id="to-rec-day" label="The day the report was run, if not today" value={day} onChange={d => { setDay(d); if (file) void run(file, d, false) }} />
      </div>
      {err ? <p className="ferr" id="to-rec-err" role="alert">{err}</p> : null}
      {res ? <Preview res={res} fills={fills} onLink={link} /> : null}
      <div className="btns"><span className="grow"></span>
        <button type="button" className="btn" id="to-rec-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="to-rec-apply" disabled={busy || !res || !todo}>{res && !todo ? 'Nothing to change' : `Apply${todo ? ` ${pl(todo, 'change')}` : ''}`}</button>
      </div>
    </form>
  </DialogShell>;
}

function Preview({ res, fills, onLink }: { res: Reconciled; fills: number; onLink: (name: string, to: number | null | undefined) => void }) {
  const who = [{ v: '', l: 'Not on this team' }, ...res.missing.map(m => ({ v: String(m.person_id), l: m.name }))];
  return <>
    <p className="hint" id="to-rec-sum">{`Balances at the end of ${bareDay(res.day)}, ${res.day.slice(0, 4)}${res.dated ? '' : ' (today: the file has no date in it)'}: ${res.changes} of ${res.rows.length} differ${fills ? `; ${pl(fills, 'start date')} to fill in from the hire date` : ''}.`}</p>
    {res.rows.length ? <div className="to-scroll">
      <table className="to-t to-rec-t" id="to-rec-table" aria-label="Unanet against balances here">
        <thead><tr><th scope="col" className="to-who">Person</th><th scope="col" className="to-n">Unanet</th><th scope="col" className="to-n">Here</th><th scope="col" className="to-n">Change</th></tr></thead>
        <tbody>{res.rows.map(r => <tr key={r.person_id} data-p={r.person_id}>
          <th scope="row" className="to-who">{r.name}{r.how === 'name' ? null : <span className="to-rec-as">{`${r.as}${r.how === 'last' ? ', by last name' : ''}`}
            <button type="button" className="btn sm quiet" aria-label={`${r.as} isn't ${r.name}`} onClick={() => onLink(r.as, null)}>Not them</button></span>}</th>
          <td className="to-n">{h2(r.unanet)}</td><td className="to-n">{h2(r.chains)}</td>
          <td className="to-n">{r.diff ? signed(r.diff) : 'Same'}</td>
        </tr>)}</tbody>
      </table>
    </div> : null}
    {res.skipped.length ? <div id="to-rec-skipped"><p className="hint"><b>{`${pl(res.skipped.length, 'row')} in the report left alone:`}</b></p>
      <ul className="hint to-rec-skip">{res.skipped.map(s => <li key={s.name + s.hours}><span>{`${s.name} (${h2(s.hours)} h): ${s.why}`}</span>
        {s.pick && res.missing.length ? <Select aria-label={`Who is ${s.name}?`} value="" options={who} onChange={v => onLink(s.name, v ? +v : undefined)} /> : null}</li>)}</ul></div> : null}
    {res.missing.length ? <p className="hint" id="to-rec-missing">{`Not in the report, so left alone: ${res.missing.map(m => m.name).join(', ')}.`}</p> : null}
  </>;
}
