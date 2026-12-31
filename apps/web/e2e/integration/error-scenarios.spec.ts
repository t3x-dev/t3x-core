import { cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';
import { isExpectedConsoleError } from '../fixtures/test-data-factory';

/**
 * Error Scenarios E2E Tests
 *
 * Tests error handling and recovery across the application:
 * - Invalid routes show appropriate error pages
 * - Malformed data handling
 * - Network error display
 */

test.describe('Error Scenarios', () => {
  // ES-01: Invalid project ID shows error page
  test('ES-01: Invalid project shows error', async ({ page }) => {
    await page.goto('/project/proj_invalid_nonexistent');

    await expect(
      page.getByText('Project not found', { exact: true })
    ).toBeVisible({ timeout: 15000 });
  });

  // ES-02: Invalid conversation ID shows error
  test('ES-02: Invalid conversation shows error', async ({ page, request }) => {
    const { projectId } = await createTestProject(request, `Missing-source-${Date.now()}`);
    try {
      await page.goto(`/project/${projectId}/sources/conversations/conv_invalid`);
      await expect(page.getByText('This conversation is no longer available.')).toBeVisible();
    } finally {
      await cleanupProject(request, projectId);
    }
  });

  // ES-03: Retired Leaf routes show not found
  test('ES-03: Retired Leaf shows not found', async ({ page }) => {
    await page.goto('/project/proj_invalid/leaf/leaf_invalid');

    await expect(
      page.getByRole('heading', { name: '404', exact: true })
    ).toBeVisible({ timeout: 15000 });
  });

  // ES-04: Invalid merge ID shows error
  test('ES-04: Invalid merge shows error', async ({ page }) => {
    await page.goto('/project/proj_invalid/merge/invalid_merge_id');

    const errorMsg = page
      .locator('text=/not found|error|failed/i')
      .or(page.locator('text=Project not found'));
    await expect(errorMsg.first()).toBeVisible({ timeout: 15000 });
  });

  // ES-05: 404 route shows fallback
  test('ES-05: Unknown route shows 404', async ({ page }) => {
    await page.goto('/this-route-does-not-exist');

    // Next.js should show 404 page
    const notFound = page
      .locator('text=404')
      .or(page.locator('text=This page could not be found'))
      .or(page.locator('text=Not Found'));
    await expect(notFound.first()).toBeVisible({ timeout: 15000 });
  });

  // ES-06: Application recovers from navigation after error
  test('ES-06: Recovery after error', async ({ page }) => {
    // First visit an error page
    await page.goto('/project/proj_nonexistent_recovery');

    await expect(
      page.getByText('Project not found', { exact: true })
    ).toBeVisible({ timeout: 15000 });

    // Navigate to home — should work normally
    await page.goto('/');
    const navigation = page.getByRole('navigation', { name: 'Namespace navigation' });
    await expect(navigation).toBeVisible({ timeout: 15000 });
  });

  // ES-07: Pages don't crash with console errors
  test('ES-07: Key pages render without crashes', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    // Visit multiple key routes
    const routes = ['/', '/explore'];

    for (const route of routes) {
      errors.length = 0;
      await page.goto(route);
      // Wait for page to render by checking for any main content
      await page
        .locator('nav, [role="navigation"], h1, h2')
        .first()
        .waitFor({ state: 'visible', timeout: 15000 });

      const unexpectedErrors = errors.filter((e) => !isExpectedConsoleError(e));
      expect(
        unexpectedErrors,
        `Unexpected console errors on ${route}: ${unexpectedErrors.join(', ')}`
      ).toHaveLength(0);
    }
  });

  // ES-08: Retired commit-detail URLs stay unavailable even when addressed directly.
  test('ES-08: Retired commit details return 404', async ({ page }) => {
    const retiredPaths = [
      '/project/proj_retired/commit',
      '/project/proj_retired/commit/sha256%3Adeadbeef',
      '/project/proj_retired/commit/sha256%3Adeadbeef/extra',
    ];

    for (const path of retiredPaths) {
      const response = await page.goto(path, { waitUntil: 'domcontentloaded' });

      expect(response?.status(), path).toBe(404);
      await expect(page.getByText('V4 Architecture', { exact: true })).toHaveCount(0);
      await expect(page.getByText('Create Leaf from This Commit', { exact: true })).toHaveCount(0);
      await expect(page.getByText('Commit Audit', { exact: true })).toHaveCount(0);
    }
  });
});
