// Plan settings, Automation (#414): the plan's rules, one row each: "When a task's [status becomes | gets the label] X,
// [then …]". Each change is one plan edit; the rules themselves run in state/rules.ts.
import { BCOL_NAME } from '../model/board';
import { nid } from '../model/core';
import { MAX_RULES, RULE_ST, RULE_THEN, RULE_WHEN, ruleLock, type Rule, type RuleThen, type RuleWhen } from '../model/rules';
import { LOCKS } from '../../../shared/locks';
import { useStore } from '../state/hooks';
import type { Plan } from '../model/types';
import { mutate } from '../state/store';
import { CheckRow, IconButton } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { CommitInput } from './edparts';

const ST_OPTS = RULE_ST.map(v => ({ v, l: BCOL_NAME[v] }));
const edit = (id: string, f: (r: Rule) => void) => mutate(S => { const r = S.rules?.find(x => x.id === id); if (r) f(r) });
/** A value that fits the new kind: a status for a status, the old text otherwise. */
const fit = (k: string, v: string) => k === 'status' ? ((RULE_ST as readonly string[]).includes(v) ? v : 'done') : (RULE_ST as readonly string[]).includes(v) ? '' : v;

function Value({ id, kind, v, side, off }: { id: string; kind: string; v: string; side: 'wv' | 'tv'; off: boolean }) {
  const lab = `${side === 'wv' ? 'When' : 'Then'} value`;
  if (kind === 'status') return <Select disabled={off} aria-label={lab} data-rv={side} value={v} options={ST_OPTS} onChange={x => edit(id, r => { r[side] = x })} />;
  if (kind === 'unsprint') return <span />;
  // A blank label would make the rule incomplete; norm() drops those, so keep the last one.
  return <CommitInput disabled={off} aria-label={lab} data-rv={side} value={v} maxLength={kind === 'owner' ? 80 : 40} placeholder={kind === 'owner' ? 'Nobody' : 'Label'} autoComplete="off"
    onCommit={(x, el) => { const t = x.trim(); if (!t && kind !== 'owner') { el.value = v; return } edit(id, r => { r[side] = t }) }} />;
}

function Row({ r, off, locks }: { r: Rule; off: boolean; locks: readonly string[] }) {
  const g = ruleLock(r.then), lk = g && locks.includes(g) ? LOCKS.find(l => l[0] === g)![1] : '';
  return <li className="rule-row" data-rule={r.id}>
    <CheckRow cls="fo" disabled={off} checked={!r.off} onChange={on => edit(r.id, x => { if (on) delete x.off; else x.off = true })} inner={<span className="vh">Use this rule</span>} />
    <Select disabled={off} aria-label="When" data-rk="when" value={r.when} options={RULE_WHEN.map(([v, l]) => ({ v, l }))} onChange={v => edit(r.id, x => { x.when = v as RuleWhen; x.wv = fit(v, x.wv) || 'review' })} />
    <Value id={r.id} kind={r.when} v={r.wv} side="wv" off={off} />
    <span />
    <span className="rule-w">then</span>
    <Select disabled={off} aria-label="Then" data-rk="then" value={r.then} options={RULE_THEN.map(([v, l]) => ({ v, l }))} onChange={v => edit(r.id, x => { x.then = v as RuleThen; x.tv = v === 'unsprint' ? '' : fit(v, x.tv) || (v === 'owner' ? '' : 'review') })} />
    <Value id={r.id} kind={r.then} v={r.tv} side="tv" off={off} />
    <IconButton disabled={off} icon="x" className="sm quiet" label="Delete this rule" onClick={() => mutate(S => { S.rules = S.rules?.filter(x => x.id !== r.id); if (!S.rules?.length) delete S.rules })} />
    {lk ? <p className="hint rule-lk" role="note">{`${lk} is locked on this plan: for people who can only edit, this rule's action is skipped.`}</p> : null}
  </li>;
}

export function Rules({ S }: { S: Plan }) {
  const rs = S.rules ?? [], my = useStore(s => s.cur?.my), locks = useStore(s => s.cur?.locks) ?? [];
  // On a restricted plan only its managers change the rules (#421); everyone else sees them.
  const off = !!my && my !== 'manage';
  const add = () => mutate(S => { (S.rules ??= []).push({ id: nid(), when: 'status', wv: 'done', then: 'drop', tv: 'review' }) });
  return <>
    <h3>Automation</h3>
    <p className="hint">Each rule reads "When a task's status becomes Done, then remove the label review". Rules act on a task right after an edit changes it, as part of that edit: one Undo takes both back. A rule's own change never sets off another rule.</p>
    {off ? <p className="hint">Only this plan's managers can change its rules.</p> : null}
    {rs.length ? <ul className="rules">{rs.map(r => <Row key={r.id} r={r} off={off} locks={locks} />)}</ul> : null}
    <div className="btns"><button className="btn" data-act="rule-add" disabled={off || rs.length >= MAX_RULES} onClick={add}><Ico n="plus" />Add a rule</button></div>
  </>;
}
