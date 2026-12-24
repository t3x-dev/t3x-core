import { expect, test } from '@playwright/test';
import { API_BASE } from '../fixtures/api-helpers';

/**
 * Cleanup-aftermath smoke — assert core routes render without console errors.
 *
 * Intent:
 * - catches routes that silently 404 (e.g. page.tsx deleted during a refactor)
 * - catches hydration errors + unhandled rejections
 * - complements the static Biome boundary check and the runtime import-boundary test
 *
 * Explicitly excludes /agent-demo — that is a standalone service on :9000,
 * never exposed as a WebUI route (see audit A-4).
 */

const STATIC_ROUTES = ['/', '/deploy'];

/**
 * Console-error allowlist. KEEP TIGHT — only patterns verified safe.
 *
 * - ERR_CONNECTION_REFUSED: /deploy polls the runner service on :8080, which is
 *   an opt-in Docker profile (`--profile runner`). Not running the runner is a
 *   supported local-dev configuration; the page gracefully shows empty state.
 *   We still want to catch mount/hydration errors on /deploy, so we only filter
 *   the network error, not all console.error output.
 */
const BENIGN_CONSOLE_ERRORS = [/ERR_CONNECTION_REFUSED/];

let projectId = '';

test.beforeAll(async ({ request }) => {
  const resp = await request.post(`${API_BASE}/projects`, {
    data: { name: `smoke-${Date.now()}` },
  });
  const body = await resp.json();
  expect(body.success).toBe(true);
  projectId = body.data.project_id as string;
});

for (const route of STATIC_ROUTES) {
  test(`route ${route} renders without console errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    page.on('console', m => {
      if (m.type() !== 'error') return;
      const text = m.text();
      if (BENIGN_CONSOLE_ERRORS.some(rx => rx.test(text))) return;
      errors.push(`console.error: ${text}`);
    });

    const resp = await page.goto(route, { waitUntil: 'domcontentloaded' });
    expect(resp?.status() ?? 200).toBeLessThan(400);
    await page.waitForTimeout(2500);
    await expect(page.locator('body')).toBeVisible();

    expect(errors, `errors on ${route}:\n${errors.join('\n')}`).toEqual([]);
  });
}

test('legacy Chat landing redirects to the repository directory', async ({ page }) => {
  await page.goto('/chat', { waitUntil: 'domcontentloaded' });

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: /^Repositories/ })).toBeVisible();
});

test('retired graph route opens History without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (BENIGN_CONSOLE_ERRORS.some(rx => rx.test(text))) return;
    errors.push(`console.error: ${text}`);
  });

  const resp = await page.goto(`/project/${projectId}?view=canvas`, {
    waitUntil: 'domcontentloaded',
  });
  expect(resp?.status() ?? 200).toBeLessThan(400);
  await expect(page).toHaveURL((url) => url.pathname.endsWith('/history') && !url.searchParams.has('view'));
  await expect(page.getByRole('region', { name: 'Commit list' })).toBeVisible();

  expect(errors, `errors on redirected History:\n${errors.join('\n')}`).toEqual([]);
});

test('legacy Chat graph bookmarks reach the same repository History', async ({ page }) => {
  await page.goto(`/project/${projectId}/history`);
  await expect(page.getByRole('region', { name: 'Commit list' })).toBeVisible();
  const history = page.url();
  await page.goto(`/chat/project/${projectId}/canvas?zoom=2`);
  await expect(page).toHaveURL(history);
  await expect(page.getByRole('region', { name: 'Commit list' })).toBeVisible();
});
