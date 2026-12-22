// Access tokens (#707, #710): your own, and for an admin everyone's. The secret comes only in the reply that made it:
// the server keeps just its hash. Not plan data, so nothing here goes through mutate().
import { api } from './api';
import type { Role } from './team';

/** expires: a YYYY-MM-DD day or null for never; expired: that day has passed (server time zone). */
export interface Token { id: number; name: string; created: number; expires: string | null; last_used: number | null; expired: boolean }
/** One of everyone's tokens, as an admin lists them, with its owner. */
export interface OwnedToken extends Token { person: { id: number; name: string; role: Role | null } }

export const myTokens = () => api<Token[]>('GET', '/api/tokens');
export const allTokens = () => api<OwnedToken[]>('GET', '/api/tokens?all=1');
/** A new token: the reply's `token` is the secret, shown this once. */
export const makeToken = (name: string, expires: string | null) => api<Token & { token: string }>('POST', '/api/tokens', { name, expires });
export const revokeToken = (id: number) => api<{ ok: true }>('DELETE', '/api/tokens/' + id, {});
