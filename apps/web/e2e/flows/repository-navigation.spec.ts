import {
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';
import { PROMPT_DIFF_DEMO } from '../fixtures/open-source-demo-datasets';
import { expect, test } from '../fixtures/test';

test('State opens History and Commit with its inline parent Diff and a complete return path', async ({
  page,
  request,
}) => {
  const projectName = `Repository-navigation-${Date.now()}`;
  const { projectId } = await createTestProject(request, projectName);

  try {
    const baseHash = await createTestCommitFromTrees(request, projectId, PROMPT_DIFF_DEMO.base, {
      branch: 'main',
      message: 'Repository navigation baseline',
      parents: [],
    });
    const targetHash = await createTestCommitFromTrees(
      request,
      projectId,
      PROMPT_DIFF_DEMO.target,
      {
        branch: 'main',
        message: 'Repository navigation revision',
        parents: [baseHash],
      }
    );

    const browserErrors: string[] = [];
    page.on('pageerror', (error) => browserErrors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') browserErrors.push(`console.error: ${message.text()}`);
    });
    page.on('response', (response) => {
      if (response.status() >= 400 && response.url().includes('/api/v1/')) {
        browserErrors.push(`api ${response.status()}: ${response.request().method()} ${response.url()}`);
      }
    });

    await page.goto(`/project/${projectId}`);
    await expect(
      page.getByRole('heading', { level: 1, name: projectName, exact: true }).first()
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('tab', { name: 'Overview', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch branches/tags, current branch main' })).toBeVisible();
    await expect(page.getByText('Repository navigation revision', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'History', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'History', exact: true })).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname.endsWith('/branches/main/history'));

    const targetRow = page.getByRole('button').filter({ hasText: 'Repository navigation revision' });
    await expect(targetRow).toContainText('Repository navigation revision');
    await targetRow.click();
    await expect(page).toHaveURL((url) => /\/history\/\d+$/.test(url.pathname));

    await expect(
      page.getByRole('heading', { name: 'Repository navigation revision', exact: true })
    ).toBeVisible({ timeout: 15_000 });
    const selected = page.getByRole('region', { name: 'Selected commit' });
    const fullRecord = selected.getByRole('link', { name: 'Full record' });
    await expect(page.getByRole('region', { name: 'Commit list' })).toBeVisible();
    await expect(selected.getByText('3 structure changes', { exact: true })).toBeVisible();
    await expect(selected.getByText('Good reply', { exact: true })).toBeVisible();
    await fullRecord.click();
    await expect(selected.getByRole('button', { name: 'Structure diff' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to History', exact: true }).click();
    await expect(fullRecord).toBeVisible();

    await selected.getByRole('link', { name: /View State at/ }).click();
    await page.getByRole('link', { name: 'Back to History', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Repository navigation revision', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Compare versions', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Base' })).toHaveValue(baseHash);
    await expect(page.getByRole('combobox', { name: 'Target' })).toHaveValue(targetHash);
    await page.getByRole('link', { name: 'Compare', exact: true }).click();
    const netChanges = page.getByRole('region', { name: 'Net changes' });
    await expect(netChanges.getByText('3 structure changes', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'View base State' }).click();
    await page.getByRole('link', { name: 'Back to comparison' }).click();
    await page.getByRole('button', { name: 'Swap', exact:true }).click();
    await expect(page).toHaveURL(url => url.searchParams.get('base') === targetHash && url.searchParams.get('target') === baseHash);
    await expect(netChanges.getByText('3 structure changes', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'YAML', exact:true }).click();
    await page.getByRole('button', { name: 'Unified' }).click();
    await expect(page.getByRole('button', { name: 'Unified' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'JSON', exact:true }).click();
    await expect(page.getByRole('button', { name: 'JSON', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('code').filter({ hasText: '"onlyInTarget"' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to History', exact:true }).click();
    await expect(fullRecord).toBeVisible();
    await page.getByRole('button', { name: 'Compare versions', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Base' })).toHaveValue(baseHash);
    await expect(page.getByRole('combobox', { name: 'Target' })).toHaveValue(targetHash);
    await page.getByRole('button', { name: 'Close comparison' }).click();
    await expect(selected.getByText('3 structure changes', { exact: true })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL((url) => url.pathname.endsWith('/branches/main/history'));
    await expect(page.getByRole('region', { name: 'Commit list' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to State', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Overview', exact: true })).toBeVisible();

    expect(browserErrors, browserErrors.join('\n')).toEqual([]);
  } finally {
    await cleanupProject(request, projectId).catch(() => {});
  }
});
