// The Team tab as PI and sprint planning (#227): pick a PI (or one sprint) and see, lined up in one table that scrolls
// sideways as one, the PI and its sprints across the top, everyone's time off under them (the Team grid's rows, which
// keep their drag, click and forms), and each person's capacity per sprint with a PI tally. Every SP is the server's
// (the Capacity tab's tables, #106), only summed here; PMs and admins edit planned SP in place and handle flags.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { dayPair, holidays, isoDay, monDay, observed, weekday, yearPair } from '../../../shared/dates';
import { activeSprint } from '../../../shared/sprintstate';
import { MAX_SP } from '../../../shared/plan';
import { DOW, pl, sameName } from '../model/core';
import { bands, diff, load, piTotal, planDays, tally, type Plan, type Sum } from '../model/plan';
import { round1, velocity } from '../model/velocity';
import { api } from '../state/api';
import { holidayYears, overridesOf } from '../state/holidays';
import { fedOf, showView, type CalData } from '../state/ooo';
import { planCap, showPlan } from '../state/plan';
import { toast } from '../state/store';
import { addPi, deletePi, editPi, sprintTitle, type CapRow, type Pi, type Sprint, type Sprints } from '../state/sprints';
import { moduleOn, people } from '../state/team';
import { Confirm } from '../ui/Confirm';
import { CheckRow, IconButton, Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { FieldErr, NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Info } from '../ui/Info';
import { Tip } from '../ui/Tip';
import { commitSp, FlagActs, NOT_COUNTED_TIP, spWhy } from './Capacity';
import { daysOff, Row, showToday, type Form } from './Ooo';
import { PiSummary } from './PiObjectives';
import { whoColor } from './OooMonth';

type Drag = { person: number; a: string; b: string } | null;
type APlan = Plan<Sprint, Pi>;

/** "Jan 4 – Mar 26, 2027". */
const span = (a: string, b: string) => yearPair(a, b).join(' – ');
const isIp = (plan: APlan, s: Sprint) => plan.pi?.ip_sprint_id === s.id;
/** "5 sprints + IP" */
const sprintCount = (plan: APlan) => { const ip = plan.sprints.some(s => isIp(plan, s)), n = plan.sprints.length - (ip ? 1 : 0); return pl(n, 'sprint') + (ip ? ' + IP' : '') };

/** The toolbar's ‹ PI 2027.1 › with its dates and size, moving by PI, or by sprint in Sprint zoom. */
export function PlanNav({ list, plan, today }: { list: Sprints; plan: APlan; today: string }) {
  const pis = list.pis.filter(p => p.start), byPi = plan.zoom === 'pi';
  const i = byPi ? pis.findIndex(p => p.id === plan.pi!.id) : list.sprints.findIndex(s => s.id === plan.sprints[0]!.id);
  const n = byPi ? pis.length : list.sprints.length;
  const go = (k: number) => (byPi ? showPlan({ pi: pis[i + k]!.id }) : showPlan({ sprint: list.sprints[i + k]!.id }));
  const s = plan.sprints[0]!, onToday = plan.from <= today && plan.to >= today;
  const meta = byPi ? `${span(plan.from, plan.to)} · ${sprintCount(plan)} · ${pl(plan.pi!.workdays, 'working day')}`
    : `${span(s.start, s.end)} · ${pl(s.workdays, 'working day')}${plan.pi ? ' · ' + plan.pi.name : ''}`;
  return <>
    <IconButton icon="chev-left" className="quiet" id="cal-prev" label={byPi ? 'Previous PI' : 'Previous sprint'} disabled={i <= 0} onClick={() => go(-1)} />
    <h3 className="cal-month" id="cal-month" aria-live="polite">{byPi ? plan.pi!.name : sprintTitle(s)}</h3>
    <IconButton icon="chev-right" className="quiet" id="cal-next" label={byPi ? 'Next PI' : 'Next sprint'} disabled={i < 0 || i >= n - 1} onClick={() => go(1)} />
    <span className="plan-meta" id="plan-meta">{meta}</span>
    <button className="btn sm" id="cal-today" disabled={onToday} onClick={() => showPlan(byPi ? { pi: null } : { sprint: null })}>Today</button>
  </>;
}

/** Zoom: PI | Sprint | Month. */
export function ZoomPick({ value, onPick }: { value: 'pi' | 'sprint' | 'month'; onPick: (z: 'pi' | 'sprint' | 'month') => void }) {
  return <Segmented id="plan-zoom" aria-label="Zoom" attr="data-zoom" value={value} onPick={onPick}
    choices={[{ v: 'pi', label: 'PI', tip: 'The whole PI' }, { v: 'sprint', label: 'Sprint', tip: 'One sprint' }, { v: 'month', label: 'Month', tip: 'A month at a time' }]} />;
}

/** The plan: the summary strip, then the bands, the time-off grid and the capacity rows in one table. */
export function PlanView({ data, list, plan, weekends, drag, setDrag, open, meId }: {
  data: CalData; list: Sprints; plan: APlan; weekends: boolean; drag: Drag; setDrag: (d: Drag) => void; open: (f: Form) => void; meId: number;
}) {
  const capAll = planCap.use(), ps = people.use(), ov = overridesOf(holidayYears.use());
  const key = plan.zoom === 'pi' ? 'pi:' + plan.pi!.id : 'sprint:' + plan.sprints[0]!.id, cap = capAll?.key === key ? capAll : null;
  const days = planDays(plan.from, plan.to, weekends), bs = bands(days, plan.sprints);
  const years = [...new Set([+plan.from.slice(0, 4), +plan.to.slice(0, 4)])];
  // The same rule as the server's (shared/dates.ts); federal holidays (#208) are booked as Holiday on each row.
  const hol = new Map(years.flatMap(y => holidays(y, ov)).map(h => [h.date, h.name]));
  const fedOff = new Set(ov.off ?? []), fed = new Set(years.flatMap(y => observed(y)).map(h => h.date).filter(d => !fedOff.has(d)));
  const starts = new Set(bs.slice(1).map(b => b.first));
  const cls = (n: number) => [weekday(n) > 4 && 'wk', hol.has(isoDay(n)) && 'hol', isoDay(n) === data.today && 'tdy', starts.has(n) && 'sps'].filter(Boolean).join(' ') || undefined;
  const workedOf = (id: number) => new Set(data.worked.filter(w => w.person_id === id).map(w => w.day));
  const offOf = (id: number) => daysOff(data.ooo.filter(o => o.person_id === id), fedOf(data, id, fed), workedOf(id), plan.from, plan.to);
  const tables = cap?.tables ?? [], tableOf = (s: Sprint) => tables.find(t => t.sprint.id === s.id);
  const avg = velocity(list.sprints, data.today).average;
  // The capacity rows: everyone in the grid, then anyone else with SP in these sprints (they moved team).
  const extra = new Map<number, string>();
  for (const t of tables) for (const r of t.rows) if (!data.people.some(p => p.id === r.person_id) && (r.planned_sp !== null || r.in_team)) extra.set(r.person_id, r.name);
  const who = [...data.people.map(p => ({ id: p.id, name: p.name })), ...[...extra].map(([id, name]) => ({ id, name }))];
  const tot = piTotal(tables), team = ps?.teams.find(t => t.id === data.team_id)?.name;
  const title = plan.pi ? `${plan.pi.name}${team ? ' · ' + team : ''} · ${dayPair(plan.from, plan.to).join(' – ')}` : `${plan.sprints[0]!.name}${team ? ' · ' + team : ''}`;
  const totLabel = plan.zoom === 'pi' ? 'PI' : 'sprint';
  // On opening and on moving to another PI or sprint: today's sprint scrolls into view beside the names.
  const scroller = useRef<HTMLDivElement>(null), nowId = activeSprint(plan.sprints, data.today)?.id;
  useLayoutEffect(() => { if (nowId !== undefined) showToday(scroller.current, `.plan-band[data-sprint="${nowId}"]`) }, [key, nowId]);
  return <>
    <div className="plan-sum" id="plan-sum" role="group" aria-label="Summary">
      <div className="plan-card"><b id="plan-planned">{tot.planned}</b><span>{`Planned SP (${totLabel})`}</span></div>
      <div className="plan-card"><b id="plan-avail">{tot.available}</b><span>Available after time off</span></div>
      <div className={'plan-card' + (tot.live && tot.live.available < tot.live.planned ? ' bad' : '')} id="plan-over"><b>{tot.live ? diff(tot.live.available - tot.live.planned) : '–'}</b><span>{`Over capacity · ${pl(tot.flagged, 'flag')}`}</span></div>
      <div className="plan-card"><b id="plan-off">{data.people.reduce((n, p) => n + offOf(p.id), 0)}</b><span>{`Days off in the ${totLabel}`}</span></div>
      <div className="plan-card"><b id="plan-vel">{avg === null ? '–' : `~${avg}`}</b><span>Avg completed SP / sprint (last 3)</span></div>
    </div>
    <div className="ooo-scroll plan-scroll" ref={scroller}>
      <table className="ooo-g plan-g" id="ooo-grid" aria-label={`Plan, ${title}`} style={{ '--plan-n': days.length } as CSSProperties}>
        <thead>
          <tr className="plan-r1">
            <th scope="col" className="ooo-who">{plan.pi?.name ?? 'Sprint'}</th>
            <th scope="colgroup" colSpan={days.length} className="plan-band pi" id="plan-title">{title}</th>
            <th scope="col" className="ooo-off plan-tot">{`${plan.zoom === 'pi' ? 'PI' : 'Sprint'} total`}</th>
          </tr>
          <tr className="plan-r2">
            <th scope="col" className="ooo-who plan-sub">Sprint</th>
            {bs.map(b => b.sprint
              ? <th key={b.sprint.id} scope="colgroup" colSpan={b.cols} className={'plan-band' + (isIp(plan, b.sprint) ? ' ip' : '')} data-sprint={b.sprint.id}>
                <span className="plan-bn">{isIp(plan, b.sprint) ? `${sprintTitle(b.sprint)} · IP` : sprintTitle(b.sprint)}</span>
                <span className="plan-bd">{`${dayPair(b.sprint.start, b.sprint.end).join(' – ')} · ${pl(b.sprint.workdays, 'day')}`}</span></th>
              : <th key={'gap' + b.first} colSpan={b.cols} className="plan-band gap" aria-label="Between sprints"></th>)}
            <th className="ooo-off" aria-hidden="true"></th>
          </tr>
          <tr>
            <th scope="col" className="ooo-who plan-sub">Person · Holiday bank</th>
            {days.map(n => {
              const d = isoDay(n), name = hol.get(d), lbl = `${DOW[weekday(n)]} ${monDay(d)}${d === data.today ? ', today' : ''}${name ? ', ' + name : ''}`;
              const th = <th key={n} scope="col" className={cls(n)} data-date={d} aria-label={lbl}><span className="ooo-dw">{DOW[weekday(n)]![0]}</span><span className="ooo-dn">{+d.slice(8)}</span></th>;
              return name ? <Tip key={n} tip={name}>{th}</Tip> : th;
            })}
            <Tip tip={`Days off in the ${totLabel}: PTO, Holiday, and federal holidays not worked`}><th scope="col" className="ooo-off" aria-label={`Days off in the ${totLabel}`}>Days off</th></Tip>
          </tr>
        </thead>
        <tbody>{data.people.map(p => <Row key={p.id} p={p} you={p.id === meId} bank={data.bank.people.find(b => b.person_id === p.id)} days={days} cls={cls} hol={hol} fed={fedOf(data, p.id, fed)} worked={workedOf(p.id)}
          ooo={data.ooo.filter(o => o.person_id === p.id)} drag={drag?.person === p.id ? drag : null} setDrag={setDrag} open={open} />)}</tbody>
        <tbody className="plan-cap" id="plan-cap">
          <tr className="plan-caph">
            <th scope="col" className="ooo-who plan-capk">Capacity (SP)<Info className="cal-ib" id="plan-key" label="What the capacity numbers mean">
              <p className="cal-info-t">{`Planned: SP the PM plans for the person (auto = their available days). Available: working days in the sprint minus PTO and Holiday days (1 day = 1 SP). Free: available − planned; orange when planned is more than available; a sprint that has ended doesn't count.${cap?.can_edit ? ' Click a cell to edit planned SP.' : ''}`}</p></Info></th>
            {bs.map(b => <td key={b.first} colSpan={b.cols} className="plan-capl">{b.sprint ? <span className="plan-pa"><span>Planned</span><span>Available</span></span> : null}</td>)}
            <th scope="col" className="ooo-off plan-tallh"><span className="plan-th">{`${plan.zoom === 'pi' ? 'PI' : 'Sprint'} tally`}</span>
              <span className="plan-tg"><Key n="Planned" short="Plan" tip="Planned SP" /><Key n="Available" short="Avail" tip="Available SP after time off" /><Key n="Free" tip="Available − planned" /></span></th>
          </tr>
          {cap ? who.map(p => {
            const t = tally(tables, p.id), rs = tables.flatMap(x => x.rows.filter(r => r.person_id === p.id));
            // Left out of every sprint's team totals here (#556); a sprint that leaves them out alone mutes its cell.
            const nc = rs.length > 0 && rs.every(r => !r.counted);
            return <tr key={p.id} data-cap={p.id} data-counted={nc ? 'no' : undefined} className={nc ? 'cap-nc' : undefined}>
              <th scope="row" className="ooo-who"><span className="ooo-nm" data-tip={p.name} data-tipcut><span className="who-dot" style={{ background: whoColor(p.id) }}></span>{p.name}</span>
                {nc ? <Tip tip={NOT_COUNTED_TIP}><span className="chip cap-ncc">Not counted</span></Tip> : null}</th>
              {bs.map(b => b.sprint ? <CapCell key={b.first} cols={b.cols} s={b.sprint} who={p.name} r={tableOf(b.sprint)?.rows.find(r => r.person_id === p.id)} ended={!!tableOf(b.sprint)?.ended} ip={isIp(plan, b.sprint)} edit={cap.can_edit} />
                : <td key={b.first} colSpan={b.cols}></td>)}
              <Tally t={t} label={`${p.name}, ${plan.pi?.name ?? plan.sprints[0]!.name} tally`} />
            </tr>;
          }) : <tr><th className="ooo-who"></th><td colSpan={days.length} className="muted">Loading capacity…</td><td className="ooo-off"></td></tr>}
          {cap ? <tr className="plan-team" id="plan-team">
            <th scope="row" className="ooo-who">Team</th>
            {bs.map(b => {
              const t = b.sprint && tableOf(b.sprint);
              if (!b.sprint || !t) return <td key={b.first} colSpan={b.cols}></td>;
              const p = t.totals.planned_sp, a = t.totals.available_sp, l = t.ended ? ENDED : load(p, a);
              if (isIp(plan, b.sprint) && p === 0) return <td key={b.sprint.id} colSpan={b.cols} className="plan-tc"><span className="muted">IP</span></td>;
              const vel = avg === null ? '' : `recent velocity ~${avg} SP` + (round1(a - avg) ? ` · ${Math.abs(round1(a - avg))} ${a > avg ? 'above' : 'below'} it` : '');
              return <Tip key={b.sprint.id} tip={l.tip}><td colSpan={b.cols} className="plan-tc" data-sprint={b.sprint.id} aria-label={`Team, ${b.sprint.name}: planned ${p}, available ${a}, ${l.text}${vel ? ', ' + vel : ''}`}>
                <span className="plan-pa"><b data-n="planned">{p}</b><b data-n="available">{a}</b></span>
                <span className={'plan-fr' + (l.over ? ' bad' : '')} data-n="free">{l.text}</span>
                {vel ? <span className="plan-v">{vel}</span> : null}
              </td></Tip>;
            })}
            <Tally t={tot} label={`Team, ${plan.pi?.name ?? plan.sprints[0]!.name} total`} id="plan-total" />
          </tr> : null}
        </tbody>
      </table>
    </div>
    {plan.pi && moduleOn(ps, 'objectives') ? <PiSummary pi={plan.pi.id} team={plan.pi.team_id} /> : null}
  </>;
}

/** A tally column's label (#553): shortened under 900px, the full word kept for screen readers and the tooltip. */
function Key({ n, short, tip }: { n: string; short?: string; tip: string }) {
  return <Tip tip={tip}><span className="plan-k">{short ? <><span className="plan-kl">{n}</span><span className="plan-ks" aria-hidden="true">{short}</span></> : n}</span></Tip>;
}

/** What stands for free SP once every sprint counted has ended (#589). */
const ENDED = { over: false, text: 'Ended', fill: 0, tip: 'Ended: days off don\'t make a finished sprint over capacity' };

/** A tally (#553): planned, available and free SP in their own columns, and a load bar: planned ÷ available, late
 * past 100%. Free and the bar count the sprints that haven't ended (#589). */
function Tally({ t, label, id }: { t: Sum; label: string; id?: string }) {
  const { planned, available, live } = t, l = live ? load(live.planned, live.available) : ENDED;
  const some = live && (live.planned !== planned || live.available !== available) ? ', in the sprints that haven\'t ended' : '';
  return <Tip tip={l.tip + some}><td className="ooo-off plan-tally" id={id} aria-label={`${label}: planned ${planned}, available ${available}, ${l.text}${some}`}>
    <span className="plan-tg"><b data-n="planned">{planned}</b><b data-n="available">{available}</b><span className={'plan-fr' + (l.over ? ' bad' : '')} data-n="free">{l.text}</span></span>
    <span className="plan-bar" aria-hidden="true"><i className={l.over ? 'over' : undefined} style={{ width: `${l.fill}%` }}></i></span>
  </td></Tip>;
}

/** One person's SP in one sprint (#553): Planned and Available side by side, Planned late with a Short flag when time
 * off lowers Available under it (#106). PMs and admins click it to edit planned SP, with the Capacity tab's checks,
 * and Accept or Keep a flag. */
function CapCell({ s, r, ended, who, ip, edit, cols }: { s: Sprint; r: CapRow | undefined; ended: boolean; who: string; ip: boolean; edit: boolean; cols: number }) {
  const [open, setOpen] = useState(false), btn = useRef<HTMLButtonElement>(null), back = useRef(false);
  // After Enter or Escape, focus goes back to the cell, not the top of the page.
  useEffect(() => { if (!open && back.current) { back.current = false; btn.current?.focus() } }, [open]);
  if (!r) return <td colSpan={cols} className="plan-c"><span className="muted">–</span></td>;
  const off = r.ooo_days, offTxt = `${pl(off, 'day')} off`, idle = ip && r.planned_sp === null;
  const l = !ended && r.planned_sp !== null && r.available_sp !== null ? load(r.planned_sp, r.available_sp) : null;
  const label = `${who}, ${s.name}: ` + (idle ? 'IP, not planned' : [r.planned_sp === null ? 'not planned' : `planned ${r.planned_sp}${r.planned_auto ? ' (auto)' : ''}`,
    r.available_sp !== null && `available ${r.available_sp}`, l ? l.text : ended && 'ended', off && offTxt, r.flag === 'ack' && 'kept', !r.counted && 'not counted in the team total'].filter(Boolean).join(', '));
  const cls = 'plan-c' + (r.flag === 'open' ? ' flag' : r.flag === 'ack' ? ' kept' : '') + (r.counted ? '' : ' cap-nc');
  const body = idle ? <span className="muted">IP</span> : <span className="plan-pa">
    <span className="plan-pv">{r.planned_sp === null ? <span className="muted" data-n="planned">–</span> : <b data-n="planned">{r.planned_sp}</b>}
      {r.flag ? <span className="plan-fl"><Ico n="flag" />{r.flag === 'ack' ? 'Kept' : 'Short'}</span> : r.planned_auto && r.planned_sp !== null ? <span className="plan-pn">auto</span> : null}</span>
    <span className="plan-pv">{r.available_sp === null ? <span className="muted" data-n="available">–</span> : <b data-n="available">{r.available_sp}</b>}
      {off ? <span className="plan-pn">{offTxt}</span> : null}</span>
  </span>;
  if (open) {
    // Enter in the field saves and closes; Escape puts the stored value back and closes. Enter on Accept or Keep
    // anyway is the button's own.
    const close = (e: KeyboardEvent) => {
      const input = e.target instanceof HTMLInputElement ? e.target : null;
      if (e.key !== 'Escape' && !(e.key === 'Enter' && input)) return;
      e.preventDefault();
      // A number it can't take stays up, marked, with the reason said.
      if (input && e.key === 'Enter' && spWhy(input.value)) { input.dispatchEvent(new Event('change')); return }
      if (input && e.key === 'Enter') commitSp(s, r, 'planned_sp', input.value);
      else if (input) input.value = r.planned_sp === null ? '' : String(r.planned_sp);
      back.current = true; setOpen(false);
    };
    return <td colSpan={cols} className={cls + ' editing'} data-flag={r.flag || undefined} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget) && !spWhy(e.currentTarget.querySelector('input')?.value ?? '')) setOpen(false) }} onKeyDown={close}>
      <NumberField className="cap-n" autoFocus value={r.planned_sp === null ? '' : String(r.planned_sp)} min={0} max={MAX_SP} step={0.5} aria-label={`Planned SP, ${who}, ${s.name}`} data-k="planned_sp" check={spWhy} onRefuse={toast} onCommit={v => { if (!back.current) commitSp(s, r, 'planned_sp', v) }} />
      {r.flag ? <FlagActs s={s} r={r} /> : null}
    </td>;
  }
  return <td colSpan={cols} className={cls} data-flag={r.flag || undefined}>
    {edit ? <button ref={btn} className="plan-cb" aria-label={label + '. Edit planned SP'} onClick={() => setOpen(true)}>{body}</button>
      : <span className="plan-cb" role="img" tabIndex={0} aria-label={label}>{body}</span>}
  </td>;
}

