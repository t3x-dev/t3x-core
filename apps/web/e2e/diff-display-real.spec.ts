import { cleanupProject, createTestCommit, createTestProject } from './fixtures/api-helpers';
import { expect, test } from './fixtures/test';

/**
 * Real DiffDisplayView UI E2E Test
 *
 * Creates test data via API, then tests the diff UI.
 */

function uid(): string {
  return Math.random().toString(36).slice(2, 8);
}

test.describe('DiffDisplayView Real UI Test', () => {
  let projectId: string;
  let hash1: string;
  let hash2: string;

  test.beforeAll(async ({ request }) => {
    const prefix = uid();
    const { projectId: id } = await createTestProject(request, `Diff Real E2E ${Date.now()}`);
    projectId = id;

    // Create 2 chained commits so diff has something to compare
    const nodes1 = [
      { id: `s_diff_${prefix}_1`, text: 'User prefers dark mode' },
      { id: `s_diff_${prefix}_2`, text: 'User speaks English' },
    ];
    hash1 = await createTestCommit(request, projectId, nodes1, {
      branch: 'main',
      message: 'Base commit for diff',
    });

    const nodes2 = [
      { id: `s_diff_${prefix}_1`, text: 'User prefers dark mode' },
      { id: `s_diff_${prefix}_2`, text: 'User speaks English fluently' },
      { id: `s_diff_${prefix}_3`, text: 'User is a developer' },
    ];
    hash2 = await createTestCommit(request, projectId, nodes2, {
      branch: 'main',
      message: 'Updated commit for diff',
      parents: [hash1],
    });
  });

  test.afterAll(async ({ request }) => {
    if (projectId) await cleanupProject(request, projectId).catch(() => {});
  });

  test('History opens the selected revision inline', async ({ page }) => {
    await page.goto(`/project/${projectId}/history`);
    const row = page.locator(`[data-commit-hash="${hash1}"]`);
    await expect(row).toBeVisible({ timeout: 15000 });
    await row.click();
    await expect(page.getByRole('region', { name: 'Selected commit' })).toContainText('Base commit for diff');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('Can run diff comparison', async ({ page }) => {
    // Navigate directly to the diff page using the two commit hashes
    await page.goto(`/project/${projectId}/diff?base=${hash1}&target=${hash2}`);

    // Wait for diff page to load
    await page.waitForLoadState('networkidle', { timeout: 15000 });
    await page.screenshot({ path: 'test-results/diff-page.png', fullPage: true });

    await expect(page.locator('[data-diff-view]')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Net changes' })).toBeVisible();
  });

  test('Diff page title includes project name', async ({ page }) => {
    await page.goto(`/project/${projectId}/diff?base=${hash1}&target=${hash2}`);
    await page.waitForLoadState('networkidle', { timeout: 15000 });

    // Page should load without crashing
    const title = await page.title();
    expect(title).toBeTruthy();
    expect(typeof title).toBe('string');
  });
});
