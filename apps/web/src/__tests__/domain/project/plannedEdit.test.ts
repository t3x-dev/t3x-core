import { expect, it } from 'vitest';
import { planEdit, plannedEdit } from '@/domain/project/plannedEdit';

it('waits on the page of the old branch until the new one is open', () => {
  planEdit({ projectId: 'p', branch: 'patch-1', from: 'main' });
  expect(plannedEdit('p', 'main')).toBeUndefined();
  expect(plannedEdit('p', 'patch-1')).toMatchObject({ branch: 'patch-1' });
});

it('is forgotten on any other page', () => {
  planEdit({ projectId: 'p', branch: 'patch-1', from: 'main' });
  expect(plannedEdit('p', 'other')).toBeUndefined();
  expect(plannedEdit('p', 'patch-1')).toBeUndefined();
  planEdit({ projectId: 'p', branch: 'patch-1', from: 'main' });
  expect(plannedEdit('q', 'patch-1')).toBeUndefined();
  expect(plannedEdit('p', 'patch-1')).toBeUndefined();
});
