import { expect, it } from 'vitest';
import { composeSlotInput } from '@/domain/workspaces/composeObjectEditing';

it('formats strings without interpreting their content as JSON', () => {
  expect(composeSlotInput('true')).toBe('true');
  expect(composeSlotInput('35')).toBe('35');
});
