// Standup (#386): a team's daily check-ins, shown in the main area instead of the plan (view state `tool`), behind a
// sign-in and while its module is on. Your own check-in on top, then everyone's who has checked in and who hasn't
// yet; a name opens that person's last 30 days, "Team history" the team's. A blocker's `#` links point into the plan
// open when it was written; anyone who sees it can raise it as an issue in a plan they can edit.
import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { dayNum, monDay, weekday } from '../../../shared/dates';
import { BACK_DAYS } from '../../../shared/standup';
import { freezeLinks, hasLinks, type LinkKind } from '../model/textLinks';
import { showDecisions, useDecOn } from '../state/decisions';
import { useStore } from '../state/hooks';
import { go } from '../state/items';
import { deleteCheckIn, MOODS, pickStandup, raiseBlocker, retryStandup, saveCheckIn, showStandup, standupAt, standupDay, standupErr, standupHistory, standupTeams, type Blocker, type Entry, type RaidRef } from '../state/standup';
import { people } from '../state/team';
import { openPlan, setView, store, toast } from '../state/store';
import { showRaid, useRaidOn } from '../state/raid';
import { DialogShell } from '../ui/Dialog';
import { DateField } from '../ui/DateField';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { IconButton, Segmented } from '../ui/controls';
import { Item } from '../ui/menus';
import { Card, CardHead, CardList, CardText, Empty, ErrorRetry, FieldGroup, Meta, RowMenu, Section, SectionHead, Skeleton, Toolbar } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { LinkText, LinkTextArea } from './LinkText';
import { ChatButton, ChatPanel } from './Chat';
import { ToolPage } from './ToolPage';
import { when } from './Retro';

/** The sidebar's Standup button, under Retrospectives'. */
export function StandupButton({ on }: { on: boolean }) {
  return <Tip tip="Your team's daily check-ins" side="right"><button className={'rli rail-cal rail-pk' + (on ? ' on' : '')} id="su-btn" aria-current={on ? 'page' : undefined} onClick={showStandup}>
    <Ico n="coffee" /><span className="rln">Standup</span><span className="rlt"></span>
  </button></Tip>;
}

export function Standup() {
  const d = standupDay.use(), at = standupAt.use(), err = standupErr.use(), p = people.use(), [hist, setHist] = useState<{ person: number | null; name: string } | null>(null), [draft, setDraft] = useState<Draft | null>(null);
  const day = d?.day ?? at.day, isToday = !!d && d.day === d.today;
  const teams = standupTeams(p);
  const shift = (n: number) => { if (!d) return; const t = new Date(d.day + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); const s = t.toISOString().slice(0, 10); pickStandup(at.team, s >= d.today ? null : s) };
  const mine = d?.entries.find(e => e.mine);
  // Too far back to write (the server refuses it), and a weekend: neither has anyone to wait for (#684).
  const old = !!d && dayNum(d.day)! < dayNum(d.today)! - BACK_DAYS, waits = !!d && !old && weekday(dayNum(d.day)!) < 5;
  const mineHere = !!d && (d.team_id ?? null) === (p?.me.team_id ?? null);
  return <ToolPage id="standup" className="su" icon="coffee" title="Standup" narrow end={<ChatButton module="standup" room={isToday ? `standup:${d.team_id ?? 'none'}` : null} />}>
      <Toolbar>
        {teams.length > 1 ? <Select id="su-team" aria-label="Team" value={at.team || String(p?.me.team_id ?? 'none')} onChange={v => pickStandup(v === String(p?.me.team_id ?? 'none') ? '' : v, at.day)} options={teams} />
          : <b className="su-team" id="su-team-name">{teams[0]?.l ?? ''}</b>}
        <button className="btn sm" id="su-prev" aria-label="Day before" onClick={() => shift(-1)}><Ico n="chev-left" /></button>
        <DateField id="su-day" aria-label="Day" value={day ?? ''} max={d?.today} clearable={false} onChange={v => { if (v) pickStandup(at.team, d && v >= d.today ? null : v) }} />
        <button className="btn sm" id="su-next" aria-label="Day after" disabled={isToday} onClick={() => shift(1)}><Ico n="chev-right" /></button>
        {isToday ? null : <button className="btn sm" id="su-today" onClick={() => pickStandup(at.team, null)}>Today</button>}
        <span className="grow"></span>
        <button className="btn sm" id="su-team-hist" onClick={() => setHist({ person: null, name: d?.team ?? 'No team' })}><Ico n="history" />Team history</button>
      </Toolbar>
      {!d ? (err ? <ErrorRetry id="su-err" retryId="su-retry" onRetry={retryStandup}>{`Couldn't load the standup: ${err}`}</ErrorRetry> : <Skeleton label="Loading the day's check-ins" />) : <>
        {mineHere ? <MyCheckIn key={d.day} day={d.day} entry={mine ?? null} old={old} draft={draft} setDraft={setDraft} /> : null}
        {waits && d.waiting.length ? <Meta id="su-waiting" icon="clock">{`Not checked in yet: ${d.waiting.map(w => w.name).join(', ')}`}</Meta> : null}
        {d.entries.length ? <CardList id="su-entries">{d.entries.map(e => <li key={e.id}><EntryCard e={e} onName={() => setHist({ person: e.person_id, name: e.name })} /></li>)}</CardList>
          : <Empty id="su-none" icon="users">No check-ins for this day yet.</Empty>}
      </>}
    <ChatPanel />
    <History who={hist} onClose={() => setHist(null)} />
  </ToolPage>;
}

