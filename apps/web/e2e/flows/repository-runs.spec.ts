import {
  API_BASE,
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';
import { createRenewedWorkspaceFixture, saveWorkspaceChange } from '../fixtures/renewed-workspace';
import { expect, test } from '../fixtures/test';
import { prepareReview } from '../fixtures/workspace-tools';

test('find the exact workspace checks, separate a receipt and return to the same filtered list', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'run-list');
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    // The setup commit is made through the transition API. Only the Workspace
    // decision flow produces a second, post-decision review snapshot.
    await saveWorkspaceChange(request, {
      ...fixture,
      expectedHead: fixture.commitHash,
      path: 'prd/title',
      value: 'A checked Workspace change',
    });
    await page.goto(fixture.repoPath + '/workspace-shell');
    const review = await prepareReview(page);
    await review.getByRole('button', { name: 'Commit', exact: true }).click();
    await expect(page.getByRole('link', { name: 'View in History' })).toBeVisible();
    await page.goto(fixture.repoPath + '?view=overview');
    await page.getByRole('button', { name: 'Version actions', exact: true }).click();
    await page.getByRole('link', { name: 'Checks of this version' }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname.endsWith('/checks') && url.searchParams.has('commit')
    );
    const commitFilter = new URL(page.url()).searchParams.get('commit');
    expect(commitFilter).toBeTruthy();
    await page
      .getByRole('region', { name: 'Run records' })
      .getByRole('listitem')
      .filter({ hasText: 'Accepted' })
      .first()
      .getByRole('link')
      .first()
      .click();
    await page.getByRole('link', { name: 'Open Review snapshot' }).click();
    await page.getByRole('link', { name: 'Back to Run' }).click();
    await expect(page.getByRole('region', { name: 'Checked target' })).toContainText('Accepted');
    await page.getByRole('link', { name: 'Back to runs' }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname.endsWith('/checks') && url.searchParams.get('commit') === commitFilter
    );
    await page.getByRole('link', { name: 'Back to State at #2' }).click();
    await expect(page).toHaveURL((url) => url.pathname.endsWith('/commits/2'));
    await expect(page.getByRole('link', { name: /^View commit / }).first()).toContainText('#2');
    const path = fixture.repoPath + '/checks';
    await page.goto(path);
    await page.getByRole('button', { name: 'Find a run' }).click();
    const list = page.getByRole('region', { name: 'Run records' });
    const q = page.getByRole('searchbox', { name: 'Search run records' });
    const kind = page.getByRole('combobox', { name: 'Record type' });
    const result = page.getByRole('combobox', { name: 'Check result' });
    const schemaCheck = page.getByRole('region', { name: 'Schema check' });
    await expect(schemaCheck.getByText('Passed')).toBeVisible();
    await expect(schemaCheck.getByRole('link', { name: 'View result' })).toBeVisible();
    // Reviews have their own tab, so only a search or filter lists them here.
    await expect(q).toBeVisible();
    await kind.selectOption('review');
    await result.selectOption('passed');
    await q.fill(fixture.workspaceId);
    await q.press('Enter');
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get('result') === 'passed' &&
        url.searchParams.get('q') === fixture.workspaceId
    );
    const receipt = list
      .getByRole('listitem')
      .filter({ hasText: 'Accepted' })
      .first()
      .getByRole('link')
      .first();
    await expect(receipt).toBeVisible();
    // The snapshot prepared before the decision shows the decision made on it, too.
    await expect(list.getByRole('listitem').filter({ hasNotText: 'Done' })).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('records-filtered.png'),
      animations: 'disabled',
    });
    const href = await receipt.getAttribute('href');
    await receipt.click();
    await expect(page).toHaveURL((url) => url.pathname === new URL(href!, url).pathname);
    const target = page.getByRole('region', { name: 'Checked target' });
    await expect(target.getByRole('link', { name: 'Open Review snapshot' })).toBeVisible();
    await expect(target).toContainText('Accepted');
    await expect(page.getByRole('tab', { name: /Trace|Logs/ })).toHaveCount(0);
    await expect(target.getByText('This snapshot only')).toBeHidden();
    await target.getByText('Version and evidence').click();
    await expect(target.getByText('This snapshot only')).toBeVisible();
    await target.getByText('Version and evidence').click();
    await expect(target.getByRole('link', { name: /Result commit/ })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('overview-receipt.png'),
      animations: 'disabled',
    });
    await page.getByRole('button', { name: /Deterministic replay/ }).click();
    await expect(page).toHaveURL((url) => url.searchParams.get('check') === 'replay');
    await page.reload();
    await expect(page.getByRole('region', { name: 'Selected check' })).toContainText(
      'Deterministic replay'
    );
    // Direct links from the previous UI still explain why a trace is unavailable.
    const legacy = new URL(page.url());
    legacy.searchParams.set('panel', 'trace');
    await page.goto(legacy.href);
    await expect(page.getByText(/No execution steps recorded/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('tab', { name: /Trace/, selected: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('trace-empty.png'), animations: 'disabled' });
    await page.getByRole('tab', { name: /Overview/ }).click();
    await expect(page.getByRole('region', { name: 'Selected check' })).toContainText(
      'Deterministic replay'
    );
    await page.getByRole('link', { name: 'Back to runs' }).click();
    await expect(q).toHaveValue(fixture.workspaceId);
    await expect(result).toHaveValue('passed');
    await expect(kind).toHaveValue('review');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(q).toHaveValue('');
    await q.fill('Commit #2');
    await q.press('Enter');
    await expect(list.getByRole('link')).toHaveCount(1);
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(list.getByRole('listitem')).toContainText('Done');
    await page.screenshot({
      path: testInfo.outputPath('records-commit.png'),
      animations: 'disabled',
    });
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

test('schema findings use the exact failed validation report, keep field locations and return to its check', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createTestProject(request, `run-findings-${Date.now()}`);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    const commitHash = await createTestCommitFromTrees(request, fixture.projectId, [
      { key: 'outline', slots: { title: 'Notify the team' }, children: [] },
    ]);
    const response = await request.post(
      `${API_BASE}/projects/${fixture.projectId}/yschema-validation/runs`,
      { data: { commit_hash: commitHash, schema_name: 't3x/skill' } }
    );
    expect(response.ok(), await response.text()).toBe(true);
    const run = (await response.json()).data;
    expect(run.status).toBe('failed');
    const count = run.error_count + run.gap_count;
    expect(count).toBeGreaterThan(0);
    const first = run.result.validation.errors[0] ?? run.result.validation.gaps[0];
    await page.goto(
      '/project/' + fixture.projectId + '/checks/' + encodeURIComponent('schema:' + run.id)
    );
    await page.getByRole('tab', { name: /Findings/ }).click();
    const findings = page.getByRole('tabpanel', { name: /Findings/ });
    await expect(findings.getByRole('article')).toHaveCount(count);
    await expect(findings.getByRole('article').first()).toContainText(first.code);
    await expect(findings.getByRole('article').first()).toContainText(first.path);
    await page.screenshot({
      path: testInfo.outputPath('findings-schema.png'),
      animations: 'disabled',
    });
    const severity = run.error_count ? 'error' : 'gap';
    await findings.getByRole('combobox', { name: 'Severity' }).selectOption(severity);
    await expect(page).toHaveURL((url) => url.searchParams.get('severity') === severity);
    await page.reload();
    await expect(findings.getByRole('combobox', { name: 'Severity' })).toHaveValue(severity);
    const link = findings.getByRole('link', { name: 'outline in State' });
    await expect(link).toBeVisible();
    await expect(findings.getByRole('link', { name: 'manifest/summary in State' })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('nav-located.png'), animations: 'disabled' });
    await link.click();
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get('view') === 'structure' &&
        url.searchParams.get('field') === 'outline' &&
        (url.pathname.endsWith('/commits/1') || url.searchParams.get('commit') === commitHash)
    );
    await expect(page.getByRole('link', { name: 'Back to Run' })).toBeVisible();
    await expect(page.getByText('outline', { exact: true }).first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('nav-state.png'), animations: 'disabled' });
    await page.getByRole('link', { name: 'Back to Run' }).click();
    await expect(findings.getByRole('combobox', { name: 'Severity' })).toHaveValue(severity);
    await expect(findings.locator('article[aria-current=true]')).toContainText('outline');
    await page.screenshot({
      path: testInfo.outputPath('nav-restored.png'),
      animations: 'disabled',
    });
    await findings.getByRole('button', { name: 'View check · Schema validation' }).first().click();
    await expect(page.getByRole('region', { name: 'Selected check' })).toContainText(first.code);
    await page.getByRole('tab', { name: /Findings/ }).click();
    await findings.getByRole('combobox', { name: 'Severity' }).selectOption('');
    const last = findings.getByRole('article').last();
    const lastPath =
      run.result.validation.gaps.at(-1)?.path ?? run.result.validation.errors.at(-1).path;
    await expect(findings.getByRole('article')).toHaveCount(count);
    await last.getByRole('button', { name: 'View check · Schema validation' }).click();
    await expect(
      page.getByRole('region', { name: 'Selected check' }).getByRole('article').first()
    ).toContainText(lastPath);
    await expect(page.getByText('Selected finding', { exact: true })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('findings-selected.png'),
      animations: 'disabled',
    });
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

