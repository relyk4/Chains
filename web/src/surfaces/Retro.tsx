// Retrospectives (#329): shown in the main area instead of the plan, like Scrum poker (view state `retro`), behind a
// sign-in and while its module is on. Without a board: the lobby of board widgets by team (RetroLobby.tsx, #394). On a
// board: RetroBoard.tsx.
import { retroBoard, retroList, showRetros } from '../state/retro';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { BoardView } from './RetroBoard';
import { Lobby } from './RetroLobby';

export function Retro() {
  const cur = retroBoard.use();
  return <main className="main retro" id="retro">{cur ? <BoardView b={cur.b} at={cur.at} /> : <Lobby />}</main>;
}

/** The sidebar's Retrospectives button, under Scrum poker's, with "N live" while anyone is at a board. */
export function RetroButton({ on }: { on: boolean }) {
  const n = retroList.use()?.live ?? 0, tip = n ? `${n} live ${n === 1 ? 'retro' : 'retros'}` : 'No retros running';
  return <Tip tip={tip} side="right"><button className={'rli rail-cal rail-pk' + (on ? ' on' : '')} id="rt-btn" aria-current={on ? 'page' : undefined} aria-label={`Retrospectives, ${tip}`} onClick={showRetros}>
    <Ico n="note" /><span className="rln">Retrospectives</span><span className="rlt">{n ? <span className="pk-badge" id="rt-live">{`${n} live`}</span> : null}</span>
  </button></Tip>;
}

export const when = (sec: number) => new Date(sec * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
