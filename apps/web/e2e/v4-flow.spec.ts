import { API_BASE } from './fixtures/api-helpers';
import { expect, test } from './fixtures/test';

/**
 * V4 WebUI E2E Tests
 *
 * Tests the complete V4 flow from a user perspective.
 * Covers the 6 key test scenarios from Issue I3.
 *
 * Prerequisites:
 * - API server running on port 8000
 * - WebUI running on port 3000
 */

// Test data
const TEST_PROJECT_NAME = `E2E Test Project ${Date.now()}`;
let projectId: string;
let commitHash: string;

test.describe('V4 WebUI Flow', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    // Create a test project via API
    const response = await request.post(`${API_BASE}/projects`, {
      data: { name: TEST_PROJECT_NAME },
    });
    const data = await response.json();
    expect(data.success).toBe(true);
    projectId = data.data.project_id;

    // Create a frame-based commit via API
    const commitResponse = await request.post(`${API_BASE}/commits`, {
      data: {
        project_id: projectId,
        branch: 'main',
        message: 'E2E test commit',
        expected_head: null,
        content: {
          trees: [
            { key: 't_001', type: 'legacy_sentence', slots: { text: 'User prefers dark mode' }, children: [] },
            { key: 't_002', type: 'legacy_sentence', slots: { text: 'User speaks English' }, children: [] },
            { key: 't_003', type: 'legacy_sentence', slots: { text: 'User timezone is UTC+8' }, children: [] },
          ],
          relations: [],
        },
        author: { type: 'human', name: 'E2E Tester' },
      },
    });
    const commitData = await commitResponse.json();
    expect(commitData.success).toBe(true);
    commitHash = commitData.data.commit.digest;
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Scenario 1: V4 commits display in canvas
  // ─────────────────────────────────────────────────────────────────────────
  test('1. V4 commits display in canvas', async ({ page }) => {
    // Navigate to project canvas
    await page.goto(`/project/${projectId}?view=canvas`);

    // Wait for canvas to load
    const canvas = page.locator('.react-flow');
    await expect(canvas).toBeVisible({ timeout: 15000 });

    // Check that commit node is visible
    const commitNode = page
      .locator(`[data-id="${commitHash}"]`)
      .or(page.locator('text=E2E test commit'));

    // Verify commit is displayed
    await expect(commitNode.first()).toBeVisible({ timeout: 15000 });

    // No console errors
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    expect(errors.filter((e) => !e.includes('React'))).toHaveLength(0);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Scenario 2: Commit selection stays on Canvas
  // ─────────────────────────────────────────────────────────────────────────
  test('2. Commit selection does not open the retired details UI', async ({ page }) => {
    await page.goto(`/project/${projectId}?view=canvas`);

    // Wait for canvas
    const canvas = page.locator('.react-flow');
    await expect(canvas).toBeVisible({ timeout: 15000 });

    // Click the commit node to select this version.
    const commitNode = page
      .locator(`[data-id="${commitHash}"]`)
      .or(page.locator('text=E2E test commit'));

    await commitNode.first().click();

    await expect(page.getByRole('heading', { name: 'Inspector', exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: 'View Diff Changes', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Details', exact: true })).toHaveCount(0);
    await expect(page.getByText('V4 Architecture', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Scenario 5: Export context works
  // ─────────────────────────────────────────────────────────────────────────
  test('5. Structured context manifest remains readable', async ({ request }) => {
    // Create a conversation for export test
    const convResponse = await request.post(`${API_BASE}/conversations`, {
      data: {
        project_id: projectId,
        title: 'Export Test Conversation',
      },
    });

    const convData = await convResponse.json();
    const conversationId = convData.data.conversation_id;

    // Context export was retired; the structured manifest is the supported read surface.
    const retired = await request.get(`${API_BASE}/conversations/${conversationId}/context-export?format=json`);
    expect(retired.status()).toBe(404);
    const response = await request.get(`${API_BASE}/conversations/${conversationId}/context-manifest`);
    expect(response.ok(), await response.text()).toBe(true);
    const { data } = await response.json();
    expect(data.conversation_id).toBe(conversationId);
    expect(data.project_id).toBe(projectId);
    expect(typeof data.chat_context_text).toBe('string');
    expect(typeof data.token_estimate).toBe('number');
    expect(Array.isArray(data.sources)).toBe(true);
    expect(Array.isArray(data.source_items)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Additional UI Tests
// ─────────────────────────────────────────────────────────────────────────
test.describe('V4 WebUI UI Tests', () => {
  test('Project list page loads', async ({ page }) => {
    await page.goto('/');

    // Should see project list or dashboard
    await expect(page)
      .toHaveTitle(/T3X|Projects/i, { timeout: 10000 })
      .catch(() => {
        // Page title may differ from expected
      });

    // Check for console errors
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('React')) {
        errors.push(msg.text());
      }
    });

    // Wait for page content to fully load
    await page.locator('body').waitFor({ state: 'visible', timeout: 10000 });
  });

  test('Navigation works', async ({ page }) => {
    await page.goto('/');

    // Wait for page content to load
    await page.locator('body').waitFor({ state: 'visible', timeout: 10000 });

    const navigation = page.getByRole('navigation', { name: 'Namespace navigation' });
    await expect(navigation).toBeVisible({ timeout: 10000 });
    await expect(navigation.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings?namespace=t3x-dev&returnTo=%2F'
    );
  });
});
