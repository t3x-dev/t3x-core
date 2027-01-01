import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';
import { openDraft, prepareReview } from '../fixtures/workspace-tools';

test('a project without a schema commits, again and again', async ({ page, request }, testInfo) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  const { projectId } = await createTestProject(request, 'Plain notes');
  const workspaceId = 'workspace_branch:main';
  const endpoint = `${API_BASE}/projects/${projectId}/workspaces/${encodeURIComponent(workspaceId)}`;
  const post = async (url: string, data: unknown) => {
    const response = await request.post(url, { data });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).data;
  };
  try {
    const created = await request.patch(endpoint, {
      data: {
        workspace: {
          id: workspaceId, projectId, title: 'Main', targetBranch: 'main', status: 'draft',
          summary: '', updatedAt: new Date().toISOString(), baseCommitHash: null, sourceBundle: [],
          schemaBindings: [], schemaCandidate: { summary: '', fields: [] },
          schemaReview: { verdict: 'ready', summary: '', gaps: [] },
          yopsDraft: { id: 'notes', operations: [] }, outputTargets: [],
        },
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const draft = await post(`${endpoint}/authoring`, {
      request_id: 'start',
      expected_workspace_revision: (await created.json()).data.workspace.revision,
      expected_ref_head: null,
    });
    await post(`${endpoint}/authoring/actions`, {
      request_id: 'first',
      expected_workspace_revision: draft.workspaceRevision,
      expected_revision: draft.compositionRevision,
      expected_ref_head: null,
      operations: [{ set: { path: 'notes', value: { place: 'Kyoto', days: 4 } } }],
    });

    // The first version goes in from the draft in Workspace.
    const repository = await request.get(`${API_BASE}/projects/${projectId}`);
    const { canonical_path } = (await repository.json()).data;
    await page.goto(`${canonical_path}/workspace-shell?draft=${encodeURIComponent(workspaceId)}`);
    let panel = await openDraft(page);
    await expect(panel).toContainText('None, so values are not checked.');
    await page.screenshot({ path: testInfo.outputPath('draft.png') });
    panel = await prepareReview(page);
    await page.screenshot({ path: testInfo.outputPath('review.png') });
    await panel.getByRole('button', { name: 'Commit', exact: true }).click();
    await expect(panel.getByText('Done', { exact: true })).toBeVisible();

    // The next one goes in with Edit and Save on the project itself.
    await page.goto(`/project/${projectId}?view=structure`);
    const row = page.getByRole('treeitem').filter({ hasText: 'place' }).last();
    await expect(row).toContainText('Kyoto');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await row.click();
    const details = page.getByRole('complementary', { name: 'Field trace' });
    await details.getByLabel('New value of place').fill('Osaka');
    const bar = page.getByRole('form', { name: 'Save changes' });
    await page.screenshot({ path: testInfo.outputPath('edit.png') });
    await bar.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(bar).toHaveCount(0);
    await page.reload();
    await expect(row).toContainText('Osaka');
    await page.screenshot({ path: testInfo.outputPath('saved.png') });
  } finally {
    await cleanupProject(request, projectId);
  }
});