test('saved excerpts retain step and original line, filtered view and download scope', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'run-log');
  const body = [
    '[INFO] Starting',
    '[ERROR] Required pin missing',
    '   at device.yaml:42',
    '[INFO] Checking profile',
    '[ERROR] Unknown output pin',
    '[INFO] Stopped',
  ].join('\r\n');
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    // An excerpt is optional in the validation API. Exercise the log reader
    // with a fixed response independently of the local validation provider.
    await page.route('**/api/v1/projects/*/checks/validation-12', (route) =>
      route.fulfill({
        json: {
          success: true,
          data: {
            id: 'validation:step-fixture',
            address: 'validation-12',
            kind: 'validation',
            created_at: '2026-12-11T10:00:00Z',
            payload: {
              workflow_name: 'Validate device',
              status: 'failed',
              gate_status: 'blocked',
              details: {
                steps: [
                  {
                    id: 'verify',
                    name: 'Validate configuration',
                    status: 'failed',
                    log_excerpt: body,
                    log_truncated: true,
                    duration_ms: 352,
                  },
                ],
                findings: [
                  {
                    step_run_id: 'verify',
                    state_path: 'device/pin',
                    code: 'INVALID',
                    message: 'Missing pin',
                    severity: 'error',
                    file: 'device.yaml',
                    line: 42,
                    log_excerpt: body,
                  },
                ],
              },
            },
          },
        },
      })
    );
    await page.goto(fixture.repoPath + '/checks/validation-12?panel=findings');
    await page.getByRole('button', { name: 'View in Logs' }).click();
    const viewer = page.getByRole('region', { name: 'Recorded logs' });
    const selected = viewer.locator('li[aria-current=true]');
    await expect(selected).toContainText('Required pin');
    await viewer.getByRole('combobox', { name: 'Level' }).selectOption('error');
    await expect(viewer.getByRole('listitem')).toHaveCount(2);
    await expect(selected).toContainText('Required pin');
    await viewer.getByRole('button', { name: 'Show context' }).click();
    await expect(viewer.getByText(/at device.yaml:42/)).toBeVisible();
    await viewer.getByRole('button', { name: 'Back to matches' }).click();
    await viewer.getByRole('button', { name: 'Next error · L5' }).click();
    await expect(page).toHaveURL((url) => url.searchParams.get('line') === '5');
    await page.reload();
    await expect(selected).toContainText('Unknown output');
    await expect(viewer.getByRole('listitem')).toHaveCount(2);
    await viewer.getByRole('searchbox', { name: 'Search log' }).fill('pin');
    await expect(viewer.locator('mark')).toHaveCount(2);
    await expect(page).not.toHaveURL(/pin/);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      viewer.getByRole('button', { name: 'Download excerpt' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/excerpt-truncated\.txt$/);
    const { readFile } = await import('node:fs/promises');
    expect(await readFile(await download.path(), 'utf8')).toBe(body);
    await page.screenshot({
      path: testInfo.outputPath('logs-excerpt.png'),
      animations: 'disabled',
    });
    await viewer.getByRole('button', { name: 'View step' }).click();
    await expect(
      page.getByRole('button', { name: /Validate configuration/, expanded: true })
    ).toBeVisible();
    await page.getByRole('tab', { name: /Logs/ }).click();
    await expect(viewer.getByRole('searchbox')).toHaveValue('pin');
    await page.getByRole('link', { name: 'Run', exact: true }).last().click();
    await expect(page.getByRole('button', { name: 'Find a run' })).toBeVisible();
    await page.goBack();
    await expect(viewer.getByRole('searchbox')).toHaveValue('pin');
    await expect(viewer.getByRole('combobox', { name: 'Level' })).toHaveValue('error');
    await expect(selected).toContainText('Unknown output pin');
    await expect(page).not.toHaveURL(/pin/);
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});
