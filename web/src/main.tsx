import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { boot } from './state/store';
// Loads who is out with the people lists, for the owner-out flags (#200).
import './state/addrRoute';
import './state/ownerOut';
import './state/who';
// Rules first: a status a rule sets is then seen by repeats (a rule marking a repeating task done makes its next copy).
import './state/rules';
import './state/repeat';

// The development build (bun run dev) runs under StrictMode, so impure renders and effects that don't clean up show.
createRoot(document.getElementById('root')!).render(process.env.NODE_ENV === 'production' ? <App /> : <StrictMode><App /></StrictMode>);
void boot();
