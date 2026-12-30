import { randomUUID } from 'node:crypto';
import { saveSchema, saveSchemaButton, schemaMenu } from '../fixtures/schema-review';
import { openDraft } from '../fixtures/workspace-tools';
import { expect, test } from '../fixtures/test';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';

test('Studio combines exact sources, saves them as one commit, and returns to active diagnostics', async ({ page, request }, testInfo) => {
  test.setTimeout(120000);
  const { projectId } = await createTestProject(request, `Studio journey ${randomUUID().slice(0, 8)}`);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const workspaceId = 'studio-target';
    const repository = await request.get(`${API_BASE}/projects/${projectId}`);
    expect(repository.ok(), await repository.text()).toBe(true);
    const branchUrl = `${(await repository.json()).data.canonical_path}/branches/main`;
    const workspace = { id: workspaceId, projectId, title: 'Release planning', targetBranch: 'main', status: 'draft', summary: 'Prepare our product release', updatedAt: new Date().toISOString(), baseCommitHash: null, sourceBundle: [], schemaBindings: [], schemaCandidate: { summary: '', fields: [] }, schemaReview: { verdict: 'ready', summary: '', gaps: [] }, yopsDraft: { id: 'draft', operations: [] }, outputTargets: [] };
    const saved = await request.patch(`${API_BASE}/projects/${projectId}/workspaces/${workspaceId}`, { data: { workspace } });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const candidates: Record<string, string> = {};
    for (const [canonicalName, version] of [['t3x/prd-core', '1.1.0'], ['t3x/prd-system-architecture', '1.0.0'], ['t3x/prd-technology-stack', '1.0.0']]) {
      const response = await request.post(`${API_BASE}/projects/${projectId}/schema-studio/candidates`, { data: { canonicalName, version } });
      expect(response.ok(), await response.text()).toBeTruthy();
      candidates[canonicalName!] = (await response.json()).data.id;
    }
    await page.setViewportSize({ width: 1480, height: 960 });
    await page.goto(`${branchUrl}/schemas?workspace=${workspaceId}&candidate=${candidates['t3x/prd-core']}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('main', { name: 'Schema editor' })).toBeVisible();
    await expect(saveSchemaButton(page)).toBeEnabled();
    await schemaMenu(page, 'Combine modules…');
    // Legacy V1 requires are suggestions in open V2 composition, not mandatory locks.
    await page.getByRole('checkbox', { name: 'Select Technology Stack for combination' }).check();
    await page.getByRole('checkbox', { name: 'Select System Architecture for combination' }).check();
    await expect(page.getByRole('checkbox', { name: 'Select System Architecture for combination' })).toBeEnabled();
    await page.getByRole('checkbox', { name: 'Select Technology Stack for combination' }).uncheck();
    const combine = page.getByRole('button', { name: 'Combine selected…', exact: true });
    await combine.click();
    const saveCombination = page.getByRole('button', { name: 'Save combination', exact: true });
    await expect(saveCombination).toBeEnabled();
    await expect(page.getByRole('dialog')).toContainText('Release planning');
    await page.screenshot({ path: testInfo.outputPath('modules-preview.png'), animations:'disabled' });
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await expect(page.getByRole('checkbox', { name: 'Select System Architecture for combination' })).toBeChecked();
    await combine.click();
    await saveCombination.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await (await request.get(`${API_BASE}/projects/${projectId}/workspaces/${workspaceId}`)).json()).data.workspace.schemaBindings).toHaveLength(0);
    await page.screenshot({ path: testInfo.outputPath('studio-desktop.png'), animations: 'disabled' });
    await schemaMenu(page, 'Edit as YAML');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download YAML', exact: true }).click();
    const stream = await (await download).createReadStream();
    let yaml = '';
    for await (const chunk of stream!) yaml += chunk.toString();
    expect(yaml).toContain('system_architecture');
    await page.getByRole('dialog', { name: 'Schema YAML editor' }).getByRole('button', { name: 'Close' }).click();
    const committed = await saveSchema(page);
    await expect(page.locator('[title="system_architecture"]')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('studio-saved.png'), animations: 'disabled' });
    const applied = (await (await request.get(`${API_BASE}/projects/${projectId}/workspaces/${workspaceId}`)).json()).data.workspace;
    expect(applied.schemaBindings[0]).toMatchObject({ mode: 'draft_override', compositionRevision: 1 });
    const candidate = (await (await request.get(`${API_BASE}/projects/${projectId}/schema-studio/edit-candidates/${workspaceId}`)).json()).data;
    expect(candidate.baseSources.map((source: { canonicalName: string; version: string }) => `${source.canonicalName}@${source.version}`).sort()).toEqual(['t3x/prd-core@1.1.0', 't3x/prd-system-architecture@1.0.0']);
    const draft = (await (await request.get(`${API_BASE}/projects/${projectId}/workspaces/${workspaceId}/authoring`)).json()).data;
    expect(draft.currentSchema.definition.nodes).toHaveProperty('system_architecture');
    expect(draft.currentSchema.schemaHash).toBe(applied.schemaBindings[0].schemaHash);
    expect(applied.schemaReview.verdict).toBe('ready');
    expect(draft.basis.refHead).toBe(committed.review_snapshot.objects.commit.digest);
    expect(draft.hasChanges).toBe(false);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath('studio-mobile.png'), animations: 'disabled' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto(`${branchUrl}/workspace-shell?draft=${workspaceId}`, { waitUntil: 'networkidle' });
    const workspaceBox = await page.getByRole('region', { name: 'Workspace', exact: true }).boundingBox();
    expect(workspaceBox!.x + workspaceBox!.width).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1480, height: 960 });
    // An older link opens this same draft.
    await page.goto(`${branchUrl}/workspaces?workspace=${workspaceId}&workspaceMode=compose`, { waitUntil: 'networkidle' });
    await expect(page).toHaveURL((url) => url.pathname.endsWith('/workspace-shell') && url.searchParams.get('draft') === workspaceId);
    const panel = await openDraft(page);
    // Saving made one commit of the Schema, so nothing of it is left to decide in the draft.
    await expect(panel).toBeVisible();
    await expect(panel.getByText('Changed in this draft')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('studio-active.png'), animations: 'disabled' });
    expect(errors).toEqual([]);
  } finally { await cleanupProject(request, projectId); }
});
