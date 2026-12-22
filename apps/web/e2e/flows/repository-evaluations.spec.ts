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

test('compare two exact runs and return from an assertion without losing A and B', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'compare-runs');
  const make = (id: string, passed: boolean, caseName: string) => ({
    runId: id,
    projectId: fixture.projectId,
    title: 'Check device',
    createdAt: '2026-12-15T08:30:00.000Z',
    status: passed ? 'completed' : 'failed',
    metadataJson: JSON.stringify({
      test_case: caseName,
      model: 'Fixed',
      prompt_version: passed ? 'v2' : 'v1',
    }),
    resultJson: JSON.stringify({
      run_report: {
        trace: {
          run_id: id,
          project_id: fixture.projectId,
          status: 'completed',
          inputs: { question: 'Ready?' },
          output: passed ? 'Yes' : 'Yes.',
          steps: [],
          timing: { total_ms: passed ? 500 : 750 },
        },
        eval_result: {
          run_id: id,
          rules_version: 'v2',
          score: passed ? 1 : 0.66,
          passed,
          checks: [
            { rule_id: 'exact_wording', expected: 'Yes', actual: passed ? 'Yes' : 'Yes.', passed },
          ],
        },
      },
    }),
  });
  const runs = [
    make('first', false, 'case-1'),
    make('second', true, 'case-1'),
    make('third', true, 'case-2'),
  ];
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route('**/api/v1/runs?**', (route) =>
      route.fulfill({ json: { success: true, data: { runs, limit: 21, offset: 0 } } })
    );
    await page.route('**/api/v1/runs/*', (route) => {
      const id = new URL(route.request().url()).pathname.split('/').at(-1);
      return route.fulfill({ json: { success: true, data: runs.find((r) => r.runId === id) } });
    });
    await page.goto(fixture.repoPath + '/checks?view=evaluations');
    const rows = page.getByRole('region', { name: 'Evaluation records' }).getByRole('checkbox');
    await rows.nth(0).check();
    await rows.nth(1).check();
    await expect(rows.nth(2)).toBeDisabled();
    await page.getByRole('link', { name: 'Compare runs' }).click();
    const pair = page.getByRole('region', { name: 'Run comparison' });
    await expect(pair).toContainText('+34 pp');
    await expect(pair).toContainText('-250 ms');
    await page.screenshot({ path: testInfo.outputPath('pair-exact.png'), animations: 'disabled' });
    await pair.getByRole('link', { name: 'exact_wording' }).click();
    await expect(page.getByRole('region', { name: 'Selected rule' })).toContainText(
      'exact_wording'
    );
    await page.getByRole('button', { name: 'Back to comparison' }).click();
    await expect(pair).toContainText('+34 pp');
    await page.getByRole('link', { name: 'Swap A and B' }).click();
    await expect(pair).toContainText('-34 pp');
    await page.reload();
    await expect(pair).toContainText('+250 ms');
    await page.getByRole('link', { name: 'Back to evaluations' }).click();
    await expect(rows.nth(0)).toBeChecked();
    await expect(rows.nth(1)).toBeChecked();
    await expect(page).toHaveURL(
      (url) => url.searchParams.get('runA') === 'second' && url.searchParams.get('runB') === 'first'
    );
    await rows.nth(0).uncheck();
    await rows.nth(2).check();
    await page.getByRole('link', { name: 'Compare runs' }).click();
    await expect(pair).toContainText('The test cases differ.');
    await expect(pair).not.toContainText('0 pp');
    await page.screenshot({
      path: testInfo.outputPath('pair-unmatched.png'),
      animations: 'disabled',
    });
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});
