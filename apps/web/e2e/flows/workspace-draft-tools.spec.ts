import { randomUUID } from 'node:crypto';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import {
  createRenewedWorkspaceFixture,
  readWorkspace,
  saveWorkspaceChange,
} from '../fixtures/renewed-workspace';
import { expect, test } from '../fixtures/test';
import { openWorkspaceTool } from '../fixtures/workspace-tools';

test('Draft tools keep the conversation and server Draft intact across previews and cancellation', async ({
  page,
  request,
}) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'draft tools');
  try {
    const title = 'Updated checklist for collaborators';
    await saveWorkspaceChange(request, {
      ...fixture,
      expectedHead: fixture.commitHash,
      path: 'prd/title',
      value: title,
    });
    await page.goto(fixture.repoPath + '/branches/main/workspaces?workspaceMode=compose');
    const input = page.getByRole('textbox', { name: 'Workspace instruction' });
    await input.fill('Keep this message');
    await expect(page.getByRole('tablist', { name: 'Workspace stage' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Advanced tools' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Review changes', exact: true })).toBeEnabled();
    const before = await readWorkspace(request, fixture);
    const writes: string[] = [];
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname;
      if (
        path.includes('/workspaces/') &&
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method())
      )
        writes.push(path);
    });

    await openWorkspaceTool(page, 'Delivery');
    const format = page.getByRole('combobox', { name: 'Delivery format' });
    await format.selectOption('json');
    await openWorkspaceTool(page, 'Draft preview');
    await expect(page.getByRole('region', { name: 'Workspace Review', exact: true })).toContainText(
      title
    );
    await expect(input).toHaveValue('Keep this message');
    await expect(page.getByRole('button', { name: 'Review changes', exact: true })).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await openWorkspaceTool(page, 'Delivery');
    await expect(format).toHaveValue('json');
    await expect(page.getByRole('button', { name: 'Download State' })).toBeEnabled();
    await openWorkspaceTool(page, 'Reset Draft Content…');
    const confirm = page.getByRole('dialog', { name: 'Reset Draft Content?' });
    await expect(confirm.getByRole('button', { name: 'Reset Content' })).toBeEnabled();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
    await openWorkspaceTool(page, 'Edit Draft');
    const editor = page.getByRole('dialog', { name: 'Edit Workspace Draft' });
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Close Draft', exact: true }).click();
    await expect(input).toBeVisible();
    await expect(input).toHaveValue('Keep this message');
    expect(writes).toEqual([expect.stringMatching(/\/authoring\/reconciliation\/preparations$/)]);
    expect(await readWorkspace(request, fixture)).toEqual(before);
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