interface BlockerDraft { id?: string; key: string; text: string; plan: string | null; links: Record<string, string> }
/** What is typed for a day, kept by the page: the day's list goes when you change teams, your words don't (#985). Once
 * `saved` it shows only until the check-in it became arrives, which `updated` (the check-in's before) tells. */
interface Draft { day: string; updated?: number; saved: boolean; y: string; t: string; mood: string; bl: BlockerDraft[] }
let keyN = 0;
const draftOf = (b: Blocker): BlockerDraft => ({ id: b.id, key: b.id, text: b.text, plan: b.plan, links: b.links });

/** Your check-in for the day: yesterday, today, blockers (`#` links items of the open plan) and a mood. */
function MyCheckIn({ day, entry, old, draft, setDraft }: { day: string; entry: Entry | null; old: boolean; draft: Draft | null; setDraft: Dispatch<SetStateAction<Draft | null>> }) {
  const S = useStore(s => s.plan.S), C = useStore(s => s.plan.C), cur = useStore(s => s.cur);
  const updated = entry?.updated, now: Draft = draft?.day === day && !(draft.saved && draft.updated !== updated) ? draft
    : { day, saved: false, y: entry?.yesterday ?? '', t: entry?.today ?? '', mood: String(entry?.mood ?? 0), bl: entry?.blockers.map(draftOf) ?? [] };
  const { y, t, mood, bl } = now, set = (p: Partial<Draft>) => setDraft({ ...now, saved: false, ...p }), [busy, setBusy] = useState(false), [del, setDel] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    // Links freeze with the plan they point into now; a blocker left as it was keeps the plan it had.
    const blockers = bl.filter(b => b.text.trim()).map(b => {
      const same = entry?.blockers.find(o => o.id === b.id && o.text === b.text);
      if (same) return { id: same.id, text: same.text, plan: same.plan, links: same.links };
      const linked = hasLinks(b.text) && cur ? { plan: cur.id, links: freezeLinks(b.text, S, C) } : { plan: null, links: {} };
      return { ...(b.id ? { id: b.id } : {}), text: b.text, ...linked };
    });
    void saveCheckIn(day, { yesterday: y, today: t, mood: Number(mood) || null, blockers }).then(ok => {
      setBusy(false); if (!ok) return;
      toast('Check-in saved.');
      // Typed on since: that stays, still to be saved.
      setDraft(d => d === now ? { ...now, updated, saved: true } : d);
    });
  };
  return <Card as="form" id="su-mine" onSubmit={submit} aria-labelledby="su-mine-h">
    <SectionHead headingId="su-mine-h" title={`${entry ? 'Your check-in' : 'Check in'} · ${monDay(day)}`} />
    {old ? <p className="hint" id="su-old">{`Check-ins can be written or deleted up to ${BACK_DAYS} days back.`}</p> : <>
    <label className="field">Yesterday<textarea id="su-y" rows={2} maxLength={2000} value={y} onChange={e => set({ y: e.target.value })} /></label>
    <label className="field">Today<textarea id="su-t" rows={2} maxLength={2000} value={t} onChange={e => set({ t: e.target.value })} /></label>
    <FieldGroup label="Blockers" hint={cur ? ` · # links items of ${cur.name}` : undefined}>
      {bl.map((b, i) => <div className="su-brow" key={b.key}>
        <LinkTextArea id={`su-b-${i}`} aria-label={`Blocker ${i + 1}`} rows={1} maxLength={500} value={b.text} onType={v => set({ bl: bl.map(x => x.key === b.key ? { ...x, text: v } : x) })} />
        <IconButton icon="x" className="sm quiet" label={`Remove blocker ${i + 1}`} onClick={() => set({ bl: bl.filter(x => x.key !== b.key) })} />
      </div>)}
      {bl.length < 10 ? <button type="button" className="btn sm su-addb" id="su-add-b" onClick={() => set({ bl: [...bl, { key: 'n' + ++keyN, text: '', plan: null, links: {} }] })}><Ico n="plus" />Add a blocker</button> : null}
    </FieldGroup>
    <FieldGroup label="Mood" labelId="su-mood-l">{l => <Segmented aria-labelledby={l} id="su-mood" attr="data-mood" value={mood} onPick={v => set({ mood: v })}
      choices={[{ v: '0', label: 'Skip' }, ...MOODS.map((l, i) => ({ v: String(i + 1), label: l }))]} />}</FieldGroup></>}
    {old ? null : <div className="btns">
      <button className="btn pri" id="su-save" type="submit" disabled={busy}><Ico n="check" />{entry ? 'Save' : 'Check in'}</button>
      {entry ? <><span className="grow"></span><RowMenu id="su-mine-menu" label="Check-in actions" triggerId="su-more">
        <Item id="su-del" className="danger" onSelect={() => setDel(true)}><Ico n="trash" />Delete check-in…</Item>
      </RowMenu></> : null}
    </div>}
    <DialogShell open={del} onClose={() => setDel(false)} dismiss="backdrop" labelledBy="su-del-h" className="sm">
      <h2 id="su-del-h">Delete your check-in?</h2>
      <p>Your yesterday, today, blockers and mood for this day go for good.</p>
      <div className="btns"><button type="button" className="btn danger" id="su-del-ok" disabled={busy} onClick={() => { setBusy(true); void deleteCheckIn(day).then(ok => { setBusy(false); if (ok) { setDel(false); setDraft(null) } }) }}><Ico n="trash" />Delete check-in</button>
        <button type="button" className="btn" onClick={() => setDel(false)}>Cancel</button></div>
    </DialogShell>
  </Card>;
}

