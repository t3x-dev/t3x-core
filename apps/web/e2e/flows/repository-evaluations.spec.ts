import { cleanupProject } from '../fixtures/api-helpers';
import { createRenewedWorkspaceFixture } from '../fixtures/renewed-workspace';
import { expect, test } from '../fixtures/test';

test('read a recorded case from Run, restore a skipped rule and return to the scoped evaluations', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'eval');
  const id = 'run_eval_case_06';
  const base = fixture.repoPath + '/checks';
  const raw = {
    projectId: fixture.projectId,
    runId: id,
    status: 'failed',
    createdAt: '2026-12-16T10:20:30.000Z',
    title: 'Verify reply format',
    metadataJson: JSON.stringify({ test_case: 'case-06', model: 'Local A', prompt_version: 'v2' }),
    resultJson: JSON.stringify({
      run_report: {
        trace: {
          run_id: id,
          project_id: fixture.projectId,
          status: 'completed',
          inputs: { prompt: 'Is it ready?' },
          output: 'Ready.\nAdditional detail.',
          steps: [],
          timing: { total_ms: 0 },
        },
        eval_result: {
          run_id: id,
          rules_version: 'format-2',
          passed: false,
          score: 0,
          checks: [
            {
              rule_id: 'exact_wording',
              expected: 'Ready.',
              actual: 'Ready.\nAdditional detail.',
              message: 'Additional sentence.',
              passed: false,
            },
            { rule_id: 'tool_calls', message: 'No tools required.', skipped: true, passed: true },
          ],
        },
      },
      assertions: [{ type: 'warning', message: 'Generated advice' }],
    }),
  };
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(base);
    await page.getByRole('link', { name: 'Evaluations', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'No evaluations recorded' })).toBeVisible();
    const listPath = new URL(page.url()).pathname;
    // Runner calls are out of scope. Only stub the two read responses.
    await page.route('**/api/v1/runs?**', (route) => {
      const query = new URL(route.request().url()).searchParams;
      expect(query.get('project_id')).toBe(fixture.projectId);
      return route.fulfill({
        json: { success: true, data: { runs: [raw], limit: 21, offset: 0 } },
      });
    });
    await page.route('**/api/v1/runs/' + id, (route) =>
      route.fulfill({ json: { success: true, data: raw } })
    );
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByRole('link', { name: /case-06 · Verify reply format/ }).click();
    const summary = page.getByRole('definition');
    await expect(summary.filter({ hasText: 'Failed' })).toBeVisible();
    await expect(summary.filter({ hasText: 'completed' })).toBeVisible();
    await expect(summary.filter({ hasText: '0 ms' })).toBeVisible();
    const rule = page.getByRole('region', { name: 'Selected rule' });
    await expect(rule).toContainText('Additional sentence.');
    await expect(rule).toContainText('Additional detail.');
    await page.screenshot({ path: testInfo.outputPath('eval-case.png'), animations: 'disabled' });
    await page.getByRole('button', { name: 'tool_calls Skipped' }).click();
    await expect(page).toHaveURL((url) => url.searchParams.get('rule') === '2');
    await page.reload();
    await expect(rule).toContainText('No tools required.');
    await page.getByRole('tab', { name: 'Model feedback' }).click();
    await expect(page.getByText('Generated advice')).toBeVisible();
    await expect(page.getByText('warning', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Case details' }).click();
    await expect(rule).toContainText('No tools required.');
    await page.getByRole('button', { name: 'Back to evaluations' }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname === listPath && url.searchParams.get('view') === 'evaluations'
    );
    await expect(page.getByRole('region', { name: 'Evaluation records' })).toBeVisible();
    await page.goto(`/deploy/eval/${id}?project=other`);
    await expect(page.getByRole('heading', { name: 'Report unavailable' })).toBeVisible();
    await expect(page.getByText('Additional sentence.')).not.toBeVisible();
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});
