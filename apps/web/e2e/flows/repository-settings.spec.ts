import {
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';
import { PROMPT_DIFF_DEMO } from '../fixtures/open-source-demo-datasets';
import { expect, test } from '../fixtures/test';

test('Settings keeps saves, branch rules and downloads with the selected section', async ({
  page,
  request,
}, testInfo) => {
  const { projectId } = await createTestProject(request, `Settings-${Date.now()}`);
  const navigation = page.getByRole('navigation', { name: 'Settings sections' });
  const select = async (name: string) => {
    const link = navigation.getByRole('link', { name, exact: true });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('region', { name, exact: true })).toBeFocused();
  };
  try {
    await createTestCommitFromTrees(request, projectId, PROMPT_DIFF_DEMO.base, {
      branch: 'main',
      message: 'Settings baseline',
      parents: [],
    });
    await page.goto(`/project/${projectId}/settings`);
    const general = page.getByRole('region', { name: 'General', exact: true });
    const description = general.getByLabel('Description', { exact: true });
    const save = general.getByRole('button', { name: 'Save changes' });
    await description.fill('A new description');
    await page.route(
      `**/api/v1/projects/${projectId}`,
      (route) =>
        route.request().method() === 'PUT'
          ? route.fulfill({
              status: 409,
              json: { success: false, error: { code: 'CONFLICT', message: 'Please retry' } },
            })
          : route.fallback(),
      { times: 1 }
    );
    await save.click();
    await expect(general.getByRole('alert')).toBeVisible();
    await expect(description).toHaveValue('A new description');
    await save.click();
    await expect(general.getByText('Repository details saved.')).toBeVisible();
    await expect(save).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath('settings-saved.png') });
    await page.reload();
    await expect(description).toHaveValue('A new description');
    await expect(general.getByText('Repository details saved.')).toHaveCount(0);

    await select('Branch rules');
    const rule = page.getByRole('combobox', { name: 'Commit rule' });
    await expect(rule).toHaveAccessibleDescription(/saves it immediately for main/);
    await expect(rule).toHaveValue('direct');
    const change = page.waitForRequest(
      (r) => r.method() === 'PUT' && r.url().endsWith('/branches/rules')
    );
    await rule.selectOption('review');
    expect((await change).postDataJSON()).toMatchObject({
      project_id: projectId,
      branch_name: 'main',
      rules: { commit: { require_independent_review: true } },
    });
    await expect(page.locator('#branch-rules output')).toContainText('Commit rule saved for main.');
    await page.reload();
    await expect(rule).toHaveValue('review');

    for (const name of ['Integrity', 'Export', 'Danger zone', 'Export']) await select(name);
    const download = page.getByRole('button', { name: /Download \.jsonl/ });
    await page.route('**/api/v1/export/ledger?*', (route) =>
      route.fulfill({
        status: 503,
        json: { success: false, error: { code: 'UNAVAILABLE', message: 'Export unavailable' } },
      })
    );
    await download.click();
    const section = page.getByRole('region', { name: 'Export', exact: true });
    await expect(section.getByRole('alert')).toContainText('Audit ledger');
    await page.unroute('**/api/v1/export/ledger?*');
    const pending = page.waitForEvent('download');
    await download.click();
    const file = await pending;
    expect(file.suggestedFilename()).toMatch(/\.jsonl$/);
    expect(await file.failure()).toBeNull();
    await expect(section.getByRole('alert')).toHaveCount(0);
    await expect(section.getByText('Audit ledger download started.')).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Export' })).toHaveAttribute(
      'aria-current',
      'true'
    );
    await page.screenshot({ path: testInfo.outputPath('settings-export.png') });
  } finally {
    await cleanupProject(request, projectId);
  }
});
