import { expect, it } from 'vitest';
import { editsByChange } from '@/domain/workspaces/changeEdits';

it('finds the newest edit that wrote a field, a part of it or the object that holds it', () => {
  const list = 'trees/[key=prd]/children';
  const edits = [
    { id: 'object', paths: [`${list}/[key="undo"]`] },
    { id: 'field', paths: [`${list}/[key=undo]/slots/title`] },
    { id: 'part', paths: [`${list}/[key=undo]/slots/steps/[1]`] },
    { id: 'similar', paths: [`${list}/[key=undone]/slots/title`] },
    { id: 'old server' },
  ];
  const found = editsByChange(
    [
      `${list}/[key=undo]/slots/title`,
      `${list}/[key=undo]/slots/priority`,
      `${list}/[key=undo]/slots/steps`,
      `${list}/[key=other]/slots/title`,
    ],
    edits
  );
  expect([...found.values()].map((edit) => edit.id)).toEqual(['field', 'object', 'part']);
});
