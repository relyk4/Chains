// The Relyk Chains mark, drawn in theme tokens: the rail's brand and the sign-in page.
export function Logo() {
  return <svg className="logo" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="12" style={{ fill: 'var(--logo)' }} /><g style={{ fill: 'var(--on-solid)' }}><rect x="10" y="10" width="7" height="7" rx="1" /><rect x="10" y="31" width="7" height="7" rx="1" /><rect x="29" y="10" width="6" height="28" rx="1" /></g><path d="M13.5 13.5L30 24L13.5 34.5" fill="none" style={{ stroke: 'var(--on-solid)' }} strokeWidth="3.5" /><path d="M32 18.5L37.5 24L32 29.5L26.5 24Z" style={{ fill: 'var(--on-solid)', stroke: 'var(--logo)' }} strokeWidth="2" /></svg>;
}
