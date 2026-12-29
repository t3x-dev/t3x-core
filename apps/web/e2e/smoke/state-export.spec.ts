import { load } from 'js-yaml';
import { expect, test } from '../fixtures/test';
import { API_BASE, cleanupProject, createTestCommitFromTrees, createTestProject } from '../fixtures/api-helpers';

test('State and historical Commit expose the selected exact export value', async ({ page, request }) => {
  const { projectId } = await createTestProject(request, 'Exact State exports');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const first = await createTestCommitFromTrees(request, projectId, [{ key: 'service', slots: { image: 'app:v1' }, children: [] }], { message: 'Original configuration' });
    const latest = await createTestCommitFromTrees(request, projectId, [{ key: 'service', slots: { image: 'app:v2' }, children: [] }], { message: 'Updated configuration' });
    await page.goto(`/project/${projectId}`);
    await expect(page.getByText('Updated configuration', { exact: true })).toBeVisible();
    const currentResponse = await request.get(`${API_BASE}/commits/${encodeURIComponent(latest)}/export?project_id=${projectId}&format=yaml`);
    const currentBytes = (await currentResponse.json()).data.content as string;
    expect(currentBytes).toContain('app:v2');
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const share = page.getByRole('dialog', { name: 'Share' });
    await expect(share.frameLocator('iframe').getByText('app:v2', { exact: true })).toBeVisible();
    await share.getByRole('button', { name: 'Create public link' }).click();
    const address = await share.getByRole('textbox', { name: 'Public link' }).inputValue();
    const reader = await page.context().newPage();
    await reader.goto(address);
    await expect(reader.frameLocator('iframe').getByText('app:v2', { exact: true })).toBeVisible();
    await share.getByRole('button', { name: 'Turn off' }).click();
    await expect(share.getByRole('button', { name: 'Create public link' })).toBeVisible();
    await reader.reload();
    await expect(reader.getByRole('heading', { name: 'Link Not Found' })).toBeVisible();
    await reader.close();
    await share.getByRole('tab', { name: 'Markdown' }).click();
    await expect(share.getByText('- **image:** app:v2')).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), share.getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^document-[0-9a-f]{12}\.md$/);
    await page.goto(`/project/${projectId}/history`);
    await page.getByRole('button').filter({ hasText: 'Original configuration' }).click();
    await expect(page.getByRole('heading', { name: 'Original configuration', exact: true })).toBeVisible();
    const response = await request.get(`${API_BASE}/commits/${encodeURIComponent(first)}/export?project_id=${projectId}&format=json`);
    const { data } = await response.json();
    expect(JSON.stringify(load(data.content))).toContain('app:v1');
    expect(data.content).not.toContain('app:v2');
    expect(errors).toEqual([]);
  } finally {
    await cleanupProject(request, projectId);
  }
});