for (const mode of ['configurable', 'protected'] as const) {
  test(`a YAML source opens in the same Draft panel with ${mode} roles`, async ({
    page,
    request,
  }) => {
    const { projectId } =
      mode === 'protected'
        ? await createRenewedWorkspaceFixture(request, 'source tools')
        : await createTestProject(request, 'Source tools ' + randomUUID().slice(0, 8));
    try {
      const project = await request.get(`${API_BASE}/projects/${projectId}`);
      expect(project.ok(), await project.text()).toBe(true);
      const repoPath = (await project.json()).data.canonical_path;
      await page.goto(repoPath + '/branches/main/workspaces');
      const input = page.getByRole('textbox', { name: 'Workspace instruction' });
      await input.fill('Configure the uploaded file');
      await page.getByRole('button', { name: 'Open Draft' }).click();
      const launcher = page.getByRole('navigation', { name: 'Workspace tools' });
      await expect(launcher).toBeVisible();
      await expect(launcher.getByRole('button', { name: 'Source configuration' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Close Draft', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Open Draft' })).toBeFocused();
      await page.getByRole('button', { name: /Workspace sources/ }).click();
      const [file] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('menuitem', { name: 'Add source', exact: true }).click(),
      ]);
      await file.setFiles({
        name: 'device.yaml',
        mimeType: 'application/yaml',
        buffer: Buffer.from('logger:\n  level: INFO\n'),
      });
      await expect(page.getByText('device.yaml added as source evidence.')).toBeVisible();
      await openWorkspaceTool(page, 'Source configuration');
      const path = page.getByRole('textbox', { name: 'Portable path' });
      await expect(path).toHaveValue('device.yaml');
      const endpoint = `${API_BASE}/projects/${projectId}/workspaces/workspace_branch%3Amain`;
      const read = async () => {
        const response = await request.get(endpoint);
        expect(response.ok(), await response.text()).toBe(true);
        return (await response.json()).data.workspace;
      };
      const snapshot = await read();
      expect(Boolean(snapshot.authoringLedger)).toBe(mode === 'protected');
      expect(snapshot.sourceArtifact?.root).toBeUndefined();
      const useAsRoot = page.getByRole('button', { name: 'Use as root configuration' });
      if (mode === 'protected') {
        await expect(page.getByText(/Source roles and paths are read-only/)).toBeVisible();
        await expect(path).not.toBeEditable();
        await expect(useAsRoot).toBeDisabled();
        await expect(input).toHaveValue('Configure the uploaded file');
        expect(await read()).toEqual(snapshot);
        return;
      }
      await path.fill('config/device.yaml');
      await openWorkspaceTool(page, 'Delivery');
      await openWorkspaceTool(page, 'Source configuration');
      await expect(path).toHaveValue('config/device.yaml');
      await expect(useAsRoot).toBeEnabled();
      expect(await read()).toEqual(snapshot);
      await useAsRoot.click();
      await expect(page.getByText('Root configuration', { exact: true })).toBeVisible();
      const saved = await read();
      expect(saved.sourceArtifact.rootPath).toBe('config/device.yaml');
      expect(saved.sourceArtifact.root.materialId).toBe(
        snapshot.sourceBundle.find(
          (source: { fileName?: string }) => source.fileName === 'device.yaml'
        ).materialId
      );
      await expect(input).toHaveValue('Configure the uploaded file');
    } finally {
      await cleanupProject(request, projectId);
    }
  });
}

test('legacy Draft and Delivery links select a tool without replacing the conversation', async ({
  page,
  request,
}) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'legacy tools');
  try {
    await saveWorkspaceChange(request, {
      ...fixture,
      expectedHead: fixture.commitHash,
      path: 'prd/title',
      value: 'Draft from an older link',
    });
    const path = fixture.repoPath + '/branches/main/workspaces';
    const workspace = encodeURIComponent(fixture.workspaceId);
    await page.goto(path + '?workspace=' + workspace + '&workspaceMode=review&reviewPane=delivery');
    const input = page.getByRole('textbox', { name: 'Workspace instruction' });
    await expect(page.getByRole('tab', { name: 'Delivery', selected: true })).toBeVisible();
    await expect(page).toHaveURL((url) => url.searchParams.get('workspaceTool') === 'delivery');
    await input.fill('Keep my place');
    await page.getByRole('button', { name: 'Back to Draft preview' }).click();
    await expect(page.getByRole('tab', { name: 'Draft preview', selected: true })).toBeVisible();
    const yaml = page
      .getByRole('navigation', { name: 'Review views' })
      .getByRole('button', { name: 'YAML', exact: true });
    await yaml.click();
    await expect(page).toHaveURL((url) => url.searchParams.get('reviewPane') === 'yaml');
    await expect(page.getByLabel('YAML code view')).toContainText('Draft from an older link');
    const previewUrl = page.url();
    await page.getByRole('button', { name: 'Review changes', exact: true }).click();
    await expect(page).toHaveURL(/\/reviews\/\d+\?reviewPane=changes$/);
    await expect(page.getByRole('button', { name: 'Inspect prd/title' })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(previewUrl);
    await expect(page.getByRole('tab', { name: 'Draft preview', selected: true })).toBeVisible();
    await expect(yaml).toHaveAttribute('aria-current', 'page');
    await expect(input).toHaveValue('Keep my place');
    await page.getByRole('button', { name: 'Back to chat', exact: true }).click();
    await expect(input).toHaveValue('Keep my place');
    await expect(input).toBeFocused();
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get('workspaceMode') === 'compose' &&
        url.searchParams.get('workspace') === fixture.workspaceId &&
        !url.searchParams.has('reviewPane') &&
        !url.searchParams.has('workspaceTool')
    );
    await expect(page.getByRole('tablist', { name: 'Draft tabs' })).toHaveCount(0);
    await openWorkspaceTool(page, 'Draft preview');
    await expect(page.getByLabel('YAML code view')).toContainText('Draft from an older link');
    await expect(input).toHaveValue('Keep my place');
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});
