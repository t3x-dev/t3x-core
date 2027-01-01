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
    // Each row of Share opens for the rest. One is open at a time.
    await share.getByRole('button', { name: 'Public link', exact: true }).click();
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

test('a proposed design is shared only after a person approves it', async ({ page, request }) => {
  const { projectId } = await createTestProject(request, 'Designed page');
  try {
    const commit = await createTestCommitFromTrees(request, projectId, [{ key: 'service', slots: { image: 'app:v1', port: 80 }, children: [] }], { message: 'Original configuration' });
    const refused = await request.put(`${API_BASE}/projects/${projectId}/page-designs/proposed`, { data: { commit, source: '<p>{{service/image}}</p><script>1</script>' } });
    expect(refused.status()).toBe(400);
    const proposed = await request.put(`${API_BASE}/projects/${projectId}/page-designs/proposed`, { data: { commit, source: '<h1>Runs {{service/image}}</h1>' } });
    expect(proposed.ok()).toBe(true);
    await page.goto(`/project/${projectId}?share=page`);
    const share = page.getByRole('dialog', { name: 'Share' });
    await expect(share.frameLocator('iframe').getByRole('heading', { name: 'Runs app:v1' })).toBeVisible();
    // Pointing at a value shows where it came from, and its link marks the line in the file.
    const value = share.frameLocator('iframe').locator('.t3x-fact', { hasText: 'app:v1' });
    await value.hover();
    await expect(value.getByRole('note')).toBeVisible();
    const [file] = await Promise.all([page.context().waitForEvent('page'), value.getByRole('link', { name: 'See in YAML' }).click()]);
    await expect(file.locator('mark')).toHaveText(/^image: "?app:v1"?$/);
    await file.close();
    await expect(share.getByText('Not on this page: service › port')).toBeVisible();
    await share.getByRole('button', { name: 'Use this design' }).click();
    await expect(share.getByText('In use · 1 field not shown')).toBeVisible();
    await share.getByRole('button', { name: 'Create public link' }).click();
    await share.getByRole('button', { name: 'Public link', exact: true }).click();
    const reader = await page.context().newPage();
    await reader.goto(await share.getByRole('textbox', { name: 'Public link' }).inputValue());
    await expect(reader.frameLocator('iframe').getByRole('heading', { name: 'Runs app:v1' })).toBeVisible();
    await share.getByRole('button', { name: 'Design', exact: true }).click();
    await share.getByRole('button', { name: 'Stop using this design' }).click();
    await expect(share.getByText('T3X default')).toBeVisible();
    await reader.reload();
    await expect(reader.frameLocator('iframe').getByText('app:v1', { exact: true })).toBeVisible();
    await reader.close();
  } finally {
    await cleanupProject(request, projectId);
  }
});
