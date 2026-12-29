import { expect, it } from 'vitest';
import { normalizeYOpsPath, toPathKey } from '@/domain/workspaces/yopsPaths';

it('keeps the letters of every language in a path', () => {
  expect(toPathKey('Café menu')).toBe('café_menu');
  expect(toPathKey('旅行计划')).toBe('旅行计划');
  expect(toPathKey('कीमत')).toBe('कीमत');
  expect(toPathKey('dailyBudget')).toBe('daily_budget');
  expect(normalizeYOpsPath('trip/旅行 计划/预算', 'trip')).toBe('trip/旅行_计划/预算');
});
