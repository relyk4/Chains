// The Details section of an item's page (#754): its kind's fields, the panel's own controls (ItemEditor.tsx), in two
// columns.
import type { ReactNode } from 'react';
import { KIND } from '../model/core';
import { ItemFields } from './CustomFields';
import { extFields, featFields, GateRow, MoveRow, msFields, partsOf, PsF, RelF, taskFields, TimeFields, UnderRow } from './ItemEditor';
import type { PageItem } from './itemSections';
import { LabelsField } from './Labels';
import { KindGlyph } from './rowbits';
import { XrefFacts, XrefPicker } from './Xref';

/** Full width in the grid: a field with its hint, or a row of its own. */
const Wide = ({ children }: { children: ReactNode }) => <div className="itp-w">{children}</div>;

export function Details(d: PageItem) {
  const { S, C, it } = d, p = partsOf(S, C, it);
  const ps = <><PsF it={it} f="pi" id="f-pi" /><PsF it={it} f="sprint" id="f-sprint" /></>;
  const type = <div className="field">Type<span className="itp-ro"><KindGlyph C={C} n={it} />{KIND[it.type]}</span></div>;
  const labels = <LabelsField key={it.id} S={S} it={it} />, key = <>{p.key}<div>{p.url}</div></>;
  let body: ReactNode;
  if (it.type === 'task') {
    const f = taskFields(p);
    body = <>{type}{f.st}{f.feat}{f.rel}<div>{f.prio}{f.prioH}</div>{labels}{ps}{f.sp}{f.team}{key}<div>{f.repeats}{f.repeatH}</div>{f.blocker}
      <Wide><MoveRow C={C} it={it} /></Wide><Wide><TimeFields it={it} />{f.timeH}</Wide></>;
  } else if (it.type === 'ms') {
    const f = msFields(p);
    body = <>{type}{f.st}{f.target}<RelF S={S} it={it} />{ps}{labels}{p.key}<Wide><GateRow C={C} it={it} /></Wide><Wide><UnderRow C={C} it={it} /></Wide></>;
  } else if (it.type === 'ext') {
    const f = extFields(p);
    body = <>{it.xref ? <Wide><XrefFacts it={it} /></Wide> : null}{type}{f.st}{f.team}{f.ref}<RelF S={S} it={it} />{labels}{f.startBy}{f.doneOn}<Wide>{p.url}</Wide><Wide><GateRow C={C} it={it} /></Wide><Wide><UnderRow C={C} it={it} /></Wide>
      <Wide><h4>Another plan</h4><XrefPicker it={it} /></Wide></>;
  } else if (it.type === 'feat') {
    const f = featFields(p);
    body = <>{type}<div>{f.rel}{f.over}</div>{ps}{labels}{f.color}{key}</>;
  } else body = <>{type}<RelF S={S} it={it} />{labels}{key}</>;
  return <div className="itp-grid">{body}<Wide><h4>Custom fields</h4><div className="itp-cf"><ItemFields S={S} it={it} /></div></Wide></div>;
}
