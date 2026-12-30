import { expect, it } from 'vitest';
import { codexCommand } from '@/domain/mcpDelegation';
import { designRequest } from '@/domain/project/pageCheck';

it('names the project by its address, and the branch only when it is not main', () => {
  const start = 'Use T3X to design a page for';
  const end = ', and send it to me for approval.';
  expect(designRequest('/mia/trip', 'Trip')).toBe(`${start} mia/trip${end}`);
  expect(designRequest('/mia/trip', 'Trip', 'spring')).toBe(
    `${start} mia/trip on branch spring${end}`
  );
  expect(designRequest('/project/proj_1', 'Trip')).toBe(`${start} Trip${end}`);
  expect(designRequest(undefined, 'Trip')).toBe(`${start} Trip${end}`);
});

it('never puts an unusual address into a shell command', () => {
  expect(codexCommand('https://t3x.example/mcp')).toContain('--url https://t3x.example/mcp');
  expect(codexCommand('https://t3x.example/mcp;rm')).toBeNull();
  expect(codexCommand('https://a$(id).example/mcp')).toBeNull();
});
