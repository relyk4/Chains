// The timeline's connection lines (#564), drawn before the bars and markers so those cover them (model/tlLines.ts works
// them out). Each line has a wide clear twin that takes the pointer for its tooltip.
import { memo } from 'react';
import type { TlLine, tlLines } from '../model/tlLines';

const key = (l: TlLine) => `${l.m}>${l.task ?? ''}${l.arrow ? 'a' : ''}${l.d}`;
const Head = ({ id, cls }: { id: string; cls?: string }) => <marker id={id} viewBox="0 0 6 8" refX="6" refY="4" markerWidth="6" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path className={cls} d="M0,0L6,4L0,8Z" /></marker>;

export const TimelineLines = memo(function TimelineLines({ N: { lines, stubs }, W, H }: { N: ReturnType<typeof tlLines>; W: number; H: number }) {
  if (!lines.length) return null;
  return <>
    <svg className="tlls" width={W} height={H}>
      <defs><Head id="tl-ah" /><Head id="tl-ahl" cls="late" /></defs>
      {lines.map(l => <path key={key(l)} className={'tlln' + (l.late ? ' late' : '')} data-m={l.m} data-task={l.task ?? undefined} d={l.d} markerEnd={l.arrow ? `url(#tl-ah${l.late ? 'l' : ''})` : undefined} />)}
      {lines.map(l => <path key={'h' + key(l)} className="tllh" d={l.d} data-tip={l.tip} data-tipat="" role="img" aria-label={l.tip} />)}
    </svg>
    {stubs.map(s => <div key={s.key} className={'gcaps ' + s.side} style={{ left: s.x, top: s.y }}>
      {s.ends.map(e => <button key={e.id} type="button" className="gcap" data-id={e.id} data-tip={e.tip} aria-label={e.tip}>{e.txt}</button>)}
      {s.more.length ? <More tip={s.more.map(e => e.txt).join(', ')} n={s.more.length} /> : null}
    </div>)}
  </>;
});
const More = ({ tip, n }: { tip: string; n: number }) => <span className="gcap more" data-tip={tip} role="img" aria-label={tip}>{`+${n}`}</span>;
