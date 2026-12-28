/** Who the page offers Delete for good (#642): the plan's owner, its team's PM and admins. Narrower than the server,
 * which lets anyone who manages the plan: on an open plan that is everybody. Without a sign-in, anyone. */
export function mayDelete(p: { my?: string; owner?: boolean; team?: number | null } | null | undefined, me: { role: string; team_id: number | null } | null | undefined): boolean {
  if (!p?.my) return !!p;
  return p.my === 'manage' && (!!p.owner || me?.role === 'admin' || (me?.role === 'pm' && me.team_id !== null && me.team_id === p.team));
}
