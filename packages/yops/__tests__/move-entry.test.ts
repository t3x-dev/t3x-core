import { expect, it } from 'vitest';
import { applyYOps, type YOp, type YValue } from '../src/index';
import { moveInDocument } from '../src/move';

const doc: YValue = {
  plan: { title: 'Plan', items: [{ id: 'a', note: 'one' }, 'two'], empty: null },
  notes: { today: 'x' },
};

it.each([
  ['plan/title', 'notes/title'],
  ['plan', 'archive/plan'],
  ['plan/items/0', 'notes/first'],
  ['plan/items/1', 'plan/items/5'],
  ['plan/empty', 'notes/empty'],
  ['plan/title', 'plan/title'],
  ['plan', 'plan/inside'],
  ['plan/title', 'notes/today'],
  ['missing', 'notes/missing'],
  ['', 'notes/root'],
  ['plan/title', ''],
  ['plan//title', 'notes/title'],
  ['plan/title', 'notes/today/deeper'],
  ['plan/items/[id=a]', 'notes/found'],
])('moves %s to %s as the engine does', (from, to) => {
  const before = structuredClone(doc);
  const engine = applyYOps(doc, [{ move: { from, to } } as YOp]);
  expect(moveInDocument(doc, from, to)).toEqual(engine.ok ? engine.doc : null);
  expect(doc).toEqual(before);
});
