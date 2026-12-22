import { cleanupProject } from '../fixtures/api-helpers';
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
