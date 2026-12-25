import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';
import { isExpectedConsoleError } from '../fixtures/test-data-factory';

test.describe('Run Detail Page', () => {
  let runId: string;
  let projectId: string;

  test.beforeAll(async ({ request }) => {
    // Own the run instead of depending on the latest run from another suite.
    const project = await createTestProject(request, `Run Detail E2E ${Date.now()}`);
    projectId = project.projectId;
    const response = await request.post(`${API_BASE}/runs`, {
      data: { project_id: projectId, metadata: { test_case: 'e2e-run-detail' } },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    runId = (await response.json()).data.run_id;
    expect(runId).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    if (projectId) await cleanupProject(request, projectId);
  });

  test('RD-01: Run detail page loads', async ({ page }) => {
    await page.goto(`/deploy/eval/${runId}`);
    await expect(page.getByText(runId, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Case · e2e-run-detail' })).toBeVisible();
  });

  test('RD-02: Status badge displayed', async ({ page }) => {
    await page.goto(`/deploy/eval/${runId}`);
    await expect(page.getByText(/^Run status · (queued|running|completed|failed)$/i)).toBeVisible();
  });

  test('RD-03: Tab navigation', async ({ page }) => {
    await page.goto(`/deploy/eval/${runId}`);
    await expect(page.getByRole('tabpanel', { name: 'Case details' })).toBeVisible();
    await page.getByRole('tab', { name: 'Trace' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Trace' })).toContainText('Execution Trace');
    await page.getByRole('tab', { name: 'Model feedback' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Model feedback' })).toContainText(
      'No model feedback recorded'
    );
  });

  test('RD-04: Score and metrics displayed', async ({ page }) => {
    // A new run has no measurements. Supply recorded results for this read only.
    await page.route(`**/api/v1/runs/${runId}`, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      expect(json.data.runId).toBe(runId);
      json.data.status = 'completed';
      json.data.resultJson = JSON.stringify({ run_report: { eval_result: { score: 0.75 } } });
      json.data.traceSummaryJson = JSON.stringify({ tokens: { total_tokens: 42 } });
      await route.fulfill({ response, json });
    });
    await page.goto(`/deploy/eval/${runId}`);
    const summary = page.getByLabel('Evaluation summary');
    await expect(summary.getByText('Score', { exact: true })).toBeVisible();
    await expect(summary.getByRole('definition').filter({ hasText: '75%' })).toBeVisible();
    await expect(summary.getByText('Total tokens', { exact: true })).toBeVisible();
    await expect(summary.getByRole('definition').filter({ hasText: /^42$/ })).toBeVisible();
  });

  test('RD-05: No unexpected console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await page.goto(`/deploy/eval/${runId}`);
    await expect(page.getByRole('tabpanel', { name: 'Case details' })).toBeVisible();
    expect(errors.filter((e) => !isExpectedConsoleError(e))).toEqual([]);
  });

  test('RD-06: Non-existent run shows error', async ({ page }) => {
    await page.goto('/deploy/eval/run_nonexistent_999');
    await expect(page.getByRole('heading', { name: 'Report unavailable' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});
