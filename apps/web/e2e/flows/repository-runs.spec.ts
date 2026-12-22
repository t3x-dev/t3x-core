import {
  API_BASE,
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';
import { createRenewedWorkspaceFixture, saveWorkspaceChange } from '../fixtures/renewed-workspace';
import { expect, test } from '../fixtures/test';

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
    await page.goto(fixture.repoPath + '/branches/main/workspaces');
    await page.getByRole('button', { name: 'Review changes', exact: true }).click();
    await page.getByRole('button', { name: 'Approve and commit', exact: true }).click();
    await expect(page.getByRole('link', { name: 'View commit in History' })).toBeVisible();
    const path = fixture.repoPath + '/checks';
    await page.goto(path);
    const list = page.getByRole('region', { name: 'Run records' });
    const q = page.getByRole('searchbox', { name: 'Search run records' });
    const kind = page.getByRole('combobox', { name: 'Record type' });
    const result = page.getByRole('combobox', { name: 'Check result' });
    await expect(list).toBeVisible();
    await kind.selectOption('review');
    await result.selectOption('passed');
    await q.fill(fixture.workspaceId);
    await q.press('Enter');
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get('result') === 'passed' &&
        url.searchParams.get('q') === fixture.workspaceId
    );
    const receipt = list.getByRole('link').filter({ hasText: 'Committed' }).first();
    await expect(receipt).toBeVisible();
    await expect(list.getByText('No decision recorded').first()).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('records-filtered.png'),
      animations: 'disabled',
    });
    const href = await receipt.getAttribute('href');
    await receipt.click();
    await expect(page).toHaveURL((url) => url.pathname === new URL(href!, url).pathname);
    const target = page.getByRole('region', { name: 'Checked target' });
    await expect(target).toContainText('Snapshot saved');
    await expect(target).toContainText('Accepted');
    await expect(target).toContainText('This snapshot only');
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
    await page.getByRole('tab', { name: /Trace/ }).click();
    await expect(page.getByText(/No execution steps recorded/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('tab', { name: /Trace/, selected: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('trace-empty.png'), animations: 'disabled' });
    await page.getByRole('tab', { name: /Overview/ }).click();
    await expect(page.getByRole('region', { name: 'Selected check' })).toContainText(
      'Deterministic replay'
    );
    await page.getByRole('link', { name: 'Back to source' }).click();
    await expect(q).toHaveValue(fixture.workspaceId);
    await expect(result).toHaveValue('passed');
    await expect(kind).toHaveValue('review');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(q).toHaveValue('');
    await q.fill('Commit #2');
    await q.press('Enter');
    await expect(list.getByRole('link')).toHaveCount(1);
    await expect(list.getByRole('link')).toContainText('Commit #2');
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
      { key: 'outline', slots: { title: 'Notify the team' } },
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
