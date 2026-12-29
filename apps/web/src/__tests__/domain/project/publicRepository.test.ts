import { expect, it } from 'vitest';
import { projectCover } from '@/domain/project/projectCover';
import { publicRepositoryRoute } from '@/domain/project/publicRepository';

it('reads the three parts of a project that everyone may open', () => {
  expect(publicRepositoryRoute('/dana/kyoto')).toEqual({
    owner: 'dana',
    name: 'kyoto',
    view: 'state',
  });
  expect(publicRepositoryRoute('/dana/my%20trip/schemas')).toMatchObject({
    name: 'my trip',
    view: 'schemas',
  });
  expect(publicRepositoryRoute('/dana/kyoto/history/')).toMatchObject({ view: 'history' });
});

it.each([
  '/dana',
  '/dana/kyoto/settings',
  '/dana/kyoto/branches/draft/schemas',
  '/dana/new',
  '/dana/settings',
  '/settings/profile',
  '/explore/schemas',
  '/dana/%E0%A4%A',
])('does not take %s for a public project', (path) => {
  expect(publicRepositoryRoute(path)).toBeNull();
});

it('leaves a chosen branch or draft to the people with access', () => {
  expect(publicRepositoryRoute('/dana/kyoto', '?branch=draft')).toBeNull();
});

it('draws the same cover for the same project, with one block for each field', () => {
  const cover = projectCover('/dana/kyoto', 21, 640, 400);
  expect(cover.blocks).toHaveLength(21);
  expect(projectCover('/dana/kyoto', 21, 640, 400)).toEqual(cover);
  expect(projectCover('/dana/other', 21, 640, 400)).not.toEqual(cover);
  expect(projectCover('/dana/kyoto', 9000, 640, 400).blocks).toHaveLength(48);
  for (const [index, block] of cover.blocks.entries()) {
    expect(block.color).not.toBe(cover.ground);
    expect(block.color).not.toBe(cover.blocks[index - 1]?.color);
    expect(block.x + block.width).toBeLessThanOrEqual(640);
    expect(block.y + block.height).toBeLessThanOrEqual(400);
  }
});