/** Edit sprints… (#227): the team's PIs, each a name, an optional tracker id, its sprints (they must follow each
 * other; one taken from another PI moves) and its IP sprint. Sprint dates and cadence stay on the Capacity tab. */
export function PiDialog({ list, onClose }: { list: Sprints; onClose: () => void }) {
  // next: the PI picked while this one has unsaved changes, until you say whether to drop them.
  const [pick, setPick] = useState<number | 'new'>(list.pis[0]?.id ?? 'new'), [next, setNext] = useState<number | 'new' | null>(null), [dirty, setDirty] = useState(false);
  const pi = pick === 'new' ? null : list.pis.find(p => p.id === pick) ?? null;
  return <DialogShell open onClose={onClose} className="ooo-dlg pi-dlg" id="pi-dlg" labelledBy="pi-h" dismiss="form" dirty={dirty}>
    <h2 id="pi-h">PIs and sprints</h2>
    <label className="field">PI<Select id="pi-pick" value={String(pick)} onChange={v => (dirty ? setNext : setPick)(v === 'new' ? 'new' : +v)}
      options={[...list.pis.map(p => ({ v: String(p.id), l: p.name + (p.start ? ` · ${span(p.start, p.end!)}` : ' · no sprints') })), { v: 'new', l: 'New PI…' }]} /></label>
    <PiForm key={pick} pi={pi} list={list} onDone={id => (id === null ? onClose() : setPick(id))} onClose={onClose} onDirty={setDirty} />
    {next !== null ? <Confirm id="pi-drop" title="Drop your changes?" ok="Drop changes" danger run={() => { setPick(next); return Promise.resolve() }} onClose={() => setNext(null)}>
      <p>{`What you changed in ${pi?.name ?? 'the new PI'} isn't saved yet. Cancel to go back and save it.`}</p></Confirm> : null}
  </DialogShell>;
}

