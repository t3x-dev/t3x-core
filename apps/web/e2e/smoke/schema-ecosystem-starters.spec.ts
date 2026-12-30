import { randomUUID } from 'node:crypto';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { openModules } from '../fixtures/schema-review';
import { expect, test } from '../fixtures/test';

test('original ecosystem starters are discoverable, filterable and importable at an exact version', async ({ page, request }, testInfo) => {
  const { projectId } = await createTestProject(request, `Starter catalog ${randomUUID().slice(0, 8)}`);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.setViewportSize({ width: 1480, height: 960 });
    await page.goto('/explore', { waitUntil: 'networkidle' });
    const start = page.getByRole('region', { name: 'Start here', exact: true });
    for (const title of ['Trip plan', 'Product plan', 'Weekly meeting', 'Agent skill', 'Docker Compose app', 'Kubernetes app']) {
      await start.getByRole('button', { name: title, exact: true }).click();
      const inside = start.getByRole('list', { name: `Inside ${title}`, exact: true });
      await expect(inside.getByRole('link')).toHaveCount(5);
      await expect(inside).not.toContainText('.yaml');
    }
    const choice = page.getByRole('region', { name: 'Editor’s choice', exact: true });
    await choice.getByRole('button', { name: 'What if it rains?' }).click();
    await expect(choice.getByText('Kyoto National Museum in the morning')).toBeVisible();
    const board = page.getByRole('region', { name: /^What/ });
    await board.getByRole('button', { name: 'Strongest', exact: true }).click();
    await board.getByRole('button', { name: 'Kubernetes app', exact: true }).click();
    await expect(board.getByText('It never runs as the all-powerful user')).toBeVisible();
    const like = board.getByRole('button', { name: 'Like Kubernetes app', exact: true });
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await page.screenshot({ path: testInfo.outputPath('starters-discover.png'), animations: 'disabled' });
    await page.goto(`/explore?type=schemas&studioTarget=${projectId}`, { waitUntil: 'networkidle' });
    const search = page.getByRole('searchbox', { name: 'Search everything public', exact: true });
    await search.fill('Care checklist');
    await search.press('Enter');
    await expect(page).toHaveURL(url => url.searchParams.get('q') === 'Care checklist');
    await expect(page.getByRole('link', { name: /^Care checklist / })).toHaveCount(0);
    await search.fill('Trip plan');
    await search.press('Enter');
    await expect(page.getByRole('link', { name: /^Trip plan / })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('starters-search.png'), animations: 'disabled' });
    // Discover no longer lists it, and its own address still works.
    await page.goto(`/explore/schemas/t3x/care-checklist/1.0.0?studioTarget=${projectId}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Care checklist' })).toBeVisible();
    await expect(page.getByText('Apache-2.0').first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Author README' })).toContainText('Rename the routine');
    await expect(page.getByRole('region', { name: 'Definition' })).toContainText('checklist');
    await page.screenshot({ path: testInfo.outputPath('starters-introduction.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'Use Schema', exact: true }).click();
    await page.getByLabel('Destination project', { exact: true }).selectOption(projectId);
    await page.getByRole('button', { name: 'Add to schema', exact: true }).click();
    await expect(page.getByRole('main', { name: 'Schema editor' })).toBeVisible();
    await page.getByRole('button', { name: 'Edit schema', exact: true }).click();
    await expect(await openModules(page)).toContainText('Care checklist');
    const candidates = (await (await request.get(`${API_BASE}/projects/${projectId}/schema-studio/candidates`)).json()).data.items;
    expect(candidates).toHaveLength(1);
    expect(candidates[0].source).toMatchObject({ canonicalName: 't3x/care-checklist', version: '1.0.0' });
    await page.screenshot({ path: testInfo.outputPath('starters-studio.png'), animations: 'disabled' });
    await expect(page.getByRole('button', { name: 'Select source node checklist' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Select source node items' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath('starters-studio-mobile.png'), animations: 'disabled', fullPage: true });
    expect(errors).toEqual([]);
  } finally { await cleanupProject(request, projectId); }
});
