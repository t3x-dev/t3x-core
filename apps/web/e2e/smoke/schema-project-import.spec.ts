import { randomUUID } from 'node:crypto';
import type { APIResponse } from '@playwright/test';
import { API_BASE, cleanupProject } from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';

test('import a release into this Workspace, then combine another release with existing edits', async ({ page, request }, testInfo) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const owner = process.env.T3X_E2E_NAMESPACE ?? 't3x-dev';
  const name = `schema-import-${randomUUID().slice(0, 8)}`;
  const workspaceId = 'workspace_branch:main';
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const data = async (response: APIResponse) => {
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).data;
  };
  const browse = async (title: string) => {
    await page.getByRole('searchbox', { name: 'Search the public catalog' }).fill(title);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: `Explore ${title}`, exact: true }).click();
    await page.getByRole('button', { name: 'Use Schema', exact: true }).click();
  };
  let projectId: string | undefined;
  try {
    await page.setViewportSize({ width: 1326, height: 900 });
    await page.goto(`/${owner}/new`);
    await page.getByLabel('Repository name', { exact: true }).fill(name);
    const created = page.waitForResponse((r) => r.url().endsWith('/api/v1/projects') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Create repository', exact: true }).click();
    const project = await data(await created);
    projectId = project.project_id;
    await expect(page).toHaveURL((url) => url.pathname === project.canonical_path);
    await page.getByRole('link', { name: 'Schema', exact: true }).click();
    const studio = `${API_BASE}/projects/${projectId}/schema-studio`;
    const workspace = () => request.get(`${API_BASE}/projects/${projectId}/workspaces/${workspaceId}`).then(data).then((result) => result.workspace);
    const candidate = () => request.get(`${studio}/edit-candidates/${workspaceId}`).then(data);
    const before = await workspace();
    const importLink = page.getByRole('link', { name: 'Import schema', exact: true });
    await expect(importLink).toBeVisible();
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('new-project.png') });
    await importLink.click();
    await browse('Weekly goals');
    const confirm = page.getByRole('dialog', { name: 'Import schema' });
    await expect(confirm).toContainText(name);
    await expect(confirm).toContainText('1.0.0');
    await expect(confirm.getByLabel('Destination project', { exact: true })).toHaveCount(0);
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('confirm-import.png') });
    await confirm.getByRole('button', { name: 'Import schema', exact: true }).click();
    const title = page.getByRole('textbox', { name: 'Name list/title', exact: true });
    await expect(title).toBeEditable();
    await expect(page.getByRole('textbox', { name: 'Name items/goal', exact: true })).toBeVisible();
    const first = await candidate();
    expect(first.baseSources).toMatchObject([{ canonicalName: 't3x/weekly-goals', version: '1.0.0' }]);
    await page.reload();
    await expect(title).toBeEditable();
    await expect(page.getByRole('button', { name: 'Select source node list', exact: true })).toBeVisible();
    expect((await candidate()).revision).toBe(first.revision);
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('imported-editor.png') });

    // Make a real edit before importing the second release.
    await title.fill('week_title');
    await title.press('Tab');
    // A tab switch neither abandons pending edits nor starts another candidate.
    await page.getByRole('tab', { name: 'Versions', exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: 'Versions' })).toBeVisible();
    await expect(title).not.toBeVisible();
    await expect.poll(async () => (await candidate()).revision).toBeGreaterThan(first.revision);
    const edited = await candidate();
    await page.getByRole('tab', { name: 'Structure', exact: true }).click();
    const renamed = page.getByRole('textbox', { name: 'Name list/week_title', exact: true });
    await expect(renamed).toBeEditable();
    await page.reload();
    await expect(renamed).toBeEditable();
    expect((await candidate()).revision).toBe(edited.revision);
    await page.getByRole('link', { name: 'Browse schemas', exact: true }).click();
    await browse('Weekly goals');
    await confirm.getByRole('button', { name: 'Review combination', exact: true }).click();
    const combination = page.getByRole('dialog');
    const save = combination.getByRole('button', { name: 'Save combined draft' });
    await expect(save).toBeEnabled();
    await combination.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(combination).toHaveCount(0);
    expect((await candidate()).revision).toBe(edited.revision);
    await page.getByRole('link', { name: 'Browse schemas', exact: true }).click();
    await browse('Care checklist');
    await confirm.getByRole('button', { name: 'Review combination', exact: true }).click();
    const conflict = combination.getByRole('combobox', { name: 'Source for nodes/items', exact: true });
    await expect(conflict).toBeVisible();
    await expect(save).toBeDisabled();
    expect((await candidate()).revision).toBe(edited.revision);
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('combination-conflict.png') });
    for (const select of await combination.getByRole('combobox', { name: /^Source for / }).all()) {
      await select.selectOption({ label: 'Care checklist @ 1.0.0' });
    }
    await save.click();
    await expect(combination).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Name list/week_title', exact: true })).toBeEditable();
    await expect(page.getByRole('textbox', { name: 'Name items/task', exact: true })).toBeVisible();
    expect((await candidate()).baseSources).toHaveLength(2);
    const after = await workspace();
    expect(after.schemaBindings).toEqual(before.schemaBindings);
    expect(after.baseCommitHash).toEqual(before.baseCommitHash);
    expect(after.yopsDraft).toEqual(before.yopsDraft);
    expect(after.authoringLedger).toEqual(before.authoringLedger);
    await page.getByRole('button', { name: 'Manage sources', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Weekly goals');
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('sources.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('sources-mobile.png') });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto('/explore/schemas/t3x/weekly-goals/1.0.0');
    await page.getByRole('button', { name: 'Use Schema', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Use Schema' });
    await picker.getByRole('textbox', { name: 'Find destination project' }).fill(name);
    await picker.getByRole('button', { name: 'Find', exact: true }).click();
    await picker.getByLabel('Destination project', { exact: true }).selectOption(project.project_id);
    const combined = await candidate();
    await picker.getByRole('button', { name: 'Add & keep browsing' }).click();
    await expect(picker).not.toBeVisible();
    expect((await candidate()).revision).toBe(combined.revision);
    expect(errors).toEqual([]);
  } finally {
    if (projectId) await cleanupProject(request, projectId);
  }
});