/** Opens what a blocker names, in its plan: an item, a decision or a Risks & issues entry. */
async function openIn(plan: string, kind: LinkKind, id: string) {
  if (store.get().cur?.id !== plan && !await openPlan(plan)) return;
  const S = store.get().plan.S;
  if (!(kind === 'item' ? S.items : kind === 'dec' ? S.decisions ?? [] : S.raid ?? []).some(x => x.id === id)) { toast('That is no longer in the plan.'); return }
  setView({ tool: null });
  if (kind === 'item') go(id); else if (kind === 'dec') showDecisions(id); else showRaid(id);
}
/** The issue a blocker became, opening it when you can view its plan. */
function Raised({ r }: { r: RaidRef }) {
  const { plan, plan_name } = r, on = useRaidOn();
  return on && plan && plan_name ? <button type="button" className="chip lt-chip" data-raised={r.id} onClick={() => void openIn(plan, 'raid', r.id)}>{`Issue in ${plan_name}`}</button>
    : <span className="chip" data-raised={r.id}>{plan_name ? `Issue in ${plan_name}` : 'Raised as an issue'}</span>;
}

function EntryCard({ e, onName }: { e: Entry; onName?: () => void }) {
  const [raise, setRaise] = useState<Blocker | null>(null), raidOn = useRaidOn(), decOn = useDecOn();
  // A log that is turned off has nowhere to open a link of its kind.
  const opener = (plan: string | null) => (k: LinkKind) => plan && (k === 'item' || (k === 'dec' ? decOn : raidOn)) ? (id: string) => void openIn(plan, k, id) : undefined;
  return <Card data-entry={e.id}>
    <CardHead>
      {onName ? <button className="card-t" data-person={e.person_id} onClick={onName}>{e.name}</button> : <span className="card-t">{e.name}</span>}
      {e.mood ? <span className="chip su-mood" data-mood={e.mood}>{MOODS[e.mood - 1]}</span> : null}
    </CardHead>
    {e.yesterday ? <CardText label="Yesterday">{e.yesterday}</CardText> : null}
    {e.today ? <CardText label="Today">{e.today}</CardText> : null}
    {e.blockers.length ? <ul className="su-blockers">{e.blockers.map(b => <li key={b.id} data-blocker={b.id}>
      <Ico n="alert" /><span className="grow"><LinkText text={b.text} frozen={b.links} open={opener(b.plan)} /></span>
      {b.raid && !b.raid.gone ? <Raised r={b.raid} />
        : raidOn ? <RowMenu id={`su-bm-${b.id}`} label={`Actions for ${e.name}'s blocker`} data-blocker-more={b.id}>
          <Item data-raise={b.id} onSelect={() => setRaise(b)}><Ico n="flag" />Raise as issue…</Item>
        </RowMenu> : null}
    </li>)}</ul> : null}
    <RaiseDialog entry={e.id} blocker={raise} onClose={() => setRaise(null)} />
  </Card>;
}

