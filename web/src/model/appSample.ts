// The page's New sample plan (#517): the classic sample (core.sample(), frozen by the golden tests) with a roadmap, story
// points on every task, and sprints that match the demo team's (server/demo.ts: two-week sprints, Sprint 9 the one
// running this week, Sprint 10 next, PI 1 over Sprints 7 to 10). Done tasks sit in the sprint they finished in, so the
// burndown, cumulative flow, velocity and sprint report agree; the server dates the plan's history from them.
import { dayNum, isoDay, today, weekday } from '../../../shared/dates';
import { sample } from './core';
import { withRoadmap } from './roadmap';
import type { Plan } from './types';

/** Each task's story points, by name. */
const SP: Record<string, number> = {
  'Define source schema contract': 3, 'Build connector framework': 8, 'Framework developer guide': 2, 'Request schema registry access': 1,
  'Connector for system A': 5, 'Connector for system B': 5, 'Write validation rules': 3, 'Wire validation into pipeline': 5,
  'Reject queue and alerting': 3, 'Retire legacy ingest feed': 2, 'API design review': 3, 'Build read model tables': 8,
  'Query endpoints': 8, 'Load and soak test': 3, 'Role mapping with security office': 2, 'Enforce row-level access': 5,
  'Access audit report': 2, 'Monitoring requirements': 2, 'Pipeline health dashboards': 5, 'On-call runbook': 3,
  'Security scan and remediation': 5, 'Submit package': 2,
};
/** Open work the team took into this sprint, and what it plans for the next. */
const NOW = new Set(['Connector for system A', 'Write validation rules', 'Query endpoints', 'Role mapping with security office', 'Monitoring requirements', 'On-call runbook']);
const NEXT = new Set(['Wire validation into pipeline', 'Reject queue and alerting', 'Build read model tables', 'Pipeline health dashboards']);
/** Done work finished in this sprint, so its burndown moves. */
const DONE_NOW = new Set(['Access audit report']);

export function appSample(): Plan {
  const S = withRoadmap(sample()), t = dayNum(today())!, start9 = t - weekday(t);
  const sprintOf = (d: number) => 9 + Math.floor((d - start9) / 14);
  const put = (it: Plan['items'][number], n: number) => { it.sprint = `Sprint ${n}`; if (n >= 7) it.pi = 'PI 1'; else delete it.pi };
  for (const it of S.items) {
    if (it.type !== 'task') continue;
    it.sp = SP[it.name] ?? 3;
    if (DONE_NOW.has(it.name)) it.doneOn = isoDay(Math.max(start9, t - 1));
    const done = it.status === 'done' ? dayNum(it.doneOn) : null;
    if (done !== null) put(it, sprintOf(done));
    else if (NOW.has(it.name)) put(it, 9);
    else if (NEXT.has(it.name)) put(it, 10);
    else delete it.sprint;
  }
  return S;
}
