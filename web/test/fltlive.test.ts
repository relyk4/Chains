// A filter on a release or feature deleted since (#744) neither narrows nor counts.
import { expect, test } from 'bun:test';
import { fltN, liveFlt, recalc } from '../src/model/compute';
import { norm } from '../src/model/core';
import type { Flt, ViewCtx } from '../src/model/types';

test('what is gone from the plan is out of the filter; what is left still narrows', () => {
  const S = norm({ releases: [{ id: 'r', name: 'R' }], items: [{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F', rel: 'r' }, { id: 'g', type: 'feat', parent: 'o', name: 'G' }, { id: 't', type: 'task', parent: 'f', name: 'T' }, { id: 'u', type: 'task', parent: 'g', name: 'U' }] })!;
  const fs = (flt: Flt) => { const v: ViewCtx = { sel: null, selRel: null, focus: null, flt, view: 'backlog', relHide: null, relPage: null }; const s = recalc(S, v).C.fs; return s && ['t', 'u'].filter(x => s.has(x)) };
  const gone: Flt = { hide: [], compact: true, rels: ['x'], feats: ['y'] };
  expect([fltN(liveFlt(S, gone)), fs(gone)]).toEqual([0, null]);
  const half: Flt = { hide: [], compact: true, rels: ['x', 'r'], feats: ['y'] };
  expect([fltN(liveFlt(S, half)), fs(half)]).toEqual([1, ['t']]);
});