function PiForm({ pi, list, onDone, onClose, onDirty }: { pi: Pi | null; list: Sprints; onDone: (id: number | null) => void; onClose: () => void; onDirty: (dirty: boolean) => void }) {
  // A new PI starts with the sprints after the last PI's that have none.
  const free = list.sprints.filter(s => s.pi_id === null && s.end >= (list.pis.reduce((m, p) => (p.end && p.end > m ? p.end : m), '')));
  const [name, setName] = useState(pi?.name ?? ''), [ext, setExt] = useState(pi?.ext_id ?? '');
  const [ids, setIds] = useState<number[]>(pi?.sprint_ids ?? free.slice(0, 6).map(s => s.id)), [ip, setIp] = useState<number | null>(pi?.ip_sprint_id ?? null);
  const now = JSON.stringify([name, ext, ids.toSorted(), ip]), [first] = useState(now), dirty = now !== first;
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty]);
  // nameErr: the name's refusal, under it; sure: the move of sprints from other PIs was said, so Save makes it (#588).
  const [err, setErr] = useState(''), [nameErr, setNameErr] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false);
  const toggle = (id: number) => { const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]; setIds(next); setSure(false); if (ip !== null && !next.includes(ip)) setIp(null) };
  // The ticked sprints another PI has, by that PI: saving takes them from it.
  const taken = list.pis.filter(p => p.id !== pi?.id).map(p => ({ p, ss: list.sprints.filter(s => s.pi_id === p.id && ids.includes(s.id)) })).filter(x => x.ss.length);
  const run = async (f: () => Promise<unknown>, after: number | null) => {
    setBusy(true); setErr('');
    try { await f(); onDone(after) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  // asking: the PI as just read, while Delete PI's question is open. The PI is read again first, so objectives added
  // since the list loaded are counted.
  const [asking, setAsking] = useState<Pi | null>(null);
  const del = async (p: Pi) => {
    if (!await deletePi(p)) return; // someone changed it first, which has been said
    onDone(list.pis.find(x => x.id !== p.id)?.id ?? null); toast(`PI "${p.name}" deleted.`);
  };
  const ask = async (p: Pi) => {
    setBusy(true); setErr('');
    try { const now = await api<Pi>('GET', '/api/pis/' + p.id); if (bare(now)) await del(now); else setAsking(now) }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const save = () => {
    if (!name.trim()) { setNameErr('Give the PI a name.'); return }
    // Plan items keep their PI by name, so two of one name would be one PI to them (#588).
    if (list.pis.some(p => p.id !== pi?.id && sameName(p.name, name))) { setNameErr(`${name.trim()} is already a PI's name. Give this one its own: plan items keep their PI by name.`); return }
    if (taken.length && !sure) { setSure(true); return }
    const f = { name: name.trim(), ext_id: ext.trim() || null, sprint_ids: ids, ip_sprint_id: ip };
    void run(() => (pi ? editPi(pi, f) : addPi(list.team_id!, f)), null);
  };
  const piName = (id: number | null) => list.pis.find(p => p.id === id)?.name;
  return <form onSubmit={e => { e.preventDefault(); save() }}>
    <div className="ooo-dates">
      <label className="field">Name<input id="pi-name" maxLength={80} placeholder="PI 2027.1" value={name} onChange={e => { setName(e.target.value); setNameErr('') }}
        aria-invalid={nameErr ? true : undefined} aria-describedby={nameErr ? 'pi-name-err' : undefined} /><FieldErr id="pi-name-err" msg={nameErr} /></label>
      <label className="field">Tracker id (optional)<input id="pi-ext" maxLength={64} value={ext} onChange={e => setExt(e.target.value)} /></label>
    </div>
    <div className="pi-sprints" id="pi-sprints" role="group" aria-labelledby="pi-sl"><p className="pi-sl" id="pi-sl">Sprints (one after another)</p>
      {list.sprints.length ? list.sprints.map(s => {
        const other = s.pi_id !== null && s.pi_id !== pi?.id ? piName(s.pi_id) : undefined;
        return <CheckRow key={s.id} cls="pk" data-sprint={s.id} checked={ids.includes(s.id)} onChange={() => toggle(s.id)}
          inner={<><span className="nm">{`${s.name} · ${span(s.start, s.end)}`}</span>{other ? <em>{`in ${other}`}</em> : null}</>} />;
      }) : <p className="hint">No sprints yet. Add them on the Capacity tab.</p>}
    </div>
    <label className="field">IP sprint<Select id="pi-ip" value={String(ip ?? '')} onChange={v => setIp(v ? +v : null)}
      options={[{ v: '', l: 'None' }, ...list.sprints.filter(s => ids.includes(s.id)).map(s => ({ v: String(s.id), l: sprintTitle(s) }))]} /></label>
    <p className="hint">Sprint dates and the cadence are on the <button type="button" className="lnk" id="pi-cap" onClick={() => { onClose(); showView('cap') }}>Capacity tab</button>.</p>
    {sure ? <p className="hint" id="pi-move" role="alert">{taken.map(({ p, ss }) => `${ss.map(s => s.name).join(', ')} ${ss.length === 1 ? 'is' : 'are'} in ${p.name}, which keeps ${pl(p.sprint_ids.length - ss.length, 'sprint')}.`).join(' ') + ' Saving moves them here.'}</p> : null}
    {err ? <p className="ferr" id="pi-err" role="alert">{err}</p> : null}
    <div className="btns">
      {pi ? <button type="button" className="btn danger" id="pi-del" onClick={() => { if (!busy) void ask(pi) }}><Ico n="trash" />Delete PI</button> : null}
      <span className="grow"></span>
      <button type="button" className="btn" id="pi-cancel" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn pri" id="pi-save" disabled={busy}>{sure ? 'Move and save' : pi ? 'Save' : 'Add PI'}</button>
    </div>
    {asking ? <Confirm id="pi-del" title={`Delete ${asking.name}?`} icon="trash" ok="Delete PI" danger run={() => del(asking)} onClose={() => setAsking(null)}><p>{piGoes(asking)}</p></Confirm> : null}
  </form>;
}

/** A PI with no sprints, objectives or votes: deleting it loses nothing but its name, so it goes without a question. */
const bare = (pi: Pi) => !pi.sprint_ids.length && !pi.objectives && !pi.votes;

/** What deleting a PI takes with it and what it keeps (#580): objectives and votes go, sprints stay. */
function piGoes(pi: Pi) {
  const gone = [pi.objectives && pl(pi.objectives, 'objective'), pi.votes && pl(pi.votes, 'confidence vote')].filter(Boolean).join(' and ');
  const s = pi.sprint_ids.length;
  return (gone ? `Its ${gone} ${pi.objectives + pi.votes === 1 ? 'is' : 'are'} deleted with it.` : 'It has no objectives or votes.')
    + (s ? ` Its ${pl(s, 'sprint')} ${s === 1 ? 'stays' : 'stay'} on the Calendar, with ${s === 1 ? 'its' : 'their'} capacity.` : '') + ' This can\'t be undone.';
}