/** Pick a plan you can edit to add the blocker to as an issue. Keyed on the blocker, so each opens fresh. */
function RaiseDialog({ entry, blocker, onClose }: { entry: string; blocker: Blocker | null; onClose: () => void }) {
  return <DialogShell open={!!blocker} onClose={onClose} dismiss="backdrop" labelledBy="su-raise-h" id="su-raise">
    {blocker ? <RaiseForm key={blocker.id} entry={entry} blocker={blocker} onClose={onClose} /> : null}
  </DialogShell>;
}
function RaiseForm({ entry, blocker, onClose }: { entry: string; blocker: Blocker; onClose: () => void }) {
  const plans = useStore(s => s.plans).filter(p => p.my_access !== 'view'), cur = useStore(s => s.cur?.id);
  const first = blocker.plan && plans.some(p => p.id === blocker.plan) ? blocker.plan : cur && plans.some(p => p.id === cur) ? cur : plans[0]?.id ?? '';
  const [plan, setPlan] = useState(first), [busy, setBusy] = useState(false), pick = plans.some(p => p.id === plan) ? plan : first;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !pick) return;
    setBusy(true);
    void raiseBlocker(entry, blocker.id, pick, plans.find(p => p.id === pick)?.name ?? 'the plan').then(ok => { setBusy(false); if (ok) onClose() });
  };
  return <form onSubmit={submit}>
    <h2 id="su-raise-h">Raise as an issue</h2>
    <p><LinkText text={blocker.text} frozen={blocker.links} /></p>
    <label className="field">Plan
      {plans.length ? <Select id="su-raise-plan" value={pick} options={plans.map(p => ({ v: p.id, l: p.name }))} onChange={setPlan} />
        : <span className="hint">There's no plan you can edit.</span>}
    </label>
    <div className="btns">
      <button className="btn pri" id="su-raise-ok" type="submit" disabled={busy || !pick}><Ico n="flag" />Add issue</button>
      <button className="btn" type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}

/** A person's or the team's last 30 days, newest first. */
function History({ who, onClose }: { who: { person: number | null; name: string } | null; onClose: () => void }) {
  return <DialogShell open={!!who} onClose={onClose} dismiss="backdrop" labelledBy="su-hist-h" id="su-hist" className="su-histdlg">
    {who ? <HistoryList key={String(who.person)} who={who} onClose={onClose} /> : null}
  </DialogShell>;
}
function HistoryList({ who, onClose }: { who: { person: number | null; name: string }; onClose: () => void }) {
  // Asked again whenever the day's check-ins change (a raise from here included), so the list stays current.
  const [list, setList] = useState<Entry[] | null>(null), rev = standupDay.use()?.rev;
  useEffect(() => {
    let live = true;
    standupHistory(who.person).then(r => { if (live) setList(r.entries) }, (e: Error) => { if (live) { toast('Couldn\'t load the history: ' + e.message); setList([]) } });
    return () => { live = false };
  }, [who.person, rev]);
  const days = [...new Set((list ?? []).map(e => e.day))];
  return <>
    <h2 id="su-hist-h">{`${who.name}: last 30 days`}</h2>
    {!list ? <Skeleton label="Loading the history" /> : !list.length ? <p className="hint" id="su-hist-none">No check-ins in the last 30 days.</p>
      : <div className="su-hist">{days.map(d => <Section key={d} title={when(Date.parse(d + 'T12:00:00Z') / 1000)}>
        {list.filter(e => e.day === d).map(e => <EntryCard key={e.id} e={e} />)}
      </Section>)}</div>}
    <div className="btns"><button className="btn" type="button" onClick={onClose}>Close</button></div>
  </>;
}
