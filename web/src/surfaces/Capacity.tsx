// The Calendar's Capacity tab (#105): the team's sprints, picked one at a time, and per sprint a row per person with
// the story points (SP) planned for them, their OOO working days in it (from the OOO tab, read only), the SP available
// (#106) and completed (#107), and the team's totals. Planned SP follows the available SP (1 per working day) until
// the PM types one (#493); a typed plan that no longer fits is flagged (#106): the PM accepts (back to auto), edits it,
// or keeps it anyway. PMs and admins add, change and delete sprints, set SP (in halves)
// and copy the planned SP from the sprint before; members see the same table read only. The server decides who may
// change what (`can_edit`) and checks it. Under the table, the open plan's burndown and sprint report: a plan keeps a
// sprint as a name on each task, and two teams' sprints share names, so they show only for a plan of this team or of
// none (#849).
import { useState } from 'react';
import { dayNum, holidayDates, isoDay, monDay, weekday, workdays } from '../../../shared/dates';
import { api } from '../state/api';
import { useStore } from '../state/hooks';
import { holidayYears, overridesOf } from '../state/holidays';
import { calendar } from '../state/ooo';
import { suggestSp, suggestWhy } from '../../../shared/capacity';
import { CADENCE_WEEKS, MAX_AHEAD, slotsFor } from '../../../shared/cadence';
import { acceptJira, addSprint, capPick, capTable, copyForward, deleteSprint, editSprint, jiraSync, keepAnyway, setCadence, setByHand, setCounted, setSp, sprints, sprintTitle, stopCadence, syncJira, type CapRow, type CapTable, type JiraPending, type JiraSync, type Pi, type Sprint, type SprintCadence } from '../state/sprints';
import { ago, toast } from '../state/store';
import { setCapCounted } from '../state/team';
import { IconButton } from '../ui/controls';
import { DateField } from '../ui/DateField';
import { DialogShell, focusCancel } from '../ui/Dialog';
import { FieldErr, NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { Empty, RowMenu } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { CalMore, dayRange } from './Ooo';
import { Velocity } from './Velocity';
import { SprintBurn } from './Burndown';
import { ReopenItem, SprintAsk, StateButton, StateChips } from './SprintActs';
import { SprintReportView } from './SprintReport';
import { WhosOut } from './WhosOut';
import { pl, sameName } from '../model/core';
import { numIn } from '../model/numText';
import { MAX_SP } from '../../../shared/plan';

/** "Sprint 14 · Jan 5 to Jan 16 · 9 working days". */
const sprintLabel = (s: Sprint) => `${sprintTitle(s)} · ${dayRange(s.start, s.end)} · ${pl(s.workdays, 'working day')}`;
/** SP as shown: halves kept, nothing set as a dash. */
export const sp = (v: number | null) => (v === null ? '–' : String(v));

export function Capacity() {
  const list = sprints.use(), table = capTable.use(), cal = calendar.use(), jira = jiraSync.use();
  const [form, setForm] = useState<{ sprint: Sprint | null } | null>(null), [repeat, setRepeat] = useState(false);
  const planTeam = useStore(st => st.plans.find(p => p.id === st.cur?.id)?.team ?? null);
  if (!list || !cal) return <p className="muted">Loading the sprints…</p>;
  const s = table?.sprint, i = s ? list.sprints.findIndex(x => x.id === s.id) : -1, team = list.team_id;
  // ours: the open plan's tasks may be matched to this team's sprints by name. Another team's plan names its own
  // team's sprints, so its "Sprint 9" isn't this one.
  const ours = planTeam === null || planTeam === team;
  const go = (k: number) => { const x = list.sprints[i + k]; if (x) capPick.set(x.id) };
  const ctx = { all: list.sprints, byHand: !!list.by_hand, canEdit: list.can_edit };
  const opts = list.sprints.map(x => ({ v: String(x.id), l: `${sprintTitle(x)} · ${dayRange(x.start, x.end)}${x.state === 'active' && ctx.byHand ? ' · Active' : ''}${x.totals.flagged ? ` · ${pl(x.totals.flagged, 'person', 'people')} flagged` : ''}` }));
  return <section className="cap" aria-label="Capacity">
    <div className="cal-bar" role="toolbar" aria-label="Sprint">
      <IconButton icon="chev-left" className="quiet" id="cap-prev" label="Previous sprint" disabled={i <= 0} onClick={() => go(-1)} />
      {list.sprints.length ? <Select id="cap-sprint" className="cap-pick" aria-label="Sprint" value={String(s?.id ?? '')} onChange={v => capPick.set(+v)}
        title={opts.find(o => o.v === String(s?.id ?? ''))?.l} options={opts} /> : <Empty className="cap-none">No sprints yet</Empty>}
      <IconButton icon="chev-right" className="quiet" id="cap-next" label="Next sprint" disabled={i < 0 || i >= list.sprints.length - 1} onClick={() => go(1)} />
      {s ? <><StateChips s={s} x={ctx} /><StateButton s={s} x={ctx} /></> : null}
      <span className="grow"></span>
      {list.can_edit ? <button className="btn pri" id="cap-add" aria-label="Add sprint" onClick={() => setForm({ sprint: null })}><Ico n="plus" /><span className="bl">Add sprint</span></button> : null}
      {list.can_edit && (s || team !== null) ? <CalMore tip="More: edit this sprint, repeat sprints">
        {s ? <Item id="cap-edit" data-m="edit" onSelect={() => setForm({ sprint: s })}><Ico n="pencil" />Edit sprint…</Item> : null}
        {team !== null ? <Item id="cap-repeat" data-m="repeat" onSelect={() => setRepeat(true)}><Ico n="calendar" />{list.cadence ? 'Cadence…' : 'Repeat sprints…'}</Item> : null}
        {s ? <ReopenItem s={s} x={ctx} /> : null}
        {team !== null ? <><Sep /><p className="fh" aria-hidden="true">Sprints start and close</p>
          <Check id="cap-by-hand" checked={ctx.byHand} tip="A sprint is active from when you start it until you close it" onSelect={() => { if (!ctx.byHand) setByHand(team, true).catch(fail) }}>By hand</Check>
          <Check id="cap-by-dates" checked={!ctx.byHand} tip="A sprint is active on the days between its first and last" onSelect={() => { if (ctx.byHand) setByHand(team, false).catch(fail) }}>By dates</Check></> : null}
      </CalMore> : null}
    </div>
    {jira && team !== null ? <JiraLine j={jira} team={team} /> : null}
    {list.cadence ? <p className="cal-note" id="cap-cadence"><Ico n="calendar" /><span>{cadenceLabel(list.cadence)}</span></p> : null}
    <WhosOut o={cal.out_soon} today={cal.today} />
    {team === null ? <p className="hint" id="cap-noteam">You are not on a team yet, so there are no sprints to show. Ask your PM to add you to a team.</p>
      : !list.sprints.length ? <p className="hint" id="cap-empty">{list.can_edit ? 'Add your team\'s first sprint to plan its story points.' : 'Your PM hasn\'t added any sprints yet.'}</p>
      : table ? <><Table key={table.sprint.id} t={table} first={i === 0} />
        {!ours ? <p className="cal-note" id="cap-other-plan"><Ico n="info" /><span>The open plan belongs to another team, so its tasks aren't counted in this team's sprints: no burndown or sprint report shows for it here.</span></p>
          : <><SprintBurn sprint={table.sprint} today={cal.today} />{table.sprint.state !== 'planned' ? <SprintReportView sprint={table.sprint} later={list.sprints.slice(i + 1).filter(x => x.state !== 'closed')} today={cal.today} /> : null}</>}
        <Velocity list={list} today={cal.today} /></> : null}
    {!list.can_edit && team !== null ? <p className="cal-note" id="cap-ro"><Ico n="info" /><span>Only your team's PM or an admin can change sprints and story points.</span></p> : null}
    {repeat && team !== null ? <CadenceForm cadence={list.cadence} team={team} all={list.sprints} last={list.sprints[list.sprints.length - 1]} today={cal.today} onClose={() => setRepeat(false)} /> : null}
    {form && team !== null ? <SprintForm sprint={form.sprint} team={team} all={list.sprints} pis={list.pis} ours={ours} last={list.sprints[list.sprints.length - 1]} today={cal.today} onClose={() => setForm(null)} /> : null}
    <SprintAsk />
  </section>;
}

/** One pending tracker value, said plainly: "Sam Lee's completed SP in PLAT 1: 6 here, 3 in Jira". */
function pendingText(p: JiraPending, from: string) {
  const what = p.field === 'completed_sp' ? `${p.name ?? 'Someone'}'s completed SP in ${p.sprint}` : `${p.sprint}'s ${p.field === 'name' ? 'name' : p.field === 'start' ? 'first day' : p.field === 'state' ? 'state' : 'last day'}`;
  return `${what}: ${p.have ?? 'none'} here, ${p.jira} in ${from}`;
}

/** Tracker people who match nobody, once each: "Zoe Park (8 SP in 4 sprints)". */
function unmatched(j: JiraSync) {
  const by = new Map<string, { sp: number; n: number }>();
  for (const u of j.unmatched) { const t = by.get(u.who) ?? { sp: 0, n: 0 }; t.sp += u.sp; t.n++; by.set(u.who, t) }
  return [...by].map(([who, t]) => `${who} (${t.sp} SP in ${pl(t.n, 'sprint')})`);
}

/** The sprint sync from Jira (#201) or GitLab (#539): when it last ran or why it failed, Sync now for the PM, and the
 * values the PM decides on (the tracker's differs from one typed here) and the tracker's people who match nobody on the team. */
function JiraLine({ j, team }: { j: JiraSync; team: number }) {
  const [busy, setBusy] = useState(false), from = j.source === 'gitlab' ? 'GitLab' : 'Jira', fromS = `${from}'s`;
  const run = (f: () => Promise<unknown>) => { setBusy(true); f().catch((e: Error) => toast(e.message)).finally(() => setBusy(false)) };
  const failed = j.error !== null && (j.ts === null || (j.error_ts ?? 0) >= j.ts);
  return <div className="cap-jira" id="cap-jira">
    <div className="cap-jira-hd">
      <p className="cap-jira-t" id="cap-jira-t" role="status">{j.ts === null ? `Not synced from ${from} yet` : failed ? `Last synced from ${from} ${ago(j.ts)}` : <><Ico n="check" />{`Synced from ${from} · ${ago(j.ts)}`}</>}</p>
      {j.can_sync ? <button className="btn sm" id="cap-jira-sync" disabled={busy || !j.enabled} onClick={() => run(() => syncJira(team, j.source))}><Ico n="reset" />{busy ? 'Syncing…' : 'Sync now'}</button> : null}
    </div>
    {failed ? <p className="ferr" id="cap-jira-err" role="alert"><Ico n="alert" />{`Last try${j.error_ts ? ' ' + ago(j.error_ts) : ''} failed: ${j.error}`}</p> : !j.enabled ? <p className="hint">{`${from} is turned off in Settings > Integrations.`}</p>
      : j.note ? <p className="hint" id="cap-jira-note">{j.note}</p> : null}
    {j.pending.length ? <details className="cap-jira-list" id="cap-jira-pending">
      <summary className="cap-jira-h"><Ico n="chev-right" c="cv" />{`${pl(j.pending.length, 'value differs', 'values differ')} from ${from}. Hand-typed values stay until you use ${fromS}.`}</summary>
      <ul>{j.pending.map(p => <li key={`${p.sprint_id}:${p.field}:${p.person_id ?? ''}`}><span>{pendingText(p, from)}</span>
        <button className="btn sm" disabled={busy} aria-label={`Use ${fromS} value for ${pendingText(p, from)}`} onClick={() => run(() => acceptJira(team, j.source, p))}><Ico n="check" />{`Use ${fromS}`}</button></li>)}</ul>
    </details> : null}
    {j.unmatched.length ? <p className="hint" id="cap-jira-unmatched">{'Not matched to anyone on the team (by email or name): '
      + unmatched(j).join(', ') + '.'}</p> : null}
    {j.trimmed?.length ? <p className="hint" id="cap-jira-trimmed">{`Ended a day early, because the next ${from} sprint starts that day: ` + j.trimmed.map(x => `${x.sprint} (now ends ${x.end})`).join(', ') + '.'}</p> : null}
    {j.skipped.length ? <p className="hint" id="cap-jira-skipped">{'Not imported: ' + j.skipped.map(x => `${x.sprint} (${x.why})`).join(', ') + '.'}</p> : null}
  </div>;
}

/** A row's suggested planned SP (#204) from the team's rate, or null: not on the team, or no rate to go on. */
function suggestion(r: CapRow, rate: number | null | undefined): { sp: number; why: string } | null {
  if (rate == null || !r.in_team) return null;
  const pct = r.capacity_pct ?? 100;
  return { sp: suggestSp(r.days, pct, rate), why: suggestWhy(r.days, pct, rate) };
}

function Table({ t, first }: { t: CapTable; first: boolean }) {
  const s = t.sprint, edit = t.can_edit, rate = t.sp_per_day;
  // Suggestions show only while asked for; nothing changes until the PM uses one or all.
  const [sug, setSug] = useState(false);
  const pending = sug ? t.rows.flatMap(r => { const x = suggestion(r, rate); return x && x.sp !== r.planned_sp ? [{ r, sp: x.sp }] : [] }) : [];
  const useAll = () => { setSug(false); Promise.all(pending.map(x => setSp(s, x.r, 'planned_sp', x.sp))).catch(fail) };
  return <div className="cap-box">
    <div className="cap-hd">
      <div className="cap-ttl">
        <h3 id="cap-ttl">{sprintLabel(s)}</h3>
        <p className="cap-sum" id="cap-sum">Planned {t.totals.planned_sp} SP · Available {t.totals.available_sp} SP{t.totals.flagged ? <> · <span className="cap-flagged">{pl(t.totals.flagged, 'person', 'people')} flagged</span></> : null}{t.totals.not_counted ? ` · ${t.totals.not_counted} not counted` : ''}{t.ended ? s.closed === null ? ' · Ended' : ' · Closed' : ''}</p>
        {s.goal ? <p className="cap-goal" id="cap-goal"><Ico n="flag" /><span>{`Goal: ${s.goal}`}</span></p> : null}
      </div>
      {edit && !t.ended ? <Tip tip={rate == null ? 'No completed SP in recent sprints to suggest from' : 'Suggest planned SP from recent velocity, each person\'s days and capacity'} wrap={rate == null}>
        <button className="btn sm quiet" id="cap-suggest" disabled={rate == null} aria-pressed={sug} onClick={() => setSug(!sug)}><Ico n="info" />Suggest</button>
      </Tip> : null}
      {edit ? <Tip tip={first ? 'No sprint before this one to copy from' : 'Copy planned SP from the previous sprint'} wrap={first}>
        <button className="btn sm quiet" id="cap-copy" disabled={first} aria-label="Copy last sprint's plan: planned SP from the previous sprint" onClick={() => void copyLast(s)}><Ico n="copy" />Copy last sprint</button>
      </Tip> : null}
    </div>
    {sug && rate != null ? <div className="cap-sug" id="cap-sug" role="status">
      <span>Suggested from {Math.round(rate * 100) / 100} SP per available day over recent sprints, times each person's days and capacity. Hover a suggestion to see how.</span>
      <span className="grow"></span>
      <button className="btn sm pri" id="cap-sug-all" disabled={!pending.length} onClick={useAll}><Ico n="check" />Accept all</button>
      <button className="btn sm quiet" id="cap-sug-x" onClick={() => setSug(false)}><Ico n="x" />Dismiss</button>
    </div> : null}
    <div className="cap-scroll">
      <table className="cap-t cal-stack" id="cap-table" aria-labelledby="cap-ttl">
        <thead><tr>
          <th scope="col" className="cap-who">Person</th><Tip tip="Story points each person plans to take on this sprint"><th scope="col">Planned SP</th></Tip><Tip tip="1 SP per working day, less days off"><th scope="col">Available SP</th></Tip><Tip tip="PTO and Holiday days in the sprint (1 day = 1 SP)"><th scope="col">Days off</th></Tip><Tip tip="Story points finished in the sprint, feeding velocity"><th scope="col">Completed SP</th></Tip>
        </tr></thead>
        <tbody>{t.rows.map(r => <Row key={r.person_id} s={s} r={r} edit={edit} live={!t.ended} sug={sug ? suggestion(r, rate) : null} />)}</tbody>
        <tfoot><tr>
          <th scope="row" className="cap-who">Team total</th>
          <td id="cap-total" data-l="Planned SP">{t.totals.planned_sp}</td><td id="cap-av-total" data-l="Available SP">{t.totals.available_sp}</td><td></td><td id="cap-done-total" data-l="Completed SP">{t.totals.completed_sp}</td>
        </tr></tfoot>
      </table>
    </div>
  </div>;
}

/** Copy last sprint, saying what it changed, with Undo (#589). */
async function copyLast(s: Sprint) {
  try {
    const { from, n, undo } = await copyForward(s);
    if (n) toast(`Copied ${from}'s planned SP: ${pl(n, 'person', 'people')} changed.`, { label: 'Undo', run: () => void undo().catch(fail) });
    else toast(`Nothing to copy: ${from} has no other planned SP set by hand.`);
  } catch (e) { fail(e as Error) }
}

const fail = (e: Error) => toast(e.message);
const SP_SAY = `Story points are whole or half numbers from 0 to ${MAX_SP}.`;
/** A typed SP's problem (#584): blank, or whole or half numbers from 0 to MAX_SP; the message otherwise. */
export const spWhy = (v: string) => !v.trim() || numIn(v, 0, MAX_SP, 0.5) !== null ? '' : SP_SAY;

/** Take a typed SP for one person (the Capacity tab and the Team tab's plan, #227): blank clears it (planned SP goes
 * back to auto); else whole or half numbers from 0 to MAX_SP, which pins planned SP (#493). */
export function commitSp(s: Sprint, r: CapRow, k: 'planned_sp' | 'completed_sp', v: string) {
  if (spWhy(v)) { toast(SP_SAY); return }
  const n = v.trim() === '' ? null : Number(v);
  if (n !== r[k] || (k === 'planned_sp' && r.planned_auto && n !== null)) setSp(s, r, k, n).catch(fail);
}

/** A flag's Accept and Keep anyway (or Kept · undo) (#106) as buttons, for the Team tab's plan cell. Accept sends a
 * team member's row back to auto (#493), so it keeps following their time off; anyone else's is set to what's
 * available. */
export function FlagActs({ s, r }: { s: Sprint; r: CapRow }) {
  return <span className="cap-acts">
    <button className="btn sm" data-act="accept" aria-label={`Accept, ${r.available_sp} SP for ${r.name}`} onClick={() => accept(s, r)}><Ico n="check" />Accept</button>
    {r.flag === 'open' ? <button className="btn sm quiet" data-act="keep" aria-label={`Keep anyway, ${r.planned_sp} SP for ${r.name}`} onClick={() => keepAnyway(s, r, true).catch(fail)}><Ico n="flag" />Keep anyway</button>
      : <button className="btn sm quiet" data-act="unkeep" aria-label={`Kept · undo, flag ${r.name} again`} onClick={() => keepAnyway(s, r, false).catch(fail)}><Ico n="undo" />Kept · undo</button>}
  </span>;
}

function accept(s: Sprint, r: CapRow) { setSp(s, r, 'planned_sp', r.in_team ? null : r.available_sp).catch(fail) }

/** The Capacity row's one Resolve button for a flag: Accept, Edit and Keep anyway (or Flag again) in its menu, so the
 * row stays as narrow as the others. */
function FlagMenu({ s, r }: { s: Sprint; r: CapRow }) {
  // After the menu closes and hands focus back to its button.
  const editPlan = () => requestAnimationFrame(() => setTimeout(() => document.querySelector<HTMLInputElement>(`#cap-table tr[data-person="${r.person_id}"] input[data-k=planned_sp]`)?.select()));
  return <Menu id={'cap-res-' + r.person_id} label={`Resolve ${r.name}'s flag`}
    trigger={<button className="btn sm quiet cap-res" data-act="resolve" aria-label={`Resolve ${r.name}'s flag`}>Resolve<Ico n="chev-down" /></button>}>
    <Item data-act="accept" onSelect={() => accept(s, r)}><Ico n="check" />{`Accept ${r.available_sp} SP`}</Item>
    <Item data-act="edit" onSelect={editPlan}><Ico n="pencil" />Edit planned SP</Item>
    {r.flag === 'open' ? <Item data-act="keep" onSelect={() => keepAnyway(s, r, true).catch(fail)}><Ico n="flag" />{`Keep ${r.planned_sp} SP anyway`}</Item>
      : <Item data-act="unkeep" onSelect={() => keepAnyway(s, r, false).catch(fail)}><Ico n="undo" />Flag again</Item>}
  </Menu>;
}

/** What a "Not counted" mark says (#556), on the Capacity tab and the Team tab. */
export const NOT_COUNTED_TIP = 'Left out of the team\'s totals, flags count, velocity and suggestions.';

/** Who counts toward the team's totals (#556): the person's default, for every sprint that hasn't ended (ended ones keep
 * what they counted), and this sprint's own say. A sprint's say that matches the default is dropped, so the row follows
 * the default again. */
function CountMenu({ s, r, live }: { s: Sprint; r: CapRow; live: boolean }) {
  const def = r.cap_counted ?? true, next = !r.counted;
  return <RowMenu id={'cap-mo-' + r.person_id} className="cap-mo" label={`Capacity options for ${r.name}`}>
    {live && r.in_team ? <Check id={'cap-cc-' + r.person_id} checked={def} tip="Their default for every sprint that hasn't ended"
      onSelect={() => setCapCounted(r.person_id, r.name, !def).catch(fail)}>Count toward capacity</Check> : null}
    <Check id={'cap-cs-' + r.person_id} checked={r.counted} tip="Only this sprint"
      onSelect={() => setCounted(s, r, live && next === def ? null : next).catch(fail)}>Count in this sprint</Check>
  </RowMenu>;
}

/** "10 working days − 4 days off": where an auto row's planned SP comes from. */
const autoWhy = (r: CapRow) => `${pl(r.days + r.ooo_days, 'working day')} − ${pl(r.ooo_days, 'day')} off`;

/** Planned SP's state (#493): Auto when it follows the days, or (for the PM, on a team member in a sprint that hasn't
 * ended) Reset to auto on a typed one. */
function AutoMark({ s, r, edit, live }: { s: Sprint; r: CapRow; edit: boolean; live: boolean }) {
  if (r.planned_auto) return <Tip tip={`Auto: ${autoWhy(r)}`}><span className="cap-auto" tabIndex={0} aria-label={`Auto: ${autoWhy(r)}`}>Auto</span></Tip>;
  return edit && live && r.in_team && r.planned_sp !== null
    ? <IconButton icon="undo" className="quiet sm" label={`Reset ${r.name}'s planned SP to auto (${autoWhy(r)})`} tip="Reset to auto" data-act="auto" onClick={() => { document.querySelector<HTMLElement>(`#cap-table tr[data-person="${r.person_id}"] input[data-k=planned_sp]`)?.focus(); setSp(s, r, 'planned_sp', null).catch(fail) }} />
    : null;
}

/** Completed SP: a dash while the sprint runs and nothing is entered; focusing or clicking it opens the field. */
function Completed({ s, r }: { s: Sprint; r: CapRow }) {
  const [on, setOn] = useState(false);
  if (!on) return <button className="cap-dash" aria-label={`Completed SP, ${r.name}: not entered yet`} onClick={() => setOn(true)} onFocus={() => setOn(true)}>–</button>;
  // Leaving it still empty turns it back into the dash.
  return <span className="cap-done" onBlur={e => { const el = e.currentTarget; if (!el.contains(e.relatedTarget) && !el.querySelector('input')?.value.trim()) setOn(false) }}>
    <NumberField className="cap-n" autoFocus value="" min={0} max={MAX_SP} step={0.5} aria-label={`Completed SP, ${r.name}`} data-k="completed_sp" check={spWhy} onRefuse={toast} onCommit={v => commitSp(s, r, 'completed_sp', v)} />
  </span>;
}

function Row({ s, r, edit, live, sug }: { s: Sprint; r: CapRow; edit: boolean; live: boolean; sug: { sp: number; why: string } | null }) {
  const field = (k: 'planned_sp' | 'completed_sp', label: string) => !edit ? sp(r[k])
    : k === 'completed_sp' && live && r.completed_sp === null ? <Completed s={s} r={r} />
    : <NumberField className="cap-n" value={r[k] === null ? '' : String(r[k])} min={0} max={MAX_SP} step={0.5} aria-label={`${label}, ${r.name}`} data-k={k} check={spWhy} onRefuse={toast} onCommit={v => commitSp(s, r, k, v)} />;
  const days = `${r.ooo_days} ${r.ooo_days === 1 ? 'day' : 'days'} off`;
  const av = r.flag === '' ? sp(r.available_sp)
    : <div className="cap-flag">
      <Tip tip={`${r.planned_sp} SP planned, ${r.available_sp} available after ${days}`}><span className="cap-flag-t" tabIndex={0}>{r.available_sp} available<span className="cap-flag-d">{days}</span></span></Tip>
      {edit ? <FlagMenu s={s} r={r} /> : r.flag === 'ack' ? <span className="cap-flag-d">Kept by the PM</span> : null}
    </div>;
  const cls = [r.flag && 'cap-' + r.flag, !r.counted && 'cap-nc'].filter(Boolean).join(' ') || undefined;
  return <tr data-person={r.person_id} data-flag={r.flag || undefined} data-counted={r.counted ? undefined : 'no'} className={cls}>
    <th scope="row" className="cap-who"><span className="cap-whoi"><span><span className="cap-nm" data-tip={r.name} data-tipcut>{r.name}</span>{r.in_team ? null : <span className="ooo-you"> (moved team)</span>}
      {r.flag === 'open' ? <Tip tip="Planned SP is more than this person has available after time off"><span className="cap-chip"><Ico n="flag" />Short</span></Tip> : null}
      {r.counted ? null : <Tip tip={NOT_COUNTED_TIP}><span className="chip cap-ncc">Not counted</span></Tip>}</span>
      {edit ? <CountMenu s={s} r={r} live={live} /> : null}</span></th>
    <td data-l="Planned SP"><div className="cap-plan">{field('planned_sp', 'Planned SP')}{sug && sug.sp !== r.planned_sp ? <Tip tip={sug.why}>
      <button className="btn sm quiet cap-use" data-act="use" aria-label={`Use ${sug.sp} SP for ${r.name}: ${sug.why}`} onClick={() => setSp(s, r, 'planned_sp', sug.sp).catch(fail)}><Ico n="check" />Use {sug.sp}</button>
    </Tip> : <AutoMark s={s} r={r} edit={edit} live={live} />}</div></td>
    <td className="cap-av" data-l="Available SP">{av}</td>
    <td className="cap-ooo" data-l="Days off">{r.ooo_days || '–'}</td>
    <td data-l="Completed SP">{field('completed_sp', 'Completed SP')}</td>
  </tr>;
}

/** The day `k` days after `d`. */
const addDays = (d: string, k: number) => isoDay(dayNum(d)! + k);
/** The Monday on or after `d`. */
const monday = (d: string) => { const n = dayNum(d)!; return isoDay(n + (7 - weekday(n)) % 7) };

function SprintForm({ sprint, team, all, pis, ours, last, today, onClose }: { sprint: Sprint | null; team: number; all: readonly Sprint[]; pis: readonly Pi[]; ours: boolean; last: Sprint | undefined; today: string; onClose: () => void }) {
  // A new sprint follows the last one: the next number, from the Monday after it, two weeks long.
  const n = last && /(\d+)\s*$/.exec(last.name), start0 = last ? monday(addDays(last.end, 1)) : monday(today);
  const [name, setName] = useState(sprint?.name ?? (n ? last.name.replace(/\d+\s*$/, String(+n[1]! + 1)) : 'Sprint 1'));
  const [label, setLabel] = useState(sprint?.label ?? '');
  const [goal, setGoal] = useState(sprint?.goal ?? '');
  const [start, setStart] = useState(sprint?.start ?? start0), [end, setEnd] = useState(sprint?.end ?? addDays(start0, 11));
  // nameErr and daysErr: the name's and the dates' refusals, under them (#588).
  const [err, setErr] = useState(''), [nameErr, setNameErr] = useState(''), [daysErr, setDaysErr] = useState(''), [busy, setBusy] = useState(false), ov = overridesOf(holidayYears.use());
  const [first] = useState({ name, label, goal, start, end }), dirty = name !== first.name || label !== first.label || goal !== first.goal || start !== first.start || end !== first.end;
  const wd = start && end && end >= start ? workdays(start, end, holidayDates(start, end, ov)) : null;
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await f(); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  // asking: the sprint's capacity table as just read, while Delete's question is open (#582); it closes once the sprint
  // is gone, and a failure shows in it. Only a sprint in no PI that hasn't started, with no SP entered, no objectives
  // and no task of the open plan in it, goes without a question (#814).
  const [asking, setAsking] = useState<CapTable | null>(null);
  // Plans keep a sprint as a name on each task, so the server can't count them: the page counts the plan it has open,
  // unless that is another team's plan (ours, #849).
  const plan = useStore(s => (ours && s.cur ? s.plan.S : null));
  const ties = (s: Sprint): SprintTies => {
    const pi = pis.find(p => p.id === s.pi_id), rest = all.filter(x => x.pi_id === s.pi_id && x.id !== s.id);
    const left = rest.length ? { start: rest.reduce((m, x) => (x.start < m ? x.start : m), rest[0]!.start), end: rest.reduce((m, x) => (x.end > m ? x.end : m), rest[0]!.end) } : null;
    return { today, pi: pi ? { name: pi.name, left } : null, tasks: plan?.items.filter(i => i.type === 'task' && i.sprint === s.name).length ?? 0, plan: plan?.title ?? '' };
  };
  const del = (s: Sprint) => run(async () => { await deleteSprint(s); setAsking(null); toast(`Sprint "${s.name}" deleted.`) });
  const ask = async (s: Sprint) => {
    setBusy(true); setErr('');
    try { const t = await api<CapTable>('GET', '/api/capacity?sprint=' + s.id); if (sprintGoes(t, ties(t.sprint))) setAsking(t); else await del(t.sprint) }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const save = () => {
    if (!name.trim() || !start || !end) { setErr('Give the sprint a name, a first and a last day.'); return }
    // Tasks keep their sprint by name, so two of one name would be one sprint to them; a sprint is for working in.
    if (all.some(s => s.id !== sprint?.id && sameName(s.name, name))) { setNameErr(`${name.trim()} is already a sprint's name. Give this one its own: tasks keep their sprint by name.`); return }
    if (wd === 0) { setDaysErr('A sprint needs at least one working day; these dates have none.'); return }
    const f = { name: name.trim(), label: label.trim() || null, goal: goal.trim() || null, start, end };
    void run(() => (sprint ? editSprint(sprint, f) : addSprint(team, f)));
  };
  return <DialogShell open onClose={onClose} className="ooo-dlg" id="sp-dlg" labelledBy="sp-h" dismiss="form" dirty={dirty}>
    <h2 id="sp-h">{sprint ? `Change ${sprint.name}` : 'Add sprint'}</h2>
    <form onSubmit={e => { e.preventDefault(); save() }}>
      <div className="ooo-dates">
        <label className="field">Name<input id="sp-name" maxLength={80} value={name} onChange={e => { setName(e.target.value); setNameErr('') }}
          aria-invalid={nameErr ? true : undefined} aria-describedby={nameErr ? 'sp-name-err' : undefined} /><FieldErr id="sp-name-err" msg={nameErr} /></label>
        {/* A label leaves a repeating sprint the cadence's: only a name or date change makes it the PM's. */}
        <label className="field">Label<input id="sp-label" maxLength={60} placeholder="Optional, e.g. Payments" value={label} onChange={e => setLabel(e.target.value)} /></label>
      </div>
      <label className="field">Goal<input id="sp-goal" maxLength={200} placeholder="Optional: what the sprint should achieve, in one sentence" value={goal} onChange={e => setGoal(e.target.value)} /></label>
      <div className="ooo-dates">
        <DateField id="sp-start" label="First day" value={start} clearable={false} aria-invalid={daysErr ? true : undefined} aria-describedby={daysErr ? 'sp-days-err' : undefined} onChange={v => { setStart(v); setDaysErr(''); if (v && end && end < v) setEnd(v) }} />
        <DateField id="sp-end" label="Last day" value={end} min={start || undefined} clearable={false} aria-invalid={daysErr ? true : undefined} aria-describedby={daysErr ? 'sp-days-err' : undefined} onChange={v => { setEnd(v); setDaysErr('') }} />
      </div>
      <p className="hint" id="sp-days" aria-live="polite">{wd !== null ? `${pl(wd, 'working day')}: Monday to Friday, without holidays.` : 'Monday to Friday, without holidays.'} Sprints can't overlap.</p>
      <FieldErr id="sp-days-err" msg={daysErr} />
      {err && !asking ? <p className="ferr" id="sp-err" role="alert">{err}</p> : null}
      <div className="btns">
        {sprint ? <button type="button" className="btn danger" id="sp-del" disabled={busy} onClick={() => void ask(sprint)}><Ico n="trash" />Delete</button> : null}
        <span className="grow"></span>
        <button type="button" className="btn" id="sp-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="sp-save" disabled={busy}>{sprint ? 'Save' : 'Add'}</button>
      </div>
    </form>
    <DialogShell open={!!asking} onClose={() => { setAsking(null); setErr('') }} dismiss="backdrop" labelledBy="sp-del-h" onOpenAutoFocus={focusCancel} id="sp-del-dlg" className="sm">
      {asking ? <><h2 id="sp-del-h">{`Delete ${asking.sprint.name}?`}</h2>
        <p>{sprintGoes(asking, ties(asking.sprint))}</p>
        {err ? <p className="ferr" id="sp-del-err" role="alert">{err}</p> : null}
        <div className="btns"><button className="btn danger" type="button" id="sp-del-ok" disabled={busy} onClick={() => void del(asking.sprint)}><Ico n="trash" />Delete sprint</button>
          <button className="btn" type="button" onClick={() => { setAsking(null); setErr('') }}>Cancel</button></div></> : null}
    </DialogShell>
  </DialogShell>;
}

/** What the page knows around a sprint, for Delete's question (#814): today; its PI's name and the first and last day
 * of the sprints that stay in it (left null: none stays; pi null: a PI the page hasn't loaded); and how many tasks of
 * the open plan, by its title, are planned into the sprint (0 with no plan open). */
interface SprintTies { today: string; pi: { name: string; left: { start: string; end: string } | null } | null; tasks: number; plan: string }

/** "It leaves PI 1, which then ends Jan 1 instead of Jan 15.": a PI's days span its sprints, so losing its first or last
 * one moves them. */
function leavesPi(s: Sprint, pi: NonNullable<SprintTies['pi']>) {
  const l = pi.left;
  if (!l) return `It leaves ${pi.name}, which then has no sprints and no dates.`;
  const moved = [s.start < l.start && `starts ${monDay(l.start)} instead of ${monDay(s.start)}`, s.end > l.end && `ends ${monDay(l.end)} instead of ${monDay(s.end)}`].filter(x => typeof x === 'string');
  return `It leaves ${pi.name}, which ${moved.length ? `then ${moved.join(' and ')}` : `keeps its dates, ${dayRange(l.start, l.end)}`}.`;
}

/** What deleting a sprint does (#582, #814): it deletes the planned SP someone entered, the completed SP, from which an
 * ended sprint's velocity is worked out, and its objectives; the suggested planned SP the page counts (they follow the
 * working days and aren't stored) go too; it leaves its PI, whose dates may move; and the open plan's tasks planned into
 * it keep its name. '' for a sprint that hasn't started, is in no PI and holds none of this bar suggested SP (every
 * sprint of a team with people shows those), so it goes without a question. */
function sprintGoes(t: CapTable, x: SprintTies) {
  const s = t.sprint, sum = (k: 'planned_sp' | 'completed_sp') => t.rows.reduce((a, r) => a + (k === 'planned_sp' && r.planned_auto ? 0 : r[k] ?? 0), 0);
  const typed = t.rows.some(r => !r.planned_auto && r.planned_sp !== null), done = t.rows.some(r => r.completed_sp !== null), n = s.objectives;
  if (!typed && !done && !n && s.pi_id === null && s.state === 'planned' && !x.tasks) return '';
  const gone = [typed && `${sum('planned_sp')} planned SP`, done && `${sum('completed_sp')} completed SP`, n && pl(n, 'objective')].filter(x => typeof x === 'string');
  const one = gone.length === 1 && !typed && !done && n === 1, many = x.tasks !== 1, auto = t.rows.reduce((a, r) => a + (r.planned_auto && r.counted ? r.planned_sp ?? 0 : 0), 0);
  const say = [gone.length ? `Its ${gone.length > 1 ? `${gone.slice(0, -1).join(', ')} and ${gone.at(-1)}` : gone[0]} ${one ? 'is' : 'are'} deleted with it.` : '',
    auto ? `${typed ? 'The other' : 'Its'} ${auto} planned SP, suggested from its working days, go with it.` : '',
    t.ended && done ? 'The team\'s velocity is worked out from completed SP, so it changes.' : '',
    s.pi_id === null ? '' : x.pi ? leavesPi(s, x.pi) : 'It leaves its PI.',
    x.tasks ? `${pl(x.tasks, 'task')} in ${x.plan} ${many ? 'are' : 'is'} planned into it; ${many ? 'they keep' : 'it keeps'} the sprint's name.` : ''].filter(Boolean);
  // Started with nothing to name (nobody on the team, say): the question still has to say why it asks.
  return [...(say.length ? say : [t.ended ? 'This sprint has ended.' : 'This sprint has started.']), 'This can\'t be undone.'].join(' ');
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Repeat sprints' first number: the server's range (#584). */
const MAX_FIRST_N = 99999, FIRST_N_SAY = `The first number is a whole number from 0 to ${MAX_FIRST_N}.`;
/** "Repeats every 2 weeks on Mondays, named Sprint {n}; 3 made ahead." */
const cadenceLabel = (c: SprintCadence) =>
  `Repeats every ${c.weeks === 1 ? 'week' : `${c.weeks} weeks`} on ${DAYS[weekday(dayNum(c.first)!)]}s, named ${c.pattern}; ${c.ahead} made ahead. Edited or deleted sprints stay as you left them.`;

/** Repeating sprints (#203): length, start day, first sprint and name pattern. The server makes the sprints; a change
 * only replaces the repeating sprints that haven't started. */
function CadenceForm({ cadence, team, all, last, today, onClose }: { cadence: SprintCadence | null; team: number; all: readonly Sprint[]; last: Sprint | undefined; today: string; onClose: () => void }) {
  // A new cadence carries on from the last sprint: its numbering, from the Monday after it.
  const n = last && /(\d+)\s*$/.exec(last.name);
  const init = cadence ? { weeks: cadence.weeks, first: cadence.first, pattern: cadence.pattern, first_n: cadence.first_n, ahead: cadence.ahead }
    : { weeks: 2, first: last ? monday(addDays(last.end, 1)) : monday(today), pattern: n ? last.name.replace(/\d+\s*$/, '{n}') : 'Sprint {n}', first_n: n ? +n[1]! + 1 : 1, ahead: 3 };
  const [f, setF] = useState(init), [num, setNum] = useState(String(init.first_n));
  const [err, setErr] = useState(''), [numErr, setNumErr] = useState(''), [busy, setBusy] = useState(false);
  const dirty = (Object.keys(init) as (keyof typeof init)[]).some(k => f[k] !== init[k]) || num !== String(init.first_n);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const wd = f.first ? weekday(dayNum(f.first)!) : 0;
  const firstN = numIn(num, 0, MAX_FIRST_N), valid = f.first && f.pattern.includes('{n}') && firstN !== null;
  const next = valid ? slotsFor({ ...f, first_n: firstN }, today).slice(0, 3) : [];
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await fn(); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const save = () => {
    if (!f.first) { setErr('Pick the first sprint\'s first day.'); return }
    if (!f.pattern.includes('{n}')) { setErr('Put {n} in the name where the sprint number goes, like Sprint {n}.'); return }
    if (firstN === null) { setNumErr(FIRST_N_SAY); return }
    // The sprints it makes may not take a name another sprint keeps (#588); the repeating ones that haven't started are
    // the ones it replaces, and one already on a slot's days is that slot.
    const kept = all.filter(s => !(s.repeats && s.state === 'planned'));
    const clash = slotsFor({ ...f, first_n: firstN }, today).filter(x => kept.some(s => sameName(s.name, x.name) && !(s.start === x.start && s.end === x.end))).map(x => x.name);
    if (clash.length) { setNumErr(`${clash.join(', ')} ${clash.length === 1 ? 'is' : 'are'} already a sprint's name: start the numbers after ${clash.length === 1 ? 'it' : 'them'}.`); return }
    void run(() => setCadence(team, { ...f, pattern: f.pattern.trim(), first_n: firstN }, cadence));
  };
  return <DialogShell open onClose={onClose} className="ooo-dlg" id="cad-dlg" labelledBy="cad-h" dismiss="form" dirty={dirty}>
    <h2 id="cad-h">Repeat sprints</h2>
    <form onSubmit={e => { e.preventDefault(); save() }}>
      <div className="ooo-dates">
        <label className="field">Length<Select id="cad-weeks" value={String(f.weeks)} onChange={v => set({ weeks: +v })}
          options={CADENCE_WEEKS.map(w => ({ v: String(w), l: w === 1 ? '1 week' : `${w} weeks` }))} /></label>
        <label className="field">Starts on<Select id="cad-day" value={String(wd)} onChange={v => { const d = dayNum(f.first || today)!; set({ first: isoDay(d + ((+v - weekday(d) + 7) % 7)) }) }}
          options={DAYS.map((l, i) => ({ v: String(i), l }))} /></label>
      </div>
      <div className="ooo-dates">
        <DateField id="cad-first" label="First sprint starts" value={f.first} clearable={false} onChange={v => set({ first: v })} />
        <label className="field">Keep ahead<Select id="cad-ahead" value={String(f.ahead)} onChange={v => set({ ahead: +v })}
          options={Array.from({ length: MAX_AHEAD }, (_, i) => ({ v: String(i + 1), l: pl(i + 1, 'sprint') }))} /></label>
      </div>
      <div className="ooo-dates">
        <label className="field">Name<input id="cad-pattern" maxLength={80} value={f.pattern} onChange={e => set({ pattern: e.target.value })} /></label>
        <label className="field">First number<NumberField id="cad-n" value={num} min={0} max={MAX_FIRST_N} check={v => numIn(v, 0, MAX_FIRST_N) === null ? FIRST_N_SAY : ''} err={numErr}
          onInput={v => { setNum(v); setNumErr('') }} /></label>
      </div>
      <p className="hint" id="cad-next" aria-live="polite">{next.length ? `Next: ${next.map(x => `${x.name} (${dayRange(x.start, x.end)})`).join(', ')}.` : 'Put {n} in the name where the number goes.'} New sprints copy the planned SP of the one before.{cadence ? ' A change only replaces repeating sprints that haven\'t started; ones you edited stay.' : null}</p>
      {err ? <p className="ferr" id="cad-err" role="alert">{err}</p> : null}
      <div className="btns">
        {cadence ? <button type="button" className="btn danger" id="cad-stop" disabled={busy} onClick={() => void run(() => stopCadence(cadence))}><Ico n="x" />Stop repeating</button> : null}
        <span className="grow"></span>
        <button type="button" className="btn" id="cad-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="cad-save" disabled={busy}>Save</button>
      </div>
    </form>
  </DialogShell>;
}
